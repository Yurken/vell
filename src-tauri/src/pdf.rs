use crate::storage::Storage;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;
use tauri_plugin_fs::FsExt;
use tokio::io::AsyncReadExt;

const MAX_SIZE: u64 = 128 * 1024 * 1024;
const TOO_LARGE: &str = "单份 PDF 不能超过 128 MiB。";
const BAD_FILE: &str = "文件不是有效的 PDF，或下载尚未完成。";
const READ_ERROR: &str = "无法读取所选文件，请确认文件仍在原处且可以访问。";
const INTEGRITY_ERROR: &str = "PDF 校验失败，请重新导入原文件。";

#[derive(Debug, Serialize, PartialEq)]
pub struct ImportedPdf {
    id: String,
    name: String,
    size: usize,
}

fn check_id(id: &str) -> Result<(), String> {
    if id.len() != 64
        || !id
            .bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
    {
        return Err("文献标识无效。".into());
    }
    Ok(())
}

// Validate the file envelope before preview or storage. PDF.js parses the document itself.
pub(crate) fn checked_digest(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() as u64 > MAX_SIZE {
        return Err(TOO_LARGE.into());
    }
    let tail = &bytes[bytes.len().saturating_sub(4096)..];
    if !matches!(
        bytes,
        [
            b'%',
            b'P',
            b'D',
            b'F',
            b'-',
            b'1' | b'2',
            b'.',
            b'0'..=b'9',
            ..
        ]
    ) || !tail.windows(5).any(|s| s == b"%%EOF")
        || !tail.windows(9).any(|s| s == b"startxref")
    {
        return Err(BAD_FILE.into());
    }
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

// A native picker or file drop grants the individual file. Selecting a parent
// folder elsewhere in Vell also creates a wildcard scope; don't use it here.
fn file_granted<R: tauri::Runtime>(window: &tauri::Window<R>, path: &Path) -> bool {
    let scope = window.fs_scope();
    let normalized: PathBuf = path.components().collect();
    window.label() == "main"
        && scope
            .allowed_patterns()
            .iter()
            .any(|pattern| !pattern.as_str().ends_with('*') && pattern.matches_path(&normalized))
        && scope.is_allowed(path)
}

// Check the upper bound both before and during the read in case the source changes.
async fn selected_bytes(path: &Path, allowed: impl Fn(&Path) -> bool) -> Result<Vec<u8>, String> {
    if !path.is_absolute() || !allowed(path) {
        return Err("请重新选择或拖入 PDF。".into());
    }
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
    {
        return Err(BAD_FILE.into());
    }
    let meta = tokio::fs::symlink_metadata(path)
        .await
        .map_err(|_| READ_ERROR)?;
    if !meta.is_file() {
        return Err(BAD_FILE.into());
    }
    if meta.len() > MAX_SIZE {
        return Err(TOO_LARGE.into());
    }
    let file = tokio::fs::File::open(path).await.map_err(|_| READ_ERROR)?;
    let mut bytes = Vec::with_capacity(meta.len() as usize + 1);
    file.take(MAX_SIZE + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| READ_ERROR)?;
    Ok(bytes)
}

impl Storage {
    async fn put_pdf(&self, bytes: Vec<u8>, expected: Option<&str>) -> Result<String, String> {
        if let Some(id) = expected {
            check_id(id)?;
        }
        let id = checked_digest(&bytes)?;
        if expected.is_some_and(|given| given != id) {
            return Err(INTEGRITY_ERROR.into());
        }
        // A second import is a no-op, unless we can repair bytes damaged on disk.
        sqlx::query(
            "INSERT INTO pdf(id, bytes) VALUES (?, ?)
             ON CONFLICT (id) DO UPDATE SET bytes = excluded.bytes
             WHERE pdf.bytes != excluded.bytes",
        )
        .bind(&id)
        .bind(bytes)
        .execute(&self.db)
        .await
        .map_err(|_| "无法保存 PDF，请检查磁盘空间。")?;
        Ok(id)
    }

    async fn get_pdf(&self, id: &str) -> Result<Vec<u8>, String> {
        check_id(id)?;
        let bytes: Vec<u8> = sqlx::query_scalar("SELECT bytes FROM pdf WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.db)
            .await
            .map_err(|_| "无法打开 PDF。")?
            .ok_or("未找到 PDF，请重新导入原文件。")?;
        if checked_digest(&bytes).as_deref() != Ok(id) {
            return Err(INTEGRITY_ERROR.into());
        }
        Ok(bytes)
    }

    async fn import_selected(
        &self,
        path: &Path,
        allowed: impl Fn(&Path) -> bool,
    ) -> Result<ImportedPdf, String> {
        let bytes = selected_bytes(path, allowed).await?;
        let size = bytes.len();
        let name = path
            .file_name()
            .ok_or(BAD_FILE)?
            .to_string_lossy()
            .into_owned();
        let id = self.put_pdf(bytes, None).await?;
        Ok(ImportedPdf { id, name, size })
    }
}

#[tauri::command]
pub async fn store_pdf(storage: State<'_, Storage>, request: Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-vell-id")
        .and_then(|value| value.to_str().ok())
        .ok_or("缺少文献标识。")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(BAD_FILE.into());
    };
    if bytes.len() as u64 > MAX_SIZE {
        return Err(TOO_LARGE.into());
    }
    storage.put_pdf(bytes.clone(), Some(id)).await?;
    Ok(())
}

#[tauri::command]
pub async fn read_pdf(storage: State<'_, Storage>, id: String) -> Result<Response, String> {
    storage.get_pdf(&id).await.map(Response::new)
}

#[tauri::command]
pub async fn preview_pdf<R: tauri::Runtime>(
    window: tauri::Window<R>,
    path: PathBuf,
) -> Result<Response, String> {
    // No Storage handle: preview has no dependency on a project or database.
    let bytes = selected_bytes(&path, |p| file_granted(&window, p)).await?;
    checked_digest(&bytes)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn import_pdf<R: tauri::Runtime>(
    window: tauri::Window<R>,
    storage: State<'_, Storage>,
    path: PathBuf,
) -> Result<ImportedPdf, String> {
    storage
        .import_selected(&path, |p| file_granted(&window, p))
        .await
}

#[cfg(test)]
#[path = "pdf_tests.rs"]
mod tests;
