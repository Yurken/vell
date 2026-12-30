//! Resolve Codex locally. Neither a project nor a model profile supplies a
//! command line, an executable name, a working directory or extra environment.
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::process::{Child, Command};

#[cfg(windows)]
const EXE: &str = "codex.exe";
#[cfg(not(windows))]
const EXE: &str = "codex";
const START_FAILED: &str = "无法启动 Codex CLI，请检查安装位置和执行权限。";

fn local(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        // Never resolve a network share or drive-relative executable.
        path.is_absolute()
            && matches!(path.components().next(), Some(Component::Prefix(p))
                if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
    }
    #[cfg(not(windows))]
    {
        path.is_absolute()
    }
}

fn binary(path: &Path, cwd: &Path) -> Option<PathBuf> {
    let resolved = path.canonicalize().ok()?;
    if !local(&resolved) || resolved.parent() == Some(cwd) {
        return None;
    }
    let metadata = resolved.metadata().ok()?;
    if !metadata.is_file() {
        return None;
    }
    #[cfg(unix)]
    {
        use std::{io::Read, os::unix::fs::PermissionsExt};
        let mode = metadata.permissions().mode();
        if mode & 0o111 == 0 || mode & 0o002 != 0 {
            return None;
        }
        // npm's "codex" is often a Node shebang. Prefer its native payload.
        let mut magic = [0; 4];
        std::fs::File::open(&resolved)
            .ok()?
            .read_exact(&mut magic)
            .ok()?;
        match u32::from_be_bytes(magic) {
            0x7f454c46 | 0xcffaedfe | 0xfeedfacf | 0xcafebabe | 0xcafebabf => (),
            _ => return None,
        }
    }
    #[cfg(windows)]
    if !resolved.extension()?.eq_ignore_ascii_case("exe") {
        return None;
    }
    Some(resolved)
}

// npm may flatten optional platform packages or nest them inside @openai/codex.
// Resolve the payload in either layout without invoking node, cmd or powershell.
fn npm(bin: &Path, cwd: &Path) -> Option<PathBuf> {
    let (platform, target) = match (env::consts::OS, env::consts::ARCH) {
        ("windows", "x86_64") => ("win32-x64", "x86_64-pc-windows-msvc"),
        ("windows", "aarch64") => ("win32-arm64", "aarch64-pc-windows-msvc"),
        ("macos", "x86_64") => ("darwin-x64", "x86_64-apple-darwin"),
        ("macos", "aarch64") => ("darwin-arm64", "aarch64-apple-darwin"),
        ("linux", "x86_64") => ("linux-x64", "x86_64-unknown-linux-musl"),
        ("linux", "aarch64") => ("linux-arm64", "aarch64-unknown-linux-musl"),
        _ => return None,
    };
    #[cfg(windows)]
    let modules = bin.join("node_modules/@openai");
    #[cfg(not(windows))]
    let modules = bin.parent()?.join("lib/node_modules/@openai");
    let cli = modules.join("codex");
    let package = format!("codex-{platform}");
    for root in [
        cli.join("node_modules/@openai").join(&package),
        modules.join(package),
        cli,
    ] {
        let vendor = root.join("vendor").join(target);
        for dir in ["codex", "bin"] {
            if let Some(file) = binary(&vendor.join(dir).join(EXE), cwd) {
                return Some(file);
            }
        }
    }
    None
}

fn in_directory(dir: &Path, cwd: &Path) -> Option<PathBuf> {
    if !local(dir) {
        return None;
    }
    let dir = dir.canonicalize().ok()?;
    if dir == cwd || !local(&dir) || dir.ends_with("node_modules/.bin") {
        return None;
    }
    let direct = dir.join(EXE);
    binary(&direct, cwd).or_else(|| {
        if direct.is_file() || dir.join("codex.cmd").is_file() {
            npm(&dir, cwd)
        } else {
            None
        }
    })
}

pub(super) fn locate() -> Option<PathBuf> {
    let cwd = env::current_dir().ok()?.canonicalize().ok()?;
    let mut dirs = Vec::new();
    #[cfg(target_os = "macos")]
    {
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Some(home) = env::var_os("HOME") {
            roots.push(PathBuf::from(home).join("Applications"));
        }
        for root in roots {
            for app in ["ChatGPT.app", "Codex.app"] {
                let resources = root.join(app).join("Contents/Resources");
                dirs.push(resources.join("codex-cli/CodexCLI.app/Contents/MacOS"));
                dirs.push(resources);
            }
        }
        dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    }
    #[cfg(unix)]
    if let Some(home) = env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".local/bin"));
    }
    #[cfg(windows)]
    {
        if let Some(local) = env::var_os("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local).join("Programs/OpenAI/Codex/bin"));
        }
        if let Some(roaming) = env::var_os("APPDATA") {
            dirs.push(PathBuf::from(roaming).join("npm"));
        }
    }
    if let Some(path) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&path));
    }
    dirs.iter().find_map(|dir| in_directory(dir, &cwd))
}

fn command(path: &Path, cwd: &Path) -> Result<Command, String> {
    if !local(path) || !local(cwd) {
        return Err(START_FAILED.into());
    }
    #[cfg(windows)]
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        return Err(START_FAILED.into());
    }
    let mut cmd = Command::new(path);
    cmd.current_dir(cwd)
        .args(["app-server", "--stdio"])
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    // Codex manages login. Do not forward Vell, API or MCP secrets, loader
    // overrides, or the launching shell's search path to the child.
    for key in [
        "HOME",
        "USER",
        "LANG",
        "TMPDIR",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramData",
        "SystemRoot",
    ] {
        if let Some(value) = env::var_os(key) {
            cmd.env(key, value);
        }
    }
    if let Some(home) = env::var_os("CODEX_HOME").filter(|value| local(Path::new(value))) {
        cmd.env("CODEX_HOME", home);
    }
    #[cfg(unix)]
    cmd.env("PATH", "/usr/bin:/bin");
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if let Some(root) = env::var_os("SystemRoot").filter(|value| local(Path::new(value))) {
            cmd.env("PATH", PathBuf::from(root).join("System32"));
        }
    }
    Ok(cmd)
}

pub(super) fn spawn(path: &Path, cwd: &Path) -> Result<Child, String> {
    command(path, cwd)?.spawn().map_err(|_| START_FAILED.into())
}

// Only the interactive panel runs development tools. Keep the isolated
// research provider's PATH, cwd and permission policy unchanged.
pub(super) fn coding_command(path: &Path, cwd: &Path) -> Result<Command, String> {
    let mut cmd = command(path, cwd)?;
    let mut dirs = Vec::new();
    #[cfg(unix)]
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].map(PathBuf::from));
    if let Some(value) = env::var_os("PATH") {
        dirs.extend(
            env::split_paths(&value)
                .filter(|p| local(p) && p.canonicalize().is_ok_and(|dir| !dir.starts_with(cwd))),
        );
    }
    if !dirs.is_empty() {
        cmd.env("PATH", env::join_paths(dirs).map_err(|_| START_FAILED)?);
    }
    for key in ["SHELL", "SSH_AUTH_SOCK"] {
        if let Some(value) = env::var_os(key).filter(|p| local(Path::new(p))) {
            cmd.env(key, value);
        }
    }
    Ok(cmd)
}

#[cfg(test)]
#[path = "codex_process_tests.rs"]
mod tests;
