//! One decoder per provider request. Stream text as it arrives, but withhold
//! all tool calls until the complete turn has passed authorization checks.
use super::usage::safe_integer;
use super::{Call, Turn};
use serde_json::Value;
use std::collections::HashSet;

#[path = "responses.rs"]
mod responses;
#[cfg(test)]
#[path = "decode_tests.rs"]
mod tests;

const LIMIT: &str = "本轮工具调用已达上限。";
fn malformed() -> String {
    "模型返回的内容不完整或格式不受支持。".into()
}
fn required(value: &Value) -> Result<&str, String> {
    value.as_str().ok_or_else(malformed)
}
fn field(value: &Value) -> Result<&str, String> {
    if value.is_null() {
        Ok("")
    } else {
        required(value)
    }
}
fn index(value: &Value, key: &str) -> Result<Option<u64>, String> {
    value
        .get(key)
        .map(|n| safe_integer(n).ok_or_else(malformed))
        .transpose()
}

pub struct Decoder {
    provider: String,
    pub(super) has_output: bool,
    stop: String,
    text: String,
    units: usize,
    reasoning_units: usize,
    reasoning: String,
    // Insertion order is significant for fragmented parallel calls.
    calls: Vec<(u64, Call)>,
    responses: responses::Output,
}

impl Decoder {
    pub fn new(provider: &str) -> Self {
        Self {
            provider: provider.into(),
            has_output: false,
            stop: String::new(),
            text: String::new(),
            units: 0,
            reasoning_units: 0,
            reasoning: String::new(),
            calls: Vec::new(),
            responses: responses::Output::default(),
        }
    }

    pub fn push(&mut self, frame: &Value) -> Result<String, String> {
        let delta = match self.provider.as_str() {
            "anthropic" => self.anthropic(frame)?,
            "responses" => self.responses.push(frame, &self.text)?,
            "openai" => self.chat(frame)?,
            _ => return Err(malformed()),
        };
        // Limits are in UTF-16 units, as in the editor. Count only new text.
        self.units += delta.encode_utf16().count();
        if self.units > 64_000 {
            return Err("模型回复过长，请缩小范围。".into());
        }
        self.text.push_str(&delta);
        Ok(delta)
    }

    fn new_call(&mut self, key: u64, call: Call) -> Result<(), String> {
        if self.calls.len() >= 4 {
            return Err(LIMIT.into());
        }
        if self.calls.iter().any(|(i, _)| *i == key) {
            return Err(malformed());
        }
        self.calls.push((key, call));
        Ok(())
    }

    fn chat(&mut self, frame: &Value) -> Result<String, String> {
        let choices = frame["choices"].as_array().ok_or_else(malformed)?;
        let mut text = String::new();
        // Validate the whole packet, even when only the first choice is used.
        for (i, choice) in choices.iter().enumerate() {
            if !choice.is_object() || index(choice, "index")?.is_some_and(|k| i == 0 && k != 0) {
                return Err(malformed());
            }
            let stop = field(&choice["finish_reason"])?;
            if i == 0 && !stop.is_empty() {
                self.stop = stop.to_owned();
            }
            let delta = &choice["delta"];
            self.chat_part(delta, i == 0, &mut text)?;
            self.chat_part(&choice["message"], i == 0 && delta.is_null(), &mut text)?;
        }
        Ok(text)
    }

    fn chat_part(&mut self, part: &Value, selected: bool, text: &mut String) -> Result<(), String> {
        if part.is_null() {
            return Ok(());
        }
        if !part.is_object() {
            return Err(malformed());
        }
        let content = field(&part["content"])?;
        let reasoning = field(&part["reasoning_content"])?;
        if selected {
            self.reasoning_units += reasoning.encode_utf16().count();
            if self.reasoning_units > 512_000 {
                return Err("模型回复过长，请缩小范围。".into());
            }
            text.push_str(content);
            self.reasoning.push_str(reasoning);
        }
        if !part["tool_calls"].is_null() {
            let list = part["tool_calls"].as_array().ok_or_else(malformed)?;
            for (i, item) in list.iter().enumerate() {
                let key = index(item, "index")?.unwrap_or(i as u64);
                let f = &item["function"];
                if !f.is_object() {
                    return Err(malformed());
                }
                let id = field(&item["id"])?;
                let name = field(&f["name"])?;
                let args = field(&f["arguments"])?;
                if !selected {
                    continue;
                }
                if let Some((_, call)) = self.calls.iter_mut().find(|(k, _)| *k == key) {
                    call.id.push_str(id);
                    call.name.push_str(name);
                    call.args.push_str(args);
                } else {
                    self.new_call(
                        key,
                        Call {
                            id: id.into(),
                            name: name.into(),
                            args: args.into(),
                        },
                    )?;
                }
            }
        }
        Ok(())
    }

