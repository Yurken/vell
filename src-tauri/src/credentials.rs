//! Model keys are stored as encrypted database rows, separate from the workspace.
//! Legacy system credentials are read only when migrating an exact old profile.
use crate::storage::Storage;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::{LazyLock, Mutex};
use tauri::{Runtime, State, Url, Window};

#[cfg(target_os = "macos")]
#[path = "credentials_macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "credentials_windows.rs"]
mod platform;
#[cfg(test)]
#[path = "credentials_tests.rs"]
mod tests;

const INVALID: &str = "本机密钥配置无效，请检查接口、地址和模型。";
const DENIED: &str = "本机密钥不可用，请解锁工作区后重试。";
const FAILED: &str = "旧版密钥读取失败，请在模型设置中重新填写并保存。";
const DATABASE: &str = "本机密钥操作失败，请检查磁盘空间和文件权限。";
const MISSING: &str = "本机密钥不存在，请在模型设置中重新填写并保存。";
const MAX_BYTES: usize = 8192;

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    pub(super) fn read(_: &str) -> Result<Option<String>, String> {
        Ok(None)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Endpoint {
    provider: String,
    base_url: String,
    model: String,
    #[serde(default)]
    legacy: bool,
}

impl Endpoint {
    fn account(&self) -> Result<String, String> {
        let url = Url::parse(&self.base_url).map_err(|_| INVALID)?;
        let local = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
        if !matches!(self.provider.as_str(), "openai" | "anthropic" | "responses")
            || self.model.is_empty()
            || self.model.trim() != self.model
            || self.model.len() > 1024
            || self.model.chars().any(char::is_control)
            || self.base_url.len() > 8192
            || self
                .base_url
                .chars()
                .any(|ch| ch.is_control() || ch.is_whitespace() || ch == '\\')
            || !self.base_url.starts_with(if url.scheme() == "https" {
                "https://"
            } else {
                "http://"
            })
            || url.host_str().is_none()
            || (url.scheme() != "https" && !local)
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(INVALID.into());
        }
        let mut hash = Sha256::new();
        // Exact strings, never a normalized host, URL prefix or API protocol alone.
        for part in [&self.provider, &self.base_url, &self.model] {
            hash.update(part.as_bytes());
            hash.update([0]);
        }
        Ok(format!("Vell.Model.v1.{:x}", hash.finalize()))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Load,
    Store,
    Delete,
}

#[derive(Default)]
struct Session {
    unlocked: bool,
    generation: u64,
}

#[derive(Default)]
struct Access {
    state: Mutex<Session>,
    migration: tokio::sync::Mutex<()>,
}

static ACCESS: LazyLock<Access> = LazyLock::new(Access::default);

pub fn set_unlocked(unlocked: bool) {
    ACCESS.set_unlocked(unlocked);
}

impl Access {
    fn set_unlocked(&self, unlocked: bool) {
        if let Ok(mut state) = self.state.lock() {
            if !unlocked {
                state.generation = state.generation.wrapping_add(1);
            }
            state.unlocked = unlocked;
        }
    }

    fn generation(&self) -> Result<u64, String> {
        let state = self.state.lock().map_err(|_| DENIED)?;
        state
            .unlocked
            .then_some(state.generation)
            .ok_or_else(|| DENIED.into())
    }

    fn check(&self, generation: u64) -> Result<(), String> {
        if self.generation()? != generation {
            return Err(DENIED.into());
        }
        Ok(())
    }

    async fn configure(
        &self,
        storage: &Storage,
        action: Action,
        endpoint: Endpoint,
        secret: Option<String>,
        read_legacy: impl FnOnce(&str) -> Result<Option<String>, String> + Send + 'static,
    ) -> Result<Option<String>, String> {
        let generation = self.generation()?;
        let account = endpoint.account()?;
        let seal = |secret: &str| {
            if secret.is_empty()
                || secret.len() > MAX_BYTES
                || secret.trim() != secret
                || secret.chars().any(char::is_control)
            {
                return Err("本机密钥格式或长度无效。".into());
            }
            if endpoint.base_url.contains(secret)
                || endpoint.model == secret
                || (secret.len() >= 6 && endpoint.model.contains(secret))
            {
                return Err(INVALID.into());
            }
            storage.key_cipher.seal(&account, secret)
        };
        let result = match (action, &secret) {
            (Action::Load, None) => {
                // Serialize legacy lookups, but never hold a database transaction
                // during an OS prompt. A concurrent explicit edit always wins.
                let _guard = if endpoint.legacy {
                    Some(self.migration.lock().await)
                } else {
                    None
                };
                self.check(generation)?;
                let mut row = stored(storage, &account).await?;
                if row.is_none() && endpoint.legacy {
                    self.check(generation)?;
                    let name = account.clone();
                    let imported = tokio::task::spawn_blocking(move || read_legacy(&name))
                        .await
                        .map_err(|_| FAILED)??;
                    self.check(generation)?;
                    let bytes = imported.as_deref().map(seal).transpose()?;
                    sqlx::query("INSERT INTO model_keys(account,secret) VALUES(?,?) ON CONFLICT(account) DO NOTHING")
                        .bind(&account)
                        .bind(bytes)
                        .execute(&storage.db)
                        .await.map_err(|_| DATABASE)?;
                    row = stored(storage, &account).await?;
                }
                self.check(generation)?;
                row.flatten()
                    .map(|bytes| storage.key_cipher.open(&account, &bytes))
                    .transpose()?
            }
            (Action::Store, Some(_)) | (Action::Delete, None) => {
                // NULL is a tombstone. A cleared key must never be imported again.
                let bytes = secret.as_deref().map(seal).transpose()?;
                self.check(generation)?;
                sqlx::query("INSERT INTO model_keys(account,secret) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET secret=excluded.secret")
                    .bind(&account)
                    .bind(bytes)
                    .execute(&storage.db)
                    .await.map_err(|_| DATABASE)?;
                None
            }
            _ => return Err(INVALID.into()),
        };
        self.check(generation)?;
        Ok(result)
    }

    async fn attach(
        &self,
        storage: &Storage,
        request: &mut Value,
        read_legacy: impl FnOnce(&str) -> Result<Option<String>, String> + Send + 'static,
    ) -> Result<(), String> {
        let data = request.as_object_mut().ok_or(INVALID)?;
        if data.contains_key("credentialToken") {
            return Err(INVALID.into());
        }
        let Some(mode) = data.remove("localKey") else {
            return Ok(());
        };
        let legacy = match mode.as_str() {
            Some("legacy") => true,
            Some("saved") => false,
            _ => return Err(INVALID.into()),
        };
        if data.get("apiKey").and_then(Value::as_str) != Some("") {
            return Err(INVALID.into());
        }
        let field = |key: &str| {
            data.get(key)
                .and_then(Value::as_str)
                .map(str::to_owned)
                .ok_or(INVALID)
        };
        let endpoint = Endpoint {
            provider: field("provider")?,
            base_url: field("baseUrl")?,
            model: field("model")?,
            legacy,
        };
        match self
            .configure(storage, Action::Load, endpoint, None, read_legacy)
            .await?
        {
            Some(secret) => {
                data.insert("apiKey".into(), Value::String(secret));
            }
            None if !legacy => return Err(MISSING.into()),
            None => (),
        }
        Ok(())
    }
}

// Outer None means this account has never been stored, cleared or migrated.
async fn stored(storage: &Storage, account: &str) -> Result<Option<Option<Vec<u8>>>, String> {
    sqlx::query_scalar("SELECT secret FROM model_keys WHERE account=?")
        .bind(account)
        .fetch_optional(&storage.db)
        .await
        .map_err(|_| DATABASE.into())
}

#[tauri::command]
pub async fn model_credential<R: Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    action: Action,
    endpoint: Endpoint,
    secret: Option<String>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err(DENIED.into());
    }
    ACCESS
        .configure(&storage, action, endpoint, secret, platform::read)
        .await
}

pub async fn attach_credential(storage: &Storage, request: &mut Value) -> Result<(), String> {
    ACCESS.attach(storage, request, platform::read).await
}
