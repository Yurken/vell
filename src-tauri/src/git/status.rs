use super::{command::run, valid_address, valid_name, CHANGED};
use crate::experiment::LocalDirectory;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};

const FORMAT: &str = "无法识别仓库状态，请在终端检查 Git 版本和文件名。";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Change {
    pub path: String,
    pub original: Option<String>,
    pub index: char,
    pub worktree: char,
    pub conflict: bool,
    pub submodule: bool,
}

impl Change {
    pub fn matches(&self, staged: bool) -> bool {
        if staged {
            !self.conflict && self.index != '.'
        } else {
            self.conflict || self.worktree != '.'
        }
    }
}

#[derive(Serialize)]
pub(crate) struct Commit {
    pub hash: String,
    author: String,
    time: i64,
    subject: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Remote {
    pub name: String,
    pub branch: String,
    pub fetch_url: Option<String>,
    pub push_url: Option<String>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Report {
    pub revision: String,
    pub initialized: bool,
    pub empty: bool,
    pub branch: String,
    pub head: String,
    pub upstream: String,
    pub ahead: u64,
    pub behind: u64,
    pub operation: Option<String>,
    pub changes: Vec<Change>,
    pub branches: Vec<String>,
    pub history: Vec<Commit>,
    pub remote: Option<Remote>,
}

fn path(value: &str) -> Result<String, String> {
    if value.len() > 4096
        || value.contains(['\\', ':'])
        || value.chars().any(char::is_control)
        || value
            .split('/')
            .any(|part| matches!(part, "" | "." | "..") || part.eq_ignore_ascii_case(".git"))
    {
        return Err("仓库含有不支持的文件路径，请在终端核对。".into());
    }
    Ok(value.to_owned())
}

// Porcelain v2 with -z preserves whitespace and the second path of a rename.
// A partially staged path belongs to both lists. Conflicts are a separate group.
fn parse(raw: &str) -> Result<Report, String> {
    let mut report = Report {
        initialized: true,
        ..Default::default()
    };
    let mut records = raw.split_terminator('\0');
    while let Some(line) = records.next() {
        if let Some(header) = line.strip_prefix("# ") {
            let (name, value) = header.split_once(' ').ok_or(FORMAT)?;
            match name {
                "branch.head" if value != "(detached)" => report.branch = value.into(),
                "branch.oid" if value != "(initial)" => report.head = value.into(),
                "branch.upstream" => report.upstream = value.into(),
                "branch.ab" => {
                    let (a, b) = value.split_once(" -").ok_or(FORMAT)?;
                    report.ahead = a.parse().map_err(|_| FORMAT)?;
                    report.behind = b.parse().map_err(|_| FORMAT)?;
                }
                _ => {}
            }
            continue;
        }
        let (kind, body) = line.split_once(' ').ok_or(FORMAT)?;
        let mut change = Change {
            path: String::new(),
            original: None,
            index: '.',
            worktree: '?',
            conflict: kind == "u",
            submodule: false,
        };
        if kind == "?" {
            // Untracked embedded repositories are directories. Never add them as gitlinks.
            change.submodule = body.ends_with('/');
            change.path = path(body.trim_end_matches('/'))?;
        } else {
            let fields = match kind {
                "1" => 8,
                "2" => 9,
                "u" => 10,
                _ => return Err(FORMAT.into()),
            };
            let mut parts = body.splitn(fields, ' ');
            let mut xy = parts.next().ok_or(FORMAT)?.chars();
            change.index = xy.next().ok_or(FORMAT)?;
            change.worktree = xy.next().ok_or(FORMAT)?;
            change.submodule = parts.next().ok_or(FORMAT)?.starts_with('S');
            change.path = path(parts.nth(fields - 3).ok_or(FORMAT)?)?;
            if kind == "2" {
                change.original = Some(path(records.next().ok_or(FORMAT)?)?);
            }
        }
        report.changes.push(change);
        if report.changes.len() > 5000 {
            return Err("改动超过 5000 项，请先在终端核对 .gitignore 和生成文件。".into());
        }
    }
    Ok(report)
}

fn pending(git: &Path) -> Option<String> {
    [
        ("rebase-merge", "变基"),
        ("rebase-apply", "变基"),
        ("MERGE_HEAD", "合并"),
        ("CHERRY_PICK_HEAD", "拣选"),
        ("REVERT_HEAD", "还原"),
        ("sequencer", "序列操作"),
        ("BISECT_LOG", "二分查找"),
    ]
    .into_iter()
    .find_map(|(file, label)| git.join(file).exists().then(|| label.into()))
}

fn history(raw: &str) -> Result<Vec<Commit>, String> {
    raw.lines()
        .map(|line| {
            let mut fields = line.splitn(4, '\0');
            let hash = fields.next().ok_or(FORMAT)?;
            if !matches!(hash.len(), 40 | 64) || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(FORMAT.into());
            }
            Ok(Commit {
                hash: hash.into(),
                author: fields.next().ok_or(FORMAT)?.chars().take(120).collect(),
                time: fields.next().ok_or(FORMAT)?.parse().map_err(|_| FORMAT)?,
                subject: fields.next().ok_or(FORMAT)?.chars().take(300).collect(),
            })
        })
        .collect()
}

async fn remote(
    root: &Path,
    report: &mut Report,
    refs: &str,
    digest: &mut Sha256,
) -> Result<(), String> {
    let mut target = "";
    let mut branch = report.branch.as_str();
    for line in refs.lines() {
        let mut fields = line.split('\0');
        let name = fields.next().ok_or(FORMAT)?;
        report.branches.push(name.into());
        if name == report.branch {
            target = fields.nth(1).ok_or(FORMAT)?;
            if !target.is_empty() {
                branch = fields
                    .next()
                    .and_then(|v| v.strip_prefix("refs/heads/"))
                    .unwrap_or("");
            }
        }
    }
    let remotes = run(root, &["remote"], None).await?;
    if remotes.is_empty() {
        return Ok(());
    }
    if target.is_empty() {
        target = if remotes.lines().any(|s| s == "origin") {
            "origin"
        } else {
            remotes.lines().next().ok_or(FORMAT)?
        };
    }
    let mut remote = Remote {
        name: target.into(),
        branch: branch.into(),
        fetch_url: None,
        push_url: None,
    };
    if valid_name(target) && remotes.lines().any(|s| s == target) {
        let fetch_args = ["remote", "get-url", "--all", target];
        let push_args = ["remote", "get-url", "--push", "--all", target];
        let (fetch, push) =
            tokio::try_join!(run(root, &fetch_args, None), run(root, &push_args, None))?;
        for (raw, dest) in [(fetch, &mut remote.fetch_url), (push, &mut remote.push_url)] {
            digest.update(raw.as_bytes());
            let url = raw.trim_end_matches(['\r', '\n']);
            if valid_address(url, true) {
                *dest = Some(url.into());
            }
        }
    }
    report.remote = Some(remote);
    Ok(())
}

fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes()
            & windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT
            != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

pub(super) fn marker(root: &Path) -> Result<bool, String> {
    // On Windows Git normally hides .git. Allow the hidden attribute, never a junction.
    let git = root.join(".git");
    match fs::symlink_metadata(&git) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Ok(meta) if meta.is_dir() && !is_link(&meta) && !git.join("commondir").exists() => Ok(true),
        _ => Err("请选择包含独立 .git 目录的仓库根目录。暂不支持链接工作树或子模块。".into()),
    }
}

