//! A picker or parent directory scope cannot grant a non-PDF drop. The native
//! Drop event supplies a single-use ticket, independent of the durable FS scope.
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{
    ipc::Response,
    plugin::{Builder, TauriPlugin},
    DragDropEvent, Manager, RunEvent, Runtime, Window, WindowEvent,
};

#[path = "drop_backup.rs"]
pub(crate) mod archive;
#[path = "drop_open.rs"]
mod opened;
#[path = "drop_source.rs"]
mod source;
#[cfg(test)]
#[path = "drop_file_tests.rs"]
mod tests;

const TTL: Duration = Duration::from_secs(60);
const REDROP: &str = "请重新拖入文件。";
const MAX_BATCH: usize = 12;
const CHANGED: &str = "文件已变更或无法读取，请重新拖入。";
const UNSUPPORTED: &str = "不支持此文件格式。";
const REGULAR: &str = "请直接拖入本机文件，不能使用目录或链接。";

fn limit(path: &Path) -> Result<u64, &'static str> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .ok_or(UNSUPPORTED)?;
    let mib = match ext.to_ascii_lowercase().as_str() {
        "tex" | "txt" | "md" | "markdown" | "mdown" | "csv" | "tsv" | "log" | "html" | "htm" => 2,
        "bib" | "bibtex" | "ris" | "json" => 8,
        "png" | "jpg" | "jpeg" | "webp" => 16,
        "docx" => 32,
        _ => return Err(UNSUPPORTED),
    };
    Ok(mib * 1024 * 1024)
}

struct Dropped {
    original: PathBuf,
    permitted: Option<Result<source::Source, &'static str>>,
}

struct Ticket {
    issued: Instant,
    files: Vec<Dropped>,
}

#[derive(Default)]
struct Drops(Arc<Mutex<Option<Ticket>>>);

impl Drops {
    fn record<R: Runtime>(&self, window: &Window<R>, paths: &[PathBuf]) {
        let Ok(mut pending) = self.0.lock() else {
            return;
        };
        *pending = None;
        if paths.is_empty() || paths.len() > MAX_BATCH {
            return;
        }
        let issued = Instant::now();
        let mut files = Vec::with_capacity(paths.len());
        for path in paths {
            // PDFs always use preview_pdf / import_pdf. Keep their position in
            // mixed drops so a caller cannot claim a subset as a new drop.
            let permitted = if path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
            {
                None
            } else {
                let size = if paths.len() == 1 && archive::matches(path) {
                    u64::MAX
                } else {
                    let Ok(size) = limit(path) else { return };
                    size
                };
                Some(source::capture(window, path, size))
            };
            files.push(Dropped {
                original: path.clone(),
                permitted,
            });
        }
        if files.iter().all(|file| file.permitted.is_none()) {
            return;
        }
        *pending = Some(Ticket { issued, files });
        // Neither an ignored drop nor an old timer keeps a path or app alive.
        let weak = Arc::downgrade(&self.0);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(TTL).await;
            if let Some(state) = weak.upgrade() {
                if let Ok(mut ticket) = state.lock() {
                    if ticket.as_ref().is_some_and(|item| item.issued == issued) {
                        *ticket = None;
                    }
                }
            }
        });
    }

    fn claim(&self, path: &Path) -> Result<source::Source, &'static str> {
        self.claim_from(path, None)
    }

    fn claim_from(
        &self,
        path: &Path,
        batch: Option<&[PathBuf]>,
    ) -> Result<source::Source, &'static str> {
        let mut pending = self.0.lock().map_err(|_| REDROP)?;
        let ticket = pending.as_mut().ok_or(REDROP)?;
        // Match raw path spellings, not normalized Path equality. A batch
        // must echo the entire drop, in order. Each file is single-use.
        let matches = match batch {
            Some(paths) => paths
                .iter()
                .map(|p| p.as_os_str())
                .eq(ticket.files.iter().map(|f| f.original.as_os_str())),
            None => ticket.files.len() == 1,
        };
        if !matches || ticket.issued.elapsed() >= TTL {
            return Err(REDROP);
        }
        let file = ticket
            .files
            .iter_mut()
            .find(|f| f.original.as_os_str() == path.as_os_str())
            .ok_or(REDROP)?;
        let granted = file.permitted.take().ok_or(REDROP)?;
        if ticket.files.iter().all(|f| f.permitted.is_none()) {
            *pending = None;
        }
        granted
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    // Registered immediately after tauri-plugin-fs. Runtime plugins see the drop
    // before the window listener forwards it to JS, unlike on_window_event.
    Builder::new("vell-drop")
        .setup(|app, _| {
            app.manage(Drops::default());
            app.manage(archive::Previews::default());
            let requests = opened::Opens::default();
            #[cfg(all(windows, not(test)))]
            if let Some(request) = opened::from_args(&app.env().args_os) {
                requests.record(request);
            }
            app.manage(requests);
            Ok(())
        })
        .on_event(|app, event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Opened { urls } = event {
                opened::opened(app, urls);
                return;
            }
            let RunEvent::WindowEvent {
                label,
                event: WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }),
                ..
            } = event
            else {
                return;
            };
            if label == "main" {
                if let Some(main) = app.get_webview_window("main") {
                    app.state::<Drops>().record(&main.as_ref().window(), paths);
                }
            }
        })
        .build()
}

#[tauri::command]
pub fn take_pending_backup<R: Runtime>(window: Window<R>) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("请从 Vell 主窗口打开备份。".into());
    }
    window.state::<opened::Opens>().take()
}

#[tauri::command]
pub fn revoke_backup_preview<R: Runtime>(window: Window<R>, drop_id: String) {
    if window.label() == "main" {
        archive::revoke(&window, &drop_id);
    }
}

#[tauri::command]
pub async fn read_drop_file<R: Runtime>(
    window: Window<R>,
    path: PathBuf,
    batch: Option<Vec<PathBuf>>,
) -> Result<Response, String> {
    if window.label() != "main" || archive::matches(&path) {
        return Err(REDROP.into());
    }
    let ticket = window
        .state::<Drops>()
        .claim_from(&path, batch.as_deref())?;
    let bytes = tokio::time::timeout(Duration::from_secs(20), ticket.read(&window, &path))
        .await
        .map_err(|_| "读取超时，请重新拖入本机文件。")??;
    Ok(Response::new(bytes))
}
