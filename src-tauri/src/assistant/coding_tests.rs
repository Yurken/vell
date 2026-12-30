use super::*;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

fn id() -> String {
    Uuid::new_v4().to_string()
}

#[tokio::test]
async fn task_ownership_lock_and_directory_changes() {
    let state = CodingState::default();
    assert!(state.revision().is_err());
    state.set_locked(false);
    let key = id();
    let initial = state.revision().unwrap();
    let first = state.register(initial, &key, "p", "a").unwrap();
    assert!(state.register(initial, &id(), "p", "a").is_err());
    for (p, b, t) in [
        ("other", "a", key.clone()),
        ("p", "other", key.clone()),
        ("p", "a", id()),
    ] {
        assert!(state.control(p, b, &t, Control::Stop).is_err());
    }
    state.revoke("a");
    assert!(first.cancel.await.is_err());
    assert!(state.register(initial, &key, "p", "a").is_err());
    let next = state
        .register(state.revision().unwrap(), &id(), "p", "b")
        .unwrap();
    state.set_locked(true);
    assert!(next.cancel.await.is_err());
    assert!(state.revision().is_err());
}

#[test]
fn only_verified_workspace_and_requested_policy_are_allowed() {
    let directory = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let root = directory.path();
    let thread = json!({"cwd":root,"id":id()});
    assert!(checked(&thread, root).is_ok());
    assert!(checked(&thread, &root.join("nested")).is_err());
    assert!(checked(&json!({"cwd":root,"id":"../other"}), root).is_err());
    let base = json!({"cwd":root,"approvalPolicy":"on-request","approvalsReviewer":"user",
        "sandbox":{"type":"workspaceWrite","networkAccess":false,"writableRoots":[]}});
    assert!(check_policy(&base, root, false).is_ok());
    assert!(check_policy(&base, root, true).is_err());
    for (key, val) in [
        ("type", json!("dangerFullAccess")),
        ("networkAccess", json!(true)),
        ("writableRoots", json!([root.parent()])),
    ] {
        let mut reply = base.clone();
        reply["sandbox"][key] = val;
        assert!(check_policy(&reply, root, false).is_err());
    }
    let mut reply = base;
    reply["approvalsReviewer"] = json!("auto_review");
    assert!(check_policy(&reply, root, false).is_err());
    for args in [
        json!({"type":"read","thread":id(),"cwd":"/"}),
        json!({"type":"send","task":id(),"prompt":"hi","readOnly":false,"sandbox":"danger-full-access"}),
        json!({"type":"write","text":"ls"}),
    ] {
        assert!(serde_json::from_value::<Request>(args).is_err());
    }
}

#[test]
fn displays_only_user_visible_fields() {
    assert!(items::display(
        &json!({"id":"x","type":"reasoning","content":["private"]}),
        true
    )
    .is_none());
    let row=items::display(&json!({"id":"command","type":"commandExecution","command":"python score.py","aggregatedOutput":"0.93","env":"private","exitCode":0}),true).unwrap();
    assert_eq!(row["text"], "0.93");
    assert!(!row.to_string().contains("private"));
    let row=items::display(&json!({"id":"tool","type":"mcpToolCall","server":"vell","tool":"find","arguments":{"token":"private"}}),true).unwrap();
    assert!(!row.to_string().contains("private"));
}
#[tokio::test]
async fn reports_only_current_turn_context_with_a_known_window() {
    let d = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(d.path()).unwrap();
    let update = |thread: &str, turn: &str, capacity: Option<u64>| {
        json!({"method":"thread/tokenUsage/updated","params":{
            "threadId":thread,"turnId":turn,
            "tokenUsage":{"total":{"totalTokens":95000},"last":{"totalTokens":1250},
                          "modelContextWindow":capacity,"other":"private"}
        }})
    };
    let (mut rpc, _reader) = rpc_fixture(vec![
        update("other", "r", Some(32000)),
        update("t", "other", Some(32000)),
        update("t", "r", None),
        update("t", "r", Some(0)),
        update("t", "r", Some(32000)),
        json!({"method":"turn/completed","params":{"threadId":"t","turn":{"id":"r","status":"completed"}}}),
    ]);
    let (_tx, mut rx) = mpsc::channel(1);
    let frames = Mutex::new(Vec::new());
    let emit = |frame| {
        frames.lock().unwrap().push(frame);
        Ok(())
    };
    items::receive(&mut rpc, &dir, ("t", "r"), false, false, &mut rx, &emit)
        .await
        .unwrap();
    assert_eq!(
        frames.into_inner().unwrap(),
        [json!({"type":"context","used":1250,"capacity":32000})]
    );
}

