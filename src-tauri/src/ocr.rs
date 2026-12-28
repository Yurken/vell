//! Explicit, local-only OCR. Accept image bytes, never file paths or URLs.
//! Only a bounded, decoded pixel buffer is passed to the platform adapter.
use png::{BitDepth, Transformations};
use std::{
    sync::{Arc, LazyLock},
    time::Duration,
};
use tauri::ipc::{InvokeBody, Request};
use tokio::sync::{oneshot, Semaphore};

#[cfg(target_os = "macos")]
#[path = "ocr_macos.rs"]
mod engine;
#[cfg(windows)]
#[path = "ocr_windows.rs"]
mod engine;
#[cfg(test)]
#[path = "ocr_tests.rs"]
mod tests;

const MAX_BYTES: usize = 8 * 1024 * 1024;
const TOO_BIG: &str = "图片过大。请将选区缩至 8 MiB、800 万像素以内，单边不超过 4096 像素。";
const BAD_PNG: &str = "请提供完整的单帧 PNG 图片。";
const INVALID_LANGUAGE: &str = "不支持此识别语言，请选择自动、简体中文、繁体中文或英文。";
const BUSY: &str = "上一次识别仍在进行，请稍后重试。";
const TIMED_OUT: &str = "文字识别已超时，请缩小选区后重试。";
const FAILED: &str = "系统文字识别失败，请缩小选区或更换识别语言。";
const EMPTY: &str = "未识别到文字，请调整选区或更换识别语言。";
const TOO_MUCH: &str = "识别结果过长，请分区识别。";
static GATE: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(1)));

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Language {
    Auto,
    Simplified,
    Traditional,
    English,
}
impl Language {
    fn parse(value: &str) -> Result<Self, &'static str> {
        match value {
            "auto" => Ok(Self::Auto),
            "zh-Hans" => Ok(Self::Simplified),
            "zh-Hant" => Ok(Self::Traditional),
            "en" => Ok(Self::English),
            _ => Err(INVALID_LANGUAGE),
        }
    }
    fn supports(self, tag: &str) -> bool {
        let lower = tag.to_ascii_lowercase();
        let mut parts = lower.split('-');
        match (self, parts.next()) {
            (Self::English, Some("en")) => true,
            (Self::Simplified, Some("zh")) => matches!(parts.next(), Some("hans" | "cn" | "sg")),
            (Self::Traditional, Some("zh")) => {
                matches!(parts.next(), Some("hant" | "tw" | "hk" | "mo"))
            }
            _ => false,
        }
    }
}

struct Pixels {
    width: u32,
    height: u32,
    gray: Vec<u8>,
}
fn decode(data: &[u8]) -> Result<Pixels, &'static str> {
    if data.len() > MAX_BYTES {
        return Err(TOO_BIG);
    }
    if !data.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82") {
        return Err(BAD_PNG);
    }
    let mut decoder = png::Decoder::new_with_limits(
        data,
        png::Limits {
            bytes: 48 * 1024 * 1024,
        },
    );
    decoder.set_ignore_iccp_chunk(true);
    decoder.set_ignore_text_chunk(true);
    decoder.set_transformations(Transformations::EXPAND | Transformations::STRIP_16);
    let header = decoder.read_header_info().map_err(|_| BAD_PNG)?;
    let count = u64::from(header.width) * u64::from(header.height);
    if header.width > 4096 || header.height > 4096 || count > 8_000_000 {
        return Err(TOO_BIG);
    }
    let mut reader = decoder.read_info().map_err(|_| BAD_PNG)?;
    if reader.info().animation_control.is_some() || reader.output_buffer_size() > 32_000_000 {
        return Err(BAD_PNG);
    }
    let mut buffer = vec![0; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut buffer).map_err(|_| BAD_PNG)?;
    reader.finish().map_err(|_| BAD_PNG)?;
    if frame.bit_depth != BitDepth::Eight {
        return Err(BAD_PNG);
    }
    let mut gray = Vec::with_capacity(count as usize);
    for pixel in buffer[..frame.buffer_size()].chunks_exact(frame.color_type.samples()) {
        let (r, g, b, a) = match pixel {
            [r, g, b, a] => (*r, *g, *b, *a),
            [r, g, b] => (*r, *g, *b, 255),
            [v, a] => (*v, *v, *v, *a),
            [v] => (*v, *v, *v, 255),
            _ => return Err(BAD_PNG),
        };
        // Flatten transparency onto paper before recognition. Metadata, hidden
        // RGB values, custom profiles and other PNG chunks never reach the OS.
        let y = (77 * u32::from(r) + 150 * u32::from(g) + 29 * u32::from(b) + 128) >> 8;
        gray.push((255 - ((255 - y) * u32::from(a) + 127) / 255) as u8);
    }
    if gray.len() != count as usize {
        return Err(BAD_PNG);
    }
    Ok(Pixels {
        width: frame.width,
        height: frame.height,
        gray,
    })
}

#[derive(Default)]
struct Transcript(String);
impl Transcript {
    fn append(&mut self, line: &str) -> Result<(), &'static str> {
        let line = line.trim();
        if line.is_empty() {
            return Ok(());
        }
        if self.0.len() + line.len() + 1 > 128 * 1024 {
            return Err(TOO_MUCH);
        }
        if !self.0.is_empty() {
            self.0.push('\n');
        }
        self.0.extend(
            line.chars()
                .filter(|c| !c.is_control() || *c == '\t' || *c == '\n'),
        );
        Ok(())
    }
    fn finish(self) -> Result<String, &'static str> {
        if self.0.trim().is_empty() {
            Err(EMPTY)
        } else {
            Ok(self.0)
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod engine {
    pub(super) fn recognize(_: super::Pixels, _: super::Language) -> Result<String, &'static str> {
        Err("本机文字识别仅支持 macOS 和 Windows。")
    }
}

async fn job(
    gate: Arc<Semaphore>,
    data: &[u8],
    limit: Duration,
    work: impl FnOnce(Vec<u8>) -> Result<String, &'static str> + Send + 'static,
) -> Result<String, &'static str> {
    if data.len() > MAX_BYTES {
        return Err(TOO_BIG);
    }
    let permit = gate.try_acquire_owned().map_err(|_| BUSY)?;
    let bytes = data.to_vec();
    let (tx, rx) = oneshot::channel();
    // A native OCR call may outlive a timed-out UI request. Keep the permit in
    // that worker until it actually exits, never queue more images behind it.
    std::thread::Builder::new()
        .name("vell-ocr".into())
        .spawn(move || {
            let result = work(bytes);
            drop(permit);
            let _ = tx.send(result);
        })
        .map_err(|_| FAILED)?;
    tokio::time::timeout(limit, rx)
        .await
        .map_err(|_| TIMED_OUT)?
        .map_err(|_| FAILED)?
}

#[tauri::command]
pub async fn recognize_text(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(BAD_PNG.into());
    };
    let language = match request.headers().get("x-vell-language") {
        Some(value) => Language::parse(value.to_str().map_err(|_| INVALID_LANGUAGE)?)?,
        None => Language::Auto,
    };
    job(GATE.clone(), bytes, Duration::from_secs(45), move |bytes| {
        let pixels = decode(&bytes)?;
        drop(bytes);
        engine::recognize(pixels, language)
    })
    .await
    .map_err(String::from)
}
