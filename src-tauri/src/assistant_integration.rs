//! Loopback fixtures, plus a separately gated live smoke test on synthetic data.
#[path = "assistant/memory_smoke.rs"]
mod memory_smoke;
use super::native::{execute, prepare, Request};
use crate::{mcp_client::ClientState, storage::Storage};
use serde_json::{json, Value};
use std::{cell::RefCell, time::Duration};
use tauri::{
    ipc::Channel,
    test::{mock_builder, mock_context, noop_assets, MockRuntime},
    App, Manager,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    time::timeout,
};

async fn desktop(dir: &tempfile::TempDir) -> App<MockRuntime> {
    let storage = Storage::open(&dir.path().join("vell.sqlite3"))
        .await
        .unwrap();
    mock_builder()
        .manage(super::AssistantState::default())
        .manage(ClientState::default())
        .manage(storage)
        .build(mock_context(noop_assets()))
        .unwrap()
}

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
    let mut authorized = false;
    loop {
        line.clear();
        assert!(reader.read_line(&mut line).await.unwrap() > 0);
        if line == "\r\n" {
            break;
        }
        let (name, value) = line.split_once(':').unwrap();
        if name.eq_ignore_ascii_case("content-length") {
            length = Some(value.trim().parse::<usize>().unwrap());
        } else if name.eq_ignore_ascii_case("authorization") {
            assert!(!authorized);
            assert_eq!(value.trim(), "Bearer fixture-only");
            authorized = true;
        }
    }
    assert!(authorized);
    let mut body = vec![0; length.unwrap()];
    reader.read_exact(&mut body).await.unwrap();
    let request: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(request["model"], "local-test");
    assert_eq!(request["stream"], stream);
    if stream {
        assert_eq!(request["stream_options"]["include_usage"], true);
    }
    assert!(!request.to_string().contains("fixture-only"));
    assert!(request.get("localKey").is_none());
    (reader.into_inner(), request)
}

