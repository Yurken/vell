//! Request-local agent loop. External tools are supplied as explicit capabilities.
//! No workspace, connection settings, credentials for tools, or shell access here.
use reqwest::Url;
use serde_json::{json, Value};
use std::collections::HashSet;
#[path = "budget.rs"]
pub(super) mod budget;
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
    pub images: super::chat_images::Images,
    url: Url,
    pub external: Vec<External>,
}

// The offline contract adapter never receives a grant or a handle to the desktop.
pub(super) struct External {
    pub definition: Value,
    pub begin: Box<dyn Fn(Value) -> Result<Pending, String> + Send + Sync>,
}
pub(super) struct Pending {
    pub event: Value,
    pub response:
        std::pin::Pin<Box<dyn std::future::Future<Output = Result<Value, String>> + Send>>,
}

pub(super) fn prepare(mut data: Value) -> Result<Request, String> {
    // Only chat_images::attach can set the verified reference dimensions.
    if let Some(fields) = data.as_object_mut() {
        fields.remove("imageSizes");
    }
    let url = request::prepare(&mut data)?;
    Ok(Request {
        data,
        images: Default::default(),
        url,
        external: Vec::new(),
    })
}

pub(super) fn agent(request: &Value) -> bool {
    request["workspace"].is_object()
        || request["locationCount"].is_number()
        || request["materialCount"].is_number()
}

fn valid_usage(value: &Value, max: usize) -> bool {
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
        && value["calls"]
            .as_u64()
            .is_some_and(|n| (1..=max as u64).contains(&n))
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
        Some("mcp_result")
            if request["mcpEnabled"] == true
                && request["tools"] == true
                && event["id"].is_string()
                && event["ok"].is_boolean() =>
        {
            Ok(false)
        }
        Some("proposal")
            if request["tools"] != false
                && request["readOnly"] != true
                && request["matrix"].is_null() =>
        {
            Ok(false)
        }
        Some("workspace_call" | "workspace_result")
            if request["tools"] == true
                && scope::workspace_tool(&event["name"], request)
                && event["id"].is_string()
                && if event["type"] == "workspace_call" {
                    event["arguments"].is_object()
                } else {
                    event["ok"].is_boolean()
                } =>
        {
            Ok(false)
        }
        Some("context")
            if event["used"].is_u64()
                && event["pruned"].is_u64()
                && request["contextWindow"].is_u64() =>
        {
            Ok(false)
        }
        Some("usage") if valid_usage(&event["usage"], budget::limits(request).0) => Ok(false),
        // Opt-in desktop tools are outside the legacy adapter's ready list.
        Some("tool") if tools::visual::permitted(event, request) => Ok(false),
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
    let (rounds, limit) = budget::limits(data);
    let mut counts = Vec::with_capacity(rounds);
    let mut repeats = budget::Repeats::default();
    for step in 0..rounds {
        let closing = step + 1 == rounds || seen.len() >= limit;
        let mut pressure = false;
        let (mut decoder, current, streamed) = loop {
            let (body, used, pruned) = budget::payload(
                data,
                &task.images,
                &definitions,
                &history,
                closing,
                pressure,
            )?;
            if data["contextWindow"].is_u64() {
                emit(json!({"type":"context","used":used,"pruned":pruned}))?;
            }
            let mut decoder = decode::Decoder::new(provider);
            let mut current = usage::CallUsage::new(provider);
            let streamed =
                transport::stream(&client, &task.url, body, !task.images.is_empty(), |frame| {
                    current.observe(&frame);
                    let delta = decoder.push(&frame)?;
                    if !delta.is_empty() {
                        emit(json!({"type":"delta","text":delta}))?;
                    }
                    Ok(())
                })
                .await;
            if !pressure
                && streamed.as_ref().err().map(String::as_str) == Some(transport::OVERFLOW)
                && used > data["contextWindow"].as_u64().unwrap_or(32768) as usize * 3 / 5
            {
                pressure = true;
                continue;
            }
            break (decoder, current, streamed);
        };
        counts.push(current);
        if let Some(total) = usage::aggregate(&counts) {
            emit(json!({"type":"usage","usage":total}))?;
        }
        streamed?;
        // A completed preview can be the entire answer. An unconfirmed
        // tool call, truncated stream or ordinary empty answer still fails.
        decoder.has_output = proposals.completed.contains("propose_diagram")
            || proposals.completed.contains("propose_mindmap");
        // A forged tool anywhere in a response invalidates the whole batch.
        let turn =
            decoder.finish_with_limit(if closing { &[] } else { &allowed }, &mut seen, limit)?;
        if turn.calls.is_empty() {
            return Ok(());
        }
        let mut results = Vec::with_capacity(turn.calls.len());
        let mut next = 0;
        while next < turn.calls.len() {
            tokio::task::yield_now().await;
            let first = &turn.calls[next];
            if !parallel_read(&first.name) {
                if let Some(cached) = repeats.before(first) {
                    results.push(cached)
                } else {
                    let result = invoke_tool(task, first, &mut proposals, emit).await?;
                    repeats.after(first, &result);
                    results.push(result);
                }
                next += 1;
                continue;
            }
            // Dispatch to the webview together, then commit in model order. Any
            // dependency, approval or write waits until the read group has drained.
            let mut group = Vec::new();
            let mut keys = HashSet::new();
            for call in turn.calls[next..].iter().take(3) {
                if !parallel_read(&call.name) || !keys.insert(budget::key(call)) {
                    break;
                }
                let read = if let Some(hit) = repeats.before(call) {
                    Err(hit)
                } else {
                    let tool = task
                        .external
                        .iter()
                        .find(|t| t.definition["name"] == call.name)
                        .ok_or("未获授权的工具。")?;
                    let pending = (tool.begin)(
                        serde_json::from_str(&call.args).map_err(|_| "工具参数无效。")?,
                    )?;
                    let id = pending.event["id"].clone();
                    emit(pending.event)?;
                    Ok((id, pending.response))
                };
                group.push((call, read))
            }
            next += group.len();
            for (call, read) in group {
                let result = match read {
                    Err(hit) => hit,
                    Ok((id, response)) => workspace_output(call, id, response.await?, emit)?,
                };
                repeats.after(call, &result);
                results.push(result);
            }
        }
        history.extend(messages::replay(provider, &turn, &results)?);
    }
    if agent(data) {
        Err("已达到本次项目任务的调用上限，请缩小范围后继续。".into())
    } else {
        Err("本次请求超过六轮，已停止调用模型。".into())
    }
}

