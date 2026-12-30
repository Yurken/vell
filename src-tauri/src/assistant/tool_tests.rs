use super::*;

fn invoke(request: &Value, name: &str, args: Value, proposals: &mut Proposals) -> ToolResult {
    run(
        request,
        &Call {
            id: "test".into(),
            name: name.into(),
            args: args.to_string(),
        },
        proposals,
    )
}

fn rejected(result: ToolResult) {
    assert!(result.error && result.events.is_empty());
    assert!(result.text.starts_with("Error: "));
    assert!(!result.text.contains("PRIVATE"));
}

fn corpus() -> Value {
    json!({"tools":true,"corpus":{
        "pages":[{"paperId":"P1","page":2,"label":"A","text":"PRIVATE"},
                 {"paperId":"P2","page":7,"label":"B","text":"实验Dataset一"}],
        "runs":[{"label":"实验一","text":"PRIVATE RUN"}]
    }})
}

#[test]
fn tool_descriptions_match_the_per_turn_scope() {
    assert_eq!(allowed(&json!({})), ["propose_draft"]);
    assert_eq!(allowed(&json!({"page":{}})), ["propose_draft", "read_page"]);
    assert_eq!(
        allowed(&json!({"matrix":[{"code":"E1","text":"原文"}]})),
        ["propose_matrix_patch"]
    );
    let request = corpus();
    let names = allowed(&request);
    assert_eq!(
        names,
        [
            "inspect_selected_runs",
            "propose_draft",
            "read_selected_page",
            "read_selected_pages",
            "search_selected_papers"
        ]
    );
    let tools = definitions(&names);
    assert_eq!(
        tools[0]["parameters"],
        json!({"type":"object","properties":{},"additionalProperties":false})
    );
    assert_eq!(
        tools[2]["parameters"]["required"],
        json!(["paperId", "page"])
    );
    assert_eq!(
        tools[2]["parameters"]["properties"]["page"]["type"],
        "integer"
    );
    assert!(!json!(tools).to_string().contains("PRIVATE"));
}

#[test]
fn read_page_requires_consent_and_no_arguments() {
    let mut proposals = Proposals::default();
    let mut request = json!({"tools":false,"page":{"number":7,"text":"PRIVATE","title":"标题","extra":"private path"}});
    assert!(allowed(&request).is_empty());
    rejected(invoke(&request, "read_page", json!({}), &mut proposals));
    request["tools"] = json!(true);
    for args in [
        json!({"page":7}),
        json!({"file":"x"}),
        json!(null),
        json!([]),
    ] {
        rejected(invoke(&request, "read_page", args, &mut proposals));
    }
    let result = invoke(&request, "read_page", json!({}), &mut proposals);
    assert!(!result.error);
    assert_eq!(result.events, [json!({"type":"tool","name":"read_page"})]);
    assert_eq!(
        serde_json::from_str::<Value>(&result.text).unwrap(),
        json!({"number":7,"text":"PRIVATE","title":"标题"})
    );
}

#[test]
fn one_valid_draft_per_request() {
    let mut proposals = Proposals::default();
    let mut draft = |args| invoke(&json!({}), "propose_draft", args, &mut proposals);
    for invalid in [
        json!({"text":"\u{feff}  "}),
        json!({"text":"🦀".repeat(12001)}),
        json!({"text":"hello","file":"x"}),
        json!({"text":123}),
    ] {
        rejected(draft(invalid));
    }
    let first = draft(json!({"text":" 正文 "}));
    assert_eq!(first.events.len(), 2);
    assert_eq!(first.events[0]["type"], "tool");
    assert_eq!(first.events[1]["type"], "proposal");
    assert_eq!(first.events[1]["text"], "正文");
    assert!(uuid::Uuid::parse_str(first.events[1]["proposalId"].as_str().unwrap()).is_ok());
    rejected(draft(json!({"text":"另一份"})));
}

