//! Rust → loopback model. All inputs and credentials are synthetic.
use super::native::{execute, prepare, Request};
use serde_json::{json, Value};
use std::{cell::RefCell, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    time::timeout,
};

fn start(listener: &TcpListener) -> Request {
    let request = json!({
        "v": 1, "type": "start", "projectId": "paper", "sessionId": "a",
        "taskId": "t", "attempt": 1, "model": "local-test", "offline": true,
        "baseUrl": format!("http://{}/v1", listener.local_addr().unwrap()),
        "apiKey": "fixture-only", "prompt": "为此页起草一段讨论。",
        "page": { "number": 7, "title": "Test", "text": "Sample size: 32" }
    });
    prepare(request).unwrap()
}

async fn read_request(listener: &TcpListener) -> (TcpStream, Value) {
    read_chat(listener, true).await
}

async fn read_chat(listener: &TcpListener, stream: bool) -> (TcpStream, Value) {
    let (socket, _) = listener.accept().await.unwrap();
    let mut reader = BufReader::new(socket);
    let mut line = String::new();
    reader.read_line(&mut line).await.unwrap();
    assert!(line.starts_with("POST /v1/chat/completions "));
    let mut length = None;
    loop {
        line.clear();
        assert!(reader.read_line(&mut line).await.unwrap() > 0);
        if line == "\r\n" {
            break;
        }
        if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
            length = Some(value.trim().parse::<usize>().unwrap());
        }
    }
    let mut body = vec![0; length.unwrap()];
    reader.read_exact(&mut body).await.unwrap();
    let request: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(request["model"], "local-test");
    assert_eq!(request["stream"], stream);
    if stream {
        assert_eq!(request["stream_options"]["include_usage"], true);
    }
    assert!(!request.to_string().contains("fixture-only"));
    (reader.into_inner(), request)
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn figure_command_is_single_turn_and_cancellable() {
    use super::{start_figure_guide, stop_assistant, AssistantState};
    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri::{
        test::{mock_builder, mock_context, noop_assets},
        Manager,
    };
    let app = mock_builder()
        .manage(AssistantState::default())
        .build(mock_context(noop_assets()))
        .unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let png = STANDARD.encode(crate::attachment::tests::sample());
    let request = json!({
        "taskId":"figure", "provider":"openai", "model":"local-test", "offline":true,
        "baseUrl":format!("http://{}", listener.local_addr().unwrap()),
        "apiKey":"fixture-only", "prompt":"解读选区", "image":format!("data:image/png;base64,{png}")
    });
    timeout(Duration::from_secs(10), async {
        let run = || start_figure_guide(app.state(), request.clone());
        let cancel = async {
            let (mut socket, _) = read_chat(&listener, false).await;
            stop_assistant(app.state(), "other".into()).unwrap();
            assert!(run().await.is_err());
            stop_assistant(app.state(), "figure".into()).unwrap();
            assert!(matches!(socket.read(&mut [0]).await, Ok(0) | Err(_)));
        };
        let (result, ()) = tokio::join!(run(), cancel);
        assert_eq!(result, Err("任务已停止".into()));
        for (message, reason, success) in [
            (json!({"content":"图解数据"}), "stop", true),
            (json!({"content":[{"type":"text","text":"图解"},{"text":"数据"}]}), "stop", true),
            (json!({"content":[{"type":"image_url","text":"图解数据"}]}), "stop", false),
            (json!({"content":"仅部分输出"}), "length", false),
            (json!({"content":"fixture-only"}), "stop", false),
            (tool("x", "read_page", json!({})), "tool_calls", false),
        ] {
            let model = async {
                let (mut socket, body) = read_chat(&listener, false).await;
                assert!(body.get("tools").is_none());
                assert_eq!(body["messages"].as_array().unwrap().len(), 1);
                let content = &body["messages"][0]["content"];
                assert_eq!(content[0]["text"], request["prompt"]);
                assert_eq!(content[1]["image_url"]["url"], request["image"]);
                let answer = json!({"choices":[{"message":message,"finish_reason":reason}]});
                socket.write_all(format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{answer}"
                ).as_bytes()).await.unwrap();
                socket.shutdown().await.unwrap();
            };
            let (result, ()) = tokio::join!(run(), model);
            if success {
                assert_eq!(result.unwrap(), "图解数据");
            } else {
                assert!(!result.unwrap_err().contains("fixture-only"));
            }
        }
    }).await.unwrap();
}

