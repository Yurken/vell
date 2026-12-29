//! Session-only MCP connections. The model can reference a granted tool, never a
//! URL, executable, environment variable or credential. Approvals are single-use.
mod http;
mod protocol;
mod stdio;
#[cfg(test)]
mod tests;

use protocol::{Peer, CLOSED};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use tauri::State;
use tokio::{
    sync::{oneshot, watch, Mutex as AsyncMutex},
    time::timeout,
};
use uuid::Uuid;

const UNAUTHORIZED: &str = "该 MCP 工具尚未获准使用。";
const STALE: &str = "工具请求已结束。";
const TIMEOUT: &str = "MCP 服务超时。";

#[derive(Deserialize)]
pub struct Config {
    name: String,
    transport: String,
    url: Option<String>,
    token: Option<String>,
    command: Option<String>,
    args: Option<Vec<String>>,
    env: Option<BTreeMap<String, String>>,
}

struct Server {
    name: String,
    local: bool,
    tools: Vec<Value>,
    allowed: HashSet<String>,
    peer: Arc<AsyncMutex<Option<Peer>>>,
    changed: watch::Sender<()>,
}

#[derive(Default)]
struct Registry {
    servers: BTreeMap<String, Server>,
    approvals: BTreeMap<String, (String, oneshot::Sender<bool>)>,
    reset: watch::Sender<()>,
}

#[derive(Default, Clone)]
pub struct ClientState(Arc<Mutex<Registry>>);

pub(crate) struct Grant {
    pub id: String,
    pub server: String,
    pub name: String,
    pub definition: Value,
}

impl ClientState {
    fn registry(&self) -> Result<MutexGuard<'_, Registry>, String> {
        self.0.lock().map_err(|_| "无法读取 MCP 连接状态。".into())
    }

    async fn connect(&self, config: Config) -> Result<Value, String> {
        let name = config.name.trim().to_string();
        if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err("请为 MCP 服务填写简短的名称。".into());
        }
        let mut reset = {
            let state = self.registry()?;
            check_name(&state, &name)?;
            state.reset.subscribe()
        };
        let mut peer = Peer::open(config)?;
        let tools = tokio::select! {
            biased;
            _=reset.changed()=>return Err(CLOSED.into()),
            result=timeout(Duration::from_secs(30),peer.discover())=>result.map_err(|_|TIMEOUT)??,
        };
        let mut registry = self.registry()?;
        if reset.has_changed().unwrap_or(true) {
            return Err(CLOSED.into());
        }
        check_name(&registry, &name)?;
        let id = Uuid::new_v4().to_string();
        let response = json!({"id":id,"name":name,"tools":tools});
        registry.servers.insert(
            id,
            Server {
                name,
                local: peer.local,
                tools,
                allowed: HashSet::new(),
                peer: Arc::new(AsyncMutex::new(Some(peer))),
                changed: watch::channel(()).0,
            },
        );
        Ok(response)
    }

    fn allow(&self, id: &str, names: Vec<String>) -> Result<(), String> {
        let mut registry = self.registry()?;
        let next: HashSet<String> = names.into_iter().collect();
        let current = registry.servers.get(id).ok_or(CLOSED)?;
        if next
            .iter()
            .any(|name| !current.tools.iter().any(|t| t["name"] == *name))
        {
            return Err(UNAUTHORIZED.into());
        }
        if current.allowed == next {
            return Ok(());
        }
        let mut count = 0;
        let mut size = 0;
        for (key, server) in &registry.servers {
            let allowed = if key == id { &next } else { &server.allowed };
            count += allowed.len();
            size += server
                .tools
                .iter()
                .filter(|tool| tool["name"].as_str().is_some_and(|n| allowed.contains(n)))
                .map(|tool| tool.to_string().len())
                .sum::<usize>();
        }
        if count > 96 || size > 512 * 1024 {
            return Err("已选工具过多，请缩小范围（最多 96 个，定义合计 512 KiB）。".into());
        }
        let server = registry.servers.get_mut(id).ok_or(CLOSED)?;
        if !server.allowed.is_subset(&next) {
            server.changed.send_replace(());
            registry.approvals.retain(|_, (key, _)| key != id);
        }
        registry.servers.get_mut(id).ok_or(CLOSED)?.allowed = next;
        Ok(())
    }

    fn disconnect(&self, id: Option<&str>) -> Result<(), String> {
        let mut registry = self.registry()?;
        if let Some(id) = id {
            registry.servers.remove(id);
            registry.approvals.retain(|_, (key, _)| key != id);
        } else {
            registry.reset.send_replace(());
            registry.servers.clear();
            registry.approvals.clear();
        }
        Ok(())
    }

    async fn call(&self, id: &str, name: &str, arguments: Value) -> Result<Value, String> {
        validate_args(&arguments)?;
        let (peer, mut changed) = {
            let registry = self.registry()?;
            let server = registry.servers.get(id).ok_or(CLOSED)?;
            if !server.allowed.contains(name) {
                return Err(UNAUTHORIZED.into());
            }
            (server.peer.clone(), server.changed.subscribe())
        };
        let execute = async {
            let mut device = peer.lock().await;
            // Do not reuse a byte stream after an interrupted request. Dropping
            // the transport on cancellation also terminates its child process.
            let mut connection = device.take().ok_or(CLOSED)?;
            let result = connection.invoke(name, arguments).await;
            *device = Some(connection);
            result
        };
        tokio::select! {
            biased;
            _=changed.changed()=>Err(UNAUTHORIZED.into()),
            result=timeout(Duration::from_secs(60),execute)=>result.map_err(|_|TIMEOUT.to_owned())?,
        }
    }

    pub(crate) fn grants(&self, offline: bool) -> Result<Vec<Grant>, String> {
        let registry = self.registry()?;
        let mut grants = Vec::new();
        for (id, server) in &registry.servers {
            if offline && !server.local {
                continue;
            }
            for tool in &server.tools {
                let name = tool["name"].as_str().ok_or(UNAUTHORIZED)?;
                if !server.allowed.contains(name) {
                    continue;
                }
                let safe: String = name
                    .chars()
                    .take(54)
                    .map(|c| {
                        if c.is_ascii_alphanumeric() || c == '-' {
                            c
                        } else {
                            '_'
                        }
                    })
                    .collect();
                let alias = format!("mcp_{}_{}", grants.len() + 1, safe);
                grants.push(Grant{
                    id:id.clone(),server:server.name.clone(),name:name.to_owned(),
                    definition:json!({
                        "name":alias,
                        "description":format!("{} / {}. {}",server.name,name,tool["description"].as_str().unwrap_or_default()),
                        "parameters":tool["inputSchema"]
                    })
                });
            }
        }
        Ok(grants)
    }

    pub(crate) fn request(&self, grant: &Grant, args: Value) -> Result<Approval, String> {
        validate_args(&args)?;
        let mut registry = self.registry()?;
        if !registry
            .servers
            .get(&grant.id)
            .is_some_and(|s| s.allowed.contains(&grant.name))
        {
            return Err(UNAUTHORIZED.into());
        }
        let id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        registry
            .approvals
            .insert(id.clone(), (grant.id.clone(), tx));
        Ok(Approval {
            state: self.clone(),
            id: id.clone(),
            server: grant.id.clone(),
            name: grant.name.clone(),
            event: json!({"type":"mcp_approval","id":id,"server":grant.server,"tool":grant.name,"arguments":args}),
            rx,
        })
    }

    fn approve(&self, id: &str, allow: bool) -> Result<(), String> {
        let (_, channel) = self.registry()?.approvals.remove(id).ok_or(STALE)?;
        channel.send(allow).map_err(|_| STALE.into())
    }
}

