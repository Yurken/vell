//! Git operates only in the project's explicitly selected local code directory.
//! Neither repository contents nor grants become workspace or backup records.
mod command;
mod status;
#[cfg(test)]
mod tests;

use crate::{
    experiment::{bound, code_workspace, LocalDirectory},
    local_directory::Directory,
    storage::Storage,
};
use command::run;
use serde::{Deserialize, Serialize};
use status::{inspect, marker, Report};
use std::{io::Read, sync::Arc};
use tauri::State;

const CHANGED: &str = "仓库状态已变化，请刷新后重新核对。";
const INVALID: &str = "请选择列表中的文件、提交或本地分支。";
const ADDRESS: &str = "请使用不含凭据、查询参数或片段的 HTTPS 仓库地址。";
const NO_REMOTE: &str = "请在终端核对远程配置。仅支持单个 HTTPS 或 SSH 目标地址。";
const CLEAN: &str = "请先提交工作区和暂存区的改动，再切换分支或拉取。";
const BUSY: &str = "Git 操作正在进行，请稍后再试。";
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Action {
    Status,
    Init,
    Clone { url: String },
    Diff { path: String, staged: bool },
    Show { hash: String },
    Stage { path: Option<String> },
    Unstage { path: Option<String> },
    Commit { message: String },
    CreateBranch { branch: String },
    SwitchBranch { branch: String },
    AddRemote { url: String },
    Fetch,
    Pull,
    Push,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Reply {
    Repository { repository: Report },
    Diff { patch: String },
    Completed { warning: String },
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 240
        && !name.starts_with('-')
        && !name.contains("..")
        && !name.contains("@{")
        && name != "@"
        && name != "HEAD"
        && name.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && !part.ends_with('.')
                && !part.ends_with(".lock")
        })
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || "_-/@+.".contains(c))
}

fn valid_address(raw: &str, configured: bool) -> bool {
    if raw.is_empty()
        || raw.len() > 2048
        || raw.contains(['\\', '?', '#'])
        || raw.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return false;
    }
    #[cfg(test)]
    if raw.starts_with("file://") {
        return true;
    }
    if configured && raw.starts_with("git@") {
        return raw[4..].split_once(':').is_some_and(|(host, repo)| {
            !host.is_empty()
                && host
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || ".-".contains(c))
                && !repo.is_empty()
                && !repo.contains('@')
        });
    }
    let Ok(url) = reqwest::Url::parse(raw) else {
        return false;
    };
    url.has_host()
        && url.path().len() > 1
        && url.password().is_none()
        && ((raw.starts_with("https://") && url.username().is_empty() && !raw.contains('@'))
            || (configured && raw.starts_with("ssh://") && matches!(url.username(), "" | "git")))
}

// Read only a regular, handle-relative untracked file. In particular, never
// dereference an untracked symlink to preview something outside the binding.
fn untracked(mut root: Arc<Directory>, path: &str) -> Result<String, String> {
    let mut parts = path.split('/').peekable();
    while let Some(name) = parts.next() {
        if parts.peek().is_some() {
            root = Arc::new(root.child(name, false).map_err(|_| INVALID)?);
            continue;
        }
        let mut bytes = Vec::new();
        root.read(name)
            .map_err(|_| "无法预览链接或受保护的文件。")?
            .take(256 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| CHANGED)?;
        if bytes.len() > 256 * 1024 {
            return Err("新文件超过 256 KiB，请用本机编辑器查看。".into());
        }
        if bytes.contains(&0) {
            return Ok("二进制文件".into());
        }
        let Ok(text) = String::from_utf8(bytes) else {
            return Ok("非 UTF-8 文件".into());
        };
        let mut patch = format!(
            "--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{} @@\n",
            text.lines().count()
        );
        for line in text.lines() {
            patch.push('+');
            patch.push_str(line);
            patch.push('\n');
        }
        return Ok(patch);
    }
    Err(INVALID.into())
}

