//! File-backed workspace. No SQLite transaction, index or cache is needed to
//! reconstruct any project. Each command takes the same cross-process lock.
use super::{projects, Storage, Workspace, CONFLICT, INVALID, STORE};
use crate::local_directory::Directory;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    SqlitePool,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    io,
    path::{Path, PathBuf},
    sync::Arc,
};
use writer::{digest, directory, Files, Hashes, CATALOG};
#[path = "project_file_layout.rs"]
mod layout;
#[path = "project_media.rs"]
mod media;
#[cfg(test)]
#[path = "project_folder_tests.rs"]
mod tests;
#[path = "project_file_writer.rs"]
mod writer;
pub(crate) use media::Batch;

const STALE: &str = "当前项目已切换，请重新打开项目目录。";
#[derive(Clone)]
pub(crate) struct ProjectFolders {
    pub(crate) root: PathBuf,
    index: SqlitePool,
}
#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Catalog {
    version: u8,
    revision: i64,
    workspace: Option<Value>,
    projects: BTreeMap<String, Entry>,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Entry {
    folder: String,
    revision: i64,
    fingerprint: String,
}
struct Session {
    fs: Files,
    index: SqlitePool,
    root: PathBuf,
    catalog: Catalog,
    before: Option<String>,
    runtime: tokio::runtime::Handle,
    bound: BTreeSet<String>,
    media_changed: bool,
}
fn folder_name(id: &str, name: &str) -> String {
    let token = name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let label = if token.is_empty() {
        "Project"
    } else {
        &token[..token.len().min(32)]
    };
    format!(
        "{}-{}",
        label.trim_end_matches('-'),
        &digest(id.as_bytes())[..16]
    )
}
fn fingerprint(files: &Hashes) -> String {
    digest(&serde_json::to_vec(files).expect("strings are serializable"))
}
fn ids(header: &Value) -> Result<Vec<String>, String> {
    if header["schema"] != 1 {
        return Ok(vec![]);
    }
    let mut seen = BTreeSet::new();
    let mut order = vec![];
    for value in header["projects"].as_array().ok_or(INVALID)? {
        let id = value.as_str().filter(|s| !s.is_empty()).ok_or(INVALID)?;
        if !seen.insert(id) {
            return Err(INVALID.into());
        }
        order.push(id.to_owned());
    }
    if !seen.contains(header["active"].as_str().ok_or(INVALID)?) {
        return Err(INVALID.into());
    }
    Ok(order)
}