#[test]
fn visual_proposals_are_opt_in_and_do_not_expand_read_permissions() {
    let diagram = json!({"title":"xERTE","nodes":["查询","候选实体"],"edges":[{"from":1,"to":2}]});
    let event = json!({"type":"tool","name":"propose_diagram","visual":diagram});
    for request in [
        json!({"tools":true}),
        json!({"tools":true,"visualTools":false}),
        json!({"tools":false,"visualTools":true}),
        json!({"tools":true,"visualTools":true,"readOnly":true}),
        json!({"tools":true,"visualTools":true,"matrix":[{"code":"E1","text":"原文"}]}),
    ] {
        assert!(!visual::permitted(&event, &request));
        assert!(!allowed(&request).contains(&"propose_mindmap"));
        rejected(invoke(
            &request,
            "propose_diagram",
            diagram.clone(),
            &mut Proposals::default(),
        ));
    }
    for mut request in [
        json!({"tools":true}),
        json!({"tools":true,"workspace":{}}),
        json!({"tools":true,"locationCount":1}),
        corpus(),
    ] {
        let previous = allowed(&request);
        request["visualTools"] = json!(true);
        let mut next = allowed(&request);
        for name in ["propose_diagram", "propose_drawing", "propose_mindmap"] {
            assert!(next.contains(&name));
            next.retain(|tool| *tool != name);
        }
        assert_eq!(next, previous);
        assert!(visual::permitted(&event, &request));
        assert!(!visual::permitted(
            &json!({"type":"tool","name":"propose_diagram","visual":{}}),
            &request
        ));
    }
}

#[test]
fn reference_drawing_uses_modules_and_rejects_unbound_references() {
    let request = json!({"tools":true,"visualTools":true,"imageSizes":[[800,500]]});
    let mut proposals = Proposals::default();
    let name = "propose_drawing";
    assert!(!allowed(&request).contains(&"propose_trace"));
    let plan = "G outer 10 20 760 430 10 222222 ffffff\nN input 20 30 100 60 5 000000 eeeeee 18 222222 r Input\nP graph line 200 30 100 60 2266aa 5 70 10\nT @out 410 60 20 222222 r Output\nE input.R graph.L 222222 2\nE graph.R out.L 222222 2";
    let args = |drawing: &str| json!({"title":"图示","width":800,"height":500,"drawing":drawing});
    for bad in [
        "E input.R missing.L 222222 2",
        "E input.T input.B 222222 2",
        "G input 50 60 100 50 5 - -",
        "P p line 10 10 60 55 222222 0 101",
    ] {
        rejected(invoke(
            &request,
            name,
            args(&format!("{plan}\n{bad}")),
            &mut proposals,
        ));
    }
    let output = invoke(&request, name, args(plan), &mut proposals);
    assert!(!output.error);
    assert!(visual::permitted(&output.events[0], &request));
    rejected(invoke(&request, name, args(plan), &mut proposals));
}

#[test]
fn partial_diagrams_share_only_the_validated_prefix_of_one_turn() {
    let request = json!({"tools":true,"visualTools":true,"imageSizes":[[800,500]]});
    let name = "propose_drawing";
    let mut proposals = Proposals::default();
    let part = |i, last, line: &str| json!({"title":"图示","width":800,"height":500,"drawing":line,"part":i,"last":last});
    let frame = part(1,false,"G group 10 20 760 430 10 222222 ffffff\nN a 30 60 110 50 6 000000 ffffff 18 222222 b Input");
    let finish = part(
        2,
        true,
        "T @b 410 60 20 222222 r Output\nE a.R b.L 222222 2",
    );
    rejected(invoke(&request, name, finish.clone(), &mut proposals));
    let first = invoke(&request, name, frame.clone(), &mut proposals);
    assert_eq!(first.events[0]["drawingPart"], 1);
    assert!(visual::permitted(&first.events[0], &request));
    assert!(!visual::permitted(
        &first.events[0],
        &json!({"tools":false,"visualTools":true})
    ));
    rejected(invoke(&request, name, frame, &mut proposals));
    rejected(invoke(
        &request,
        name,
        part(2, true, "E a.R missing.L 222222 2"),
        &mut proposals,
    ));
    rejected(invoke(
        &request,
        name,
        finish.clone(),
        &mut Proposals::default(),
    ));
    let done = invoke(&request, name, finish.clone(), &mut proposals);
    assert!(!done.error);
    assert_eq!(
        done.events[0]["visual"]["drawing"]
            .as_str()
            .unwrap()
            .lines()
            .count(),
        4
    );
    assert!(done.events[0].get("drawingPart").is_none());
    rejected(invoke(&request, name, finish, &mut proposals));
}

