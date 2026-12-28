//! VELL01\n, little-endian u32 length, SHA-256 of the UTF-8 manifest, then its PDFs in order.
use crate::{pdf::checked_digest, storage::Storage};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::{Sqlite, Transaction};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};
use tauri::{State, Window};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tokio::{
    fs::{self, File, OpenOptions},
    io::{AsyncReadExt, AsyncWriteExt},
};

const MAGIC: &[u8; 7] = b"VELL01\n";
const LIMIT: usize = 64 * 1024 * 1024;
const INVALID: &str = "备份数据不完整或校验失败，请选择其他备份。";
const IO: &str = "无法写入备份，请检查目录权限和可用空间。";
pub(crate) const CHANGED: &str = "文件与预览不一致，请重新选择。";
pub(crate) const STORE: &str = "恢复失败，请检查存储权限和可用空间。";

#[derive(Deserialize)]
struct Entry {
    id: String,
    size: usize,
}
#[derive(Deserialize)]
struct Submission {
    #[serde(rename = "submittedPdf")]
    submitted_pdf: Option<Entry>,
}
#[derive(Deserialize)]
struct RemovedPaper {
    paper: Entry,
}
#[derive(Deserialize)]
struct Project {
    papers: Vec<Entry>,
    #[serde(default, rename = "removedPapers")]
    removed_papers: Vec<RemovedPaper>,
    #[serde(default)]
    submissions: Vec<Submission>,
}
#[derive(Deserialize)]
struct Manifest {
    version: u32,
    projects: Vec<Project>,
    files: Vec<Entry>,
}

fn entries(raw: &str) -> Result<Vec<Entry>, String> {
    if raw.len() > LIMIT {
        return Err("项目清单超过 64 MiB。".into());
    }
    let data: Manifest = serde_json::from_str(raw).map_err(|_| INVALID)?;
    if data.version != 1 || data.projects.is_empty() {
        return Err(INVALID.into());
    }
    let mut expected = BTreeMap::new();
    for paper in data.projects.into_iter().flat_map(|p| {
        p.papers
            .into_iter()
            .chain(p.removed_papers.into_iter().map(|entry| entry.paper))
            .chain(p.submissions.into_iter().filter_map(|s| s.submitted_pdf))
    }) {
        if !(1..=128 * 1024 * 1024).contains(&paper.size)
            || paper.id.len() != 64
            || !paper
                .id
                .bytes()
                .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
            || expected
                .insert(paper.id, paper.size)
                .is_some_and(|size| size != paper.size)
        {
            return Err(INVALID.into());
        }
    }
    for file in &data.files {
        if expected.remove(&file.id) != Some(file.size) {
            return Err(INVALID.into());
        }
    }
    if !expected.is_empty() {
        return Err(INVALID.into());
    }
    Ok(data.files)
}

pub(crate) async fn selected<R: tauri::Runtime>(
    window: &Window<R>,
    path: &Path,
    extensions: &[&str],
) -> Result<(), String> {
    let valid = path.is_absolute()
        && path
            .extension()
            .is_some_and(|ext| extensions.iter().any(|s| ext.eq_ignore_ascii_case(s)))
        && window.fs_scope().is_allowed(path)
        && fs::symlink_metadata(path).await.is_ok_and(|m| m.is_file());
    if !valid {
        return Err("请重新选择本地文件。".into());
    }
    Ok(())
}

async fn write_file(storage: &Storage, raw: &str, path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("vell"))
    {
        return Err("请使用 .vell 扩展名。".into());
    }
    let files = entries(raw)?;
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut out = options.open(path).await.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            "该文件已存在，请另存为新备份。"
        } else {
            IO
        }
    })?;
    let result = async {
        out.write_all(MAGIC).await.map_err(|_| IO)?;
        out.write_u32_le(raw.len() as u32).await.map_err(|_| IO)?;
        out.write_all(&Sha256::digest(raw.as_bytes()))
            .await
            .map_err(|_| IO)?;
        out.write_all(raw.as_bytes()).await.map_err(|_| IO)?;
        // A fixed project snapshot references immutable PDFs by digest. Never export other blobs.
        for item in files {
            let bytes: Vec<u8> = sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=?")
                .bind(&item.id)
                .fetch_one(&storage.db)
                .await
                .map_err(|_| "找不到原始 PDF，请重新导入后备份。")?;
            if bytes.len() != item.size || checked_digest(&bytes)? != item.id {
                return Err(INVALID.into());
            }
            out.write_all(&bytes).await.map_err(|_| IO)?;
        }
        out.sync_all().await.map_err(|_| IO)?;
        Ok(())
    }
    .await;
    drop(out);
    if result.is_err() {
        let _ = fs::remove_file(path).await;
    }
    result
}

pub(crate) async fn add_pdf(
    tx: &mut Transaction<'_, Sqlite>,
    id: &str,
    bytes: Vec<u8>,
) -> Result<(), String> {
    sqlx::query("INSERT INTO pdf(id,bytes) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes WHERE pdf.bytes!=excluded.bytes")
        .bind(id).bind(bytes).execute(&mut **tx).await.map_err(|_|STORE)?;
    Ok(())
}