impl ProjectFolders {
    pub(super) fn new(path: &Path) -> Result<Self, String> {
        let mut root = path.parent().ok_or(STORE)?.to_path_buf();
        // Alternate database profiles must not share a workspace.
        if path.file_name().is_none_or(|n| n != "vell.sqlite3") {
            root.push(format!(
                "Profile-{}",
                &digest(path.file_name().ok_or(STORE)?.as_encoded_bytes())[..16]
            ));
            std::fs::create_dir_all(&root).map_err(|_| STORE)?;
        }
        let opts = SqliteConnectOptions::new()
            .filename(root.join("Index.sqlite3"))
            .create_if_missing(true);
        let index = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_lazy_with(opts);
        Ok(Self { root, index })
    }
    async fn locked<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Session) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let root = self.root.clone();
        let index = self.index.clone();
        let runtime = tokio::runtime::Handle::current();
        tokio::task::spawn_blocking(move || {
            let base = Arc::new(Directory::root(&root).map_err(|_| STORE)?);
            let lock = base
                .create("projects.lock")
                .or_else(|_| base.read("projects.lock"))
                .map_err(|_| STORE)?;
            lock.lock().map_err(|_| STORE)?;
            let project_dir = directory(&base, "Projects", true)?;
            let fs = Files::open(project_dir)?;
            let raw = writer::bytes(&fs.root, CATALOG)?;
            let before = raw.as_deref().map(digest);
            let catalog = match raw {
                None => Catalog {
                    version: 1,
                    ..Default::default()
                },
                Some(data) => {
                    let catalog: Catalog = serde_json::from_slice(&data).map_err(|_| INVALID)?;
                    let order = ids(catalog.workspace.as_ref().unwrap_or(&Value::Null))?;
                    if catalog.version != 1
                        || catalog.revision < 0
                        || order.len() != catalog.projects.len()
                        || order.iter().any(|id| {
                            catalog.projects.get(id).is_none_or(|e| {
                                !writer::folder(&e.folder)
                                    || !e
                                        .folder
                                        .ends_with(&format!("-{}", &digest(id.as_bytes())[..16]))
                                    || e.revision > catalog.revision
                            })
                        })
                    {
                        return Err(INVALID.into());
                    }
                    catalog
                }
            };
            let mut session = Session {
                root,
                index,
                runtime,
                fs,
                catalog,
                before,
                bound: BTreeSet::new(),
                media_changed: false,
            };
            f(&mut session)
        })
        .await
        .map_err(|_| STORE)?
    }
    pub(super) async fn bootstrap(&self) -> Result<(), String> {
        self.locked(|s| {
            if s.before.is_none() {
                // Never hide existing projects behind a new, empty catalog.
                let names = s.fs.root.names(usize::MAX).map_err(|_| STORE)?;
                if names.iter().any(|name| writer::folder(name)) {
                    return Err(INVALID.into());
                }
                s.publish()?;
            }
            s.reindex();
            Ok(())
        })
        .await
    }
    pub(super) async fn load(&self) -> Result<Workspace, String> {
        self.locked(|s| s.load()).await
    }
    // Code also holds Vell's indexed snapshots. Only its dedicated working
    // tree may be passed to Git or Codex, never the project or Code itself.
    pub(crate) async fn project_code(
        &self,
        id: &str,
        create: bool,
    ) -> Result<crate::experiment::LocalDirectory, String> {
        let id = id.to_owned();
        self.locked(move |s| {
            if s.catalog
                .workspace
                .as_ref()
                .is_none_or(|v| v["active"] != id)
            {
                return Err(STALE.into());
            }
            let entry = s.catalog.projects.get(&id).ok_or(STALE)?;
            let project = s.fs.project(&entry.folder, false)?;
            let code = directory(&project, "Code", create)?;
            let workspace = directory(&code, "Workspace", create)?;
            let path = s
                .root
                .join("Projects")
                .join(&entry.folder)
                .join("Code")
                .join("Workspace");
            let selected = crate::experiment::LocalDirectory::selected(&path)?;
            if workspace.identity().map_err(|_| STORE)? != selected.identity {
                return Err(STORE.into());
            }
            Ok(selected)
        })
        .await
    }
    pub(super) async fn save(
        &self,
        revision: i64,
        data: String,
        batch: Option<Batch>,
    ) -> Result<i64, String> {
        self.locked(move |s| {
            if s.before.is_none() || s.catalog.revision != revision {
                return Err(CONFLICT.into());
            }
            let next = revision.checked_add(1).ok_or(INVALID)?;
            let value = serde_json::from_str::<Value>(&data).map_err(|_| INVALID)?;
            s.replace(value, next, batch.as_ref())?;
            s.reindex();
            Ok(next)
        })
        .await
    }
    pub(super) async fn delta(
        &self,
        base: i64,
        updates: Vec<projects::Delta>,
        active: Option<String>,
    ) -> Result<i64, String> {
        self.locked(move |s| {
            if s.before.is_none() || s.catalog.revision < base || s.catalog.projects.is_empty() {
                return Err(CONFLICT.into());
            }
            if let Some(id) = active {
                if !s.catalog.projects.contains_key(&id) {
                    return Err(CONFLICT.into());
                }
                s.catalog.workspace.as_mut().ok_or(INVALID)?["active"] = Value::String(id);
            }
            let next = s.catalog.revision.checked_add(1).ok_or(INVALID)?;
            let mut changes = vec![];
            let mut seen = BTreeSet::new();
            for edit in updates {
                let id = edit.id.clone();
                let entry = s.catalog.projects.get(&id).ok_or(CONFLICT)?.clone();
                if entry.revision > base || !seen.insert(id.clone()) {
                    return Err(CONFLICT.into());
                }
                let (mut project, old, media) = s.current(&id, &entry)?;
                let content = projects::patch(&mut project, edit)?;
                let updated = s.stage(
                    project,
                    &entry.folder,
                    if content { next } else { entry.revision },
                    old,
                    media,
                    None,
                )?;
                changes.push((id, updated));
            }
            s.catalog.projects.extend(changes);
            s.catalog.revision = next;
            s.publish()?;
            if s.media_changed {
                s.reindex();
            }
            Ok(next)
        })
        .await
    }
}

