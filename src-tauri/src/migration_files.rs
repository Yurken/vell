//! File paths from an imported SQLite database are labels, never filesystem roots.
use crate::pdf::checked_digest;
use std::{fs::Metadata, path::Path};
use tokio::{fs, io::AsyncReadExt};

fn regular(metadata: &Metadata, dir: bool) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return false;
        } // Junctions and other reparse points.
    }
    if dir {
        metadata.is_dir()
    } else {
        metadata.is_file()
    }
}

pub(super) fn uuid(s: &str) -> bool {
    s.len() == 36
        && s.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
pub(super) fn normalized(path: &str) -> String {
    path.strip_prefix(r"\\?\")
        .unwrap_or(path)
        .replace('\\', "/")
}
fn filename(name: &str) -> bool {
    if name.chars().any(char::is_control)
        || name.contains([':', '/', '\\'])
        || !Path::new(name)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
    {
        return false;
    }
    let base = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    !matches!(
        base.as_str(),
        "" | "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !(base.len() == 4
        && (base.starts_with("COM") || base.starts_with("LPT"))
        && base.as_bytes()[3].is_ascii_digit())
}

pub(super) async fn managed_pdf(
    parent: &Path,
    raw: &str,
    paper: &str,
    expected: Option<&str>,
) -> Result<(String, String, Vec<u8>), &'static str> {
    let label = normalized(raw);
    let (dir, name) = label.rsplit_once('/').ok_or("outside")?;
    if !filename(name) || dir.split('/').any(|s| s == ".." || s == ".") {
        return Err("outside");
    }
    // The standalone edition owns a single UUID directory for each upload.
    let nested = uuid(paper) && dir.rsplit('/').next() == Some(paper);
    let root = if nested {
        dir.rsplit_once('/').ok_or("outside")?.0
    } else {
        dir
    };
    if root.rsplit('/').next() != Some("papers") {
        return Err("outside");
    }
    let managed = parent.join("papers");
    let expected_dir = normalized(&managed.to_string_lossy());
    let local = root == "papers"
        || root == expected_dir
        || (cfg!(windows) && root.eq_ignore_ascii_case(&expected_dir));
    if !local && expected.is_none() {
        return Err("outside");
    }
    // Only resolve the fixed sibling and, if present, a validated UUID. Never probe the old directory.
    if !fs::symlink_metadata(&managed)
        .await
        .is_ok_and(|m| regular(&m, true))
    {
        return Err("missing");
    }
    let canonical = fs::canonicalize(&managed).await.map_err(|_| "missing")?;
    let parent = fs::canonicalize(parent).await.map_err(|_| "missing")?;
    if canonical.parent() != Some(parent.as_path()) {
        return Err("outside");
    }
    let folder = if nested {
        let candidate = canonical.join(paper);
        if !fs::symlink_metadata(&candidate)
            .await
            .is_ok_and(|m| regular(&m, true))
        {
            return Err("missing");
        }
        let checked = fs::canonicalize(candidate).await.map_err(|_| "missing")?;
        if checked.parent() != Some(canonical.as_path()) {
            return Err("outside");
        }
        checked
    } else {
        canonical
    };
    let candidate = folder.join(name);
    if !fs::symlink_metadata(&candidate)
        .await
        .is_ok_and(|m| regular(&m, false) && m.len() <= 128 * 1024 * 1024)
    {
        return Err("missing");
    }
    let file = fs::canonicalize(candidate).await.map_err(|_| "missing")?;
    if file.parent() != Some(folder.as_path()) {
        return Err("outside");
    }
    let mut data = Vec::new();
    fs::File::open(file)
        .await
        .map_err(|_| "missing")?
        .take(128 * 1024 * 1024 + 1)
        .read_to_end(&mut data)
        .await
        .map_err(|_| "missing")?;
    let id = checked_digest(&data).map_err(|_| "invalid")?;
    if expected.is_some_and(|hash| !hash.eq_ignore_ascii_case(&id)) {
        return Err("mismatch");
    }
    Ok((name.into(), id, data))
}