fn rpc_fixture(messages: Vec<Value>) -> (Rpc, BufReader<tokio::io::DuplexStream>) {
    let bytes = messages
        .into_iter()
        .map(|m| m.to_string() + "\n")
        .collect::<String>()
        .into_bytes();
    let (mut source, reader) = tokio::io::duplex(32768);
    tokio::spawn(async move {
        source.write_all(&bytes).await.unwrap();
    });
    let (writer, requests) = tokio::io::duplex(32768);
    (Rpc::new(writer, reader), BufReader::new(requests))
}

#[tokio::test]
async fn history_is_filtered_again_even_if_cli_ignores_cwd() {
    let d = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let local = id();
    let (mut rpc, _reader) = rpc_fixture(vec![
        json!({"id":1,"result":{}}),
        json!({"id":2,"result":{"data":[{"cwd":d.path(),"id":local,"preview":"实验"},{"cwd":d.path().join("other"),"id":id(),"name":"private"}]}}),
        json!({"id":3,"result":{"data":[]}}),
    ]);
    let reply = history(&mut rpc, d.path(), &Request::List { cursor: None })
        .await
        .unwrap();
    assert_eq!(reply["threads"].as_array().unwrap().len(), 1);
    assert_eq!(reply["threads"][0]["title"], "实验");
    assert!(!reply.to_string().contains("private"));
    let (mut rpc, mut input) = rpc_fixture(vec![
        json!({"id":1,"result":{}}),
        json!({"id":2,"result":{"thread":{"cwd":d.path().join("other"),"id":local}}}),
    ]);
    assert_eq!(
        history(&mut rpc, d.path(), &Request::Archive { thread: local })
            .await
            .unwrap_err(),
        WRONG
    );
    drop(rpc);
    let mut sent = String::new();
    tokio::io::AsyncReadExt::read_to_string(&mut input, &mut sent)
        .await
        .unwrap();
    assert!(!sent.contains("thread/archive"));
}

#[tokio::test]
async fn decisions_are_one_shot_scoped_and_fail_closed_in_read_only() {
    let d = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(d.path()).unwrap();
    for (writable, allow) in [(false, true), (true, false), (true, true)] {
        let (mut rpc, mut output) = rpc_fixture(vec![
            json!({"method":"item/commandExecution/requestApproval","id":42,"params":{"command":"git add -- score.py","threadId":"t","turnId":"r"}}),
            json!({"method":"turn/completed","params":{"threadId":"other","turn":{"id":"r","status":"failed"}}}),
            json!({"method":"turn/completed","params":{"threadId":"t","turn":{"id":"r","status":"completed"}}}),
        ]);
        let (tx, mut rx) = mpsc::channel(2);
        let emit = |frame: Value| {
            if writable {
                assert_eq!(frame["command"], "git add -- score.py");
                tx.try_send(Decision {
                    canvas: None,
                    key: id(),
                    allow: !allow,
                    answers: None,
                })
                .unwrap();
                tx.try_send(Decision {
                    canvas: None,
                    key: frame["key"].as_str().unwrap().into(),
                    allow,
                    answers: None,
                })
                .unwrap();
            } else {
                assert_eq!(frame["type"], "notice")
            }
            Ok(())
        };
        timeout(
            Duration::from_secs(2),
            items::receive(&mut rpc, &dir, ("t", "r"), writable, false, &mut rx, &emit),
        )
        .await
        .unwrap()
        .unwrap();
        let mut line = String::new();
        output.read_line(&mut line).await.unwrap();
        let reply: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(reply["id"], 42);
        assert_eq!(
            reply["result"]["decision"],
            if writable && allow {
                "accept"
            } else {
                "decline"
            }
        );
    }
}

