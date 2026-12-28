use super::*;
use serde_json::json;
use tauri::{
    ipc::{CallbackFn, InvokeResponseBody},
    test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY},
    webview::InvokeRequest,
    Manager, WebviewWindowBuilder,
};

fn make_png(width: u32, height: u32) -> Vec<u8> {
    let mut data = Vec::new();
    let mut encoder = png::Encoder::new(&mut data, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&vec![87; (width * height * 4) as usize])
        .unwrap();
    data
}

pub(crate) fn sample() -> Vec<u8> {
    make_png(4, 3)
}

#[test]
fn requires_single_complete_image_with_valid_checksums() {
    let valid = sample();
    decode(&valid).unwrap();
    let end = valid.len() - 12;
    for invalid in [
        &valid[..end],
        &[valid.as_slice(), &valid[end..]].concat(),
        &[valid.as_slice(), &valid].concat(),
        &[&valid[..end], &valid[8..33], &valid[end..]].concat(),
        &[&valid[..end], b"\0\0\0\0acTL\0\0\0\0", &valid[end..]].concat(),
        &[&valid[..33], b"\xff\xff\xff\xffIDAT", &valid[33..]].concat(),
        b"prefix",
    ] {
        assert!(decode(invalid).is_err());
    }
    for index in [0, 29, 42, end - 1, valid.len() - 1] {
        let mut damaged = valid.clone();
        damaged[index] ^= 1;
        assert!(decode(&damaged).is_err());
    }
}

#[test]
fn rejects_well_formed_animation() {
    let mut image = Vec::new();
    let mut encoder = png::Encoder::new(&mut image, 1, 1);
    encoder.set_animated(2, 0).unwrap();
    let mut writer = encoder.write_header().unwrap();
    writer.write_image_data(&[0]).unwrap();
    writer.write_image_data(&[255]).unwrap();
    writer.finish().unwrap();
    assert!(decode(&image).is_err());
}

#[tokio::test]
async fn validates_dimensions_before_pixel_allocation_and_limits_bytes() {
    decode(&make_png(8192, 1)).unwrap();
    assert!(decode(&make_png(1, 8193)).is_err());
    // Valid IHDR with no frame. A size rejection must precede the missing IDAT.
    let mut large = Vec::new();
    png::Encoder::new(&mut large, 4000, 4001)
        .write_header()
        .unwrap()
        .finish()
        .unwrap();
    assert!(decode(&large).unwrap_err().contains("1600 万"));
    let mut oversize = sample();
    oversize.resize(MAX_PNG + 1, 0);
    assert!(verified_png(oversize, None)
        .await
        .unwrap_err()
        .contains("16 MiB"));
}

fn request(cmd: &str, body: impl Into<InvokeBody>) -> InvokeRequest {
    InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .unwrap(),
        body: body.into(),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    }
}

#[test]
fn raw_ipc_roundtrips_deduplicates_and_enforces_types_and_digests() {
    use tauri::async_runtime::block_on;
    let dir = tempfile::tempdir().unwrap();
    let store = block_on(Storage::open(&dir.path().join("store.db"))).unwrap();
    let app = mock_builder()
        .manage(store)
        .invoke_handler(tauri::generate_handler![
            store_image,
            read_image,
            crate::pdf::read_pdf,
            crate::export::export_package
        ])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let db = &app.state::<Storage>().db;
    let image = sample();
    let id = format!("{:x}", Sha256::digest(&image));
    let save = |id: &str| {
        let mut raw = request("store_image", image.clone());
        raw.headers.insert("x-vell-id", id.parse().unwrap());
        get_ipc_response(&window, raw)
    };
    let read = |id: &str| get_ipc_response(&window, request("read_image", json!({"id": id})));
    assert!(get_ipc_response(&window, request("store_image", image.clone())).is_err());
    assert!(get_ipc_response(&window, request("store_image", json!({"bytes":image}))).is_err());
    assert!(save(&"a".repeat(64)).is_err());
    assert!(save(&id.to_uppercase()).is_err());
    assert!(read(&id).is_err());
    save(&id).unwrap();
    save(&id).unwrap();
    let count: i64 =
        block_on(sqlx::query_scalar("SELECT count(*) FROM pdf").fetch_one(db)).unwrap();
    assert_eq!(count, 1);
    assert!(matches!(read(&id).unwrap(), InvokeResponseBody::Raw(data) if data == image));
    assert!(get_ipc_response(&window, request("read_pdf", json!({"id":id}))).is_err());
    let other = make_png(3, 3);
    block_on(
        sqlx::query("UPDATE pdf SET bytes=? WHERE id=?")
            .bind(other)
            .bind(&id)
            .execute(db),
    )
    .unwrap();
    assert!(read(&id).is_err());
    save(&id).unwrap();
    assert!(matches!(read(&id).unwrap(), InvokeResponseBody::Raw(data) if data == image));

    let pdf = b"%PDF-1.7\nstartxref\n9\n%%EOF".to_vec();
    let pdf_id = format!("{:x}", Sha256::digest(&pdf));
    let mut raw = request("store_image", pdf.clone());
    raw.headers.insert("x-vell-id", pdf_id.parse().unwrap());
    assert!(get_ipc_response(&window, raw).is_err());
    block_on(
        sqlx::query("INSERT INTO pdf(id,bytes) VALUES(?,?)")
            .bind(&pdf_id)
            .bind(&pdf)
            .execute(db),
    )
    .unwrap();
    assert!(read(&pdf_id).is_err());
    let mut invalid = request("export_package", pdf);
    invalid
        .headers
        .insert("x-vell-format", "png".parse().unwrap());
    assert_eq!(
        get_ipc_response(&window, invalid).unwrap_err(),
        json!(INVALID)
    );
}
