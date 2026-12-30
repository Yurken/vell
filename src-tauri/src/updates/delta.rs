//! Reconstruct an installer in memory from a signed delta and the running
//! executable. Nothing under the installation or Projects is changed here.
use super::{Update, CURRENT, RELEASES, TARGET};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{fs::File, io::Read};

const MAX_BYTES: usize = 64 * 1024 * 1024;

fn platform(target: (&str, &str)) -> Option<&'static str> {
    match target {
        ("macos", "aarch64") => Some("darwin-aarch64"),
        ("windows", "x86_64") => Some("windows-x86_64"),
        _ => None,
    }
}

fn sha256(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    from: String,
    base_sha256: String,
    size: u64,
    url: String,
    signature: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    format: u8,
    platform: String,
    from: String,
    to: String,
    base_sha256: String,
    size: usize,
    sha256: String,
}

pub(super) struct Plan {
    pub size: u64,
    pub patch: Update,
    base: Vec<u8>,
    platform: &'static str,
}

fn candidate(
    entries: &[Entry],
    full: u64,
    platform: &str,
    current: &str,
    next: &str,
    hash: &str,
) -> Option<usize> {
    let prefix = hash.get(..12)?;
    let url = format!(
        "{RELEASES}/download/v{next}/Vell-v{next}-{platform}-from-v{current}-{prefix}.delta"
    );
    entries.iter().position(|e| {
        e.from == current
            && e.base_sha256 == hash
            && e.url == url
            && !e.signature.is_empty()
            && e.size > 0
            && e.size <= MAX_BYTES as u64
            && e.size * 10 <= full.saturating_mul(9)
    })
}

fn read_base() -> Option<(Vec<u8>, String)> {
    let file = File::open(std::env::current_exe().ok()?).ok()?;
    let size = file.metadata().ok()?.len();
    if size == 0 || size > MAX_BYTES as u64 {
        return None;
    }
    let mut base = Vec::with_capacity(size as usize);
    file.take(size).read_to_end(&mut base).ok()?;
    let hash = sha256(&base);
    Some((base, hash))
}

// The manifest is a hint. Re-check the actual executable when downloading,
// including when the user opened Settings long before clicking Download.
pub(super) async fn plan(update: &Update) -> (Option<u64>, Option<Plan>) {
    let Some(platform) = platform(TARGET) else {
        return (None, None);
    };
    let meta = &update.raw_json["platforms"][platform];
    let Some(full) = meta["size"].as_u64().filter(|s| *s > 0) else {
        return (None, None);
    };
    let fallback = (Some(full), None);
    let Ok(entries) = serde_json::from_value::<Vec<Entry>>(meta["deltas"].clone()) else {
        return fallback;
    };
    if !entries.iter().any(|e| e.from == CURRENT) {
        return fallback;
    }
    let Ok(Some((base, hash))) = tauri::async_runtime::spawn_blocking(read_base).await else {
        return fallback;
    };
    let Some(i) = candidate(&entries, full, platform, CURRENT, &update.version, &hash) else {
        return fallback;
    };
    let entry = &entries[i];
    let Ok(url) = entry.url.parse() else {
        return fallback;
    };
    let mut patch = update.clone();
    patch.download_url = url;
    patch.signature.clone_from(&entry.signature);
    (
        Some(full),
        Some(Plan {
            size: entry.size,
            patch,
            base,
            platform,
        }),
    )
}

impl Plan {
    // Update::download has verified the entire delta, including this header
    // and the signed release version, before we invoke the decompressor.
    pub async fn rebuild(self, bytes: Vec<u8>) -> Option<Vec<u8>> {
        if bytes.len() as u64 != self.size {
            return None;
        }
        tauri::async_runtime::spawn_blocking(move || {
            let target = restore(
                &self.base,
                &bytes,
                self.platform,
                CURRENT,
                &self.patch.version,
            )?;
            package(target)
        })
        .await
        .ok()?
    }
}

fn restore(
    base: &[u8],
    bytes: &[u8],
    platform: &str,
    current: &str,
    next: &str,
) -> Option<Vec<u8>> {
    let end = bytes.iter().take(1025).position(|b| *b == b'\n')?;
    let header: Header = serde_json::from_slice(&bytes[..end]).ok()?;
    if header.format != 1
        || header.platform != platform
        || header.from != current
        || header.to != next
        || header.size == 0
        || header.size > MAX_BYTES
        || header.base_sha256 != sha256(base)
    {
        return None;
    }
    let mut decoder = zstd::bulk::Decompressor::with_dictionary(base).ok()?;
    let target = decoder.decompress(&bytes[end + 1..], header.size).ok()?;
    if target.len() != header.size || sha256(&target) != header.sha256 {
        return None;
    }
    Some(target)
}

