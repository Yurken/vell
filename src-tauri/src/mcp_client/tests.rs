use super::*;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};

fn http_config(url: &str) -> Config {
    serde_json::from_value(
        json!({"transport":"http","name":"local test","url":url,"token":"synthetic-secret"}),
    )
    .unwrap()
}

#[test]
fn rejects_unsafe_server_addresses_and_arguments() {
    for url in [
        "file:///tmp/x",
        "http://external.invalid",
        "http://user:key@127.0.0.1:8090/mcp",
        "https://external.invalid/#fragment",
    ] {
        assert!(Peer::open(http_config(url)).is_err());
    }
    assert!(validate_args(&json!([])).is_err());
    assert!(validate_args(&json!({"q":"x".repeat(65536)})).is_err());
    assert!(validate_args(&json!({"a":[{"__proto__":{}}]})).is_err());
    assert!(validate_args(&json!({"n":9_007_199_254_740_992_i64})).is_err());
}

async fn receive(listener: &TcpListener) -> (BufReader<tokio::net::TcpStream>, String, Value) {
    let (socket, _) = listener.accept().await.unwrap();
    let mut input = BufReader::new(socket);
    let mut headers = String::new();
    while !headers.ends_with("\r\n\r\n") {
        assert_ne!(input.read_line(&mut headers).await.unwrap(), 0);
    }
    assert!(headers.starts_with("POST /mcp "));
    let headers = headers.to_ascii_lowercase();
    assert!(headers.contains("authorization: bearer synthetic-secret"));
    assert!(headers.contains("accept: application/json, text/event-stream"));
    let size: usize = headers
        .lines()
        .find_map(|line| line.strip_prefix("content-length: "))
        .unwrap()
        .parse()
        .unwrap();
    let mut bytes = vec![0; size];
    input.read_exact(&mut bytes).await.unwrap();
    let req: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(req["jsonrpc"], "2.0");
    (input, headers, req)
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn http_negotiates_session_handles_paging_and_sse_without_exposing_credentials() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let fixture = async {
        for index in 0..5 {
            let (mut input, headers, req) = receive(&listener).await;
            if index > 0 {
                assert!(headers.contains("mcp-session-id: session-42"));
                assert!(headers.contains("mcp-protocol-version: 2025-06-18"));
            }
            let item = |name: &str| json!({"name":name,"inputSchema":{"type":"object"}});
            let result = match index {
                0 => {
                    assert_eq!(req["method"], "initialize");
                    json!({"protocolVersion":"2025-06-18","capabilities":{"tools":{}}})
                }
                1 => {
                    assert_eq!(req["method"], "notifications/initialized");
                    assert!(req.get("id").is_none());
                    input.get_mut().write_all(b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
                    continue;
                }
                2 => {
                    assert_eq!(req["method"], "tools/list");
                    json!({"tools":[item("db.lookup")],"nextCursor":"next"})
                }
                3 => {
                    assert_eq!(req["params"]["cursor"], "next");
                    json!({"tools":[item("db_lookup")]})
                }
                _ => {
                    assert_eq!(req["method"], "tools/call");
                    assert_eq!(
                        req["params"],
                        json!({"name":"db.lookup","arguments":{"term":"离线"}})
                    );
                    json!({"content":[{"type":"text","text":"查询成功"}]})
                }
            };
            let response = json!({"jsonrpc":"2.0","id":req["id"],"result":result});
            let (mime, body) = if index == 4 {
                (
                    "text/event-stream",
                    format!(": ping\n\ndata: {response}\n\n"),
                )
            } else {
                ("application/json", response.to_string())
            };
            let frame=format!("HTTP/1.1 200 OK\r\nMCP-Session-Id: session-42\r\nContent-Type: {mime}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len());
            input.get_mut().write_all(frame.as_bytes()).await.unwrap();
        }
    };
    let task = async {
        let state = ClientState::default();
        let info = state.connect(http_config(&url)).await.unwrap();
        let id = info["id"].as_str().unwrap();
        assert_eq!(info["tools"].as_array().unwrap().len(), 2);
        assert!(!info.to_string().contains("synthetic-secret"));
        assert!(state.grants(false).unwrap().is_empty());
        assert!(state.call(id, "db.lookup", json!({})).await.is_err());
        assert!(state.allow(id, vec!["unknown".into()]).is_err());
        state
            .allow(id, vec!["db.lookup".into(), "db_lookup".into()])
            .unwrap();
        let grants = state.grants(true).unwrap();
        assert_ne!(grants[0].definition["name"], grants[1].definition["name"]);
        let pending = state.request(&grants[0], json!({"term":"离线"})).unwrap();
        assert_eq!(pending.event["tool"], "db.lookup");
        assert!(!pending.event.to_string().contains("synthetic-secret"));
        state.approve(&pending.id, true).unwrap();
        assert!(state.approve(&pending.id, true).is_err());
        assert_eq!(
            pending.execute().await.unwrap()["content"][0]["text"],
            "查询成功"
        );
        state.disconnect(Some(id)).unwrap();
        assert!(state.request(&grants[0], json!({})).is_err());
    };
    timeout(Duration::from_secs(8), async {
        tokio::join!(task, fixture)
    })
    .await
    .unwrap();
}

// Node is a development-only fixture acting as a third-party executable.
#[tokio::test]
#[ignore = "requires the frontend's Node test runtime"]
async fn stdio_denial_revocation_and_disconnect_are_enforced() {
    let script = r#"
      const rl = require('readline').createInterface({ input: process.stdin })
      let count = 0
      rl.on('line', line => {
        const { method,id,params } = JSON.parse(line)
        if (!id) return
        const respond = result => console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
        if (method === 'initialize') respond({ protocolVersion:'2025-11-25', capabilities:{tools:{}} })
        if (method === 'tools/list') respond({ tools: [{ name:'echo', inputSchema:{type:'object'} }] })
        if (method === 'tools/call') {
          count++
          if (params.arguments.slow) return
          respond({ content:[], structuredContent:{count, ...params.arguments, env:process.env.SAMPLE} })
        }
      })
    "#;
    let state = ClientState::default();
    let config=serde_json::from_value(json!({"transport":"stdio","command":"node","name":"local","args":["-e",script],"env":{"SAMPLE":"fixture"}})).unwrap();
    let info = state.connect(config).await.unwrap();
    let id = info["id"].as_str().unwrap();
    state.allow(id, vec!["echo".into()]).unwrap();
    let grants = state.grants(true).unwrap();
    let pending = state.request(&grants[0], json!({})).unwrap();
    state.approve(&pending.id, false).unwrap();
    assert!(pending.execute().await.is_err());
    let dropped = state.request(&grants[0], json!({})).unwrap();
    let key = dropped.id.clone();
    drop(dropped);
    assert!(state.approve(&key, true).is_err());
    let pending = state.request(&grants[0], json!({})).unwrap();
    state.allow(id, vec![]).unwrap();
    assert!(state.approve(&pending.id, true).is_err());
    assert!(pending.execute().await.is_err());
    state.allow(id, vec!["echo".into()]).unwrap();
    let result = state
        .call(id, "echo", json!({"text":"回显"}))
        .await
        .unwrap();
    assert_eq!(
        result["structuredContent"],
        json!({"count":1,"text":"回显","env":"fixture"})
    );
    let stop = async {
        tokio::time::sleep(Duration::from_millis(30)).await;
        state.disconnect(None).unwrap();
    };
    let (call, ()) = timeout(Duration::from_secs(2), async {
        tokio::join!(state.call(id, "echo", json!({"slow":true})), stop)
    })
    .await
    .unwrap();
    assert!(call.is_err());
    assert!(state.grants(true).unwrap().is_empty());
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn http_modern_discovery_falls_forward_once_and_does_not_retry_tools() {
    use protocol::MODERN;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let fixture = async {
        for method in ["initialize", "server/discover", "tools/list", "tools/call"] {
            let (mut input, headers, req) = receive(&listener).await;
            assert_eq!(req["method"], method);
            if method != "initialize" {
                assert!(headers.contains(&format!("mcp-method: {method}")));
                assert!(headers.contains(&format!("mcp-protocol-version: {MODERN}")));
                assert!(!headers.contains("mcp-session-id"));
                let meta = &req["params"]["_meta"];
                assert_eq!(meta["io.modelcontextprotocol/protocolVersion"], MODERN);
                assert_eq!(meta["io.modelcontextprotocol/clientInfo"]["name"], "Vell");
                assert!(meta["io.modelcontextprotocol/clientCapabilities"].is_object());
            }
            let result = match method {
                "server/discover" => {
                    json!({"resultType":"complete","supportedVersions":[MODERN],"capabilities":{"tools":{}}})
                }
                "tools/list" => {
                    json!({"resultType":"complete","tools":[{"name":"search","inputSchema":{"type":"object","properties":{"region":{"type":"string","x-mcp-header":"Region"}}}}]})
                }
                _ => {
                    if method == "tools/call" {
                        assert!(headers.contains("mcp-name: search"));
                        assert!(headers.contains("mcp-param-region: north"));
                    }
                    input.get_mut().write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
                    continue;
                }
            };
            let body = json!({"jsonrpc":"2.0","id":req["id"],"result":result}).to_string();
            let frame=format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len());
            input.get_mut().write_all(frame.as_bytes()).await.unwrap();
        }
        assert!(timeout(Duration::from_millis(120), listener.accept())
            .await
            .is_err());
    };
    let task = async {
        let state = ClientState::default();
        let info = state.connect(http_config(&url)).await.unwrap();
        let id = info["id"].as_str().unwrap();
        state.allow(id, vec!["search".into()]).unwrap();
        let error = state
            .call(id, "search", json!({"region":"north"}))
            .await
            .unwrap_err();
        assert!(error.contains("400"));
    };
    timeout(Duration::from_secs(8), async {
        tokio::join!(task, fixture)
    })
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "requires the frontend's Node test runtime"]
async fn stdio_modern_peer_uses_per_request_metadata_without_initialized_notification() {
    let script = r#"
      const version = '2026-07-28'
      require('readline').createInterface({ input: process.stdin }).on('line', line => {
        const { id, method, params } = JSON.parse(line)
        const send = fields => console.log(JSON.stringify({jsonrpc:'2.0',id,...fields}))
        if (method === 'initialize') return send({error:{ code:-32601,message:'Method not found' }})
        if (params?._meta?.['io.modelcontextprotocol/protocolVersion'] !== version) process.exit(1)
        const answer = data => send({result:{resultType:'complete',...data}})
        if (method === 'server/discover') return answer({ supportedVersions:[version], capabilities:{tools:{}} })
        if (method === 'tools/list') return answer({ tools:[{name:'count',inputSchema:{type:'object'}}] })
        if (method === 'tools/call') return answer({ content:[],structuredContent:{total:12} })
        process.exit(1)
      })
    "#;
    let config = serde_json::from_value(
        json!({"transport":"stdio","name":"modern","command":"node","args":["-e",script]}),
    )
    .unwrap();
    let state = ClientState::default();
    let info = state.connect(config).await.unwrap();
    let id = info["id"].as_str().unwrap();
    state.allow(id, vec!["count".into()]).unwrap();
    let response = state.call(id, "count", json!({})).await.unwrap();
    assert_eq!(response["structuredContent"]["total"], 12);
    state.disconnect(None).unwrap();
}
