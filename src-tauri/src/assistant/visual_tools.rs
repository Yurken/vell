//! Proposals never carry project IDs or executable SVG. Confirmation stays in the client.
use super::{success, trim, Proposals, ToolResult};
use serde_json::{json, Value};
use std::{borrow::Cow, collections::HashSet};

const SYMBOLS: &[&str] = &[
    "document",
    "clock",
    "search",
    "extract",
    "cylinder",
    "embedding",
    "stack",
    "vector",
    "network",
    "matrix",
    "product",
    "sum",
    "bars",
    "clusters",
    "crown",
    "attention",
    "transformer",
    "lora",
];

fn parse_num(token: &str, limit: f64) -> Option<f64> {
    let valid = match token.split_once('.') {
        Some((a, b)) => {
            !a.is_empty()
                && !b.is_empty()
                && a.bytes().all(|c| c.is_ascii_digit())
                && b.bytes().all(|c| c.is_ascii_digit())
        }
        None => !token.is_empty() && token.bytes().all(|c| c.is_ascii_digit()),
    };
    let n = valid.then(|| token.parse::<f64>().ok()).flatten()?;
    (n.is_finite() && n >= 0.0 && n <= limit).then_some(n)
}

fn valid_color(value: &str, transparent: bool) -> bool {
    if transparent && value == "-" {
        return true;
    }
    let hex = value.strip_prefix('#').unwrap_or(value);
    hex.len() == 6 && hex.bytes().all(|c| c.is_ascii_hexdigit())
}

