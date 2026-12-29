//! Only these typed locations are externalized. Never interpret a marker from a
//! document or backup as permission to read a blob by its hash.
use super::{Db, INVALID, STORE};
use serde_json::Value;
use sha2::{Digest, Sha256};

pub(super) struct Part {
    field: &'static str,
    pointer: String,
    bytes: Vec<u8>,
}

fn detach(out: &mut Vec<Part>, field: &'static str, pointer: String, value: &mut Value) {
    if value.is_null() {
        return;
    }
    let bytes = match value {
        Value::String(text) if field == "codeSnapshots" => std::mem::take(text).into_bytes(),
        _ => value.to_string().into_bytes(),
    };
    *value = Value::Null;
    out.push(Part {
        field,
        pointer,
        bytes,
    });
}

pub(super) fn extract(field: &str, value: &mut Value, out: &mut Vec<Part>) {
    let Some(rows) = value.as_array_mut() else {
        return;
    };
    for (i, row) in rows.iter_mut().enumerate() {
        match field {
            "codeSnapshots" => {
                if let Some(files) = row.get_mut("files").and_then(Value::as_array_mut) {
                    for (j, file) in files.iter_mut().enumerate() {
                        if let Some(text @ Value::String(_)) = file.get_mut("text") {
                            detach(
                                out,
                                "codeSnapshots",
                                format!("/codeSnapshots/{i}/files/{j}/text"),
                                text,
                            );
                        }
                    }
                }
            }
            "drafts" => {
                if let Some(versions) = row.get_mut("versions").and_then(Value::as_array_mut) {
                    for (j, v) in versions.iter_mut().enumerate() {
                        detach(out, "drafts", format!("/drafts/{i}/versions/{j}"), v);
                    }
                }
            }
            "submissions" => {
                if let Some(v) = row.get_mut("snapshot") {
                    detach(out, "submissions", format!("/submissions/{i}/snapshot"), v);
                }
            }
            "papers" => {
                if let Some(studies) = row.get_mut("studies").and_then(Value::as_array_mut) {
                    for (j, v) in studies.iter_mut().enumerate() {
                        detach(out, "papers", format!("/papers/{i}/studies/{j}"), v);
                    }
                }
            }
            _ => return,
        }
    }
}

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

pub(super) async fn save(db: &mut Db, id: &str, parts: Vec<Part>) -> Result<(), String> {
    for part in parts {
        let digest = hash(&part.bytes);
        let inserted=sqlx::query("INSERT INTO workspace_blobs(digest,content) VALUES(?,?) ON CONFLICT(digest) DO NOTHING")
            .bind(&digest).bind(&part.bytes).execute(&mut *db).await.map_err(|_|STORE)?;
        if inserted.rows_affected() == 0 {
            let same: bool =
                sqlx::query_scalar("SELECT content=? FROM workspace_blobs WHERE digest=?")
                    .bind(&part.bytes)
                    .bind(&digest)
                    .fetch_one(&mut *db)
                    .await
                    .map_err(|_| STORE)?;
            if !same {
                return Err(INVALID.into());
            }
        }
        sqlx::query("INSERT INTO project_blobs(project_id,field,pointer,digest) VALUES(?,?,?,?)")
            .bind(id)
            .bind(part.field)
            .bind(part.pointer)
            .bind(digest)
            .execute(&mut *db)
            .await
            .map_err(|_| STORE)?;
    }
    Ok(())
}

pub(super) async fn hydrate(
    db: &mut Db,
    id: &str,
    body: &mut Value,
    expected: i64,
) -> Result<(), String> {
    let refs: Vec<(String, String, String)> =
        sqlx::query_as("SELECT field,pointer,digest FROM project_blobs WHERE project_id=?")
            .bind(id)
            .fetch_all(&mut *db)
            .await
            .map_err(|_| STORE)?;
    if refs.len() as i64 != expected {
        return Err(INVALID.into());
    }
    for (field, pointer, digest) in refs {
        if !pointer.starts_with(&format!("/{field}/")) {
            return Err(INVALID.into());
        }
        let target = body
            .pointer_mut(&pointer)
            .filter(|v| v.is_null())
            .ok_or(INVALID)?;
        let bytes: Vec<u8> =
            sqlx::query_scalar("SELECT content FROM workspace_blobs WHERE digest=?")
                .bind(&digest)
                .fetch_one(&mut *db)
                .await
                .map_err(|_| INVALID)?;
        if hash(&bytes) != digest {
            return Err(INVALID.into());
        }
        *target = if field == "codeSnapshots" {
            Value::String(String::from_utf8(bytes).map_err(|_| INVALID)?)
        } else {
            serde_json::from_slice(&bytes).map_err(|_| INVALID)?
        };
    }
    Ok(())
}

pub(super) async fn prune(db: &mut Db) -> Result<(), String> {
    sqlx::query("DELETE FROM workspace_blobs WHERE NOT EXISTS(SELECT 1 FROM project_blobs WHERE project_blobs.digest=workspace_blobs.digest)")
        .execute(&mut *db).await.map_err(|_|STORE)?;
    Ok(())
}
