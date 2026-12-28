//! Optional UI privacy lock. We never receive credentials, persist grants, or
//! treat device support or a prior screen unlock as a successful verification.
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, LazyLock},
    time::{Duration, Instant},
};
use tauri::{Runtime, Window};
use tokio::sync::{oneshot, Semaphore};

#[cfg(target_os = "macos")]
#[path = "presence_macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "presence_windows.rs"]
mod platform;
#[cfg(test)]
#[path = "presence_tests.rs"]
mod tests;

const PREFLIGHT: Duration = Duration::from_secs(8);
const VERIFY: Duration = Duration::from_secs(90);
static GATE: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(1)));
// A read-only settings refresh must never consume the user's verification slot.
static PROBES: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(2)));

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Available,
    Unsupported,
    NotConfigured,
    #[cfg_attr(not(windows), allow(dead_code))] // Windows can report an explicit policy denial.
    Disabled,
    Busy,
    Unavailable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Purpose {
    Enable,
    Unlock,
    Disable,
}
impl Purpose {
    fn reason(self) -> &'static str {
        match self {
            Self::Enable => "启用 Vell 应用锁",
            Self::Unlock => "解锁 Vell 工作区",
            Self::Disable => "关闭 Vell 应用锁",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Outcome {
    Status(Status),
    Verified,
    Cancelled,
    Rejected,
    Timeout,
    Inactive,
}
impl Outcome {
    fn status(self) -> Status {
        match self {
            Self::Status(value) => value,
            _ => Status::Unavailable,
        }
    }
    fn verification(self) -> Result<bool, String> {
        Err(match self {
            Self::Verified => return Ok(true),
            Self::Cancelled => return Ok(false),
            Self::Timeout => "系统验证已超时，请重试。",
            Self::Inactive => "请在 Vell 主窗口中重试。",
            Self::Status(Status::NotConfigured) => "请先在系统设置中配置本机身份验证。",
            Self::Status(Status::Disabled) => "系统策略已停用本机身份验证。",
            Self::Status(Status::Unsupported) => "当前系统不支持应用锁所需的身份验证。",
            Self::Status(Status::Busy) => "系统正在验证身份，请稍后重试。",
            Self::Status(Status::Unavailable) => "系统身份验证暂不可用，请稍后重试。",
            Self::Rejected | Self::Status(Status::Available) => "未通过系统身份验证，请重试。",
        }
        .into())
    }
}

// The preflight path has no way to supply a prompt reason. Recheck focus after
// preflight as checking availability itself can take time.
fn decide(
    status: Status,
    purpose: Option<Purpose>,
    deadline: Instant,
    foreground: impl FnOnce() -> bool,
    prompt: impl FnOnce(Purpose, Instant) -> Outcome,
) -> Outcome {
    let Some(purpose) = purpose else {
        return Outcome::Status(status);
    };
    if status != Status::Available {
        return Outcome::Status(status);
    }
    if !foreground() {
        return Outcome::Inactive;
    }
    if Instant::now() >= deadline {
        return Outcome::Timeout;
    }
    let result = prompt(purpose, deadline);
    if Instant::now() >= deadline {
        Outcome::Timeout
    } else {
        result
    }
}

async fn run(
    gate: Arc<Semaphore>,
    limit: Duration,
    work: impl FnOnce(Instant, &oneshot::Sender<Outcome>) -> Outcome + Send + 'static,
) -> Outcome {
    let Ok(permit) = gate.try_acquire_owned() else {
        return Outcome::Status(Status::Busy);
    };
    let (tx, rx) = oneshot::channel();
    let deadline = Instant::now() + limit;
    // Keep the OS context, its callback, and its bounded wait on a dedicated
    // worker. Neither the UI thread nor the async runtime waits synchronously.
    let worker = std::thread::Builder::new()
        .name("vell-presence".into())
        .spawn(move || {
            let result = work(deadline, &tx);
            drop(permit);
            let _ = tx.send(result);
        });
    if worker.is_err() {
        return Outcome::Status(Status::Unavailable);
    }
    match tokio::time::timeout_at(deadline.into(), rx).await {
        Ok(Ok(result)) if Instant::now() < deadline => result,
        Ok(Err(_)) => Outcome::Status(Status::Unavailable),
        _ => Outcome::Timeout,
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    use super::*;
    pub(super) fn request<R: Runtime>(
        _: &Window<R>,
        _: Option<Purpose>,
        _: Instant,
        _: impl FnOnce() -> bool,
    ) -> Outcome {
        Outcome::Status(Status::Unsupported)
    }
}

async fn request<R: Runtime>(window: Window<R>, purpose: Option<Purpose>) -> Outcome {
    if window.label() != "main" {
        return Outcome::Status(Status::Unsupported);
    }
    let (gate, limit) = if purpose.is_some() {
        (GATE.clone(), VERIFY)
    } else {
        (PROBES.clone(), PREFLIGHT)
    };
    run(gate, limit, move |deadline, reply| {
        platform::request(&window, purpose, deadline, || {
            matches!(window.is_visible(), Ok(true))
                && matches!(window.is_minimized(), Ok(false))
                && matches!(window.is_focused(), Ok(true))
                && !reply.is_closed()
        })
    })
    .await
}

#[tauri::command]
pub async fn presence_status<R: Runtime>(window: Window<R>) -> Status {
    request(window, None).await.status()
}
#[tauri::command]
pub async fn verify_presence<R: Runtime>(
    window: Window<R>,
    purpose: Purpose,
) -> Result<bool, String> {
    request(window, Some(purpose)).await.verification()
}