fn validate_drawing(width: usize, height: usize, drawing: &str) -> Result<(), Cow<'static, str>> {
    let bad = "请使用绘图指令，每行一条，不要加入 Markdown、SVG 或注释。";
    let (w_f, h_f) = (width as f64, height as f64);
    let native = height >= 100
        && drawing
            .lines()
            .any(|s| matches!(s.split_whitespace().next(), Some("G" | "N" | "P")));
    let scale = if native {
        1.0
    } else {
        (1000.0 / w_f).clamp(100.0 / w_f.min(h_f), 20000.0 / w_f.max(h_f))
    };
    let mut names = HashSet::new();
    let sheet_w = (w_f * scale + 0.5).floor();
    let sheet_h = (h_f * scale + 0.5).floor();
    let err =
        |i: usize, why: &str| -> Cow<'static, str> { format!("第 {} 行{why}", i + 1).into() };
    let scaled = |i: usize, token: &str, limit: f64, sheet_limit: f64| {
        parse_num(token, limit)
            .map(|n| (n, (n * scale).min(sheet_limit)))
            .ok_or_else(|| err(i, "尺寸或坐标超出画布"))
    };
    let mut nodes = 0;
    let mut edges = 0;
    for (index, raw) in drawing.split('\n').enumerate() {
        let line = trim(raw);
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split([' ', '\t']).filter(|s| !s.is_empty());
        let Some(op) = parts.next() else { continue };
        let mut args: Vec<&str> = parts.collect();
        let named = matches!(op, "G" | "N" | "P");
        if named
            || (matches!(op, "B" | "O" | "I" | "T")
                && args.first().is_some_and(|n| n.starts_with('@')))
        {
            let Some(&id) = args.first() else {
                return Err(err(index, "缺少组件名"));
            };
            let id = if named { id } else { &id[1..] };
            if !(1..=48).contains(&id.len())
                || !id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
                || !names.insert(id)
            {
                return Err(err(index, "组件名无效或重复"));
            }
            args.remove(0);
        }
        // After validating the structural attributes, reuse the geometry
        // checks for the corresponding primitive.
        let op = match op {
            "G" => "B",
            "N" => {
                if args.len() < 11
                    || !valid_color(args[8], false)
                    || !matches!(args[9], "b" | "r" | "i")
                    || args[10..]
                        .join(" ")
                        .replace("\\n", "\n")
                        .encode_utf16()
                        .count()
                        > 500
                    || !(1.0..=64.0).contains(&scaled(index, args[7], w_f, sheet_w)?.1)
                {
                    return Err(err(index, "模块文字或字号无效"));
                }
                args.truncate(7);
                if args[4] == "o" {
                    args.remove(4);
                    "O"
                } else {
                    "B"
                }
            }
            "P" => {
                if !(8..=70).contains(&args.len())
                    || !matches!(args[0], "bars" | "line")
                    || !valid_color(args[5], false)
                    || args[6..].iter().any(|v| parse_num(v, 100.).is_none())
                {
                    return Err(err(
                        index,
                        "图表需提供类型、位置、颜色和 2 到 64 个相对高度",
                    ));
                }
                args.remove(0);
                args.truncate(5);
                args.push("-");
                "O"
            }
            "E" => {
                if !(4..=20).contains(&args.len())
                    || args.len() % 2 != 0
                    || !valid_color(args[2], false)
                    || !(0.1..=20.).contains(&scaled(index, args[3], w_f, sheet_w)?.1)
                {
                    return Err(err(index, "连线格式或线宽无效"));
                }
                for p in (4..args.len()).step_by(2) {
                    scaled(index, args[p], w_f, sheet_w)?;
                    scaled(index, args[p + 1], h_f, sheet_h)?;
                }
                let mut prior = "";
                for endpoint in &args[..2] {
                    let (id, side) = endpoint.split_once('.').unwrap_or((endpoint, ""));
                    if !names.contains(id)
                        || id == prior
                        || !matches!(side, "" | "L" | "R" | "T" | "B")
                    {
                        return Err(err(index, "请检查连线起止组件和端口，先声明名称且不可自连"));
                    }
                    prior = id;
                }
                edges += 1;
                continue;
            }
            _ => op,
        };
        match op {
            "T" => {
                let Some(&cx) = args.first() else {
                    return Err(err(index, "尺寸或坐标超出画布"));
                };
                scaled(index, cx, w_f, sheet_w)?;
                let Some(&cy) = args.get(1) else {
                    return Err(err(index, "尺寸或坐标超出画布"));
                };
                scaled(index, cy, h_f, sheet_h)?;
                let Some(&sz) = args.get(2) else {
                    return Err(err(index, "尺寸或坐标超出画布"));
                };
                let (_, size) = scaled(index, sz, w_f, sheet_w)?;
                let style = args.get(4).copied().unwrap_or_default();
                let label = if args.len() > 5 {
                    args[5..].join(" ")
                } else {
                    String::new()
                };
                let label_len = label.encode_utf16().count();
                if !matches!(style, "r" | "i" | "b" | "v")
                    || label_len == 0
                    || label_len > 500
                    || !(1.0..=64.0).contains(&size)
                {
                    return Err(err(index, "文字或字号无效"));
                }
                if !valid_color(args[3], false) {
                    return Err(err(index, "颜色无效"));
                }
                nodes += 1;
            }
            "B" | "O" | "I" => {
                let icon = op == "I";
                let panel = op == "B";
                if icon {
                    if !args.first().is_some_and(|k| SYMBOLS.contains(k)) {
                        return Err(err(index, "图标名称无效"));
                    }
                    args.remove(0);
                }
                if !icon && args.last() == Some(&"dash") {
                    args.pop();
                }
                let expected = if icon {
                    5
                } else if panel {
                    7
                } else {
                    6
                };
                if args.len() != expected {
                    return Err(err(index, "指令格式错误"));
                }
                let (raw_x, x) = scaled(index, args[0], w_f, sheet_w)?;
                let (raw_y, y) = scaled(index, args[1], h_f, sheet_h)?;
                let (raw_w, sw) = scaled(index, args[2], w_f, sheet_w)?;
                let (raw_h, sh) = scaled(index, args[3], h_f, sheet_h)?;
                let w = sw.min(sheet_w - x);
                let h = sh.min(sheet_h - y);
                if w < 1.0 || h < 1.0 || raw_x + raw_w > w_f || raw_y + raw_h > h_f {
                    return Err(err(index, "图形越界或尺寸过小"));
                }
                if !valid_color(args[if panel { 5 } else { 4 }], !icon) {
                    return Err(err(index, "颜色无效"));
                }
                if !icon && !valid_color(args[if panel { 6 } else { 5 }], true) {
                    return Err(err(index, "颜色无效"));
                }
                if panel {
                    scaled(index, args[4], w_f, sheet_w)?;
                }
                nodes += 1;
            }
            "L" | "A" | "D" | "DA" => {
                if args.len() < 6 || args.len() > 22 || args.len() % 2 != 0 {
                    return Err(err(index, "指令格式错误"));
                }
                let mut pts = Vec::with_capacity((args.len() - 2) / 2);
                for p in (2..args.len()).step_by(2) {
                    let (_, px) = scaled(index, args[p], w_f, sheet_w)?;
                    let (_, py) = scaled(index, args[p + 1], h_f, sheet_h)?;
                    pts.push((px, py));
                }
                let (_, weight) = scaled(index, args[1], w_f, sheet_w)?;
                if !valid_color(args[0], false) {
                    return Err(err(index, "颜色无效"));
                }
                let first = pts[0];
                let last = *pts.last().unwrap();
                if !(0.1..=20.0).contains(&weight)
                    || (last.0 - first.0).hypot(last.1 - first.1) < 0.25
                {
                    return Err(err(index, "线宽或端点无效"));
                }
                edges += 1;
            }
            _ => return Err(bad.into()),
        }
    }
    if nodes > 512 || edges > 320 {
        return Err("最多绘制 512 个图形和 320 条连线。".into());
    }
    if nodes + edges == 0 {
        return Err(bad.into());
    }
    Ok(())
}

