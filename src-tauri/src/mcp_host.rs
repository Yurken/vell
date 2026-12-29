//! Vell's local MCP endpoint. Only the active workspace window handles research data.
//! The transport gets a fresh capability and a fresh callback channel on every start.
mod http;
#[cfg(test)]
mod tests;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    net::Ipv4Addr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{ipc::Channel, State};
use tokio::{
    net::TcpListener,
    sync::{oneshot, Mutex as AsyncMutex},
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use uuid::Uuid;

const MAX_CONNECTIONS: usize = 16;
const REPLY_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Default)]
pub struct HostState(AsyncMutex<Option<Server>>);

struct Server {
    bridge: Arc<Bridge>,
    stop: oneshot::Sender<()>,
    task: JoinHandle<TcpListener>,
}

struct Bridge {
    session: String,
    authority: String,
    token_hash: [u8; 32],
    requests: Channel<Value>,
    pending: Mutex<HashMap<String, oneshot::Sender<Value>>>,
}

// A client disconnect, failed IPC send or timeout must also release its slot.
struct Pending<'a> {
    bridge: &'a Bridge,
    id: String,
}

impl Drop for Pending<'_> {
    fn drop(&mut self) {
        if let Ok(mut waiting) = self.bridge.pending.lock() {
            waiting.remove(&self.id);
        }
    }
}

impl Bridge {
    async fn forward(&self, message: Value) -> Result<Value, hyper::StatusCode> {
        use hyper::StatusCode;
        let (tx, rx) = oneshot::channel();
        // Different MCP clients can legitimately send the same JSON-RPC id.
        let ticket = Pending {
            bridge: self,
            id: Uuid::new_v4().to_string(),
        };
        self.pending
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
            .insert(ticket.id.clone(), tx);
        let mut envelope = json!({"session": self.session, "id": ticket.id});
        envelope["message"] = message;
        self.requests
            .send(envelope)
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        timeout(REPLY_TIMEOUT, rx)
            .await
            .map_err(|_| StatusCode::GATEWAY_TIMEOUT)?
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
    }
}

async fn serve(
    listener: TcpListener,
    bridge: Arc<Bridge>,
    mut stop: oneshot::Receiver<()>,
) -> TcpListener {
    let mut connections = JoinSet::new();
    loop {
        tokio::select! {
            biased;
            _ = &mut stop => break,
            _ = connections.join_next(), if !connections.is_empty() => {},
            result = listener.accept(), if connections.len() < MAX_CONNECTIONS => {
                match result {
                    Ok((stream, _)) => {
                        connections.spawn(http::serve_one(stream, bridge.clone()));
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
                }
            }
        }
    }
    // Do not release the listening port while an old connection is still alive.
    connections.shutdown().await;
    listener
}

impl Server {
    async fn close(self) -> Option<TcpListener> {
        let _ = self.stop.send(());
        self.task.await.ok()
    }
}

impl HostState {
    async fn start(&self, requests: Channel<Value>, port: u16) -> Result<Value, String> {
        let mut slot = self.0.lock().await;
        // Replacing a capability on the same fixed port must not leave a gap in
        // which the OS could assign the port to another listener or client.
        let previous = match slot.take() {
            Some(server) => server.close().await,
            None => None,
        };
        let listener = match previous {
            Some(listener) if listener.local_addr().is_ok_and(|addr| addr.port() == port) => {
                listener
            }
            _ => TcpListener::bind((Ipv4Addr::LOCALHOST, port))
                .await
                .map_err(|_| "无法监听本机端口，请选择其他端口。")?,
        };
        let address = listener.local_addr().map_err(|_| "无法读取本机端口。")?;
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let bridge = Arc::new(Bridge {
            session: Uuid::new_v4().to_string(),
            authority: address.to_string(),
            token_hash: Sha256::digest(token.as_bytes()).into(),
            requests,
            pending: Mutex::default(),
        });
        let result = json!({
            "url": format!("http://{address}/mcp"),
            "token": token,
            "session": bridge.session
        });
        let (stop, rx) = oneshot::channel();
        let task = tokio::spawn(serve(listener, bridge.clone(), rx));
        *slot = Some(Server { bridge, stop, task });
        Ok(result)
    }

    async fn reply(&self, session: &str, id: &str, response: Value) -> Result<(), String> {
        let slot = self.0.lock().await;
        let server = slot
            .as_ref()
            .filter(|s| s.bridge.session == session)
            .ok_or("MCP 连接已关闭。")?;
        let sender = server
            .bridge
            .pending
            .lock()
            .map_err(|_| "无法读取 MCP 请求。")?
            .remove(id)
            .ok_or("MCP 请求已结束。")?;
        sender.send(response).map_err(|_| "MCP 请求已取消。".into())
    }

    async fn stop(&self, session: Option<&str>) {
        let mut slot = self.0.lock().await;
        if let Some(id) = session {
            if slot.as_ref().is_none_or(|s| s.bridge.session != id) {
                return;
            }
        }
        if let Some(previous) = slot.take() {
            drop(previous.close().await);
        }
    }
}

#[tauri::command]
pub async fn mcp_listen(
    state: State<'_, HostState>,
    requests: Channel<Value>,
    port: u16,
) -> Result<Value, String> {
    state.start(requests, port).await
}

#[tauri::command]
pub async fn mcp_reply(
    state: State<'_, HostState>,
    session: String,
    id: String,
    response: Value,
) -> Result<(), String> {
    state.reply(&session, &id, response).await
}

#[tauri::command]
pub async fn mcp_stop(state: State<'_, HostState>, session: Option<String>) -> Result<(), String> {
    state.stop(session.as_deref()).await;
    Ok(())
}
