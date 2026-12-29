//! The legacy path identifies a managed name only. Never enumerate folders,
//! follow the old absolute path, or expose a path to the renderer.
use super::{files, Legacy, Record, ATTACHMENTS};
use crate::{
    attachment::{verified_png, MAX_PNG},
    backup::add_blob,
    local_directory::{Directory, Kind},
    pdf::checked_digest,
};
use sha2::{Digest, Sha256};
use sqlx::{Sqlite, Transaction};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{self, Read},
    path::Path,
    sync::Arc,
};

const MAX_FILES: usize = 500;
const MAX_BYTES: u64 = 512 * 1024 * 1024;
const MAX_PDF: u64 = 128 * 1024 * 1024;
type Checked<T> = Result<T, &'static str>;
#[path = "migration_images.rs"]
mod images;

struct Source {
    name: String,
    kind: &'static str,
    limit: u64,
}

fn rooted(path: &str) -> bool {
    path.starts_with('/')
        || matches!(path.as_bytes(), [letter, b':', b'/', ..] if letter.is_ascii_alphabetic())
}

// Some old labels are themselves absolute filenames. Keep ordinary free text.
fn label_only(label: &mut String) {
    let path = files::normalized(label.trim());
    if rooted(&path) || path.starts_with("file:/") || path.starts_with("~/") {
        *label = path.rsplit('/').next().unwrap_or_default().to_owned();
    }
}

fn source(raw: &str, id: &str) -> Checked<Source> {
    if raw.is_empty() {
        return Err("missing");
    }
    let path = files::normalized(raw);
    let (dir, name) = path.rsplit_once('/').ok_or("outside")?;
    if !files::uuid(id)
        || path.chars().any(char::is_control)
        || dir.split('/').any(|part| matches!(part, "." | ".."))
        || dir.rsplit('/').next() != Some(ATTACHMENTS)
        || !(dir == ATTACHMENTS || rooted(&path))
    {
        return Err("outside");
    }
    let (stem, ext) = name.rsplit_once('.').ok_or("outside")?;
    if stem != id || !ext.bytes().all(|c| c.is_ascii_alphanumeric()) {
        return Err("outside");
    }
    let (kind, limit) = match ext.to_ascii_lowercase().as_str() {
        "png" => ("png", MAX_PNG as u64),
        "jpg" | "jpeg" => ("jpeg", MAX_PNG as u64),
        "webp" => ("webp", MAX_PNG as u64),
        "pdf" => ("pdf", MAX_PDF),
        _ => return Err("unsupported"),
    };
    Ok(Source {
        name: name.to_owned(),
        kind,
        limit,
    })
}

fn inaccessible(error: io::Error) -> &'static str {
    if error.kind() == io::ErrorKind::PermissionDenied {
        "outside"
    } else {
        "missing"
    }
}

#[derive(Clone, Copy)]
struct Budget {
    files: usize,
    bytes: u64,
}

impl Budget {
    // Charge even corrupt input and failed reads, before allocating a buffer.
    fn read(&mut self, parent: &Path, item: &Source) -> Checked<Vec<u8>> {
        if self.files == 0 || self.bytes == 0 {
            return Err("limit");
        }
        self.files -= 1;
        let root = Arc::new(Directory::root(parent).map_err(inaccessible)?);
        let folder = root.child(ATTACHMENTS, false).map_err(inaccessible)?;
        let Kind::File(size) = folder.kind(&item.name).map_err(inaccessible)? else {
            return Err("outside");
        };
        if size == 0 {
            return Err("invalid");
        }
        if size > item.limit {
            return Err("large");
        }
        if size > self.bytes {
            return Err("limit");
        }
        self.bytes -= size;
        let file = folder.read(&item.name).map_err(inaccessible)?;
        let before = file.metadata().map_err(inaccessible)?;
        let expected = parent
            .canonicalize()
            .map_err(inaccessible)?
            .join(ATTACHMENTS)
            .join(&item.name);
        let check = || -> Checked<()> {
            #[cfg(any(target_os = "macos", windows))]
            if !crate::pdf::matches_handle(&file, &expected) {
                return Err("outside");
            }
            let meta = file.metadata().map_err(inaccessible)?;
            if meta.len() != size
                || meta.modified().ok() != before.modified().ok()
                || !matches!(folder.kind(&item.name).map_err(inaccessible)?, Kind::File(n) if n == size)
            {
                return Err("invalid");
            }
            Ok(())
        };
        check()?;
        let mut bytes = Vec::with_capacity(size as usize + 1);
        (&file)
            .take(size + 1)
            .read_to_end(&mut bytes)
            .map_err(inaccessible)?;
        if bytes.len() as u64 != size {
            return Err("invalid");
        }
        check()?;
        Ok(bytes)
    }
}

