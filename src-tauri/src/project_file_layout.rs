//! The project manifest records membership and order. Bodies occur once, in
//! their editable files. Unknown project and record fields survive round trips.
use super::{
    writer::{digest, Files, Hashes},
    INVALID,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
fn rows(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

fn filename(label: &str, id: &str, ext: &str) -> String {
    let mut stem = String::new();
    for c in label.trim().chars() {
        if stem.len() + c.len_utf8() > 90 || stem.chars().count() >= 48 {
            break;
        }
        if c.is_alphanumeric() || matches!(c, '_' | '-' | ' ' | '.' | '(' | ')') {
            stem.push(c)
        } else if !stem.ends_with('-') {
            stem.push('-')
        }
    }
    let title = stem.trim_matches(['.', ' ', '-']);
    let title = if title.is_empty() { "Untitled" } else { title };
    // Prefix before any dot also protects Windows device names such as CON.txt.
    format!("{}-{}.{}", &digest(id.as_bytes())[..12], title, ext)
}
fn file(section: &str, label: &str, item: &Value, ext: &str) -> Result<String, String> {
    let id = item["id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(INVALID)?;
    Ok(format!("{section}/{}", filename(label, id, ext)))
}
fn pretty(v: &Value) -> Result<String, String> {
    serde_json::to_string_pretty(v).map_err(|_| INVALID.into())
}
fn note_name(note: &Value) -> &str {
    let title = text(&note["title"]);
    if !title.trim().is_empty() {
        return title;
    }
    let name = text(&note["fileName"]);
    if !name.is_empty() && !name.contains(['/', '\\']) {
        return name.rsplit_once('.').map(|s| s.0).unwrap_or(name);
    }
    text(&note["text"])
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("# "))
        .unwrap_or("Note")
}

const LIBRARY: &[&str] = &[
    "papers",
    "removedPapers",
    "candidates",
    "topics",
    "paperVersions",
];
const MODULES: &[(&str, &str, &str)] = &[
    ("plans", "Plans", "kind"),
    ("plots", "Figures", "name"),
    ("mindMaps", "MindMaps", ""),
    ("runs", "Experiments", "name"),
    ("codeSnapshots", "Code", "name"),
    ("submissions", "Submissions", "venue"),
    ("drafts", "Drafts", "title"),
];
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    format: String,
    version: u8,
    project: Value,
    modules: BTreeMap<String, Vec<String>>,
    media: Hashes,
}

#[derive(Default)]
pub(super) struct Bundle {
    pub files: BTreeMap<String, Vec<u8>>,
    pub media: Hashes,
}
impl Bundle {
    fn put(&mut self, path: &str, content: String) -> Result<(), String> {
        if self
            .files
            .insert(path.into(), content.into_bytes())
            .is_some()
        {
            return Err(INVALID.into());
        }
        Ok(())
    }
    fn add_media(&mut self, item: &Value, dir: &str, title: &str) {
        let id = text(&item["id"]);
        if !crate::attachment::valid_id(id) || self.media.contains_key(id) {
            return;
        }
        let ext = if item["kind"] == "png" { "png" } else { "pdf" };
        let label = if title.is_empty() {
            text(&item["name"]).rsplit_once('.').map_or("File", |v| v.0)
        } else {
            title
        };
        self.media
            .insert(id.into(), format!("{dir}/{}", filename(label, id, ext)));
    }
    fn scan(&mut self, project: &Value) {
        for paper in rows(&project["papers"])
            .iter()
            .chain(rows(&project["removedPapers"]).iter().map(|r| &r["paper"]))
        {
            self.add_media(paper, "Papers", text(&paper["title"]));
        }
        for sub in rows(&project["submissions"]) {
            self.add_media(&sub["submittedPdf"], "Submissions", text(&sub["venue"]));
        }
        for run in rows(&project["runs"]) {
            for item in rows(&run["attachments"]) {
                self.add_media(item, "Attachments", "")
            }
        }
        // Include images held only by a historical version or an undo record.
        fn images(out: &mut Bundle, v: &Value) {
            if let Some(o) = v.as_object() {
                if let Some(image) = o.get("image") {
                    out.add_media(image, "Attachments", "")
                }
                for child in o.values() {
                    images(out, child)
                }
            }
            if let Some(a) = v.as_array() {
                for child in a {
                    images(out, child)
                }
            }
        }
        images(self, &project["drafts"]);
        images(self, &project["submissions"]);
    }
}
fn object(v: &mut Value) -> Result<&mut Map<String, Value>, String> {
    v.as_object_mut().ok_or(INVALID.into())
}
fn take_array(v: Value) -> Result<Vec<Value>, String> {
    match v {
        Value::Array(a) => Ok(a),
        _ => Err(INVALID.into()),
    }
}
fn marker(id: &str, i: usize) -> String {
    format!("<!-- vell:block {} {i} -->\n", &digest(id.as_bytes())[..12])
}
fn prefix(block: &Value, media: &Hashes) -> String {
    let mut s = String::new();
    if let Some(path) = media.get(text(&block["image"]["id"])) {
        s.push_str(&format!("![](<../{path}>)\n\n"))
    }
    if block["section"] == true {
        s.push_str("## ")
    }
    s
}
fn split_draft(draft: &mut Value, media: &Hashes) -> Result<String, String> {
    let id = text(&draft["id"]).to_owned();
    let mut body = String::new();
    if let Some(blocks) = draft.get_mut("blocks").and_then(Value::as_array_mut) {
        for (i, b) in blocks.iter_mut().enumerate() {
            if i > 0 {
                body.push_str(&format!("\n\n{}", marker(&id, i)))
            }
            body.push_str(&prefix(b, media));
            if let Some(content) = object(b)?.get_mut("text") {
                body.push_str(content.as_str().ok_or(INVALID)?);
                *content = Value::Null;
            }
        }
    }
    Ok(body)
}
fn join_draft(draft: &mut Value, mut body: &str, media: &Hashes) -> Result<(), String> {
    let id = text(&draft["id"]).to_owned();
    let Some(blocks) = draft.get_mut("blocks").and_then(Value::as_array_mut) else {
        return if body.is_empty() {
            Ok(())
        } else {
            Err(INVALID.into())
        };
    };
    if blocks.is_empty() && !body.is_empty() {
        return Err(INVALID.into());
    }
    let count = blocks.len();
    for (i, b) in blocks.iter_mut().enumerate() {
        let content = if i + 1 < count {
            let (s, rest) = body
                .split_once(&format!("\n\n{}", marker(&id, i + 1)))
                .ok_or(INVALID)?;
            body = rest;
            s
        } else {
            body
        };
        let s = content.strip_prefix(&prefix(b, media)).ok_or(INVALID)?;
        if b.get("text").is_some() || !s.is_empty() {
            b["text"] = json!(s)
        }
    }
    Ok(())
}
pub(super) fn encode(
    mut project: Value,
    old: &Hashes,
    originals: &Hashes,
) -> Result<Bundle, String> {
    // Keep the spelling on disk for case-only changes. Creating the new name
    // and unlinking the old one would delete the same file on APFS and NTFS.
    let previous: BTreeMap<_, _> = old.keys().map(|p| (p.to_lowercase(), p)).collect();
    let spelling = |path: String| {
        previous
            .get(&path.to_lowercase())
            .copied()
            .cloned()
            .unwrap_or(path)
    };
    let mut out = Bundle::default();
    out.scan(&project);
    for (id, path) in &mut out.media {
        if let Some(prior) = originals
            .get(id)
            .filter(|p| p.to_lowercase() == path.to_lowercase())
        {
            path.clone_from(prior);
        }
    }
    let mut modules = BTreeMap::new();
    let fields = object(&mut project)?;
    let mut library = Map::new();
    for &key in LIBRARY {
        if let Some(v) = fields.shift_remove(key) {
            library.insert(key.into(), v);
        }
    }
    out.put("Papers/Library.json", pretty(&Value::Object(library))?)?;
    if let Some(items) = fields.shift_remove("notes") {
        let mut index = vec![];
        for mut note in take_array(items)? {
            let path = spelling(file("Notes", note_name(&note), &note, "md")?);
            let value = object(&mut note)?.shift_remove("text").ok_or(INVALID)?;
            out.put(&path, value.as_str().ok_or(INVALID)?.into())?;
            index.push(json!({"path":path,"record":note}));
        }
        out.put("Notes/Index.json", pretty(&Value::Array(index))?)?;
        modules.insert("notes".into(), vec!["Notes/Index.json".into()]);
    }
    if let Some(venues) = fields.shift_remove("venues") {
        out.put("Submissions/Venues.json", pretty(&venues)?)?;
        modules.insert("venues".into(), vec!["Submissions/Venues.json".into()]);
    }
    for &(field, section, key) in MODULES {
        let Some(items) = fields.shift_remove(field) else {
            continue;
        };
        let mut paths = vec![];
        for mut item in take_array(items)? {
            let title = if key.is_empty() {
                text(&item["nodes"][0]["topic"])
            } else {
                text(&item[key])
            };
            let path = spelling(file(section, title, &item, "json")?);
            if field == "drafts" {
                let md = split_draft(&mut item, &out.media)?;
                out.put(
                    &format!("{}.md", path.strip_suffix(".json").ok_or(INVALID)?),
                    md,
                )?;
            }
            out.put(&path, pretty(&item)?)?;
            paths.push(path)
        }
        modules.insert(field.into(), paths);
    }
    let manifest = Manifest {
        format: "vell-project".into(),
        version: 2,
        project,
        modules,
        media: out.media.clone(),
    };
    out.put(
        "Project.json",
        serde_json::to_string_pretty(&manifest).map_err(|_| INVALID)?,
    )?;
    Ok(out)
}

struct Reader<'a> {
    fs: &'a mut Files,
    dir: &'a str,
    hashes: Hashes,
}
impl Reader<'_> {
    fn read(&mut self, path: &str) -> Result<String, String> {
        let data = self.fs.read(self.dir, path)?.ok_or(INVALID)?;
        if self.hashes.insert(path.into(), digest(&data)).is_some() {
            return Err(INVALID.into());
        }
        String::from_utf8(data).map_err(|_| INVALID.into())
    }
    fn json(&mut self, path: &str) -> Result<Value, String> {
        serde_json::from_str(&self.read(path)?).map_err(|_| INVALID.into())
    }
}
pub(super) fn decode(
    fs: &mut Files,
    dir: &str,
    id: &str,
) -> Result<(Value, Hashes, Hashes), String> {
    let mut r = Reader {
        fs,
        dir,
        hashes: Hashes::new(),
    };
    let mut doc: Manifest = serde_json::from_str(&r.read("Project.json")?).map_err(|_| INVALID)?;
    if doc.format != "vell-project" || doc.version != 2 || doc.project["id"] != id {
        return Err(INVALID.into());
    }
    let fields = object(&mut doc.project)?;
    let mut library = r.json("Papers/Library.json")?;
    for (key, value) in std::mem::take(object(&mut library)?) {
        if !LIBRARY.contains(&key.as_str()) || fields.insert(key, value).is_some() {
            return Err(INVALID.into());
        }
    }
    for (key, paths) in doc.modules {
        if fields.contains_key(&key) {
            return Err(INVALID.into());
        }
        let mut items = vec![];
        match key.as_str() {
            "venues" if paths == ["Submissions/Venues.json"] => {
                fields.insert(key, r.json(&paths[0])?);
                continue;
            }
            "notes" if paths == ["Notes/Index.json"] => {
                for mut row in take_array(r.json(&paths[0])?)? {
                    let path = row["path"]
                        .as_str()
                        .filter(|s| s.starts_with("Notes/") && s.ends_with(".md"))
                        .ok_or(INVALID)?;
                    let body = r.read(path)?;
                    let mut note = row["record"].take();
                    object(&mut note)?.insert("text".into(), Value::String(body));
                    items.push(note);
                }
            }
            _ => {
                let (_, section, _) = MODULES
                    .iter()
                    .find(|(name, _, _)| *name == key)
                    .ok_or(INVALID)?;
                for path in paths {
                    if !path.starts_with(&format!("{section}/")) || !path.ends_with(".json") {
                        return Err(INVALID.into());
                    }
                    let mut item = r.json(&path)?;
                    if key == "drafts" {
                        join_draft(
                            &mut item,
                            &r.read(&format!(
                                "{}.md",
                                path.strip_suffix(".json").ok_or(INVALID)?
                            ))?,
                            &doc.media,
                        )?
                    }
                    items.push(item);
                }
            }
        }
        fields.insert(key, Value::Array(items));
    }
    for (id, path) in &doc.media {
        if !media_path(id, path) {
            return Err(INVALID.into());
        }
    }
    Ok((doc.project, r.hashes, doc.media))
}
pub(super) fn media_path(id: &str, path: &str) -> bool {
    crate::attachment::valid_id(id)
        && super::writer::path_allowed(path)
        && (path.ends_with(".pdf") || path.ends_with(".png"))
        && path.split_once('/').is_some_and(|(dir, name)| {
            matches!(dir, "Papers" | "Attachments" | "Submissions")
                && name.starts_with(&digest(id.as_bytes())[..12])
        })
}
