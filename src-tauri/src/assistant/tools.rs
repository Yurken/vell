//! Capabilities and tool results are scoped to a single approved request.
//! No tool accepts a filename, opens a resource or mutates workspace state.
use super::Call;
use serde_json::{json, Value};
use std::{borrow::Cow, collections::HashSet};

#[path = "scoped_tools.rs"]
mod scoped;
#[cfg(test)]
#[path = "tool_tests.rs"]
mod tests;
#[path = "visual_tools.rs"]
pub(super) mod visual;

#[derive(Default)]
pub struct Proposals {
    pub(super) completed: HashSet<String>,
    // Only a validated prefix is retained. Never shared across turns.
    drawing: Option<(usize, Value)>,
}

pub struct ToolResult {
    pub text: String,
    pub error: bool,
    pub events: Vec<Value>,
}

fn success(text: impl Into<String>, event: Value) -> ToolResult {
    ToolResult {
        text: text.into(),
        error: false,
        events: vec![event],
    }
}

// DSH supplies definitions in name order, irrespective of registration order.
pub fn allowed(request: &Value) -> Vec<&'static str> {
    if request["tools"] == false || request["readOnly"] == true {
        return vec![];
    }
    if request["matrix"].is_array() {
        return vec!["propose_matrix_patch"];
    }
    let mut names = Vec::with_capacity(6);
    let corpus = &request["corpus"];
    if corpus["runs"]
        .as_array()
        .is_some_and(|rows| !rows.is_empty())
    {
        names.push("inspect_selected_runs");
    }
    if visual::enabled(request) {
        names.extend([
            "propose_diagram",
            "propose_draft",
            "propose_drawing",
            "propose_mindmap",
        ]);
    } else {
        names.push("propose_draft");
    }
    if request["page"].is_object() {
        names.push("read_page");
    }
    if corpus["pages"]
        .as_array()
        .is_some_and(|rows| !rows.is_empty())
    {
        names.push("read_selected_page");
        if corpus["pages"].as_array().is_some_and(|p| p.len() > 1) {
            names.push("read_selected_pages");
        }
        names.push("search_selected_papers");
    }
    names
}

fn spec(name: &str) -> Option<(&'static str, &'static [&'static str])> {
    Some(match name {
        "read_page" => ("读取已授权的当前页。没有其他页或其他文档的访问权限，无需参数。", &[]),
        "propose_draft" => ("向用户展示一段待确认的文稿草案。仅当用户明确要求起草或改写时使用。此操作不会写入文稿。", &["text"]),
        "search_selected_papers" => ("在本轮勾选的文献页中按字面检索，返回至多 8 处匹配和对应页码。空字符串仅列出获授权的文献页。", &["query"]),
        "read_selected_page" => ("按检索结果返回的临时文献编号 paperId 和实际页码 page 读取本轮勾选的文字。", &["paperId","page"]),
        "read_selected_pages" => ("按授权列表顺序批量读取多篇文献的完整页。offset 从 0 开始，count 为 1 到 8。逐页核对时使用 nextOffset 继续，返回 null 表示已到末尾。", &["offset","count"]),
        "inspect_selected_runs" => ("读取本轮勾选的实验摘要，仅含用户预览的字段。无需参数。", &[]),
        "propose_matrix_patch" => ("提交一条待用户核对的对比项。code 为 E 编号，column 为方法、数据集或结果，text 为概述，quote 为所选材料中连续原句。不会写入对比表。", &["code","column","text","quote"]),
        _ => return None,
    })
}

pub fn definitions(names: &[&str]) -> Vec<Value> {
    names
        .iter()
        .filter_map(|name| {
            if let Some(definition) = visual::definition(name) {
                return Some(definition);
            }
            let (description, keys) = spec(name)?;
            let mut params = json!({"type":"object","properties":{}});
            for &key in keys {
                params["properties"][key] = if matches!(key, "page" | "offset" | "count") {
                    json!({"type":"integer"})
                } else {
                    json!({"type":"string"})
                };
            }
            if *name == "propose_draft" {
                params["properties"]["text"]["description"] = json!("待预览的正文，不含工具说明。");
            }
            if !keys.is_empty() {
                params["required"] = json!(keys);
            }
            params["additionalProperties"] = json!(false);
            Some(json!({"name":name,"description":description,"parameters":params}))
        })
        .collect()
}

fn trim(text: &str) -> &str {
    // Match ECMAScript trim, including a leading BOM copied from an editor.
    text.trim_matches(|c: char| c == '\u{feff}' || c.is_whitespace() && c != '\u{85}')
}

fn dispatch(
    request: &Value,
    call: &Call,
    proposed: &mut Proposals,
) -> Result<ToolResult, Cow<'static, str>> {
    let name = call.name.as_str();
    let invalid = "工具参数无效。";
    if !allowed(request).contains(&name) {
        return Err("未授权的工具。".into());
    }
    let args: Value = serde_json::from_str(&call.args).map_err(|_| invalid)?;
    if matches!(
        name,
        "propose_diagram" | "propose_drawing" | "propose_mindmap"
    ) {
        return visual::propose(name, &args, proposed);
    }
    let (_, keys) = spec(name).ok_or(invalid)?;
    let fields = args.as_object().ok_or(invalid)?;
    if fields.len() != keys.len() {
        return Err(match name {
            "read_page" => "read_page 不接受参数。",
            "inspect_selected_runs" => "本工具不接受参数。",
            "read_selected_page" => "未获授权的文献或页码。",
            _ => invalid,
        }
        .into());
    }
    for &key in keys {
        let valid = match key {
            "page" | "count" | "offset" => args[key].as_f64().is_some_and(|n| n.fract() == 0.),
            _ => args[key].is_string(),
        };
        if !valid {
            return Err(invalid.into());
        }
    }
    let event = json!({"type":"tool","name":name});
    Ok(match name {
        "read_page" => {
            let page = &request["page"];
            let output = json!({"number":page["number"],"text":page["text"],"title":page["title"]});
            success(output.to_string(), event)
        }
        "propose_draft" => {
            let text = trim(args["text"].as_str().ok_or(invalid)?);
            if text.is_empty() || text.encode_utf16().count() > 24_000 {
                return Err("请仅提供非空正文，最长 24000 个字符。".into());
            }
            if !proposed.completed.insert(name.to_owned()) {
                return Err("已提交一份草案，请等待用户确认。".into());
            }
            let mut result = success("草案已送交用户预览，尚未写入。", event);
            result.events.push(json!({"type":"proposal","proposalId":uuid::Uuid::new_v4().to_string(),"text":text}));
            result
        }
        "inspect_selected_runs" => success(request["corpus"]["runs"].to_string(), event),
        "search_selected_papers" => scoped::search(&request["corpus"]["pages"], &args, event)?,
        "read_selected_pages" => scoped::batch(request, &args, event)?,
        "read_selected_page" => scoped::read(&request["corpus"]["pages"], &args, event)?,
        "propose_matrix_patch" => scoped::matrix(&request["matrix"], &args, event, proposed)?,
        _ => return Err(invalid.into()),
    })
}

pub fn run(request: &Value, call: &Call, proposed: &mut Proposals) -> ToolResult {
    dispatch(request, call, proposed).unwrap_or_else(|message| ToolResult {
        text: format!("Error: {message}"),
        error: true,
        events: vec![],
    })
}
