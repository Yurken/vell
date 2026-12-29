//! Local, project-specific authority. The directory table is separate from
//! workspace JSON, and never becomes part of a Vell or WebDAV archive.
#[path = "experiment_launch.rs"]
mod launcher;
use super::{
    pick, scan_directory, selected_directory, Directory, ExperimentState, Listing, PICK_ERROR,
};
use crate::storage::Storage;
use launcher::{launch, Target};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{State, Window};
use uuid::Uuid;

pub(crate) fn reveal_directory(path: &Path) -> Result<(), String> {
    launch(path, Target::Files)
}

const STORE: &str = "无法读取或保存本机目录关联。";
const RESELECT: &str = "目录已变更或不可用，请重新关联。";

#[derive(Serialize)]
pub struct Binding {
    binding: String,
    name: String,
}

pub(crate) struct LocalDirectory {
    pub(crate) path: PathBuf,
    pub(crate) identity: String,
    pub(crate) binding: String,
}
impl LocalDirectory {
    pub(crate) fn selected(path: &Path) -> Result<Self, String> {
        let root = selected_directory(path)?;
        let identity = root.identity().map_err(|_| PICK_ERROR)?;
        let path = path.canonicalize().map_err(|_| PICK_ERROR)?;
        if !path.is_absolute()
            || path
                .to_str()
                .is_none_or(|s| s.chars().any(char::is_control))
        {
            return Err(PICK_ERROR.into());
        }
        let item = Self {
            path,
            identity,
            binding: Uuid::new_v4().to_string(),
        };
        item.verify()?;
        Ok(item)
    }
    fn label(&self) -> Binding {
        Binding {
            binding: self.binding.clone(),
            name: self
                .path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
        }
    }
    pub(crate) fn verify(&self) -> Result<Arc<Directory>, String> {
        let root = selected_directory(&self.path).map_err(|_| RESELECT)?;
        if root.identity().map_err(|_| RESELECT)? != self.identity {
            return Err(RESELECT.into());
        }
        Ok(root)
    }
}

async fn ready(storage: &Storage, id: &str) -> Result<(), String> {
    if Uuid::parse_str(id).is_err() {
        return Err("无法识别项目。".into());
    }
    sqlx::query("CREATE TABLE IF NOT EXISTS experiment_directories (
        project_id TEXT PRIMARY KEY, binding TEXT NOT NULL, path TEXT NOT NULL, identity TEXT NOT NULL
    )").execute(&storage.db).await.map_err(|_|STORE)?;
    Ok(())
}
async fn lookup(storage: &Storage, id: &str) -> Result<Option<LocalDirectory>, String> {
    ready(storage, id).await?;
    let item = sqlx::query_as::<_, (String, String, String)>(
        "SELECT path,identity,binding FROM experiment_directories WHERE project_id=?",
    )
    .bind(id)
    .fetch_optional(&storage.db)
    .await
    .map_err(|_| STORE)?;
    Ok(item.map(|(path, identity, binding)| LocalDirectory {
        path: path.into(),
        identity,
        binding,
    }))
}
async fn bound(storage: &Storage, id: &str, binding: &str) -> Result<LocalDirectory, String> {
    lookup(storage, id)
        .await?
        .filter(|d| d.binding == binding)
        .ok_or_else(|| RESELECT.into())
}
pub(super) async fn check_binding(
    storage: &Storage,
    id: &str,
    binding: &str,
) -> Result<(), String> {
    let directory = bound(storage, id, binding).await?;
    directory.verify()?;
    Ok(())
}

