//! Local, text-only XeLaTeX proof. Never invoke a shell or accept source files.
#[path = "compile_images.rs"]
mod images;
#[path = "compile_math.rs"]
mod math;
#[path = "compile_source.rs"]
mod source;
#[path = "compile_syntax.rs"]
mod syntax;
#[path = "compile_tex.rs"]
mod tex;

use crate::pdf::checked_digest;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::Duration,
};
use tauri::{ipc::Response, State, Window};
use tauri_plugin_dialog::DialogExt;
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::Mutex,
    time::timeout,
};

const INSTALL: &str =
    "未找到完整的 TeX Live。请安装 MacTeX 或 Windows 版 TeX Live，也可以导出 TeX 源稿。";
const TEMP: &str = "无法写入排版临时目录，请检查可用空间。";
const STALE: &str = "预览已失效，请重新排版。";
const OUTPUT: &str = "无法生成 PDF，请检查 TeX Live 的 xdvipdfmx 和字体。";
const BUSY: &str = "已有文稿正在排版。";

struct Compiled {
    token: String,
    pdf: Arc<Vec<u8>>,
}
#[derive(Default)]
pub struct CompileState(Mutex<Option<Compiled>>);

#[derive(Serialize)]
pub struct Proof {
    token: String,
    warnings: Vec<String>,
}

#[cfg(target_os = "macos")]
fn installation() -> Option<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    let bin = std::fs::canonicalize("/Library/TeX/texbin").ok()?;
    if !bin.starts_with("/usr/local/texlive") {
        return None;
    }
    for name in ["xelatex", "xdvipdfmx"] {
        let exe = bin.join(name).canonicalize().ok()?;
        if exe.parent() != Some(bin.as_path()) {
            return None;
        }
        let metadata = exe.metadata().ok()?;
        if !metadata.is_file() || metadata.uid() != 0 || metadata.mode() & 0o022 != 0 {
            return None;
        }
    }
    Some(bin)
}

