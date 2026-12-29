use super::*;
use image::{codecs::jpeg::JpegEncoder, ExtendedColorType};

fn request() -> Value {
    let png = STANDARD.encode(crate::attachment::tests::sample());
    json!({
        "taskId":"single", "model":"local-test", "provider":"openai", "offline":true,
        "baseUrl":"http://localhost:9999", "prompt":"节点之间如何连接？", "apiKey":"fixture-only",
        "image":format!("data:image/png;base64,{png}")
    })
}

#[test]
fn rejects_unapproved_data_and_invalid_destinations() {
    for field in [
        "history",
        "page",
        "corpus",
        "matrix",
        "mcpEnabled",
        "tools",
        "credentialToken",
        "previous_response_id",
    ] {
        let mut input = request();
        input[field] = json!(true);
        assert!(prepare(input).is_err());
    }
    for (field, value) in [
        ("image", "https://example.invalid/image.png".into()),
        ("image", "data:image/svg+xml;base64,AAAA".into()),
        ("image", "x".repeat(MAX_URI + 1)),
        ("taskId", "".into()),
        ("prompt", "词".repeat(64_001)),
        ("baseUrl", "https://remote.invalid/v1".into()),
        ("baseUrl", "http://localhost?token=private".into()),
    ] {
        let mut input = request();
        input[field] = Value::String(value);
        assert!(prepare(input).is_err());
    }
}

#[tokio::test]
async fn checks_mime_base64_and_dimensions_before_transmitting() {
    let mut bytes = Vec::new();
    JpegEncoder::new(&mut bytes)
        .encode(&[0, 32, 255], 1, 1, ExtendedColorType::Rgb8)
        .unwrap();
    let mut input = request();
    let valid = STANDARD.encode(&bytes);
    input["image"] = json!(format!("data:image/jpeg;base64,{valid}"));
    prepare(input.clone())
        .unwrap()
        .validate_image()
        .await
        .unwrap();
    let start = bytes.windows(2).position(|x| x == b"\xff\xc0").unwrap();
    bytes[start + 7..start + 9].copy_from_slice(&8193u16.to_be_bytes());
    for uri in [
        "data:image/png;base64,!".into(),
        "data:image/jpeg;base64,/9j/".into(),
        format!("data:image/png;base64,{valid}"),
        format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)),
    ] {
        input["image"] = json!(uri);
        assert!(prepare(input.clone())
            .unwrap()
            .validate_image()
            .await
            .is_err());
    }
}

#[tokio::test]
async fn provider_payloads_have_one_user_message_and_no_session_metadata() {
    for (provider, path) in [
        ("openai", "/v1/chat/completions"),
        ("responses", "/v1/responses"),
        ("anthropic", "/v1/messages"),
    ] {
        let mut input = request();
        input["provider"] = json!(provider);
        let task = prepare(input.clone()).unwrap();
        task.validate_image().await.unwrap();
        assert_eq!(task.url.path(), path);
        let body = task.payload();
        assert!(!body.to_string().contains("fixture-only"));
        assert_eq!(body["stream"], false);
        assert!(body.get("taskId").is_none() && body.get("tools").is_none());
        let key = if provider == "responses" {
            "input"
        } else {
            "messages"
        };
        assert_eq!(body[key].as_array().unwrap().len(), 1);
        assert_eq!(body[key][0]["role"], "user");
        let parts = &body[key][0]["content"];
        assert_eq!(parts.as_array().unwrap().len(), 2);
        match provider {
            "anthropic" => {
                assert_eq!(parts[0]["source"]["media_type"], "image/png");
                assert_eq!(parts[0]["source"]["data"], task.encoded());
                assert_eq!(parts[1]["text"], input["prompt"]);
            }
            "responses" => {
                assert_eq!(body["store"], false);
                assert_eq!(parts[0]["text"], input["prompt"]);
                assert_eq!(parts[1]["image_url"], input["image"]);
            }
            _ => {
                assert_eq!(parts[0]["text"], input["prompt"]);
                assert_eq!(parts[1]["image_url"]["url"], input["image"]);
            }
        }
    }
}
