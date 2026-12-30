use super::{success, trim, Proposals, ToolResult};
use serde_json::{json, Value};

const PAGE_DENIED: &str = "未获授权的文献或页码。";
const PATCH_DENIED: &str = "请每列只提供一项建议，并逐字引用对应材料。";

// Mirror the browser's 90 UTF-16 units on each side, without splitting a
// surrogate pair at the snippet boundary. Always return original capitalization.
fn excerpt(text: &str, query: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let offset = lower.find(query)?;
    let at = lower[..offset].encode_utf16().count();
    let start = at.saturating_sub(90);
    let end = at + query.encode_utf16().count() + 90;
    let mut pos = 0;
    let mut snippet = String::new();
    for ch in text.chars() {
        if pos >= end {
            break;
        }
        if pos >= start && pos + ch.len_utf16() <= end {
            snippet.push(ch);
        }
        pos += ch.len_utf16();
    }
    Some(snippet)
}

pub(super) fn search(
    pages: &Value,
    args: &Value,
    mut event: Value,
) -> Result<ToolResult, &'static str> {
    let query = args["query"]
        .as_str()
        .filter(|s| s.encode_utf16().count() <= 200)
        .ok_or("检索词最多 200 字符。")?;
    let query = trim(query).to_lowercase();
    let mut indices = Vec::new();
    let mut hits = Vec::new();
    for (i, page) in pages.as_array().ok_or(PAGE_DENIED)?.iter().enumerate() {
        // A blank search grants the model metadata only. It must not manufacture source links.
        let mut item =
            json!({"paperId":page["paperId"], "page":page["page"], "label":page["label"]});
        if !query.is_empty() {
            let Some(snippet) = excerpt(page["text"].as_str().ok_or(PAGE_DENIED)?, &query) else {
                continue;
            };
            indices.push(i);
            item["excerpt"] = Value::String(snippet);
        }
        hits.push(item);
        if indices.len() >= 8 {
            break;
        }
    }
    event["pages"] = json!(indices);
    Ok(success(Value::Array(hits).to_string(), event))
}

pub(super) fn batch(
    request: &Value,
    args: &Value,
    mut event: Value,
) -> Result<ToolResult, &'static str> {
    let pages = request["corpus"]["pages"].as_array().ok_or(PAGE_DENIED)?;
    let start = args["offset"]
        .as_u64()
        .filter(|n| *n < pages.len() as u64)
        .ok_or(PAGE_DENIED)? as usize;
    let count = args["count"]
        .as_u64()
        .filter(|n| (1..=8).contains(n))
        .ok_or("每次只能读取 1 到 8 页。")? as usize;
    let max = (request["contextWindow"].as_u64().unwrap_or(32768) as usize / 3).min(32000);
    let mut end = start;
    let mut units = 0;
    for row in pages.iter().skip(start).take(count) {
        let size = super::super::budget::estimate(&row.to_string());
        if end > start && units + size > max {
            break;
        }
        units += size;
        end += 1;
    }
    event["pages"] = json!((start..end).collect::<Vec<_>>());
    Ok(success(json!({"pages":&pages[start..end],"total":pages.len(),"nextOffset":(end<pages.len()).then_some(end)}).to_string(),event))
}

pub(super) fn read(
    pages: &Value,
    args: &Value,
    mut event: Value,
) -> Result<ToolResult, &'static str> {
    // JSON Schema integer also allows 7.0. Grants are validated safe integers.
    let number = args["page"].as_f64().ok_or(PAGE_DENIED)?;
    let (index, row) = pages
        .as_array()
        .ok_or(PAGE_DENIED)?
        .iter()
        .enumerate()
        .find(|(_, row)| row["paperId"] == args["paperId"] && row["page"].as_f64() == Some(number))
        .ok_or(PAGE_DENIED)?;
    event["pages"] = json!([index]);
    Ok(success(row.to_string(), event))
}

pub(super) fn matrix(
    rows: &Value,
    args: &Value,
    mut event: Value,
    proposed: &mut Proposals,
) -> Result<ToolResult, &'static str> {
    let field = |key: &str| args[key].as_str().ok_or(PATCH_DENIED);
    let code = field("code")?;
    let column = field("column")?;
    let text = field("text")?;
    let quote = field("quote")?;
    if !matches!(column, "方法" | "数据集" | "结果")
        || trim(text).is_empty()
        || text.encode_utf16().count() > 1600
        || trim(quote).is_empty()
        || [text, quote]
            .iter()
            .any(|s| s.contains(['\r', '\n', '|', '｜']))
        || !rows.as_array().ok_or(PATCH_DENIED)?.iter().any(|row| {
            row["code"] == code
                && row["text"]
                    .as_str()
                    .is_some_and(|source| source.contains(quote))
        })
        || proposed.completed.len() >= 24
        || !proposed.completed.insert(format!("{code}{column}"))
    {
        return Err(PATCH_DENIED);
    }
    event["row"] = Value::String([code, column, text, quote].join("｜"));
    Ok(success("已交给用户核对，尚未写入。", event))
}