#[cfg(windows)]
fn installation() -> Option<PathBuf> {
    // Only machine locations, never a PATH entry, working directory or registry command.
    for base in [r"C:\Program Files\texlive", r"C:\texlive"] {
        for year in (2023..=2030).rev() {
            let bin = PathBuf::from(base)
                .join(year.to_string())
                .join(r"bin\windows");
            let Ok(real) = bin.canonicalize() else {
                continue;
            };
            let name = real.to_string_lossy();
            if !name
                .trim_start_matches(r"\\?\")
                .eq_ignore_ascii_case(&bin.to_string_lossy())
            {
                continue;
            }
            if ["xelatex.exe", "xdvipdfmx.exe"].iter().all(|exe| {
                let file = bin.join(exe);
                file.is_file()
                    && file
                        .canonicalize()
                        .is_ok_and(|p| p.parent() == Some(real.as_path()))
            }) {
                return Some(bin);
            }
        }
    }
    None
}

#[cfg(not(any(target_os = "macos", windows)))]
fn installation() -> Option<PathBuf> {
    None
}

async fn execute(bin: &Path, work: &Path, program: &str, args: &[&str]) -> Result<bool, String> {
    let mut cmd = Command::new(
        bin.join(program)
            .with_extension(std::env::consts::EXE_EXTENSION),
    );
    cmd.current_dir(work)
        .args(args)
        .env_clear()
        .env("PATH", bin)
        .env("openin_any", "p")
        .env("openout_any", "p")
        .env("shell_escape", "f")
        .env("MKTEXPK", "0")
        .env("MKTEXTFM", "0")
        .env("MKTEXFMT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for key in [
        "HOME",
        "USERPROFILE",
        "TEMP",
        "TMP",
        "TMPDIR",
        "TEXMFHOME",
        "TEXMFCONFIG",
        "TEXMFVAR",
        "TEXMFCACHE",
    ] {
        cmd.env(key, work);
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(0x08000000);
        if let Some(root) = std::env::var_os("SystemRoot") {
            cmd.env("SystemRoot", root);
        }
    }
    let mut process = cmd.spawn().map_err(|_| INSTALL)?;
    match timeout(Duration::from_secs(25), process.wait()).await {
        Ok(status) => Ok(status.map_err(|_| INSTALL)?.success()),
        Err(_) => {
            let _ = process.kill().await;
            Err("排版超时，已停止当前进程。请缩短文稿或稍后再试。".into())
        }
    }
}

async fn read(work: &Path, name: &str, limit: u64) -> Result<Vec<u8>, String> {
    let file = work.join(name);
    if !fs::symlink_metadata(&file)
        .await
        .is_ok_and(|meta| meta.is_file() && meta.len() <= limit)
    {
        return Err(OUTPUT.into());
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .await
        .map_err(|_| OUTPUT)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| OUTPUT)?;
    if bytes.len() as u64 > limit {
        return Err(OUTPUT.into());
    }
    Ok(bytes)
}

async fn build(source: tex::Source, bin: PathBuf) -> Result<(Proof, Vec<u8>), String> {
    let dir = tempfile::Builder::new()
        .prefix("vell-proof-")
        .tempdir()
        .map_err(|_| TEMP)?;
    let work = dir.path();
    for (i, bytes) in source.figures.iter().enumerate() {
        fs::write(work.join(format!("figure-{}.png", i + 1)), bytes)
            .await
            .map_err(|_| TEMP)?;
    }
    fs::write(work.join("draft.tex"), &source.text)
        .await
        .map_err(|_| TEMP)?;
    // -no-pdf keeps the driver out of XeTeX's process tree. Bound each process independently.
    let mut warnings = vec![];
    for _ in 0..if source.references { 2 } else { 1 } {
        let success = execute(
            &bin,
            work,
            "xelatex",
            &[
                "-no-pdf",
                "-no-shell-escape",
                "-no-parse-first-line",
                "-halt-on-error",
                "-file-line-error",
                "-interaction=nonstopmode",
                "draft.tex",
            ],
        )
        .await?;
        let bytes = read(work, "draft.log", 8 * 1024 * 1024)
            .await
            .unwrap_or_default();
        let log = String::from_utf8_lossy(&bytes);
        if !success {
            return Err(tex::diagnose(&log, &source));
        }
        warnings = tex::warnings(&log);
    }
    if !execute(
        &bin,
        work,
        "xdvipdfmx",
        &["-q", "-o", "draft.pdf", "draft.xdv"],
    )
    .await?
    {
        return Err(OUTPUT.into());
    }
    let bytes = read(work, "draft.pdf", 64 * 1024 * 1024).await?;
    let token = checked_digest(&bytes).map_err(|_| OUTPUT)?;
    warnings.extend(source.notices);
    Ok((Proof { token, warnings }, bytes))
}

#[tauri::command]
pub async fn compile_draft<R: tauri::Runtime>(
    window: Window<R>,
    state: State<'_, CompileState>,
    draft: tex::Manuscript,
) -> Result<Proof, String> {
    let mut last = state.0.try_lock().map_err(|_| BUSY)?;
    let source = tauri::async_runtime::spawn_blocking(move || tex::render(&draft))
        .await
        .map_err(|_| "文稿处理失败。")??;
    let bin = installation().ok_or(INSTALL)?;
    #[cfg(windows)]
    if !bin.starts_with(r"C:\Program Files\texlive") {
        use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind};
        let message=format!("以下程序位于 Program Files 之外，将读取本次文稿和图片。仅在确认安装来源可靠时继续。\n\n{}\n{}",bin.join("xelatex.exe").display(),bin.join("xdvipdfmx.exe").display());
        let allowed = tauri::async_runtime::spawn_blocking(move || {
            window
                .dialog()
                .message(message)
                .parent(&window)
                .title("确认本机排版程序")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "本次信任".into(),
                    "取消".into(),
                ))
                .blocking_show()
        })
        .await
        .map_err(|_| "无法确认排版程序。")?;
        if !allowed {
            return Err("已取消排版。".into());
        }
        if installation().as_ref() != Some(&bin) {
            return Err(INSTALL.into());
        }
    }
    #[cfg(not(windows))]
    let _ = window;
    let (proof, pdf) = build(source, bin).await?;
    *last = Some(Compiled {
        token: proof.token.clone(),
        pdf: Arc::new(pdf),
    });
    Ok(proof)
}

fn current(state: &CompileState, token: &str) -> Result<Arc<Vec<u8>>, String> {
    let lock = state.0.try_lock().map_err(|_| BUSY)?;
    lock.as_ref()
        .filter(|p| p.token == token)
        .map(|p| Arc::clone(&p.pdf))
        .ok_or_else(|| STALE.into())
}

#[tauri::command]
pub async fn read_compiled_pdf(
    state: State<'_, CompileState>,
    token: String,
) -> Result<Response, String> {
    Ok(Response::new(current(&state, &token)?.as_ref().clone()))
}

async fn save(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let error = "PDF 未能保存，请检查文件权限和可用空间。";
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
    {
        return Err("请使用 .pdf 扩展名。".into());
    }
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    opts.mode(0o600);
    let mut file = opts.open(path).await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::AlreadyExists {
            "该文件已存在，请更换文件名后另存。"
        } else {
            error
        }
    })?;
    if file.write_all(bytes).await.is_err() || file.sync_all().await.is_err() {
        drop(file);
        let _ = fs::remove_file(path).await;
        return Err(error.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn save_compiled_pdf<R: tauri::Runtime>(
    window: Window<R>,
    state: State<'_, CompileState>,
    token: String,
) -> Result<bool, String> {
    let pdf = current(&state, &token)?;
    let file = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("另存排版稿")
            .set_file_name("Vell.pdf")
            .add_filter("PDF", &["pdf"])
            .blocking_save_file()
    })
    .await
    .map_err(|_| "无法打开系统保存对话框。")?;
    let Some(selected) = file else {
        return Ok(false);
    };
    save(&selected.into_path().map_err(|_| "保存位置无效。")?, &pdf).await?;
    Ok(true)
}
#[cfg(test)]
#[path = "compile_tests.rs"]
mod tests;
