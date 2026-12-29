//! Stateless Responses replay. Construct each allowed item explicitly: replay
//! must not introduce other roles, provider tools or remote item references.
use super::{index, malformed, required};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Default)]
pub(super) struct Output {
    completed: bool,
    items: BTreeMap<u64, Value>,
}

fn clean(item: &Value) -> Result<Value, String> {
    let mut out = match required(&item["type"])? {
        "function_call" => {
            let mut call = json!({
                "type": "function_call",
                "call_id":required(&item["call_id"])?,
                "name":required(&item["name"])?,
                "arguments":required(&item["arguments"])?,
            });
            if let Some(status) = item.get("status") {
                if !status.is_null() && status != "completed" {
                    return Err(malformed());
                }
                call["status"] = status.clone();
            }
            call
        }
        "message" if item["role"] == "assistant" => {
            let mut parts = Vec::new();
            for part in item["content"].as_array().ok_or_else(malformed)? {
                parts.push(match required(&part["type"])? {
                    "output_text" => json!({"type":"output_text","text":required(&part["text"])?,"annotations":[]}),
                    "refusal" => json!({"type":"refusal","refusal":required(&part["refusal"])?}),
                    _ => return Err(malformed()),
                })
            }
            let mut message = json!({
                "type":"message","role":"assistant","status":"completed","content":parts
            });
            if let Some(phase) = item.get("phase") {
                if !phase.is_null()
                    && !matches!(phase.as_str(), Some("commentary" | "final_answer"))
                {
                    return Err(malformed());
                }
                message["phase"] = phase.clone();
            }
            message
        }
        "reasoning" => {
            if item["encrypted_content"].is_null() {
                Value::Null
            } else {
                let encrypted = required(&item["encrypted_content"])?;
                if encrypted.is_empty() {
                    Value::Null
                } else {
                    json!({"type":"reasoning","encrypted_content":encrypted,"summary":[]})
                }
            }
        }
        _ => return Err(malformed()),
    };
    if let Some(id) = item.get("id") {
        let id = required(id)?;
        if !out.is_null() {
            out["id"] = Value::String(id.into());
        }
    }
    Ok(out)
}

impl Output {
    pub(super) fn push(&mut self, frame: &Value, streamed: &str) -> Result<String, String> {
        if self.completed {
            return Err("重复的模型响应。".into());
        }
        if !frame.is_object() {
            return Err(malformed());
        }
        let kind = frame
            .get("type")
            .map(required)
            .transpose()?
            .unwrap_or_default();
        let object = frame.get("object").map(required).transpose()?;
        let delta = frame
            .get("delta")
            .map(required)
            .transpose()?
            .unwrap_or_default();
        let key = index(frame, "output_index")?;
        match kind {
            "response.failed" | "error" => {
                return Err("Responses 请求失败，请检查接口类型、模型和工具支持。".into())
            }
            "response.incomplete" => return Err("模型回复不完整，本轮未执行新的操作。".into()),
            "response.output_text.delta" | "response.refusal.delta" => return Ok(delta.to_owned()),
            "response.output_item.done" => {
                if let Some(i) = key {
                    if self.items.insert(i, clean(&frame["item"])?).is_some() {
                        return Err("重复的模型输出。".into());
                    }
                }
            }
            _ => {}
        }
        if kind != "response.completed" && object != Some("response") {
            return Ok(String::new());
        }
        let response = if frame["response"].is_null() {
            frame
        } else {
            &frame["response"]
        };
        if response["status"] != "completed" {
            return Err(malformed());
        }
        // Compatible providers may send done items followed by an empty envelope.
        for (i, item) in response["output"]
            .as_array()
            .ok_or_else(malformed)?
            .iter()
            .enumerate()
        {
            self.items.insert(i as u64, clean(item)?);
        }
        let mut content = String::new();
        for item in self.items.values() {
            if let Some(parts) = item["content"].as_array() {
                for part in parts {
                    let key = if part["type"] == "output_text" {
                        "text"
                    } else {
                        "refusal"
                    };
                    content.push_str(required(&part[key])?);
                }
            }
        }
        self.completed = true;
        if streamed.is_empty() {
            Ok(content)
        } else if !content.is_empty() && content != streamed {
            Err("模型流与最终内容不一致。".into())
        } else {
            Ok(String::new())
        }
    }

    pub(super) fn finish(self) -> Result<Vec<Value>, String> {
        if !self.completed {
            return Err(malformed());
        }
        Ok(self
            .items
            .into_values()
            .filter(|item| !item.is_null())
            .collect())
    }
}
