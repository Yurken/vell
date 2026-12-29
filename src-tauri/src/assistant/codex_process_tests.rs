use super::*;
use std::fs;

#[test]
fn fixed_stdio_and_environment_without_shell_or_secrets() {
    let temp = tempfile::tempdir().unwrap();
    let exe = env::current_exe().unwrap();
    let cmd = command(&exe, temp.path()).unwrap();
    assert!(cmd.get_kill_on_drop());
    let native = cmd.as_std();
    assert_eq!(native.get_program(), exe);
    assert_eq!(native.get_current_dir(), Some(temp.path()));
    assert_eq!(
        native.get_args().collect::<Vec<_>>(),
        ["app-server", "--stdio"]
    );
    for (name, _) in native.get_envs() {
        let key = name.to_string_lossy().to_uppercase();
        assert!(!key.contains("KEY") && !key.contains("TOKEN"));
        assert!(!key.starts_with("VELL") && !key.starts_with("MCP"));
    }
    assert!(command(Path::new(EXE), temp.path()).is_err());
    assert!(command(&exe, Path::new(".")).is_err());
}

#[test]
fn lookup_skips_the_working_directory_and_relative_entries() {
    let temp = tempfile::tempdir().unwrap();
    let cwd = temp.path().canonicalize().unwrap();
    assert!(in_directory(Path::new(""), &cwd).is_none());
    assert!(in_directory(Path::new("tools"), &cwd).is_none());
    assert!(in_directory(Path::new("."), &cwd).is_none());
    assert!(in_directory(&cwd, &cwd).is_none());
}

#[cfg(unix)]
#[test]
fn skip_scripts_and_find_native_package_without_running_the_wrapper() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let bin = root.join("bin");
    fs::create_dir(&bin).unwrap();
    let wrapper = bin.join(EXE);
    fs::write(&wrapper, b"#!/usr/bin/env node\n").unwrap();
    fs::set_permissions(&wrapper, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(in_directory(&bin, &root).is_none());
    let target = match (env::consts::OS, env::consts::ARCH) {
        ("macos", "aarch64") => "aarch64-apple-darwin",
        ("macos", "x86_64") => "x86_64-apple-darwin",
        ("linux", "aarch64") => "aarch64-unknown-linux-musl",
        ("linux", "x86_64") => "x86_64-unknown-linux-musl",
        _ => return,
    };
    let vendor = root
        .join("lib/node_modules/@openai/codex/vendor")
        .join(target)
        .join("codex");
    fs::create_dir_all(&vendor).unwrap();
    let executable = env::current_exe().unwrap().canonicalize().unwrap();
    symlink(&executable, vendor.join(EXE)).unwrap();
    assert_eq!(in_directory(&bin, &root), Some(executable));
    assert!(in_directory(&bin, &bin).is_none());
}

#[cfg(windows)]
#[test]
fn skip_batch_files_and_network_executables() {
    let cwd = env::temp_dir();
    assert!(command(Path::new(r"C:\bin\codex.cmd"), &cwd).is_err());
    assert!(command(Path::new(r"\\server\tools\codex.exe"), &cwd).is_err());
    let temp = tempfile::tempdir().unwrap();
    let bin = temp.path().join("bin");
    fs::create_dir(&bin).unwrap();
    fs::write(bin.join("codex.cmd"), "exit").unwrap();
    assert!(in_directory(&bin, &cwd).is_none());
}
