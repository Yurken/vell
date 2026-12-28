use super::*;
use image::{
    codecs::{jpeg::JpegEncoder, webp::WebPEncoder},
    ExtendedColorType, ImageEncoder,
};

const ROTATE: &[u8] = b"II*\x00\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";

fn jpeg() -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut encoder = JpegEncoder::new(&mut bytes);
    encoder.set_exif_metadata(ROTATE.to_vec()).unwrap();
    encoder
        .encode(&[0, 32, 255, 240, 88, 128], 2, 1, ExtendedColorType::Rgb8)
        .unwrap();
    bytes
}

fn webp() -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut encoder = WebPEncoder::new_lossless(&mut bytes);
    encoder.set_exif_metadata(ROTATE.to_vec()).unwrap();
    encoder
        .encode(
            &[0, 32, 255, 255, 240, 88, 128, 33],
            2,
            1,
            ExtendedColorType::Rgba8,
        )
        .unwrap();
    bytes
}

#[tokio::test]
async fn static_images_use_exif_orientation_without_copying_metadata() {
    for (bytes, kind) in [(jpeg(), "jpeg"), (webp(), "webp")] {
        let output = convert(bytes, kind).await.unwrap();
        let mut reader = png::Decoder::new(output.as_slice()).read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size()];
        let frame = reader.next_frame(&mut pixels).unwrap();
        assert_eq!((frame.width, frame.height), (1, 2));
        assert!(reader.info().exif_metadata.is_none());
        if kind == "webp" {
            assert_eq!(pixels, [0, 32, 255, 255, 240, 88, 128, 33]);
        }
    }
}

#[tokio::test]
async fn rejects_animation_truncation_and_frame_larger_than_canvas_or_budget() {
    let mut truncated = jpeg();
    truncated.truncate(truncated.len() - 2);
    assert_eq!(convert(truncated, "jpeg").await.unwrap_err(), "invalid");
    let mut oversized = jpeg();
    let start = oversized.windows(2).position(|x| x == b"\xff\xc0").unwrap();
    oversized[start + 7..start + 9].copy_from_slice(&8193u16.to_be_bytes());
    assert_eq!(convert(oversized, "jpeg").await.unwrap_err(), "large");
    let mut stream = webp();
    assert_eq!(&stream[12..16], b"VP8X");
    stream[20] |= 2;
    assert_eq!(convert(stream, "webp").await.unwrap_err(), "unsupported");
    let mut stream = webp();
    let frame = stream.windows(4).position(|x| x == b"VP8L").unwrap() + 9;
    stream[frame..frame + 4].copy_from_slice(&0x0fffffffu32.to_le_bytes());
    assert_eq!(convert(stream, "webp").await.unwrap_err(), "large");
    let mut stream = webp();
    stream[24] = 5;
    assert_eq!(convert(stream, "webp").await.unwrap_err(), "invalid");
    let mut stream = webp();
    stream.pop();
    assert_eq!(convert(stream, "webp").await.unwrap_err(), "invalid");
    assert!(Output(vec![0; MAX_PNG]).write_all(&[0]).is_err());
}
