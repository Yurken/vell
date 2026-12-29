//! VELL01\n, little-endian u32 length, SHA-256 of the UTF-8 manifest, then the listed files in order.
use crate::{attachment, storage::Storage};
use manifest::entries;
use sha2::{Digest, Sha256};
use sqlx::{Sqlite, Transaction};
use std::path::{Path, PathBuf};
use tauri::{State, Window};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tokio::{
    fs::{self, File},
    io::AsyncReadExt,
};

const MAGIC: &[u8; 7] = b"VELL01\n";
const LIMIT: usize = 64 * 1024 * 1024;
const INVALID: &str = "备份数据不完整或校验失败，请选择其他备份。";
const IO: &str = "无法写入备份，请检查目录权限和可用空间。";
pub(crate) const CHANGED: &str = "文件与预览不一致，请重新选择。";
pub(crate) const STORE: &str = "恢复失败，请检查存储权限和可用空间。";

#[path = "backup_manifest.rs"]
mod manifest;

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

#[path = "backup_writer.rs"]
mod writer;
use writer::write_file;

pub(crate) use add_blob as add_pdf;

pub(crate) async fn add_blob(
    tx: &mut Transaction<'_, Sqlite>,
    id: &str,
    bytes: Vec<u8>,
) -> Result<(), String> {
    attachment::put_verified(tx, id, bytes)
        .await
        .map_err(|_| STORE.into())
}

async fn scan(
    path: &Path,
    expected: Option<&str>,
    target: Option<&mut Transaction<'_, Sqlite>>,
) -> Result<String, String> {
    scan_selected(path, expected, target, None).await
}

async fn scan_selected(
    path: &Path,
    expected: Option<&str>,
    target: Option<&mut Transaction<'_, Sqlite>>,
    project_indices: Option<&[usize]>,
) -> Result<String, String> {
    let mut file = File::open(path).await.map_err(|_| INVALID)?;
    scan_open(&mut file, expected, target, project_indices).await
}

async fn scan_open(
    file: &mut File,
    expected: Option<&str>,
    mut target: Option<&mut Transaction<'_, Sqlite>>,
    project_indices: Option<&[usize]>,
) -> Result<String, String> {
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
    let plan = manifest::plan(&raw, project_indices)?;
    for item in &plan.files {
        let mut data = vec![0; item.size];
        file.read_exact(&mut data).await.map_err(|_| INVALID)?;
        let data = item.verify(data).await?;
        if let Some(tx) = target.as_mut().filter(|_| plan.includes(&item.id)) {
            add_blob(tx, &item.id, data).await?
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
    figures: Option<writer::Figures>,
) -> Result<bool, String> {
    let manuscript = figures.is_some();
    let selected = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(if manuscript {
                "保存可编辑文稿"
            } else {
                "备份所选项目"
            })
            .set_file_name(if manuscript {
                "Vell-文稿.vell"
            } else {
                "Vell.vell"
            })
            .add_filter("Vell", &["vell"])
            .blocking_save_file()
    })
    .await
    .map_err(|_| IO)?;
    let Some(file) = selected else {
        return Ok(false);
    };
    writer::write_archive(
        &storage,
        &manifest,
        &file.into_path().map_err(|_| IO)?,
        figures,
    )
    .await?;
    Ok(true)
}

#[tauri::command]
pub async fn preview_backup<R: tauri::Runtime>(
    window: Window<R>,
    path: PathBuf,
    drop_id: Option<String>,
) -> Result<String, String> {
    if let Some(id) = drop_id {
        uuid::Uuid::try_parse(&id).map_err(|_| INVALID)?;
        let mut reader = crate::drop_file::archive::Reader::open(&window, &path, None).await?;
        let raw = scan_open(&mut reader.file, None, None, None).await?;
        reader.verify().await?;
        reader.remember(
            &window,
            id,
            path,
            format!("{:x}", Sha256::digest(raw.as_bytes())),
        )?;
        return Ok(raw);
    }
    selected(&window, &path, &["vell"]).await?;
    scan(&path, None, None).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn restore_backup<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    path: PathBuf,
    token: String,
    revision: i64,
    data: String,
    project_indices: Option<Vec<usize>>,
    drop_id: Option<String>,
) -> Result<i64, String> {
    if let Some(id) = drop_id {
        let mut reader =
            crate::drop_file::archive::Reader::open(&window, &path, Some((&id, &token))).await?;
        let mut tx = storage.db.begin().await.map_err(|_| STORE)?;
        scan_open(
            &mut reader.file,
            Some(&token),
            Some(&mut tx),
            project_indices.as_deref(),
        )
        .await?;
        reader.verify().await?;
        let next = commit(tx, revision, &data).await?;
        reader.finish(&window);
        return Ok(next);
    }
    selected(&window, &path, &["vell"]).await?;
    restore_file(
        &storage,
        &path,
        &token,
        revision,
        &data,
        project_indices.as_deref(),
    )
    .await
}

async fn restore_file(
    storage: &Storage,
    path: &Path,
    token: &str,
    revision: i64,
    data: &str,
    project_indices: Option<&[usize]>,
) -> Result<i64, String> {
    let mut tx = storage.db.begin().await.map_err(|_| STORE)?;
    scan_selected(path, Some(token), Some(&mut tx), project_indices).await?;
    commit(tx, revision, data).await
}

// Publish the project copies and their verified files together or neither.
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
    let (projects, files) = manifest::inspect(&manifest)?;
    let images = files.iter().filter(|file| file.is_image()).count();
    let pdfs = files.len() - images;
    let prompt = format!(
        "将 {projects} 个项目、{pdfs} 份 PDF、{images} 张图片（含实验附件）、代码快照、项目记忆和对话上传至\n{}\n\n备份文件未加密。服务器可读取以上内容。",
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
    project_indices: Option<Vec<usize>>,
) -> Result<i64, String> {
    let dir = webdav::Dav::new(account)?.download(&name).await?;
    restore_file(
        &storage,
        &dir.path().join("copy.vell"),
        &token,
        revision,
        &data,
        project_indices.as_deref(),
    )
    .await
}

#[cfg(test)]
#[path = "backup_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "backup_attachment_tests.rs"]
mod attachment_tests;

#[cfg(test)]
#[path = "backup_selection_tests.rs"]
mod selection_tests;