pub fn enabled(request: &Value) -> bool {
    request["visualTools"] == true
        && request["tools"] == true
        && request["readOnly"] != true
        && request["matrix"].is_null()
}

pub(super) fn definition(name: &str) -> Option<Value> {
    let title = json!({"type":"string","minLength":1,"maxLength":100});
    let (description, required, properties) = match name {
        "propose_drawing" => (
            "根据参考图或明确布局提议一张可编辑科研图。按语义拆分，用 G 嵌套分区、N 带字组件、T 独立文字、E 绑定连线、I 图标、P 图表。宽高使用参考图像素，支持横版、竖版和方形。绘图仅作预览，用户确认后新建。",
            json!(["title","width","height","drawing"]),
            json!({
                "title":title,
                "width":{"type":"integer","minimum":100,"maximum":20000},
                "height":{"type":"integer","minimum":30,"maximum":20000},
                "part":{"type":"integer","minimum":1,"maximum":8,"description":"复杂图分批绘制，从 1 连续递增。每批使用同一标题、宽高，只发新增图元，可引用此前的 id。"},
                "last":{"type":"boolean","description":"分批时必填，最后一批为 true；单批可省略 part 和 last。"},
                "drawing":{"type":"string","minLength":1,"maxLength":48000,
                    "description":include_str!("../../../src/features/plots/drawingGuide.txt")}
            }),
        ),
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

fn content(name: &str, args: &Value) -> Result<Value, Cow<'static, str>> {
    let title = text(&args["title"], 1, 100).ok_or("请提供 1 至 100 字符的标题。")?;
    if name == "propose_drawing" {
        let size = "请使用原始像素坐标，宽 100 至 20000，高 30 至 20000，长边最多为短边的 200 倍。";
        let width = index(&args["width"], 100, 20000).ok_or(size)?;
        let height = index(&args["height"], 30, 20000).ok_or(size)?;
        if !fields(args, 4) || width > height * 200 {
            return Err(size.into());
        }
        let bad = "请使用绘图指令，每行一条，不要加入 Markdown、SVG 或注释。";
        let drawing = text(&args["drawing"], 1, 48000).ok_or(bad)?;
        validate_drawing(width, height, drawing)?;
        return Ok(json!({"title":title,"width":width,"height":height,"drawing":drawing}));
    }
    let nodes = args["nodes"].as_array().ok_or("请提供节点列表 nodes。")?;
    match name {
        "propose_diagram" if fields(args, 3) => {
            let bad_nodes = "请提供 2 至 12 个文字节点，每个 1 至 32 字符。";
            let bad_edges =
                "请提供 1 至 20 条连线，from 和 to 是从 1 开始的节点序号，不能自连或重复同向连线。";
            if !(2..=12).contains(&nodes.len()) {
                return Err(bad_nodes.into());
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
                    return Err(bad_edges.into());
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
                return Err(bad_nodes.into());
            }
            let mut topics = Vec::with_capacity(nodes.len());
            for (i, node) in nodes.iter().enumerate() {
                if !fields(node, 2) {
                    return Err(bad_nodes.into());
                }
                let topic = text(&node["topic"], 1, 100).ok_or(bad_nodes)?;
                let parent = index(&node["parent"], 0, i).ok_or(
                    "parent 只能是 0（中心主题）或排在当前节点之前的节点序号，从 1 开始。",
                )?;
                topics.push(json!({"topic":topic,"parent":parent}));
            }
            Ok(json!({"title":title,"nodes":topics}))
        }
        _ => Err("请仅提供工具规定的字段。".into()),
    }
}

pub fn permitted(event: &Value, request: &Value) -> bool {
    enabled(request)
        && (event.get("drawingPart").is_none()
            || (event["name"] == "propose_drawing" && index(&event["drawingPart"], 1, 7).is_some()))
        && matches!(event["name"].as_str(), Some(name @ ("propose_diagram" | "propose_drawing" | "propose_mindmap"))
        if content(name, &event["visual"]).is_ok_and(|v| v == event["visual"]))
}

pub(super) fn propose(
    name: &str,
    args: &Value,
    proposed: &mut Proposals,
) -> Result<ToolResult, Cow<'static, str>> {
    let drawing = name == "propose_drawing";
    let kind = if drawing { "propose_diagram" } else { name };
    if proposed.completed.contains(kind) {
        return Err("本轮已提供此类预览，请等待用户确认。".into());
    }
    let progress = proposed.drawing.as_ref();
    if !drawing && kind == "propose_diagram" && progress.is_some() {
        return Err("正在分批绘制，请继续当前示意图。".into());
    }
    let visual = if drawing
        && (progress.is_some() || args.get("part").is_some() || args.get("last").is_some())
    {
        let next = progress.map_or(1, |(part, _)| part + 1);
        if !fields(args, 6)
            || index(&args["part"], 1, 8) != Some(next)
            || !args["last"].is_boolean()
            || (next == 8 && args["last"] != true)
        {
            return Err(format!(
                "请提交第 {next} 批，包含 title、width、height、drawing、part 和 last，至多 8 批。"
            )
            .into());
        }
        let mut input = args.clone();
        let object = input.as_object_mut().unwrap();
        object.remove("part");
        object.remove("last");
        if let Some((_, prior)) = progress {
            if ["title", "width", "height"]
                .iter()
                .any(|key| prior[*key] != input[*key])
            {
                return Err("分批绘图时标题、宽度和高度须保持一致。".into());
            }
            let before = prior["drawing"].as_str().unwrap();
            let added = text(&input["drawing"], 1, 48000).ok_or("请只提交新增内容。")?;
            if before
                .lines()
                .any(|line| added.lines().next() == Some(line))
                && before.contains(added)
            {
                return Err("本批重复，请只发送新增内容。".into());
            }
            input["drawing"] = json!(format!("{before}\n{added}"));
        }
        let checked = content(name, &input)?;
        if args["last"] == false {
            proposed.drawing = Some((next, checked.clone()));
            return Ok(success(
                format!("第 {next} 批已通过校验并预览，尚未保存。请继续第 {} 批，只发送新增内容，最后一批 last=true。",next+1),
                json!({"type":"tool","name":name,"visual":checked,"drawingPart":next}),
            ));
        }
        proposed.drawing = None;
        checked
    } else {
        content(name, args)?
    };
    proposed.completed.insert(kind.to_owned());
    Ok(success(
        "已生成可编辑的预览。用户确认后才会在 Vell 中新建，尚未写入项目。",
        json!({"type":"tool","name":name,"visual":visual}),
    ))
}