async fn figure_reply(socket: &mut TcpStream, message: Value, reason: &str) {
    let answer = json!({"choices":[{"message":message,"finish_reason":reason}]});
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{answer}"
    );
    socket.write_all(response.as_bytes()).await.unwrap();
    socket.shutdown().await.unwrap();
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn chat_and_figure_reuse_saved_key_after_restart_and_unlock() {
    use super::{start_assistant, start_figure_guide};
    use crate::credentials::{model_credential, set_unlocked, Action};
    use base64::{engine::general_purpose::STANDARD, Engine};

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let dir = tempfile::tempdir().unwrap();
    let mut request = start(&listener).data;
    request["apiKey"] = json!("");
    request["localKey"] = json!("saved");
    let endpoint = json!({
        "provider": request["provider"], "baseUrl": request["baseUrl"], "model": request["model"]
    });
    {
        let app = desktop(&dir).await;
        let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        set_unlocked(true);
        model_credential(
            main.as_ref().window(),
            app.state(),
            Action::Store,
            serde_json::from_value(endpoint).unwrap(),
            Some("fixture-only".into()),
        )
        .await
        .unwrap();
        set_unlocked(false);
        app.state::<Storage>().db.close().await;
    }

    let app = desktop(&dir).await;
    let chat = || {
        start_assistant(
            app.state(),
            app.state(),
            app.state(),
            request.clone(),
            Channel::new(|body| {
                let event: Value = body.deserialize().unwrap();
                assert!(!event.to_string().contains("fixture-only"));
                Ok(())
            }),
        )
    };
    let png = STANDARD.encode(crate::attachment::tests::sample());
    let figure = json!({
        "provider": request["provider"], "baseUrl": request["baseUrl"], "model": request["model"],
        "taskId": "figure", "offline": true, "apiKey": "", "localKey": "saved",
        "prompt": "解读选区", "image": format!("data:image/png;base64,{png}")
    });
    timeout(Duration::from_secs(10), async {
        assert!(chat().await.is_err());
        set_unlocked(true);
        let model = async {
            let (mut socket, _) = read_request(&listener).await;
            reply(&mut socket, &[(json!({"content":"ok"}), Some("stop"))]).await;
        };
        let (result, ()) = tokio::join!(chat(), model);
        result.unwrap();

        set_unlocked(false);
        set_unlocked(true);
        let model = async {
            let (mut socket, _) = read_chat(&listener, false).await;
            figure_reply(&mut socket, json!({"content":"图解数据"}), "stop").await;
        };
        let run = start_figure_guide(app.state(), app.state(), figure);
        let (result, ()) = tokio::join!(run, model);
        assert_eq!(result.unwrap(), "图解数据");
    })
    .await
    .unwrap();
    set_unlocked(false);
    app.state::<Storage>().db.close().await;
}

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn figure_command_is_single_turn_and_cancellable() {
    use super::{start_figure_guide, stop_assistant};
    use base64::{engine::general_purpose::STANDARD, Engine};
    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let png = STANDARD.encode(crate::attachment::tests::sample());
    let request = json!({
        "taskId":"figure", "provider":"openai", "model":"local-test", "offline":true,
        "baseUrl":format!("http://{}", listener.local_addr().unwrap()),
        "apiKey":"fixture-only", "prompt":"解读选区", "image":format!("data:image/png;base64,{png}")
    });
    timeout(Duration::from_secs(10), async {
        let run = || start_figure_guide(app.state(), app.state(), request.clone());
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
            (
                json!({"content":[{"type":"text","text":"图解"},{"text":"数据"}]}),
                "stop",
                true,
            ),
            (
                json!({"content":[{"type":"image_url","text":"图解数据"}]}),
                "stop",
                false,
            ),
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
                figure_reply(&mut socket, message, reason).await;
            };
            let (result, ()) = tokio::join!(run(), model);
            if success {
                assert_eq!(result.unwrap(), "图解数据");
            } else {
                assert!(!result.unwrap_err().contains("fixture-only"));
            }
        }
    })
    .await
    .unwrap();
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

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn pasted_image_bypasses_only_the_text_budget_and_reaches_the_model() {
    use base64::{engine::general_purpose::STANDARD, Engine};

    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mut request = start(&listener).data;
    request.as_object_mut().unwrap().remove("page");
    request["tools"] = json!(true);
    let mut pixels = vec![0; 600 * 600 * 3];
    let mut seed = 1u32;
    for byte in &mut pixels {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        *byte = (seed >> 24) as u8;
    }
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, 600, 600);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&pixels)
        .unwrap();
    let uri = format!("data:image/png;base64,{}", STANDARD.encode(bytes));
    assert!(uri.len() > super::native::LIMIT);
    let small = format!(
        "data:image/png;base64,{}",
        STANDARD.encode(crate::attachment::tests::sample())
    );
    request["images"] = json!([uri, small, small, small, small, small]);
    let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let output = events.clone();
    let chat = super::start_assistant(
        app.state(),
        app.state(),
        app.state(),
        request,
        Channel::new(move |body| {
            let event: Value = body.deserialize().unwrap();
            assert!(!event.to_string().contains("data:image"));
            output.lock().unwrap().push(event);
            Ok(())
        }),
    );
    let model = async {
        let (mut socket, body) = read_request(&listener).await;
        let parts = body["messages"][1]["content"].as_array().unwrap();
        assert_eq!(parts.len(), 7);
        assert_eq!(parts[1]["image_url"]["url"], uri);
        for part in &parts[2..] {
            assert_eq!(part["image_url"]["url"], small);
        }
        let instructions = body["messages"][0]["content"].as_str().unwrap();
        assert!(instructions.contains("用户附有图片"));
        assert!(body["tools"]
            .as_array()
            .is_some_and(|tools| !tools.is_empty()));
        reply(
            &mut socket,
            &[(json!({"content":"已收到图片"}), Some("stop"))],
        )
        .await;
    };
    timeout(Duration::from_secs(10), async {
        let (result, ()) = tokio::join!(chat, model);
        result.unwrap();
    })
    .await
    .unwrap();
    assert!(events
        .lock()
        .unwrap()
        .iter()
        .any(|event| event["text"] == "已收到图片"));
    app.state::<Storage>().db.close().await;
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
async fn paper_follow_up_can_finish_with_just_a_diagram_preview() {
    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mut request = start(&listener).data;
    request.as_object_mut().unwrap().remove("page");
    request["workspace"] = json!({});
    request["visualTools"] = json!(true);
    request["history"] = json!([
        {"role":"user","content":"看一下这个文献"},
        {"role":"assistant","content":"当前文献 xERTE，研究时态知识图谱预测。"}
    ]);
    request["prompt"] = json!("用绘画画此文档核心图");
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let channel = Channel::new(move |body| {
        tx.send(body.deserialize().unwrap()).unwrap();
        Ok(())
    });
    let assistant = super::start_assistant(app.state(), app.state(), app.state(), request, channel);
    let diagram = json!({"title":"xERTE","nodes":["查询","子图推理","预测"],
        "edges":[{"from":1,"to":2},{"from":2,"to":3}]});
    let model = async {
        let (mut socket, first) = read_request(&listener).await;
        for name in ["read_paper", "propose_diagram", "propose_mindmap"] {
            assert!(first["tools"]
                .as_array()
                .unwrap()
                .iter()
                .any(|t| t["function"]["name"] == name));
        }
        assert_eq!(
            first["messages"][2]["content"],
            "当前文献 xERTE，研究时态知识图谱预测。"
        );
        assert_eq!(first["messages"][3]["content"], "用绘画画此文档核心图");
        reply(
            &mut socket,
            &[(
                tool("viz", "propose_diagram", diagram.clone()),
                Some("tool_calls"),
            )],
        )
        .await;
        let (mut socket, second) = read_request(&listener).await;
        let result = second["messages"].as_array().unwrap().last().unwrap();
        assert_eq!(result["tool_call_id"], "viz");
        assert!(result["content"].as_str().unwrap().contains("尚未写入"));
        reply(&mut socket, &[(json!({}), Some("stop"))]).await;
    };
    timeout(Duration::from_secs(10), async {
        let (result, ()) = tokio::join!(assistant, model);
        result.unwrap();
    })
    .await
    .unwrap();
    let mut types = vec![];
    while let Some(event) = rx.recv().await {
        if event["type"] == "tool" {
            assert_eq!(event["name"], "propose_diagram");
            assert_eq!(event["visual"], diagram);
        }
        if event["type"] != "usage" {
            types.push(event["type"].clone());
        }
    }
    assert_eq!(types, ["started", "tool", "done"]);
    app.state::<Storage>().db.close().await;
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
    use super::{start_assistant, stop_assistant};
    use std::sync::{Arc, Mutex};

    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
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
    let run = || {
        start_assistant(
            app.state(),
            app.state(),
            app.state(),
            request.clone(),
            receive(),
        )
    };
    let host = run();
    let interrupt = async {
        signal.notified().await;
        stop_assistant(app.state(), "wrong".into()).unwrap();
        assert!(run().await.is_err());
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
        let next = run();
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
    use super::{attach_tools, start_assistant};
    use crate::mcp_client::{mcp_allow, mcp_approve, mcp_connect, mcp_disconnect};
    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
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
    let assistant = start_assistant(app.state(), app.state(), app.state(), request, channel);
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

#[tokio::test]
#[ignore = "requires a loopback socket"]
async fn workspace_agent_discovers_a_file_and_keeps_the_next_location_turn_scoped() {
    use super::{folder::assistant_folder, start_assistant, workspace::assistant_workspace_reply};
    use crate::experiment::LocalDirectory;
    use uuid::Uuid;

    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let project = Uuid::new_v4().to_string();
    let root = dir.path().join("private-workspace-root");
    std::fs::create_dir(&root).unwrap();
    let file = format!("{}.csv", Uuid::new_v4());
    let content = "seed,score\n42,0.9837";
    std::fs::write(root.join(&file), content).unwrap();
    let binding = LocalDirectory::selected(&root).unwrap();
    assert!(assistant_folder(app.state(), project.clone())
        .await
        .unwrap()
        .is_none());
    super::folder::save(&app.state::<Storage>().db, &project, &binding)
        .await
        .unwrap();

    // Reuse the same project, session and task ID. The memory turn keeps
    // project tools without granting the folder. Later turns are isolated.
    let mut stale = String::new();
    for mode in ["project", "memory", "selection", "study", "material"] {
        let isolated = !matches!(mode, "project" | "memory");
        let mut request = start(&listener).data;
        request.as_object_mut().unwrap().remove("page");
        request["projectId"] = json!(project);
        if mode == "study" {
            request["readOnly"] = json!(true);
            request["workspace"] = json!({"study":{"paper":2,"start":7,"count":1}});
            request["prompt"] = json!("精读指定文件。");
        } else if mode == "material" {
            request["readOnly"] = json!(true);
            request["materialCount"] = json!(1);
            request["prompt"] = json!("核对 M1。");
        } else if mode == "memory" {
            request["workspace"] = json!({});
            request["actionTools"] = json!(true);
            request["prompt"] = json!("本会话暂停自动使用写作偏好。");
        } else if isolated {
            request["locationCount"] = json!(1);
            request["prompt"] = json!("只看所选位置 L1。");
        } else {
            request["workspace"] = json!({"folderToken":binding.binding});
            request["prompt"] = json!("根据项目笔记核对实验结果。");
            request["actionTools"] = json!(true);
        }
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let channel = Channel::new(move |body| {
            tx.send(body.deserialize().unwrap()).unwrap();
            Ok(())
        });
        let assistant = start_assistant(app.state(), app.state(), app.state(), request, channel);
        let model = async {
            let (mut socket, first) = read_request(&listener).await;
            let allowed = |name: &str| {
                first["tools"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|t| t["function"]["name"] == name)
            };
            assert_eq!(allowed("read_location"), mode == "selection");
            assert_eq!(allowed("read_material"), mode == "material");
            assert_eq!(allowed("read_paper"), !isolated || mode == "study");
            let instructions = first["messages"][0]["content"].as_str().unwrap();
            assert_eq!(instructions.contains("expectedUpdated"), !isolated);
            assert_eq!(instructions.contains("forQuestion"), !isolated);
            assert_eq!(instructions.contains("kind 为 memory"), mode == "material");
            assert_eq!(instructions.contains("vell_save_memory"), !isolated);
            assert_eq!(instructions.contains("sourceStatus"), !isolated);
            assert_eq!(instructions.contains("reviewOnly"), !isolated);
            assert_eq!(instructions.contains("unlinkSource"), !isolated);
            assert_eq!(instructions.contains("vell_set_memory_pause"), !isolated);
            assert_eq!(instructions.contains("scope"), !isolated);
            assert!(!first.to_string().contains("仅工具可读的内容"));
            if mode == "study" {
                assert_eq!(first["tools"].as_array().unwrap().len(), 2);
                assert!(allowed("search_paper"));
                assert!(first.to_string().contains("paper:2"));
            }
            for name in ["list_files", "read_file"] {
                assert_eq!(allowed(name), mode == "project");
            }
            assert_eq!(allowed("search_project"), !isolated);
            assert_eq!(instructions.contains("mode=auto"), !isolated);
            assert_eq!(instructions.contains("mode=keywords"), !isolated);
            assert_eq!(instructions.contains("identifierMatches"), !isolated);
            assert_eq!(instructions.contains("unmatchedIdentifiers"), !isolated);
            assert_eq!(instructions.contains("mode=hybrid"), !isolated);
            if !isolated {
                let search = first["tools"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|t| t["function"]["name"] == "search_project")
                    .unwrap();
                assert_eq!(
                    search["function"]["parameters"]["properties"]["mode"]["enum"],
                    json!(["exact", "keywords", "hybrid", "auto"])
                );
            }
            for name in ["list_project", "read_project", "list_actions", "run_action"] {
                assert_eq!(allowed(name), !isolated);
            }
            let check = |body: &Value| {
                let raw = body.to_string();
                for private in [
                    &project,
                    &binding.binding,
                    &binding.identity,
                    "private-workspace-root",
                ] {
                    assert!(!raw.contains(private));
                }
                if mode != "project" {
                    assert!(!raw.contains(&file));
                    assert!(!raw.contains("0.9837"));
                }
                assert!(!raw.contains("Sample size: 32"));
            };
            check(&first);
            assert!(!first.to_string().contains(&file));
            assert!(!first.to_string().contains("0.9837"));
            let mut step = if mode == "study" {
                ("read_paper", json!({"id":"paper:2","page":7}))
            } else if mode == "material" {
                ("read_material", json!({"id":"M1"}))
            } else if mode == "memory" {
                ("list_actions", json!({"query":"长期记忆"}))
            } else if isolated {
                ("read_location", json!({"id":"L1"}))
            } else {
                ("list_project", json!({"kind":"note"}))
            };
            loop {
                let (name, args) = step;
                // Two retrieval modes are distinct model calls in the same turn.
                let call_id = args["name"]
                    .as_str()
                    .or_else(|| args["mode"].as_str())
                    .unwrap_or(name);
                reply(
                    &mut socket,
                    &[(tool(call_id, name, args.clone()), Some("tool_calls"))],
                )
                .await;
                let event = loop {
                    let event = rx.recv().await.unwrap();
                    assert_ne!(event["type"], "error", "{event}");
                    if event["type"] == "workspace_call" {
                        break event;
                    }
                };
                assert_eq!(event["projectId"], project);
                assert_eq!(event["name"], name);
                assert_eq!(event["arguments"], args);
                let id = event["id"].as_str().unwrap();
                let respond = |task: &str, ticket: &str, result: Value| {
                    assistant_workspace_reply(app.state(), task.into(), ticket.into(), true, result)
                };
                assert!(respond("other", id, Value::Null).await.is_err());
                assert!(respond("t", &stale, Value::Null).await.is_err());
                let result = match name {
                    "list_actions" if mode == "memory" => json!({"actions":[
                        ["vell_list_memories","查阅项目记忆","forQuestion"],
                        ["vell_set_memory_pause","调整本会话记忆","memoryId* paused* expectedUpdated"]
                    ]}),
                    "run_action" if call_id == "vell_list_memories" => {
                        assert_eq!(args["args"], json!({"forQuestion":"修改摘要"}));
                        json!({"module":"write","items":[{"id":"memory:1","scope":"write","updated":41,"paused":false,"sourceStatus":"current","noteId":"note:1"}]})
                    }
                    "run_action" if call_id == "vell_set_memory_pause" => {
                        assert_eq!(
                            args["args"],
                            json!({"memoryId":"memory:1","paused":true,"expectedUpdated":41})
                        );
                        json!({"status":"saved","memoryId":"memory:1","paused":true})
                    }
                    "list_actions" => json!({"actions":[["vell_save_note","保存笔记","text"]]}),
                    "run_action" => json!({"status":"saved","noteId":"note:2"}),
                    "list_project" => json!({"items":[{"id":"note:1","title":"实验设计"}]}),
                    "search_project" if args["mode"] == "keywords" => {
                        assert_eq!(args["kind"], "note");
                        json!({"mode":"keywords","items":[]})
                    }
                    "search_project" => {
                        assert_eq!(args["mode"], "hybrid");
                        assert_eq!(args["kind"], "note");
                        json!({"mode":"hybrid","status":"completed","candidateOnly":true,
                            "items":[{"id":"note:1","offset":380,"snippet":"指标记录","match":"语义"}]})
                    }
                    "read_project" => {
                        assert_eq!(args, json!({"id":"note:1","offset":380}));
                        json!({"text":"指标记录在项目目录的 CSV 中"})
                    }
                    "read_location" => json!({"id":"L1","text":"选定段落"}),
                    "read_material" => {
                        json!({"id":args["id"],"kind":"memory","text":"仅工具可读的内容"})
                    }
                    "read_paper" => {
                        json!({"id":args["id"],"text":"仅工具可读的内容"})
                    }
                    _ => Value::Null,
                };
                respond("t", id, result).await.unwrap();
                assert!(respond("t", id, Value::Null).await.is_err());
                stale = id.to_owned();
                let event = rx.recv().await.unwrap();
                assert_eq!(event["type"], "workspace_result");
                assert_eq!(event["name"], name);
                assert_eq!(event["id"], id);
                assert_eq!(event["ok"], true);
                assert!(event.get("result").is_none());

                let body;
                (socket, body) = read_request(&listener).await;
                check(&body);
                let last = body["messages"].as_array().unwrap().last().unwrap();
                assert_eq!(last["tool_call_id"], call_id);
                let output: Value =
                    serde_json::from_str(last["content"].as_str().unwrap()).unwrap();
                step = match name {
                    "list_project" => {
                        assert_eq!(output["items"][0]["title"], "实验设计");
                        (
                            "search_project",
                            json!({"kind":"note","mode":"keywords","query":"实验指标记录在哪里"}),
                        )
                    }
                    "search_project" if output["mode"] == "keywords" => {
                        assert_eq!(output["items"], json!([]));
                        (
                            "search_project",
                            json!({"kind":"note","mode":"hybrid","query":"实验指标记录在哪里"}),
                        )
                    }
                    "search_project" => {
                        assert_eq!(output["candidateOnly"], true);
                        let hit = &output["items"][0];
                        assert_eq!(hit["snippet"], "指标记录");
                        (
                            "read_project",
                            json!({"id":hit["id"],"offset":hit["offset"]}),
                        )
                    }
                    "read_project" => {
                        assert_eq!(output["text"], "指标记录在项目目录的 CSV 中");
                        ("list_files", json!({}))
                    }
                    "list_files" => {
                        assert_eq!(output["entries"][0]["path"], file);
                        assert!(!body.to_string().contains("0.9837"));
                        ("read_file", json!({"path":output["entries"][0]["path"]}))
                    }
                    "read_file" => {
                        assert_eq!(output["text"], content);
                        ("list_actions", json!({}))
                    }
                    "list_actions" if mode == "memory" => {
                        assert_eq!(output["actions"][1][0], "vell_set_memory_pause");
                        (
                            "run_action",
                            json!({"name":output["actions"][0][0],"args":{"forQuestion":"修改摘要"}}),
                        )
                    }
                    "run_action" if call_id == "vell_list_memories" => {
                        assert_eq!(output["items"][0]["sourceStatus"], "current");
                        assert_eq!(output["items"][0]["noteId"], "note:1");
                        (
                            "run_action",
                            json!({"name":"vell_set_memory_pause","args":{
                                "memoryId": output["items"][0]["id"], "paused":true,
                                "expectedUpdated": output["items"][0]["updated"]
                            }}),
                        )
                    }
                    "run_action" if call_id == "vell_set_memory_pause" => {
                        assert_eq!(output["status"], "saved");
                        assert_eq!(output["paused"], true);
                        break;
                    }
                    "list_actions" => (
                        "run_action",
                        json!({"name":output["actions"][0][0],"args":{"text":"已核对"}}),
                    ),
                    "run_action" => {
                        assert_eq!(output["noteId"], "note:2");
                        assert_eq!(output["status"], "saved");
                        break;
                    }
                    "read_material" | "read_paper" => {
                        assert_eq!(output["kind"] == "memory", name == "read_material");
                        assert_eq!(output["text"], "仅工具可读的内容");
                        break;
                    }
                    "read_location" => {
                        assert_eq!(output["text"], "选定段落");
                        break;
                    }
                    _ => unreachable!(),
                };
            }
            reply(
                &mut socket,
                &[(json!({"content":"核对完成"}), Some("stop"))],
            )
            .await;
            while let Some(event) = rx.recv().await {
                assert_ne!(event["type"], "error", "{event}");
                if event["type"] == "done" {
                    return;
                }
            }
            panic!("missing terminal event");
        };
        timeout(Duration::from_secs(10), async {
            let (result, ()) = tokio::join!(assistant, model);
            result.unwrap();
        })
        .await
        .unwrap();
    }
    app.state::<Storage>().db.close().await;
}

#[tokio::test]
async fn workspace_pdf_ticket_is_single_use_and_bound_to_the_active_task() {
    use super::{folder, workspace, AssistantState};
    use crate::experiment::LocalDirectory;
    use tauri::ipc::{InvokeResponseBody, IpcResponse};
    use uuid::Uuid;

    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let state = app.state::<AssistantState>();
    let storage = app.state::<Storage>();
    let project = Uuid::new_v4().to_string();
    let root = dir.path().join("project");
    std::fs::create_dir(&root).unwrap();
    let bytes = b"%PDF-1.7\nlocal-only\nstartxref\n0\n%%EOF";
    std::fs::write(root.join("paper.pdf"), bytes).unwrap();
    let grant = LocalDirectory::selected(&root).unwrap();
    folder::save(&storage.db, &project, &grant).await.unwrap();

    // Issue real tool tickets without starting a model or opening a socket.
    let (lease, _stop) = state.begin("t").unwrap();
    let mut task = prepare(json!({
        "v":1, "type":"start", "attempt":1, "projectId":project, "sessionId":"a", "taskId":"t",
        "offline":true, "model":"local-test", "baseUrl":"http://127.0.0.1/v1",
        "prompt":"核对论文结论", "workspace":{"folderToken":grant.binding}
    }))
    .unwrap();
    workspace::attach(&mut task, &state, &storage.db).unwrap();
    let tool = task
        .external
        .iter()
        .find(|tool| tool.definition["name"] == "read_pdf_file")
        .unwrap();
    let issue = || (tool.begin)(json!({"path":"paper.pdf","page":1})).unwrap();
    let read = |task: &str, id: &str| {
        workspace::assistant_workspace_pdf(app.state(), app.state(), task.into(), id.into())
    };
    let pending = issue();
    let id = pending.event["id"].as_str().unwrap();
    assert!(read("other", id).await.is_err());
    assert!(read("t", "wrong-ticket").await.is_err());
    let response = read("t", id).await.unwrap().body().unwrap();
    assert!(matches!(response, InvokeResponseBody::Raw(data) if data == bytes));
    assert!(read("t", id).await.is_err());

    // The ticket is spent while the tool is still waiting for PDF.js text.
    let page = json!({"page":1,"text":"提取的正文"});
    workspace::assistant_workspace_reply(app.state(), "t".into(), id.into(), true, page.clone())
        .await
        .unwrap();
    assert_eq!(
        pending.response.await.unwrap(),
        json!({"result":page,"isError":false})
    );

    // Even an unspent ticket must expire on exit, including when the next task
    // reuses the previous identifier.
    let unused = issue();
    let stale = unused.event["id"].as_str().unwrap();
    assert_ne!(stale, id);
    drop(lease);
    assert!(read("t", stale).await.is_err());
    let (_next, _stop) = state.begin("t").unwrap();
    assert!(read("t", stale).await.is_err());
    storage.db.close().await;
}
