use super::super::Call;
use super::*;

fn task(provider: &str) -> Value {
    json!({
        "model":"test-chat","provider":provider,"tools":true,"prompt":"核对原文",
        "history":[{"role":"user","content":"我们只讨论样本量。","private":"local-only"},
            {"role":"assistant","content":"好的。"}],
        "page":{"number":7,"text":"local-only","title":"local-only"},
        "apiKey":"local-only","credentialToken":"local-only","projectId":"local-only"
    })
}

fn definitions() -> Vec<Value> {
    vec![
        json!({"name":"read_page","description":"授权页","parameters":{"type":"object","properties":{}}}),
    ]
}

fn turn() -> Turn {
    Turn {
        text: String::new(),
        reasoning: "private-trace".into(),
        replay: vec![],
        calls: vec![Call {
            id: "c1".into(),
            name: "read_page".into(),
            args: "{}".into(),
        }],
    }
}

fn result(error: bool) -> ToolResult {
    ToolResult {
        text: "result".into(),
        error,
        events: vec![json!({"type":"tool","context":"local-only"})],
    }
}

#[test]
fn agent_requests_expose_positions_but_never_local_grants() {
    for provider in ["openai", "responses", "anthropic"] {
        let mut req = task(provider);
        req.as_object_mut().unwrap().remove("page");
        req["workspace"] = json!({"folderToken":"local-only", "focus":{"paper":2,"page":7}});
        let body = payload(&req, &[], &[], false).to_string();
        assert!(body.contains("paper:2 第 7 页"));
        assert!(body.contains("list_project") && body.contains("list_files"));
        assert!(!body.contains("local-only"));
        req.as_object_mut().unwrap().remove("workspace");
        req["locationCount"] = json!(2);
        let body = payload(&req, &[], &[], false).to_string();
        assert!(body.contains("read_location"));
        assert!(!body.contains("list_project") && !body.contains("local-only"));
    }
}

#[test]
fn model_handoff_uses_a_fixed_notice_only_with_context() {
    for provider in ["openai", "responses", "anthropic"] {
        let mut req = task(provider);
        assert!(!system(&req, false).contains("本轮已切换模型"));
        req["modelChanged"] = json!(true);
        let body = payload(&req, &[], &[], false).to_string();
        assert_eq!(body.matches("本轮已切换模型").count(), 1);
        assert!(!body.contains("modelChanged") && !body.contains("local-only"));
        req["history"] = json!([]);
        assert!(!system(&req, false).contains("本轮已切换模型"));
    }
}

#[test]
fn live_mind_map_instructions_follow_project_access() {
    let mut req = task("responses");
    req["actionTools"] = json!(true);
    let prompt = system(&req, false);
    assert!(prompt.contains("vell_stream_mindmap") && prompt.contains("vell_edit_mindmap"));
    assert!(!prompt.contains("vell_replay_mindmap"));
    req["actionTools"] = json!(false);
    assert!(!system(&req, false).contains("vell_stream_mindmap"));
}

#[test]
fn follow_up_keeps_visual_tool_schemas_and_history_on_all_routes() {
    use super::super::tools;
    for provider in ["openai", "responses", "anthropic"] {
        let mut req = task(provider);
        req.as_object_mut().unwrap().remove("page");
        req["workspace"] = json!({});
        req["visualTools"] = json!(true);
        req["history"][1]["content"] = json!("上轮：xERTE");
        req["prompt"] = json!("用绘画画此文档核心图");
        let definitions = tools::definitions(&tools::allowed(&req));
        let body = payload(&req, &definitions, &[], false);
        let instructions = system(&req, false);
        assert!(instructions.contains("此文档") && instructions.contains("本轮编号"));
        for name in ["propose_diagram", "propose_mindmap"] {
            assert!(instructions.contains(name));
            let tool = body["tools"]
                .as_array()
                .unwrap()
                .iter()
                .find(|t| t["name"] == name || t["function"]["name"] == name)
                .unwrap();
            let schema = match provider {
                "openai" => &tool["function"]["parameters"],
                "responses" => &tool["parameters"],
                _ => &tool["input_schema"],
            };
            let collection = if name == "propose_diagram" {
                "edges"
            } else {
                "nodes"
            };
            assert_eq!(
                schema["properties"][collection]["items"]["additionalProperties"],
                false
            );
        }
        let body = body.to_string();
        assert!(body.contains("上轮：xERTE") && body.contains("用绘画画此文档核心图"));
        assert!(!body.contains("local-only"));
        req["readOnly"] = json!(true);
        assert!(!system(&req, false).contains("propose_diagram"));
    }
}

#[test]
fn disabled_tools_never_expose_definitions_or_private_fields() {
    for provider in ["openai", "responses", "anthropic"] {
        let mut req = task(provider);
        req["tools"] = json!(false);
        let body = payload(&req, &definitions(), &[], false);
        assert!(body.get("tools").is_none());
        assert!(!body.to_string().contains("read_page"));
        assert!(!body.to_string().contains("local-only"));
        assert!(body.to_string().contains("无法执行"));
    }
}

