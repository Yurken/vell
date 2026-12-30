//! Tauri owns cancellation and local credentials. The task itself is fully native.
use crate::mcp_client::ClientState;
use serde_json::Value;
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, State};
use tokio::{sync::oneshot, time::timeout};

#[path = "assistant/chat_images.rs"]
mod chat_images;
#[path = "assistant/codex.rs"]
mod codex;
#[path = "assistant/codex_process.rs"]
mod codex_process;
#[path = "assistant/coding.rs"]
pub(crate) mod coding;
#[path = "assistant/figure.rs"]
mod figure;
#[path = "assistant/folder.rs"]
pub(crate) mod folder;
#[cfg(test)]
#[path = "assistant_integration.rs"]
mod integration;
#[path = "assistant/native.rs"]
mod native;
#[path = "assistant/workspace.rs"]
pub(crate) mod workspace;

struct Active {
    id: String,
    stop: Option<oneshot::Sender<()>>,
    reads: workspace::Reads,
}
#[derive(Default)]
pub struct AssistantState(Mutex<Option<Active>>);

struct Lease<'a>(&'a Mutex<Option<Active>>);
impl Drop for Lease<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.0.lock() {
            *active = None;
        }
    }
}
impl AssistantState {
    fn begin(&self, id: &str) -> Result<(Lease<'_>, oneshot::Receiver<()>), String> {
        let mut active = self.0.lock().map_err(|_| "无法读取任务状态")?;
        if active.is_some() {
            return Err("请等待当前任务结束".into());
        }
        let (tx, rx) = oneshot::channel();
        *active = Some(Active {
            id: id.to_owned(),
            stop: Some(tx),
            reads: workspace::Reads::default(),
        });
        Ok((Lease(&self.0), rx))
    }
    fn cancel(&self, id: &str) -> Result<(), String> {
        let mut active = self.0.lock().map_err(|_| "无法读取任务状态")?;
        if let Some(task) = active.as_mut().filter(|task| task.id == id) {
            if let Some(stop) = task.stop.take() {
                let _ = stop.send(());
            }
        }
        Ok(())
    }
}
#[tauri::command]
pub async fn codex_status() -> Result<Value, String> {
    timeout(Duration::from_secs(25), codex::status())
        .await
        .map_err(|_| "检测 Codex 超时，请检查登录与网络连接。")?
}

#[tauri::command]
pub async fn start_assistant(
    state: State<'_, AssistantState>,
    clients: State<'_, ClientState>,
    storage: State<'_, crate::storage::Storage>,
    mut request: Value,
    on_event: Channel<Value>,
) -> Result<(), String> {
    // Keep binary input out of the text budget, credentials and tool context.
    let images = request.as_object_mut().and_then(|o| o.remove("images"));
    let mut task = native::prepare(request)?;
    let (_lease, mut receiver) =
        state.begin(task.data["taskId"].as_str().ok_or("缺少任务标识")?)?;
    if let Some(images) = images {
        tokio::select! {
            biased;
            _ = &mut receiver => return Err("任务已停止".into()),
            result = chat_images::attach(&mut task, images) => result?,
        }
    }
    workspace::attach(&mut task, &state, &storage.db)?;
    attach_tools(&mut task, clients.inner())?;
    let send = |e| on_event.send(e).map_err(|_| "窗口已关闭".to_string());
    if task.data["provider"] == "codex" {
        return codex::chat(&task, send, &mut receiver).await;
    }
    let seconds = if task.data["visualTools"] == true || native::agent(&task.data) {
        600
    } else {
        180
    };
    let execution = async {
        crate::credentials::attach_credential(&storage, &mut task.data).await?;
        native::execute(&task, send).await
    };
    tokio::select! {
        biased;
        _=&mut receiver=>Err("任务已停止".into()),
        result=timeout(Duration::from_secs(seconds),execution)=>result.unwrap_or_else(|_| Err("等待模型超时".into())),
    }
}

fn attach_tools(task: &mut native::Request, clients: &ClientState) -> Result<(), String> {
    let data = &task.data;
    if data["mcpEnabled"] != true
        || data["tools"] != true
        || !data["matrix"].is_null()
        || !data["corpus"].is_null()
    {
        return Ok(());
    }
    for grant in clients.grants(data["offline"] == true)? {
        let client = clients.clone();
        task.external.push(native::External {
            definition: grant.definition.clone(),
            begin: Box::new(move |args| {
                let pending = client.request(&grant, args)?;
                Ok(native::Pending {
                    event: pending.event.clone(),
                    response: Box::pin(pending.execute()),
                })
            }),
        });
    }
    Ok(())
}

// A figure is never added to a conversation. Share only the assistant's
// cancellation slot and the selected model's credentials.
#[tauri::command]
pub async fn start_figure_guide(
    state: State<'_, AssistantState>,
    storage: State<'_, crate::storage::Storage>,
    request: Value,
) -> Result<String, String> {
    let mut task = figure::prepare(request)?;
    let (_lease, mut receiver) =
        state.begin(task.data["taskId"].as_str().ok_or("缺少任务标识")?)?;
    let execution = async {
        task.validate_image().await?;
        if task.data["provider"] == "codex" {
            return codex::figure(&task.data, task.uri).await;
        }
        crate::credentials::attach_credential(&storage, &mut task.data).await?;
        task.execute().await
    };
    tokio::select! {
        biased;
        _ = &mut receiver => Err("任务已停止".into()),
        result = execution => result,
    }
}

#[tauri::command]
pub fn stop_assistant(state: State<'_, AssistantState>, task_id: String) -> Result<(), String> {
    state.cancel(&task_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stop_is_task_bound_and_releases_state_only_on_exit() {
        let state = AssistantState::default();
        let (lease, mut stop) = state.begin("original").unwrap();
        assert!(state.begin("parallel").is_err());
        state.cancel("other").unwrap();
        assert_eq!(stop.try_recv(), Err(oneshot::error::TryRecvError::Empty));
        state.cancel("original").unwrap();
        assert_eq!(stop.try_recv(), Ok(()));
        assert!(state.begin("early").is_err());
        drop(lease);
        assert!(state.begin("next").is_ok());
    }
}
