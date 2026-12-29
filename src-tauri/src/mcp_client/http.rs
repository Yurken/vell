use super::{
    protocol::{CLOSED, MALFORMED, MAX_BYTES, MODERN, TOO_LARGE},
    Config,
};
use reqwest::{header, Client, Response, Url};
use serde_json::{json, Value};
use std::time::Duration;
#[path = "headers.rs"]
mod headers;

pub(super) struct Http {
    url: Url,
    client: Client,
    session: Option<header::HeaderValue>,
    pub version: Option<String>,
    routes: headers::Routes,
}

const ADDRESS: &str = "请填写 HTTPS 服务地址或本机 HTTP 地址，不可包含用户名、密码或片段。";

impl Http {
    pub fn open(config: Config) -> Result<(Self, bool), String> {
        let mut url =
            Url::parse(config.url.as_deref().unwrap_or_default().trim()).map_err(|_| ADDRESS)?;
        let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        if !url.username().is_empty()
            || url.password().is_some()
            || url.host_str().is_none()
            || url.fragment().is_some()
            || !(url.scheme() == "https" || local && url.scheme() == "http")
        {
            return Err(ADDRESS.into());
        }
        if url.host_str() == Some("localhost") && url.scheme() == "http" {
            url.set_host(Some("127.0.0.1")).map_err(|_| ADDRESS)?;
        }
        let mut headers = header::HeaderMap::new();
        headers.insert(
            header::CONTENT_TYPE,
            header::HeaderValue::from_static("application/json"),
        );
        headers.insert(
            header::ACCEPT,
            header::HeaderValue::from_static("application/json, text/event-stream"),
        );
        if let Some(token) = config
            .token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let mut value = header::HeaderValue::from_str(&format!("Bearer {token}"))
                .map_err(|_| "MCP 令牌格式无效。")?;
            value.set_sensitive(true);
            headers.insert(header::AUTHORIZATION, value);
        }
        let client = Client::builder()
            .default_headers(headers)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| "无法创建 MCP 客户端。")?;
        Ok((
            Self {
                url,
                client,
                version: None,
                session: None,
                routes: headers::Routes::default(),
            },
            local,
        ))
    }

    pub fn modern(&mut self) {
        self.version = Some(MODERN.into());
        self.session = None;
    }
    pub fn register(&mut self, name: &str, schema: &Value) -> bool {
        self.routes.register(name, schema)
    }
    pub async fn exchange(&mut self, message: Value) -> Result<Value, String> {
        let mut req = self.client.post(self.url.clone());
        if let Some(id) = self.session.as_ref() {
            req = req.header("mcp-session-id", id)
        }
        if let Some(version) = self.version.as_ref() {
            req = req.header("mcp-protocol-version", version)
        }
        if self.version.as_deref() == Some(MODERN) {
            req = req.headers(self.routes.headers(&message)?);
        }
        let response = req
            .body(message.to_string())
            .send()
            .await
            .map_err(|_| "无法连接 MCP 服务，请检查地址和网络。")?;
        if !response.status().is_success() {
            if message["method"] == "initialize"
                && matches!(response.status().as_u16(), 400 | 404 | 405 | 422)
            {
                return Ok(json!({"jsonrpc":"2.0","id":message["id"],"error":{"code":-32601}}));
            }
            return Err(match response.status().as_u16() {
                401 | 403 => "MCP 认证失败，请检查令牌。".into(),
                404 if self.session.is_some() => CLOSED.into(),
                code => format!("MCP 服务返回 HTTP {code}。"),
            });
        }
        if message["method"] == "initialize" {
            if let Some(id) = response.headers().get("mcp-session-id") {
                if id.is_empty()
                    || id.len() > 1024
                    || !id.as_bytes().iter().all(u8::is_ascii_graphic)
                {
                    return Err(MALFORMED.into());
                }
                let mut id = id.clone();
                id.set_sensitive(true);
                self.session = Some(id);
            }
        }
        if message.get("id").is_none() {
            return Ok(Value::Null);
        }
        read(response).await
    }
}

// A stream may stay open after its matching response. Return at the SSE event
// boundary instead of buffering until EOF. Ignore comments and notifications.
#[derive(Default)]
struct Events {
    line: Vec<u8>,
    data: Vec<u8>,
}
impl Events {
    fn push(&mut self, bytes: &[u8]) -> Result<Option<Value>, String> {
        for part in bytes.split_inclusive(|c| *c == b'\n') {
            self.line.extend_from_slice(part);
            if part.last() != Some(&b'\n') {
                continue;
            }
            let line = std::str::from_utf8(&self.line)
                .map_err(|_| MALFORMED)?
                .trim_end_matches(['\n', '\r'])
                .trim_start_matches('\u{feff}');
            if let Some(data) = line
                .strip_prefix("data:")
                .filter(|data| !data.trim().is_empty())
            {
                self.data.extend_from_slice(data.trim_start().as_bytes());
                self.data.push(b'\n');
            } else if line.is_empty() && !self.data.is_empty() {
                let event: Value = serde_json::from_slice(&self.data).map_err(|_| MALFORMED)?;
                self.data.clear();
                if event.get("method").is_none() {
                    return Ok(Some(event));
                }
            }
            self.line.clear();
        }
        Ok(None)
    }
}

async fn read(mut response: Response) -> Result<Value, String> {
    let content = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|s| s.to_str().ok())
        .unwrap_or_default();
    let mime = content.split(';').next().unwrap_or_default().trim();
    let stream = mime.eq_ignore_ascii_case("text/event-stream");
    if !stream && !mime.eq_ignore_ascii_case("application/json") {
        return Err(MALFORMED.into());
    }
    let mut total = 0;
    let mut bytes = Vec::new();
    let mut events = Events::default();
    while let Some(part) = response.chunk().await.map_err(|_| CLOSED)? {
        total += part.len();
        if total > MAX_BYTES {
            return Err(TOO_LARGE.into());
        }
        if stream {
            if let Some(reply) = events.push(&part)? {
                return Ok(reply);
            }
        } else {
            bytes.extend_from_slice(&part)
        }
    }
    if stream {
        return events.push(b"\n\n")?.ok_or_else(|| MALFORMED.into());
    }
    serde_json::from_slice(&bytes).map_err(|_| MALFORMED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragmented_events_ignore_heartbeat_and_notifications() {
        let mut reader = Events::default();
        let body=": heartbeat\r\n\r\ndata: {\"method\":\"notifications/progress\"}\r\n\r\ndata: {\"id\":42,\r\ndata: \"result\":{\"value\":\"一\"}}\r\n\r\n";
        let result = body
            .as_bytes()
            .iter()
            .find_map(|b| reader.push(&[*b]).unwrap())
            .unwrap();
        assert_eq!(result["result"]["value"], "一");
    }
}
