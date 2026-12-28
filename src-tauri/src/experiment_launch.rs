use serde::Deserialize;
use std::{path::Path, process::Command};

const ERROR: &str = "无法打开该目录，请检查系统权限。";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Target {
    Files,
    Terminal,
}

// A path is one argument to a fixed GUI application, or a working directory.
// Nothing from a project file, environment PATH or model is a command string.
#[cfg(target_os = "macos")]
fn command(path: &Path, target: Target) -> Result<Command, String> {
    let application = match target {
        Target::Terminal => "/System/Applications/Utilities/Terminal.app",
        Target::Files => "/System/Library/CoreServices/Finder.app",
    };
    if !path.is_absolute() || !Path::new(application).is_dir() {
        return Err(ERROR.into());
    }
    let mut command = Command::new("/usr/bin/open");
    command
        .current_dir("/")
        .arg("-a")
        .arg(application)
        .arg(path);
    Ok(command)
}

#[cfg(windows)]
fn command(path: &Path, target: Target) -> Result<Command, String> {
    use std::{
        ffi::OsString,
        os::windows::{ffi::OsStringExt, process::CommandExt},
        path::PathBuf,
    };
    use windows_sys::Win32::System::SystemInformation::{
        GetSystemDirectoryW, GetWindowsDirectoryW,
    };
    let mut buf = [0u16; 32768];
    // SAFETY: buf has the stated number of writable UTF-16 code units.
    let n = unsafe {
        match target {
            Target::Files => GetWindowsDirectoryW(buf.as_mut_ptr(), buf.len() as u32),
            Target::Terminal => GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32),
        }
    } as usize;
    if n == 0 || n >= buf.len() || !path.is_absolute() {
        return Err(ERROR.into());
    }
    let system = PathBuf::from(OsString::from_wide(&buf[..n]));
    if !system.is_absolute() {
        return Err(ERROR.into());
    }
    let raw = path.to_str().ok_or(ERROR)?;
    let native = Path::new(raw.strip_prefix(r"\\?\").unwrap_or(raw));
    if !native.is_absolute() {
        return Err(ERROR.into());
    }
    match target {
        Target::Files => {
            let mut command = Command::new(system.join("explorer.exe"));
            command.current_dir(system).arg(native);
            Ok(command)
        }
        Target::Terminal => {
            let mut command = Command::new(system.join("cmd.exe"));
            // /D disables AutoRun. No /C or /K and no string interpolation.
            command
                .current_dir(native)
                .arg("/D")
                .creation_flags(0x10)
                .env("NoDefaultCurrentDirectoryInExePath", "1");
            Ok(command)
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn command(_: &Path, _: Target) -> Result<Command, String> {
    Err(ERROR.into())
}

pub(super) fn launch(path: &Path, target: Target) -> Result<(), String> {
    let mut cmd = command(path, target)?;
    #[cfg(windows)]
    {
        cmd.spawn().map_err(|_| ERROR)?;
    }
    #[cfg(not(windows))]
    {
        use std::process::Stdio;
        let status = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|_| ERROR)?;
        if !status.success() {
            return Err(ERROR.into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_fixed_actions() {
        for input in [r#""shell""#, r#""terminal --run""#, r#"{"command":"test"}"#] {
            assert!(serde_json::from_str::<Target>(input).is_err());
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn mac_uses_system_tool_and_one_literal_argument() {
        let path = Path::new("/tmp/synthetic & $(fixture) ' 目录");
        for target in [Target::Files, Target::Terminal] {
            let cmd = command(path, target).unwrap();
            assert_eq!(cmd.get_program(), "/usr/bin/open");
            assert_eq!(cmd.get_current_dir().unwrap(), Path::new("/"));
            let args: Vec<_> = cmd.get_args().collect();
            assert_eq!(args.len(), 3);
            assert_eq!(args[0], "-a");
            assert!(Path::new(args[1]).starts_with("/System"));
            assert_eq!(args[2], path);
        }
        assert!(command(Path::new("--args"), Target::Terminal).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn cmd_never_interprets_folder_text() {
        let path = Path::new(r"C:\synthetic & %fixture% 测试");
        let cmd = command(path, Target::Terminal).unwrap();
        assert_eq!(cmd.get_current_dir(), Some(path));
        assert_eq!(cmd.get_args().collect::<Vec<_>>(), vec!["/D"]);
        assert!(Path::new(cmd.get_program()).is_absolute());
    }
}
