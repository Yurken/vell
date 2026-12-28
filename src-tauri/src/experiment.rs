//! Offline code snapshots. The webview sees only a bounded manifest and a
//! one-shot handle, never an absolute source path or general filesystem access.
#[path = "experiment_directory.rs"]
mod directory;
#[path = "experiment_fs.rs"]
mod fs;
pub use directory::*;
#[path = "experiment_policy.rs"]
mod policy;
#[cfg(test)]
#[path = "experiment_tests.rs"]
mod tests;

use fs::{Directory, Kind};
use policy::*;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    io::{self, Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{State, Window};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

const LIMIT: usize = 4096;
const SCAN_LIMIT: usize = 16 * 1024 * 1024;
const PICK_ERROR: &str = "无法打开该目录，请另选一个本地目录。";
const CHANGED: &str = "目录授权已失效或文件已变化，请重新选择。";
const INVALID: &str = "快照包含不受支持的文件、敏感信息或校验失败。";
const WRITE_ERROR: &str = "导出中断，新建的目录可能不完整。请检查目录权限及可用空间。";

#[derive(Clone, Serialize)]
struct ListedFile {
    path: String,
    size: usize,
    sha256: String,
}
#[derive(Serialize)]
pub struct Listing {
    token: String,
    files: Vec<ListedFile>,
    skipped: usize,
    truncated: bool,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CodeFile {
    path: String,
    text: String,
    sha256: String,
}

#[derive(Default)]
pub struct ExperimentState(Mutex<Option<Grant>>);
struct Grant {
    binding: Option<(String, String)>,
    token: String,
    started: Instant,
    root: Arc<Directory>,
    files: BTreeMap<String, ListedFile>,
}

impl ExperimentState {
    fn take(&self, token: &str) -> Result<Grant, String> {
        let mut state = self.0.lock().map_err(|_| CHANGED)?;
        if !state.as_ref().is_some_and(|g| g.token == token) {
            return Err(CHANGED.into());
        }
        state.take().ok_or_else(|| CHANGED.into())
    }
}

fn read_text(parent: &Directory, name: &str, size: usize) -> Option<String> {
    if size > FILE_LIMIT {
        return None;
    }
    let file = parent.read(name).ok()?;
    if file.metadata().ok()?.len() != size as u64 {
        return None;
    }
    let mut text = String::new();
    file.take(size as u64 + 1).read_to_string(&mut text).ok()?;
    (text.len() == size && safe_text(&text)).then_some(text)
}

#[derive(Default)]
struct Scan {
    logs: bool,
    visited: usize,
    scanned: usize,
    skipped: usize,
    truncated: bool,
    files: BTreeMap<String, ListedFile>,
}
impl Scan {
    fn visit(&mut self, dir: &Arc<Directory>, prefix: &str, depth: usize) -> io::Result<()> {
        let mut names = dir.names(LIMIT - self.visited + 1)?;
        names.sort_unstable();
        for name in names {
            if self.visited >= LIMIT || self.truncated {
                self.truncated = true;
                break;
            }
            self.visited += 1;
            let path = format!("{prefix}{name}");
            if !component(&name) || path.len() > 240 {
                self.skipped += 1;
                continue;
            }
            match dir.kind(&name) {
                Ok(Kind::Folder) if depth < 10 => {
                    if dir
                        .child(&name, false)
                        .and_then(|child| {
                            self.visit(&Arc::new(child), &format!("{path}/"), depth + 1)
                        })
                        .is_err()
                    {
                        self.skipped += 1;
                    }
                }
                Ok(Kind::TextCandidate(size))
                    if size <= FILE_LIMIT as u64
                        && valid_path(&path)
                        && (!self.logs || is_log(&path)) =>
                {
                    self.scanned += size as usize;
                    if self.scanned > SCAN_LIMIT {
                        self.truncated = true;
                        break;
                    }
                    if let Some(text) = read_text(dir, &name, size as usize) {
                        self.files.insert(
                            path.clone(),
                            ListedFile {
                                path,
                                size: text.len(),
                                sha256: digest(&text),
                            },
                        );
                    } else {
                        self.skipped += 1;
                    }
                }
                _ => self.skipped += 1,
            }
        }
        Ok(())
    }
}

fn is_log(path: &str) -> bool {
    path.rsplit('.').next().is_some_and(|ext| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "log" | "txt" | "csv" | "tsv"
        )
    })
}

fn selected_directory(root: &Path) -> Result<Arc<Directory>, String> {
    if root
        .file_name()
        .is_none_or(|name| name.to_string_lossy().starts_with('.'))
    {
        return Err("请选择非隐藏的项目子目录。".into());
    }
    Ok(Arc::new(Directory::root(root).map_err(|_| PICK_ERROR)?))
}

fn scan(root: &Path) -> Result<(Listing, Grant), String> {
    scan_directory(selected_directory(root)?, false)
}

fn scan_directory(root: Arc<Directory>, logs: bool) -> Result<(Listing, Grant), String> {
    let mut scan = Scan {
        logs,
        ..Scan::default()
    };
    scan.visit(&root, "", 1).map_err(|_| PICK_ERROR)?;
    let token = Uuid::new_v4().to_string();
    Ok((
        Listing {
            token: token.clone(),
            files: scan.files.values().cloned().collect(),
            skipped: scan.skipped,
            truncated: scan.truncated,
        },
        Grant {
            binding: None,
            token,
            started: Instant::now(),
            root,
            files: scan.files,
        },
    ))
}

