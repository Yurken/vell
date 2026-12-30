//! The interactive panel uses Codex's own persisted threads, execution tools and
//! approval protocol. No executable, shell input, path or JSON-RPC method from JS.
use super::{
    codex::{Rpc, Session},
    codex_process,
    native::request::codex_model,
};
use crate::{
    experiment::{code_workspace, LocalDirectory},
    storage::Storage,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::Path, sync::Mutex, time::Duration};
use tauri::{ipc::Channel, State};
use tokio::{
    sync::{mpsc, oneshot},
    time::timeout,
};
use uuid::Uuid;

#[path = "coding_canvas.rs"]
mod canvas;
#[path = "coding_items.rs"]
mod items;

const CLOSED: &str = "Codex 任务已结束。";
const LOCKED: &str = "请先解锁 Vell。";
const WRONG: &str = "此会话不属于当前代码目录。";
const TIMEOUT: &str = "等待 Codex 响应超时，请检查登录状态和网络。";
const POLICY: &str = "Codex 返回的目录或权限与所选范围不符，请检查本机配置。";
const WAIT: Duration = Duration::from_secs(40);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Request {
    List {
        cursor: Option<String>,
    },
    Read {
        thread: String,
    },
    Archive {
        thread: String,
    },
    Send {
        task: String,
        thread: Option<String>,
        prompt: String,
        #[serde(default)]
        images: Vec<String>,
        model: Option<String>,
        effort: Option<String>,
        #[serde(rename = "readOnly")]
        read_only: bool,
        #[serde(rename = "canvasTools", default)]
        canvas_tools: Option<canvas::Schemas>,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Control {
    Stop,
    Canvas {
        key: String,
        ok: bool,
        result: Value,
    },
    Decide {
        key: String,
        allow: bool,
        answers: Option<Vec<String>>,
    },
}
struct Decision {
    key: String,
    allow: bool,
    answers: Option<Vec<String>>,
    canvas: Option<Value>,
}
struct Task {
    id: String,
    project: String,
    binding: String,
    // Dropping the sole sender cancels startup, streaming and approvals alike.
    _cancel: oneshot::Sender<()>,
    decisions: mpsc::Sender<Decision>,
}
#[derive(Default)]
struct Inner {
    unlocked: bool,
    revision: u64,
    active: Option<Task>,
}
#[derive(Default)]
pub(crate) struct CodingState(Mutex<Inner>);

impl CodingState {
    pub fn set_locked(&self, locked: bool) {
        if let Ok(mut state) = self.0.lock() {
            state.unlocked = !locked;
            if locked {
                state.revision += 1;
                state.active = None;
            }
        }
    }
    pub fn revoke(&self, binding: &str) {
        if let Ok(mut state) = self.0.lock() {
            state.revision += 1;
            if state.active.as_ref().is_some_and(|t| t.binding == binding) {
                state.active = None;
            }
        }
    }
    fn revision(&self) -> Result<u64, String> {
        let state = self.0.lock().map_err(|_| CLOSED)?;
        if !state.unlocked {
            return Err(LOCKED.into());
        }
        Ok(state.revision)
    }
    fn register(
        &self,
        revision: u64,
        id: &str,
        project: &str,
        binding: &str,
    ) -> Result<Controls, String> {
        let mut state = self.0.lock().map_err(|_| CLOSED)?;
        if !state.unlocked || state.revision != revision || !valid_id(id) {
            return Err(CLOSED.into());
        }
        if state.active.is_some() {
            return Err("已有 Codex 任务正在执行。".into());
        }
        let (tx, cancel) = oneshot::channel();
        let (decisions, answers) = mpsc::channel(1);
        state.active = Some(Task {
            id: id.into(),
            project: project.into(),
            binding: binding.into(),
            _cancel: tx,
            decisions,
        });
        Ok(Controls { cancel, answers })
    }
    fn control(
        &self,
        project: &str,
        binding: &str,
        id: &str,
        input: Control,
    ) -> Result<(), String> {
        let mut state = self.0.lock().map_err(|_| CLOSED)?;
        let task = state
            .active
            .as_ref()
            .filter(|t| t.id == id && t.project == project && t.binding == binding)
            .ok_or(CLOSED)?;
        match input {
            Control::Stop => state.active = None,
            Control::Canvas { key, ok, result } => {
                if !valid_id(&key) || !result.is_object() || result.to_string().len() > 256 * 1024 {
                    return Err(CLOSED.into());
                }
                task.decisions
                    .try_send(Decision {
                        key,
                        allow: ok,
                        answers: None,
                        canvas: Some(result),
                    })
                    .map_err(|_| CLOSED)?;
            }
            Control::Decide {
                key,
                allow,
                answers,
            } => task
                .decisions
                .try_send(Decision {
                    key,
                    allow,
                    answers,
                    canvas: None,
                })
                .map_err(|_| CLOSED)?,
        }
        Ok(())
    }
}
struct Controls {
    cancel: oneshot::Receiver<()>,
    answers: mpsc::Receiver<Decision>,
}
fn valid_id(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|u| u.to_string() == id)
}
fn same_dir(path: &Value, root: &Path) -> bool {
    path.as_str().is_some_and(|s| {
        let p = Path::new(s);
        if p == root {
            return true;
        }
        #[cfg(windows)]
        if p.is_absolute() && !s.starts_with(r"\\") {
            return p.canonicalize().is_ok_and(|d| d == root);
        }
        false
    })
}
fn checked<'a>(thread: &'a Value, root: &Path) -> Result<&'a str, String> {
    thread["id"]
        .as_str()
        .filter(|id| valid_id(id) && same_dir(&thread["cwd"], root))
        .ok_or_else(|| WRONG.into())
}

