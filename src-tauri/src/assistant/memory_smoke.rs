//! Opt in with VELL_CODEX_SMOKE=memory, memory-recall, memory-triggers, memory-sources,
//! memory-review, memory-locate, memory-turn, memory-conflicts, memory-workflow, memory-wiki, memory-wiki-search,
//! search-details or search-evidence.
//! Only synthetic data from the test store may pass through this bridge.
//! No folders, external MCP or user files.
use super::*;
use crate::assistant::{start_assistant, workspace::assistant_workspace_reply};
use std::process::Stdio;
use tokio::process::Command;

#[tokio::test]
#[ignore = "requires a specific VELL_CODEX_SMOKE suite and a local Codex login"]
async fn installed_codex_memory() {
    let suite = std::env::var("VELL_CODEX_SMOKE").unwrap_or_default();
    let expected = match suite.as_str() {
        "memory" => 5,
        "memory-recall" | "search-evidence" => 6,
        "memory-triggers" | "search-details" => 4,
        "memory-sources" | "memory-review" | "memory-locate" | "memory-conflicts"
        | "memory-workflow" | "memory-turn" => 3,
        "memory-wiki" => 2,
        "memory-wiki-search" => 1,
        _ => return,
    };
    let dir = tempfile::tempdir().unwrap();
    let app = desktop(&dir).await;
    let mut fixture = Command::new("node")
        .current_dir(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".."))
        .arg("scripts/test-memory-model.mjs")
        .arg(suite)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let mut send = fixture.stdin.take().unwrap();
    let mut incoming = BufReader::new(fixture.stdout.take().unwrap()).lines();
    let mut tested = 0;
    while let Some(line) = incoming.next_line().await.unwrap() {
        let case: Value = serde_json::from_str(&line).unwrap();
        let request = json!({
            "v":1, "type":"start", "projectId":"fixture", "sessionId":"test",
            "taskId":"smoke", "attempt":1, "provider":"codex", "model":"default",
            "baseUrl":"codex://cli", "offline":false, "apiKey":"",
            "workspace":{}, "actionTools":true, "prompt":case["prompt"],
        });
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let channel = Channel::new(move |body| {
            tx.send(body.deserialize().unwrap()).unwrap();
            Ok(())
        });
        let turn = start_assistant(app.state(), app.state(), app.state(), request, channel);
        let bridge = async {
            let mut answer = String::new();
            while let Some(event) = rx.recv().await {
                match event["type"].as_str().unwrap() {
                    "workspace_call" => {
                        send.write_all(format!("{event}\n").as_bytes())
                            .await
                            .unwrap();
                        let reply = incoming.next_line().await.unwrap().unwrap();
                        let data: Value = serde_json::from_str(&reply).unwrap();
                        assistant_workspace_reply(
                            app.state(),
                            "smoke".into(),
                            event["id"].as_str().unwrap().into(),
                            data["ok"] == true,
                            data["result"].clone(),
                        )
                        .await
                        .unwrap();
                    }
                    "error" => panic!("{}", event["message"]),
                    "delta" => answer.push_str(event["text"].as_str().unwrap()),
                    "done" => {
                        assert!(!answer.trim().is_empty());
                        let done = json!({"type":"done","answer":answer});
                        send.write_all(format!("{done}\n").as_bytes())
                            .await
                            .unwrap();
                        return true;
                    }
                    _ => {}
                }
            }
            false
        };
        let (result, done) = tokio::join!(turn, bridge);
        result.unwrap();
        assert!(done);
        tested += 1;
    }
    assert!(fixture.wait().await.unwrap().success());
    assert_eq!(tested, expected);
}
