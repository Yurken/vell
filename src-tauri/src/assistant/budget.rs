//! Request-local budgets and safe result reuse. No text or grants cross requests.
use super::{agent, tools::ToolResult, Call};
use serde_json::{json, Value};
use std::collections::HashMap;

pub(super) fn estimate(s: &str) -> usize {
    s.chars()
        .map(|c| if c.is_ascii() { 1 } else { 3 * c.len_utf16() })
        .sum::<usize>()
        .div_ceil(3)
}

fn volume(data: &Value) -> usize {
    data["corpus"]["pages"]
        .as_array()
        .map_or(0, Vec::len)
        .max(data["locationCount"].as_u64().unwrap_or(0) as usize)
        .max(data["matrix"].as_array().map_or(0, Vec::len))
}

pub(crate) fn limits(data: &Value) -> (usize, usize) {
    let size = volume(data);
    // More headroom for multi-stage workspace tasks on large routes. Hard
    // ceilings also bound a misbehaving provider and apply to Codex tools.
    let (rounds, tools) = if agent(data) {
        let extra = (data["contextWindow"].as_u64().unwrap_or(0) as usize / 8192).min(20);
        (16 + extra, 32 + 2 * extra)
    } else {
        (6, 12)
    };
    (
        rounds.max((size + 5).min(80)),
        tools.max((size * 2 + 6).min(320)),
    )
}

// Keep each call/result pair intact in all three provider encodings.
fn trim_output(field: &mut Value, excess: &mut usize) -> bool {
    if *excess == 0 {
        return false;
    }
    let Some(text) = field.as_str() else {
        return false;
    };
    let cost = estimate(text);
    if cost < 400 {
        return false;
    }
    let keep = (cost.saturating_sub(*excess + 240)).clamp(120, 1800);
    let start: String = text.chars().take(keep * 2 / 3).collect();
    let end: String = text
        .chars()
        .rev()
        .take(keep / 3)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let next = format!("{start}\n[…工具结果已节选，缺失部分请按需复查…]\n{end}");
    // A text excerpt must not masquerade as an object with missing fields.
    // Keep pagination controls separate so the next batch remains addressable.
    let next = if let Ok(value) = serde_json::from_str::<Value>(text) {
        let mut excerpt = json!({"truncated":true,"excerpt":next});
        for key in ["paperId", "page", "nextOffset", "total"] {
            if let Some(v) = value.get(key).filter(|v| {
                v.is_null() || v.is_number() || v.as_str().is_some_and(|s| s.len() <= 64)
            }) {
                excerpt[key] = v.clone();
            }
        }
        excerpt.to_string()
    } else {
        next
    };
    *excess = excess.saturating_sub(cost.saturating_sub(estimate(&next)));
    *field = Value::String(next);
    true
}

pub(super) fn payload(
    data: &Value,
    defs: &[Value],
    previous: &[Value],
    closing: bool,
    pressure: bool,
) -> Result<(Value, usize, usize), String> {
    let mut body = super::messages::payload(data, defs, previous);
    let field = if data["provider"] == "responses" {
        "input"
    } else {
        "messages"
    };
    if closing {
        body.as_object_mut().unwrap().remove("tools");
        let note =
            "工具预算已用完。请根据实际结果回答，说明已完成、未完成及已核对范围，不再调用工具。";
        let key = match data["provider"].as_str() {
            Some("responses") => "instructions",
            Some("anthropic") => "system",
            _ => "",
        };
        let prompt = if key.is_empty() {
            &mut body[field][0]["content"]
        } else {
            &mut body[key]
        };
        *prompt = json!(format!("{}\n{note}", prompt.as_str().unwrap_or_default()));
    }
    let capacity = data["contextWindow"].as_u64().unwrap_or(32768) as usize;
    let reserve = (capacity / 5).min(4096);
    let max = if pressure {
        capacity * 3 / 5
    } else {
        capacity - reserve
    };
    if data["provider"] == "anthropic" {
        body["max_tokens"] = json!(reserve);
    }
    let mut used = estimate(&body.to_string());
    let mut excess = used.saturating_sub(max);
    let mut pruned = 0;
    if excess > 0 {
        let messages = body[field].as_array_mut().unwrap();
        let start = messages.len() - previous.len();
        for row in &mut messages[start..] {
            if row["role"] == "tool" {
                pruned += trim_output(&mut row["content"], &mut excess) as usize;
            } else if row["type"] == "function_call_output" {
                pruned += trim_output(&mut row["output"], &mut excess) as usize;
            } else if row["role"] == "user" {
                if let Some(items) = row["content"].as_array_mut() {
                    for item in items {
                        if item["type"] == "tool_result" {
                            pruned += trim_output(&mut item["content"], &mut excess) as usize;
                        }
                    }
                }
            }
            if excess == 0 {
                break;
            }
        }
        used = estimate(&body.to_string());
        // Only remove whole old history pairs, never the current prompt or tool calls.
        let first = usize::from(data["provider"] == "openai");
        let mut pairs = data["history"].as_array().map_or(0, Vec::len) / 2;
        while used > max && pairs > 0 {
            body[field].as_array_mut().unwrap().drain(first..first + 2);
            pairs -= 1;
            pruned += 1;
            used = estimate(&body.to_string());
        }
        if used > max {
            return Err(
                "当前问题与工具记录仍超出上下文预算，请缩小资料范围或核对模型容量。".into(),
            );
        }
    }
    Ok((body, used, pruned))
}