fn check_name(state: &Registry, name: &str) -> Result<(), String> {
    if state.servers.len() >= 16 {
        return Err("已连接 16 个服务，请先断开不用的连接。".into());
    }
    if state.servers.values().any(|s| s.name == name) {
        return Err("服务名称已存在。".into());
    }
    Ok(())
}

fn validate_args(args: &Value) -> Result<(), String> {
    if !args.is_object() || args.to_string().len() > 65536 {
        return Err("工具参数需要是 JSON 对象，大小不超过 64 KiB。".into());
    }
    // Small Tauri channel messages may use object literals instead of JSON.parse.
    // Ensure the arguments the user sees match exactly what will be executed.
    fn safe(value: &Value) -> bool {
        match value {
            Value::Object(map) => !map.contains_key("__proto__") && map.values().all(safe),
            Value::Array(rows) => rows.iter().all(safe),
            Value::Number(n) if n.is_i64() || n.is_u64() => n
                .as_i64()
                .is_some_and(|i| i.unsigned_abs() <= 9_007_199_254_740_991),
            _ => true,
        }
    }
    if !safe(args) {
        return Err("工具参数无法在确认窗口中准确显示。".into());
    }
    Ok(())
}

pub(crate) struct Approval {
    pub event: Value,
    state: ClientState,
    id: String,
    server: String,
    name: String,
    rx: oneshot::Receiver<bool>,
}
impl Approval {
    pub async fn execute(mut self) -> Result<Value, String> {
        match timeout(Duration::from_secs(90), &mut self.rx).await {
            Ok(Ok(true)) => {
                self.state
                    .call(&self.server, &self.name, self.event["arguments"].clone())
                    .await
            }
            Ok(Ok(false)) => Err("已拒绝调用 MCP 工具。".into()),
            Ok(Err(_)) => Err(UNAUTHORIZED.into()),
            Err(_) => Err("MCP 工具确认已超时。".into()),
        }
    }
}
impl Drop for Approval {
    fn drop(&mut self) {
        if let Ok(mut registry) = self.state.registry() {
            registry.approvals.remove(&self.id);
        }
    }
}

#[tauri::command]
pub async fn mcp_connect(state: State<'_, ClientState>, config: Config) -> Result<Value, String> {
    state.connect(config).await
}
#[tauri::command]
pub fn mcp_allow(
    state: State<'_, ClientState>,
    id: String,
    tools: Vec<String>,
) -> Result<(), String> {
    state.allow(&id, tools)
}
#[tauri::command]
pub fn mcp_disconnect(state: State<'_, ClientState>, id: Option<String>) -> Result<(), String> {
    state.disconnect(id.as_deref())
}
#[tauri::command]
pub async fn mcp_call(
    state: State<'_, ClientState>,
    id: String,
    name: String,
    arguments: Value,
) -> Result<Value, String> {
    state.call(&id, &name, arguments).await
}
#[tauri::command]
pub fn mcp_approve(state: State<'_, ClientState>, id: String, allow: bool) -> Result<(), String> {
    state.approve(&id, allow)
}