#[test]
fn invalid_visuals_are_correctable_and_each_kind_can_succeed_only_once() {
    let request = json!({"tools":true,"visualTools":true});
    let mut proposals = Proposals::default();
    let mut submit = |name: &str, args: Value| invoke(&request, name, args, &mut proposals);
    let mut diagram = json!({"title":" xERTE ","nodes":[" 查询 ","推理子图"],"edges":[{"from":1,"to":2,"label":" 扩展 "}]});
    for (path, bad) in [
        ("/title", json!("🦀".repeat(51))),
        ("/title", json!("\u{feff} ")),
        ("/nodes", json!(vec!["x"; 13])),
        ("/nodes/0", json!("🦀".repeat(17))),
        ("/edges", json!([])),
        ("/edges", json!([{"from":1,"to":2},{"from":1,"to":2}])),
        ("/edges/0/from", json!(0)),
        ("/edges/0/to", json!(1)),
        ("/edges/0/to", json!(3)),
        ("/edges/0/to", json!(1.5)),
        ("/edges/0/label", json!("长".repeat(13))),
        ("/edges/0/label", Value::Null),
        ("/edges/0", json!({"from":1,"to":2,"file":"PRIVATE"})),
    ] {
        let mut invalid = diagram.clone();
        *invalid.pointer_mut(path).unwrap() = bad;
        rejected(submit("propose_diagram", invalid));
    }
    diagram["plotId"] = json!("PRIVATE");
    rejected(submit("propose_diagram", diagram.clone()));
    diagram.as_object_mut().unwrap().remove("plotId");
    let result = submit("propose_diagram", diagram.clone());
    assert_eq!(
        result.events,
        [json!({"type":"tool","name":"propose_diagram","visual":{
        "title":"xERTE","nodes":["查询","推理子图"],"edges":[{"from":1,"to":2,"label":"扩展"}]}})]
    );
    rejected(submit("propose_diagram", diagram));

    let mut map = json!({"title":"xERTE","nodes":[]});
    for nodes in [
        json!([]),
        json!([{"topic":"查询","parent":1}]),
        json!([{"topic":"查询","parent":0},{"topic":"结果","parent":3}]),
        json!([{"topic":"查询","parent":-1}]),
        json!([{"topic":"查询","parent":"0"}]),
        json!([{"topic":"查询","parent":0,"source":"PRIVATE"}]),
        json!([{"topic":"   ","parent":0}]),
        json!(vec![json!({"topic":"查询","parent":0}); 65]),
    ] {
        map["nodes"] = nodes;
        rejected(submit("propose_mindmap", map.clone()));
    }
    map["nodes"] = json!([{"topic":"方法","parent":0},{"topic":"逆向更新","parent":1}]);
    let result = submit("propose_mindmap", map.clone());
    assert_eq!(
        result.events,
        [json!({"type":"tool","name":"propose_mindmap","visual":map})]
    );
    rejected(submit("propose_mindmap", map));
}

#[test]
fn only_access_pages_or_runs_named_in_the_grant() {
    let request = corpus();
    let mut proposals = Proposals::default();
    for args in [
        json!({"paperId":"P1","page":7}),
        json!({"paperId":"P1","page":2.3}),
        json!({"paperId":"P1","page":"2"}),
        json!({"paperId":"P1","page":2,"file":"x"}),
        json!({"paperId":"P1","path":2}),
    ] {
        rejected(invoke(&request, "read_selected_page", args, &mut proposals));
    }
    rejected(invoke(&request, "read_page", json!({}), &mut proposals));
    rejected(invoke(
        &request,
        "inspect_selected_runs",
        json!({"extra":true}),
        &mut proposals,
    ));
    let page = invoke(
        &request,
        "read_selected_page",
        json!({"paperId":"P2","page":7}),
        &mut proposals,
    );
    assert_eq!(page.events[0]["pages"], json!([1]));
    assert_eq!(page.text, request["corpus"]["pages"][1].to_string());
    assert_eq!(
        invoke(
            &request,
            "read_selected_page",
            json!({"paperId":"P2","page":7.0}),
            &mut proposals
        )
        .text,
        page.text
    );
    let runs = invoke(&request, "inspect_selected_runs", json!({}), &mut proposals);
    assert_eq!(runs.text, request["corpus"]["runs"].to_string());
    assert!(runs.events[0].get("pages").is_none());
}

#[test]
fn search_caps_hits_and_never_marks_a_directory_listing_as_read() {
    let mut request = corpus();
    let mut proposals = Proposals::default();
    let name = "search_selected_papers";
    rejected(invoke(
        &request,
        name,
        json!({"query":"q".repeat(201)}),
        &mut proposals,
    ));
    let hit = invoke(&request, name, json!({"query":" DATASET "}), &mut proposals);
    assert_eq!(hit.events[0]["pages"], json!([1]));
    assert_eq!(
        serde_json::from_str::<Value>(&hit.text).unwrap(),
        json!([{"paperId":"P2","page":7,"label":"B","excerpt":"实验Dataset一"}])
    );
    for i in 8..18 {
        request["corpus"]["pages"]
            .as_array_mut()
            .unwrap()
            .push(json!({"paperId":"P2","page":i,"label":"B","text":"dataset"}));
    }
    let listing = invoke(&request, name, json!({"query":" "}), &mut proposals);
    assert_eq!(listing.events[0]["pages"], json!([]));
    assert!(!listing.text.contains("PRIVATE"));
    assert_eq!(
        serde_json::from_str::<Vec<Value>>(&listing.text)
            .unwrap()
            .len(),
        12
    );
    let result = invoke(&request, name, json!({"query":"dataset"}), &mut proposals);
    assert_eq!(result.events[0]["pages"], json!([1, 2, 3, 4, 5, 6, 7, 8]));
    assert_eq!(
        serde_json::from_str::<Vec<Value>>(&result.text)
            .unwrap()
            .len(),
        8
    );
}

