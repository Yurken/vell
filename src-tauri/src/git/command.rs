//! Invoke the installed Git directly. No shell, caller-controlled options or raw stderr in IPC.
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
    time::timeout,
};

const INSTALL: &str = "无法启动 Git。请安装 Git 2.30 或更高版本并重启 Vell。";
const ERROR: &str = "Git 操作未完成。请在终端核对仓库状态与本机 Git 配置。";
const LIMIT: &str = "Git 输出过大，请在终端查看或缩小改动范围。";

fn executable() -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    let path = std::env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<_> = std::env::split_paths(&path)
        .filter(|dir| dir.is_absolute())
        .collect();
    #[cfg(windows)]
    for root in ["ProgramFiles", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(root) {
            dirs.push(PathBuf::from(base).join(if root == "ProgramFiles" {
                "Git/cmd"
            } else {
                "Programs/Git/cmd"
            }));
        }
    }
    #[cfg(unix)]
    dirs.push(PathBuf::from("/usr/bin"));
    dirs.into_iter()
        .map(|dir| dir.join(name))
        .find(|file| file.is_absolute() && file.is_file())
        .ok_or_else(|| INSTALL.into())
}

fn failure(stderr: &[u8], network: bool) -> String {
    let text = String::from_utf8_lossy(stderr).to_lowercase();
    if text.contains("identity unknown")
        || text.contains("user.email")
        || text.contains("auto-detect email")
    {
        "请先在 Git 中配置提交者姓名和邮箱（user.name、user.email）。"
    } else if text.contains("index.lock") {
        "Git 索引正被占用，请等待其他 Git 操作完成后刷新。"
    } else if text.contains("dubious ownership") {
        "Git 无法确认仓库所有权，请在终端核对。"
    } else if text.contains("would be overwritten") || text.contains("local changes") {
        "操作可能覆盖本地文件。请先在终端核对改动。"
    } else if text.contains("non-fast-forward")
        || text.contains("not possible to fast-forward")
        || text.contains("fetch first")
    {
        "分支已分叉或远端有新提交。请抓取并核对历史，必要时在终端合并。"
    } else if text.contains("authentication")
        || text.contains("permission denied")
        || text.contains("could not read username")
    {
        "Git 身份验证失败，请先在终端配置凭据或 SSH 密钥。"
    } else if text.contains("unknown option")
        || text.contains("is not a git command")
        || text.contains("xcode-select")
    {
        INSTALL
    } else if network {
        "远程操作未完成。请检查仓库地址、网络、凭据和分支权限。"
    } else {
        ERROR
    }
    .into()
}

async fn read(pipe: impl AsyncRead + Unpin, limit: usize) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    pipe.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| ERROR)?;
    if bytes.len() > limit {
        return Err(LIMIT.into());
    }
    Ok(bytes)
}

pub(super) fn git_command() -> Result<std::process::Command, String> {
    let mut command = std::process::Command::new(executable()?);
    // Never inherit a different work tree, index, object store or Git config override.
    for (key, _) in std::env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("GIT_")
        {
            command.env_remove(key);
        }
    }
    // Test fixtures are local only. Do not run user-defined global hooks,
    // credential helpers or URL rewrites while exercising temporary repositories.
    #[cfg(test)]
    command.env("GIT_CONFIG_NOSYSTEM", "1").env(
        "GIT_CONFIG_GLOBAL",
        if cfg!(windows) { "NUL" } else { "/dev/null" },
    );
    command.env(
        "GIT_ALLOW_PROTOCOL",
        if cfg!(test) { "file" } else { "https:ssh" },
    );
    Ok(command)
}

pub(super) async fn run(
    root: &Path,
    args: &[&str],
    input: Option<&[u8]>,
) -> Result<String, String> {
    let network = matches!(args[0], "clone" | "fetch" | "pull" | "push");
    let mut command = Command::from(git_command()?);
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    command
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("LC_ALL", "C")
        .args([
            "--no-pager",
            "--literal-pathspecs",
            "-c",
            "color.ui=false",
            "-c",
            "core.quotePath=false",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "submodule.recurse=false",
            "-c",
            "log.showSignature=false",
        ]);
    if !matches!(args[0], "init" | "clone" | "--version") {
        // Do not discover a repository in an ancestor or follow core.worktree.
        command.args(["--git-dir=.git", "--work-tree=."]);
    }
    let mut child = command
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| INSTALL)?;
    let stdin = child.stdin.take();
    let stdout = child.stdout.take().ok_or(ERROR)?;
    let stderr = child.stderr.take().ok_or(ERROR)?;
    let limit = if matches!(args[0], "diff" | "show") {
        512 * 1024
    } else {
        2 * 1024 * 1024
    };
    let task = async {
        let write = async {
            if let (Some(mut stdin), Some(body)) = (stdin, input) {
                stdin.write_all(body).await.map_err(|_| ERROR.to_owned())?;
            }
            Ok::<_, String>(())
        };
        let (status, stdout, stderr, ()) = tokio::try_join!(
            async { child.wait().await.map_err(|_| ERROR.to_owned()) },
            read(stdout, limit),
            read(stderr, 128 * 1024),
            write
        )?;
        if !status.success() {
            return Err(failure(&stderr, network));
        }
        if matches!(args[0], "diff" | "show") {
            return Ok(String::from_utf8_lossy(&stdout).into_owned());
        }
        String::from_utf8(stdout)
            .map_err(|_| "仓库中有非 UTF-8 文件名或记录，请在终端核对。".into())
    };
    timeout(Duration::from_secs(if network { 60 } else { 15 }), task)
        .await
        .map_err(|_| "Git 操作已超时。请刷新核对结果后再操作。")?
}