impl Session {
    fn current(&mut self, id: &str, entry: &Entry) -> Result<(Value, Hashes, Hashes), String> {
        let (body, files, media) = layout::decode(&mut self.fs, &entry.folder, id)?;
        if fingerprint(&files) != entry.fingerprint {
            return Err(CONFLICT.into());
        }
        Ok((body, files, media))
    }
    fn load(&mut self) -> Result<Workspace, String> {
        if self.before.is_none() {
            return Err(INVALID.into());
        }
        let mut data = self.catalog.workspace.clone();
        let mut changed = false;
        if let Some(header) = data.as_mut().filter(|v| v["schema"] == 1) {
            let mut projects = vec![];
            for id in ids(header)? {
                let entry = self.catalog.projects.get_mut(&id).ok_or(INVALID)?;
                let (project, hashes, _) = layout::decode(&mut self.fs, &entry.folder, &id)?;
                let stamp = fingerprint(&hashes);
                if stamp != entry.fingerprint {
                    entry.fingerprint = stamp;
                    entry.revision = self.catalog.revision.checked_add(1).ok_or(INVALID)?;
                    changed = true
                }
                projects.push(project)
            }
            header["projects"] = Value::Array(projects);
        }
        if changed {
            self.catalog.revision += 1;
            self.publish()?;
            self.reindex();
        }
        Ok(Workspace {
            revision: self.catalog.revision,
            data: data.map(|v| v.to_string()),
        })
    }
    fn publish(&mut self) -> Result<(), String> {
        let data = serde_json::to_vec_pretty(&self.catalog).map_err(|_| INVALID)?;
        self.fs
            .write("", CATALOG, self.before.as_deref(), Some(&data))?;
        self.fs.commit()?;
        self.clear_bound();
        self.before = Some(digest(&data));
        Ok(())
    }
    fn available(&self, id: &str, name: &str) -> Result<String, String> {
        let proposed = folder_name(id, name);
        let (prefix, hash) = proposed.rsplit_once('-').ok_or(INVALID)?;
        for n in 1..=100 {
            let candidate = if n == 1 {
                proposed.clone()
            } else {
                format!("{prefix}-{n}-{hash}")
            };
            match self.fs.root.kind(&candidate) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(candidate),
                Ok(_) => continue, // never adopt an unrelated directory
                Err(_) => return Err(STORE.into()),
            }
        }
        Err(STORE.into())
    }
    fn replace(
        &mut self,
        mut header: Value,
        next: i64,
        batch: Option<&Batch>,
    ) -> Result<(), String> {
        if !header.is_object() {
            return Err(INVALID.into());
        }
        let mut projects = BTreeMap::new();
        if header["schema"] == 1 {
            let mut order = vec![];
            for project in header["projects"].as_array_mut().ok_or(INVALID)? {
                let id = project["id"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .ok_or(INVALID)?
                    .to_owned();
                if projects.contains_key(&id) {
                    return Err(INVALID.into());
                }
                let (folder, old, media) =
                    if let Some(entry) = self.catalog.projects.get(&id).cloned() {
                        let (_, files, media) = self.current(&id, &entry)?;
                        (entry.folder, files, media)
                    } else {
                        (
                            self.available(&id, project["name"].as_str().unwrap_or(""))?,
                            Hashes::new(),
                            Hashes::new(),
                        )
                    };
                let entry = self.stage(project.take(), &folder, next, old, media, batch)?;
                projects.insert(id.clone(), entry);
                order.push(Value::String(id))
            }
            header["projects"] = Value::Array(order);
            ids(&header)?;
        } else if !self.catalog.projects.is_empty() {
            return Err(INVALID.into());
        }
        // An unbound import has no project to own its bytes yet.
        if projects.is_empty() {
            if let Some(batch) = batch {
                for id in &batch.ids {
                    let bytes = batch.read(id)?;
                    self.fs.write("Pending", id, None, Some(&bytes))?;
                }
            }
        }
        self.catalog = Catalog {
            version: 1,
            workspace: Some(header),
            revision: next,
            projects,
        };
        self.publish()
    }
    fn stage(
        &mut self,
        project: Value,
        folder: &str,
        revision: i64,
        mut old: Hashes,
        previous: Hashes,
        batch: Option<&Batch>,
    ) -> Result<Entry, String> {
        let bundle = layout::encode(project, &old, &previous)?;
        self.fs.prepare(folder)?;
        let mut hashes = Hashes::new();
        for (path, body) in bundle.files {
            let prior = old.remove(&path);
            self.fs
                .write(folder, &path, prior.as_deref(), Some(&body))?;
            hashes.insert(path, digest(&body));
        }
        for (path, hash) in old {
            self.fs.write(folder, &path, Some(&hash), None)?;
        }
        if previous != bundle.media {
            self.media_changed = true;
            self.stage_media(folder, &previous, &bundle.media, batch)?;
        }
        Ok(Entry {
            folder: folder.into(),
            revision,
            fingerprint: fingerprint(&hashes),
        })
    }
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Report {
    directories: &'static [&'static str],
    files: usize,
    conflicts: usize,
}
#[tauri::command]
pub(crate) async fn open_project_folder(
    storage: tauri::State<'_, Storage>,
    project_id: String,
) -> Result<Report, String> {
    storage
        .folders
        .locked(move |s| {
            if s.catalog
                .workspace
                .as_ref()
                .is_none_or(|v| v["active"] != project_id)
            {
                return Err(STALE.into());
            }
            let entry = s.catalog.projects.get(&project_id).ok_or(STALE)?;
            let dir = s.fs.project(&entry.folder, false)?;
            let target = s.root.join("Projects").join(&entry.folder);
            let check = Directory::root(&target).map_err(|_| STORE)?;
            if dir.identity().map_err(|_| STORE)? != check.identity().map_err(|_| STORE)? {
                return Err(STORE.into());
            }
            let (_, hashes, media) = layout::decode(&mut s.fs, &entry.folder, &project_id)?;
            let mut missing = 0;
            for path in media.values() {
                if !s.fs.existing(&entry.folder, path)? {
                    missing += 1
                }
            }
            crate::experiment::reveal_directory(&target)?;
            Ok(Report {
                directories: writer::SECTIONS,
                files: hashes.len() + media.len() - missing,
                conflicts: missing,
            })
        })
        .await
}
