//! Minimal projection of a project. Follow only the file references Vell actually uses.
use super::{INVALID, LIMIT};
use crate::{attachment, pdf};
use serde::{Deserialize, Deserializer};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    #[default]
    Pdf,
    Png,
}

// Preserve the original v1 PDF entries, with no kind field. Only images carry a marker.
fn png_marker<'de, D: Deserializer<'de>>(input: D) -> Result<Kind, D::Error> {
    match Kind::deserialize(input)? {
        Kind::Png => Ok(Kind::Png),
        Kind::Pdf => Err(serde::de::Error::custom(INVALID)),
    }
}

#[derive(Deserialize)]
pub(super) struct Entry {
    pub(super) id: String,
    pub(super) size: usize,
    #[serde(default, deserialize_with = "png_marker")]
    kind: Kind,
}

impl Entry {
    pub(super) fn is_image(&self) -> bool {
        self.kind == Kind::Png
    }

    pub(super) async fn verify(&self, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
        if self.size != bytes.len() {
            return Err(INVALID.into());
        }
        match self.kind {
            Kind::Png => attachment::verified_png(bytes, Some(&self.id))
                .await
                .map_err(|_| INVALID.into()),
            Kind::Pdf if pdf::checked_digest(&bytes).is_ok_and(|id| id == self.id) => Ok(bytes),
            Kind::Pdf => Err(INVALID.into()),
        }
    }
}

#[derive(Deserialize)]
struct Attachment {
    id: String,
    size: usize,
    kind: Kind,
    name: String,
}

impl Attachment {
    fn valid_name(&self) -> bool {
        !self.name.trim().is_empty()
            && !self.name.contains(['/', '\\'])
            && !self.name.chars().any(char::is_control)
    }
}

#[derive(Deserialize)]
struct Run {
    #[serde(default)]
    attachments: Vec<Attachment>,
}

#[derive(Deserialize)]
struct Block {
    #[serde(default, deserialize_with = "present_image")]
    image: Option<Box<Attachment>>,
}

fn present_image<'de, D: Deserializer<'de>>(input: D) -> Result<Option<Box<Attachment>>, D::Error> {
    Box::deserialize(input).map(Some)
}

#[derive(Deserialize)]
struct Snapshot {
    #[serde(default)]
    blocks: Vec<Block>,
}

#[derive(Deserialize)]
struct Draft {
    #[serde(default)]
    blocks: Vec<Block>,
    #[serde(default)]
    versions: Vec<Snapshot>,
    #[serde(rename = "lastRewrite")]
    last_rewrite: Option<Rewrite>,
    #[serde(rename = "lastInsert")]
    last_insert: Option<Insert>,
}

#[derive(Deserialize)]
struct Rewrite {
    before: Option<Block>,
    after: Option<Block>,
}

#[derive(Deserialize)]
struct Insert {
    replaced: Option<Block>,
}

#[derive(Deserialize)]
struct Submission {
    #[serde(rename = "submittedPdf")]
    submitted_pdf: Option<Entry>,
    snapshot: Option<Snapshot>,
}

#[derive(Deserialize)]
struct RemovedPaper {
    paper: Entry,
}

#[derive(Deserialize)]
struct Project {
    papers: Vec<Entry>,
    #[serde(default, rename = "removedPapers")]
    removed_papers: Vec<RemovedPaper>,
    #[serde(default)]
    submissions: Vec<Submission>,
    #[serde(default)]
    runs: Vec<Run>,
    #[serde(default)]
    drafts: Vec<Draft>,
}

#[derive(Deserialize)]
struct Manifest {
    version: u32,
    projects: Vec<Project>,
    files: Vec<Entry>,
}

#[derive(Default)]
struct References {
    files: BTreeMap<String, (usize, Kind)>,
    attachments: bool,
    history: BTreeSet<(String, usize)>,
}

impl References {
    fn check_history(&self) -> Result<(), String> {
        for (id, size) in &self.history {
            if self.files.get(id) != Some(&(*size, Kind::Png)) {
                return Err(INVALID.into());
            }
        }
        Ok(())
    }

    fn add(&mut self, item: Entry) -> Result<(), String> {
        let max = match item.kind {
            Kind::Pdf => 128 * 1024 * 1024,
            Kind::Png => attachment::MAX_PNG,
        };
        let expected = (item.size, item.kind);
        if !(1..=max).contains(&item.size)
            || !attachment::valid_id(&item.id)
            || self
                .files
                .insert(item.id, expected)
                .is_some_and(|previous| previous != expected)
        {
            return Err(INVALID.into());
        }
        Ok(())
    }