#[derive(Default)]
pub(crate) struct Repeats {
    last: String,
    count: usize,
    reads: HashMap<String, String>,
    bytes: usize,
}

pub(super) fn key(call: &Call) -> String {
    let args = serde_json::from_str::<Value>(&call.args)
        .map(|mut a| {
            a.sort_all_objects();
            a.to_string()
        })
        .unwrap_or_else(|_| call.args.clone());
    format!("{}:{args}", call.name)
}

pub(super) fn reusable(name: &str) -> bool {
    matches!(
        name,
        "read_page"
            | "read_selected_pages"
            | "read_selected_page"
            | "inspect_selected_runs"
            | "search_selected_papers"
            | "read_location"
            | "read_project"
            | "read_paper"
            | "search_project"
            | "search_paper"
            | "list_project"
            | "list_actions"
    )
}

impl Repeats {
    pub(crate) fn before(&mut self, call: &Call) -> Option<ToolResult> {
        let id = key(call);
        if !reusable(&call.name) {
            self.reads.clear();
            self.bytes = 0;
        }
        if self.last == id {
            self.count += 1
        } else {
            self.count = 1;
            self.last = id.clone();
        }
        if self.count >= 3 {
            return Some(ToolResult{text:"相同工具和参数已连续请求三次，本次未执行。请调整检索范围、使用下一页或根据已有结果回答。".into(),error:true,events:vec![]});
        }
        self.reads.get(&id).map(|text| ToolResult {
            text: text.clone(),
            error: false,
            events: vec![],
        })
    }
    pub(crate) fn after(&mut self, call: &Call, result: &ToolResult) {
        if !result.error && reusable(&call.name) {
            let id = key(call);
            let size = id.len() + result.text.len();
            if self.bytes + size <= 1_048_576 && !self.reads.contains_key(&id) {
                self.bytes += size;
                self.reads.insert(id, result.text.clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_routes_preserve_pairing_and_latest_prompt_under_pressure() {
        for provider in ["openai", "responses", "anthropic"] {
            let data = json!({"provider":provider,"model":"x","tools":true,"prompt":"现在的问题","contextWindow":4096});
            let old = "旧原文".repeat(5000);
            let rows = match provider {
                "responses" => vec![
                    json!({"type":"function_call","call_id":"r1"}),
                    json!({"type":"function_call_output","call_id":"r1","output":old}),
                ],
                "anthropic" => vec![
                    json!({"role":"assistant","content":[{"type":"tool_use","id":"r1"}]}),
                    json!({"role":"user","content":[{"type":"tool_result","tool_use_id":"r1","content":old}]}),
                ],
                _ => vec![
                    json!({"role":"assistant","tool_calls":[{"id":"r1"}]}),
                    json!({"role":"tool","tool_call_id":"r1","content":old}),
                ],
            };
            let (body, used, pruned) = payload(&data, &[], &rows, true, false).unwrap();
            assert!(body.get("tools").is_none());
            assert_eq!(pruned, 1);
            assert!(used < 4096);
            let text = body.to_string();
            assert!(
                text.contains("节选") && text.contains("现在的问题") && text.contains("工具预算")
            );
            assert_eq!(text.matches("r1").count(), 2);
        }
    }

    #[test]
    fn repeated_arguments_ignore_call_ids_and_invalidate_after_write() {
        let mut cache = Repeats::default();
        let mut c = Call {
            id: "a".into(),
            name: "read_paper".into(),
            args: r#"{"id":"paper:1","page":4}"#.into(),
        };
        assert!(cache.before(&c).is_none());
        cache.after(
            &c,
            &ToolResult {
                text: "正文".into(),
                error: false,
                events: vec![],
            },
        );
        c.id = "b".into();
        c.args = r#"{ "page":4, "id":"paper:1" }"#.into();
        assert_eq!(cache.before(&c).unwrap().text, "正文");
        assert!(cache.before(&c).unwrap().error);
        let write = Call {
            id: "r".into(),
            name: "run_action".into(),
            args: "{}".into(),
        };
        assert!(cache.before(&write).is_none());
        assert!(cache.before(&c).is_none());
    }

    #[test]
    fn volume_budget_accounts_for_selected_pages_and_last_answer() {
        assert_eq!(limits(&json!({})), (6, 12));
        let (steps, calls) = limits(&json!({"corpus":{"pages":vec![true;64]}}));
        assert!(steps > 64 && calls > 64);
        assert!(limits(&json!({"locationCount":256})).1 <= 320);
    }
}
