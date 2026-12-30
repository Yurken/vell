//! Only transcript, execution items and window counts cross the bridge. No reasoning,
// environment, raw RPC replies, tool credentials or private account metadata.
use super::{Decision, Emit, LocalDirectory, Rpc, CLOSED};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use uuid::Uuid;

pub(super) fn display(item: &Value, done: bool) -> Option<Value> {
    let id = item["id"].as_str()?;
    let status = &item["status"];
    let mut row = match item["type"].as_str()? {
        "userMessage" => {
            let content = item["content"].as_array()?;
            let text = content
                .iter()
                .filter(|v| v["type"] == "text")
                .filter_map(|v| v["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            let images = content
                .iter()
                .filter(|v| matches!(v["type"].as_str(), Some("image" | "localImage")))
                .count();
            json!({"kind":"user","text":text,"imageCount":images})
        }
        "agentMessage" => {
            json!({"kind":"answer","text":item["text"],"commentary":item["phase"]=="commentary"})
        }
        "plan" => json!({"kind":"plan","text":item["text"]}),
        "commandExecution" => {
            json!({"kind":"command","label":item["command"],"text":item["aggregatedOutput"],"exit":item["exitCode"],"status":status})
        }
        "fileChange" => {
            let paths = item["changes"]
                .as_array()?
                .iter()
                .filter_map(|c| c["path"].as_str())
                .collect::<Vec<_>>()
                .join("、");
            let diff = item["changes"]
                .as_array()?
                .iter()
                .filter_map(|c| c["diff"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            json!({"kind":"file","label":paths,"text":diff,"status":status})
        }
        "mcpToolCall" => {
            json!({"kind":"tool","label":item["tool"],"text":item["server"],"status":status})
        }
        "webSearch" => json!({"kind":"tool","label":"搜索","text":item["query"]}),
        _ => return None,
    };
    row["id"] = json!(id);
    row["done"] = json!(done);
    Some(row)
}

async fn approval(
    params: &Value,
    method: &str,
    writable: bool,
    answers: &mut mpsc::Receiver<Decision>,
    emit: Emit<'_>,
) -> Result<Value, String> {
    match method {
        "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {}
        "item/permissions/requestApproval" | "item/tool/requestUserInput" => {}
        "mcpServer/elicitation/request" => {
            return Ok(json!({"action":"decline","content":null,"_meta":null}))
        }
        _ => return Err("Codex 请求了暂不支持的交互，已停止本轮操作。".into()),
    }
    let asking = method == "item/tool/requestUserInput";
    let permission = method == "item/permissions/requestApproval";
    let command = method == "item/commandExecution/requestApproval";
    let questions = params["questions"].as_array();
    if asking
        && questions.is_none_or(|qs| {
            qs.is_empty()
                || qs.len() > 12
                || qs.iter().any(|q| {
                    q["isSecret"] == true || !q["id"].is_string() || !q["question"].is_string()
                })
        })
    {
        emit(json!({"type":"notice","text":"已跳过需要保密输入或不支持的问题。"}))?;
        return Ok(json!({"answers":{}}));
    }
    if !asking
        && (!writable
            || (command
                && params["command"]
                    .as_str()
                    .is_none_or(|s| s.trim().is_empty()))
            || params["availableDecisions"]
                .as_array()
                .is_some_and(|a| !a.iter().any(|s| s == "accept")))
    {
        emit(json!({"type":"notice","text":"当前权限下无法批准这项操作，已拒绝。"}))?;
        return Ok(if permission {
            json!({"permissions":{},"scope":"turn"})
        } else {
            json!({"decision":"decline"})
        });
    }
    let key = Uuid::new_v4().to_string();
    emit(
        json!({"type":"approval","key":key,"file":method=="item/fileChange/requestApproval","reason":params["reason"],
        "command":params["command"],"cwd":params["cwd"],"root":params["grantRoot"],
        "extra":if permission {&params["permissions"]}else{&params["additionalPermissions"]},
        "network":params["networkApprovalContext"],"turn":permission,"questions":if asking{questions}else{None}}),
    )?;
    while let Some(decision) = answers.recv().await {
        if decision.key != key || decision.canvas.is_some() {
            continue;
        }
        if permission {
            let mut granted = json!({});
            if decision.allow {
                for name in ["fileSystem", "network"] {
                    if !params["permissions"][name].is_null() {
                        granted[name] = params["permissions"][name].clone()
                    }
                }
            }
            return Ok(json!({"permissions":granted,"scope":"turn"}));
        }
        if asking {
            let mut reply = json!({});
            if decision.allow {
                for (q, a) in questions
                    .into_iter()
                    .flatten()
                    .zip(decision.answers.unwrap_or_default())
                {
                    if !a.trim().is_empty() && a.len() <= 32768 {
                        reply[q["id"].as_str().ok_or(CLOSED)?] = json!({"answers":[a]})
                    }
                }
            }
            return Ok(json!({"answers":reply}));
        }
        return Ok(json!({"decision":if decision.allow{"accept"}else{"decline"}}));
    }
    Err(CLOSED.into())
}

pub(super) async fn receive(
    rpc: &mut Rpc,
    dir: &LocalDirectory,
    (thread, turn): (&str, &str),
    writable: bool,
    canvas_enabled: bool,
    answers: &mut mpsc::Receiver<Decision>,
    emit: Emit<'_>,
) -> Result<Value, String> {
    let mut seen = std::collections::HashSet::new();
    loop {
        let msg = rpc.next().await?;
        let method = msg["method"].as_str().unwrap_or_default();
        let p = &msg["params"];
        let matching = p["threadId"] == thread && (p["turnId"].is_null() || p["turnId"] == turn);
        if !msg["id"].is_null() {
            if !matching || p["turnId"] != turn {
                return Err("Codex 请求来自其他会话，已停止本轮操作。".into());
            }
            let result = if method == "item/tool/call" {
                dir.verify()?;
                super::canvas::handle(p, writable && canvas_enabled, &mut seen, answers, emit)
                    .await?
            } else {
                approval(p, method, writable, answers, emit).await?
            };
            dir.verify()?;
            rpc.respond(&msg["id"], result).await?;
            continue;
        }
        if !matching {
            continue;
        }
        match method {
            "item/started" | "item/completed" => {
                if p["item"]["type"] == "userMessage" {
                    continue;
                }
                if let Some(row) = display(&p["item"], method == "item/completed") {
                    emit(json!({"type":"item","item":row}))?
                }
            }
            "item/agentMessage/delta" | "item/commandExecution/outputDelta" | "item/plan/delta" => {
                emit(json!({"type":"delta","id":p["itemId"],"delta":p["delta"]}))?
            }
            "thread/tokenUsage/updated" if p["turnId"] == turn => {
                if let Some(context) = super::super::codex::context_usage(&p["tokenUsage"]) {
                    emit(context)?;
                }
            }
            "turn/diff/updated" => emit(json!({"type":"diff","id":turn,"text":p["diff"]}))?,
            "turn/completed" if p["turn"]["id"] == turn => {
                return match p["turn"]["status"].as_str() {
                    Some("completed") => Ok(json!({"cancelled":false})),
                    Some("interrupted") => Ok(json!({"cancelled":true})),
                    _ => Err(super::super::codex::turn_error(&p["turn"]["error"])),
                }
            }
            _ => {}
        }
    }
}