    fn attachment(&mut self, item: Attachment) -> Result<(), String> {
        if !item.valid_name() {
            return Err(INVALID.into());
        }
        self.attachments = true;
        self.add(Entry {
            id: item.id,
            size: item.size,
            kind: item.kind,
        })
    }

    fn blocks(&mut self, blocks: Vec<Block>) -> Result<(), String> {
        for image in blocks.into_iter().filter_map(|block| block.image) {
            if image.kind != Kind::Png {
                return Err(INVALID.into());
            }
            self.attachment(*image)?;
        }
        Ok(())
    }

    fn draft(&mut self, draft: Draft) -> Result<(), String> {
        self.blocks(draft.blocks)?;
        for version in draft.versions {
            self.blocks(version.blocks)?;
        }
        // Undo metadata must not authorize exporting otherwise unreferenced files.
        let edits = draft
            .last_rewrite
            .into_iter()
            .flat_map(|e| [e.before, e.after])
            .chain(draft.last_insert.map(|e| e.replaced));
        for image in edits.flatten().filter_map(|block| block.image) {
            if image.kind != Kind::Png || !image.valid_name() {
                return Err(INVALID.into());
            }
            self.history.insert((image.id, image.size));
        }
        Ok(())
    }

    fn project(&mut self, project: Project) -> Result<(), String> {
        let mut submissions = project.submissions;
        for paper in project
            .papers
            .into_iter()
            .chain(project.removed_papers.into_iter().map(|entry| entry.paper))
            .chain(
                submissions
                    .iter_mut()
                    .filter_map(|s| s.submitted_pdf.take()),
            )
        {
            if paper.is_image() {
                return Err(INVALID.into());
            }
            self.add(paper)?;
        }
        for run in project.runs {
            let mut ids = BTreeSet::new();
            for item in run.attachments {
                if !ids.insert(item.id.clone()) {
                    return Err(INVALID.into());
                }
                self.attachment(item)?;
            }
        }
        for draft in project.drafts {
            self.draft(draft)?;
        }
        for snapshot in submissions.into_iter().filter_map(|s| s.snapshot) {
            self.blocks(snapshot.blocks)?;
        }
        Ok(())
    }
}

pub(super) struct Plan {
    projects: usize,
    pub(super) files: Vec<Entry>,
    selected: Option<BTreeSet<String>>,
}

impl Plan {
    pub(super) fn includes(&self, id: &str) -> bool {
        self.selected.as_ref().is_none_or(|ids| ids.contains(id))
    }
}

pub(super) fn plan(raw: &str, indices: Option<&[usize]>) -> Result<Plan, String> {
    if raw.len() > LIMIT {
        return Err("项目清单超过 64 MiB。".into());
    }
    let data: Manifest = serde_json::from_str(raw).map_err(|_| INVALID)?;
    let count = data.projects.len();
    let mut expected = References::default();
    // The preview token binds these positions to the original manifest. Taking
    // a project twice must fail, and no unselected file can satisfy undo history.
    let mut projects: Vec<_> = data.projects.into_iter().map(Some).collect();
    let selected = if let Some(indices) = indices {
        if indices.is_empty() || indices.len() > count {
            return Err(INVALID.into());
        }
        for &index in indices {
            let project = projects
                .get_mut(index)
                .and_then(Option::take)
                .ok_or(INVALID)?;
            expected.project(project)?;
        }
        expected.check_history()?;
        Some(expected.files.keys().cloned().collect())
    } else {
        None
    };
    // Still validate every project and every byte in its declared archive order.
    for project in projects.into_iter().flatten() {
        expected.project(project)?;
    }
    let version = if expected.attachments { 2 } else { 1 };
    if count == 0 || data.version != version || data.files.len() != expected.files.len() {
        return Err(INVALID.into());
    }
    expected.check_history()?;
    for file in &data.files {
        if expected.files.remove(&file.id) != Some((file.size, file.kind)) {
            return Err(INVALID.into());
        }
    }
    Ok(Plan {
        projects: count,
        files: data.files,
        selected,
    })
}

pub(super) fn inspect(raw: &str) -> Result<(usize, Vec<Entry>), String> {
    let plan = plan(raw, None)?;
    Ok((plan.projects, plan.files))
}

pub(super) fn entries(raw: &str) -> Result<Vec<Entry>, String> {
    inspect(raw).map(|(_, files)| files)
}
