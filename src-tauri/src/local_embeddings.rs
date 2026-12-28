use reqwest::{redirect::Policy, Client};
use serde::Deserialize;
use std::time::Duration;

const MAX_RESPONSE: usize = 4 * 1024 * 1024;

#[derive(Deserialize)]
struct Batch {
    data: Vec<Vector>,
}
#[derive(Deserialize)]
struct Vector {
    index: usize,
    embedding: Vec<f32>,
}

fn endpoint(port: u16, model: &str, inputs: &[String]) -> Result<String, String> {
    if port == 0
        || model.trim().is_empty()
        || model.len() > 240
        || model.chars().any(char::is_control)
    {
        return Err("请检查本机端口和向量模型名称。".into());
    }
    if inputs.is_empty()
        || inputs.len() > 24
        || inputs.iter().any(|x| x.trim().is_empty() || x.len() > 8192)
    {
        return Err("本次检索的资料范围无效。".into());
    }
    Ok(format!("http://127.0.0.1:{port}/v1/embeddings"))
}

fn parse(bytes: &[u8], expected: usize) -> Result<Vec<Vec<f32>>, String> {
    let invalid = "向量结果不完整，请检查本机模型。";
    let mut batch: Batch = serde_json::from_slice(bytes).map_err(|_| invalid)?;
    let dim = batch.data.first().ok_or(invalid)?.embedding.len();
    if batch.data.len() != expected || !(2..=8192).contains(&dim) {
        return Err(invalid.into());
    }
    batch.data.sort_unstable_by_key(|v| v.index);
    batch
        .data
        .into_iter()
        .enumerate()
        .map(|(i, v)| {
            if v.index != i
                || v.embedding.len() != dim
                || !v.embedding.iter().all(|x| x.is_finite())
                || v.embedding.iter().all(|x| *x == 0.0)
            {
                return Err(invalid.into());
            }
            Ok(v.embedding)
        })
        .collect()
}

// Explicitly scoped text only. No inherited conversation, model key, proxy, DNS or redirects.
#[tauri::command]
pub async fn local_embeddings(
    port: u16,
    model: String,
    input: Vec<String>,
) -> Result<Vec<Vec<f32>>, String> {
    let address = endpoint(port, &model, &input)?;
    let count = input.len();
    let body = serde_json::json!({"model":model.trim(),"input":input}).to_string();
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(75))
        .build()
        .map_err(|_| "无法初始化本机向量检索。")?;
    let mut result = client
        .post(address)
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| "本机向量服务未响应，请检查端口和模型。")?;
    if !result.status().is_success() {
        return Err(format!(
            "本机向量服务返回 {}，请检查模型。",
            result.status().as_u16()
        ));
    }
    let mut data = Vec::new();
    while let Some(chunk) = result.chunk().await.map_err(|_| "本机向量服务中断。")? {
        if chunk.len() + data.len() > MAX_RESPONSE {
            return Err("向量响应过大，请使用较小的模型。".into());
        }
        data.extend_from_slice(&chunk)
    }
    parse(&data, count)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_batches_and_reorders_server_data() {
        assert!(endpoint(0, "example", &["a".into()]).is_err());
        assert!(endpoint(11434, "example", &vec!["资料".into(); 25]).is_err());
        assert_eq!(
            endpoint(11434, "bge", &["文稿".into()]).unwrap(),
            "http://127.0.0.1:11434/v1/embeddings"
        );
        let raw = br#"{"data":[{"index":1,"embedding":[0,1]},{"index":0,"embedding":[1,0]}]}"#;
        assert_eq!(parse(raw, 2).unwrap()[0], vec![1., 0.]);
        assert!(parse(raw, 1).is_err());
        for invalid in [
            r#"{"data":[{"index":0,"embedding":[0,0]}]}"#,
            r#"{"data":[{"index":1,"embedding":[1,0]}]}"#,
            r#"{"data":[{"index":0,"embedding":[1e1000,0]}]}"#,
        ] {
            assert!(parse(invalid.as_bytes(), 1).is_err());
        }
    }
    #[tokio::test]
    #[ignore = "uses localhost"]
    async fn sends_only_selected_text_and_never_follows_redirects() {
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
        };
        for redirect in [false, true] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let server = tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut data = Vec::new();
                let payload = loop {
                    let mut buf = [0; 4096];
                    let n = socket.read(&mut buf).await.unwrap();
                    assert!(n > 0 && data.len() < 8192);
                    data.extend_from_slice(&buf[..n]);
                    if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        let header = String::from_utf8_lossy(&data[..i]).to_lowercase();
                        assert!(header.starts_with("post /v1/embeddings "));
                        assert!(!header.contains("authorization"));
                        if let Ok(body) =
                            serde_json::from_slice::<serde_json::Value>(&data[i + 4..])
                        {
                            break body;
                        }
                    }
                };
                assert_eq!(
                    payload,
                    serde_json::json!({"model":"test","input":["开题"]})
                );
                let body = r#"{"data":[{"index":0,"embedding":[1,2]}]}"#;
                let status = if redirect {
                    "307 Temporary Redirect\r\nLocation: /forbidden"
                } else {
                    "200 OK"
                };
                socket.write_all(format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).as_bytes()).await.unwrap();
            });
            let result = local_embeddings(port, "test".into(), vec!["开题".into()]).await;
            server.await.unwrap();
            if redirect {
                assert!(result.unwrap_err().contains("307"))
            } else {
                assert_eq!(result.unwrap()[0], vec![1., 2.])
            }
        }
    }
}
