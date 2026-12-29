//! The webview can request storage or use of one explicit model configuration.
//! It can never fetch a password, list OS entries or specify a vault account.
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use tauri::{Runtime, Url, Window};

#[cfg(target_os = "macos")]
#[path = "credentials_macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "credentials_windows.rs"]
mod platform;
#[cfg(test)]
#[path = "credentials_tests.rs"]
mod tests;

const INVALID: &str = "系统密钥配置无效，请检查接口、地址和模型。";
const DENIED: &str = "系统密钥授权已失效，请重新设置。";
const FAILED: &str = "系统密钥操作未完成，请检查系统权限。";
const MISSING: &str = "系统密钥不存在，请先为当前配置保存密钥。";
const MAX_BYTES: usize = 2560; // CRED_MAX_CREDENTIAL_BLOB_SIZE

trait Vault {
    fn read(&self, account: &str) -> Result<String, String>;
    fn store(&self, account: &str, secret: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}
struct SystemVault;

#[cfg(not(any(target_os = "macos", windows)))]
impl Vault for SystemVault {
    fn read(&self, _: &str) -> Result<String, String> {
        Err(FAILED.into())
    }
    fn store(&self, _: &str, _: &str) -> Result<(), String> {
        Err(FAILED.into())
    }
    fn delete(&self, _: &str) -> Result<(), String> {
        Err(FAILED.into())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Endpoint {
    provider: String,
    base_url: String,
    model: String,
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

#[derive(Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Store,
    Use,
    Delete,
    Revoke,
}

struct Grant {
    token: String,
    account: String,
    fingerprint: [u8; 32],
}

#[derive(Default)]
struct Session {
    unlocked: bool,
    generation: u64,
    grant: Option<Grant>,
}
impl Session {
    fn clear(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.grant = None;
    }
    fn require(&self) -> Result<u64, String> {
        self.unlocked
            .then_some(self.generation)
            .ok_or_else(|| DENIED.into())
    }
}

static SESSION: Mutex<Session> = Mutex::new(Session {
    unlocked: false,
    generation: 0,
    grant: None,
});
static OPERATION: Mutex<()> = Mutex::new(());

pub fn set_unlocked(unlocked: bool) {
    if let Ok(mut state) = SESSION.lock() {
        state.unlocked = unlocked;
        if !unlocked {
            state.clear();
        }
    }
}

fn fingerprint(secret: &str) -> Result<[u8; 32], String> {
    if secret.is_empty()
        || secret.len() > MAX_BYTES
        || secret.trim() != secret
        || secret.chars().any(char::is_control)
    {
        return Err("系统密钥格式或长度无效。".into());
    }
    Ok(Sha256::digest(secret.as_bytes()).into())
}

fn configure(
    session: &Mutex<Session>,
    vault: &impl Vault,
    action: Action,
    endpoint: Endpoint,
    secret: Option<String>,
) -> Result<Option<String>, String> {
    let account = endpoint.account()?;
    let generation = session.lock().map_err(|_| DENIED)?.require()?;
    // Never hold the session lock across OS prompts. A concurrent lock or
    // revocation invalidates the pending grant even after a successful OS call.
    let value = match (action, secret) {
        (Action::Store, Some(secret)) => {
            let value = fingerprint(&secret)?;
            if endpoint.base_url.contains(&secret)
                || endpoint.model == secret
                || (secret.len() >= 6 && endpoint.model.contains(&secret))
            {
                return Err(INVALID.into());
            }
            vault.store(&account, &secret)?;
            Some(value)
        }
        (Action::Use, None) => Some(fingerprint(&vault.read(&account)?)?),
        (Action::Delete, None) => {
            vault.delete(&account)?;
            None
        }
        _ => return Err(DENIED.into()),
    };
    let mut state = session.lock().map_err(|_| DENIED)?;
    if state.require()? != generation {
        return Err(DENIED.into());
    }
    state.clear();
    Ok(value.map(|fingerprint| {
        let token = uuid::Uuid::new_v4().to_string();
        state.grant = Some(Grant {
            account,
            token: token.clone(),
            fingerprint,
        });
        token
    }))
}

#[tauri::command]
pub async fn model_credential<R: Runtime>(
    window: Window<R>,
    action: Action,
    endpoint: Option<Endpoint>,
    secret: Option<String>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err(DENIED.into());
    }
    if action == Action::Revoke {
        SESSION.lock().map_err(|_| DENIED)?.clear();
        return Ok(None);
    }
    if !window.is_focused().unwrap_or(false) {
        return Err(DENIED.into());
    }
    let _guard = OPERATION
        .try_lock()
        .map_err(|_| "系统密钥正在处理，请稍后重试。")?;
    configure(
        &SESSION,
        &SystemVault,
        action,
        endpoint.ok_or(INVALID)?,
        secret,
    )
}

fn attach(session: &Mutex<Session>, vault: &impl Vault, request: &mut Value) -> Result<(), String> {
    let data = request.as_object_mut().ok_or(DENIED)?;
    let Some(token) = data.remove("credentialToken") else {
        return Ok(());
    };
    let token = token.as_str().ok_or(DENIED)?;
    if data.get("apiKey").and_then(Value::as_str) != Some("") {
        return Err(DENIED.into());
    }
    let field = |key: &str| {
        data.get(key)
            .and_then(Value::as_str)
            .map(str::to_owned)
            .ok_or(DENIED)
    };
    let account = Endpoint {
        provider: field("provider")?,
        base_url: field("baseUrl")?,
        model: field("model")?,
    }
    .account()?;
    let expected = {
        let state = session.lock().map_err(|_| DENIED)?;
        let generation = state.require()?;
        let grant = state
            .grant
            .as_ref()
            .filter(|g| g.account == account && g.token == token)
            .ok_or(DENIED)?;
        (generation, grant.fingerprint)
    };
    let secret = vault.read(&account)?;
    let state = session.lock().map_err(|_| DENIED)?;
    if state.require()? != expected.0 || fingerprint(&secret)? != expected.1 {
        return Err(DENIED.into());
    }
    data.insert("apiKey".into(), Value::String(secret));
    Ok(())
}

pub fn attach_credential(request: &mut Value) -> Result<(), String> {
    attach(&SESSION, &SystemVault, request)
}
