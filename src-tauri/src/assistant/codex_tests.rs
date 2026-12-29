use super::*;

fn request() -> native::Request {
    native::prepare(json!({
        "v":1,"type":"start","taskId":"vell-fixture","sessionId":"isolated","projectId":"test","attempt":1,
        "provider":"codex","offline":false,"baseUrl":"codex://cli","model":"default","apiKey":"",
        "prompt":"请调用 read_page 工具，只回复本页中的六位编号。",
        "page":{"title":"Synthetic example","number":1,"text":"本页的编号是 719235。"}
    })).unwrap()
}

#[tokio::test]
#[ignore = "requires VELL_CODEX_SMOKE and a local Codex login"]
async fn installed_codex() {
    // Never contact a real model during ordinary test runs, including --include-ignored.
    let Ok(mode) = std::env::var("VELL_CODEX_SMOKE") else {
        return;
    };
    let info = super::super::codex_status().await.unwrap();
    assert_eq!(info["installed"], true);
    assert_eq!(info["loggedIn"], true);
    println!(
        "Codex connected, {} available models",
        info["models"].as_array().unwrap().len()
    );
    if mode == "image" {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use image::{codecs::jpeg::JpegEncoder, Rgb, RgbImage};
        let pixels = RgbImage::from_fn(320, 160, |x, y| {
            if (40..120).contains(&y) && (20..120).contains(&x) {
                Rgb([215, 15, 30])
            } else if (40..120).contains(&y) && (200..300).contains(&x) {
                Rgb([10, 20, 215])
            } else {
                Rgb([255, 255, 255])
            }
        });
        let mut jpeg = Vec::new();
        JpegEncoder::new(&mut jpeg).encode_image(&pixels).unwrap();
        let image = format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg));
        let data = json!({"provider":"codex","offline":false,"baseUrl":"codex://cli","taskId":"test-picture","model":"default","image":image,
            "prompt":"请识别图片中左右两个矩形各是什么颜色，仅返回 JSON 对象。键名为 left 和 right，值为小写英文基础颜色词。"});
        let picture = super::super::figure::prepare(data).unwrap();
        picture.validate_image().await.unwrap();
        let answer = figure(&picture.data, &picture.uri).await.unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&answer).unwrap(),
            json!({"left":"red","right":"blue"})
        );
        return;
    }
    if mode != "chat" {
        return;
    }
    let task = request();
    let (_sender, mut receiver) = tokio::sync::oneshot::channel();
    let mut text = String::new();
    let mut called = false;
    let mut completed = false;
    chat(
        &task,
        |event| {
            match event["type"].as_str().unwrap() {
                "delta" => text.push_str(event["text"].as_str().unwrap()),
                "tool" => called |= event["name"] == "read_page",
                "done" => completed = true,
                "error" => panic!("{}", event["message"]),
                _ => {}
            }
            Ok(())
        },
        &mut receiver,
    )
    .await
    .unwrap();
    assert!(
        called && completed && text.contains("719235"),
        "called={called}, completed={completed}, length={}",
        text.len()
    );
}

#[test]
fn cli_requires_its_own_login_and_an_explicit_online_request() {
    let original = request().data;
    for (key, value) in [
        ("offline", json!(true)),
        ("offline", Value::Null),
        ("baseUrl", json!("https://example.invalid/v1")),
        ("baseUrl", json!("codex://cli/override")),
        ("apiKey", json!("test-api-key")),
        ("credentialToken", json!("test-token")),
        ("model", json!("--profile")),
        ("model", json!("model name")),
        ("provider", json!("openai")),
    ] {
        let mut data = original.clone();
        data[key] = value;
        assert!(native::prepare(data).is_err(), "{key}");
    }
}

