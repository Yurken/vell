//! Request/response MCP over Streamable HTTP or one child process per connection.
use super::{http::Http, stdio::Stdio, Config};
use serde_json::{json, Value};
use std::collections::HashSet;

pub(super) const MAX_BYTES: usize = 4 * 1024 * 1024;
pub(super) const MALFORMED: &str = "MCP 服务返回了无效的消息。";
pub(super) const CLOSED: &str = "MCP 连接已关闭，请重新连接。";
pub(super) const TOO_LARGE: &str = "MCP 响应超过 4 MiB，请缩小查询范围。";
const VERSION: &str = "2025-11-25";
pub(super) const MODERN: &str = "2026-07-28";

enum Transport {
    Http(Http),
    Stdio(Stdio),
}

pub(super) struct Peer {
    transport: Transport,
    seq: u64,
    modern: bool,
    pub local: bool,
}

impl Peer {
    pub fn open(config: Config) -> Result<Self, String> {
        let (transport, local) = match config.transport.as_str() {
            "http" => {
                let (http, local) = Http::open(config)?;
                (Transport::Http(http), local)
            }
            "stdio" => (Transport::Stdio(Stdio::open(config)?), true),
            _ => return Err("MCP 连接类型无效。".into()),
        };
        Ok(Self {
            transport,
            seq: 0,
            modern: false,
            local,
        })
    }

    async fn exchange(&mut self, message: Value) -> Result<Value, String> {
        match &mut self.transport {
            Transport::Http(wire) => wire.exchange(message).await,
            Transport::Stdio(wire) => wire.exchange(message).await,
        }
    }

    async fn request(&mut self, method: &str, mut params: Value) -> Result<Value, String> {
        self.seq += 1;
        if self.modern {
            params["_meta"] = json!({
                "io.modelcontextprotocol/protocolVersion": MODERN,
                "io.modelcontextprotocol/clientInfo":{"name":"Vell","version":env!("CARGO_PKG_VERSION")},
                "io.modelcontextprotocol/clientCapabilities":{}
            });
        }
        let response = self
            .exchange(json!({"jsonrpc":"2.0","id":self.seq,"method":method,"params":params}))
            .await?;
        // Only the initial version probe may change protocol. Never replay a
        // tools/call request, even if the peer responds with a version error.
        if method == "initialize"
            && response["jsonrpc"] == "2.0"
            && matches!(
                response["error"]["code"].as_i64(),
                Some(-32601 | -32600 | -32020 | -32022 | -32602)
            )
        {
            return Ok(Value::Null);
        }
        if response["jsonrpc"] != "2.0"
            || response["id"] != self.seq
            || response.get("method").is_some()
        {
            return Err(MALFORMED.into());
        }
        if response.get("error").is_some() {
            // Error data can contain raw URLs, request headers or credentials.
            return Err(format!("MCP 服务无法执行 {method}，请检查配置和参数。"));
        }
        if !response["result"].is_object() {
            return Err(MALFORMED.into());
        }
        Ok(response["result"].clone())
    }

    async fn negotiate(&mut self) -> Result<Value, String> {
        let hello = self
            .request(
                "initialize",
                json!({
                    "protocolVersion":VERSION,
                    "clientInfo":{"name":"Vell","version":env!("CARGO_PKG_VERSION")},
                    "capabilities":{}
                }),
            )
            .await?;
        if hello.is_null() || hello["protocolVersion"] == MODERN {
            self.modern = true;
            if let Transport::Http(http) = &mut self.transport {
                http.modern();
            }
            let discovery = self.request("server/discover", json!({})).await?;
            if !discovery["supportedVersions"]
                .as_array()
                .is_some_and(|versions| versions.iter().any(|v| v == MODERN))
            {
                return Err("不支持该 MCP 协议版本。".into());
            }
            return Ok(discovery);
        }
        let version = hello["protocolVersion"].as_str().ok_or(MALFORMED)?;
        if !matches!(
            version,
            "2024-11-05" | "2025-03-26" | "2025-06-18" | VERSION
        ) {
            return Err("不支持该 MCP 协议版本。".into());
        }
        if let Transport::Http(http) = &mut self.transport {
            http.version = Some(version.to_owned());
        }
        self.exchange(json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
            .await?;
        Ok(hello)
    }

    pub async fn discover(&mut self) -> Result<Vec<Value>, String> {
        let hello = self.negotiate().await?;
        if !hello["capabilities"]["tools"].is_object() {
            return Err("这个 MCP 服务未提供工具。".into());
        }
        let mut tools = Vec::new();
        let mut names = HashSet::new();
        let mut cursors = HashSet::new();
        let mut params = json!({});
        let mut total = 0;
        for _ in 0..64 {
            let page = self.request("tools/list", params).await?;
            total += page.to_string().len();
            if total > MAX_BYTES {
                return Err(TOO_LARGE.into());
            }
            for t in page["tools"].as_array().ok_or(MALFORMED)? {
                let name = t["name"].as_str().ok_or(MALFORMED)?;
                if name.is_empty()
                    || name.len() > 256
                    || name.chars().any(char::is_control)
                    || t["inputSchema"]["type"] != "object"
                    || !names.insert(name.to_owned())
                {
                    return Err(MALFORMED.into());
                }
                if tools.len() >= 1024 {
                    return Err("一个服务最多可发现 1024 个工具。".into());
                }
                if let Transport::Http(http) = &mut self.transport {
                    if self.modern && !http.register(name, &t["inputSchema"]) {
                        continue;
                    }
                }
                let description: String = t["description"]
                    .as_str()
                    .unwrap_or_default()
                    .chars()
                    .take(2048)
                    .collect();
                tools.push(
                    json!({"name":name,"description":description,"inputSchema":t["inputSchema"]}),
                );
            }
            if page["nextCursor"].is_null() {
                return Ok(tools);
            }
            let cursor = page["nextCursor"].as_str().ok_or(MALFORMED)?;
            if cursor.len() > 4096 || !cursors.insert(cursor.to_owned()) {
                return Err(MALFORMED.into());
            }
            params = json!({"cursor":cursor});
        }
        Err("MCP 工具目录分页过多。".into())
    }

    pub async fn invoke(&mut self, name: &str, arguments: Value) -> Result<Value, String> {
        let result = self
            .request("tools/call", json!({"name":name,"arguments":arguments}))
            .await?;
        if !result["content"].is_array() && !result["structuredContent"].is_object() {
            return Err(MALFORMED.into());
        }
        Ok(result)
    }
}
