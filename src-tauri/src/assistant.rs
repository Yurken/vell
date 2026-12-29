// Each request owns a private, disposable DSH process. It has no workspace writer.
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::PathBuf, process::Stdio, sync::Mutex, time::Duration};
use tauri::{ipc::Channel, AppHandle, Manager, State, Url};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::oneshot,
    time::timeout,
};

#[path = "assistant_scope.rs"]
mod scope;

const LIMIT: usize = 1024 * 1024;
const KEYS: [&str; 4] = ["projectId", "sessionId", "taskId", "attempt"];

struct Active {
    id: String,
    stop: Option<oneshot::Sender<()>>,
}
#[derive(Default)]
pub struct AssistantState(Mutex<Option<Active>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Endpoint {
    base_url: String,
    offline: bool,
}

fn validate(input: &Value) -> Result<(), String> {
    let config: Endpoint = serde_json::from_value(input.clone()).map_err(|_| "请先设置模型地址")?;
    let url = Url::parse(&config.base_url).map_err(|_| "模型地址格式不正确")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.host_str().is_none()
        || (!local && (config.offline || url.scheme() != "https"))
    {
        return Err("离线模式仅允许本机地址，远程模型须使用 HTTPS".into());
    }
    if input["v"] != 1
        || input["type"] != "start"
        || input["attempt"] != 1
        || ["model", "prompt", "projectId", "sessionId", "taskId"]
            .iter()
            .any(|k| input[k].as_str().is_none_or(|s| s.trim().is_empty()))
        || input.to_string().len() > LIMIT
    {
        return Err("请求无效或超过 1 MiB，请缩小选区".into());
    }
    Ok(())
}

fn dev_node() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .filter(|p| p.is_absolute())
        .map(|p| p.join(if cfg!(windows) { "node.exe" } else { "node" }))
        .find(|p| p.is_file())
}

fn binaries(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| "找不到应用资源")?
        .join("runtime");
    let node = root.join(if cfg!(windows) { "node.exe" } else { "node" });
    let script = root.join("vell.mjs");
    if cfg!(debug_assertions) {
        let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../runtime/dist/vell.mjs");
        if script.is_file() {
            return Ok((dev_node().ok_or("开发环境未找到 Node")?, script));
        }
    }
    if !script.is_file() || !node.is_file() {
        return Err("模型运行组件尚未安装，本地编辑不受影响".into());
    }
    Ok((node, script))
}

fn valid_usage(value: &Value) -> bool {
    let Some(fields) = value.as_object() else {
        return false;
    };
    let count = |name: &str| {
        fields
            .get(name)
            .is_none_or(|v| v.as_u64().is_some_and(|n| n <= 9_007_199_254_740_991))
    };
    fields
        .keys()
        .all(|k| matches!(k.as_str(), "calls" | "input" | "output" | "partial"))
        && matches!(value["calls"].as_u64(), Some(1..=6))
        && (fields.contains_key("input") || fields.contains_key("output"))
        && count("input")
        && count("output")
        && fields.get("partial").is_none_or(Value::is_boolean)
}

fn verify(event: &Value, request: &Value, seq: u64) -> Result<bool, String> {
    if event["v"] != 1 || event["seq"] != seq || KEYS.iter().any(|k| event[k] != request[k]) {
        return Err("已拒绝过期或不属于当前请求的事件".into());
    }
    match event["type"].as_str() {
        Some("done" | "cancelled" | "error") => Ok(true),
        Some("started" | "delta") => Ok(false),
        Some("proposal") if request["tools"] != false && request["matrix"].is_null() => Ok(false),
        Some("usage") if valid_usage(&event["usage"]) => Ok(false),
        Some("tool") if scope::permitted(event, request) => Ok(false),
        _ => Err("已停止未授权的助手操作".into()),
    }
}