async fn diff(dir: &LocalDirectory, report: &Report, action: &Action) -> Result<String, String> {
    let mut args = vec![
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--no-relative",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--unified=3",
    ];
    match action {
        Action::Show { hash } => {
            if !report.history.iter().any(|item| &item.hash == hash) {
                return Err(INVALID.into());
            }
            args[0] = "show";
            args.extend(["--format=", "--first-parent", "--root", hash, "--"]);
        }
        Action::Diff { path, staged } => {
            let item = report
                .changes
                .iter()
                .find(|item| &item.path == path && item.matches(*staged))
                .ok_or(INVALID)?;
            if item.worktree == '?' {
                return untracked(dir.verify()?, path);
            }
            if *staged {
                args.push("--cached");
            }
            args.extend(["--", path]);
            if *staged {
                if let Some(original) = &item.original {
                    args.push(original);
                }
            }
        }
        _ => return Err(INVALID.into()),
    }
    run(&dir.path, &args, None).await
}

async fn stage(
    dir: &LocalDirectory,
    report: &Report,
    path: Option<&str>,
    undo: bool,
) -> Result<(), String> {
    let mut files = Vec::new();
    for item in &report.changes {
        if !item.matches(undo) || path.is_some_and(|p| p != item.path) {
            continue;
        }
        if item.conflict || item.submodule {
            return Err("请先在终端处理冲突或嵌套仓库。".into());
        }
        if !undo && path.is_some() && dir.path.join(&item.path).is_dir() {
            return Err("文件已替换为目录，请逐项核对目录内的更改。".into());
        }
        files.push(item.path.as_str());
        if undo && item.index == 'R' {
            files.push(item.original.as_deref().ok_or(INVALID)?);
        }
    }
    if files.is_empty() {
        return Err(INVALID.into());
    }
    // Always pass the reviewed paths, including for "all". No wildcard matching
    // and no reset of HEAD, even when no initial commit exists.
    let mut args = if undo {
        vec!["reset", "-q"]
    } else {
        vec!["add", "-A"]
    };
    args.extend(["--pathspec-from-file=-", "--pathspec-file-nul"]);
    run(&dir.path, &args, Some(files.join("\0").as_bytes())).await?;
    Ok(())
}

async fn sync(dir: &LocalDirectory, report: &Report, action: &Action) -> Result<(), String> {
    let remote = report.remote.as_ref().ok_or(NO_REMOTE)?;
    let name = remote.name.as_str();
    let push = matches!(action, Action::Push);
    let address = if push {
        &remote.push_url
    } else {
        &remote.fetch_url
    };
    if address.is_none() {
        return Err(NO_REMOTE.into());
    }
    if matches!(action, Action::Fetch) {
        run(
            &dir.path,
            &["fetch", "--no-recurse-submodules", "--no-prune", name],
            None,
        )
        .await?;
        return Ok(());
    }
    if !valid_name(&report.branch) || report.head.is_empty() || !valid_name(&remote.branch) {
        return Err("请先切换到本地分支并创建提交。".into());
    }
    let target = format!("refs/heads/{}", remote.branch);
    if push {
        let spec = format!("refs/heads/{}:{target}", report.branch);
        let mut args = vec![
            "push",
            "--no-force",
            "--no-follow-tags",
            "--recurse-submodules=no",
        ];
        if report.upstream.is_empty() {
            args.push("--set-upstream");
        }
        args.extend([name, &spec]);
        run(&dir.path, &args, None).await?;
    } else {
        if !report.changes.is_empty() {
            return Err(CLEAN.into());
        }
        // Pull in two steps so even ignored local files are protected, and
        // recheck the local branch after the network round trip.
        run(
            &dir.path,
            &[
                "fetch",
                "--no-recurse-submodules",
                "--no-prune",
                name,
                &target,
            ],
            None,
        )
        .await?;
        dir.verify()?;
        let fetched = run(
            &dir.path,
            &["rev-parse", "--verify", "FETCH_HEAD^{commit}"],
            None,
        )
        .await?;
        let current = inspect(dir).await?;
        if current.head != report.head
            || current.branch != report.branch
            || !current.changes.is_empty()
            || current.operation.is_some()
        {
            return Err(CHANGED.into());
        }
        run(
            &dir.path,
            &[
                "merge",
                "--ff-only",
                "--no-autostash",
                "--no-overwrite-ignore",
                "--no-edit",
                fetched.trim(),
            ],
            None,
        )
        .await?;
    }
    Ok(())
}