pub(super) async fn inspect(dir: &LocalDirectory) -> Result<Report, String> {
    let root = &dir.path;
    let git = root.join(".git");
    let mut digest = Sha256::new();
    digest.update(dir.binding.as_bytes());
    if !marker(root)? {
        run(root, &["--version"], None).await?;
        let empty = fs::read_dir(root).map_err(|_| CHANGED)?.next().is_none();
        digest.update([empty as u8]);
        return Ok(Report {
            revision: format!("{:x}", digest.finalize()),
            empty,
            ..Default::default()
        });
    }
    let (raw, refs) = tokio::try_join!(
        run(root, &["status", "--porcelain=v2", "-z", "--branch", "--ahead-behind",
                    "--untracked-files=all", "--renames", "--ignore-submodules=dirty"], None),
        run(root, &["for-each-ref", "--format=%(refname:strip=2)%00%(objectname)%00%(upstream:remotename)%00%(upstream:remoteref)", "refs/heads/"], None),
    )?;
    let mut report = parse(&raw)?;
    report.operation = pending(&git);
    digest.update(raw.as_bytes());
    digest.update(refs.as_bytes());
    digest.update(report.operation.as_deref().unwrap_or_default());
    // Porcelain records index blob IDs but not working-tree content. Notice edits
    // that leave the same XY code while a confirmation is open.
    for item in &report.changes {
        if item.matches(false) {
            if let Ok(meta) = fs::symlink_metadata(root.join(&item.path)) {
                digest.update(meta.len().to_le_bytes());
                digest.update(format!("{:?}", meta.modified().ok()));
            }
        }
    }
    remote(root, &mut report, &refs, &mut digest).await?;
    if !report.head.is_empty() {
        report.history = history(
            &run(
                root,
                &[
                    "log",
                    "-30",
                    "--no-decorate",
                    "--format=%H%x00%an%x00%at%x00%s",
                    "HEAD",
                    "--",
                ],
                None,
            )
            .await?,
        )?;
    }
    report.revision = format!("{:x}", digest.finalize());
    Ok(report)
}