fn read_selected(grant: Grant, paths: Vec<String>) -> Result<Vec<CodeFile>, String> {
    if grant.started.elapsed() > Duration::from_secs(900) {
        return Err(CHANGED.into());
    }
    if !(1..=FILE_COUNT).contains(&paths.len()) {
        return Err(INVALID.into());
    }
    let mut total = 0;
    let mut seen = HashSet::new();
    let mut files = Vec::new();
    for path in paths {
        let item = grant.files.get(&path).ok_or(CHANGED)?;
        total += item.size;
        if total > SNAPSHOT_LIMIT || !seen.insert(path.to_lowercase()) {
            return Err(INVALID.into());
        }
        let mut parent = grant.root.clone();
        let mut parts = path.split('/');
        let name = parts.next_back().ok_or(CHANGED)?;
        for component in parts {
            parent = Arc::new(parent.child(component, false).map_err(|_| CHANGED)?);
        }
        if !matches!(parent.kind(name), Ok(Kind::TextCandidate(_))) {
            return Err(CHANGED.into());
        }
        let text = read_text(&parent, name, item.size).ok_or(CHANGED)?;
        if digest(&text) != item.sha256 {
            return Err(CHANGED.into());
        }
        files.push(CodeFile {
            path,
            text,
            sha256: item.sha256.clone(),
        });
    }
    Ok(files)
}

fn validate(files: &[CodeFile]) -> Result<(), String> {
    if !(1..=FILE_COUNT).contains(&files.len()) {
        return Err(INVALID.into());
    }
    let mut total = 0;
    let mut paths = HashSet::new();
    for file in files {
        total += file.text.len();
        if total > SNAPSHOT_LIMIT
            || !valid_path(&file.path)
            || !paths.insert(file.path.to_lowercase())
            || !safe_text(&file.text)
            || digest(&file.text) != file.sha256
        {
            return Err(INVALID.into());
        }
    }
    Ok(())
}

fn export_to(root: &Path, files: &[CodeFile]) -> Result<String, String> {
    validate(files)?;
    let name = format!("Vell-{}", Uuid::new_v4().simple());
    let root = Arc::new(Directory::root(root).map_err(|_| PICK_ERROR)?);
    let output = Arc::new(root.child(&name, true).map_err(|_| PICK_ERROR)?);
    let mut created = BTreeMap::new();
    for file in files {
        let mut dir = output.clone();
        let mut parts = file.path.split('/');
        let filename = parts.next_back().ok_or(INVALID)?;
        let mut prefix = String::new();
        for component in parts {
            prefix.push_str(component);
            prefix.push('/');
            if !created.contains_key(&prefix) {
                let folder = dir.child(component, true).map_err(|_| WRITE_ERROR)?;
                created.insert(prefix.clone(), Arc::new(folder));
            }
            dir = created[&prefix].clone();
        }
        let mut out = dir.create(filename).map_err(|_| WRITE_ERROR)?;
        out.write_all(file.text.as_bytes())
            .and_then(|_| out.sync_all())
            .map_err(|_| WRITE_ERROR)?;
    }
    Ok(name)
}

fn pick<R: tauri::Runtime>(
    window: Window<R>,
    title: &str,
) -> Result<Option<std::path::PathBuf>, String> {
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .blocking_pick_folder()
        .map(|path| path.into_path().map_err(|_| PICK_ERROR.to_owned()))
        .transpose()
}

#[tauri::command]
pub async fn choose_code_directory<R: tauri::Runtime>(
    window: Window<R>,
    state: State<'_, ExperimentState>,
) -> Result<Option<Listing>, String> {
    let selected = tauri::async_runtime::spawn_blocking(move || {
        pick(window, "选择本地代码目录")?
            .map(|root| scan(&root))
            .transpose()
    })
    .await
    .map_err(|_| PICK_ERROR)??;
    let Some((listing, grant)) = selected else {
        return Ok(None);
    };
    *state.0.lock().map_err(|_| CHANGED)? = Some(grant);
    Ok(Some(listing))
}

#[tauri::command]
pub async fn read_code_files(
    state: State<'_, ExperimentState>,
    storage: State<'_, crate::storage::Storage>,
    token: String,
    paths: Vec<String>,
) -> Result<Vec<CodeFile>, String> {
    let grant = state.take(&token)?;
    if let Some((project, binding)) = &grant.binding {
        directory::check_binding(&storage, project, binding).await?;
    }
    tauri::async_runtime::spawn_blocking(move || read_selected(grant, paths))
        .await
        .map_err(|_| CHANGED)?
}

#[tauri::command]
pub fn release_code_directory(state: State<'_, ExperimentState>, token: String) {
    let _ = state.take(&token);
}

#[tauri::command]
pub async fn export_code_snapshot<R: tauri::Runtime>(
    window: Window<R>,
    files: Vec<CodeFile>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pick(window, "选择导出位置，Vell 将在此新建目录")?
            .map(|root| export_to(&root, &files))
            .transpose()
    })
    .await
    .map_err(|_| WRITE_ERROR)?
}
