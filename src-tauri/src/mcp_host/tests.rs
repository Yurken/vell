use super::*;
use reqwest::{Client, RequestBuilder, StatusCode};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    sync::mpsc,
};

fn channel() -> (Channel<Value>, mpsc::UnboundedReceiver<Value>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let channel = Channel::new(move |payload| {
        tx.send(payload.deserialize::<Value>().unwrap()).unwrap();
        Ok(())
    });
    (channel, rx)
}

fn client() -> Client {
    Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap()
}

fn post(server: &Value, message: Value) -> RequestBuilder {
    client()
        .post(server["url"].as_str().unwrap())
        .bearer_auth(server["token"].as_str().unwrap())
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Accept", "application/json, text/event-stream")
        .body(message.to_string())
}

fn ping() -> Value {
    json!({"jsonrpc":"2.0","id":1,"method":"ping"})
}

async fn next(rx: &mut mpsc::UnboundedReceiver<Value>) -> Value {
    timeout(Duration::from_secs(4), rx.recv())
        .await
        .expect("no message reached the channel")
        .unwrap()
}

async fn complete(host: &HostState, request: &Value, response: Value) -> Result<(), String> {
    host.reply(
        request["session"].as_str().unwrap(),
        request["id"].as_str().unwrap(),
        response,
    )
    .await
}

#[tokio::test]
async fn rejects_invalid_transport_before_dispatch() {
    let host = HostState::default();
    let (tx, mut rx) = channel();
    let server = host.start(tx, 0).await.unwrap();
    let url = server["url"].as_str().unwrap();
    assert!(url.starts_with("http://127.0.0.1:") && url.ends_with("/mcp"));
    let token = server["token"].as_str().unwrap();
    for (request, expected) in [
        (client().post(url), StatusCode::UNAUTHORIZED),
        (
            client().post(url).bearer_auth("incorrect"),
            StatusCode::UNAUTHORIZED,
        ),
        (
            post(&server, ping()).header("Origin", "https://example.com"),
            StatusCode::FORBIDDEN,
        ),
        (
            post(&server, ping()).header("Host", "other.test"),
            StatusCode::FORBIDDEN,
        ),
        (
            post(&server, ping()).header("Authorization", "Bearer second"),
            StatusCode::UNAUTHORIZED,
        ),
        (
            client()
                .post(url)
                .bearer_auth(token)
                .header("Content-Type", "text/plain"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
        ),
        (
            client().get(url).bearer_auth(token),
            StatusCode::METHOD_NOT_ALLOWED,
        ),
        (
            client().post(format!("{url}/other")).bearer_auth(token),
            StatusCode::NOT_FOUND,
        ),
        (post(&server, ping()).body("["), StatusCode::BAD_REQUEST),
        (
            post(&server, json!({"jsonrpc":"2.0","method":"tools/call"})),
            StatusCode::BAD_REQUEST,
        ),
        (
            post(
                &server,
                json!({"jsonrpc":"2.0","id":3,"method":"tools/call",
                "params":{"arguments":{"__proto__":{"unexpected":true}}}}),
            ),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), expected);
        assert!(!response
            .headers()
            .contains_key("access-control-allow-origin"));
    }
    // The endpoint can close on seeing the length, before an eager client
    // writes all its bytes. Ask for permission to continue before sending any.
    let port = reqwest::Url::parse(url).unwrap().port().unwrap();
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .unwrap();
    let headers = format!("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nExpect: 100-continue\r\nContent-Length: 2097153\r\nConnection: close\r\n\r\n");
    stream.write_all(headers.as_bytes()).await.unwrap();
    let mut response = String::new();
    timeout(Duration::from_secs(4), stream.read_to_string(&mut response))
        .await
        .unwrap()
        .unwrap();
    assert!(response.starts_with("HTTP/1.1 413"));
    assert!(rx.try_recv().is_err());
    host.stop(None).await;
}

#[tokio::test]
async fn independent_clients_can_share_rpc_ids_and_notifications_get_no_body() {
    let host = HostState::default();
    let (tx, mut rx) = channel();
    let server = host.start(tx, 0).await.unwrap();
    let msg = ping();
    let one = tokio::spawn(post(&server, msg.clone()).send());
    let first = next(&mut rx).await;
    let two = tokio::spawn(post(&server, msg.clone()).send());
    let second = next(&mut rx).await;
    assert_eq!(first["session"], server["session"]);
    assert_eq!(first["message"], msg);
    assert_ne!(first["id"], second["id"]);
    let reply = |n| json!({"jsonrpc":"2.0","id":1,"result":{"index":n}});
    complete(&host, &second, reply(2)).await.unwrap();
    complete(&host, &first, reply(1)).await.unwrap();
    assert!(complete(&host, &first, reply(3)).await.is_err());
    for (n, task) in [(1, one), (2, two)] {
        let response = task.await.unwrap().unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["content-type"], "application/json");
        assert_eq!(response.text().await.unwrap(), reply(n).to_string());
    }
    let message = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
    let notification = tokio::spawn(post(&server, message).send());
    complete(&host, &next(&mut rx).await, Value::Null)
        .await
        .unwrap();
    let response = notification.await.unwrap().unwrap();
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    assert!(response.bytes().await.unwrap().is_empty());
    host.stop(None).await;
}

