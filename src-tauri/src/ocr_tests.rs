use super::*;
use serde_json::{json, Value};
use tauri::{
    ipc::CallbackFn,
    test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY},
    webview::InvokeRequest,
    WebviewWindowBuilder,
};

fn png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut data = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut data, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.add_text_chunk("Comment".into(), "invisible-test-marker".into())
            .unwrap();
        let mut writer = enc.write_header().unwrap();
        writer.write_image_data(rgba).unwrap();
        writer.finish().unwrap();
    }
    data
}

#[test]
fn exposes_only_visible_pixels_and_bounds_memory() {
    let sample = png(
        4,
        1,
        &[7, 8, 9, 0, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 128],
    );
    let gray = decode(&sample).unwrap();
    assert_eq!(gray.gray, [255, 0, 255, 127]);
    assert!(decode(&sample[..sample.len() - 1]).is_err());
    let mut corrupt = sample.clone();
    corrupt[20] ^= 1;
    assert!(decode(&corrupt).is_err());
    assert!(matches!(
        decode(&png(4097, 1, &vec![0; 4097 * 4])),
        Err(TOO_BIG)
    ));
    // Substitute a valid oversized IHDR before the decoder ever needs a frame.
    let mut oversized = Vec::new();
    drop(
        png::Encoder::new(&mut oversized, 4000, 3000)
            .write_header()
            .unwrap(),
    );
    assert!(matches!(decode(&oversized), Err(TOO_BIG)));
    assert!(matches!(decode(&vec![0; MAX_BYTES + 1]), Err(TOO_BIG)));
}

#[test]
fn rejects_animation_and_non_images() {
    let mut animated = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut animated, 8, 8);
        encoder.set_animated(2, 0).unwrap();
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(&[0; 64]).unwrap();
        writer.write_image_data(&[255; 64]).unwrap();
        writer.finish().unwrap();
    }
    assert!(matches!(decode(&animated), Err(BAD_PNG)));
    assert!(matches!(
        decode(b"https://example.invalid/image.png"),
        Err(BAD_PNG)
    ));
}

#[test]
fn checks_language_tags_and_transcript_limits() {
    assert!(Language::English.supports("en-US"));
    assert!(Language::Simplified.supports("zh-CN"));
    assert!(Language::Simplified.supports("zh-Hans-CN"));
    assert!(Language::Traditional.supports("zh-TW"));
    assert!(!Language::Traditional.supports("zh-Hans-CN"));
    assert!(!Language::English.supports("enough"));
    assert_eq!(Language::parse("script"), Err(INVALID_LANGUAGE));
    let mut lines = Transcript::default();
    lines.append("    ").unwrap();
    assert_eq!(lines.finish(), Err(EMPTY));
    let mut lines = Transcript::default();
    lines.append("  CJK 中英  ").unwrap();
    lines.append("x\0y").unwrap();
    assert_eq!(lines.append(&"z".repeat(128 * 1024)), Err(TOO_MUCH));
    assert_eq!(lines.finish().unwrap(), "CJK 中英\nxy");
}

#[tokio::test]
async fn timeout_does_not_allow_another_engine_to_run_until_the_worker_stops() {
    let gate = Arc::new(Semaphore::new(1));
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let result = job(
        gate.clone(),
        b"synthetic",
        Duration::from_millis(10),
        move |_| {
            let _ = rx.recv_timeout(Duration::from_secs(3));
            Ok("discard".into())
        },
    )
    .await;
    assert_eq!(result, Err(TIMED_OUT));
    let next = job(gate.clone(), b"", Duration::from_secs(1), |_| {
        panic!("second OCR worker")
    })
    .await;
    assert_eq!(next, Err(BUSY));
    tx.send(()).unwrap();
    let permit = tokio::time::timeout(Duration::from_secs(2), gate.acquire())
        .await
        .unwrap()
        .unwrap();
    drop(permit);
    assert_eq!(
        job(gate, b"", Duration::from_secs(2), |_| Ok("ok".into())).await,
        Ok("ok".into())
    );
}

fn ipc(body: InvokeBody, lang: &str) -> Result<String, Value> {
    let app = mock_builder()
        .invoke_handler(tauri::generate_handler![recognize_text])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let mut request = InvokeRequest {
        cmd: "recognize_text".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .unwrap(),
        body,
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    };
    request
        .headers
        .insert("x-vell-language", lang.parse().unwrap());
    get_ipc_response(&window, request).map(|value| value.deserialize::<String>().unwrap())
}

#[test]
fn ipc_rejects_external_sources_and_unrecognized_languages() {
    assert_eq!(
        ipc(json!({"url":"https://example.invalid"}).into(), "auto"),
        Err(json!(BAD_PNG))
    );
    assert_eq!(
        ipc(vec![1, 2, 3].into(), "unsupported"),
        Err(json!(INVALID_LANGUAGE))
    );
}

// A local text fixture rendered from bitmaps, with no image, font or network dependencies.
fn fixture() -> Vec<u8> {
    let glyphs = [
        [17, 17, 17, 31, 17, 17, 17],
        [31, 16, 16, 30, 16, 16, 31],
        [16, 16, 16, 16, 16, 16, 31],
        [16, 16, 16, 16, 16, 16, 31],
        [14, 17, 17, 17, 17, 17, 14],
        [0; 7],
        [14, 17, 1, 2, 4, 8, 31],
        [14, 17, 17, 17, 17, 17, 14],
        [14, 17, 1, 2, 4, 8, 31],
        [14, 16, 16, 30, 17, 17, 14],
    ];
    let width = 780;
    let height = 160;
    let mut data = vec![255u8; width * height * 4];
    for (i, glyph) in glyphs.iter().enumerate() {
        for (row, mask) in glyph.iter().enumerate() {
            for col in 0..5 {
                if mask & (16 >> col) == 0 {
                    continue;
                }
                for y in (row * 12 + 36)..(row * 12 + 48) {
                    for x in (48 + i * 70 + col * 11)..(59 + i * 70 + col * 11) {
                        let n = (y * width + x) * 4;
                        data[n..n + 3].fill(0);
                    }
                }
            }
        }
    }
    png(width as u32, height as u32, &data)
}

#[test]
#[ignore = "requires the native English OCR engine and its installed language resources"]
fn recognizes_synthetic_english_over_raw_ipc() {
    for lang in ["auto", "en"] {
        let recognized = ipc(fixture().into(), lang).unwrap().to_uppercase();
        assert!(
            recognized.contains("HELLO") || recognized.contains("2026"),
            "synthetic OCR output: {recognized:?}"
        );
    }
}
