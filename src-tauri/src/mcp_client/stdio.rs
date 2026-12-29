use super::{
    protocol::{CLOSED, MALFORMED, MAX_BYTES, TOO_LARGE},
    Config,
};
use serde_json::{json, Value};
use std::process;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
};

pub(super) struct Stdio {
    // Retaining the child handle ensures kill_on_drop also covers aborted discovery.
    _child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Stdio {
    pub fn open(config: Config) -> Result<Self, String> {
        let program = config.command.as_deref().unwrap_or_default().trim();
        if program.is_empty() || program.chars().any(char::is_control) || program.len() > 4096 {
            return Err("请填写本机 MCP 程序路径，启动参数单独填写。".into());
        }
        let mut command = Command::new(program);
        // No shell interpolation or implicit inheritance of provider/API secrets.
        command.args(config.args.unwrap_or_default()).env_clear();
        for name in [
            "PATH",
            "HOME",
            "USER",
            "TMPDIR",
            "LANG",
            "USERPROFILE",
            "SystemRoot",
            "TEMP",
            "TMP",
            "LOCALAPPDATA",
            "APPDATA",
            "PATHEXT",
            "COMSPEC",
        ] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        for (name, value) in config.env.unwrap_or_default() {
            if name.is_empty() || name.contains(['\0', '=']) || value.contains('\0') {
                return Err("MCP 环境变量格式无效。".into());
            }
            command.env(name, value);
        }
        #[cfg(windows)]
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let mut child = command
            .kill_on_drop(true)
            .stdin(process::Stdio::piped())
            .stdout(process::Stdio::piped())
            .stderr(process::Stdio::null())
            .spawn()
            .map_err(|_| "无法启动 MCP 程序，请检查路径和权限。")?;
        Ok(Self {
            input: child.stdin.take().ok_or(CLOSED)?,
            output: BufReader::new(child.stdout.take().ok_or(CLOSED)?),
            _child: child,
        })
    }

    async fn send(&mut self, message: Value) -> Result<(), String> {
        let mut line = message.to_string();
        line.push('\n');
        self.input
            .write_all(line.as_bytes())
            .await
            .map_err(|_| CLOSED)?;
        self.input.flush().await.map_err(|_| CLOSED.into())
    }

    pub async fn exchange(&mut self, message: Value) -> Result<Value, String> {
        let notification = message.get("id").is_none();
        self.send(message).await?;
        if notification {
            return Ok(Value::Null);
        }
        let mut left = MAX_BYTES;
        for _ in 0..128 {
            let mut raw = Vec::new();
            let n = (&mut self.output)
                .take((left + 1) as u64)
                .read_until(b'\n', &mut raw)
                .await
                .map_err(|_| CLOSED)?;
            if n == 0 {
                return Err(CLOSED.into());
            }
            left = left.checked_sub(n).ok_or(TOO_LARGE)?;
            let event: Value = serde_json::from_slice(&raw).map_err(|_| MALFORMED)?;
            if event["jsonrpc"] != "2.0" {
                return Err(MALFORMED.into());
            }
            let Some(method) = event["method"].as_str() else {
                return Ok(event);
            };
            if let Some(id) = event.get("id") {
                let mut response = json!({"jsonrpc":"2.0","id":id});
                if method == "ping" {
                    response["result"] = json!({});
                } else {
                    response["error"] = json!({"code":-32601,"message":"Method not found"});
                }
                self.send(response).await?;
            }
        }
        Err(MALFORMED.into())
    }
}