#[tokio::test]
async fn restart_revokes_inflight_requests_and_stale_callbacks() {
    let host = HostState::default();
    let (tx, mut rx) = channel();
    let old = host.start(tx.clone(), 0).await.unwrap();
    let endpoint = reqwest::Url::parse(old["url"].as_str().unwrap()).unwrap();
    let port = endpoint.port().unwrap();
    // A client that never finishes sending headers must also be disconnected.
    let mut partial = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .unwrap();
    partial.write_all(b"POST /mcp HTTP/1.1\r\n").await.unwrap();
    let sending = tokio::spawn(post(&old, ping()).send());
    let ticket = next(&mut rx).await;
    let new = host.start(tx, port).await.unwrap();
    let mut byte = [0; 1];
    let read = timeout(Duration::from_secs(1), partial.read(&mut byte))
        .await
        .unwrap();
    assert!(matches!(read, Ok(0) | Err(_)));
    assert_eq!(old["url"], new["url"]);
    assert_ne!(old["session"], new["session"]);
    assert_ne!(old["token"], new["token"]);
    assert!(sending.await.unwrap().is_err());
    assert!(complete(&host, &ticket, Value::Null).await.is_err());
    host.stop(old["session"].as_str()).await;
    assert_eq!(
        post(&old, ping()).send().await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    host.stop(new["session"].as_str()).await;
    assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .is_err());
}

#[tokio::test]
async fn channel_preserves_large_uploads_and_multibyte_results() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let host = HostState::default();
    let (tx, mut rx) = channel();
    let server = host.start(tx, 0).await.unwrap();
    let chunk = STANDARD.encode(vec![0x71; 1024 * 1024]);
    let message = json!({"jsonrpc":"2.0","method":"tools/call","id":1,
        "params":{"name":"vell_import_pdf","arguments":{"base64":chunk}}});
    let sending = tokio::spawn(post(&server, message).send());
    let request = next(&mut rx).await;
    assert_eq!(request["message"]["params"]["arguments"]["base64"], chunk);
    let content = "研究".repeat(350_000);
    let response = json!({"jsonrpc":"2.0","id":1,"result":{"text":content}});
    complete(&host, &request, response).await.unwrap();
    let bytes = sending.await.unwrap().unwrap().bytes().await.unwrap();
    let result: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(result["result"]["text"], content);
    host.stop(None).await;
}

#[tokio::test]
async fn modern_headers_match_body_before_invoking_a_tool() {
    let host = HostState::default();
    let (tx, mut rx) = channel();
    let server = host.start(tx, 0).await.unwrap();
    let tool = |name: &str| {
        let msg = json!({"jsonrpc":"2.0","method":"tools/call","id":"x","params":{
            "name":"示例", "arguments":{},
            "_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28",
                "io.modelcontextprotocol/clientInfo":{"name":"test","version":"1"},
                "io.modelcontextprotocol/clientCapabilities":{}}
        }});
        post(&server, msg)
            .header("MCP-Protocol-Version", "2026-07-28")
            .header("MCP-Method", "tools/call")
            .header("MCP-Name", name)
    };
    for (request, code) in [
        (tool("different"), -32020),
        (
            post(&server, ping()).header("MCP-Protocol-Version", "2010-01-01"),
            -32022,
        ),
    ] {
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let data: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert_eq!(data["error"]["code"], code);
    }
    assert!(rx.try_recv().is_err());
    let sending = tokio::spawn(tool("=?base64?56S65L6L?=").send());
    let request = next(&mut rx).await;
    complete(
        &host,
        &request,
        json!({"jsonrpc":"2.0","id":"x","result":{}}),
    )
    .await
    .unwrap();
    assert_eq!(sending.await.unwrap().unwrap().status(), StatusCode::OK);
    let msg = json!({"jsonrpc":"2.0","id":4,"method":"unsupported/method",
      "params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}});
    let missing = post(&server, msg)
        .header("MCP-Protocol-Version", "2026-07-28")
        .header("MCP-Method", "unsupported/method");
    let sending = tokio::spawn(missing.send());
    complete(
        &host,
        &next(&mut rx).await,
        json!({"jsonrpc":"2.0","id":4,"error":{"code":-32601}}),
    )
    .await
    .unwrap();
    assert_eq!(
        sending.await.unwrap().unwrap().status(),
        StatusCode::NOT_FOUND
    );
    host.stop(None).await;
}