#[cfg(target_os = "macos")]
fn package(tar: Vec<u8>) -> Option<Vec<u8>> {
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;
    // The plugin consumes .app.tar.gz. The verified tar needs no additional
    // compression on its way from memory to the local installer.
    // macOS tar may start with an extended PAX header.
    let mut has_main = false;
    for entry in tar::Archive::new(tar.as_slice()).entries().ok()? {
        let entry = entry.ok()?;
        let path = entry.path().ok()?;
        let kind = entry.header().entry_type();
        if !path.starts_with("Vell.app")
            || path
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
            || !(kind.is_file() || kind.is_dir())
        {
            return None;
        }
        if path == std::path::Path::new("Vell.app/Contents/MacOS/vell") && kind.is_file() {
            has_main = entry.size() > 0 && entry.header().mode().ok()? & 0o111 != 0;
        }
    }
    if !has_main {
        return None;
    }
    let mut gzip = GzEncoder::new(Vec::new(), Compression::none());
    gzip.write_all(&tar).ok()?;
    gzip.finish().ok()
}

#[cfg(not(target_os = "macos"))]
fn package(installer: Vec<u8>) -> Option<Vec<u8>> {
    installer.starts_with(b"MZ").then_some(installer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn select_exact_platform_version_and_binary_only_if_smaller() {
        let hash = sha256(b"installed");
        let url = format!(
            "{RELEASES}/download/v2.0.0/Vell-v2.0.0-windows-x86_64-from-v1.0.0-{}.delta",
            &hash[..12]
        );
        let mut entry = Entry {
            from: "1.0.0".into(),
            base_sha256: hash.clone(),
            size: 900,
            url,
            signature: "signature".into(),
        };
        let choose = |e: &Entry| {
            candidate(
                std::slice::from_ref(e),
                1000,
                "windows-x86_64",
                "1.0.0",
                "2.0.0",
                &hash,
            )
        };
        assert_eq!(choose(&entry), Some(0));
        entry.size = 901;
        assert_eq!(choose(&entry), None);
        entry.size = 100;
        entry.from = "0.9.9".into();
        assert_eq!(choose(&entry), None);
        entry.from = "1.0.0".into();
        entry.base_sha256 = sha256(b"offline");
        assert_eq!(choose(&entry), None);
        entry.base_sha256 = hash.clone();
        let valid = entry.url.clone();
        for url in [
            valid.replace("Yurken", "other"),
            valid.replace("windows-x86_64", "darwin-aarch64"),
            valid.replace("v2.0.0", "v3.0.0"),
            format!("{valid}?other"),
        ] {
            entry.url = url;
            assert_eq!(choose(&entry), None);
        }
    }

    #[test]
    fn round_trip_checks_signed_metadata_and_limits_reconstruction() {
        let base = b"previous Vell executable".repeat(2000);
        let mut expected = base.clone();
        expected[340..343].copy_from_slice(b"new");
        let mut encoder = zstd::bulk::Compressor::with_dictionary(5, &base).unwrap();
        let compressed = encoder.compress(&expected).unwrap();
        let header = json!({
            "format":1, "platform":"windows-x86_64", "from":"1.0.0", "to":"1.0.1",
            "baseSha256":sha256(&base), "size":expected.len(), "sha256":sha256(&expected)
        });
        let encode = |metadata: &serde_json::Value| {
            [metadata.to_string().as_bytes(), b"\n", &compressed].concat()
        };
        let apply =
            |exe: &[u8], bytes: &[u8]| restore(exe, bytes, "windows-x86_64", "1.0.0", "1.0.1");
        let mut data = encode(&header);
        assert_eq!(apply(&base, &data).unwrap(), expected);
        assert!(apply(b"other", &data).is_none());
        data.pop();
        assert!(apply(&base, &data).is_none());
        for (name, value) in [
            ("format", json!(2)),
            ("platform", json!("darwin-aarch64")),
            ("from", json!("0.9.0")),
            ("to", json!("1.1.0")),
            ("size", json!(1)),
            ("size", json!(MAX_BYTES + 1)),
            ("sha256", json!(sha256(b"modified"))),
        ] {
            let mut wrong = header.clone();
            wrong[name] = value;
            assert!(apply(&base, &encode(&wrong)).is_none(), "{name}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn verified_tar_is_wrapped_for_the_native_installer() {
        let mut app = tar::Builder::new(Vec::new());
        let mut file = tar::Header::new_gnu();
        file.set_size(4);
        file.set_mode(0o755);
        file.set_cksum();
        app.append_data(&mut file, "Vell.app/Contents/MacOS/vell", &b"vell"[..])
            .unwrap();
        let tar = app.into_inner().unwrap();
        let archive = package(tar.clone()).unwrap();
        let mut raw = Vec::new();
        flate2::read::GzDecoder::new(&archive[..])
            .read_to_end(&mut raw)
            .unwrap();
        assert_eq!(raw, tar);
        assert!(package(b"invalid".to_vec()).is_none());
    }
}
