//! Request-local agent loop. External tools are supplied as explicit capabilities.
//! No workspace, connection settings, credentials for tools, or shell access here.
use reqwest::Url;
use serde_json::{json, Value};
use std::collections::HashSet;
#[path = "decode.rs"]
pub(super) mod decode;
#[path = "messages.rs"]
pub(super) mod messages;
#[path = "request.rs"]
pub(super) mod request;
#[path = "../assistant_scope.rs"]
mod scope;
#[path = "tools.rs"]
pub(super) mod tools;
#[path = "transport.rs"]
pub(super) mod transport;
#[path = "usage.rs"]
mod usage;

pub(super) use scope::NAMES;
pub(super) const LIMIT: usize = 1_048_576;
const KEYS: [&str; 4] = ["projectId", "sessionId", "taskId", "attempt"];
pub(super) struct Call {
    pub id: String,
    pub name: String,
    pub args: String,
}
pub(super) struct Turn {
    pub text: String,
    pub reasoning: String,
    pub replay: Vec<Value>,
    pub calls: Vec<Call>,
}
pub(super) struct Request {
    pub data: Value,
    url: Url,
    pub external: Vec<External>,
}

// The offline contract adapter never receives a grant or a handle to the desktop.
pub(super) struct External {
    pub definition: Value,
    pub begin: Box<dyn Fn(Value) -> Result<Pending, String> + Send + Sync>,
}
pub(super) struct Pending {
    pub approval: Value,
    pub response:
        std::pin::Pin<Box<dyn std::future::Future<Output = Result<Value, String>> + Send>>,
}

pub(super) fn prepare(mut data: Value) -> Result<Request, String> {
    let url = request::prepare(&mut data)?;
    Ok(Request {
        data,
        url,
        external: Vec::new(),
    })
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
        Some("mcp_approval")
            if request["mcpEnabled"] == true
                && request["tools"] == true
                && request["matrix"].is_null()
                && request["corpus"].is_null()
                && event["arguments"].is_object()
                && event["id"].is_string() =>
        {
            Ok(false)
        }
        Some("proposal") if request["tools"] != false && request["matrix"].is_null() => Ok(false),
        Some("usage") if valid_usage(&event["usage"]) => Ok(false),
        Some("tool")
            if event["name"]
                .as_str()
                .is_some_and(|name| NAMES.contains(&name))
                && scope::permitted(event, request) =>
        {
            Ok(false)
        }
        _ => Err("已停止未授权的助手操作".into()),
    }
}

async fn run(
    task: &Request,
    emit: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    let data = &task.data;
    let provider = data["provider"].as_str().ok_or("未知的模型接口")?;
    let mut allowed: Vec<&str> = tools::allowed(data);
    let mut definitions = tools::definitions(&allowed);
    for external in &task.external {
        allowed.push(
            external.definition["name"]
                .as_str()
                .ok_or("MCP 工具名称无效。")?,
        );
        definitions.push(external.definition.clone());
    }
    let client = transport::client(data)?;
    let mut seen = HashSet::new();
    let mut proposals = tools::Proposals::default();
    let mut history = Vec::new();
    let mut counts = Vec::with_capacity(6);
    for _ in 0..6 {
        let body = messages::payload(data, &definitions, &history);
        let mut decoder = decode::Decoder::new(provider);
        let mut current = usage::CallUsage::new(provider);
        let streamed = transport::stream(&client, &task.url, body, |frame| {
            current.observe(&frame);
            let delta = decoder.push(&frame)?;
            if !delta.is_empty() {
                emit(json!({"type":"delta","text":delta}))?;
            }
            Ok(())
        })
        .await;
        counts.push(current);
        if let Some(total) = usage::aggregate(&counts) {
            emit(json!({"type":"usage","usage":total}))?;
        }
        streamed?;
        // A forged tool anywhere in a response invalidates the whole batch.
        let turn = decoder.finish(&allowed, &mut seen)?;
        if turn.calls.is_empty() {
            return Ok(());
        }
        let mut results = Vec::with_capacity(turn.calls.len());
        for call in &turn.calls {
            tokio::task::yield_now().await;
            results.push(invoke_tool(task, call, &mut proposals, emit).await?);
        }
        history.extend(messages::replay(provider, &turn, &results)?);
    }
    Err("本次请求超过六轮，已停止调用模型。".into())
}

pub(super) async fn invoke_tool(
    task: &Request,
    call: &Call,
    proposals: &mut tools::Proposals,
    emit: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<tools::ToolResult, String> {
    let mut result = if let Some(tool) = task
        .external
        .iter()
        .find(|t| t.definition["name"] == call.name)
    {
        let args = serde_json::from_str(&call.args).map_err(|_| "模型给出的 MCP 参数无效。")?;
        let pending = (tool.begin)(args)?;
        emit(pending.approval)?;
        let result = pending.response.await?;
        external_result(result)
    } else {
        tools::run(&task.data, call, proposals)
    };
    for event in result.events.drain(..) {
        emit(event)?;
    }

    Ok(result)
}

fn external_result(result: Value) -> tools::ToolResult {
    // Only tool output belongs in model context. In particular, _meta and
    // embedded UI/resource bytes are not a second model instruction channel.
    let mut output = json!({"isError":result["isError"]==true});
    if let Some(structured) = result["structuredContent"].as_object() {
        output["structuredContent"] = json!(structured);
    } else {
        let text: Vec<_> = result["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|item| item["type"] == "text")
            .filter_map(|item| item["text"].as_str())
            .collect();
        if text.is_empty() {
            output["content"] = json!("工具未返回可供模型读取的文本。");
        } else {
            output["content"] = json!(text);
        }
    }
    let text = output.to_string();
    if text.len() > 65536 {
        return tools::ToolResult {
            text: "MCP 结果超过 64 KiB，未发送给模型，请缩小查询范围。".into(),
            error: true,
            events: vec![],
        };
    }
    tools::ToolResult {
        text,
        error: result["isError"] == true,
        events: vec![],
    }
}

pub(super) fn emitter<'a>(
    task: &'a Request,
    mut send: impl FnMut(Value) -> Result<(), String> + 'a,
) -> impl FnMut(Value) -> Result<(), String> + 'a {
    let mut seq = 0_u64;
    let mut bytes = 0;
    move |mut event: Value| -> Result<(), String> {
        seq += 1;
        event["v"] = json!(1);
        for k in KEYS {
            event[k] = task.data[k].clone();
        }
        event["seq"] = json!(seq);
        verify(&event, &task.data, seq)?;
        let size = event.to_string().len();
        bytes += size;
        if size > LIMIT || bytes > 12 * LIMIT {
            return Err("回复过长，已停止任务".into());
        }
        send(event)
    }
}

pub(super) async fn execute(
    task: &Request,
    send: impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    request::check_size(&task.data)?;
    let mut emit = emitter(task, send);
    emit(json!({"type":"started"}))?;
    match run(task, &mut emit).await {
        Ok(()) => emit(json!({"type":"done"})),
        Err(message) => emit(json!({"type":"error","message":message})),
    }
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
        assert!(prepare(r.clone()).is_ok());
        r["baseUrl"] = json!("https://remote.invalid");
        assert!(prepare(r.clone()).is_err());
        r["offline"] = json!(false);
        assert!(prepare(r.clone()).is_ok());
        for url in [
            "http://remote.invalid",
            "https://user@remote.invalid",
            "file:///tmp/file",
            "https://example.org/?key=1",
        ] {
            r["baseUrl"] = json!(url);
            assert!(prepare(r.clone()).is_err())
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