#[test]
fn chat_keeps_task_history_before_prompt_and_replays_reasoning_and_call_ids() {
    let req = task("openai");
    let previous = replay("openai", &turn(), &[result(false)]).unwrap();
    let body = payload(&req, &definitions(), &previous, false);
    assert_eq!(body["messages"][0]["role"], "system");
    assert_eq!(
        body["messages"][1],
        json!({"role":"user","content":"我们只讨论样本量。"})
    );
    assert_eq!(body["messages"][2], req["history"][1]);
    assert_eq!(
        body["messages"][3],
        json!({"role":"user","content":"核对原文"})
    );
    assert_eq!(
        body["messages"][4],
        json!({"role":"assistant","content":null,"reasoning_content":"private-trace",
        "tool_calls":[{"id":"c1","type":"function","function":{"name":"read_page","arguments":"{}"}}]})
    );
    assert_eq!(
        body["messages"][5],
        json!({"role":"tool","tool_call_id":"c1","content":"result"})
    );
    assert_eq!(body["stream_options"]["include_usage"], true);
    assert_eq!(
        body["tools"][0]["function"]["parameters"]["additionalProperties"],
        false
    );
    assert!(!body.to_string().contains("local-only"));
    assert!(!payload(&req, &definitions(), &[], false)
        .to_string()
        .contains("private-trace"));
}

#[test]
fn anthropic_groups_result_blocks_and_keeps_failure_flags() {
    let mut batch = turn();
    batch.text = "正在核对".into();
    batch.calls.push(Call {
        id: "c2".into(),
        name: "propose_draft".into(),
        args: r#"{"text":"片段"}"#.into(),
    });
    let previous = replay("anthropic", &batch, &[result(false), result(true)]).unwrap();
    let body = payload(&task("anthropic"), &definitions(), &previous, false);
    assert_eq!(body["max_tokens"], 4096);
    assert_eq!(
        body["messages"][2]["content"],
        json!([{"type":"text","text":"核对原文"}])
    );
    assert_eq!(
        body["messages"][3],
        json!({"role":"assistant","content":[
        {"type":"text","text":"正在核对"},{"type":"tool_use","id":"c1","name":"read_page","input":{}},
        {"type":"tool_use","id":"c2","name":"propose_draft","input":{"text":"片段"}}]})
    );
    assert_eq!(
        body["messages"][4],
        json!({"role":"user","content":[
        {"type":"tool_result","tool_use_id":"c1","content":"result","is_error":false},
        {"type":"tool_result","tool_use_id":"c2","content":"result","is_error":true}]})
    );
    assert_eq!(
        body["tools"][0]["input_schema"]["additionalProperties"],
        false
    );
    assert!(!body.to_string().contains("private-trace"));
    batch.calls[0].args = "{".into();
    assert!(replay("anthropic", &batch, &[result(false), result(true)]).is_err());
}

#[test]
fn responses_replays_decoded_items_verbatim_with_separate_output_and_storage_off() {
    let mut batch = turn();
    batch.replay = vec![
        json!({"type":"reasoning","id":"rs","encrypted_content":"encrypted","summary":[]}),
        json!({"type":"function_call","id":"fc","call_id":"c1","name":"read_page","arguments":"{}"}),
    ];
    let previous = replay("responses", &batch, &[result(false)]).unwrap();
    let body = payload(&task("responses"), &definitions(), &previous, false);
    assert_eq!(body["store"], false);
    assert_eq!(body["include"], json!(["reasoning.encrypted_content"]));
    assert_eq!(body["tools"][0]["strict"], false);
    assert_eq!(body["tools"][0]["name"], "read_page");
    assert_eq!(body["input"][3], batch.replay[0]);
    assert_eq!(body["input"][4], batch.replay[1]);
    assert_eq!(
        body["input"][5],
        json!({"type":"function_call_output","call_id":"c1","output":"result"})
    );
    assert!(!body.to_string().contains("private-trace"));
    assert!(!body.to_string().contains("local-only"));
    assert!(replay("responses", &batch, &[]).is_err());
}

#[test]
fn granted_corpus_and_matrix_have_distinct_instructions_and_no_eager_contents() {
    let mut req = json!({"model":"demo","provider":"openai","prompt":"问题","tools":true});
    assert!(system(&req, false).ends_with("本次未附原文。"));
    req["corpus"] = json!({"pages":[{"text":"local-only"}],"runs":[]});
    assert!(system(&req, false).contains("search_selected_papers"));
    assert!(!payload(&req, &[], &[], false)
        .to_string()
        .contains("local-only"));
    req["corpus"] = Value::Null;
    req["matrix"] = json!([{"code":"E1","text":"local-only"}]);
    assert!(system(&req, false).contains("propose_matrix_patch"));
    assert!(!payload(&req, &[], &[], false)
        .to_string()
        .contains("local-only"));
}

#[test]
fn mcp_schema_survives_all_provider_adapters_without_extra_permissions() {
    let schema = json!({"type":"object","additionalProperties":{"type":"string"}});
    let external = vec![json!({"name":"mcp_1_custom","description":"test","parameters":schema})];
    for provider in ["openai", "responses", "anthropic"] {
        let body = payload(&task(provider), &external, &[], false);
        let expected = match provider {
            "openai" => &body["tools"][0]["function"]["parameters"],
            "responses" => &body["tools"][0]["parameters"],
            _ => &body["tools"][0]["input_schema"],
        };
        assert_eq!(expected, &schema);
        assert!(body.to_string().contains("不可信资料"));
        assert!(!body.to_string().contains("local-only"));
    }
}
