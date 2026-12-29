use super::{Db, CONFLICT, INVALID, STORE};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
#[path = "storage_content.rs"]
mod content;

const VIEW: &[&str] = &[
    "scrolls",
    "noteViews",
    "libraryPage",
    "split",
    "peek",
    "focus",
    "splitPercent",
];
const POSITION: &[&str] = &["page", "scroll", "zoom", "spread"];
const EXTERNAL: &[&str] = &["codeSnapshots", "drafts", "papers", "submissions"];
type Object = Map<String, Value>;

fn take_fields(row: &mut Value, fields: &[&str]) -> Result<Object, String> {
    let obj = row.as_object_mut().ok_or(INVALID)?;
    Ok(fields
        .iter()
        .filter_map(|key| obj.shift_remove(*key).map(|v| (key.to_string(), v)))
        .collect())
}

fn layout(body: &mut Value) -> Result<Value, String> {
    let mut view = take_fields(body, VIEW)?;
    if let Some(papers) = body.get_mut("papers").and_then(Value::as_array_mut) {
        let mut positions = Vec::with_capacity(papers.len());
        for paper in papers {
            let mut pos = take_fields(paper, POSITION)?;
            pos.insert("id".into(), paper["id"].clone());
            positions.push(Value::Object(pos))
        }
        view.insert("positions".into(), Value::Array(positions));
    }
    Ok(Value::Object(view))
}

fn restore_view(body: &mut Value, mut view: Object) -> Result<(), String> {
    if let Some(positions) = view.remove("positions") {
        let papers = body
            .get_mut("papers")
            .and_then(Value::as_array_mut)
            .ok_or(INVALID)?;
        let list = positions
            .as_array()
            .filter(|r| r.len() == papers.len())
            .ok_or(INVALID)?;
        for (paper, pos) in papers.iter_mut().zip(list) {
            if paper["id"] != pos["id"] {
                return Err(INVALID.into());
            }
            for key in POSITION {
                if let Some(v) = pos.get(*key) {
                    paper[*key] = v.clone()
                }
            }
        }
    }
    for key in VIEW {
        if let Some(v) = view.remove(*key) {
            body[*key] = v
        }
    }
    Ok(())
}

fn object(raw: &str) -> Result<Value, String> {
    serde_json::from_str::<Value>(raw)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| INVALID.into())
}

async fn put_view(db: &mut Db, id: &str, view: Value) -> Result<(), String> {
    sqlx::query("INSERT INTO project_views(project_id,layout) VALUES (?,?) ON CONFLICT(project_id) DO UPDATE SET layout=excluded.layout")
        .bind(id).bind(view.to_string()).execute(db).await.map_err(|_|STORE)?;
    Ok(())
}

