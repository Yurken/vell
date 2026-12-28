//! Decode a single still image into pixels. Only orientation is applied from
//! the source metadata. Encoding streams to a bounded in-memory PNG.
use super::Checked;
use crate::attachment::{dimensions_fit, MAX_PNG};
use image::{
    codecs::{jpeg::JpegDecoder, webp::WebPDecoder},
    metadata::Orientation,
    ColorType, DynamicImage, ImageDecoder, Limits,
};
use std::io::{self, Cursor, Write};
use tokio::sync::Semaphore;

static CONVERSIONS: Semaphore = Semaphore::const_new(1);

fn le32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes(bytes[..4].try_into().unwrap())
}

// Validate actual frame dimensions before allocation, even if a VP8X
// extended header advertises a different canvas. Do not flatten animations.
fn webp_dimensions(bytes: &[u8]) -> Checked<(u32, u32)> {
    if bytes.len() < 20
        || &bytes[..4] != b"RIFF"
        || le32(&bytes[4..]) as usize != bytes.len() - 8
        || &bytes[8..12] != b"WEBP"
    {
        return Err("invalid");
    }
    let mut chunks = &bytes[12..];
    let mut dimensions = None;
    while chunks.len() >= 8 {
        let n = le32(&chunks[4..]) as usize;
        if n > chunks.len() - 8 {
            return Err("invalid");
        }
        let data = &chunks[8..8 + n];
        let frame = match &chunks[..4] {
            b"ANIM" | b"ANMF" => return Err("unsupported"),
            b"VP8X" if data.len() != 10 => return Err("invalid"),
            b"VP8X" if data[0] & 2 != 0 => return Err("unsupported"),
            b"VP8 " => {
                if data.len() < 10 || &data[3..6] != b"\x9d\x01\x2a" {
                    return Err("invalid");
                }
                let word = le32(&data[6..]);
                Some((word & 0x3fff, (word >> 16) & 0x3fff))
            }
            b"VP8L" => {
                if data.len() < 5 || data[0] != 0x2f {
                    return Err("invalid");
                }
                let word = le32(&data[1..]);
                Some(((word & 0x3fff) + 1, ((word >> 14) & 0x3fff) + 1))
            }
            _ => None,
        };
        if let Some((w, h)) = frame {
            if dimensions.replace((w, h)).is_some() {
                return Err("invalid");
            }
            if !dimensions_fit(w, h) {
                return Err("large");
            }
        }
        chunks = chunks.get(8 + n + n % 2..).ok_or("invalid")?;
    }
    if !chunks.is_empty() {
        return Err("invalid");
    }
    dimensions.ok_or("invalid")
}

fn pixels(mut decoder: impl ImageDecoder) -> Checked<DynamicImage> {
    let (w, h) = decoder.dimensions();
    if !dimensions_fit(w, h) || decoder.total_bytes() > 64_000_000 {
        return Err("large");
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(64_000_000);
    decoder.set_limits(limits).map_err(|_| "large")?;
    let orientation = decoder
        .exif_metadata()
        .map_err(|_| "invalid")?
        .and_then(|exif| {
            Orientation::from_exif_chunk(exif.strip_prefix(b"Exif\0\0").unwrap_or(&exif))
        })
        .unwrap_or(Orientation::NoTransforms);
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| "invalid")?;
    image.apply_orientation(orientation);
    Ok(image)
}

#[derive(Default)]
struct Output(Vec<u8>);

impl Write for Output {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_PNG - self.0.len() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn encode(image: DynamicImage) -> Checked<Vec<u8>> {
    let color = match image.color() {
        ColorType::L8 => png::ColorType::Grayscale,
        ColorType::Rgb8 => png::ColorType::Rgb,
        ColorType::Rgba8 => png::ColorType::Rgba,
        _ => return Err("unsupported"),
    };
    let mut out = Output::default();
    let mut encoder = png::Encoder::new(&mut out, image.width(), image.height());
    encoder.set_color(color);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|_| "invalid")?;
    let mut stream = writer.stream_writer().map_err(|_| "invalid")?;
    stream.write_all(image.as_bytes()).map_err(|_| "large")?;
    stream.finish().map_err(|_| "large")?;
    writer.finish().map_err(|_| "large")?;
    Ok(out.0)
}

pub(super) async fn convert(bytes: Vec<u8>, kind: &'static str) -> Checked<Vec<u8>> {
    let permit = CONVERSIONS.acquire().await.map_err(|_| "invalid")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = permit;
        let image = match kind {
            "jpeg" => {
                if !bytes.starts_with(b"\xff\xd8\xff") || !bytes.ends_with(b"\xff\xd9") {
                    return Err("invalid");
                }
                pixels(JpegDecoder::new(Cursor::new(bytes)).map_err(|_| "invalid")?)?
            }
            "webp" => {
                let size = webp_dimensions(&bytes)?;
                let decoder = WebPDecoder::new(Cursor::new(bytes)).map_err(|_| "invalid")?;
                if decoder.has_animation() {
                    return Err("unsupported");
                }
                if decoder.dimensions() != size {
                    return Err("invalid");
                }
                pixels(decoder)?
            }
            _ => return Err("unsupported"),
        };
        encode(image)
    })
    .await
    .map_err(|_| "invalid")?
}

#[cfg(test)]
#[path = "migration_image_tests.rs"]
mod tests;
