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
    if mode == "context" {
        return installed_context().await;
    }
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
        let answer = figure(&picture.data, picture.uri).await.unwrap();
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

// Opt in with VELL_CODEX_SMOKE=context. Each turn starts a new isolated CLI
// thread. Only synthetic question/answer pairs are shared with later turns.
async fn installed_context() {
    let mut history = Vec::new();
    for (i, (question, expected)) in [
        (
            "请批量阅读全部两页，简述方法，保留方法代号和两个步骤的原名。",
            "read_selected_pages",
        ),
        (
            "用绘画画此文档核心图，标题保留方法代号。",
            "propose_diagram",
        ),
        (
            "再为这篇做一份思维导图，标题保留方法代号。",
            "propose_mindmap",
        ),
    ]
    .iter()
    .enumerate()
    {
        let mut data = request().data;
        data["taskId"] = json!(format!("context-{i}"));
        data["page"] = Value::Null;
        data["prompt"] = json!(question);
        data["contextWindow"] = json!(32768);
        if i == 0 {
            data["corpus"] = json!({"pages":[
                {"paperId":"P1","page":1,"label":"合成文献","text":"方法代号为 VEL729。第一步是松针筛选。"},
                {"paperId":"P1","page":2,"label":"合成文献","text":"接下来只执行第二步，即蓝帆排序。"}
            ],"runs":[]});
        } else {
            data["history"] = json!(history);
            data["visualTools"] = json!(true);
        }
        let task = native::prepare(data).unwrap();
        let (_sender, mut stop) = oneshot::channel();
        let mut answer = String::new();
        let mut tools = Vec::new();
        let mut done = false;
        chat(
            &task,
            |event| {
                match event["type"].as_str().unwrap() {
                    "delta" => answer.push_str(event["text"].as_str().unwrap()),
                    "tool" => tools.push(event),
                    "error" => panic!("{}", event["message"]),
                    "done" => done = true,
                    _ => {}
                }
                Ok(())
            },
            &mut stop,
        )
        .await
        .unwrap();
        assert!(done);
        let output = tools
            .iter()
            .find(|e| e["name"] == *expected)
            .unwrap_or_else(|| panic!("missing tool {expected} in turn {}", i + 1));
        if i == 0 {
            assert_eq!(output["pages"], json!([0, 1]));
            assert!(["VEL729", "松针筛选", "蓝帆排序"]
                .iter()
                .all(|s| answer.contains(s)));
        } else {
            assert!(output["visual"]["title"]
                .as_str()
                .unwrap()
                .contains("VEL729"));
        }
        println!("turn {} verified {expected}", i + 1);
        history.push(json!({"role":"user","content":question}));
        history.push(json!({"role":"assistant","content":answer}));
    }
}

#[tokio::test]
async fn workspace_routing_failure_does_not_request_sign_in_or_expose_details() {
    let error = json!({"code":-32603,"message":"workspace routing discovery failed: sensitive"});
    let mut rpc = Rpc::new(tokio::io::sink(), frames(&[json!({"id":1,"error":error})]));
    let message = rpc.call("account/read", json!({})).await.unwrap_err();
    assert!(
        message.contains("网络") && !message.contains("login") && !message.contains("sensitive")
    );
    let result = replay(
        &request(),
        &[json!({"method":"error","params":{
            "threadId":"t","turnId":"u","error":error
        }})],
    )
    .await;
    assert_eq!(result.answer.unwrap_err(), message);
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
        ("localKey", json!("saved")),
        ("localKey", json!("legacy")),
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
    let items = input(
        task.data["prompt"].as_str().unwrap(),
        task.data.get("history"),
        &[],
    );
    assert_eq!(items.len(), 2);
    assert!(items[0]["text"].as_str().unwrap().contains("earlier-query"));
    assert_eq!(items[1]["text"], task.data["prompt"]);
    assert!(!json!(items).to_string().contains("719235"));

    let vision = thread_params(Path::new("."), "vision-test", None);
    assert_eq!(vision["model"], "vision-test");
    assert_eq!(vision["dynamicTools"], json!([]));
    let file = tempfile::NamedTempFile::new().unwrap().into_temp_path();
    let items = input("图例", None, std::slice::from_ref(&file));
    assert_eq!(items[0], json!({"type":"text","text":"图例"}));
    assert_eq!(items[1], json!({"type":"localImage","path":file.to_str()}));
}

