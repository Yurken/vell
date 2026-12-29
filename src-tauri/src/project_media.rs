//! Original PDFs and images are addressed by content hash. Before a newly
//! imported original has an owner, it lives in Pending. Backup restores use a
//! private temporary directory and join the workspace's single file commit.
use super::*;
use crate::attachment::valid_id;
use std::collections::BTreeSet;

pub(crate) struct Batch {
    pub(super) ids: BTreeSet<String>,
    dir: tempfile::TempDir,
}
impl Batch {
    pub(crate) fn new() -> Result<Self, String> {
        Ok(Self {
            ids: BTreeSet::new(),
            dir: tempfile::tempdir().map_err(|_| STORE)?,
        })
    }
    pub(crate) async fn put(&mut self, id: &str, bytes: Vec<u8>) -> Result<(), String> {
        if !valid_id(id) || digest(&bytes) != id {
            return Err(INVALID.into());
        }
        if self.ids.insert(id.into()) {
            tokio::fs::write(self.dir.path().join(id), bytes)
                .await
                .map_err(|_| STORE)?;
        }
        Ok(())
    }
    pub(super) fn read(&self, id: &str) -> Result<Vec<u8>, String> {
        if !self.ids.contains(id) {
            return Err(INVALID.into());
        }
        let data = std::fs::read(self.dir.path().join(id)).map_err(|_| STORE)?;
        if digest(&data) != id {
            return Err(INVALID.into());
        }
        Ok(data)
    }
}
fn inventory(fs: &mut Files, folder: &str) -> Result<Hashes, String> {
    #[derive(Deserialize)]
    struct Inventory {
        media: Hashes,
    }
    let raw = fs.read(folder, "Project.json")?.ok_or(INVALID)?;
    let list: Inventory = serde_json::from_slice(&raw).map_err(|_| INVALID)?;
    if list
        .media
        .iter()
        .any(|(id, path)| !layout::media_path(id, path))
    {
        return Err(INVALID.into());
    }
    Ok(list.media)
}
impl Session {
    // Index failure never invalidates a successful file commit. Lookups check
    // each hit against the current manifest and can fall back to scanning it.
    pub(super) fn reindex(&mut self) {
        let mut rows = vec![];
        for (id, entry) in &self.catalog.projects {
            let Ok(media) = inventory(&mut self.fs, &entry.folder) else {
                return;
            };
            rows.push((id, entry, media));
        }
        let _: Result<(), sqlx::Error> = self.runtime.block_on(async {
            let mut tx = self.index.begin().await?;
            sqlx::raw_sql(
                "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, folder TEXT UNIQUE);
                 CREATE TABLE IF NOT EXISTS media (id TEXT, folder TEXT, path TEXT, PRIMARY KEY(id,folder));
                 DELETE FROM media;
                 DELETE FROM projects;",
            )
            .execute(&mut *tx)
            .await?;
            for (id, entry, media) in rows {
                sqlx::query("INSERT INTO projects(id,folder) VALUES(?,?)")
                    .bind(id)
                    .bind(&entry.folder)
                    .execute(&mut *tx)
                    .await?;
                for (hash, path) in media {
                    sqlx::query("INSERT INTO media VALUES(?,?,?)")
                        .bind(hash)
                        .bind(&entry.folder)
                        .bind(path)
                        .execute(&mut *tx)
                        .await?;
                }
            }
            tx.commit().await
        });
    }
    fn locations(&mut self, id: &str) -> Vec<(String, String)> {
        let hits = self
            .runtime
            .block_on(
                sqlx::query_as::<_, (String, String)>("SELECT folder,path FROM media WHERE id=?")
                    .bind(id)
                    .fetch_all(&self.index),
            )
            .unwrap_or_default();
        let mut paths = vec![];
        for (folder, path) in hits {
            if self.catalog.projects.values().any(|e| e.folder == folder)
                && inventory(&mut self.fs, &folder).is_ok_and(|m| m.get(id) == Some(&path))
            {
                paths.push((folder, path))
            }
        }
        if paths.is_empty() {
            for entry in self.catalog.projects.values() {
                if let Some(path) = inventory(&mut self.fs, &entry.folder)
                    .ok()
                    .and_then(|mut m| m.remove(id))
                {
                    paths.push((entry.folder.clone(), path));
                }
            }
        }
        paths
    }
    fn pending(&self, id: &str) -> Result<Option<Vec<u8>>, String> {
        if !valid_id(id) {
            return Err(INVALID.into());
        }
        match self.fs.root.child("Pending", false) {
            Ok(dir) => writer::bytes(&Arc::new(dir), id),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(INVALID.into()),
        }
    }
    fn original(&mut self, id: &str) -> Result<Option<Vec<u8>>, String> {
        if !valid_id(id) {
            return Err(INVALID.into());
        }
        let mut damaged = None;
        for (dir, path) in self.locations(id) {
            if let Some(data) = self.fs.read(&dir, &path)? {
                if digest(&data) == id {
                    return Ok(Some(data));
                }
                damaged = Some(data);
            }
        }
        Ok(self.pending(id)?.or(damaged))
    }
    pub(super) fn stage_media(
        &mut self,
        folder: &str,
        previous: &Hashes,
        media: &Hashes,
        batch: Option<&Batch>,
    ) -> Result<(), String> {
        for (id, path) in media {
            if previous.get(id) == Some(path) && self.fs.existing(folder, path)? {
                continue;
            }
            let data = if let Some(batch) = batch.filter(|b| b.ids.contains(id)) {
                Some(batch.read(id)?)
            } else if let Some(data) = self.pending(id)? {
                self.bound.insert(id.clone());
                Some(data)
            } else {
                self.original(id)?
            };
            if let Some(data) = data {
                if digest(&data) != *id {
                    return Err(INVALID.into());
                }
                self.fs.write(folder, path, None, Some(&data))?;
            } else if previous.contains_key(id) && previous[id] != *path {
                return Err(INVALID.into());
            }
        }
        for (id, path) in previous {
            if media.get(id) != Some(path) {
                self.fs.write(folder, path, Some(id), None)?;
            }
        }
        Ok(())
    }
    pub(super) fn clear_bound(&mut self) {
        if self.bound.is_empty() {
            return;
        }
        if let Ok(dir) = directory(&self.fs.root, "Pending", false) {
            for id in &self.bound {
                if writer::bytes(&dir, id)
                    .ok()
                    .flatten()
                    .is_some_and(|v| digest(&v) == *id)
                {
                    let _ = dir.unlink(id);
                }
            }
        }
    }
}
impl ProjectFolders {
    pub(crate) async fn read_media(&self, id: &str) -> Result<Vec<u8>, String> {
        let id = id.to_owned();
        self.locked(move |s| {
            s.original(&id)?
                .ok_or_else(|| "原件缺失，请重新导入原文件。".into())
        })
        .await
    }
    pub(crate) async fn store_media(&self, id: &str, bytes: Vec<u8>) -> Result<(), String> {
        if !valid_id(id) {
            return Err(INVALID.into());
        }
        let id = id.to_owned();
        self.locked(move |s| {
            if digest(&bytes) != id {
                return Err(INVALID.into());
            }
            let mut found = false;
            for (dir, path) in s.locations(&id) {
                found = true;
                let old = s.fs.read(&dir, &path)?.map(|b| digest(&b));
                // Explicit re-import repairs a missing or corrupted original.
                s.fs.write(&dir, &path, old.as_deref(), Some(&bytes))?;
            }
            if found {
                return s.fs.commit();
            }
            let pending = directory(&s.fs.root, "Pending", true)?;
            let before = writer::bytes(&pending, &id)?;
            if before.as_deref() != Some(bytes.as_slice()) {
                writer::atomic(&pending, &id, &bytes, before.is_some())?
            }
            Ok(())
        })
        .await
    }
    #[cfg(test)]
    pub(crate) async fn stored_ids(&self) -> BTreeSet<String> {
        self.locked(|s| {
            let mut ids = BTreeSet::new();
            for entry in s.catalog.projects.values() {
                for (id, path) in inventory(&mut s.fs, &entry.folder)? {
                    if s.fs.existing(&entry.folder, &path)? {
                        ids.insert(id);
                    }
                }
            }
            if let Ok(dir) = directory(&s.fs.root, "Pending", false) {
                ids.extend(
                    dir.names(4096)
                        .unwrap()
                        .into_iter()
                        .filter(|id| valid_id(id)),
                );
            }
            Ok(ids)
        })
        .await
        .unwrap()
    }
}