#[test]
fn thread_must_confirm_isolation_before_receiving_content() {
    let reply = json!({
        "thread":{"id":"t","ephemeral":true,"environments":[]},"isolatedDynamicTools":true,
        "sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"never","modelProvider":"openai"
    });
    assert_eq!(check_thread(&reply).unwrap(), "t");
    for (pointer, value) in [
        ("/thread/id", json!("")),
        ("/thread/ephemeral", json!(false)),
        ("/thread/environments", json!([{"id":"outside"}])),
        ("/isolatedDynamicTools", Value::Null),
        ("/sandbox/type", json!("workspaceWrite")),
        ("/sandbox/networkAccess", json!(true)),
        ("/approvalPolicy", json!("on-request")),
        ("/modelProvider", json!("custom")),
    ] {
        let mut changed = reply.clone();
        *changed.pointer_mut(pointer).unwrap() = value;
        assert_eq!(check_thread(&changed).unwrap_err(), ISOLATION, "{pointer}");
    }
}

#[test]
fn startup_exposes_only_tools_and_turn_input_omits_page_text() {
    let mut task = request();
    task.data["history"] = json!([{"role":"user","content":"earlier-query"}]);
    let params = thread_params(Path::new("."), "default", Some(&task));
    assert!(params.get("model").is_none());
    assert_eq!(params["environments"], json!([]));
    assert_eq!(params["isolatedDynamicTools"], true);
    assert_eq!(params["ephemeral"], true);
    assert_eq!(params["sandbox"], "read-only");
    assert_eq!(params["approvalPolicy"], "never");
    let startup = params.to_string();
    assert!(!startup.contains("earlier-query"));
    assert!(!startup.contains(task.data["prompt"].as_str().unwrap()));
    assert!(!startup.contains("719235"));
    let items = input(&task.data, None);
    assert_eq!(items.len(), 2);
    assert!(items[0]["text"].as_str().unwrap().contains("earlier-query"));
    assert_eq!(items[1]["text"], task.data["prompt"]);
    assert!(!json!(items).to_string().contains("719235"));

    let vision = thread_params(Path::new("."), "vision-test", None);
    assert_eq!(vision["model"], "vision-test");
    assert_eq!(vision["dynamicTools"], json!([]));
    assert_eq!(
        input(
            &json!({"prompt":"图例"}),
            Some("data:image/jpeg;base64,abc")
        ),
        [
            json!({"type":"text","text":"图例"}),
            json!({"type":"image","url":"data:image/jpeg;base64,abc"})
        ]
    );
}

fn frames(messages: &[Value]) -> std::io::Cursor<Vec<u8>> {
    let mut bytes = Vec::new();
    for message in messages {
        serde_json::to_writer(&mut bytes, message).unwrap();
        bytes.push(b'\n');
    }
    std::io::Cursor::new(bytes)
}

fn call(id: u64, name: &str, args: Value) -> Value {
    json!({"id":id,"method":"item/tool/call","params":{
        "threadId":"t","turnId":"u","callId":format!("call-{id}"),"tool":name,"arguments":args
    }})
}

fn completed() -> Value {
    json!({"method":"turn/completed","params":{"threadId":"t",
        "turn":{"id":"u","status":"completed","items":[]}}})
}

struct Replay {
    answer: Result<String, String>,
    events: Vec<Value>,
    replies: Vec<Value>,
}