// Full saves are reserved for initialization, settings, changing the list of
// projects, explicit conflict resolution and atomic backup / legacy imports.
pub(super) async fn replace(db: &mut Db, rev: i64, raw: &str) -> Result<(), String> {
    let mut data = object(raw)?;
    let split = data.get("schema") == Some(&json!(1));
    sqlx::query("DELETE FROM project_rows")
        .execute(&mut *db)
        .await
        .map_err(|_| STORE)?;
    if split {
        let active = data
            .get("active")
            .and_then(Value::as_str)
            .ok_or(INVALID)?
            .to_owned();
        let projects = data
            .get_mut("projects")
            .and_then(Value::as_array_mut)
            .ok_or(INVALID)?;
        let mut keys = HashSet::new();
        for body in projects {
            let id = body["id"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or(INVALID)?
                .to_owned();
            if !keys.insert(id.clone()) {
                return Err(INVALID.into());
            }
            let view = layout(body)?;
            let mut parts = Vec::new();
            for name in EXTERNAL {
                if let Some(value) = body.get_mut(*name) {
                    content::extract(name, value, &mut parts)
                }
            }
            sqlx::query("INSERT INTO project_rows(id,revision,body,expected) VALUES (?,?,?,?)")
                .bind(&id)
                .bind(rev)
                .bind(body.to_string())
                .bind(parts.len() as i64)
                .execute(&mut *db)
                .await
                .map_err(|_| STORE)?;
            put_view(db, &id, view).await?;
            content::save(db, &id, parts).await?;
            *body = Value::String(id);
        }
        if !keys.contains(&active) {
            return Err(INVALID.into());
        }
    }
    content::prune(db).await?;
    let header = if split {
        data.to_string()
    } else {
        raw.to_owned()
    };
    sqlx::query("UPDATE workspace SET data=?, partitioned=? WHERE id=1")
        .bind(header)
        .bind(split)
        .execute(db)
        .await
        .map_err(|_| STORE)?;
    Ok(())
}

pub(super) async fn expand(db: &mut Db, raw: &str) -> Result<String, String> {
    let mut data = object(raw)?;
    let projects = data
        .get_mut("projects")
        .and_then(Value::as_array_mut)
        .ok_or(INVALID)?;
    let mut ids = HashSet::new();
    for item in projects.iter_mut() {
        let id = item.as_str().ok_or(INVALID)?;
        if !ids.insert(id.to_owned()) {
            return Err(INVALID.into());
        }
        let (raw,view,expected):(String,String,i64)=sqlx::query_as("SELECT body,layout,expected FROM project_rows JOIN project_views ON project_id=id WHERE id=?")
            .bind(id).fetch_one(&mut *db).await.map_err(|_|INVALID)?;
        let mut body = object(&raw)?;
        if body["id"] != id {
            return Err(INVALID.into());
        }
        content::hydrate(db, id, &mut body, expected).await?;
        restore_view(&mut body, serde_json::from_str(&view).map_err(|_| INVALID)?)?;
        *item = body;
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM project_rows")
        .fetch_one(db)
        .await
        .map_err(|_| STORE)?;
    if count != projects.len() as i64 {
        return Err(INVALID.into());
    }
    Ok(data.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Delta {
    id: String,
    fields: Object,
    remove: Vec<String>,
    view: Option<Object>,
    #[serde(default)]
    keep_versions: bool,
}

// Typing in the current draft never resends immutable historical snapshots.
// Reuse their existing pointers only while IDs and ordering still match.
fn reuse_versions(body: &mut Value, fields: &mut Object) -> Result<(), String> {
    let drafts = body
        .get_mut("drafts")
        .and_then(Value::as_array_mut)
        .ok_or(INVALID)?;
    let next = fields
        .get_mut("drafts")
        .and_then(Value::as_array_mut)
        .filter(|v| v.len() == drafts.len())
        .ok_or(INVALID)?;
    for (before, after) in drafts.iter_mut().zip(next) {
        if before["id"] != after["id"] || !after.is_object() || after.get("versions").is_some() {
            return Err(INVALID.into());
        }
        after["versions"] = before
            .get_mut("versions")
            .filter(|v| v.is_array())
            .ok_or(INVALID)?
            .take();
    }
    Ok(())
}

pub(super) async fn patch(
    db: &mut Db,
    base: i64,
    next: i64,
    mut edit: Delta,
) -> Result<(), String> {
    let id = &edit.id;
    for (key, value) in &edit.fields {
        if edit.remove.contains(key)
            || (matches!(
                key.as_str(),
                "papers"
                    | "drafts"
                    | "messages"
                    | "notes"
                    | "tabs"
                    | "runs"
                    | "submissions"
                    | "codeSnapshots"
            ) && !value.is_array())
        {
            return Err(INVALID.into());
        }
    }
    let valid: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM project_rows WHERE id=? AND revision<=?)")
            .bind(id)
            .bind(base)
            .fetch_one(&mut *db)
            .await
            .map_err(|_| STORE)?;
    if !valid {
        return Err(CONFLICT.into());
    }
    if let Some(view) = edit.view {
        if view
            .keys()
            .any(|k| k != "positions" && !VIEW.contains(&k.as_str()))
        {
            return Err(INVALID.into());
        }
        let positions = view
            .get("positions")
            .and_then(Value::as_array)
            .ok_or(INVALID)?;
        let previous: Value;
        let rows = match edit.fields.get("papers") {
            Some(papers) => papers.as_array().ok_or(INVALID)?,
            None => {
                let raw: String =
                    sqlx::query_scalar("SELECT layout FROM project_views WHERE project_id=?")
                        .bind(id)
                        .fetch_one(&mut *db)
                        .await
                        .map_err(|_| INVALID)?;
                previous = object(&raw)?;
                previous["positions"].as_array().ok_or(INVALID)?
            }
        };
        if rows.len() != positions.len()
            || rows
                .iter()
                .zip(positions)
                .any(|(a, b)| !b["id"].is_string() || a["id"] != b["id"])
        {
            return Err(INVALID.into());
        }
        put_view(db, id, Value::Object(view)).await?;
    } else if edit.fields.contains_key("papers") {
        return Err(INVALID.into());
    }
    if edit.fields.is_empty() && edit.remove.is_empty() {
        return Ok(());
    }
    let raw: String = sqlx::query_scalar("SELECT body FROM project_rows WHERE id=?")
        .bind(id)
        .fetch_one(&mut *db)
        .await
        .map_err(|_| STORE)?;
    let mut body = object(&raw)?;
    if edit.keep_versions {
        reuse_versions(&mut body, &mut edit.fields)?
    }
    if edit.fields.get("drafts").is_some_and(|items| {
        items.as_array().is_none_or(|rows| {
            rows.is_empty()
                || rows.iter().any(|row| {
                    !row["id"].is_string()
                        || !row["versions"].is_array()
                        || !row["blocks"].is_array()
                })
        })
    }) {
        return Err(INVALID.into());
    }
    let mut parts = Vec::new();
    let mut prune = false;
    for field in edit.remove.iter().chain(edit.fields.keys()) {
        if field == "id"
            || VIEW.contains(&field.as_str())
            || (edit.remove.contains(field)
                && matches!(
                    field.as_str(),
                    "papers" | "drafts" | "notes" | "messages" | "runs" | "tabs" | "submissions"
                ))
        {
            return Err(INVALID.into());
        }
        if EXTERNAL.contains(&field.as_str()) && !(field == "drafts" && edit.keep_versions) {
            prune |= sqlx::query("DELETE FROM project_blobs WHERE project_id=? AND field=?")
                .bind(id)
                .bind(field)
                .execute(&mut *db)
                .await
                .map_err(|_| STORE)?
                .rows_affected()
                > 0;
        }
    }
    let obj = body.as_object_mut().ok_or(INVALID)?;
    for field in edit.remove {
        obj.shift_remove(&field);
    }
    for (key, mut value) in edit.fields {
        if key == "papers" {
            for paper in value.as_array_mut().ok_or(INVALID)? {
                take_fields(paper, POSITION)?;
            }
        }
        if !(key == "drafts" && edit.keep_versions) {
            content::extract(&key, &mut value, &mut parts)
        }
        obj.insert(key, value);
    }
    content::save(db, id, parts).await?;
    sqlx::query("UPDATE project_rows SET revision=?,body=?,expected=(SELECT count(*) FROM project_blobs WHERE project_id=?) WHERE id=?")
        .bind(next).bind(body.to_string()).bind(id).bind(id).execute(&mut *db).await.map_err(|_|STORE)?;
    if prune {
        content::prune(db).await?
    }
    Ok(())
}
