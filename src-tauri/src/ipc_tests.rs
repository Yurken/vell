use super::*;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{
    ipc::{CallbackFn, InvokeBody, InvokeResponseBody},
    test::{get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY},
    webview::InvokeRequest,
    WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_fs::FsExt;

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

fn call(window: &WebviewWindow<MockRuntime>, cmd: &str, data: Value) -> Result<Value, Value> {
    get_ipc_response(window, request(cmd, data)).map(|body| body.deserialize::<Value>().unwrap())
}

#[test]
fn workspace_and_pdf_round_trip_through_tauri_ipc() {
    let dir = tempfile::tempdir().unwrap();
    let db =
        tauri::async_runtime::block_on(Storage::open(&dir.path().join("vell.sqlite3"))).unwrap();
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .manage(db)
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            store_pdf,
            read_pdf,
            import_pdf
        ])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();

    assert_eq!(
        call(&window, "load_workspace", json!({})),
        Ok(json!({"revision":0,"data":null}))
    );
    let save = json!({"revision":0,"data":"{\"projects\":[]}"});
    assert_eq!(call(&window, "save_workspace", save.clone()), Ok(json!(1)));
    assert_eq!(
        call(&window, "save_workspace", save),
        Err(json!("workspace_conflict"))
    );
    assert_eq!(
        call(&window, "load_workspace", json!({})),
        Ok(json!({"revision":1,"data":"{\"projects\":[]}"}))
    );

    let bytes = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../docs/vell-research-plan.pdf"
    ))
    .unwrap();
    let id = format!("{:x}", Sha256::digest(&bytes));
    let path = dir.path().join("文献 [1].pdf");
    std::fs::write(&path, &bytes).unwrap();
    let import = json!({"path":path});
    assert!(call(&window, "import_pdf", import.clone()).is_err());
    assert!(call(&window, "read_pdf", json!({"id":id})).is_err());

    // Mirrors the exact scope grant made by the native file picker.
    window.fs_scope().allow_file(&path).unwrap();
    assert_eq!(
        call(&window, "import_pdf", import),
        Ok(json!({"id":id,"name":"文献 [1].pdf","size":bytes.len()}))
    );
    let mut raw = request("store_pdf", bytes.clone());
    raw.headers.insert("x-vell-id", id.parse().unwrap());
    get_ipc_response(&window, raw).unwrap();
    let response = get_ipc_response(&window, request("read_pdf", json!({"id":id}))).unwrap();
    let InvokeResponseBody::Raw(binary) = response else {
        panic!("Expected binary IPC response")
    };
    assert!(binary == bytes);
    assert!(get_ipc_response(&window, request("store_pdf", bytes)).is_err());
}

#[test]
fn preview_is_read_only_and_requires_an_individual_file_grant() {
    // No Storage managed by the app. Temporary reading also works before
    // there is a workspace, and cannot insert a PDF or change its revision.
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![preview_pdf])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("临时阅读 [1].PDF");
    let data = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Root 1 0 R /Size 1 >>\nstartxref\n45\n%%EOF\n";
    std::fs::write(&path, data).unwrap();
    let preview = |file: &std::path::Path| {
        get_ipc_response(&window, request("preview_pdf", json!({"path":file})))
    };
    assert!(preview(&path).is_err());
    window.fs_scope().allow_directory(dir.path(), true).unwrap();
    assert!(preview(&path).is_err());
    window.fs_scope().allow_file(&path).unwrap();
    let InvokeResponseBody::Raw(bytes) = preview(&path).unwrap() else {
        panic!("expected raw PDF bytes");
    };
    assert_eq!(bytes, data);
    assert_eq!(std::fs::read(&path).unwrap(), data);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    assert!(preview(std::path::Path::new("临时阅读 [1].PDF")).is_err());
    let other = dir.path().join("临时阅读 1.PDF");
    std::fs::write(&other, data).unwrap();
    assert!(preview(&other).is_err());
    let text = dir.path().join("note.txt");
    std::fs::write(&text, data).unwrap();
    window.fs_scope().allow_file(&text).unwrap();
    assert!(preview(&text).is_err());
    #[cfg(unix)]
    {
        let link = dir.path().join("link.pdf");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        window.fs_scope().allow_file(&link).unwrap();
        assert!(preview(&link).is_err());
    }
    for invalid in [b"ordinary text".as_slice(), b"%PDF-1.7 truncated"] {
        std::fs::write(&path, invalid).unwrap();
        assert!(preview(&path).is_err());
    }
    std::fs::File::create(&path)
        .unwrap()
        .set_len(128 * 1024 * 1024 + 1)
        .unwrap();
    assert!(preview(&path).is_err());
}
