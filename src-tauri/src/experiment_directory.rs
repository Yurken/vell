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
use tauri::{Manager, State, Window};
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
    automatic: bool,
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
    fn automatic(&self) -> bool {
        self.binding.starts_with("auto-")
    }
    fn label(&self) -> Binding {
        Binding {
            binding: self.binding.clone(),
            automatic: self.automatic(),
            name: if self.automatic() {
                "Code/Workspace".into()
            } else {
                self.path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned()
            },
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
pub(crate) async fn bound(
    storage: &Storage,
    id: &str,
    binding: &str,
) -> Result<LocalDirectory, String> {
    let dir = lookup(storage, id)
        .await?
        .filter(|d| d.binding == binding)
        .ok_or(RESELECT)?;
    if dir.automatic() {
        // A stored path or a token by itself never grants access inside Vell.
        let current = storage.folders.project_code(id, false).await?;
        if current.path != dir.path || current.identity != dir.identity {
            return Err(RESELECT.into());
        }
    }
    Ok(dir)
}

// Both Git and an interactive coding session may modify files. The Vell
// data tree, its parents and the machine's home/root are not code workspaces.
pub(crate) async fn code_workspace(
    storage: &Storage,
    id: &str,
    binding: &str,
) -> Result<LocalDirectory, String> {
    let dir = bound(storage, id, binding).await?;
    dir.verify()?;
    let data = storage.folders.root.canonicalize().map_err(|_| RESELECT)?;
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .and_then(|home| PathBuf::from(home).canonicalize().ok());
    if dir.path.parent().is_none()
        || data.starts_with(&dir.path)
        || (dir.path.starts_with(&data) && !dir.automatic())
        || home
            .as_ref()
            .is_some_and(|home| home.starts_with(&dir.path))
    {
        return Err("请选择 Vell 数据目录之外的独立代码目录。".into());
    }
    Ok(dir)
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
async fn prepare(storage: &Storage, id: &str, replace: Option<&str>) -> Result<Binding, String> {
    let previous = lookup(storage, id).await?;
    if let Some(binding) = replace {
        if previous
            .as_ref()
            .is_none_or(|d| d.binding != binding || d.automatic())
        {
            return Err(RESELECT.into());
        }
    } else if let Some(manual) = previous.as_ref().filter(|dir| !dir.automatic()) {
        // A missing external disk must not silently redirect the user's work.
        return Ok(manual.label());
    }
    let mut dir = storage.folders.project_code(id, true).await?;
    if let Some(old) = &previous {
        if old.automatic() && old.path == dir.path && old.identity == dir.identity {
            return Ok(old.label());
        }
    }
    dir.binding.insert_str(0, "auto-");
    match save(
        storage,
        id,
        &dir,
        previous.as_ref().map(|d| d.binding.as_str()),
    )
    .await
    {
        // Concurrent mounts of Git, experiments and Codex share the winning grant.
        Err(e) if replace.is_none() && e == RESELECT => {
            lookup(storage, id).await?.map(|d| d.label()).ok_or(e)
        }
        result => result.map(|_| dir.label()),
    }
}

#[tauri::command]
pub async fn experiment_directory(
    storage: State<'_, Storage>,
    project_id: String,
    prepare_project: Option<bool>,
) -> Result<Option<Binding>, String> {
    if prepare_project == Some(true) {
        return prepare(&storage, &project_id, None).await.map(Some);
    }
    // Tool previews only read metadata, without creating directories.
    Ok(lookup(&storage, &project_id).await?.map(|dir| dir.label()))
}

#[tauri::command]
pub async fn bind_experiment_directory<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    project_id: String,
    previous: Option<String>,
) -> Result<Option<Binding>, String> {
    let app = window.app_handle().clone();
    // A blocked automatic workspace (for example, a symlink) cannot be
    // presented as a usable binding. Allow an explicit folder selection to
    // replace that grant, still checking it again when the picker returns.
    let previous = match previous {
        None => lookup(&storage, &project_id)
            .await?
            .filter(LocalDirectory::automatic)
            .map(|dir| dir.binding),
        value => value,
    };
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
    if let (Some(previous), Some(console)) = (
        previous,
        app.try_state::<crate::assistant::coding::CodingState>(),
    ) {
        console.revoke(&previous);
    }
    Ok(Some(dir.label()))
}

#[tauri::command]
pub async fn forget_experiment_directory<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    project_id: String,
    binding: String,
) -> Result<Binding, String> {
    let next = prepare(&storage, &project_id, Some(&binding)).await?;
    if let Some(console) = window.try_state::<crate::assistant::coding::CodingState>() {
        console.revoke(&binding);
    }
    Ok(next)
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
    use crate::storage::{commit, folders::Batch};
    use std::fs::{create_dir, write};
    use tempfile::tempdir;

    async fn projects(db: &Storage, revision: i64, active: &str, a: &str, b: &str) {
        let data = serde_json::json!({"schema":1,"active":active,"projects":[
            {"id":a, "name":"实验", "codeSnapshots":[{"id":"s","name":"base","files":[]}]},
            {"id":b, "name":"实验"}
        ]});
        commit(db, Batch::new().unwrap(), revision, &data.to_string())
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn project_code_follows_active_project_and_keeps_manual_overrides() {
        let tmp = tempdir().unwrap();
        let path = tmp.path().join("data/vell.sqlite3");
        create_dir(tmp.path().join("data")).unwrap();
        let db = Storage::open(&path).await.unwrap();
        let a = Uuid::new_v4().to_string();
        let b = Uuid::new_v4().to_string();
        projects(&db, 0, &a, &a, &b).await;
        assert!(prepare(&db, &b, None).await.is_err());
        let (first, second) = tokio::join!(prepare(&db, &a, None), prepare(&db, &a, None));
        let label = first.unwrap();
        assert!(label.automatic);
        assert_eq!(label.binding, second.unwrap().binding);
        let root = code_workspace(&db, &a, &label.binding).await.unwrap().path;
        assert!(root.ends_with("Code/Workspace"));
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0);
        write(root.join("source.py"), "print(1)").unwrap();
        projects(&db, 1, &b, &a, &b).await;
        assert!(bound(&db, &a, &label.binding).await.is_err());
        let other = prepare(&db, &b, None).await.unwrap();
        assert_ne!(other.binding, label.binding);
        assert_ne!(
            code_workspace(&db, &b, &other.binding).await.unwrap().path,
            root
        );
        assert!(bound(&db, &b, &label.binding).await.is_err());
        projects(&db, 2, &a, &a, &b).await;
        let external = tmp.path().join("manual");
        create_dir(&external).unwrap();
        let manual = LocalDirectory::selected(&external).unwrap();
        save(&db, &a, &manual, Some(&label.binding)).await.unwrap();
        db.db.close().await;
        let db = Storage::open(&path).await.unwrap();
        let current = prepare(&db, &a, None).await.unwrap();
        assert!(!current.automatic);
        assert_eq!(current.binding, manual.binding);
        assert!(bound(&db, &a, &label.binding).await.is_err());
        let back = prepare(&db, &a, Some(&manual.binding)).await.unwrap();
        assert_ne!(back.binding, label.binding);
        assert!(bound(&db, &a, &manual.binding).await.is_err());
        assert_eq!(
            code_workspace(&db, &a, &back.binding).await.unwrap().path,
            root
        );
        assert!(root.join("source.py").is_file());
        let data = db.load().await.unwrap().data.unwrap();
        assert!(data.contains("codeSnapshots") && !data.contains("source.py"));
        let mut forged = LocalDirectory::selected(root.parent().unwrap()).unwrap();
        forged.binding.insert_str(0, "auto-");
        save(&db, &a, &forged, Some(&back.binding)).await.unwrap();
        assert!(code_workspace(&db, &a, &forged.binding).await.is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn automatic_directory_rejects_symlink_substitution() {
        let tmp = tempdir().unwrap();
        let db = Storage::open(&tmp.path().join("vell.sqlite3"))
            .await
            .unwrap();
        let id = Uuid::new_v4().to_string();
        projects(&db, 0, &id, &id, "b").await;
        let dir = prepare(&db, &id, None).await.unwrap();
        let root = bound(&db, &id, &dir.binding).await.unwrap().path;
        let moved = tmp.path().join("moved");
        std::fs::rename(&root, &moved).unwrap();
        std::os::unix::fs::symlink(&moved, &root).unwrap();
        assert!(prepare(&db, &id, None).await.is_err());
        assert!(code_workspace(&db, &id, &dir.binding).await.is_err());
    }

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
        assert!(prepare(&db, &id, Some(&a.binding)).await.is_err());
        assert_eq!(prepare(&db, &id, None).await.unwrap().binding, b.binding);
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