#[tokio::test]
async fn cancelling_during_approval_interrupts_the_correct_turn() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let png = format!(
        "data:image/png;base64,{}",
        STANDARD.encode(crate::attachment::tests::sample())
    );
    let temp = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(temp.path()).unwrap();
    let thread = id();
    let (mut rpc, mut input) = rpc_fixture(vec![
        json!({"id":1,"result":{}}),
        json!({"id":2,"result":{"thread":{"id":thread,"cwd":dir.path},"cwd":dir.path,"approvalPolicy":"on-request","approvalsReviewer":"user","sandbox":{"type":"workspaceWrite","networkAccess":false}}}),
        json!({"id":3,"result":{"turn":{"id":"turn"}}}),
        json!({"id":88,"method":"item/fileChange/requestApproval","params":{"threadId":thread,"turnId":"turn","reason":"test"}}),
        json!({"id":4,"result":{}}),
    ]);
    let state = CodingState::default();
    state.set_locked(false);
    let key = id();
    let controls = state.register(0, &key, "project", "a").unwrap();
    let req = Request::Send {
        canvas_tools: None,
        task: key.clone(),
        prompt: "测试".into(),
        images: vec![png.clone(); 6],
        model: None,
        effort: None,
        thread: None,
        read_only: false,
    };
    let emit = |frame: Value| {
        if frame["type"] == "approval" {
            state.control("project", "a", &key, Control::Stop)?
        }
        Ok(())
    };
    let result = timeout(
        Duration::from_secs(3),
        run(&mut rpc, &dir, &req, controls, &emit),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(result["cancelled"], true);
    drop(rpc);
    let mut text = String::new();
    tokio::io::AsyncReadExt::read_to_string(&mut input, &mut text)
        .await
        .unwrap();
    let last: Value = serde_json::from_str(text.lines().last().unwrap()).unwrap();
    let sent: Value = text
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .find(|v| v["method"] == "turn/start")
        .unwrap();
    let content = sent["params"]["input"].as_array().unwrap();
    assert_eq!(content.len(), 7);
    assert_eq!(content[0], json!({"type":"text","text":"测试"}));
    for block in &content[1..] {
        assert_eq!(block["type"], "localImage");
        let path = Path::new(block["path"].as_str().unwrap());
        assert!(!path.starts_with(&dir.path));
        assert!(!path.exists(), "cancelled turns must release their files");
    }
    assert!(!text.contains(&png));
    let item = items::display(
        &json!({"id":"e","type":"userMessage","content":sent["params"]["input"]}),
        true,
    )
    .unwrap();
    assert_eq!(item["imageCount"], 6);
    assert_eq!(item["text"], "测试");
    assert!(!item.to_string().contains(&png));
    assert!(!item
        .to_string()
        .contains(content[1]["path"].as_str().unwrap()));
    assert_eq!(last["method"], "turn/interrupt");
    assert_eq!(last["params"]["threadId"], thread);
    assert!(!text.contains("\"decision\":\"accept\""));
}

#[tokio::test]
async fn followup_answers_and_permissions_cannot_expand_a_request() {
    let temp = tempfile::Builder::new()
        .prefix("vell-chat")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(temp.path()).unwrap();
    let (mut rpc, mut input) = rpc_fixture(vec![
        json!({"method":"item/tool/requestUserInput","id":99,"params":{"threadId":"t","turnId":"r","questions":[{"id":"seed","question":"随机种子？","isSecret":false}]}}),
        json!({"method":"item/tool/requestUserInput","id":100,"params":{"threadId":"t","turnId":"r","questions":[{"id":"secret","question":"令牌？","isSecret":true}]}}),
        json!({"method":"item/permissions/requestApproval","id":101,"params":{"threadId":"t","turnId":"r","permissions":{"network":{"enabled":true},"fileSystem":null}}}),
        json!({"method":"turn/completed","params":{"threadId":"t","turn":{"id":"r","status":"completed"}}}),
    ]);
    let (tx, mut replies) = mpsc::channel(1);
    let emit = |frame: Value| {
        if frame["type"] == "approval" {
            tx.try_send(Decision {
                canvas: None,
                key: frame["key"].as_str().unwrap().into(),
                allow: true,
                answers: Some(vec!["42".into(), "ignored".into()]),
            })
            .unwrap();
        }
        Ok(())
    };
    timeout(
        Duration::from_secs(2),
        items::receive(&mut rpc, &dir, ("t", "r"), true, false, &mut replies, &emit),
    )
    .await
    .unwrap()
    .unwrap();
    drop(rpc);
    let mut text = String::new();
    tokio::io::AsyncReadExt::read_to_string(&mut input, &mut text)
        .await
        .unwrap();
    let replies = text
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap()["result"].clone())
        .collect::<Vec<_>>();
    assert_eq!(
        replies,
        vec![
            json!({"answers":{"seed":{"answers":["42"]}}}),
            json!({"answers":{}}),
            json!({"permissions":{"network":{"enabled":true}},"scope":"turn"})
        ]
    );
}