fn parallel_read(name: &str) -> bool {
    matches!(
        name,
        "read_location"
            | "read_material"
            | "read_project"
            | "read_paper"
            | "search_paper"
            | "search_project"
    )
}

fn workspace_output(
    call: &Call,
    id: Value,
    output: Value,
    emit: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<tools::ToolResult, String> {
    let error = output["isError"] == true;
    emit(json!({"type":"workspace_result","name":call.name,"id":id,"ok":!error}))?;
    Ok(tools::ToolResult {
        text: output["result"].to_string(),
        error,
        events: vec![],
    })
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
        let args = serde_json::from_str(&call.args).map_err(|_| "模型给出的工具参数无效。")?;
        let pending = (tool.begin)(args)?;
        let event = pending.event;
        if event["type"] == "workspace_call" {
            let id = event["id"].clone();
            emit(event)?;
            workspace_output(call, id, pending.response.await?, emit)?
        } else {
            let id = event["id"].clone();
            emit(event)?;
            let result = pending.response.await.map(external_result);
            emit(json!({"type":"mcp_result","id":id,"ok":result.as_ref().is_ok_and(|r|!r.error)}))?;
            result?
        }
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
        assert!(valid_usage(&json!({"calls":1,"input":0,"output":12}), 6));
        assert!(valid_usage(
            &json!({"calls":2,"input":43,"partial":true}),
            6
        ));
        for invalid in [
            json!({"calls":1}),
            json!({"calls":7,"output":1}),
            json!({"calls":1,"input":-1}),
            json!({"calls":1,"output":2.5}),
            json!({"calls":1,"output":1,"raw":"unexpected"}),
        ] {
            assert!(!valid_usage(&invalid, 6));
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