// Feed recorded JSON lines through the real RPC reader and observe both the UI
// events and the dynamic tool responses sent back to the simulated server.
async fn replay(task: &native::Request, messages: &[Value]) -> Replay {
    use tokio::io::AsyncReadExt;
    let params = thread_params(Path::new("."), "default", Some(task));
    let allowed = params["dynamicTools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap().to_owned())
        .collect();
    let (mut read, write) = tokio::io::duplex(4096);
    let mut events = vec![];
    let mut sent = String::new();
    let run = async {
        let mut rpc = Rpc::new(write, frames(messages));
        let mut emit = native::emitter(task, |event| {
            events.push(event);
            Ok(())
        });
        turn::receive(&mut rpc, "t", "u", &allowed, Some(task), &mut emit).await
    };
    let (answer, bytes) = tokio::join!(run, read.read_to_string(&mut sent));
    bytes.unwrap();
    let replies = sent
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    Replay {
        answer,
        events,
        replies,
    }
}

#[tokio::test]
async fn scoped_page_and_draft_use_the_same_guarded_vell_events() {
    let task = request();
    let result = replay(
        &task,
        &[
            call(1, "read_page", json!({})),
            call(2, "propose_draft", json!({"text":"草案内容"})),
            completed(),
        ],
    )
    .await;
    result.answer.unwrap();
    assert_eq!(result.events.len(), 3);
    assert_eq!(result.events[0]["name"], "read_page");
    assert_eq!(result.events[1]["name"], "propose_draft");
    assert_eq!(result.events[2]["type"], "proposal");
    assert_eq!(result.events[2]["text"], "草案内容");
    for (index, event) in result.events.iter().enumerate() {
        assert_eq!(event["taskId"], task.data["taskId"]);
        assert_eq!(event["seq"], index + 1);
        assert!(!event.to_string().contains("719235"));
    }
    assert_eq!(result.replies.len(), 2);
    assert_eq!(result.replies[0]["id"], 1);
    let page = &result.replies[0]["result"];
    assert_eq!(page["success"], true);
    assert_eq!(
        serde_json::from_str::<Value>(page["contentItems"][0]["text"].as_str().unwrap()).unwrap(),
        task.data["page"]
    );
}

#[tokio::test]
async fn literature_and_experiment_grants_do_not_expand_the_page_scope() {
    let mut data = request().data;
    data["page"] = Value::Null;
    data["corpus"] = json!({
        "pages":[{"paperId":"P1","page":4,"label":"Paper","text":"selected-page"}],
        "runs":[{"label":"Run 1","text":"selected-run"}]
    });
    let task = native::prepare(data).unwrap();
    let result = replay(
        &task,
        &[
            call(1, "read_selected_page", json!({"paperId":"P1","page":3})),
            call(2, "read_selected_page", json!({"paperId":"P1","page":4})),
            call(3, "inspect_selected_runs", json!({})),
            completed(),
        ],
    )
    .await;
    result.answer.unwrap();
    assert_eq!(result.replies[0]["result"]["success"], false);
    assert!(!result.replies[0].to_string().contains("selected-"));
    assert!(result.replies[1].to_string().contains("selected-page"));
    assert!(result.replies[2].to_string().contains("selected-run"));
    assert_eq!(result.events.len(), 2);
    assert_eq!(result.events[0]["pages"], json!([0]));
    assert_eq!(result.events[1]["name"], "inspect_selected_runs");
}

#[tokio::test]
async fn rejects_foreign_ungranted_and_replayed_tool_calls() {
    let task = request();
    let valid = call(1, "read_page", json!({}));
    for (key, value) in [
        ("threadId", json!("other")),
        ("turnId", json!("other")),
        ("namespace", json!("other")),
        ("tool", json!("inspect_selected_runs")),
        ("tool", json!("shell")),
        ("arguments", json!([])),
    ] {
        let mut forged = valid.clone();
        forged["params"][key] = value;
        let result = replay(&task, &[forged, completed()]).await;
        assert!(
            result.answer.is_err() && result.events.is_empty() && result.replies.is_empty(),
            "{key}"
        );
    }
    let mut duplicate = valid.clone();
    duplicate["id"] = json!(2);
    let result = replay(&task, &[valid.clone(), duplicate, completed()]).await;
    assert!(result.answer.is_err());
    assert_eq!(result.replies.len(), 1);
    assert_eq!(result.events.len(), 1);
    let mut rpc = Rpc::new(tokio::io::sink(), frames(&[valid, completed()]));
    assert!(
        turn::receive(&mut rpc, "t", "u", &HashSet::new(), None, &mut |_| Ok(()))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn streams_only_current_final_text_without_repeating_completed_items() {
    let item = json!({"type":"agentMessage","id":"a","text":"最终回复"});
    let mut end = completed();
    end["params"]["turn"]["items"] = json!([item]);
    let result = replay(&request(), &[
        json!({"method":"item/started","params":{"threadId":"t","turnId":"u","item":{"type":"agentMessage","phase":"commentary","id":"c"}}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"t","turnId":"u","itemId":"c","delta":"内部过程"}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"other","turnId":"u","itemId":"a","delta":"其他会话"}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"t","turnId":"u","itemId":"a","delta":"最终"}}),
        json!({"method":"item/completed","params":{"threadId":"t","turnId":"u","item":item}}),
        json!({"method":"thread/tokenUsage/updated","params":{"threadId":"t","turnId":"u","tokenUsage":{"total":{"inputTokens":23,"outputTokens":5}}}}),
        end
    ]).await;
    assert_eq!(result.answer.unwrap(), "最终回复");
    assert_eq!(result.events.len(), 3);
    assert_eq!(result.events[0]["text"], "最终");
    assert_eq!(result.events[1]["text"], "回复");
    assert_eq!(
        result.events[2]["usage"],
        json!({"calls":1,"input":23,"output":5})
    );
}