async fn execute(
    node: PathBuf,
    script: PathBuf,
    request: &Value,
    send: impl Fn(Value) -> Result<(), String>,
) -> Result<(), String> {
    let mut cmd = Command::new(node);
    cmd.arg(&script)
        .env_clear()
        .current_dir(script.parent().ok_or("运行组件路径无效")?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
        if let Some(root) = std::env::var_os("SystemRoot") {
            cmd.env("SystemRoot", root);
        }
    }
    let mut child = cmd.spawn().map_err(|_| "无法启动 Vell 运行组件")?;
    let mut writer = child.stdin.take().ok_or("无法写入请求")?;
    let mut lines = BufReader::new(child.stdout.take().ok_or("无法读取回复")?).lines();
    let mut seq = 0u64;
    let mut total = 0usize;
    loop {
        let raw = lines
            .next_line()
            .await
            .map_err(|_| "回复读取失败")?
            .ok_or("运行组件意外退出，请重试")?;
        total += raw.len();
        if raw.len() > LIMIT || total > LIMIT * 12 {
            return Err("回复过长，已停止任务".into());
        }
        let event: Value = serde_json::from_str(&raw).map_err(|_| "回复格式无效")?;
        if seq == 0 {
            let tools = event["tools"].as_array().ok_or("无法确认工具清单")?;
            if event["v"] != 1
                || event["type"] != "ready"
                || tools.len() != scope::NAMES.len()
                || scope::NAMES
                    .iter()
                    .any(|name| !tools.contains(&json!(name)))
            {
                return Err("运行组件或工具清单不匹配".into());
            }
            writer
                .write_all(format!("{request}\n").as_bytes())
                .await
                .map_err(|_| "请求发送失败")?;
        } else {
            let done = verify(&event, request, seq)?;
            send(event)?;
            if done {
                break;
            }
        }
        seq += 1;
    }
    drop(writer);
    let _ = child.kill().await;
    Ok(())
}

#[tauri::command]
pub async fn start_assistant(
    app: AppHandle,
    state: State<'_, AssistantState>,
    request: Value,
    on_event: Channel<Value>,
) -> Result<(), String> {
    validate(&request)?;
    let mut request = request;
    crate::credentials::attach_credential(&mut request)?;
    validate(&request)?;
    let (node, script) = binaries(&app)?;
    let (sender, mut receiver) = oneshot::channel();
    {
        let mut active = state.0.lock().map_err(|_| "无法读取任务状态")?;
        if active.is_some() {
            return Err("请等待当前任务结束".into());
        }
        *active = Some(Active {
            id: request["taskId"].as_str().unwrap_or_default().to_owned(),
            stop: Some(sender),
        });
    }
    let result = tokio::select! {
        biased;
        _=&mut receiver=> Err("任务已停止".to_string()),
        result=timeout(Duration::from_secs(180),execute(node,script,&request,|e|on_event.send(e).map_err(|_|"窗口已关闭".to_string())))=>
            result.unwrap_or_else(|_| Err("等待模型超时".to_string()))
    };
    *state.0.lock().map_err(|_| "无法清除任务状态")? = None;
    result
}

#[tauri::command]
pub fn stop_assistant(state: State<'_, AssistantState>, task_id: String) -> Result<(), String> {
    let mut active = state.0.lock().map_err(|_| "无法读取任务状态")?;
    if let Some(task) = active.as_mut().filter(|t| t.id == task_id) {
        if let Some(stop) = task.stop.take() {
            let _ = stop.send(());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request() -> Value {
        json!({"v":1,"type":"start","sessionId":"s","projectId":"p","taskId":"t","attempt":1,
            "model":"model","offline":true,"baseUrl":"http://127.0.0.1:8080/v1","prompt":"问题"})
    }
    #[test]
    fn rejects_unsafe_destinations() {
        let mut r = request();
        assert!(validate(&r).is_ok());
        r["baseUrl"] = json!("https://remote.invalid");
        assert!(validate(&r).is_err());
        r["offline"] = json!(false);
        assert!(validate(&r).is_ok());
        for url in [
            "http://remote.invalid",
            "https://user@remote.invalid",
            "file:///tmp/file",
            "https://example.org/?key=1",
        ] {
            r["baseUrl"] = json!(url);
            assert!(validate(&r).is_err())
        }
    }
    #[test]
    fn validates_provider_usage() {
        assert!(valid_usage(&json!({"calls":1,"input":0,"output":12})));
        assert!(valid_usage(&json!({"calls":2,"input":43,"partial":true})));
        for invalid in [
            json!({"calls":1}),
            json!({"calls":7,"output":1}),
            json!({"calls":1,"input":-1}),
            json!({"calls":1,"output":2.5}),
            json!({"calls":1,"output":1,"raw":"unexpected"}),
        ] {
            assert!(!valid_usage(&invalid));
        }
    }
    #[test]
    fn rejects_replays_and_unexpected_tools() {
        let mut r = request();
        r["page"] = json!({"number":1,"text":"示例"});
        let mut e = r.clone();
        e["seq"] = json!(1);
        e["type"] = json!("tool");
        e["name"] = json!("read_page");
        assert_eq!(verify(&e, &r, 1), Ok(false));
        assert!(verify(&e, &r, 2).is_err());
        e["name"] = json!("shell");
        assert!(verify(&e, &r, 1).is_err());
        e["type"] = json!("done");
        e["projectId"] = json!("other");
        assert!(verify(&e, &r, 1).is_err());
    }
}

#[cfg(test)]
#[path = "assistant_integration.rs"]
mod integration;