#[tokio::test]
async fn canvas_calls_share_the_turn_and_acknowledge_each_part_before_completion() {
    let temp = tempfile::Builder::new()
        .prefix("vell-canvas-")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(temp.path()).unwrap();
    let thread = id();
    let schema = json!({"type":"object","properties":{},"additionalProperties":false});
    let request:Request=serde_json::from_value(json!({"type":"send","task":id(),"prompt":"在 Vell 画图","readOnly":false,"canvasTools":{"stream":schema,"edit":schema}})).unwrap();
    let frames = vec![
        json!({"id":1,"result":{}}),
        json!({"id":2,"result":{"thread":{"id":thread,"cwd":dir.path},"cwd":dir.path,"approvalPolicy":"on-request","approvalsReviewer":"user","sandbox":{"type":"workspaceWrite","networkAccess":false}}}),
        json!({"id":3,"result":{"turn":{"id":"turn"}}}),
        json!({"id":101,"method":"item/tool/call","params":{"threadId":thread,"turnId":"turn","tool":"vell_stream_diagram","callId":"part1","arguments":{"part":1,"last":false}}}),
        json!({"id":102,"method":"item/tool/call","params":{"threadId":thread,"turnId":"turn","tool":"vell_stream_diagram","callId":"part2","arguments":{"part":2,"last":true}}}),
        json!({"method":"turn/completed","params":{"threadId":thread,"turn":{"id":"turn","status":"completed"}}}),
    ];
    let (mut rpc, mut messages) = rpc_fixture(frames);
    let state = CodingState::default();
    state.set_locked(false);
    let key = id();
    let controls = state.register(0, &key, "p", "b").unwrap();
    let emit = |e: Value| {
        if e["type"] == "canvas" {
            let from_ui = || Control::Canvas {
                key: e["key"].as_str().unwrap().into(),
                ok: true,
                result: if e["args"]["part"] == 1 {
                    json!({"status":"drawing","nextPart":2})
                } else {
                    json!({"status":"saved"})
                },
            };
            assert!(state.control("other", "b", &key, from_ui()).is_err());
            state.control("p", "b", &key, from_ui())?;
        }
        Ok(())
    };
    let result = timeout(
        Duration::from_secs(3),
        run(&mut rpc, &dir, &request, controls, &emit),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(result["cancelled"], false);
    drop(rpc);
    let mut output = String::new();
    tokio::io::AsyncReadExt::read_to_string(&mut messages, &mut output)
        .await
        .unwrap();
    let rows: Vec<Value> = output
        .lines()
        .map(|s| serde_json::from_str(s).unwrap())
        .collect();
    let start = rows.iter().find(|m| m["method"] == "thread/start").unwrap();
    assert_eq!(
        start["params"]["dynamicTools"][0]["name"],
        "vell_stream_diagram"
    );
    assert_eq!(start["params"]["sandbox"], "workspace-write");
    for (n, status) in [(101, "drawing"), (102, "saved")] {
        let result = &rows.iter().find(|m| m["id"] == n).unwrap()["result"];
        assert_eq!(result["success"], true);
        assert!(result["contentItems"][0]["text"]
            .as_str()
            .unwrap()
            .contains(status));
    }
}

#[tokio::test]
async fn canvas_refuses_unscoped_calls_and_forged_approvals() {
    let temp = tempfile::Builder::new()
        .prefix("vell-canvas-")
        .tempdir()
        .unwrap();
    let dir = LocalDirectory::selected(temp.path()).unwrap();
    for (thread, turn, tool, writable, enabled) in [
        ("bad", "r", "vell_stream_diagram", true, true),
        ("t", "bad", "vell_stream_diagram", true, true),
        ("t", "r", "vell_delete_plot", true, true),
        ("t", "r", "vell_stream_diagram", false, true),
        ("t", "r", "vell_stream_diagram", true, false),
    ] {
        let (mut rpc, _) = rpc_fixture(vec![
            json!({"method":"item/tool/call","id":1,"params":{"threadId":thread,"turnId":turn,"tool":tool,"callId":"call","arguments":{}}}),
        ]);
        let (_tx, mut rx) = mpsc::channel(2);
        assert!(items::receive(
            &mut rpc,
            &dir,
            ("t", "r"),
            writable,
            enabled,
            &mut rx,
            &|_| panic!("forbidden")
        )
        .await
        .is_err());
    }
    let mut seen = std::collections::HashSet::new();
    let (tx, mut rx) = mpsc::channel(2);
    let call = json!({"tool":"vell_stream_diagram","callId":"a","arguments":{"part":1}});
    let emit = |e: Value| {
        let key = e["key"].as_str().unwrap().to_owned();
        tx.try_send(Decision {
            key: key.clone(),
            allow: true,
            answers: None,
            canvas: None,
        })
        .unwrap();
        tx.try_send(Decision {
            key,
            allow: true,
            answers: None,
            canvas: Some(json!({"status":"cancelled"})),
        })
        .unwrap();
        Ok(())
    };
    let response = canvas::handle(&call, true, &mut seen, &mut rx, &emit)
        .await
        .unwrap();
    assert!(response["contentItems"][0]["text"]
        .as_str()
        .unwrap()
        .contains("cancelled"));
    assert!(canvas::handle(&call, true, &mut seen, &mut rx, &emit)
        .await
        .is_err());
}
