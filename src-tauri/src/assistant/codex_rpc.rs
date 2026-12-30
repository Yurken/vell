//! One bounded stdio connection per request. No socket, persistent session or CLI
//! diagnostics cross the desktop bridge. Drop kills the child on every exit path.
use super::codex_process;
use serde_json::{json, Value};
use std::{collections::VecDeque, path::Path};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    process::Child,
};

const CLOSED: &str = "与 Codex CLI 的连接已中断，请检查安装和登录状态。";
const INVALID: &str = "无法读取 Codex CLI 响应，请更新后再试。";
const LARGE: &str = "本轮 Codex 响应过长，请缩小资料范围。";
pub(super) const ISOLATION: &str = "当前 Codex CLI 无法启动隔离会话，请更新 CLI 或切换模型。";

// Do not echo CLI diagnostics. They may include account or connection details.
pub(super) fn routing_error(error: &Value) -> Option<&'static str> {
    error["message"]
        .as_str()
        .filter(|s| s.contains("workspace routing discovery failed"))
        .map(|_| "Codex 无法连接工作区服务，请检查网络或代理设置后重试。")
}

pub(crate) struct Session {
    pub rpc: Rpc,
    _child: Child,
    directory: tempfile::TempDir,
}

impl Session {
    pub fn start(path: &Path) -> Result<Self, String> {
        let directory = tempfile::Builder::new()
            .prefix("vell-codex-")
            .tempdir()
            .map_err(|_| "无法准备 Codex 临时工作目录。")?;
        let mut child = codex_process::spawn(path, directory.path())?;
        let rpc = Rpc::new(
            child.stdin.take().ok_or(CLOSED)?,
            child.stdout.take().ok_or(CLOSED)?,
        );
        Ok(Self {
            rpc,
            _child: child,
            directory,
        })
    }
    pub fn cwd(&self) -> &Path {
        self.directory.path()
    }
}

pub(crate) struct Rpc {
    input: Box<dyn AsyncWrite + Send + Unpin>,
    output: BufReader<Box<dyn AsyncRead + Send + Unpin>>,
    sequence: u64,
    remaining: usize,
    pending: VecDeque<Value>,
}

impl Rpc {
    pub fn new(
        input: impl AsyncWrite + Send + Unpin + 'static,
        output: impl AsyncRead + Send + Unpin + 'static,
    ) -> Self {
        Self {
            input: Box::new(input),
            output: BufReader::new(Box::new(output)),
            sequence: 0,
            remaining: 48 * 1024 * 1024,
            pending: VecDeque::new(),
        }
    }
    async fn write(&mut self, message: Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(&message).map_err(|_| INVALID)?;
        if bytes.len() > 12 * 1024 * 1024 {
            return Err("发送内容过大，请缩小范围。".into());
        }
        bytes.push(b'\n');
        self.input.write_all(&bytes).await.map_err(|_| CLOSED)?;
        self.input.flush().await.map_err(|_| CLOSED.into())
    }
    async fn read(&mut self) -> Result<Value, String> {
        // A turn may echo its full data-URI image in a single notification.
        let max = self.remaining.min(16 * 1024 * 1024);
        let mut line = Vec::new();
        let n = (&mut self.output)
            .take((max + 1) as u64)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|_| CLOSED)?;
        if n > max {
            return Err(LARGE.into());
        }
        if n == 0 || !line.ends_with(b"\n") {
            return Err(CLOSED.into());
        }
        self.remaining -= n;
        let frame: Value = serde_json::from_slice(&line).map_err(|_| INVALID)?;
        if !frame.is_object() {
            return Err(INVALID.into());
        }
        Ok(frame)
    }
    pub async fn next(&mut self) -> Result<Value, String> {
        if let Some(value) = self.pending.pop_front() {
            return Ok(value);
        }
        self.read().await
    }
    pub async fn initialize(&mut self) -> Result<(), String> {
        self.call(
            "initialize",
            json!({
               "clientInfo":{"name":"vell","title":"Vell","version":env!("CARGO_PKG_VERSION")},
               "capabilities":{"experimentalApi":true}
            }),
        )
        .await?;
        self.write(json!({"method":"initialized","params":{}}))
            .await
    }
    pub async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let isolated = params["isolatedDynamicTools"] == true;
        self.sequence += 1;
        self.write(json!({"method":method,"id":self.sequence,"params":params}))
            .await?;
        for _ in 0..256 {
            let mut frame = self.read().await?;
            if frame["method"].is_string() {
                if method == "turn/start" {
                    self.pending.push_back(frame);
                } else if !frame["id"].is_null() {
                    return Err(ISOLATION.into());
                }
                continue;
            }
            if frame["id"] != self.sequence {
                return Err(INVALID.into());
            }
            if !frame["error"].is_null() {
                if let Some(message) = routing_error(&frame["error"]) {
                    return Err(message.into());
                }
                return Err(match method {
                    "thread/start" if isolated => ISOLATION,
                    "thread/start" | "thread/resume" => {
                        "无法打开 Codex 对话，请检查登录、模型和目录权限。"
                    }
                    "thread/read" => "无法读取该 Codex 对话，请刷新会话列表。",
                    "thread/archive" => "未能归档 Codex 对话，请确认对话已停止。",
                    "account/read" => "无法检测 Codex 登录，请在终端运行 codex login。",
                    "turn/start" => "无法启动 Codex 任务，请检查所选模型和输入内容。",
                    _ => INVALID,
                }
                .into());
            }
            return frame
                .get_mut("result")
                .map(Value::take)
                .ok_or_else(|| INVALID.into());
        }
        Err(INVALID.into())
    }
    pub async fn respond(&mut self, id: &Value, result: Value) -> Result<(), String> {
        self.write(json!({"id":id,"result":result})).await
    }
    pub async fn interrupt(&mut self, thread: &str, turn: &str) {
        self.sequence += 1;
        let _ = self
            .write(json!({"method":"turn/interrupt","id":self.sequence,
            "params":{"threadId":thread,"turnId":turn}}))
            .await;
    }
}
