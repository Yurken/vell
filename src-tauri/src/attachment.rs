//! Single-frame experiment images share the content-addressed PDF store.
use crate::storage::Storage;
use sha2::{Digest, Sha256};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;
use tokio::sync::Semaphore;

pub(crate) const MAX_PNG: usize = 16 * 1024 * 1024;
const INVALID: &str = "请选择完整的单帧 PNG 图片。";
const INTEGRITY: &str = "图片校验失败，请重新导入。";
const MISSING: &str = "找不到原始图片，请重新导入。";
static DECODERS: Semaphore = Semaphore::const_new(2);

pub(crate) fn valid_id(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
}

// A PNG reader may stop at the first IEND or skip APNG chunks after IDAT.
// Require exactly one image, including when there is data after its last row.
fn single_frame(bytes: &[u8]) -> bool {
    if bytes.len() < 33 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
        return false;
    }
    let mut chunks = &bytes[33..]; // Signature plus the mandatory 13-byte IHDR.
    while chunks.len() >= 12 {
        let size = u32::from_be_bytes(chunks[..4].try_into().unwrap()) as usize;
        if size > chunks.len() - 12 {
            return false;
        }
        match &chunks[4..8] {
            b"IHDR" | b"acTL" | b"fcTL" | b"fdAT" => return false,
            b"IEND" => return size == 0 && chunks.len() == 12,
            _ => chunks = &chunks[size + 12..],
        }
    }
    false
}

pub(crate) fn dimensions_fit(width: u32, height: u32) -> bool {
    (1..=8192).contains(&width)
        && (1..=8192).contains(&height)
        && u64::from(width) * u64::from(height) <= 16_000_000
}

fn decode(bytes: &[u8]) -> Result<(), &'static str> {
    if !single_frame(bytes) {
        return Err(INVALID);
    }
    let mut options = png::DecodeOptions::default();
    options.set_ignore_checksums(false);
    options.set_skip_ancillary_crc_failures(false);
    options.set_ignore_text_chunk(true);
    options.set_ignore_iccp_chunk(true);
    let mut decoder = png::Decoder::new_with_options(bytes, options);
    decoder.set_limits(png::Limits {
        bytes: 32 * 1024 * 1024,
    });
    let info = decoder.read_header_info().map_err(|_| INVALID)?;
    if !dimensions_fit(info.width, info.height) {
        return Err("图片最长边不能超过 8192 像素，总像素不能超过 1600 万。");
    }
    // Decode every scanline and check CRCs without retaining a full bitmap.
    let mut reader = decoder.read_info().map_err(|_| INVALID)?;
    while reader.next_row().map_err(|_| INVALID)?.is_some() {}
    reader.finish().map_err(|_| INVALID)
}

pub(crate) async fn verified_png(
    bytes: impl AsRef<[u8]> + Into<Vec<u8>>,
    expected: Option<&str>,
) -> Result<Vec<u8>, String> {
    if bytes.as_ref().len() > MAX_PNG {
        return Err("单张图片不能超过 16 MiB。".into());
    }
    if expected.is_some_and(|id| !valid_id(id)) {
        return Err(INTEGRITY.into());
    }
    let permit = DECODERS.acquire().await.map_err(|_| INVALID)?;
    let bytes = bytes.into();
    let id = expected.map(str::to_owned);
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        if id.is_some_and(|id| format!("{:x}", Sha256::digest(&bytes)) != id) {
            return Err(INTEGRITY.into());
        }
        decode(&bytes)?;
        Ok(bytes)
    })
    .await
    .map_err(|_| INVALID)?
}

// The caller has checked both the type and the SHA-256 of these bytes.
// A validated copy may repair an already damaged row with the same digest.
pub(crate) async fn put_verified(
    db: &mut sqlx::SqliteConnection,
    id: &str,
    bytes: Vec<u8>,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO pdf(id,bytes) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes WHERE pdf.bytes!=excluded.bytes")
        .bind(id).bind(bytes).execute(db).await?;
    Ok(())
}

#[tauri::command]
pub async fn store_image(storage: State<'_, Storage>, request: Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-vell-id")
        .and_then(|value| value.to_str().ok())
        .ok_or(INTEGRITY)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(INVALID.into());
    };
    let bytes = verified_png(bytes.as_slice(), Some(id)).await?;
    let save_error = "无法保存图片，请检查存储权限和可用空间。";
    let mut db = storage.db.acquire().await.map_err(|_| save_error)?;
    put_verified(&mut db, id, bytes)
        .await
        .map_err(|_| save_error.into())
}

#[tauri::command]
pub async fn read_image(storage: State<'_, Storage>, id: String) -> Result<Response, String> {
    if !valid_id(&id) {
        return Err(INTEGRITY.into());
    }
    let bytes: Vec<u8> =
        sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=? AND length(bytes) BETWEEN 1 AND ?")
            .bind(&id)
            .bind(MAX_PNG as i64)
            .fetch_one(&storage.db)
            .await
            .map_err(|_| MISSING)?;
    Ok(Response::new(verified_png(bytes, Some(&id)).await?))
}

#[cfg(test)]
#[path = "attachment_tests.rs"]
pub(crate) mod tests;
