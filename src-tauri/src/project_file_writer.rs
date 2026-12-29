//! Stage every changed file beside its destination. Publish the transaction
//! record last, then replay it in order, with Workspace.json as the last move.
//! Interrupted transactions are finished before another reader takes the lock.
use super::{CONFLICT, INVALID, STORE};
use crate::local_directory::{Directory, Kind};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{self, Read, Write},
    sync::Arc,
};
use uuid::Uuid;

pub(super) const SECTIONS: &[&str] = &[
    "Papers",
    "Notes",
    "Drafts",
    "Plans",
    "Figures",
    "MindMaps",
    "Experiments",
    "Code",
    "Submissions",
    "Attachments",
];
pub(super) const CATALOG: &str = "Workspace.json";
const JOURNAL: &str = "Journal.json";
const LIMIT: u64 = 128 * 1024 * 1024;
pub(super) type Hashes = BTreeMap<String, String>;
pub(super) type Dir = Arc<Directory>;
pub(super) fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub(super) fn directory(parent: &Dir, name: &str, create: bool) -> Result<Dir, String> {
    match parent.child(name, false) {
        Ok(d) => Ok(Arc::new(d)),
        Err(e) if create && e.kind() == io::ErrorKind::NotFound => parent
            .child(name, true)
            .map(Arc::new)
            .map_err(|_| STORE.into()),
        Err(_) => Err(STORE.into()),
    }
}
pub(super) fn folder(s: &str) -> bool {
    s.len() <= 64
        && s.rsplit_once('-').is_some_and(|(label, id)| {
            !label.is_empty() && id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit())
        })
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
}
fn component(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('.')
        && !s.ends_with(['.', ' '])
        && s.len() <= 200
        && !s.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !s.chars().any(char::is_control)
}
pub(super) fn path_allowed(path: &str) -> bool {
    path == "Project.json"
        || path.split_once('/').is_some_and(|(dir, file)| {
            SECTIONS.contains(&dir)
                && component(file)
                && (matches!(
                    path,
                    "Papers/Library.json" | "Notes/Index.json" | "Submissions/Venues.json"
                ) || (file.split_once('-').is_some_and(|(id, _)| {
                    id.len() == 12 && id.bytes().all(|b| b.is_ascii_hexdigit())
                }) && [".json", ".md", ".pdf", ".png"]
                    .iter()
                    .any(|ext| file.ends_with(ext))))
        })
}
fn temp() -> String {
    format!(".vell-{}.tmp", Uuid::new_v4())
}
fn stage(dir: &Dir, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() as u64 > LIMIT {
        return Err(STORE.into());
    }
    let name = temp();
    let mut f = dir.create(&name).map_err(|_| STORE)?;
    if f.write_all(bytes).and_then(|_| f.sync_all()).is_err() {
        drop(f);
        let _ = dir.unlink(&name);
        return Err(STORE.into());
    }
    Ok(name)
}
pub(super) fn bytes(dir: &Dir, name: &str) -> Result<Option<Vec<u8>>, String> {
    match dir.kind(name) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Ok(Kind::File(n)) if n <= LIMIT => {
            let mut data = Vec::with_capacity(n as usize);
            dir.read(name)
                .map_err(|_| INVALID)?
                .take(LIMIT + 1)
                .read_to_end(&mut data)
                .map_err(|_| INVALID)?;
            if data.len() as u64 != n {
                return Err(CONFLICT.into());
            }
            Ok(Some(data))
        }
        _ => Err(INVALID.into()),
    }
}
fn hash(dir: &Dir, name: &str) -> Result<Option<String>, String> {
    Ok(bytes(dir, name)?.map(|b| digest(&b)))
}
pub(super) fn atomic(dir: &Dir, name: &str, data: &[u8], replace: bool) -> Result<(), String> {
    let tmp = stage(dir, data)?;
    if dir.publish(&tmp, name, replace).is_err() {
        let _ = dir.unlink(&tmp);
        return Err(STORE.into());
    }
    dir.sync().map_err(|_| STORE.into())
}

