//! Propose content only. The client owns layout, identifiers and confirmation.
use super::{success, trim, Proposals, ToolResult};
use serde_json::{json, Value};
use std::collections::HashSet;

pub fn enabled(request: &Value) -> bool {
    request["visualTools"] == true
        && request["tools"] == true
        && request["readOnly"] != true
        && request["matrix"].is_null()
}

pub(super) fn definition(name: &str) -> Option<Value> {
    let title = json!({"type":"string","minLength":1,"maxLength":100});
    let (description, required, properties) = match name {
        "propose_diagram" => (
            "在 Vell 绘图中提议可编辑的核心图、流程图或方法框架图。nodes 用简短模块名，按流程从 1 编号。edges 用 from 指向 to，避免自环和重复连线。仅必要时用 2 至 4 字标注连线。用户确认后新建画布。",
            json!(["title","nodes","edges"]),
            json!({
                "title":title,
                "nodes":{"type":"array","minItems":2,"maxItems":12,
                    "items":{"type":"string","minLength":1,"maxLength":32}},
                "edges":{"type":"array","minItems":1,"maxItems":20,
                    "items":{"type":"object","required":["from","to"],"additionalProperties":false,
                        "properties":{
                            "from":{"type":"integer","minimum":1,"maximum":12},
                            "to":{"type":"integer","minimum":1,"maximum":12},
                            "label":{"type":"string","maxLength":12}
                        }}}
            }),
        ),
        "propose_mindmap" => (
            "提议可编辑的 Vell 思维导图。title 是中心主题，nodes 按父节点在前的顺序排列。parent 为 0 表示中心主题，1 表示 nodes 中的第一项，以此类推。用户确认后新建导图。",
            json!(["title","nodes"]),
            json!({
                "title":title,
                "nodes":{"type":"array","minItems":1,"maxItems":64,
                    "items":{"type":"object","required":["topic","parent"],"additionalProperties":false,
                        "properties":{
                            "topic":title,
                            "parent":{"type":"integer","minimum":0,"maximum":63}
                        }}}
            }),
        ),
        _ => return None,
    };
    Some(json!({"name":name,"description":description,"parameters":{
        "type":"object","properties":properties,"required":required,"additionalProperties":false
    }}))
}

fn fields(value: &Value, count: usize) -> bool {
    value.as_object().is_some_and(|obj| obj.len() == count)
}

fn text(value: &Value, min: usize, max: usize) -> Option<&str> {
    value
        .as_str()
        .map(trim)
        .filter(|s| (min..=max).contains(&s.encode_utf16().count()))
}

fn index(value: &Value, min: usize, max: usize) -> Option<usize> {
    let n = value.as_f64()?;
    (n.fract() == 0. && n >= min as f64 && n <= max as f64).then_some(n as usize)
}

fn content(name: &str, args: &Value) -> Result<Value, &'static str> {
    let title = text(&args["title"], 1, 100).ok_or("请提供 1 至 100 字符的标题。")?;
    let nodes = args["nodes"].as_array().ok_or("请提供节点列表 nodes。")?;
    match name {
        "propose_diagram" if fields(args, 3) => {
            let bad_nodes = "请提供 2 至 12 个文字节点，每个 1 至 32 字符。";
            let bad_edges =
                "请提供 1 至 20 条连线，from 和 to 是从 1 开始的节点序号，不能自连或重复同向连线。";
            if !(2..=12).contains(&nodes.len()) {
                return Err(bad_nodes);
            }
            let labels: Vec<_> = nodes
                .iter()
                .map(|n| text(n, 1, 32).ok_or(bad_nodes))
                .collect::<Result<_, _>>()?;
            let edges = args["edges"]
                .as_array()
                .filter(|list| (1..=20).contains(&list.len()))
                .ok_or(bad_edges)?;
            let mut seen = HashSet::new();
            let mut links = Vec::with_capacity(edges.len());
            for edge in edges {
                let from = index(&edge["from"], 1, nodes.len()).ok_or(bad_edges)?;
                let to = index(&edge["to"], 1, nodes.len()).ok_or(bad_edges)?;
                let label = edge.get("label");
                if !fields(edge, if label.is_some() { 3 } else { 2 })
                    || from == to
                    || !seen.insert((from, to))
                {
                    return Err(bad_edges);
                }
                let mut link = json!({"from":from,"to":to});
                if let Some(label) = label {
                    link["label"] = json!(text(label, 0, 12).ok_or("连线标签最多 12 字符。")?);
                }
                links.push(link);
            }
            Ok(json!({"title":title,"nodes":labels,"edges":links}))
        }
        "propose_mindmap" if fields(args, 2) => {
            let bad_nodes = "请提供 1 至 64 个节点，每项仅包含 topic（1 至 100 字符）和 parent。";
            if !(1..=64).contains(&nodes.len()) {
                return Err(bad_nodes);
            }
            let mut topics = Vec::with_capacity(nodes.len());
            for (i, node) in nodes.iter().enumerate() {
                if !fields(node, 2) {
                    return Err(bad_nodes);
                }
                let topic = text(&node["topic"], 1, 100).ok_or(bad_nodes)?;
                let parent = index(&node["parent"], 0, i).ok_or(
                    "parent 只能是 0（中心主题）或排在当前节点之前的节点序号，从 1 开始。",
                )?;
                topics.push(json!({"topic":topic,"parent":parent}));
            }
            Ok(json!({"title":title,"nodes":topics}))
        }
        _ => Err("请仅提供工具规定的字段。"),
    }
}

pub fn permitted(event: &Value, request: &Value) -> bool {
    enabled(request)
        && matches!(event["name"].as_str(), Some(name @ ("propose_diagram" | "propose_mindmap"))
        if content(name, &event["visual"]).is_ok_and(|v| v == event["visual"]))
}

pub(super) fn propose(
    name: &str,
    args: &Value,
    proposed: &mut Proposals,
) -> Result<ToolResult, &'static str> {
    let visual = content(name, args)?;
    if !proposed.insert(name.to_owned()) {
        return Err("本轮已提供此类预览，请等待用户确认。");
    }
    Ok(success(
        "已生成可编辑的预览。用户确认后才会在 Vell 中新建，尚未写入项目。",
        json!({"type":"tool","name":name,"visual":visual}),
    ))
}
