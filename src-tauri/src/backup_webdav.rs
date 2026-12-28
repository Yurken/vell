//! Optional manual transfers. Credentials live only for one explicit request; no redirects,
//! ambient proxies, stored accounts, remote paths from responses or automatic sync.
use super::{entries, write_file, Storage, INVALID};
use reqwest::{
    redirect::Policy, Client, ClientBuilder, Method, RequestBuilder, Response, StatusCode, Url,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::fs;

const LIMIT: usize = 128 * 1024 * 1024;
const LARGE: &str = "WebDAV 备份上限为 128 MiB，请使用本地备份。";
const BAD: &str = "请填写 HTTPS 目录地址和本次授权信息，地址中不能包含凭据或参数。";
const IO: &str = "WebDAV 连接中断，请检查网络和服务器地址。";
const NO_REPLACE: &str = "远端已有同名备份，未覆盖。";
const LIST: &str = "无法读取 WebDAV 备份清单。";
const TEMP: &str = "无法创建临时备份，请检查本地可用空间。";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Account {
    server: String,
    username: String,
    password: String,
}

pub struct Dav {
    client: Client,
    pub folder: Url,
    account: Account,
}

fn destination(server: &str) -> Result<Url, String> {
    if !server.starts_with("https://")
        || server.len() > 2048
        || server.contains(['@', '\\', '?', '#', '%'])
        || server.chars().any(char::is_control)
        || server.split('/').any(|s| matches!(s, "." | ".."))
    {
        return Err(BAD.into());
    }
    let mut url = Url::parse(server).map_err(|_| BAD)?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(BAD.into());
    }
    url.path_segments_mut()
        .map_err(|_| BAD)?
        .pop_if_empty()
        .push("Vell-v1")
        .push("");
    Ok(url)
}

fn builder() -> ClientBuilder {
    Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(180))
}

