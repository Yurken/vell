use super::{CONFLICT, INVALID};
use serde::Deserialize;
use serde_json::{Map, Value};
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

type Object = Map<String, Value>;

fn clear_fields(row: &mut Value, fields: &[&str]) -> Result<(), String> {
    let obj = row.as_object_mut().ok_or(INVALID)?;
    for key in fields {
        obj.shift_remove(*key);
    }
    Ok(())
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Delta {
    pub(super) id: String,
    fields: Object,
    remove: Vec<String>,
    view: Option<Object>,
    #[serde(default)]
    keep_versions: bool,
}

// Typing in the current draft never resends immutable historical snapshots.
// Reuse their existing snapshots only while IDs and ordering still match.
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

pub(super) fn patch(body: &mut Value, mut edit: Delta) -> Result<bool, String> {
    if body["id"] != edit.id {
        return Err(CONFLICT.into());
    }
    let changed = !edit.fields.is_empty() || !edit.remove.is_empty();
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

    for key in edit.remove.iter().chain(edit.fields.keys()) {
        if key == "id"
            || VIEW.contains(&key.as_str())
            || (edit.remove.contains(key)
                && matches!(
                    key.as_str(),
                    "papers" | "drafts" | "notes" | "messages" | "runs" | "tabs" | "submissions"
                ))
        {
            return Err(INVALID.into());
        }
    }
    if edit.keep_versions {
        reuse_versions(body, &mut edit.fields)?;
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

    if edit.view.is_none() && edit.fields.contains_key("papers") {
        return Err(INVALID.into());
    }
    if let Some(view) = &edit.view {
        if view
            .keys()
            .any(|k| k != "positions" && !VIEW.contains(&k.as_str()))
            || view
                .get("positions")
                .and_then(Value::as_array)
                .is_none_or(|items| items.iter().any(|a| !a["id"].is_string()))
        {
            return Err(INVALID.into());
        }
        clear_fields(body, VIEW)?;
        if !edit.fields.contains_key("papers") {
            for paper in body
                .get_mut("papers")
                .and_then(Value::as_array_mut)
                .ok_or(INVALID)?
            {
                clear_fields(paper, POSITION)?;
            }
        }
    }
    let obj = body.as_object_mut().ok_or(INVALID)?;
    for key in edit.remove {
        obj.shift_remove(&key);
    }
    for (key, mut value) in edit.fields {
        if key == "papers" {
            for paper in value.as_array_mut().ok_or(INVALID)? {
                clear_fields(paper, POSITION)?;
            }
        }
        obj.insert(key, value);
    }
    if let Some(view) = edit.view {
        restore_view(body, view)?;
    }
    Ok(changed)
}
