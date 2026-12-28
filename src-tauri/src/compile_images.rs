//! Decode under fixed limits, flatten transparency on white and encode only RGB pixels.
//! No user-supplied path, metadata, profile, animation or trailing bytes reach XeTeX.
use base64::{engine::general_purpose::STANDARD, Engine};
use png::{BitDepth, ColorType, Transformations};

const MAX: usize = 8 * 1024 * 1024;
const TOO_LARGE: &str = "图片过大，请缩小选区或减少图片。";
const BAD: &str = "图片不完整或格式不支持，请重新框选。";

#[derive(Default)]
pub struct Images {
    size: usize,
    pixels: u64,
    pub files: Vec<Vec<u8>>,
}

impl Images {
    pub fn push(&mut self, raw: &str) -> Result<usize, &'static str> {
        if self.files.len() >= 64 || raw.len() > MAX.div_ceil(3) * 4 {
            return Err(TOO_LARGE);
        }
        let data = STANDARD.decode(raw).map_err(|_| BAD)?;
        self.size += data.len();
        if data.len() > MAX || self.size > 32 * 1024 * 1024 {
            return Err(TOO_LARGE);
        }
        let mut decoder = png::Decoder::new_with_limits(
            data.as_slice(),
            png::Limits {
                bytes: 48 * 1024 * 1024,
            },
        );
        decoder.set_ignore_iccp_chunk(true);
        decoder.set_ignore_text_chunk(true);
        decoder.set_transformations(Transformations::EXPAND | Transformations::STRIP_16);
        let header = decoder.read_header_info().map_err(|_| BAD)?;
        let count = u64::from(header.width) * u64::from(header.height);
        if header.width > 8192
            || header.height > 8192
            || count > 8_000_000
            || self.pixels + count > 32_000_000
        {
            return Err(TOO_LARGE);
        }
        self.pixels += count;
        let mut reader = decoder.read_info().map_err(|_| BAD)?;
        if reader.info().animation_control.is_some() || reader.output_buffer_size() > 32_000_000 {
            return Err(BAD);
        }
        let mut decoded = vec![0; reader.output_buffer_size()];
        let frame = reader.next_frame(&mut decoded).map_err(|_| BAD)?;
        reader.finish().map_err(|_| BAD)?;
        if frame.bit_depth != BitDepth::Eight {
            return Err(BAD);
        }
        let mut rgb = Vec::with_capacity(count as usize * 3);
        for px in decoded[..frame.buffer_size()].chunks_exact(frame.color_type.samples()) {
            let (r, g, b, a) = match px {
                [r, g, b, a] => (*r, *g, *b, *a),
                [r, g, b] => (*r, *g, *b, 255),
                [g, a] => (*g, *g, *g, *a),
                [g] => (*g, *g, *g, 255),
                _ => return Err(BAD),
            };
            for c in [r, g, b] {
                rgb.push((255 - ((255 - c) as u16 * a as u16 + 127) / 255) as u8);
            }
        }
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, frame.width, frame.height);
            encoder.set_color(ColorType::Rgb);
            encoder.set_depth(BitDepth::Eight);
            encoder.set_compression(png::Compression::Fast);
            let mut writer = encoder.write_header().map_err(|_| BAD)?;
            writer.write_image_data(&rgb).map_err(|_| BAD)?;
            writer.finish().map_err(|_| BAD)?;
        }
        self.files.push(out);
        Ok(self.files.len())
    }
}