#[derive(Serialize, Deserialize)]
struct Change {
    project: String,
    path: String,
    before: Option<String>,
    after: Option<String>,
    temp: Option<String>,
}
pub(super) struct Files {
    pub root: Dir,
    dirs: BTreeMap<(String, String), Dir>,
    ops: Vec<Change>,
    published: bool,
}
impl Files {
    pub fn open(root: Dir) -> Result<Self, String> {
        let mut files = Self {
            root,
            dirs: BTreeMap::new(),
            ops: vec![],
            published: false,
        };
        if let Some(data) = bytes(&files.root, JOURNAL)? {
            let changes: Vec<Change> = serde_json::from_slice(&data).map_err(|_| INVALID)?;
            files.apply(&changes)?;
        }
        Ok(files)
    }
    pub fn project(&mut self, id: &str, create: bool) -> Result<Dir, String> {
        if !folder(id) {
            return Err(INVALID.into());
        }
        let key = (id.into(), String::new());
        if let Some(d) = self.dirs.get(&key) {
            return Ok(d.clone());
        }
        let dir = directory(&self.root, id, create)?;
        self.dirs.insert(key, dir.clone());
        Ok(dir)
    }
    pub fn prepare(&mut self, id: &str) -> Result<(), String> {
        let project = self.project(id, true)?;
        for &section in SECTIONS {
            let d = directory(&project, section, true)?;
            self.dirs.insert((id.into(), section.into()), d);
        }
        project.sync().map_err(|_| STORE.into())
    }
    fn target<'a>(&mut self, project: &str, path: &'a str) -> Result<(Dir, &'a str), String> {
        if project == "Pending" && crate::attachment::valid_id(path) {
            return Ok((directory(&self.root, "Pending", true)?, path));
        }
        if project.is_empty() && path == CATALOG {
            return Ok((self.root.clone(), CATALOG));
        }
        if !path_allowed(path) {
            return Err(INVALID.into());
        }
        let project_dir = self.project(project, false)?;
        let Some((section, name)) = path.split_once('/') else {
            return Ok((project_dir, path));
        };
        let key = (project.into(), section.into());
        if !self.dirs.contains_key(&key) {
            self.dirs
                .insert(key.clone(), directory(&project_dir, section, false)?);
        }
        Ok((self.dirs[&key].clone(), name))
    }
    pub fn read(&mut self, project: &str, path: &str) -> Result<Option<Vec<u8>>, String> {
        let (dir, name) = self.target(project, path)?;
        bytes(&dir, name)
    }
    pub fn existing(&mut self, project: &str, path: &str) -> Result<bool, String> {
        let (dir, name) = self.target(project, path)?;
        match dir.kind(name) {
            Ok(Kind::File(_)) => Ok(true),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
            _ => Err(INVALID.into()),
        }
    }
    pub fn write(
        &mut self,
        project: &str,
        path: &str,
        before: Option<&str>,
        data: Option<&[u8]>,
    ) -> Result<(), String> {
        let after = data.map(digest);
        if before == after.as_deref() {
            return Ok(());
        }
        let (dir, name) = self.target(project, path)?;
        let actual = hash(&dir, name)?;
        // An unrelated or filesystem-aliased file must not silently become
        // managed, even when its contents happen to match.
        if actual == after && (before.is_some() || project == "Pending") {
            return Ok(());
        }
        if actual.as_deref() != before {
            return Err(CONFLICT.into());
        }
        let temp = data.map(|data| stage(&dir, data)).transpose()?;
        self.ops.push(Change {
            project: project.into(),
            path: path.into(),
            before: actual,
            after,
            temp,
        });
        Ok(())
    }
    fn apply(&mut self, ops: &[Change]) -> Result<(), String> {
        for op in ops {
            let (dir, name) = self.target(&op.project, &op.path)?;
            let actual = hash(&dir, name)?;
            if actual == op.after {
                continue;
            }
            if actual != op.before {
                return Err(CONFLICT.into());
            }
            match (&op.temp, &op.after) {
                (Some(tmp), Some(_))
                    if tmp
                        .strip_prefix(".vell-")
                        .and_then(|s| s.strip_suffix(".tmp"))
                        .is_some_and(|s| Uuid::try_parse(s).is_ok()) =>
                {
                    if hash(&dir, tmp)? != op.after {
                        return Err(INVALID.into());
                    }
                    dir.publish(tmp, name, op.before.is_some())
                        .map_err(|_| STORE)?;
                }
                (None, None) if !op.project.is_empty() && op.path != "Project.json" => {
                    dir.unlink(name).map_err(|_| STORE)?
                }
                _ => return Err(INVALID.into()),
            }
            dir.sync().map_err(|_| STORE)?;
        }
        self.root.unlink(JOURNAL).map_err(|_| STORE)?;
        self.root.sync().map_err(|_| STORE.into())
    }
    pub fn commit(&mut self) -> Result<(), String> {
        if self.ops.is_empty() {
            return Ok(());
        }
        for op in &self.ops {
            if let Some(d) = self.dirs.get(&(
                op.project.clone(),
                op.path.split_once('/').map_or("", |p| p.0).into(),
            )) {
                d.sync().map_err(|_| STORE)?;
            }
        }
        let data = serde_json::to_vec(&self.ops).map_err(|_| STORE)?;
        // A published journal owns the staged files, including when a final sync fails.
        let tmp = stage(&self.root, &data)?;
        self.root.publish(&tmp, JOURNAL, false).map_err(|_| STORE)?;
        self.published = true;
        self.root.sync().map_err(|_| STORE)?;
        let ops = std::mem::take(&mut self.ops);
        self.apply(&ops)
    }
}
impl Drop for Files {
    fn drop(&mut self) {
        if !self.published {
            for op in std::mem::take(&mut self.ops) {
                if let Some(tmp) = op.temp {
                    if let Ok((dir, _)) = self.target(&op.project, &op.path) {
                        let _ = dir.unlink(&tmp);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replays_committed_journal_after_an_interrupted_publish() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = Arc::new(Directory::root(tmp.path()).unwrap());
        let mut files = Files::open(dir.clone()).unwrap();
        let project = "Test-1234567890abcdef";
        files.prepare(project).unwrap();
        files
            .write(project, "Project.json", None, Some(b"first"))
            .unwrap();
        files.write("", CATALOG, None, Some(b"last")).unwrap();
        let log = serde_json::to_vec(&files.ops).unwrap();
        atomic(&dir, JOURNAL, &log, false).unwrap();
        files.published = true;
        let first = files.ops[0].temp.clone().unwrap();
        files
            .project(project, false)
            .unwrap()
            .publish(&first, "Project.json", false)
            .unwrap();
        drop(files);
        let mut recovered = Files::open(dir.clone()).unwrap();
        assert_eq!(
            recovered.read(project, "Project.json").unwrap().unwrap(),
            b"first"
        );
        assert_eq!(bytes(&dir, CATALOG).unwrap().unwrap(), b"last");
        assert!(bytes(&dir, JOURNAL).unwrap().is_none());
    }
}
