//! Development-only adapter for running the original DSH fixtures against the
//! native engine. Reads one synthetic, offline task. Never linked into Vell.
mod chat_images {
    #[derive(Default)]
    pub struct Images {
        pub inline: Vec<String>,
        pub tokens: usize,
    }
    impl Images {
        pub fn is_empty(&self) -> bool {
            self.inline.is_empty()
        }
    }
}
#[path = "../src/assistant/native.rs"]
mod native;
use serde_json::{json, Value};
use std::io::{self, BufRead};

#[tokio::main(flavor = "current_thread")]
async fn main() {
    println!("{}", json!({"v":1,"type":"ready","tools":native::NAMES}));
    let (tx, mut rx) = tokio::sync::mpsc::channel(4);
    std::thread::spawn(move || {
        for input in io::stdin().lock().lines().map_while(Result::ok) {
            if let Ok(frame) = serde_json::from_str::<Value>(&input) {
                if tx.blocking_send(frame).is_err() {
                    return;
                }
            }
        }
    });
    let Some(input) = rx.recv().await else { return };
    if input["offline"] != true || input.get("credentialToken").is_some() {
        return;
    }
    let mut id = json!({"v":1,"seq":1,"projectId":input["projectId"],"sessionId":input["sessionId"],
        "taskId":input["taskId"],"attempt":input["attempt"]});
    let task = match native::prepare(input) {
        Ok(t) => t,
        Err(e) => {
            id["type"] = json!("error");
            id["message"] = json!(e);
            println!("{id}");
            return;
        }
    };
    let seq = std::cell::Cell::new(0u64);
    let execution = native::execute(&task, |event| {
        seq.set(event["seq"].as_u64().unwrap());
        println!("{event}");
        Ok(())
    });
    tokio::pin!(execution);
    loop {
        tokio::select! {
            result=&mut execution=>{result.unwrap();return;}
            other=rx.recv()=>{
                let Some(cancel)=other else{return};
                if cancel["type"]=="cancel" && ["v","projectId","sessionId","taskId","attempt"].iter().all(|k|cancel[k]==id[k]){
                    id["seq"]=json!(seq.get()+1);
                    id["type"]=json!("cancelled");
                    println!("{id}");
                    return;
                }
            }
        }
    }
}