#[tokio::test]
async fn rejects_builtin_actions_and_sanitizes_failed_turns() {
    let task = request();
    for name in ["mcpToolCall", "commandExecution", "fileChange", "webSearch"] {
        let action = json!({"method":"item/started","params":{"threadId":"t","turnId":"u","item":{"type":name}}});
        let result = replay(&task, &[action, completed()]).await;
        assert_eq!(result.answer.unwrap_err(), ISOLATION);
    }
    let mut failure = completed();
    failure["params"]["turn"] = json!({"id":"u","status":"failed","error":{
        "codexErrorInfo":"usageLimitExceeded","message":"private-error"
    }});
    let error = replay(&task, &[failure]).await.answer.unwrap_err();
    assert!(!error.is_empty() && !error.contains("private-error"));
}

#[tokio::test]
async fn mcp_requires_vell_approval_and_forwards_only_the_result() {
    let mut task = request();
    task.external.push(native::External {
        definition: json!({
            "name":"mcp_lookup","description":"查询","parameters":{"type":"object"}
        }),
        begin: Box::new(|args| {
            Ok(native::Pending {
                approval: json!({"type":"mcp_approval","arguments":args,"id":"check"}),
                response: Box::pin(async move {
                    if args["query"] != "paper" {
                        return Err("declined".into());
                    }
                    Ok(json!({"content":[{"type":"text","text":"match"}],"_meta":"private"}))
                }),
            })
        }),
    });
    let messages = [call(1, "mcp_lookup", json!({"query":"paper"})), completed()];
    let blocked = replay(&task, &messages).await;
    assert!(blocked.answer.is_err() && blocked.replies.is_empty() && blocked.events.is_empty());

    task.data["mcpEnabled"] = json!(true);
    let denied = replay(
        &task,
        &[call(2, "mcp_lookup", json!({"query":"other"})), completed()],
    )
    .await;
    assert!(denied.answer.is_err() && denied.replies.is_empty());
    assert_eq!(denied.events[0]["type"], "mcp_approval");

    let approved = replay(&task, &messages).await;
    approved.answer.unwrap();
    assert_eq!(approved.events.len(), 1);
    assert_eq!(approved.events[0]["type"], "mcp_approval");
    assert_eq!(approved.events[0]["arguments"], json!({"query":"paper"}));
    let response = approved.replies[0].to_string();
    assert!(response.contains("match") && !response.contains("private"));
}

#[tokio::test]
async fn rpc_preserves_early_turn_notifications_and_rejects_truncation() {
    let ready = json!({"id":1,"result":{"turn":{"id":"u"}}});
    let mut rpc = Rpc::new(tokio::io::sink(), frames(&[completed(), ready]));
    assert_eq!(
        rpc.call("turn/start", json!({})).await.unwrap()["turn"]["id"],
        "u"
    );
    assert_eq!(rpc.next().await.unwrap(), completed());
    for bytes in [b"not json\n".to_vec(), b"[]\n".to_vec(), b"{}".to_vec()] {
        let mut rpc = Rpc::new(tokio::io::sink(), std::io::Cursor::new(bytes));
        assert!(rpc.next().await.is_err());
    }
}