async fn scan(
    path: &Path,
    expected: Option<&str>,
    mut target: Option<&mut Transaction<'_, Sqlite>>,
) -> Result<String, String> {
    let mut file = File::open(path).await.map_err(|_| INVALID)?;
    let mut magic = [0; 7];
    file.read_exact(&mut magic).await.map_err(|_| INVALID)?;
    if &magic != MAGIC {
        return Err(INVALID.into());
    }
    let size = file.read_u32_le().await.map_err(|_| INVALID)? as usize;
    if size > LIMIT {
        return Err(INVALID.into());
    }
    let mut digest = [0; 32];
    file.read_exact(&mut digest).await.map_err(|_| INVALID)?;
    let mut bytes = vec![0; size];
    file.read_exact(&mut bytes).await.map_err(|_| INVALID)?;
    let hash = Sha256::digest(&bytes);
    if hash[..] != digest {
        return Err(INVALID.into());
    }
    if expected.is_some_and(|token| token != format!("{hash:x}")) {
        return Err(CHANGED.into());
    }
    let raw = String::from_utf8(bytes).map_err(|_| INVALID)?;
    for item in entries(&raw)? {
        let mut pdf = vec![0; item.size];
        file.read_exact(&mut pdf).await.map_err(|_| INVALID)?;
        if checked_digest(&pdf)? != item.id {
            return Err(INVALID.into());
        }
        if let Some(tx) = target.as_mut() {
            add_pdf(tx, &item.id, pdf).await?
        }
    }
    if file.read(&mut [0; 1]).await.map_err(|_| INVALID)? != 0 {
        return Err(INVALID.into());
    }
    Ok(raw)
}

#[tauri::command]
pub async fn export_backup<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    manifest: String,
) -> Result<bool, String> {
    let selected = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("备份全部项目")
            .set_file_name("Vell.vell")
            .add_filter("Vell", &["vell"])
            .blocking_save_file()
    })
    .await
    .map_err(|_| IO)?;
    let Some(file) = selected else {
        return Ok(false);
    };
    write_file(&storage, &manifest, &file.into_path().map_err(|_| IO)?).await?;
    Ok(true)
}

#[tauri::command]
pub async fn preview_backup<R: tauri::Runtime>(
    window: Window<R>,
    path: PathBuf,
) -> Result<String, String> {
    selected(&window, &path, &["vell"]).await?;
    scan(&path, None, None).await
}

#[tauri::command]
pub async fn restore_backup<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    path: PathBuf,
    token: String,
    revision: i64,
    data: String,
) -> Result<i64, String> {
    selected(&window, &path, &["vell"]).await?;
    let mut tx = storage.db.begin().await.map_err(|_| STORE)?;
    scan(&path, Some(&token), Some(&mut tx)).await?;
    commit(tx, revision, &data).await
}

// Publish the project copies and their verified PDF bytes together or neither.
pub(crate) async fn commit(
    mut tx: Transaction<'_, Sqlite>,
    revision: i64,
    data: &str,
) -> Result<i64, String> {
    let updated:Option<i64>=sqlx::query_scalar(
        "UPDATE workspace SET data=?, revision=revision+1 WHERE id=1 AND revision=? RETURNING revision")
        .bind(data).bind(revision).fetch_optional(&mut *tx).await.map_err(|_|STORE)?;
    let updated = updated.ok_or("workspace_conflict")?;
    tx.commit().await.map_err(|_| STORE)?;
    Ok(updated)
}

#[path = "backup_webdav.rs"]
mod webdav;

#[tauri::command]
pub async fn list_webdav(account: webdav::Account) -> Result<Vec<String>, String> {
    webdav::Dav::new(account)?.list().await
}

#[tauri::command]
pub async fn upload_webdav<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    account: webdav::Account,
    manifest: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind};
    let dav = webdav::Dav::new(account)?;
    let preview: Manifest = serde_json::from_str(&manifest).map_err(|_| INVALID)?;
    let prompt = format!(
        "将 {} 个项目、{} 份 PDF、代码快照、项目记忆和对话上传至\n{}\n\n备份文件未加密。服务器可读取以上内容。",
        preview.projects.len(),
        preview.files.len(),
        dav.folder
    );
    let allowed = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .message(prompt)
            .parent(&window)
            .kind(MessageDialogKind::Warning)
            .title("确认上传备份")
            .buttons(MessageDialogButtons::OkCancelCustom(
                "确认上传".into(),
                "取消".into(),
            ))
            .blocking_show()
    })
    .await
    .map_err(|_| "无法显示确认对话框。")?;
    if !allowed {
        return Ok(None);
    }
    dav.upload(&storage, &manifest).await.map(Some)
}

#[tauri::command]
pub async fn preview_webdav(account: webdav::Account, name: String) -> Result<String, String> {
    let dir = webdav::Dav::new(account)?.download(&name).await?;
    scan(&dir.path().join("copy.vell"), None, None).await
}

#[tauri::command]
pub async fn restore_webdav(
    storage: State<'_, Storage>,
    account: webdav::Account,
    name: String,
    token: String,
    revision: i64,
    data: String,
) -> Result<i64, String> {
    let dir = webdav::Dav::new(account)?.download(&name).await?;
    let mut tx = storage.db.begin().await.map_err(|_| STORE)?;
    scan(&dir.path().join("copy.vell"), Some(&token), Some(&mut tx)).await?;
    commit(tx, revision, &data).await
}

#[cfg(test)]
#[path = "backup_tests.rs"]
mod tests;