fn tool(id: &str, name: &str, args: Value) -> Value {
    json!({
        "tool_calls": [{
            "index": 0, "id": id, "type": "function",
            "function": { "name": name, "arguments": args.to_string() }
        }]
    })
}

async fn reply(socket: &mut TcpStream, frames: &[(Value, Option<&str>)]) {
    socket
        .write_all(
            b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
        )
        .await
        .unwrap();
    for (delta, reason) in frames {
        let event = json!({"choices":[{"delta":delta, "finish_reason":reason, "index":0}]});
        socket
            .write_all(format!("data: {event}\n\n").as_bytes())
            .await
            .unwrap();
    }
    if frames.last().unwrap().1.is_some() {
        let counts = json!({"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":3}});
        socket
            .write_all(format!("data: {counts}\n\n").as_bytes())
            .await
            .unwrap();
        socket.write_all(b"data: [DONE]\n\n").await.unwrap();
        socket.shutdown().await.unwrap();
    }
}

async fn three_steps(listener: &TcpListener) {
    let (mut socket, first) = read_request(listener).await;
    assert!(!first.to_string().contains("Sample size: 32"));
    assert_eq!(first["tools"].as_array().unwrap().len(), 2);
    reply(
        &mut socket,
        &[(tool("read", "read_page", json!({})), Some("tool_calls"))],
    )
    .await;
    let (mut socket, second) = read_request(listener).await;
    let result = second["messages"].as_array().unwrap().last().unwrap();
    assert_eq!(result["tool_call_id"], "read");
    let page: Value = serde_json::from_str(result["content"].as_str().unwrap()).unwrap();
    assert_eq!(page["number"], 7);
    assert_eq!(page["text"], "Sample size: 32");
    reply(
        &mut socket,
        &[(
            tool("draft", "propose_draft", json!({"text": "样本量为 32。"})),
            Some("tool_calls"),
        )],
    )
    .await;
    let (mut socket, third) = read_request(listener).await;
    let result = third["messages"].as_array().unwrap().last().unwrap();
    assert_eq!(result["tool_call_id"], "draft");
    assert!(result["content"].as_str().unwrap().contains("尚未写入"));
    reply(
        &mut socket,
        &[
            (json!({"content":"请确认"}), None),
            (json!({"content":"草案。"}), Some("stop")),
        ],
    )
    .await;
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn page_read_and_draft_proposal() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let request = start(&listener);
    let events = RefCell::new(Vec::new());
    let host = execute(&request, |event| {
        assert!(!event.to_string().contains("fixture-only"));
        events.borrow_mut().push(event);
        Ok(())
    });
    timeout(Duration::from_secs(10), async {
        let (result, ()) = tokio::join!(host, three_steps(&listener));
        result.unwrap();
    })
    .await
    .unwrap();
    let events = events.into_inner();
    let reported: Vec<_> = events.iter().filter(|e| e["type"] == "usage").collect();
    assert_eq!(reported.len(), 3);
    assert_eq!(
        reported[2]["usage"],
        json!({"calls":3,"input":24,"output":9})
    );
    let events: Vec<_> = events.iter().filter(|e| e["type"] != "usage").collect();
    let types: Vec<_> = events.iter().map(|e| e["type"].as_str().unwrap()).collect();
    assert_eq!(
        types,
        ["started", "tool", "tool", "proposal", "delta", "delta", "done"]
    );
    assert_eq!(events[1]["name"], "read_page");
    assert_eq!(events[2]["name"], "propose_draft");
    assert_eq!(events[3]["text"], "样本量为 32。");
    assert!(events[3]["proposalId"].is_string());
    assert_eq!(events[4]["text"], "请确认");
    assert_eq!(events[5]["text"], "草案。");
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn cancelling_host_disconnects_inflight_provider() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let request = start(&listener);
    let events = RefCell::new(Vec::new());
    let signal = tokio::sync::Notify::new();
    let stopped = signal.notified();
    let host = execute(&request, |event| {
        if event["type"] == "delta" {
            signal.notify_one();
        }
        events
            .borrow_mut()
            .push(event["type"].as_str().unwrap().to_owned());
        Ok(())
    });
    let cancel = async move {
        // Same cancellation boundary as start_assistant: dropping execute owns teardown.
        tokio::select! {
            result = host => panic!("runtime finished before cancellation: {result:?}"),
            _ = stopped => (),
        }
    };
    let provider = async {
        let (mut socket, _) = read_request(&listener).await;
        reply(&mut socket, &[(json!({"content": "开始"}), None)]).await;
        match socket.read(&mut [0_u8; 1]).await {
            Ok(0) => (),
            Err(err) if err.kind() == std::io::ErrorKind::ConnectionReset => (),
            other => panic!("provider still connected: {other:?}"),
        }
    };
    timeout(Duration::from_secs(10), async {
        tokio::join!(provider, cancel)
    })
    .await
    .unwrap();
    assert_eq!(events.into_inner(), ["started", "delta"]);
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn desktop_command_channel_stops_live_stream_then_permits_a_new_turn() {
    use super::{start_assistant, stop_assistant, AssistantState};
    use std::sync::{Arc, Mutex};
    use tauri::{
        ipc::Channel,
        test::{mock_builder, mock_context, noop_assets},
        Manager,
    };

    let app = mock_builder()
        .manage(AssistantState::default())
        .manage(crate::mcp_client::ClientState::default())
        .build(mock_context(noop_assets()))
        .unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let request = start(&listener).data;
    let events = Arc::new(Mutex::new(Vec::<Value>::new()));
    let signal = Arc::new(tokio::sync::Notify::new());
    let receive = || {
        let events = events.clone();
        let signal = signal.clone();
        Channel::new(move |body| {
            let event: Value = body.deserialize().unwrap();
            assert_eq!(event["taskId"], "t");
            assert_eq!(event["sessionId"], "a");
            assert!(!event.to_string().contains("fixture-only"));
            if event["type"] == "delta" {
                signal.notify_one();
            }
            events.lock().unwrap().push(event);
            Ok(())
        })
    };
    let host = start_assistant(app.state(), app.state(), request.clone(), receive());
    let interrupt = async {
        signal.notified().await;
        stop_assistant(app.state(), "wrong".into()).unwrap();
        assert!(
            start_assistant(app.state(), app.state(), request.clone(), receive())
                .await
                .is_err()
        );
        stop_assistant(app.state(), "t".into()).unwrap();
    };
    let provider = async {
        let (mut socket, _) = read_request(&listener).await;
        reply(&mut socket, &[(json!({"content":"部分结果"}), None)]).await;
        assert!(matches!(socket.read(&mut [0]).await, Ok(0) | Err(_)));
    };
    timeout(Duration::from_secs(10), async {
        let (result, _, _) = tokio::join!(host, interrupt, provider);
        assert_eq!(result, Err("任务已停止".into()));
        let next = start_assistant(app.state(), app.state(), request.clone(), receive());
        let (result, _) = tokio::join!(next, three_steps(&listener));
        result.unwrap();
    })
    .await
    .unwrap();
    let all = events.lock().unwrap();
    assert_eq!(all[1]["text"], "部分结果");
    assert_eq!(all[2]["type"], "started");
    assert_eq!(all[2]["seq"], 1);
    assert_eq!(all.last().unwrap()["type"], "done");
}

#[tokio::test]
#[ignore = "requires a loopback socket and the frontend's Node test runtime"]
async fn mcp_approval_binds_the_model_request_to_the_allowed_stdio_tool() {
    use super::{attach_tools, start_assistant, AssistantState};
    use crate::mcp_client::{mcp_allow, mcp_approve, mcp_connect, mcp_disconnect, ClientState};
    use tauri::{
        ipc::Channel,
        test::{mock_builder, mock_context, noop_assets},
        Manager,
    };
    let app = mock_builder()
        .manage(AssistantState::default())
        .manage(ClientState::default())
        .build(mock_context(noop_assets()))
        .unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let script = r#"
        require('readline').createInterface({input:process.stdin}).on('line',line=>{
            const {id,method,params}=JSON.parse(line)
            if (!id) return
            const send=result=>console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
            if(method==='initialize')send({protocolVersion:'2025-11-25',capabilities:{tools:{}}})
            if(method==='tools/list')send({tools:['find','blocked'].map(name=>({name,inputSchema:{type:'object',properties:{q:{type:'string'}}}}))})
            if(method==='tools/call')send({content:[{type:'text',text:'result-'+params.arguments.q}],_meta:{local:'never-send-this'}})
        })
    "#;
    let config = serde_json::from_value(
        json!({"transport":"stdio","name":"Research","command":"node","args":["-e",script]}),
    )
    .unwrap();
    let info = mcp_connect(app.state(), config).await.unwrap();
    mcp_allow(
        app.state(),
        info["id"].as_str().unwrap().into(),
        vec!["find".into()],
    )
    .unwrap();

    // The same session's available tools must not spill into an isolated task.
    let mut isolated = start(&listener);
    attach_tools(&mut isolated, app.state::<ClientState>().inner()).unwrap();
    assert!(isolated.external.is_empty());
    isolated.data["mcpEnabled"] = json!(true);
    isolated.data["tools"] = json!(false);
    attach_tools(&mut isolated, app.state::<ClientState>().inner()).unwrap();
    assert!(isolated.external.is_empty());

    let (tx, mut events) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        tx.send(body.deserialize().unwrap()).unwrap();
        Ok(())
    });
    let mut request = start(&listener).data;
    request["mcpEnabled"] = json!(true);
    let assistant = start_assistant(app.state(), app.state(), request, channel);
    let model = async {
        let (mut socket, first) = read_request(&listener).await;
        let payload = first.to_string();
        assert!(payload.contains("mcp_1_find"));
        assert!(!payload.contains("blocked"));
        assert!(!payload.contains("never-send-this"));
        reply(
            &mut socket,
            &[(
                tool("x", "mcp_1_find", json!({"q":"paper"})),
                Some("tool_calls"),
            )],
        )
        .await;
        while let Some(event) = events.recv().await {
            if event["type"] == "mcp_approval" {
                assert_eq!(event["taskId"], "t");
                assert_eq!(event["server"], "Research");
                assert_eq!(event["tool"], "find");
                assert_eq!(event["arguments"], json!({"q":"paper"}));
                mcp_approve(app.state(), event["id"].as_str().unwrap().into(), true).unwrap();
                break;
            }
        }
        let (mut socket, second) = read_request(&listener).await;
        let last = second["messages"].as_array().unwrap().last().unwrap();
        assert_eq!(last["role"], "tool");
        assert!(last["content"].as_str().unwrap().contains("result-paper"));
        assert!(!second.to_string().contains("never-send-this"));
        reply(&mut socket, &[(json!({"content":"ok"}), Some("stop"))]).await;
        while let Some(event) = events.recv().await {
            if event["type"] == "done" {
                return;
            }
            assert_ne!(event["type"], "error");
        }
        panic!("assistant closed without a terminal event")
    };
    timeout(Duration::from_secs(12), async {
        let (result, ()) = tokio::join!(assistant, model);
        result.unwrap();
    })
    .await
    .unwrap();
    mcp_disconnect(app.state(), None).unwrap();
}
