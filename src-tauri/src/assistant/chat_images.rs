//! Only PNG data from the composer is accepted. A localImage path is always
//! created here and belongs to the current turn, never supplied by a caller.
use super::native;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::io::Write;
use tempfile::TempPath;

const PREFIX: &str = "data:image/png;base64,";
const MAX_BYTES: usize = 16 * 1024 * 1024;
const TOO_LARGE: &str = "本条消息的图片处理后合计超过 16 MiB，请移除部分图片或分次发送。";
const INVALID: &str = "粘贴的图片无效，请重新复制图片。";
const TEMP_ERROR: &str = "无法为 Codex 准备临时图片，请检查临时目录和磁盘空间。";

#[derive(Default)]
pub(super) struct Images {
    pub inline: Vec<String>,
    pub local: Vec<TempPath>,
    pub tokens: usize,
    sizes: Vec<[u32; 2]>,
}

impl Images {
    pub fn is_empty(&self) -> bool {
        self.inline.is_empty() && self.local.is_empty()
    }
}

async fn temporary_png(bytes: Vec<u8>) -> Result<TempPath, String> {
    // Close the handle before handing the path to the CLI (including Windows).
    // Dropping the TempPath unlinks it, also on failure or cancellation.
    tokio::task::spawn_blocking(move || {
        let mut file = tempfile::Builder::new()
            .prefix("vell-")
            .suffix(".png")
            .tempfile()?;
        if !file.path().is_absolute() || file.path().to_str().is_none() {
            return Err(std::io::ErrorKind::InvalidInput.into());
        }
        file.write_all(&bytes)?;
        Ok::<_, std::io::Error>(file.into_temp_path())
    })
    .await
    .map_err(|_| TEMP_ERROR)?
    .map_err(|_| TEMP_ERROR.to_owned())
}

fn check_size(images: &[String]) -> Result<(), String> {
    let mut remaining = MAX_BYTES;
    // Reject oversized batches before decoding or creating any files. The
    // decoder below also verifies the exact Base64 alphabet and padding.
    for uri in images {
        let data = uri.strip_prefix(PREFIX).ok_or(INVALID)?;
        if data.is_empty() || data.len() % 4 != 0 {
            return Err(INVALID.into());
        }
        let padding = usize::from(data.ends_with('=')) + usize::from(data.ends_with("=="));
        let bytes = data.len() / 4 * 3 - padding;
        remaining = remaining.checked_sub(bytes).ok_or(TOO_LARGE)?;
    }
    Ok(())
}

async fn verify(images: &[String], local: bool) -> Result<Images, String> {
    check_size(images)?;
    let mut result = Images::default();
    for uri in images {
        let bytes = STANDARD.decode(&uri[PREFIX.len()..]).map_err(|_| INVALID)?;
        let bytes = crate::attachment::verified_png(bytes, None).await?;
        // verified_png has checked the IHDR and bounded both dimensions.
        let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
        let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
        result.sizes.push([width, height]);
        if local {
            result.local.push(temporary_png(bytes).await?);
        } else {
            result.tokens += (width.div_ceil(32) * height.div_ceil(32)).clamp(64, 1024) as usize;
        }
    }
    Ok(result)
}

pub(super) async fn local_files(images: &[String]) -> Result<Vec<TempPath>, String> {
    Ok(verify(images, true).await?.local)
}

