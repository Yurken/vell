//! Convert the app-server stream into the existing Vell event format.
//! Only assistant answer text can reach a paper, note, draft or figure parser.
use super::{native, rpc::Rpc, ISOLATION};
use serde_json::{json, Value};
use std::collections::HashSet;

const INVALID: &str = "收到的 Codex 响应不完整或与当前会话不符。";
const BLOCKED: &str = "已停止未经授权的 Codex 工具调用。";

fn identifier(value: &Value) -> Result<&str, String> {
    value
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 256)
        .ok_or_else(|| INVALID.into())
}

#[derive(Default)]
struct Reply {
    commentary: HashSet<String>,
    finished: HashSet<String>,
    current: String,
    item_text: String,
    answer: String,
    units: usize,
}

impl Reply {
    fn append(
        &mut self,
        id: &str,
        part: &str,
        emit: &mut impl FnMut(Value) -> Result<(), String>,
    ) -> Result<(), String> {
        if part.is_empty() || self.commentary.contains(id) || self.finished.contains(id) {
            return Ok(());
        }
        let separator = if self.current != id {
            if !self.current.is_empty() {
                self.finished.insert(std::mem::take(&mut self.current));
            }
            self.current = id.to_owned();
            self.item_text.clear();
            if self.answer.is_empty() {
                ""
            } else {
                "\n\n"
            }
        } else {
            ""
        };
        self.units += part.encode_utf16().count() + separator.len();
        if self.units > 64000 {
            return Err("本轮回复过长，请缩小范围。".into());
        }
        self.answer.push_str(separator);
        self.answer.push_str(part);
        self.item_text.push_str(part);
        emit(json!({"type":"delta","text":format!("{separator}{part}")}))
    }

    fn item(
        &mut self,
        item: &Value,
        done: bool,
        emit: &mut impl FnMut(Value) -> Result<(), String>,
    ) -> Result<(), String> {
        match item["type"].as_str() {
            Some("agentMessage") => {
                let id = identifier(&item["id"])?;
                if item["phase"] == "commentary" {
                    self.commentary.insert(id.to_owned());
                } else if done && !self.finished.contains(id) {
                    let text = item["text"].as_str().ok_or(INVALID)?;
                    // Completed frames include the entire item. Never append a
                    // replayed prefix to the deltas already sent to the UI.
                    let suffix = if self.current == id {
                        text.strip_prefix(&self.item_text).ok_or(INVALID)?
                    } else {
                        text
                    };
                    self.append(id, suffix, emit)?;
                    self.finished.insert(id.to_owned());
                }
            }
            Some(
                "commandExecution"
                | "fileChange"
                | "mcpToolCall"
                | "webSearch"
                | "collabAgentToolCall"
                | "imageGeneration",
            ) => return Err(ISOLATION.into()),
            _ => {}
        }
        Ok(())
    }
}

pub(crate) fn turn_error(reason: &Value) -> String {
    if let Some(message) = super::rpc::routing_error(reason) {
        return message.into();
    }
    let code = reason["codexErrorInfo"].as_str().unwrap_or("");
    match code {
        "usageLimitExceeded" => "本期 Codex 额度已用尽，请稍后重试或切换模型。",
        "contextWindowExceeded" => "材料超过 Codex 的上下文上限，请缩小范围。",
        "unauthorized" => "当前 Codex 登录已过期，请在终端运行 codex login。",
        "badRequest" => "所选 Codex 模型未接受本次输入，请检查材料格式。",
        _ => "未能完成本轮请求，请检查 Codex 登录、网络和模型可用性。",
    }
    .into()
}

pub(super) async fn receive(
    rpc: &mut Rpc,
    thread: &str,
    turn: &str,
    allowed: &HashSet<String>,
    task: Option<&native::Request>,
    emit: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<String, String> {
    let mut reply = Reply::default();
    let mut seen = HashSet::new();
    let mut repeats = native::budget::Repeats::default();
    let mut proposals = native::tools::Proposals::default();
    loop {
        let frame = rpc.next().await?;
        let method = frame["method"].as_str().ok_or(INVALID)?;
        let params = &frame["params"];
        if !frame["id"].is_null() {
            let Some(task) = task else {
                return Err(BLOCKED.into());
            };
            // Codex receives no shell, filesystem, built-in MCP or approval
            // callbacks. Vell supplies only the tools projected for this task.
            let name = identifier(&params["tool"])?;
            let call_id = identifier(&params["callId"])?;
            if method != "item/tool/call"
                || params["threadId"] != thread
                || params["turnId"] != turn
                || !(frame["id"].is_string() || frame["id"].is_number())
                || !params["namespace"].is_null()
                || !allowed.contains(name)
                || !params["arguments"].is_object()
                || seen.len() >= native::budget::limits(&task.data).1
                || !seen.insert(call_id.to_owned())
            {
                return Err(BLOCKED.into());
            }
            let args = params["arguments"].to_string();
            if args.encode_utf16().count() > 100_000 {
                return Err(BLOCKED.into());
            }
            let call = native::Call {
                id: call_id.to_owned(),
                name: name.to_owned(),
                args,
            };
            let result = if let Some(hit) = repeats.before(&call) {
                hit
            } else {
                let output = native::invoke_tool(task, &call, &mut proposals, emit).await?;
                repeats.after(&call, &output);
                output
            };
            rpc.respond(
                &frame["id"],
                json!({
                    "contentItems":[{"type":"inputText","text":result.text}],"success":!result.error
                }),
            )
            .await?;
            continue;
        }
        if params["threadId"] != thread {
            continue;
        }
        if method == "turn/completed" {
            let completed = &params["turn"];
            if completed["id"] != turn {
                continue;
            }
            if completed["status"] != "completed" || !completed["error"].is_null() {
                return Err(turn_error(&completed["error"]));
            }
            for item in completed["items"].as_array().into_iter().flatten() {
                reply.item(item, true, emit)?;
            }
            return Ok(reply.answer);
        }
        if params["turnId"] != turn {
            continue;
        }
        match method {
            "item/started" | "item/completed" => {
                reply.item(&params["item"], method == "item/completed", emit)?
            }
            "item/agentMessage/delta" => reply.append(
                identifier(&params["itemId"])?,
                params["delta"].as_str().ok_or(INVALID)?,
                emit,
            )?,
            "thread/tokenUsage/updated" => {
                if task.is_some_and(|t| t.data["contextWindow"].is_u64()) {
                    if let Some(mut context) = super::context_usage(&params["tokenUsage"]) {
                        context["pruned"] = json!(0);
                        emit(context)?;
                    }
                }
                let total = &params["tokenUsage"]["total"];
                if let (Some(input), Some(output)) = (
                    total["inputTokens"].as_u64(),
                    total["outputTokens"].as_u64(),
                ) {
                    emit(
                        json!({"type":"usage","usage":{"calls":1,"input":input,"output":output}}),
                    )?;
                }
            }
            "error" if params["willRetry"] != true => return Err(turn_error(&params["error"])),
            _ => {}
        }
    }
}
