//! One image, one prompt and one model response. There is no conversation
//! state, tool registry, callback or attachment lookup in this path.
use super::native::{decode::Decoder, request, transport};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::jpeg::JpegDecoder, ImageDecoder};
use reqwest::Url;
use serde_json::{json, Value};
use std::{collections::HashSet, io::Cursor};

const BAD_IMAGE: &str = "请重新框选完整的 PNG 或 JPEG 图片。";
const TOO_LARGE: &str = "图片过大，请缩小图解范围。";
const MAX_URI: usize = 10_500_000;

pub(super) struct Figure {
    pub data: Value,
    url: Url,
    pub(super) uri: String,
    media: &'static str,
}

pub(super) fn prepare(mut data: Value) -> Result<Figure, String> {
    let Some(Value::String(uri)) = data.as_object_mut().and_then(|o| o.remove("image")) else {
        return Err(BAD_IMAGE.into());
    };
    if uri.len() > MAX_URI {
        return Err(TOO_LARGE.into());
    }
    let media = match uri.split_once(',') {
        Some(("data:image/png;base64", _)) => "image/png",
        Some(("data:image/jpeg;base64", _)) => "image/jpeg",
        _ => return Err(BAD_IMAGE.into()),
    };
    let allowed = [
        "taskId",
        "provider",
        "baseUrl",
        "model",
        "offline",
        "prompt",
        "apiKey",
        "credentialToken",
    ];
    if data
        .as_object()
        .is_none_or(|fields| fields.keys().any(|key| !allowed.contains(&key.as_str())))
    {
        return Err("图解请求包含未授权的内容。".into());
    }
    let url = request::model_endpoint(&mut data)?;
    Ok(Figure {
        data,
        url,
        uri,
        media,
    })
}

impl Figure {
    fn encoded(&self) -> &str {
        self.uri.split_once(',').map_or("", |(_, data)| data)
    }

    pub(super) async fn validate_image(&self) -> Result<(), String> {
        let bytes = STANDARD.decode(self.encoded()).map_err(|_| BAD_IMAGE)?;
        if self.media == "image/png" {
            crate::attachment::verified_png(bytes, None).await?;
        } else {
            if !bytes.starts_with(b"\xff\xd8\xff") || !bytes.ends_with(b"\xff\xd9") {
                return Err(BAD_IMAGE.into());
            }
            let jpeg = JpegDecoder::new(Cursor::new(bytes)).map_err(|_| BAD_IMAGE)?;
            let (width, height) = jpeg.dimensions();
            if !crate::attachment::dimensions_fit(width, height) {
                return Err(TOO_LARGE.into());
            }
        }
        Ok(())
    }

    fn payload(&self) -> Value {
        let provider = &self.data["provider"];
        let prompt = &self.data["prompt"];
        let mut body = json!({"model": self.data["model"], "stream": false});
        if provider == "anthropic" {
            body["max_tokens"] = json!(8192);
            body["messages"] = json!([{"role":"user","content":[
                {"type":"image","source":{"type":"base64","media_type":self.media,"data":self.encoded()}},
                {"type":"text","text":prompt}
            ]}]);
        } else if provider == "responses" {
            body["store"] = json!(false);
            body["input"] = json!([{"role":"user","content":[
                {"type":"input_text","text":prompt},
                {"type":"input_image","image_url":self.uri}
            ]}]);
        } else {
            body["messages"] = json!([{"role":"user","content":[
                {"type":"text","text":prompt},
                {"type":"image_url","image_url":{"url":self.uri}}
            ]}]);
        }
        body
    }

    pub(super) async fn execute(self) -> Result<String, String> {
        let client = transport::client(&self.data)?;
        let provider = self.data["provider"].as_str().ok_or("未知的模型接口")?;
        let mut decoder = Decoder::new(provider);
        transport::stream(&client, &self.url, self.payload(), |mut frame| {
            if provider == "openai" {
                join_text_parts(&mut frame)?;
            }
            decoder.push(&frame).map(|_| ())
        })
        .await?;
        // Never accept a partially generated document or a tool request.
        let answer = decoder.finish(&[], &mut HashSet::new())?.text;
        if let Some(key) = self.data["apiKey"].as_str().filter(|key| key.len() >= 8) {
            if answer.contains(key) {
                return Err("模型响应包含凭据信息，已丢弃。".into());
            }
        }
        Ok(answer)
    }
}

// Some multimodal gateways return the answer as text blocks. Never follow
// image links or discard non-text blocks to recover a partial document.
fn join_text_parts(frame: &mut Value) -> Result<(), String> {
    let Some(content) = frame.pointer_mut("/choices/0/message/content") else {
        return Ok(());
    };
    let Some(parts) = content.as_array() else {
        return Ok(());
    };
    let mut text = String::new();
    for part in parts {
        let value = part["text"]
            .as_str()
            .filter(|_| part["type"] == "text" || part["type"].is_null())
            .ok_or("图解回复包含无法读取的内容，请尝试其他模型。")?;
        text.push_str(value);
    }
    *content = Value::String(text);
    Ok(())
}

#[cfg(test)]
#[path = "figure_tests.rs"]
mod tests;