fn valid_name(file: &str) -> bool {
    let Some((time, hash)) = file.strip_suffix(".vell").and_then(|s| s.split_once('-')) else {
        return false;
    };
    time.len() == 13
        && time.bytes().all(|b| b.is_ascii_digit())
        && hash.len() == 64
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

fn response_error(status: StatusCode) -> String {
    match status.as_u16() {
        300..=399 => "WebDAV 不跟随重定向，请直接填写最终 HTTPS 目录。".into(),
        401 | 403 => "WebDAV 授权失败，请检查账号与应用密码。".into(),
        412 => NO_REPLACE.into(),
        507 => "WebDAV 空间不足。".into(),
        _ => format!("WebDAV 请求未完成（{}）。", status.as_u16()),
    }
}

async fn get_bytes(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    let oversized = if limit == LIMIT { LARGE } else { LIST };
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(oversized.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| IO)? {
        if bytes.len() + chunk.len() > limit {
            return Err(oversized.into());
        }
        bytes.extend_from_slice(&chunk)
    }
    Ok(bytes)
}

impl Dav {
    pub fn new(account: Account) -> Result<Self, String> {
        let folder = destination(&account.server)?;
        if account.username.trim().is_empty()
            || account.password.is_empty()
            || account.username.contains(':')
            || account
                .username
                .chars()
                .chain(account.password.chars())
                .any(char::is_control)
        {
            return Err(BAD.into());
        }
        let client = builder().https_only(true).build().map_err(|_| IO)?;
        Ok(Self {
            folder,
            client,
            account,
        })
    }
    fn request(&self, method: Method, url: &Url) -> RequestBuilder {
        self.client
            .request(method, url.clone())
            .basic_auth(&self.account.username, Some(&self.account.password))
    }
    fn file(&self, name: &str) -> Result<Url, String> {
        if !valid_name(name) {
            return Err(INVALID.into());
        }
        self.folder.join(name).map_err(|_| BAD.into())
    }
    pub async fn list(&self) -> Result<Vec<String>, String> {
        let response = self
            .request(Method::from_bytes(b"PROPFIND").unwrap(), &self.folder)
            .header("Depth", "1")
            .header("Content-Type", "application/xml")
            .body(
                r#"<D:propfind xmlns:D="DAV:"><D:prop><D:getcontentlength/></D:prop></D:propfind>"#,
            )
            .send()
            .await
            .map_err(|_| IO)?;
        match response.status().as_u16() {
            404 => Ok(vec![]),
            207 => names(&get_bytes(response, 2 * 1024 * 1024).await?, &self.folder),
            _ => Err(response_error(response.status())),
        }
    }
    async fn fetch(&self, name: &str) -> Result<Vec<u8>, String> {
        let response = self
            .request(Method::GET, &self.file(name)?)
            .send()
            .await
            .map_err(|_| IO)?;
        if response.status() != StatusCode::OK {
            return Err(response_error(response.status()));
        }
        let bytes = get_bytes(response, LIMIT).await?;
        if !name.ends_with(&format!("-{:x}.vell", Sha256::digest(&bytes))) {
            return Err(INVALID.into());
        }
        Ok(bytes)
    }
    pub async fn download(&self, name: &str) -> Result<tempfile::TempDir, String> {
        let bytes = self.fetch(name).await?;
        let dir = tempfile::tempdir().map_err(|_| TEMP)?;
        fs::write(dir.path().join("copy.vell"), bytes)
            .await
            .map_err(|_| TEMP)?;
        Ok(dir)
    }
    async fn put(&self, name: &str, bytes: Vec<u8>) -> Result<(), String> {
        let file = self.file(name)?;
        let folder = self
            .request(Method::from_bytes(b"MKCOL").unwrap(), &self.folder)
            .send()
            .await
            .map_err(|_| IO)?;
        if !matches!(folder.status().as_u16(), 201 | 405) {
            return Err(response_error(folder.status()));
        }
        let prior = self
            .request(Method::HEAD, &file)
            .send()
            .await
            .map_err(|_| IO)?;
        if prior.status().is_success() {
            return Err(NO_REPLACE.into());
        }
        if prior.status() != StatusCode::NOT_FOUND {
            return Err(response_error(prior.status()));
        }
        let saved = self
            .request(Method::PUT, &file)
            .header("If-None-Match", "*")
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(|_| IO)?;
        if saved.status() != StatusCode::CREATED {
            return Err(response_error(saved.status()));
        }
        self.fetch(name)
            .await
            .map_err(|_| "已上传，但回读校验失败。请核对服务器中的副本。")?;
        Ok(())
    }
    pub async fn upload(&self, storage: &Storage, manifest: &str) -> Result<String, String> {
        let size = entries(manifest)?
            .iter()
            .fold(43 + manifest.len(), |n, f| n.saturating_add(f.size));
        if size > LIMIT {
            return Err(LARGE.into());
        }
        let dir = tempfile::tempdir().map_err(|_| TEMP)?;
        let path = dir.path().join("copy.vell");
        write_file(storage, manifest, &path).await?;
        let bytes = fs::read(path).await.map_err(|_| TEMP)?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| "请检查系统时间。")?;
        let name = format!("{}-{:x}.vell", now.as_millis(), Sha256::digest(&bytes));
        self.put(&name, bytes).await?;
        Ok(name)
    }
}

// Treat remote XML solely as a list of candidate names. A returned href is never fetched.
fn names(xml: &[u8], folder: &Url) -> Result<Vec<String>, String> {
    use quick_xml::{events::Event, Reader};
    let mut reader = Reader::from_reader(xml);
    let mut result = BTreeSet::new();
    let mut depth = 0u32;
    let mut href = false;
    loop {
        match reader.read_event().map_err(|_| LIST)? {
            Event::Start(e) => {
                depth += 1;
                if depth > 32 {
                    return Err(LIST.into());
                }
                href = e.local_name().as_ref() == b"href";
            }
            Event::End(_) => {
                href = false;
                depth = depth.saturating_sub(1);
            }
            Event::Text(s) if href => {
                let value = s.decode().map_err(|_| LIST)?;
                let Ok(url) = folder.join(value.trim()) else {
                    continue;
                };
                if url.origin() != folder.origin()
                    || url.query().is_some()
                    || url.fragment().is_some()
                {
                    continue;
                }
                if let Some(name) = url
                    .path()
                    .strip_prefix(folder.path())
                    .filter(|name| valid_name(name))
                {
                    result.insert(name.to_string());
                }
            }
            Event::DocType(_) => return Err(LIST.into()),
            Event::Eof => break,
            _ => {}
        }
    }
    if depth != 0 {
        return Err(LIST.into());
    }
    Ok(result.into_iter().rev().collect())
}

#[cfg(test)]
#[path = "backup_webdav_tests.rs"]
mod tests;
