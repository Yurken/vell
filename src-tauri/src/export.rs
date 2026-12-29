use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const BAD_NAME: &str = "导出文件名无效，请修改后重试。";
const WRITE_ERROR: &str = "无法导出文件，请检查磁盘空间或选择其他保存位置。";
const UNSUPPORTED: &str = "不支持此导出格式。";

// Win32 device names stay reserved even with an extension such as NUL.notes.md.
fn windows_device(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_uppercase();
    matches!(
        base.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || base
        .strip_prefix("COM")
        .or_else(|| base.strip_prefix("LPT"))
        .is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
}

fn suggested_file(name: &str) -> Result<(String, &'static str, &'static str), String> {
    if name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || name.chars().any(char::is_control)
    {
        return Err(BAD_NAME.into());
    }
    let (stem, ext) = name.rsplit_once('.').ok_or(UNSUPPORTED)?;
    let (ext, label) = match ext.to_ascii_lowercase().as_str() {
        "txt" => ("txt", "纯文本"),
        "md" => ("md", "Markdown"),
        "json" => ("json", "JSON"),
        "tex" => ("tex", "LaTeX"),
        "bib" => ("bib", "BibTeX"),
        "csv" => ("csv", "CSV"),
        "ics" => ("ics", "iCalendar"),
        _ => return Err(UNSUPPORTED.into()),
    };
    // A long heading must not truncate the extension or the final UTF-8 character.
    let stem = stem.trim().trim_matches('.').trim();
    let stem = if stem.is_empty() { "Vell" } else { stem };
    let mut filename = format!("{}.{ext}", stem.chars().take(60).collect::<String>());
    if windows_device(&filename) {
        filename.insert(0, '_');
    }
    Ok((filename, ext, label))
}

fn write_new(path: &Path, text: &[u8]) -> io::Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    let result = file.write_all(text).and_then(|_| file.sync_all());
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

fn save_selection(
    selected: Option<PathBuf>,
    ext: &str,
    bytes: impl AsRef<[u8]>,
    confirm_replace: impl FnOnce(&Path) -> bool,
) -> Result<(), String> {
    let text = bytes.as_ref();
    let Some(path) = selected else { return Ok(()) };
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(ext))
    {
        return Err(format!("请选择扩展名为 .{ext} 的文件。"));
    }
    let name = path.file_name().ok_or(BAD_NAME)?.to_string_lossy();
    if windows_device(&name) || name.contains(':') {
        return Err("此文件名在 Windows 上不可用，请换一个名称。".into());
    }

    // Never truncate a file which appeared between the picker and the write.
    match write_new(&path, text) {
        Ok(()) => return Ok(()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(WRITE_ERROR.into()),
    }

    let original = fs::symlink_metadata(&path).map_err(|_| WRITE_ERROR)?;
    if !original.is_file() || original.permissions().readonly() {
        return Err(WRITE_ERROR.into());
    }
    if !confirm_replace(&path) {
        return Ok(());
    }
    // Write the complete replacement beside the original, so a full disk or
    // interrupted export can't destroy the user's previous draft.
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let temp = path.with_file_name(format!(".vell-{}-{id}.tmp", std::process::id()));
    write_new(&temp, text).map_err(|_| WRITE_ERROR)?;
    let unchanged = fs::symlink_metadata(&path).is_ok_and(|file| {
        file.is_file()
            && file.len() == original.len()
            && file.modified().ok() == original.modified().ok()
    });
    if !unchanged || fs::rename(&temp, &path).is_err() {
        let _ = fs::remove_file(&temp);
        return Err(WRITE_ERROR.into());
    }
    Ok(())
}

// Only a suggested filename crosses IPC. The native picker provides the path.
#[tauri::command]
pub async fn export_text<R: tauri::Runtime>(
    window: tauri::Window<R>,
    name: String,
    text: String,
) -> Result<(), String> {
    let (filename, ext, label) = suggested_file(&name)?;
    show_save_dialog(window, filename, ext, label, text.into_bytes()).await
}

// The webview can specify a round and completeness, never a path or an extension.
fn word_name(response: Option<&tauri::http::HeaderValue>) -> Result<String, String> {
    let Some(header) = response else {
        return Ok("Vell.docx".into());
    };
    let (kind, value) = header
        .to_str()
        .ok()
        .and_then(|s| s.split_once('-'))
        .ok_or(BAD_NAME)?;
    let suffix = match kind {
        "full" => "",
        "partial" => "-部分",
        _ => return Err(BAD_NAME.into()),
    };
    let round = value.parse::<u32>().map_err(|_| BAD_NAME)?;
    if round == 0 || round.to_string() != value {
        return Err(BAD_NAME.into());
    }
    Ok(format!("Vell-第{round}轮-回复{suffix}.docx"))
}

#[tauri::command]
pub async fn export_package<R: tauri::Runtime>(
    window: tauri::Window<R>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(UNSUPPORTED.into());
    };
    let format = request
        .headers()
        .get("x-vell-format")
        .and_then(|x| x.to_str().ok());
    if format == Some("png") {
        let image = crate::attachment::verified_png(bytes.as_slice(), None).await?;
        return show_save_dialog(window, "Vell.png".into(), "png", "PNG", image).await;
    }
    if format == Some("pdf") {
        crate::pdf::checked_digest(bytes)?;
        return show_save_dialog(window, "Vell.pdf".into(), "pdf", "PDF", bytes.clone()).await;
    }
    if bytes.len() > 256 * 1024 * 1024 || !bytes.starts_with(b"PK\x03\x04") {
        return Err("资料包超过 256 MiB 或内容无效。".into());
    }
    let (name, ext, label) = match format {
        Some("docx") => (
            word_name(request.headers().get("x-vell-response"))?,
            "docx",
            "Word",
        ),
        Some("pptx") => ("Vell.pptx".into(), "pptx", "PowerPoint"),
        Some("zip") => ("Vell.zip".into(), "zip", "ZIP"),
        _ => return Err(UNSUPPORTED.into()),
    };
    show_save_dialog(window, name, ext, label, bytes.clone()).await
}

