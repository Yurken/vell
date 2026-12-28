//! One short-lived native folder selection. No Tauri FS scope is extended:
//! the renderer receives display labels and opaque, single-use entry ids.
use super::{ImportedPdf, Storage};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Runtime, State, Window};
use tauri_plugin_dialog::DialogExt;

#[path = "pdf_folder_file.rs"]
mod file;
#[cfg(test)]
#[path = "pdf_folder_ipc_tests.rs"]
mod ipc_tests;
#[path = "pdf_folder_scan.rs"]
mod scan;
#[cfg(test)]
#[path = "pdf_folder_tests.rs"]
mod tests;
use scan::{scan, Selection, Ticket};

const TTL: Duration = Duration::from_secs(15 * 60);
const CLOSED: &str = "文件夹授权已失效，请重新选择。";
const CHANGED: &str = "文件或目录已变更，或无法读取，请重新选择。";
const PICK: &str = "请选择可读取的本地文件夹。";

#[derive(Serialize)]
struct Entry {
    id: String,
    relative: String,
    size: u64,
}

#[derive(Serialize)]
pub struct Listing {
    token: String,
    name: String,
    entries: Vec<Entry>,
    skipped: usize,
    truncated: bool,
}

struct Grant {
    root: PathBuf,
    token: String,
    issued: Instant,
    tickets: HashMap<String, Ticket>,
}

type Active = Mutex<Option<Grant>>;

#[derive(Default)]
pub struct FolderState {
    active: Arc<Active>,
    picker: tokio::sync::Mutex<()>,
    import: tokio::sync::Mutex<()>,
}

fn release(active: &Active, token: &str) {
    if let Ok(mut grant) = active.lock() {
        if grant.as_ref().is_some_and(|g| g.token == token) {
            *grant = None;
        }
    }
}

impl FolderState {
    fn install(&self, selected: Selection) -> Result<Listing, String> {
        let token = selected.listing.token.clone();
        *self.active.lock().map_err(|_| CLOSED)? = Some(Grant {
            root: selected.root,
            token: token.clone(),
            issued: Instant::now(),
            tickets: selected.tickets,
        });
        let weak = Arc::downgrade(&self.active);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(TTL).await;
            if let Some(state) = weak.upgrade() {
                release(&state, &token);
            }
        });
        Ok(selected.listing)
    }

    fn with_grant<T>(&self, token: &str, f: impl FnOnce(&mut Grant) -> T) -> Result<T, String> {
        let mut active = self.active.lock().map_err(|_| CLOSED)?;
        let grant = active.as_mut().filter(|g| g.token == token).ok_or(CLOSED)?;
        if grant.issued.elapsed() >= TTL {
            *active = None;
            return Err(CLOSED.into());
        }
        Ok(f(grant))
    }

    async fn store(&self, db: &Storage, token: &str, id: &str) -> Result<ImportedPdf, String> {
        // One bounded buffer at a time, even if the renderer dispatches a batch in parallel.
        let _guard = self.import.lock().await;
        let (root, ticket) = self.with_grant(token, |g| (g.root.clone(), g.tickets.remove(id)))?;
        let ticket = ticket.ok_or("未找到待导入文件，请重新选择。")?;
        let (name, bytes) = tauri::async_runtime::spawn_blocking(move || ticket.read(&root))
            .await
            .map_err(|_| CHANGED)?
            .map_err(|_| CHANGED)?;
        self.with_grant(token, |_| ())?;
        let size = bytes.len();
        let id = db.put_pdf(bytes, None).await?;
        Ok(ImportedPdf { id, name, size })
    }
}

fn main_only<R: Runtime>(window: &Window<R>) -> Result<(), String> {
    if window.label() != "main" {
        return Err(CLOSED.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn choose_pdf_folder<R: Runtime>(
    window: Window<R>,
    state: State<'_, FolderState>,
) -> Result<Option<Listing>, String> {
    main_only(&window)?;
    let _guard = state.picker.try_lock().map_err(|_| "正在选择文件夹。")?;
    let selected = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("选择 PDF 文件夹")
            .blocking_pick_folder()
            .map(|folder| {
                let path = folder.into_path().map_err(|_| PICK)?;
                scan(&path).map_err(|_| PICK)
            })
            .transpose()
    })
    .await
    .map_err(|_| PICK)??;
    selected.map(|s| state.install(s)).transpose()
}

#[tauri::command]
pub async fn import_folder_pdf<R: Runtime>(
    window: Window<R>,
    state: State<'_, FolderState>,
    storage: State<'_, Storage>,
    token: String,
    id: String,
) -> Result<ImportedPdf, String> {
    main_only(&window)?;
    state.store(&storage, &token, &id).await
}

#[tauri::command]
pub fn release_pdf_folder<R: Runtime>(
    window: Window<R>,
    state: State<'_, FolderState>,
    token: String,
) -> Result<(), String> {
    main_only(&window)?;
    release(&state.active, &token);
    Ok(())
}
