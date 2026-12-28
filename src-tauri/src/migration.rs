//! Opt-in, read-only inspection of a closed Xiaoyan library. No discovery of user directories.
use crate::{
    backup::{add_pdf, commit, selected, CHANGED, STORE},
    storage::Storage,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::{Sqlite, Transaction};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};
use tauri::{State, Window};
#[path = "migration_files.rs"]
mod files;
use files::managed_pdf;

#[path = "migration_rows.rs"]
mod rows;
const INVALID: &str = "无法读取小妍数据表，请选择已关闭的 research_copilot.db 或 xiaoyan.db 副本。";
const TYPES: &[&str] = &["db", "sqlite", "sqlite3"];
type Record = BTreeMap<&'static str, String>;

#[derive(Default, Serialize)]
pub struct Legacy {
    edition: &'static str,
    bytes: u64,
    counts: BTreeMap<&'static str, i64>,
    rows: BTreeMap<&'static str, Vec<Record>>,
    token: String,
}

async fn inspect(
    path: &Path,
    pdfs: bool,
    mut target: Option<&mut Transaction<'_, Sqlite>>,
) -> Result<Legacy, String> {
    let mut data = rows::read(path).await?;
    let parent = path.parent().ok_or(INVALID)?;
    let mut stored = BTreeSet::new();
    if let Some(papers) = data.rows.get_mut("papers") {
        for paper in papers {
            let raw = paper.remove("file_path").unwrap_or_default();
            let known = paper.remove("file_sha256").filter(|hash| !hash.is_empty());
            if !pdfs || raw.is_empty() {
                paper.insert(
                    "issue",
                    if raw.is_empty() { "missing" } else { "skipped" }.into(),
                );
                continue;
            }
            match managed_pdf(parent, &raw, &paper["id"], known.as_deref()).await {
                Ok((name, id, bytes)) => {
                    paper.insert("pdfName", name);
                    paper.insert("pdfSize", bytes.len().to_string());
                    if let Some(tx) = target.as_mut() {
                        if stored.insert(id.clone()) {
                            add_pdf(tx, &id, bytes).await?
                        }
                    }
                    paper.insert("pdfId", id);
                }
                Err(reason) => {
                    paper.insert("issue", reason.into());
                }
            }
        }
    }
    data.token = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&data).map_err(|_| INVALID)?)
    );
    Ok(data)
}

#[tauri::command]
pub async fn preview_migration<R: tauri::Runtime>(
    window: Window<R>,
    path: PathBuf,
    pdfs: bool,
) -> Result<Legacy, String> {
    selected(&window, &path, TYPES).await?;
    inspect(&path, pdfs, None).await
}

#[tauri::command]
pub async fn apply_migration<R: tauri::Runtime>(
    window: Window<R>,
    storage: State<'_, Storage>,
    path: PathBuf,
    pdfs: bool,
    token: String,
    revision: i64,
    data: String,
) -> Result<i64, String> {
    selected(&window, &path, TYPES).await?;
    apply(&storage, &path, pdfs, &token, revision, &data).await
}

async fn apply(
    storage: &Storage,
    path: &Path,
    pdfs: bool,
    token: &str,
    revision: i64,
    data: &str,
) -> Result<i64, String> {
    let mut tx = storage.db.begin().await.map_err(|_| STORE)?;
    if inspect(path, pdfs, Some(&mut tx)).await?.token != token {
        return Err(CHANGED.into());
    }
    commit(tx, revision, data).await
}

#[cfg(test)]
#[path = "migration_tests.rs"]
mod tests;