#[tokio::test]
async fn codex_uses_task_scoped_workspace_tools_and_anonymous_positions() {
    let state = super::super::AssistantState::default();
    let (_lease, _stop) = state.begin("vell-fixture").unwrap();
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .connect_lazy("sqlite::memory:")
        .unwrap();
    let mut data = request().data;
    data.as_object_mut().unwrap().remove("page");
    data["prompt"] = json!("请核对当前页的编号。");
    let token = uuid::Uuid::new_v4().to_string();
    data["workspace"] = json!({"folderToken":token,"focus":{"paper":2,"page":7}});
    let mut task = native::prepare(data.clone()).unwrap();
    super::super::workspace::attach(&mut task, &state, &pool).unwrap();
    let params = thread_params(Path::new("."), "default", Some(&task));
    let tools = params["dynamicTools"].to_string();
    for name in [
        "list_project",
        "read_paper",
        "search_files",
        "read_pdf_file",
    ] {
        assert!(tools.contains(name));
    }
    assert!(!tools.contains("read_location"));
    assert!(params["developerInstructions"]
        .as_str()
        .unwrap()
        .contains("paper:2 第 7 页"));
    assert!(!params.to_string().contains(&token));
    assert!(!json!(input(
        task.data["prompt"].as_str().unwrap(),
        task.data.get("history"),
        &[]
    ))
    .to_string()
    .contains(&token));

    let mut file = data.clone();
    file["workspace"] = json!({"study":{"paper":2,"start":7,"count":1}});
    file["readOnly"] = json!(true);
    file["history"] = json!([]);
    let mut study = native::prepare(file).unwrap();
    super::super::workspace::attach(&mut study, &state, &pool).unwrap();
    let config = thread_params(Path::new("."), "default", Some(&study));
    let list = config["dynamicTools"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    assert!(list.iter().any(|t| t["name"] == "read_paper"));
    assert!(config["developerInstructions"]
        .as_str()
        .unwrap()
        .contains("paper:2"));
    data.as_object_mut().unwrap().remove("workspace");
    data["locationCount"] = json!(1);
    data["materialCount"] = json!(2);
    let mut task = native::prepare(data).unwrap();
    super::super::workspace::attach(&mut task, &state, &pool).unwrap();
    let tools = thread_params(Path::new("."), "default", Some(&task))["dynamicTools"].to_string();
    assert!(tools.contains("read_location") && tools.contains("read_material"));
    assert!(!tools.contains("list_project") && !tools.contains("read_file"));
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
async fn codex_visuals_work_without_an_answer_delta_and_need_an_explicit_grant() {
    let mut task = request();
    let diagram = json!({"title":"核心图","nodes":["查询","候选实体"],"edges":[{"from":1,"to":2}]});
    let map = json!({"title":"xERTE","nodes":[{"topic":"方法","parent":0}]});
    let messages = [
        call(1, "propose_diagram", diagram.clone()),
        call(2, "propose_mindmap", map.clone()),
        completed(),
    ];
    assert!(replay(&task, &messages).await.answer.is_err());
    task.data["visualTools"] = json!(true);
    let result = replay(&task, &messages).await;
    assert_eq!(result.answer.unwrap(), "");
    assert_eq!(result.events.len(), 2);
    assert_eq!(result.events[0]["visual"], diagram);
    assert_eq!(result.events[1]["visual"], map);
    for event in result.events {
        assert_eq!(event["type"], "tool");
        assert_eq!(event["taskId"], task.data["taskId"]);
    }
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
    let mut task = request();
    task.data["contextWindow"] = json!(32768);
    let item = json!({"type":"agentMessage","id":"a","text":"最终回复"});
    let mut end = completed();
    end["params"]["turn"]["items"] = json!([item]);
    let result = replay(&task, &[
        json!({"method":"item/started","params":{"threadId":"t","turnId":"u","item":{"type":"agentMessage","phase":"commentary","id":"c"}}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"t","turnId":"u","itemId":"c","delta":"内部过程"}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"other","turnId":"u","itemId":"a","delta":"其他会话"}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"t","turnId":"u","itemId":"a","delta":"最终"}}),
        json!({"method":"item/completed","params":{"threadId":"t","turnId":"u","item":item}}),
        json!({"method":"thread/tokenUsage/updated","params":{"threadId":"t","turnId":"u","tokenUsage":{
            "total":{"inputTokens":23,"outputTokens":5,"totalTokens":28},
            "last":{"totalTokens":17},"modelContextWindow":8192
        }}}),
        end
    ]).await;
    assert_eq!(result.answer.unwrap(), "最终回复");
    assert_eq!(result.events.len(), 4);
    assert_eq!(result.events[0]["text"], "最终");
    assert_eq!(result.events[1]["text"], "回复");
    assert_eq!(result.events[2]["type"], "context");
    assert_eq!(result.events[2]["used"], 17);
    assert_eq!(result.events[2]["capacity"], 8192);
    assert_eq!(
        result.events[3]["usage"],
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
                event: json!({"type":"mcp_approval","arguments":args,"id":"check"}),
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
    assert_eq!(approved.events.len(), 2);
    assert_eq!(approved.events[1]["type"], "mcp_result");
    assert_eq!(approved.events[1]["ok"], true);
    assert_eq!(denied.events[1]["ok"], false);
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

#[tokio::test]
#[ignore = "requires an explicit reference PNG, output file and local Codex login"]
async fn installed_codex_reference_drawing() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let (Ok(source), Ok(destination)) = (
        std::env::var("VELL_DRAW_REFERENCE"),
        std::env::var("VELL_DRAW_RESULT"),
    ) else {
        return;
    };
    let mut data = request().data;
    data.as_object_mut().unwrap().remove("page");
    data["visualTools"] = json!(true);
    data["prompt"] = json!("请把这张参考图完整重绘为可编辑科研图，保留所有标题、英文标注、公式、图例、细节、配色、箭头方向和相对位置。请用约 300 到 450 个图元，生成后仅简短回复。");
    let mut task = native::prepare(data).unwrap();
    let uri = format!(
        "data:image/png;base64,{}",
        STANDARD.encode(std::fs::read(source).unwrap())
    );
    super::super::chat_images::attach(&mut task, json!([uri]))
        .await
        .unwrap();
    let (_sender, mut receiver) = tokio::sync::oneshot::channel();
    let mut completed = false;
    let mut drawn = false;
    chat(
        &task,
        |event| {
            match event["type"].as_str().unwrap() {
                "done" => completed = true,
                "error" => panic!("{}", event["message"]),
                "tool" if event["name"] == "propose_drawing" => {
                    let visual = &event["visual"];
                    println!(
                        "Vell model returned {} drawing commands",
                        visual["drawing"].as_str().unwrap().lines().count()
                    );
                    std::fs::write(&destination, serde_json::to_vec_pretty(visual).unwrap())
                        .unwrap();
                    drawn = true;
                }
                _ => {}
            }
            Ok(())
        },
        &mut receiver,
    )
    .await
    .unwrap();
    assert!(completed && drawn);
}
