use super::{entries, Storage, INVALID, IO, MAGIC};
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};
use tokio::{
    fs::{self, OpenOptions},
    io::AsyncWriteExt,
};

pub(super) type Figures = BTreeMap<String, String>;

pub(super) async fn write_file(storage: &Storage, raw: &str, path: &Path) -> Result<(), String> {
    write_archive(storage, raw, path, None).await
}

// Cropped figures are transient. Do not insert derivatives in the PDF store
// or fall back to the full original when the user requests a manuscript copy.
pub(super) async fn write_archive(
    storage: &Storage,
    raw: &str,
    path: &Path,
    mut figures: Option<Figures>,
) -> Result<(), String> {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("vell"))
    {
        return Err("请使用 .vell 扩展名。".into());
    }
    let files = entries(raw)?;
    if let Some(images) = &figures {
        let listed: Vec<_> = files.iter().filter(|entry| entry.is_image()).collect();
        if images.len() != listed.len()
            || images.len() > 64
            || listed.iter().map(|item| item.size as u64).sum::<u64>() > 32 * 1024 * 1024
            || listed.iter().any(|entry| {
                images
                    .get(&entry.id)
                    .is_none_or(|s| s.len() != entry.size.div_ceil(3) * 4)
            })
        {
            return Err(INVALID.into());
        }
    }
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut out = options.open(path).await.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            "该文件已存在，请另存为新备份。"
        } else {
            IO
        }
    })?;
    let result = async {
        out.write_all(MAGIC).await.map_err(|_| IO)?;
        out.write_u32_le(raw.len() as u32).await.map_err(|_| IO)?;
        out.write_all(&Sha256::digest(raw.as_bytes()))
            .await
            .map_err(|_| IO)?;
        out.write_all(raw.as_bytes()).await.map_err(|_| IO)?;
        // A fixed project snapshot references immutable files by digest. Never export other blobs.
        for item in files {
            let bytes: Vec<u8> = match &mut figures {
                Some(images) if item.is_image() => {
                    let png = images.remove(&item.id).ok_or(INVALID)?;
                    STANDARD.decode(png).map_err(|_| INVALID)?
                }
                _ => sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=? AND length(bytes)=?")
                    .bind(&item.id)
                    .bind(item.size as i64)
                    .fetch_one(&storage.db)
                    .await
                    .map_err(|_| "原始文件缺失或大小不符，请重新导入后备份。")?,
            };
            let bytes = item.verify(bytes).await?;
            out.write_all(&bytes).await.map_err(|_| IO)?;
        }
        out.sync_all().await.map_err(|_| IO)?;
        Ok(())
    }
    .await;
    drop(out);
    if result.is_err() {
        let _ = fs::remove_file(path).await;
    }
    result
}

// A suggested title never selects a directory or changes the extension.
pub(super) fn archive_name(manuscript: bool, label: Option<&str>) -> String {
    if !manuscript {
        return "Vell.vell".into();
    }
    let label = label.map(str::trim).filter(|text| {
        !text.is_empty()
            && text.chars().count() <= 50
            && !text.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
            && !text.chars().any(|c| {
                c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
    });
    format!("Vell-{}.vell", label.unwrap_or("文稿"))
}
