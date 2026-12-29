//! One client per task. Dropping the future cancels the in-flight read.
//! Upstream error bodies, URLs and authorization headers never appear in UI errors.
use reqwest::{header, redirect, Client, Response, Url};
use serde_json::Value;
use std::time::Duration;

const FAILED: &str = "无法读取模型响应，请检查服务地址和接口类型。";
const MALFORMED: &str = "模型返回的内容不完整或格式不受支持。";
const MAX_RESPONSE: usize = 2_000_000;

pub fn client(request: &Value) -> Result<Client, String> {
    let mut headers = header::HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static("application/json"),
    );
    headers.insert(
        header::ACCEPT,
        header::HeaderValue::from_static("text/event-stream"),
    );
    headers.insert(
        header::ACCEPT_ENCODING,
        header::HeaderValue::from_static("identity"),
    );
    let anthropic = request["provider"] == "anthropic";
    if anthropic {
        headers.insert(
            "anthropic-version",
            header::HeaderValue::from_static("2023-06-01"),
        );
    }
    if let Some(key) = request["apiKey"].as_str().filter(|k| !k.is_empty()) {
        let (name, value) = if anthropic {
            ("x-api-key", key.to_owned())
        } else {
            ("authorization", format!("Bearer {key}"))
        };
        let mut header =
            header::HeaderValue::from_str(&value).map_err(|_| "请检查模型密钥格式。")?;
        header.set_sensitive(true);
        headers.insert(name, header);
    }
    Client::builder()
        .no_proxy()
        .redirect(redirect::Policy::none())
        .retry(reqwest::retry::never())
        .default_headers(headers)
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| FAILED.into())
}

fn failure(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "模型请求超时。"
    } else {
        FAILED
    }
    .into()
}

pub async fn stream(
    client: &Client,
    url: &Url,
    body: Value,
    mut on_frame: impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    let tools = body.get("tools").is_some();
    let mut request = client.post(url.clone());
    let single = body["stream"] == false;
    if single {
        request = request
            .header(header::ACCEPT, "application/json")
            .timeout(Duration::from_secs(300));
    }
    let response = request
        .body(serde_json::to_vec(&body).map_err(|_| FAILED)?)
        .send()
        .await
        .map_err(failure)?;
    let status = response.status();
    if !status.is_success() {
        if single && matches!(status.as_u16(), 400 | 413 | 422) {
            return Err(format!(
                "模型服务返回 HTTP {}，请确认模型支持图片，或缩小图解范围。",
                status.as_u16()
            ));
        }
        if tools && matches!(status.as_u16(), 400 | 422) {
            return Err(
                "模型拒绝了请求，请检查接口类型和模型名称。若模型不支持工具，请使用仅文本模式。"
                    .into(),
            );
        }
        return Err(format!(
            "模型服务返回 HTTP {}，请检查地址、模型名称及凭据。",
            status.as_u16()
        ));
    }
    read(response, single, &mut on_frame).await
}

async fn read(
    mut response: Response,
    single: bool,
    on_frame: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|h| h.to_str().ok())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let json = content_type.contains("application/json")
        || (single && !content_type.contains("text/event-stream"));
    let mut frames = Frames::default();
    while let Some(bytes) = response.chunk().await.map_err(failure)? {
        if frames.push(&bytes, json, on_frame)? {
            return Ok(());
        }
    }
    if json {
        on_frame(serde_json::from_slice(&frames.pending).map_err(|_| MALFORMED)?)?;
    } else if !frames.pending.is_empty() {
        line(&frames.pending, on_frame)?;
    }
    Ok(())
}

#[derive(Default)]
struct Frames {
    pending: Vec<u8>,
    bytes: usize,
}
impl Frames {
    fn push(
        &mut self,
        part: &[u8],
        json: bool,
        send: &mut impl FnMut(Value) -> Result<(), String>,
    ) -> Result<bool, String> {
        self.bytes += part.len();
        if self.bytes > MAX_RESPONSE {
            return Err("模型回复超出限制，请缩小范围。".into());
        }
        if json {
            self.pending.extend_from_slice(part);
            return Ok(false);
        }
        // Keep partial UTF-8 bytes until a complete SSE line arrives.
        for fragment in part.split_inclusive(|b| *b == b'\n') {
            self.pending.extend_from_slice(fragment);
            if fragment.last() == Some(&b'\n') {
                if line(&self.pending, send)? {
                    return Ok(true);
                }
                self.pending.clear();
            }
        }
        Ok(false)
    }
}
fn line(raw: &[u8], send: &mut impl FnMut(Value) -> Result<(), String>) -> Result<bool, String> {
    let line = std::str::from_utf8(raw)
        .map_err(|_| MALFORMED)?
        .trim_start_matches('\u{feff}');
    let Some(data) = line.strip_prefix("data:").map(str::trim) else {
        return Ok(false);
    };
    if data == "[DONE]" {
        return Ok(true);
    }
    if !data.is_empty() {
        send(serde_json::from_str(data).map_err(|_| MALFORMED)?)?
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragmented_chinese_stream_skips_comments_and_ends_without_waiting_for_connection_close() {
        let source =
            ": ping\r\ndata: {\"text\":\"研究📖\"}\r\n\ndata: [DONE]\ninvalid\n".as_bytes();
        for n in 1..=source.len() {
            let mut frames = Frames::default();
            let mut values = vec![];
            let done = source.chunks(n).any(|chunk| {
                frames
                    .push(chunk, false, &mut |v| {
                        values.push(v);
                        Ok(())
                    })
                    .unwrap()
            });
            assert!(done);
            assert_eq!(values, [serde_json::json!({"text":"研究📖"})]);
        }
    }
    #[test]
    fn malformed_lines_and_excess_bytes_stop_without_emitting_content() {
        for part in [
            b"data: {secret}\n".as_slice(),
            b"data: \xff\n",
            &vec![b'a'; MAX_RESPONSE + 1],
        ] {
            assert!(Frames::default()
                .push(part, false, &mut |_| panic!())
                .is_err());
        }
    }
}