async fn mutate(dir: &LocalDirectory, report: &Report, action: &Action) -> Result<(), String> {
    let root = &dir.path;
    if !report.initialized {
        match action {
            Action::Init => {
                run(root, &["init", "--initial-branch=main", "."], None).await?;
            }
            Action::Clone { url } if report.empty => {
                if !valid_address(url, false) {
                    return Err(ADDRESS.into());
                }
                run(
                    root,
                    &[
                        "clone",
                        "--no-local",
                        "--no-recurse-submodules",
                        "--",
                        url,
                        ".",
                    ],
                    None,
                )
                .await?;
            }
            Action::Clone { .. } => return Err("克隆需要空目录，请更换关联目录。".into()),
            _ => return Err("请先打开、初始化或克隆 Git 仓库。".into()),
        }
        return Ok(());
    }
    if report.operation.is_some() || report.changes.iter().any(|f| f.conflict) {
        return Err("仓库有冲突或未完成的操作，请先在终端处理后刷新。".into());
    }
    match action {
        Action::Stage { path } => stage(dir, report, path.as_deref(), false).await?,
        Action::Unstage { path } => stage(dir, report, path.as_deref(), true).await?,
        Action::Commit { message } => {
            if message.trim().is_empty()
                || message.len() > 16000
                || message.contains('\0')
                || !report.changes.iter().any(|c| c.matches(true))
            {
                return Err("请暂存要提交的文件并填写提交说明。".into());
            }
            if report.branch.is_empty() {
                return Err("当前 HEAD 已分离，请先新建或切换到本地分支。".into());
            }
            run(
                root,
                &["commit", "--file=-"],
                Some(message.trim().as_bytes()),
            )
            .await?;
        }
        Action::CreateBranch { branch } => {
            if !valid_name(branch) || report.head.is_empty() || report.branches.contains(branch) {
                return Err("请先创建提交，并使用未占用的有效分支名。".into());
            }
            run(root, &["switch", "-c", branch], None).await?;
        }
        Action::SwitchBranch { branch } => {
            if !valid_name(branch) || !report.branches.contains(branch) {
                return Err(INVALID.into());
            }
            if !report.changes.is_empty() {
                return Err(CLEAN.into());
            }
            run(
                root,
                &[
                    "checkout",
                    "--no-guess",
                    "--no-overwrite-ignore",
                    branch,
                    "--",
                ],
                None,
            )
            .await?;
        }
        Action::AddRemote { url } if report.remote.is_none() => {
            if !valid_address(url, false) {
                return Err(ADDRESS.into());
            }
            run(root, &["remote", "add", "origin", url], None).await?;
        }
        Action::Fetch | Action::Pull | Action::Push => sync(dir, report, action).await?,
        _ => return Err(CHANGED.into()),
    }
    Ok(())
}

async fn execute(
    dir: &LocalDirectory,
    revision: Option<&str>,
    action: Action,
) -> Result<Reply, String> {
    let _guard = dir.verify()?;
    let repository = inspect(dir).await?;
    if matches!(action, Action::Status) {
        return Ok(Reply::Repository { repository });
    }
    if revision != Some(&repository.revision) || marker(&dir.path)? != repository.initialized {
        return Err(CHANGED.into());
    }
    dir.verify()?;
    if matches!(action, Action::Diff { .. } | Action::Show { .. }) {
        return Ok(Reply::Diff {
            patch: diff(dir, &repository, &action).await?,
        });
    }
    mutate(dir, &repository, &action).await?;
    // A failed refresh must not invite a caller to repeat a successful push/commit.
    if dir.verify().is_ok() {
        if let Ok(repository) = inspect(dir).await {
            return Ok(Reply::Repository { repository });
        }
    }
    Ok(Reply::Completed {
        warning: "操作已完成，状态刷新失败。请手动刷新，勿重复执行。".into(),
    })
}

#[tauri::command]
pub(crate) async fn git_repository(
    storage: State<'_, Storage>,
    project_id: String,
    binding: String,
    revision: Option<String>,
    request: Action,
) -> Result<Reply, String> {
    // A selection can still be rendering its diff when the user clicks "+". Let
    // that read finish before revalidating the binding and the reviewed revision.
    let _lock = tokio::time::timeout(std::time::Duration::from_secs(2), LOCK.lock())
        .await
        .map_err(|_| BUSY)?;
    let dir = code_workspace(&storage, &project_id, &binding).await?;
    let result = execute(&dir, revision.as_deref(), request).await?;
    bound(&storage, &project_id, &binding).await?;
    Ok(result)
}