pub(super) async fn attach(task: &mut native::Request, value: Value) -> Result<(), String> {
    let images = serde_json::from_value::<Vec<String>>(value).map_err(|_| INVALID)?;
    let data = &task.data;
    if images.is_empty()
        || data["workspace"].is_object()
        || data["mcpEnabled"] == true
        || data["history"].as_array().is_some_and(|h| !h.is_empty())
        || !data["corpus"].is_null()
        || !data["matrix"].is_null()
    {
        return Err("图片仅用于本轮所选资料，请重新确认发送范围。".into());
    }
    let local = data["provider"] == "codex";
    task.images = verify(&images, local).await?;
    task.data["imageSizes"] = serde_json::json!(task.images.sizes);
    if !local {
        task.images.inline = images;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn task() -> native::Request {
        native::prepare(json!({
            "v":1,"type":"start","taskId":"t","sessionId":"s","projectId":"p","attempt":1,
            "baseUrl":"http://localhost:8080","model":"local","offline":true,"prompt":"看图"
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn rejects_invalid_images_and_other_grants() {
        let png = format!(
            "{PREFIX}{}",
            STANDARD.encode(crate::attachment::tests::sample())
        );
        for value in [
            json!(null),
            json!([]),
            json!([{"path":"/private/secret.png"}]),
            json!(["https://example.invalid/picture.png"]),
            json!(["file:///private/secret.png"]),
            json!(["data:image/svg+xml;base64,PHN2Zy8+"]),
            json!([format!("{PREFIX}!")]),
            json!([format!("{PREFIX}AAAA")]),
            json!(["/tmp/screenshot.png"]),
        ] {
            let mut request = task();
            assert!(attach(&mut request, value).await.is_err());
            assert!(request.images.is_empty());
        }
        for (key, value) in [
            ("history", json!([{"role":"user","content":"private"}])),
            ("workspace", json!({})),
            ("mcpEnabled", json!(true)),
            ("matrix", json!([])),
            ("corpus", json!({})),
        ] {
            let mut request = task();
            request.data[key] = value;
            assert!(attach(&mut request, json!([png])).await.is_err());
        }
    }

    #[tokio::test]
    async fn accepts_many_small_images_and_cleans_up_local_files() {
        let bytes = crate::attachment::tests::sample();
        let uri = format!("{PREFIX}{}", STANDARD.encode(&bytes));
        let mut request = task();
        request.data["provider"] = json!("codex");
        attach(&mut request, json!(vec![&uri; 9])).await.unwrap();
        assert!(request.images.inline.is_empty());
        let turns = super::super::codex::input("看图", None, &request.images.local);
        assert_eq!(turns.len(), 10);
        assert_eq!(turns[0], json!({"type":"text","text":"看图"}));
        assert!(!json!(turns).to_string().contains(PREFIX));
        for item in &turns[1..] {
            assert_eq!(item["type"], "localImage");
            let path = std::path::Path::new(item["path"].as_str().unwrap());
            assert!(path.is_absolute());
            assert_eq!(std::fs::read(path).unwrap(), bytes);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(path.metadata().unwrap().permissions().mode() & 0o077, 0);
            }
        }
        drop(request);
        for item in &turns[1..] {
            assert!(!std::path::Path::new(item["path"].as_str().unwrap()).exists());
        }

        let mut request = task();
        request.data["contextWindow"] = json!(4096);
        request.data["tools"] = json!(false);
        attach(&mut request, json!(vec![&uri; 9])).await.unwrap();
        assert!(request.images.local.is_empty());
        let (body, _, _) =
            native::budget::payload(&request.data, &request.images, &[], &[], false, false)
                .unwrap();
        assert_eq!(body["messages"][1]["content"].as_array().unwrap().len(), 10);
    }

    #[test]
    fn size_limit_is_inclusive_and_accounts_for_base64_padding() {
        let part = format!("{PREFIX}{}", STANDARD.encode(vec![0; MAX_BYTES / 8]));
        let mut images = vec![part; 8];
        check_size(&images).unwrap();
        images.push(format!("{PREFIX}AQ=="));
        assert_eq!(check_size(&images).unwrap_err(), TOO_LARGE);
    }

    #[tokio::test]
    async fn only_the_current_prompt_gets_images_on_every_api_route() {
        let raw = STANDARD.encode(crate::attachment::tests::sample());
        let uri = format!("{PREFIX}{raw}");
        let mut request = task();
        attach(&mut request, json!([uri, uri])).await.unwrap();
        assert!(!request.data.to_string().contains(&raw));
        let previous = [json!({"role":"assistant","content":"查阅结果"})];
        for provider in ["openai", "responses", "anthropic"] {
            request.data["provider"] = json!(provider);
            let (body, _, _) = native::budget::payload(
                &request.data,
                &request.images,
                &[],
                &previous,
                false,
                false,
            )
            .unwrap();
            let key = if provider == "responses" {
                "input"
            } else {
                "messages"
            };
            let rows = body[key].as_array().unwrap();
            assert_eq!(rows.last().unwrap(), &previous[0]);
            let content = &rows[rows.len() - 2]["content"];
            assert_eq!(content.as_array().unwrap().len(), 3);
            match provider {
                "anthropic" => {
                    assert_eq!(
                        content[0]["source"],
                        json!({"type":"base64","media_type":"image/png","data":raw})
                    );
                    assert_eq!(content[2]["text"], "看图");
                }
                "responses" => {
                    assert_eq!(content[0]["type"], "input_text");
                    assert_eq!(content[1], json!({"type":"input_image","image_url":uri}));
                }
                _ => {
                    assert_eq!(content[0]["text"], "看图");
                    assert_eq!(
                        content[1],
                        json!({"type":"image_url","image_url":{"url":uri}})
                    );
                }
            }
            assert_eq!(body.to_string().matches(&raw).count(), 2);
        }
    }
}