async fn save(
    storage: &Storage,
    id: &str,
    dir: &LocalDirectory,
    previous: Option<&str>,
) -> Result<(), String> {
    ready(storage, id).await?;
    let path = dir.path.to_str().ok_or(PICK_ERROR)?;
    let query = match previous {
        Some(old) => sqlx::query(
            "UPDATE experiment_directories SET path=?, identity=?, binding=?
          WHERE project_id=? AND binding=?",
        )
        .bind(path)
        .bind(&dir.identity)
        .bind(&dir.binding)
        .bind(id)
        .bind(old),
        None => sqlx::query(
            "INSERT INTO experiment_directories (path,identity,binding,project_id)
          VALUES(?,?,?,?) ON CONFLICT(project_id) DO NOTHING",
        )
        .bind(path)
        .bind(&dir.identity)
        .bind(&dir.binding)
        .bind(id),
    };
    if query
        .execute(&storage.db)
        .await
        .map_err(|_| STORE)?
        .rows_affected()
        != 1
    {
        return Err(RESELECT.into());
    }
    Ok(())
}
async fn forget(storage: &Storage, id: &str, binding: &str) -> Result<(), String> {
    ready(storage, id).await?;
    let done = sqlx::query("DELETE FROM experiment_directories WHERE project_id=? AND binding=?")
        .bind(id)
        .bind(binding)
        .execute(&storage.db)
        .await
        .map_err(|_| STORE)?;
    if done.rows_affected() != 1 {
        return Err(RESELECT.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn experiment_directory(
    storage: State<'_, Storage>,
    project_id: String,
) -> Result<Option<Binding>, String> {
    // On project navigation only the local label is read. Do not stat, open or scan a folder.
    Ok(lookup(&storage, &project_id).await?.map(|dir| dir.label()))
}

#[tauri::command]
pub async fn bind_experiment_directory<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    project_id: String,
    previous: Option<String>,
) -> Result<Option<Binding>, String> {
    let dir = tauri::async_runtime::spawn_blocking(move || {
        pick(window, "为当前项目关联本机代码目录")?
            .map(|path| LocalDirectory::selected(&path))
            .transpose()
    })
    .await
    .map_err(|_| PICK_ERROR)??;
    let Some(dir) = dir else {
        return Ok(None);
    };
    save(&storage, &project_id, &dir, previous.as_deref()).await?;
    Ok(Some(dir.label()))
}

#[tauri::command]
pub async fn forget_experiment_directory(
    storage: State<'_, Storage>,
    project_id: String,
    binding: String,
) -> Result<(), String> {
    forget(&storage, &project_id, &binding).await
}

#[tauri::command]
pub async fn open_experiment_directory(
    storage: State<'_, Storage>,
    project_id: String,
    binding: String,
    target: Target,
) -> Result<(), String> {
    let dir = bound(&storage, &project_id, &binding).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = dir.verify()?;
        launch(&dir.path, target)
    })
    .await
    .map_err(|_| RESELECT)?
}

#[tauri::command]
pub async fn scan_experiment_directory(
    storage: State<'_, Storage>,
    state: State<'_, ExperimentState>,
    project_id: String,
    binding: String,
    logs: bool,
) -> Result<Listing, String> {
    let dir = bound(&storage, &project_id, &binding).await?;
    let (listing, mut grant) =
        tauri::async_runtime::spawn_blocking(move || scan_directory(dir.verify()?, logs))
            .await
            .map_err(|_| RESELECT)??;
    bound(&storage, &project_id, &binding).await?;
    grant.binding = Some((project_id, binding));
    *state.0.lock().map_err(|_| RESELECT)? = Some(grant);
    Ok(listing)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{create_dir, write};
    use tempfile::tempdir;

    #[tokio::test]
    async fn directory_binding_survives_restart_but_is_never_in_project_json_or_a_copy() {
        let tmp = tempdir().unwrap();
        let path = tmp.path().join("synthetic.sqlite");
        let db = Storage::open(&path).await.unwrap();
        let id = Uuid::new_v4().to_string();
        let copy = Uuid::new_v4().to_string();
        let root = tmp.path().join("selected");
        create_dir(&root).unwrap();
        let a = LocalDirectory::selected(&root).unwrap();
        save(&db, &id, &a, None).await.unwrap();
        let raw = db.load().await.unwrap().data;
        assert_eq!(raw, None);
        assert_eq!(a.label().name, "selected");
        db.db.close().await;
        let db = Storage::open(&path).await.unwrap();
        assert!(bound(&db, &id, &a.binding).await.is_ok());
        assert!(bound(&db, &copy, &a.binding).await.is_err());
        assert!(lookup(&db, &copy).await.unwrap().is_none());
        let b = LocalDirectory::selected(&root).unwrap();
        assert!(save(&db, &id, &b, None).await.is_err());
        save(&db, &id, &b, Some(&a.binding)).await.unwrap();
        assert!(bound(&db, &id, &a.binding).await.is_err());
        assert!(check_binding(&db, &id, &a.binding).await.is_err());
        assert!(check_binding(&db, &id, &b.binding).await.is_ok());
        assert!(forget(&db, &id, &a.binding).await.is_err());
        forget(&db, &id, &b.binding).await.unwrap();
        assert!(lookup(&db, &id).await.unwrap().is_none());
        assert!(root.is_dir());
    }

    #[test]
    fn checks_identity_and_limits_log_selection_before_reading() {
        let tmp = tempdir().unwrap();
        let path = tmp.path().join("logs");
        create_dir(&path).unwrap();
        write(path.join("a.csv"), "epoch,loss\n1,0.1").unwrap();
        write(path.join("b.py"), "print(42)").unwrap();
        write(path.join("secret.log"), "private").unwrap();
        let dir = LocalDirectory::selected(&path).unwrap();
        let (listing, grant) = scan_directory(dir.verify().unwrap(), true).unwrap();
        assert_eq!(listing.files.len(), 1);
        assert_eq!(listing.files[0].path, "a.csv");
        assert!(!grant.files.contains_key("b.py"));
        drop(grant);
        std::fs::rename(&path, tmp.path().join("moved")).unwrap();
        create_dir(&path).unwrap();
        assert!(dir.verify().is_err());
    }
}
