//! A project may grant the assistant a local folder independently of any
//! experiment directory. Only the native picker can create this capability.
use crate::{
    experiment::{pick, LocalDirectory},
    local_directory::Directory,
    storage::Storage,
};
use serde::Serialize;
use serde_json::Value;
use sqlx::SqlitePool;
use std::sync::Arc;
use tauri::{State, Window};
use uuid::Uuid;

#[cfg(test)]
#[path = "folder_tests.rs"]
mod tests;
#[path = "folder_tools.rs"]
mod tools;

const STORE: &str = "无法读取或保存项目文件夹关联。";
const CHANGED: &str = "项目文件夹已更改或不可用，请重新关联。";

#[derive(Serialize)]
pub struct Folder {
    name: String,
    token: String,
}

fn label(dir: LocalDirectory) -> Folder {
    Folder {
        name: dir
            .path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        token: dir.binding,
    }
}

// Like model credentials, these grants stay on this device and are never
// serialized into the workspace, project exports, conversations or backups.
async fn ready(db: &SqlitePool, id: &str) -> Result<(), String> {
    Uuid::parse_str(id).map_err(|_| "无法识别项目。")?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS assistant_folders (
        project_id TEXT PRIMARY KEY, token TEXT NOT NULL, path TEXT NOT NULL, identity TEXT NOT NULL
    )",
    )
    .execute(db)
    .await
    .map_err(|_| STORE)?;
    Ok(())
}

async fn lookup(db: &SqlitePool, id: &str) -> Result<Option<LocalDirectory>, String> {
    ready(db, id).await?;
    let row = sqlx::query_as::<_, (String, String, String)>(
        "SELECT path,identity,token FROM assistant_folders WHERE project_id=?",
    )
    .bind(id)
    .fetch_optional(db)
    .await
    .map_err(|_| STORE)?;
    Ok(row.map(|(path, identity, binding)| LocalDirectory {
        path: path.into(),
        identity,
        binding,
    }))
}

pub(super) async fn save(db: &SqlitePool, id: &str, dir: &LocalDirectory) -> Result<(), String> {
    ready(db, id).await?;
    sqlx::query(
        "INSERT OR REPLACE INTO assistant_folders (project_id,token,path,identity) VALUES(?,?,?,?)",
    )
    .bind(id)
    .bind(&dir.binding)
    .bind(dir.path.to_str().ok_or(CHANGED)?)
    .bind(&dir.identity)
    .execute(db)
    .await
    .map_err(|_| STORE)?;
    Ok(())
}

async fn forget(db: &SqlitePool, id: &str) -> Result<(), String> {
    ready(db, id).await?;
    sqlx::query("DELETE FROM assistant_folders WHERE project_id=?")
        .bind(id)
        .execute(db)
        .await
        .map_err(|_| STORE)?;
    Ok(())
}

#[tauri::command]
pub async fn assistant_folder(
    storage: State<'_, Storage>,
    project_id: String,
) -> Result<Option<Folder>, String> {
    // Switching projects never opens or indexes a folder.
    Ok(lookup(&storage.db, &project_id).await?.map(label))
}

#[tauri::command]
pub async fn bind_assistant_folder<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    project_id: String,
) -> Result<Option<Folder>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        pick(window, "选择允许 Vell 按需读取的项目文件夹")?
            .map(|path| LocalDirectory::selected(&path))
            .transpose()
    })
    .await
    .map_err(|_| CHANGED)??;
    let Some(dir) = picked else {
        return Ok(None);
    };
    save(&storage.db, &project_id, &dir).await?;
    Ok(Some(label(dir)))
}

#[tauri::command]
pub async fn forget_assistant_folder(
    storage: State<'_, Storage>,
    project_id: String,
) -> Result<(), String> {
    forget(&storage.db, &project_id).await
}

async fn with_folder<T: Send + 'static>(
    db: &SqlitePool,
    project_id: &str,
    token: &str,
    action: impl FnOnce(Arc<Directory>) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let bound = || async {
        lookup(db, project_id)
            .await?
            .filter(|dir| dir.binding == token)
            .ok_or_else(|| CHANGED.to_owned())
    };
    let dir = bound().await?;
    let output = tauri::async_runtime::spawn_blocking(move || action(dir.verify()?))
        .await
        .map_err(|_| CHANGED)??;
    // If a folder was changed or forgotten while scanning, discard the result.
    bound().await?;
    Ok(output)
}

pub(crate) async fn execute(
    db: &SqlitePool,
    project_id: &str,
    token: &str,
    name: &str,
    args: Value,
) -> Result<Value, String> {
    let name = name.to_owned();
    with_folder(db, project_id, token, move |dir| {
        tools::run(dir, &name, args)
    })
    .await
}

// Raw bytes are only for the local PDF reader on a pending project request.
pub(super) async fn pdf(
    db: &SqlitePool,
    project_id: &str,
    token: &str,
    path: &str,
) -> Result<Vec<u8>, String> {
    let path = path.to_owned();
    with_folder(db, project_id, token, move |dir| tools::pdf(dir, &path)).await
}