    fn check_block(block: &Value) -> Result<(), String> {
        required(&block["type"])?;
        for key in ["text", "name", "id"] {
            field(&block[key])?;
        }
        Ok(())
    }

    fn anthropic(&mut self, frame: &Value) -> Result<String, String> {
        let key = index(frame, "index")?.unwrap_or(0);
        field(&frame["stop_reason"])?;
        if let Some(blocks) = frame.get("content") {
            for block in blocks.as_array().ok_or_else(malformed)? {
                Self::check_block(block)?
            }
        }
        if let Some(block) = frame.get("content_block") {
            Self::check_block(block)?
        }
        if let Some(delta) = frame.get("delta") {
            if !delta.is_object() {
                return Err(malformed());
            }
            for key in ["type", "text", "partial_json", "stop_reason"] {
                field(&delta[key])?;
            }
        }
        let mut text = String::new();
        match required(&frame["type"])? {
            "error" => return Err(malformed()),
            "message" => {
                let blocks = frame["content"].as_array().ok_or_else(malformed)?;
                for (i, block) in blocks.iter().enumerate() {
                    match required(&block["type"])? {
                        "text" => text.push_str(field(&block["text"])?),
                        "tool_use" => self.new_call(
                            i as u64,
                            Call {
                                id: required(&block["id"])?.into(),
                                name: required(&block["name"])?.into(),
                                args: if block["input"].is_null() {
                                    "{}".into()
                                } else {
                                    block["input"].to_string()
                                },
                            },
                        )?,
                        _ => {}
                    }
                }
                self.stop = field(&frame["stop_reason"])?.into();
            }
            "content_block_start" => {
                let block = &frame["content_block"];
                if required(&block["type"])? == "tool_use" {
                    self.new_call(
                        key,
                        Call {
                            id: required(&block["id"])?.into(),
                            name: required(&block["name"])?.into(),
                            args: String::new(),
                        },
                    )?;
                }
            }
            "content_block_delta" => {
                let delta = &frame["delta"];
                match field(&delta["type"])? {
                    "text_delta" => text.push_str(field(&delta["text"])?),
                    "input_json_delta" => {
                        let (_, call) = self
                            .calls
                            .iter_mut()
                            .find(|(i, _)| *i == key)
                            .ok_or_else(malformed)?;
                        call.args.push_str(field(&delta["partial_json"])?);
                    }
                    _ => {}
                }
            }
            "message_delta" => self.stop = field(&frame["delta"]["stop_reason"])?.into(),
            _ => {}
        }
        Ok(text)
    }

    pub fn finish(self, allowed: &[&str], seen: &mut HashSet<String>) -> Result<Turn, String> {
        self.finish_with_limit(allowed, seen, 12)
    }
    pub fn finish_with_limit(
        mut self,
        allowed: &[&str],
        seen: &mut HashSet<String>,
        limit: usize,
    ) -> Result<Turn, String> {
        let mut replay = Vec::new();
        if self.provider == "responses" {
            replay = self.responses.finish()?;
            for item in &replay {
                if item["type"] == "function_call" {
                    if self.calls.len() >= 4 {
                        return Err(LIMIT.into());
                    }
                    self.calls.push((
                        self.calls.len() as u64,
                        Call {
                            id: required(&item["call_id"])?.into(),
                            name: required(&item["name"])?.into(),
                            args: required(&item["arguments"])?.into(),
                        },
                    ));
                }
            }
            self.stop = if self.calls.is_empty() {
                "stop"
            } else {
                "tool_calls"
            }
            .into();
        }
        if seen.len() + self.calls.len() > limit {
            return Err(LIMIT.into());
        }
        match self.stop.as_str() {
            "length" | "max_tokens" => {
                return Err("回答达到模型长度限制，请缩小范围后重试。".into())
            }
            "tool_calls" | "tool_use" if !self.calls.is_empty() => {}
            "end_turn" | "stop" | "stop_sequence"
                if self.calls.is_empty() && (self.has_output || !self.text.trim().is_empty()) => {}
            _ => return Err(malformed()),
        }
        let mut ids = HashSet::new();
        for (_, call) in &mut self.calls {
            if !allowed.contains(&call.name.as_str()) {
                return Err("模型请求了未授权的工具，本轮已停止。".into());
            }
            if call.id.is_empty()
                || call.id.encode_utf16().count() > 256
                || call.args.encode_utf16().count() > 100_000
                || seen.contains(&call.id)
                || !ids.insert(call.id.clone())
            {
                return Err(malformed());
            }
            if call.args.is_empty() {
                call.args.push_str("{}")
            }
            if self.provider == "anthropic" {
                serde_json::from_str::<Value>(&call.args).map_err(|_| malformed())?;
            }
        }
        seen.extend(ids);
        Ok(Turn {
            text: self.text,
            reasoning: self.reasoning,
            replay,
            calls: self.calls.into_iter().map(|(_, call)| call).collect(),
        })
    }
}