async fn existing(rpc: &mut Rpc, root: &Path, id: &str, turns: bool) -> Result<Value, String> {
    if !valid_id(id) {
        return Err(WRONG.into());
    }
    let result = rpc
        .call("thread/read", json!({"threadId":id,"includeTurns":turns}))
        .await?;
    if checked(&result["thread"], root)? != id {
        return Err(WRONG.into());
    }
    Ok(result)
}

async fn history(rpc: &mut Rpc, root: &Path, request: &Request) -> Result<Value, String> {
    rpc.initialize().await?;
    match request {
        Request::List { cursor } => {
            if cursor.as_ref().is_some_and(|s| s.len() > 4096) {
                return Err(WRONG.into());
            }
            let filter = json!({
                "cwd":root, "limit":50, "cursor":cursor, "archived":false,
                "sortKey":"updated_at", "currentAccountOnly":true,
                "sourceKinds":["cli","vscode","appServer"]
            });
            let page = rpc.call("thread/list", filter).await?;
            let threads = page["data"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|t| {
                    let id = checked(t, root).ok()?;
                    let title = t["name"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .or_else(|| t["preview"].as_str())
                        .unwrap_or_default()
                        .chars()
                        .take(160)
                        .collect::<String>();
                    Some(json!({"id":id, "title":title, "updated":t["updatedAt"]}))
                })
                .collect::<Vec<_>>();
            let mut models = vec![];
            if cursor.is_none() {
                if let Ok(Ok(reply)) = timeout(
                    Duration::from_secs(6),
                    rpc.call("model/list", json!({"limit":100})),
                )
                .await
                {
                    for m in reply["data"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|m| m["hidden"] != true)
                    {
                        if let Some(id) = m["id"].as_str().filter(|s| codex_model(s)) {
                            let efforts = m["supportedReasoningEfforts"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(|e| e["reasoningEffort"].as_str())
                                .collect::<Vec<_>>();
                            models.push(json!({"id":id,"name":m["displayName"],"efforts":efforts}));
                        }
                    }
                }
            }
            Ok(json!({"threads":threads,"cursor":page["nextCursor"],"models":models}))
        }
        Request::Read { thread } => {
            let reply = existing(rpc, root, thread, true).await?;
            let items = reply["thread"]["turns"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|turn| turn["items"].as_array().into_iter().flatten())
                .filter_map(|item| items::display(item, true))
                .collect::<Vec<_>>();
            Ok(json!({"items":items}))
        }
        Request::Archive { thread } => {
            existing(rpc, root, thread, false).await?;
            rpc.call("thread/archive", json!({"threadId":thread}))
                .await?;
            Ok(Value::Null)
        }
        Request::Send { .. } => Err(CLOSED.into()),
    }
}

fn check_policy(reply: &Value, root: &Path, read_only: bool) -> Result<(), String> {
    let sandbox = &reply["sandbox"];
    if !same_dir(&reply["cwd"], root)
        || reply["approvalPolicy"] != "on-request"
        || reply["approvalsReviewer"] != "user"
        || sandbox["type"]
            != if read_only {
                "readOnly"
            } else {
                "workspaceWrite"
            }
        || sandbox["networkAccess"] != false
        || sandbox["writableRoots"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|p| !same_dir(p, root))
        || reply["runtimeWorkspaceRoots"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|p| !same_dir(p, root))
    {
        return Err(POLICY.into());
    }
    Ok(())
}

type Emit<'a> = &'a (dyn Fn(Value) -> Result<(), String> + Sync);
async fn start(
    rpc: &mut Rpc,
    dir: &LocalDirectory,
    request: &Request,
    emit: Emit<'_>,
) -> Result<(String, String, Vec<tempfile::TempPath>), String> {
    let Request::Send {
        thread,
        prompt,
        images,
        read_only,
        canvas_tools,
        model,
        effort,
        ..
    } = request
    else {
        return Err(CLOSED.into());
    };
    if prompt.trim().is_empty()
        || prompt.len() > 512 * 1024
        || model.as_ref().is_some_and(|s| !codex_model(s))
        || effort.as_deref().is_some_and(|s| {
            s.is_empty() || s.len() > 32 || !s.bytes().all(|b| b.is_ascii_lowercase())
        })
    {
        return Err("请检查输入长度、模型和推理强度。".into());
    }
    let files = super::chat_images::local_files(images).await?;
    rpc.initialize().await?;
    let root = &dir.path;
    let mut params = json!({"cwd":root,"approvalPolicy":"on-request","approvalsReviewer":"user",
        "sandbox":if *read_only{"read-only"}else{"workspace-write"},
        "config":{"sandbox_workspace_write.network_access":false,"sandbox_workspace_write.writable_roots":[]}});
    if let Some(model) = model {
        params["model"] = json!(model)
    }
    canvas::configure(
        &mut params,
        canvas_tools.as_ref(),
        *read_only,
        thread.is_some(),
    )?;
    let method = if let Some(id) = thread {
        existing(rpc, root, id, false).await?;
        params["threadId"] = json!(id);
        "thread/resume"
    } else {
        "thread/start"
    };
    let reply = rpc.call(method, params).await?;
    check_policy(&reply, root, *read_only)?;
    let id = checked(&reply["thread"], root)?;
    if thread.as_ref().is_some_and(|t| t != id) {
        return Err(WRONG.into());
    }
    dir.verify()?;
    let mut input = json!({"threadId":id});
    input["input"] = Value::Array(super::codex::input(prompt, None, &files));
    if let Some(effort) = effort {
        input["effort"] = json!(effort)
    }
    let started = rpc.call("turn/start", input).await?;
    let turn = started["turn"]["id"].as_str().ok_or(CLOSED)?;
    emit(json!({"type":"thread","id":id,"model":reply["model"]}))?;
    Ok((id.into(), turn.into(), files))
}

async fn run(
    rpc: &mut Rpc,
    dir: &LocalDirectory,
    request: &Request,
    mut controls: Controls,
    emit: Emit<'_>,
) -> Result<Value, String> {
    let cancelled = Ok(json!({"cancelled":true}));
    // Codex may open localImage paths after it acknowledges turn/start.
    let (thread, turn, _files) = tokio::select! {
        biased;
        _ = &mut controls.cancel => return cancelled,
        res = timeout(WAIT, start(rpc, dir, request, emit)) => res.map_err(|_| TIMEOUT)??,
    };
    let writable = matches!(
        request,
        Request::Send {
            read_only: false,
            ..
        }
    );
    let result = tokio::select! {
        biased;
        _ = &mut controls.cancel => cancelled,
        res = items::receive(rpc, dir, (&thread, &turn), writable, matches!(request, Request::Send {canvas_tools:Some(_), ..}), &mut controls.answers, emit) => res,
    };
    // While an approval is on screen both channels close on cancellation.
    // The decision receiver may wake up before the cancellation branch.
    let result = if controls.answers.is_closed() {
        Ok(json!({"cancelled":true}))
    } else {
        result
    };
    if result.as_ref().is_err() || result.as_ref().is_ok_and(|v| v["cancelled"] == true) {
        let _ = timeout(
            Duration::from_secs(2),
            rpc.call("turn/interrupt", json!({"threadId":thread,"turnId":turn})),
        )
        .await;
    }
    result
}

#[tauri::command]
pub(crate) async fn codex_chat(
    storage: State<'_, Storage>,
    state: State<'_, CodingState>,
    project_id: String,
    binding: String,
    request: Request,
    events: Channel<Value>,
) -> Result<Value, String> {
    let revision = state.revision()?;
    let locate =
        || codex_process::locate().ok_or("未找到 Codex CLI。请安装后在终端运行 codex login。");
    if let Request::Send { task, .. } = &request {
        let controls = state.register(revision, task, &project_id, &binding)?;
        let result = async {
            let dir = code_workspace(&storage, &project_id, &binding).await?;
            if state.revision()? != revision {
                return Err(CLOSED.into());
            }
            let mut command = codex_process::coding_command(&locate()?, &dir.path)?;
            let mut child = command
                .spawn()
                .map_err(|_| "无法启动 Codex CLI，请检查本机安装。")?;
            let mut rpc = Rpc::new(
                child.stdin.take().ok_or(CLOSED)?,
                child.stdout.take().ok_or(CLOSED)?,
            );
            run(&mut rpc, &dir, &request, controls, &|value| {
                events.send(value).map_err(|_| CLOSED.to_string())
            })
            .await
        }
        .await;
        let _ = state.control(&project_id, &binding, task, Control::Stop);
        result
    } else {
        let dir = code_workspace(&storage, &project_id, &binding).await?;
        if state.revision()? != revision {
            return Err(CLOSED.into());
        }
        let mut session = Session::start(&locate()?)?;
        let result = timeout(WAIT, history(&mut session.rpc, &dir.path, &request))
            .await
            .map_err(|_| TIMEOUT)??;
        if state.revision()? != revision {
            return Err(CLOSED.into());
        }
        dir.verify()?;
        Ok(result)
    }
}

#[tauri::command]
pub(crate) fn codex_control(
    state: State<'_, CodingState>,
    project_id: String,
    binding: String,
    task: String,
    input: Control,
) -> Result<(), String> {
    state.control(&project_id, &binding, &task, input)
}
#[cfg(test)]
#[path = "coding_tests.rs"]
mod tests;