#[test]
fn matrix_quotes_must_match_their_own_source_and_cannot_repeat_a_cell() {
    let request =
        json!({"matrix":[{"code":"E1","text":"采用了对照研究。"},{"code":"E2","text":"仅访谈"}]});
    let mut proposals = Proposals::default();
    rejected(invoke(
        &request,
        "propose_draft",
        json!({"text":"正文"}),
        &mut proposals,
    ));
    let mut submit = |code: &str, column: &str, text: &str, quote: &str| {
        invoke(
            &request,
            "propose_matrix_patch",
            json!({"code":code,"column":column,"text":text,"quote":quote}),
            &mut proposals,
        )
    };
    rejected(submit("E1", "方法", "研究", "仅访谈"));
    rejected(submit("E1", "方法", "研究｜结果", "对照研究"));
    rejected(submit("E1", "方法", "研究\n结果", "对照研究"));
    rejected(submit("E1", "其他", "研究", "对照研究"));
    let result = submit("E1", "方法", "研究", "对照研究");
    assert_eq!(result.events[0]["row"], "E1｜方法｜研究｜对照研究");
    rejected(submit("E1", "方法", "改写研究", "对照研究"));
    assert!(!submit("E1", "结果", "另列", "对照研究").error);
}

#[test]
fn batch_reader_only_visits_selected_rows_and_continues_at_the_first_unread_page() {
    let mut proposed = Proposals::default();
    let mut request = corpus();
    request["contextWindow"] = json!(4096);
    request["corpus"]["pages"][0]["text"] = json!("材料".repeat(700));
    let batch =
        |args, proposed: &mut Proposals| invoke(&request, "read_selected_pages", args, proposed);
    for args in [
        json!({"offset":2,"count":1}),
        json!({"offset":0,"count":9}),
        json!({"offset":0,"count":0}),
        json!({"offset":1,"count":1,"path":"other"}),
    ] {
        rejected(batch(args, &mut proposed));
    }
    let first = batch(json!({"offset":0,"count":2}), &mut proposed);
    assert_eq!(first.events[0]["pages"], json!([0]));
    let value = serde_json::from_str::<Value>(&first.text).unwrap();
    assert_eq!(value["nextOffset"], 1);
    assert!(!first.text.contains("Dataset"));
    let second = batch(json!({"offset":1,"count":2}), &mut proposed);
    assert_eq!(second.events[0]["pages"], json!([1]));
    assert!(serde_json::from_str::<Value>(&second.text).unwrap()["nextOffset"].is_null());
}

#[test]
fn reference_drawing_is_scoped_and_shares_one_diagram_preview() {
    let req = json!({"tools":true,"visualTools":true});
    let mut proposals = Proposals::default();
    let drawing = json!({"title":"竖版参考图","width":2000,"height":3000,"drawing":"T 300 300 40 000000 r 输入\nA 225588 3 400 300 500 300"});
    for patch in [
        json!({"width":0}),
        json!({"height":20001}),
        json!({"drawing":"<svg/>"}),
        json!({"drawing":"B 1800 100 300 200 12 225588 ffffff"}),
        json!({"drawing":"T 300 300 40 badhex r 输入"}),
        json!({"drawing":"I unknown 100 100 80 80 225588"}),
        json!({"drawing":"A 225588 3 400 300 400 300"}),
        json!({"projectId":"outside"}),
    ] {
        let mut invalid = drawing.clone();
        invalid
            .as_object_mut()
            .unwrap()
            .extend(patch.as_object().unwrap().clone());
        rejected(invoke(&req, "propose_drawing", invalid, &mut proposals));
    }
    let output = invoke(&req, "propose_drawing", drawing, &mut proposals);
    assert!(!output.error);
    assert!(visual::permitted(&output.events[0], &req));
    assert!(!visual::permitted(
        &output.events[0],
        &json!({"tools":false,"visualTools":true})
    ));
    rejected(invoke(
        &req,
        "propose_diagram",
        json!({"title":"重复","nodes":["a","b"],"edges":[{"from":1,"to":2}]}),
        &mut proposals,
    ));
}