async fn show_save_dialog<R: tauri::Runtime>(
    window: tauri::Window<R>,
    filename: String,
    ext: &'static str,
    label: &'static str,
    text: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let selected = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("导出文件")
            .set_file_name(filename)
            .add_filter(label, &[ext])
            .blocking_save_file()
            .map(|file| file.into_path().map_err(|_| BAD_NAME))
            .transpose()?;
        save_selection(selected, ext, &text, |path| {
            window
                .dialog()
                .message(format!("替换已有文件“{}”？", path.display()))
                .parent(&window)
                .title("确认替换")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "替换".into(),
                    "取消".into(),
                ))
                .blocking_show()
        })
    })
    .await
    .map_err(|_| WRITE_ERROR)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_response_name_to_numeric_round_and_completeness() {
        let name = |s: &str| word_name(Some(&tauri::http::HeaderValue::from_str(s).unwrap()));
        assert_eq!(word_name(None).unwrap(), "Vell.docx");
        assert_eq!(name("full-2").unwrap(), "Vell-第2轮-回复.docx");
        assert_eq!(name("partial-12").unwrap(), "Vell-第12轮-回复-部分.docx");
        for invalid in [
            "draft-1",
            "full-0",
            "partial--1",
            "full-01",
            "full-+1",
            "partial-4294967296",
            "full-1.docx.exe",
            "partial-../1",
        ] {
            assert!(name(invalid).is_err());
        }
    }

    #[test]
    fn restricts_suggested_filename_and_format() {
        for ext in ["txt", "md", "json", "tex", "bib", "csv", "ics"] {
            let (name, checked, _) =
                suggested_file(&format!("{}.{}", "文稿".repeat(200), ext)).unwrap();
            assert_eq!(checked, ext);
            assert!(name.ends_with(&format!(".{ext}")) && name.len() < 255);
        }
        for name in [
            "../data.md",
            r"C:\data.md",
            "data:stream.md",
            "a\0.md",
            "a",
            "a.md.exe",
            "a.pdf",
            "events.ics.exe",
            "../events.ics",
        ] {
            assert!(suggested_file(name).is_err());
        }
    }

    #[test]
    fn avoids_reserved_windows_names_before_and_after_picker() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "Con.md",
            "aUx.json",
            "nul.notes.txt",
            "PrN .tex",
            "COM1.bib",
            "lpt1.csv",
            "COM9.md",
            "Lpt9.md",
            "conin$.md",
            "CONOUT$.md",
            "COM¹.md",
            "lpt².md",
            "LPT³.md",
        ] {
            let (suggested, ext, _) = suggested_file(name).unwrap();
            assert!(suggested.starts_with('_') && !windows_device(&suggested));
            let path = dir.path().join(name);
            assert!(save_selection(Some(path), ext, "文稿", |_| unreachable!()).is_err());
        }
        for name in [
            "COM10.md",
            "lpt12.md",
            "context.md",
            "数据.NUL.md",
            "AUX材料.md",
        ] {
            assert_eq!(suggested_file(name).unwrap().0, name);
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn cancellation_and_invalid_destinations_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        save_selection(None, "md", "文稿", |_| unreachable!()).unwrap();
        for path in [
            PathBuf::from("relative.md"),
            dir.path().join("report.txt"),
            dir.path().join("report"),
        ] {
            assert!(save_selection(Some(path), "md", "文稿", |_| unreachable!()).is_err());
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn requires_explicit_replacement_and_preserves_unicode() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("笔记.MD");
        let write =
            |text: &str, confirm: bool| save_selection(Some(path.clone()), "md", text, |_| confirm);
        write("摘录\nπ", false).unwrap();
        write("替换", false).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "摘录\nπ");
        write("新内容", true).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "新内容");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn aborts_if_file_changed_during_confirmation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("draft.tex");
        fs::write(&path, "old").unwrap();
        let result = save_selection(Some(path.clone()), "tex", "new", |target| {
            fs::write(target, "concurrent edit").unwrap();
            true
        });
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "concurrent edit");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("original");
        let link = dir.path().join("link.md");
        fs::write(&target, "original").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(save_selection(Some(link), "md", "edit", |_| unreachable!()).is_err());
        assert_eq!(fs::read_to_string(target).unwrap(), "original");
    }
}
