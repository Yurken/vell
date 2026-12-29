//! File associations are not drag events. Keep these tickets separate from the
//! FS scope and drag slot, including when the webview is starting or locked.
use super::{archive, source, TTL};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const WAIT: Duration = Duration::from_secs(10 * 60);
const CAPACITY: usize = 4;
const INVALID: &str = "请打开单个本机 .vell 文件。";
const FAILED: &str = "无法打开备份，请检查文件后重试。";
const FULL: &str = "待打开的备份已达上限，请处理后重试。";
const EXPIRED: &str = "打开请求已过期，请重新打开备份。";

struct Entry {
    path: PathBuf,
    source: source::Source,
    delivered: bool,
    expires: Instant,
}

#[derive(Default)]
struct Queue {
    entries: VecDeque<Entry>,
    notice: Option<&'static str>,
}

impl Queue {
    fn prune(&mut self) {
        let now = Instant::now();
        let count = self.entries.len();
        self.entries.retain(|entry| entry.expires > now);
        if self.entries.len() != count {
            self.notice.get_or_insert(EXPIRED);
        }
    }
}

#[derive(Default)]
pub(super) struct Opens(Arc<Mutex<Queue>>);

fn local_archive(path: &Path) -> bool {
    path.is_absolute()
        && archive::matches(path)
        && path
            .to_str()
            .is_some_and(|s| !s.chars().any(char::is_control))
}

impl Opens {
    // Only platform callbacks supply paths. No webview command can enqueue one.
    pub(super) fn record(&self, request: Result<PathBuf, &'static str>) {
        let Ok(mut queue) = self.0.lock() else { return };
        queue.prune();
        let path = match request {
            Ok(path) if local_archive(&path) => path,
            _ => {
                queue.notice = Some(INVALID);
                return;
            }
        };
        if queue.entries.iter().any(|e| e.path == path) {
            return;
        }
        if queue.entries.len() >= CAPACITY {
            queue.notice = Some(FULL);
            return;
        }
        let Ok(source) = source::capture_open(&path) else {
            queue.notice = Some(FAILED);
            return;
        };
        queue.entries.push_back(Entry {
            path,
            source,
            delivered: false,
            expires: Instant::now() + WAIT,
        });
        self.cleanup(WAIT);
    }

    // The webview gets only one chance to learn the path. Preview consumes its
    // ticket separately, so another native event cannot displace a delivered one.
    pub(super) fn take(&self) -> Result<Option<String>, String> {
        let mut queue = self.0.lock().map_err(|_| FAILED)?;
        queue.prune();
        if let Some(entry) = queue.entries.iter_mut().find(|entry| !entry.delivered) {
            entry.delivered = true;
            entry.expires = Instant::now() + TTL;
            self.cleanup(TTL);
            return Ok(Some(entry.path.to_str().ok_or(FAILED)?.to_owned()));
        }
        if let Some(message) = queue.notice.take() {
            return Err(message.into());
        }
        Ok(None)
    }

    pub(super) fn claim(&self, path: &Path) -> Option<source::Source> {
        let mut queue = self.0.lock().ok()?;
        queue.prune();
        let at = queue
            .entries
            .iter()
            .position(|entry| entry.delivered && entry.path.as_os_str() == path.as_os_str())?;
        Some(queue.entries.remove(at)?.source)
    }

    fn cleanup(&self, delay: Duration) {
        let weak = Arc::downgrade(&self.0);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(delay).await;
            if let Some(state) = weak.upgrade() {
                if let Ok(mut queue) = state.lock() {
                    queue.prune();
                }
            }
        });
    }
}

#[cfg(any(windows, test))]
pub(super) fn from_args(args: &[std::ffi::OsString]) -> Option<Result<PathBuf, &'static str>> {
    match args {
        [] | [_] => None,
        [_, path] => Some(Ok(PathBuf::from(path))),
        _ => Some(Err(INVALID)),
    }
}

#[cfg(any(target_os = "macos", test))]
pub(super) fn from_urls(urls: &[tauri::Url]) -> Result<PathBuf, &'static str> {
    let [url] = urls else { return Err(INVALID) };
    if url.scheme() != "file"
        || url.host().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path().starts_with("//")
        || url
            .path()
            .as_bytes()
            .windows(3)
            .any(|part| part.eq_ignore_ascii_case(b"%2f") || part.eq_ignore_ascii_case(b"%5c"))
    {
        return Err(INVALID);
    }
    url.to_file_path().map_err(|_| INVALID)
}

#[cfg(target_os = "macos")]
pub(super) fn opened<R: tauri::Runtime>(app: &tauri::AppHandle<R>, urls: &[tauri::Url]) {
    use tauri::{Emitter, Manager};
    app.state::<Opens>().record(from_urls(urls));
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = app.emit_to("main", "vell-open-archive", ());
    }
}

#[cfg(test)]
#[path = "drop_open_queue_tests.rs"]
mod tests;
