use crate::storage::Storage;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;
use tauri_plugin_fs::FsExt;
use tokio::io::AsyncReadExt;

#[path = "pdf_folder.rs"]
pub(crate) mod folder;

const MAX_SIZE: u64 = 128 * 1024 * 1024;
const TOO_LARGE: &str = "单份 PDF 不能超过 128 MiB。";
const BAD_FILE: &str = "文件不是有效的 PDF，或下载尚未完成。";
const READ_ERROR: &str = "无法读取所选文件，请确认文件仍在原处且可以访问。";
const INTEGRITY_ERROR: &str = "PDF 校验失败，请重新导入原文件。";
const RESELECT: &str = "请重新选择或拖入 PDF。";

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

// Tauri stores both the path from the picker/drop and its canonical spelling.
// Match the resolved file independently of any broad parent-directory grants.
pub(crate) fn granted_path<R: tauri::Runtime>(
    window: &tauri::Window<R>,
    path: &Path,
) -> Option<PathBuf> {
    if window.label() != "main" {
        return None;
    }
    let scope = window.fs_scope();
    let grants = scope.allowed_patterns();
    let exact = |p: &Path| {
        grants
            .iter()
            .find(|rule| !rule.as_str().ends_with('*') && rule.matches_path(p))
    };
    // Avoid resolving unselected UNC paths. Tauri inserts the simplified drive
    // path for a verbatim Windows picker result before returning it to JS.
    #[cfg(windows)]
    exact(&path.components().collect::<PathBuf>())?;
    let target = path.canonicalize().ok()?;
    let file = exact(&target)?;
    // allow_directory also inserts the literal directory itself. Even if that
    // directory is replaced by a file, the paired wildcard identifies it.
    let prefix = format!("{}{}", file.as_str(), std::path::MAIN_SEPARATOR);
    if grants
        .iter()
        .any(|p| matches!(p.as_str().strip_prefix(&prefix), Some("*" | "**")))
    {
        return None;
    }
    scope.is_allowed(&target).then_some(target)
}

#[cfg(target_os = "macos")]
pub(crate) fn matches_handle(file: &impl std::os::fd::AsFd, expected: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    rustix::fs::getpath(file).is_ok_and(|p| p.as_bytes() == expected.as_os_str().as_bytes())
}

#[cfg(windows)]
pub(crate) fn matches_handle(
    file: &impl std::os::windows::io::AsRawHandle,
    expected: &Path,
) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFinalPathNameByHandleW, FILE_NAME_NORMALIZED, VOLUME_NAME_DOS,
    };
    // std::fs::canonicalize also returns a normalized verbatim path on Windows.
    let mut output = vec![0u16; 32768];
    // SAFETY: the file owns the live handle. The writable buffer length is in UTF-16 units.
    let len = unsafe {
        GetFinalPathNameByHandleW(
            file.as_raw_handle(),
            output.as_mut_ptr(),
            output.len() as u32,
            FILE_NAME_NORMALIZED | VOLUME_NAME_DOS,
        )
    } as usize;
    len > 0
        && len < output.len()
        && expected
            .as_os_str()
            .encode_wide()
            .eq(output[..len].iter().copied())
}

// Check the upper bound both before and during the read in case the source changes.
async fn selected_bytes(
    path: &Path,
    authorize: impl FnOnce(&Path) -> Option<PathBuf>,
) -> Result<Vec<u8>, String> {
    if !path.is_absolute()
        || path
            .components()
            .any(|c| c == std::path::Component::ParentDir)
    {
        return Err(RESELECT.into());
    }
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
    {
        return Err(BAD_FILE.into());
    }
    let target = authorize(path).ok_or(RESELECT)?;
    let meta = tokio::fs::symlink_metadata(path)
        .await
        .map_err(|_| READ_ERROR)?;
    if !meta.is_file() {
        return Err(BAD_FILE.into());
    }
    if meta.len() > MAX_SIZE {
        return Err(TOO_LARGE.into());
    }
    // Open the authorized target, not an alias which may have been retargeted.
    let mut options = tokio::fs::OpenOptions::new();
    #[cfg(unix)]
    options
        .custom_flags((rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32);
    let file = options
        .read(true)
        .open(&target)
        .await
        .map_err(|_| READ_ERROR)?;
    #[cfg(any(target_os = "macos", windows))]
    if !matches_handle(&file, &target) {
        return Err(RESELECT.into());
    }
    if !file.metadata().await.map_err(|_| READ_ERROR)?.is_file() {
        return Err(BAD_FILE.into());
    }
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
        expected: Option<&str>,
        allowed: impl FnOnce(&Path) -> Option<PathBuf>,
    ) -> Result<ImportedPdf, String> {
        if let Some(id) = expected {
            check_id(id)?;
        }
        let bytes = selected_bytes(path, allowed).await?;
        let size = bytes.len();
        let name = path
            .file_name()
            .ok_or(BAD_FILE)?
            .to_string_lossy()
            .into_owned();
        let id = self.put_pdf(bytes, expected).await?;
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

// Recheck the stored document without transferring its contents to the webview.
#[tauri::command]
pub async fn verify_pdf(storage: State<'_, Storage>, id: String, size: u64) -> Result<(), String> {
    if size == 0 || size > MAX_SIZE || storage.get_pdf(&id).await?.len() as u64 != size {
        return Err(INTEGRITY_ERROR.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn preview_pdf<R: tauri::Runtime>(
    window: tauri::Window<R>,
    path: PathBuf,
) -> Result<Response, String> {
    // No Storage handle: preview has no dependency on a project or database.
    let bytes = selected_bytes(&path, |p| granted_path(&window, p)).await?;
    checked_digest(&bytes)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn import_pdf<R: tauri::Runtime>(
    window: tauri::Window<R>,
    storage: State<'_, Storage>,
    path: PathBuf,
    expected_id: Option<String>,
) -> Result<ImportedPdf, String> {
    storage
        .import_selected(&path, expected_id.as_deref(), |p| granted_path(&window, p))
        .await
}

#[cfg(test)]
#[path = "pdf_tests.rs"]
mod tests;