async fn load(
    parent: &Path,
    row: &mut Record,
    raw: &str,
    budget: &mut Budget,
    token: &mut Sha256,
) -> Checked<(String, Vec<u8>)> {
    let item = source(raw, &row["id"])?;
    if budget.files == 0 || budget.bytes == 0 {
        return Err("limit");
    }
    let dir = parent.to_owned();
    let mut allowance = *budget;
    let (left, item, bytes) = tauri::async_runtime::spawn_blocking(move || {
        let bytes = allowance.read(&dir, &item);
        (allowance, item, bytes)
    })
    .await
    .map_err(|_| "missing")?;
    *budget = left;
    let bytes = bytes?;
    // Bind the preview to source bytes even when the PNG would be unchanged
    // after an edit to the original EXIF or to malformed image data.
    let (name, kind, id, bytes) = match item.kind {
        "pdf" => {
            let id = checked_digest(&bytes).map_err(|_| {
                token.update(Sha256::digest(&bytes));
                "invalid"
            })?;
            (item.name, "pdf", id, bytes)
        }
        kind => {
            let digest = Sha256::digest(&bytes);
            token.update(digest);
            let (id, bytes) = if kind == "png" {
                (format!("{digest:x}"), bytes)
            } else {
                let input = bytes.len();
                let output = images::convert(bytes, kind).await?;
                let extra = output.len().saturating_sub(input) as u64;
                budget.bytes = budget.bytes.checked_sub(extra).ok_or("limit")?;
                (format!("{:x}", Sha256::digest(&output)), output)
            };
            let png = verified_png(bytes, None).await.map_err(|_| "invalid")?;
            (format!("{}.png", row["id"]), "png", id, png)
        }
    };
    row.insert("attachmentName", name);
    row.insert("attachmentId", id.clone());
    row.insert("attachmentKind", kind.into());
    row.insert("attachmentSize", bytes.len().to_string());
    Ok((id, bytes))
}

pub(super) async fn inspect(
    parent: &Path,
    data: &mut Legacy,
    mut target: Option<&mut Transaction<'_, Sqlite>>,
    stored: &mut BTreeSet<String>,
    token: &mut Sha256,
) -> Result<(), String> {
    let Some(mut records) = data.rows.remove(ATTACHMENTS) else {
        return Ok(());
    };
    let experiments: BTreeSet<_> = data
        .rows
        .get("experiment_records")
        .into_iter()
        .flatten()
        .map(|row| row["id"].as_str())
        .collect();
    let snapshots: BTreeMap<_, _> = data
        .rows
        .get("experiment_snapshots")
        .into_iter()
        .flatten()
        .map(|row| {
            (
                row["id"].as_str(),
                row.get("experiment_id").map_or("", String::as_str),
            )
        })
        .collect();
    let mut budget = Budget {
        files: MAX_FILES,
        bytes: MAX_BYTES,
    };
    for row in &mut records {
        let path = row.remove("file_path").unwrap_or_default();
        label_only(row.entry("label").or_default());
        let experiment = row.get("experiment_id").map_or("", String::as_str);
        if !experiments.contains(experiment) {
            row.insert("attachmentIssue", "orphan".into());
            continue;
        }
        // A snapshot attachment must never be read or stored as a parent-run file.
        if let Some(snapshot) = row.get("snapshot_id").filter(|s| !s.is_empty()) {
            match snapshots.get(snapshot.as_str()) {
                Some(owner) if *owner == experiment => {}
                Some(_) => {
                    row.insert("attachmentIssue", "snapshotMismatch".into());
                    continue;
                }
                None => {
                    row.insert("attachmentIssue", "missingSnapshot".into());
                    continue;
                }
            }
        }
        token.update(Sha256::digest(path.as_bytes()));
        match load(parent, row, &path, &mut budget, token).await {
            Ok((id, bytes)) => {
                if let Some(tx) = target.as_mut() {
                    if stored.insert(id.clone()) {
                        add_blob(tx, &id, bytes).await?;
                    }
                }
            }
            Err(reason) => {
                row.insert("attachmentIssue", reason.into());
            }
        }
    }
    data.rows.insert(ATTACHMENTS, records);
    Ok(())
}

#[cfg(test)]
#[path = "migration_guard_tests.rs"]
mod tests;
