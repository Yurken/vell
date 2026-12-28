//! A hotkey creates one short-lived request. No selected text is saved in app
//! state. Any later action, lock or preference change retires that request.
use super::{raise, reveal, status, Action};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindow};
use tokio::sync::oneshot;

#[cfg(target_os = "macos")]
#[path = "desktop_selection_macos.rs"]
mod platform;

#[cfg(windows)]
#[path = "desktop_selection_windows.rs"]
mod platform;

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::*;
    pub(super) fn foreground() -> Option<Front> {
        None
    }
    pub(super) fn read(_: Front, _: impl Fn() -> bool) -> Option<String> {
        None
    }
}

const LIMIT: usize = 8192;
const TIMEOUT: Duration = Duration::from_millis(450);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Front {
    pid: u32,
    window: usize,
}

#[derive(Default)]
struct Setting {
    change: u64,
    enabled: bool,
}

#[derive(Default)]
pub(super) struct Gate {
    setting: Mutex<Setting>,
    down: AtomicBool,
    busy: AtomicBool,
    sequence: AtomicU64,
}

impl Gate {
    pub(super) fn cancel(&self) {
        self.sequence.fetch_add(1, SeqCst);
    }

    // Revoke immediately. A pending registration that finishes after a later
    // opt-out must never turn access back on, even if unregistering fails.
    pub(super) fn suspend(&self) -> Option<u64> {
        self.cancel();
        let mut setting = self.setting.lock().ok()?;
        setting.enabled = false;
        setting.change = setting.change.wrapping_add(1);
        self.cancel();
        Some(setting.change)
    }

    pub(super) fn configure(&self, change: Option<u64>, enabled: bool) {
        if let Ok(mut setting) = self.setting.lock() {
            if change == Some(setting.change) {
                setting.enabled = enabled;
                self.cancel();
            }
        }
    }

    pub(super) fn pressed(&self, down: bool) -> bool {
        !self.down.swap(down, SeqCst) && down
    }

    pub(super) fn begin(self: &Arc<Self>) -> Intent {
        Intent {
            gate: self.clone(),
            sequence: self.sequence.fetch_add(1, SeqCst).wrapping_add(1),
            opted_in: self.setting.lock().is_ok_and(|s| s.enabled),
            deadline: Instant::now() + TIMEOUT,
        }
    }
}

struct Lease(Arc<Gate>);
impl Drop for Lease {
    fn drop(&mut self) {
        self.0.busy.store(false, SeqCst);
    }
}

#[derive(Clone)]
pub(super) struct Intent {
    gate: Arc<Gate>,
    sequence: u64,
    opted_in: bool,
    deadline: Instant,
}

impl Intent {
    fn current(&self) -> bool {
        self.sequence == self.gate.sequence.load(SeqCst)
    }

    fn may_read(&self) -> bool {
        self.opted_in && self.current() && Instant::now() < self.deadline
    }

    async fn request(
        &self,
        read: impl FnOnce(&Intent) -> Option<String> + Send + 'static,
    ) -> Option<String> {
        if !self.may_read() || self.gate.busy.swap(true, SeqCst) {
            return None;
        }
        let lease = Lease(self.gate.clone());
        let intent = self.clone();
        let (sender, receiver) = oneshot::channel();
        // An unresponsive provider must not stall the tray, runtime shutdown,
        // or create unbounded work. A timed-out worker keeps the sole lease.
        std::thread::Builder::new()
            .name("vell-selection".into())
            .spawn(move || {
                let _lease = lease;
                if intent.may_read() {
                    let value = read(&intent);
                    if intent.may_read() {
                        let _ = sender.send(value);
                    }
                }
            })
            .ok()?;
        let result = tokio::time::timeout_at(self.deadline.into(), receiver)
            .await
            .ok()?
            .ok()??;
        (self.may_read() && allowed(&result)).then_some(result)
    }
}

fn allowed(text: &str) -> bool {
    !text.trim().is_empty()
        && text.encode_utf16().count() <= LIMIT
        && !text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
}

#[derive(Debug, PartialEq, Eq)]
enum Route {
    Reader,
    External(Front),
    Blank,
}

fn route(focused: Option<bool>, front: Option<Front>, enabled: bool) -> Route {
    match (focused, front) {
        (Some(true), Some(app)) if app.pid == std::process::id() => Route::Reader,
        (Some(false), Some(app)) if enabled && app.pid != 0 && app.pid != std::process::id() => {
            Route::External(app)
        }
        _ => Route::Blank,
    }
}

pub(super) fn shortcut<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>, intent: Intent) {
    let focus = window.is_focused().ok();
    let front = if focus == Some(true) || intent.may_read() {
        platform::foreground()
    } else {
        None
    };
    let route = route(focus, front, intent.may_read());
    activate(app, window, intent, route);
}

fn activate<R: Runtime>(
    app: &AppHandle<R>,
    window: &WebviewWindow<R>,
    intent: Intent,
    route: Route,
) {
    if !intent.current() || status(app).resolve(Action::Shortcut) != Some(Action::Capture) {
        return;
    }
    if Instant::now() >= intent.deadline {
        return reveal(window, Action::Capture);
    }
    let target = match route {
        Route::Reader => {
            let _ = window.emit_to("main", "vell-reader-capture", ());
            return;
        }
        Route::Blank => return reveal(window, Action::Capture),
        Route::External(target) => target,
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let value = intent
            .request(move |request| {
                platform::read(target, || {
                    request.may_read() && platform::foreground() == Some(target)
                })
            })
            .await;
        let owner = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(window) = owner.get_webview_window("main") else {
                return;
            };
            if !intent.current()
                || status(&owner).resolve(Action::Shortcut) != Some(Action::Capture)
            {
                return;
            }
            // Validate the original foreground before asking Vell for focus.
            let text = value.filter(|_| {
                intent.may_read()
                    && window.is_focused().ok() == Some(false)
                    && platform::foreground() == Some(target)
            });
            deliver(&window, &intent, text);
        });
    });
}

fn deliver<R: Runtime>(window: &WebviewWindow<R>, intent: &Intent, text: Option<String>) {
    let ready = || {
        intent.current()
            && status(window.app_handle()).resolve(Action::Shortcut) == Some(Action::Capture)
    };
    if !ready() {
        return;
    }
    raise(window);
    if ready() {
        let text = text.filter(|_| intent.may_read()).unwrap_or_default();
        let _ = window.emit_to("main", "vell-quick-capture", text);
    }
}

#[cfg(test)]
#[path = "desktop_selection_tests.rs"]
mod tests;
