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

pub(crate) fn call(
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    data: Value,
) -> Result<Value, Value> {
    get_ipc_response(window, request(cmd, data)).map(|body| body.deserialize::<Value>().unwrap())
}

#[test]
fn original_pdf_import_and_verification_require_matching_content() {
    let dir = tempfile::tempdir().unwrap();
    let db =
        tauri::async_runtime::block_on(Storage::open(&dir.path().join("vell.sqlite3"))).unwrap();
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .manage(db)
        .invoke_handler(tauri::generate_handler![verify_pdf, import_pdf])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let path = dir.path().join("原件.PDF");
    let id = crate::pdf::checked_digest(PDF_SAMPLE).unwrap();
    let import = |file: &std::path::Path, expected: &str| {
        call(
            &window,
            "import_pdf",
            json!({"path":file, "expectedId":expected}),
        )
    };
    let verify = |expected: &str, size: usize| {
        call(&window, "verify_pdf", json!({"id":expected, "size":size}))
    };
    let mut other = PDF_SAMPLE.to_vec();
    other[7] = b'6';
    let other_id = crate::pdf::checked_digest(&other).unwrap();
    std::fs::write(&path, &other).unwrap();
    assert!(import(&path, &other_id).is_err());
    window.fs_scope().allow_directory(dir.path(), true).unwrap();
    assert!(import(&path, &other_id).is_err());
    window.fs_scope().allow_file(&path).unwrap();
    assert!(import(&dir.path().join("x/../原件.PDF"), &other_id).is_err());
    assert!(import(std::path::Path::new("原件.PDF"), &other_id).is_err());
    assert!(import(&path, "").is_err());
    assert!(import(&path, &id).is_err());
    assert!(verify(&other_id, other.len()).is_err());
    assert!(verify(&id, PDF_SAMPLE.len()).is_err());

    std::fs::write(&path, PDF_SAMPLE).unwrap();
    assert_eq!(
        import(&path, &id).unwrap(),
        json!({"id":id, "name":"原件.PDF", "size":PDF_SAMPLE.len()})
    );
    assert_eq!(verify(&id, PDF_SAMPLE.len()).unwrap(), Value::Null);
    assert!(verify(&id, 0).is_err());
    assert!(verify(&id, PDF_SAMPLE.len() + 1).is_err());
    assert!(verify("../原件.PDF", PDF_SAMPLE.len()).is_err());

    // A same-size local file under the expected key must also pass the hash check.
    let storage = app.state::<Storage>();
    std::fs::write(
        storage.folders.root.join("Projects/Pending").join(&id),
        other,
    )
    .unwrap();
    assert!(verify(&id, PDF_SAMPLE.len()).is_err());
    import(&path, &id).unwrap();
    verify(&id, PDF_SAMPLE.len()).unwrap();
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
            storage::save_workspace_delta,
            storage::folders::open_project_folder,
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
        Ok(json!({"revision":0,"data":null,"incremental":true}))
    );
    let save = json!({"revision":0,"data":"{\"projects\":[]}"});
    assert_eq!(call(&window, "save_workspace", save.clone()), Ok(json!(1)));
    assert_eq!(
        call(&window, "save_workspace", save),
        Err(json!("workspace_conflict"))
    );
    assert_eq!(
        call(&window, "load_workspace", json!({})),
        Ok(json!({"revision":1,"data":"{\"projects\":[]}","incremental":true}))
    );

    let mut project = json!({"schema":1,"active":"p","projects":[{"id":"p","name":"测试","papers":[],
         "drafts":[{"id":"d","blocks":[],"versions":[{"blocks":[]}]}]}]});
    assert_eq!(
        call(
            &window,
            "save_workspace",
            json!({"revision":1,"data":project.to_string()})
        ),
        Ok(json!(2))
    );
    // Like the webview, omit the optional active project on a view-only edit.
    let delta = json!({"revision":2,"updates":[{"id":"p","fields":{},"remove":[],
       "view":{"positions":[],"scrolls":{"notes":42}}}]});
    assert_eq!(call(&window, "save_workspace_delta", delta), Ok(json!(3)));
    let draft = json!({"id":"d","blocks":[{"text":"正文"}]});
    let delta = json!({"revision":3,"active":"p","updates":[{"id":"p","fields":{"drafts":[draft]},
      "keepVersions":true,"remove":[]}]});
    assert_eq!(call(&window, "save_workspace_delta", delta), Ok(json!(4)));
    project["projects"][0]["scrolls"] = json!({"notes":42});
    project["projects"][0]["drafts"][0]["blocks"] = draft["blocks"].clone();
    let loaded = call(&window, "load_workspace", json!({})).unwrap();
    assert_eq!(loaded["revision"], 4);
    assert_eq!(
        serde_json::from_str::<Value>(loaded["data"].as_str().unwrap()).unwrap(),
        project
    );
    assert!(call(
        &window,
        "save_workspace",
        json!({"revision":4,"data":"{\"projects\":[]}"})
    )
    .is_err());
    assert_eq!(call(&window, "load_workspace", json!({})).unwrap(), loaded);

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
    let add_paper = json!({"revision":4,"updates":[{"id":"p","fields":{
        "papers":[{"id":id,"size":bytes.len(),"title":"文献"}]
    },"remove":[],"view":{"positions":[{"id":id}]}}]});
    assert_eq!(
        call(&window, "save_workspace_delta", add_paper),
        Ok(json!(5))
    );
    assert_eq!(
        call(&window, "open_project_folder", json!({"projectId":"other"})),
        Err(json!("当前项目已切换，请重新打开项目目录。"))
    );
    // A successful command already committed the project files.
    let project_dir = std::fs::read_dir(dir.path().join("Projects"))
        .unwrap()
        .find(|e| e.as_ref().unwrap().path().join("Project.json").is_file())
        .unwrap()
        .unwrap()
        .path();
    let read = |section: &str, ext: &str| {
        let file = std::fs::read_dir(project_dir.join(section))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|p| p.extension().is_some_and(|extension| extension == ext))
            .unwrap();
        std::fs::read(file).unwrap()
    };
    assert_eq!(read("Papers", "pdf"), bytes);
    assert!(String::from_utf8(read("Drafts", "md"))
        .unwrap()
        .contains("正文"));
    assert!(get_ipc_response(&window, request("store_pdf", bytes)).is_err());
}

#[test]
fn preview_is_read_only_and_requires_an_individual_file_grant() {
    // No Storage managed by the app. Temporary reading also works before
    // there is a workspace, and cannot insert a PDF or change its revision.
    let (_app, window) = preview_window();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("临时阅读 [1].PDF");
    let data = PDF_SAMPLE;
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

fn preview_window() -> (tauri::App<MockRuntime>, WebviewWindow<MockRuntime>) {
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![preview_pdf])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    (app, window)
}

const PDF_SAMPLE: &[u8] = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Root 1 0 R /Size 1 >>\nstartxref\n45\n%%EOF\n";

fn can_preview(window: &WebviewWindow<MockRuntime>, path: &std::path::Path) -> bool {
    matches!(
        get_ipc_response(window, request("preview_pdf", json!({"path": path}))),
        Ok(InvokeResponseBody::Raw(_))
    )
}

#[cfg(unix)]
#[test]
fn parent_alias_and_canonical_path_refer_to_the_same_granted_file() {
    use std::{fs, os::unix::fs::symlink};
    let (_app, window) = preview_window();
    let dir = tempfile::tempdir().unwrap();
    let original = dir.path().join("original [1]");
    let alias = dir.path().join("alias");
    fs::create_dir(&original).unwrap();
    symlink(&original, &alias).unwrap();
    let name = "研究 [a-z] *?.PDF";
    let file = original.join(name);
    fs::write(&file, PDF_SAMPLE).unwrap();
    window
        .fs_scope()
        .allow_file(file.canonicalize().unwrap())
        .unwrap();
    assert!(can_preview(&window, &file));
    assert!(can_preview(&window, &alias.join(name)));
}

#[cfg(unix)]
#[test]
fn a_retargeted_parent_alias_cannot_borrow_a_folder_grant() {
    use std::{fs, os::unix::fs::symlink};
    let (_app, window) = preview_window();
    let dir = tempfile::tempdir().unwrap();
    let alias = dir.path().join("alias");
    let first = dir.path().join("first");
    let second = dir.path().join("second");
    let name = "论文 [1].pdf";
    for path in [&first, &second] {
        fs::create_dir(path).unwrap();
        fs::write(path.join(name), PDF_SAMPLE).unwrap();
    }
    symlink(&first, &alias).unwrap();
    window.fs_scope().allow_file(alias.join(name)).unwrap();
    window.fs_scope().allow_directory(&second, true).unwrap();
    assert!(can_preview(&window, &alias.join(name)));
    assert!(can_preview(
        &window,
        &first.join(name).canonicalize().unwrap()
    ));
    fs::rename(&alias, dir.path().join("old-alias")).unwrap();
    symlink(&second, &alias).unwrap();
    assert!(!can_preview(&window, &alias.join(name)));
}

#[test]
fn a_granted_folder_is_not_a_file_grant_after_replacement() {
    let (_app, window) = preview_window();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("directory [1].pdf");
    std::fs::create_dir(&path).unwrap();
    window.fs_scope().allow_directory(&path, false).unwrap();
    std::fs::rename(&path, dir.path().join("directory")).unwrap();
    std::fs::write(&path, PDF_SAMPLE).unwrap();
    assert!(!can_preview(&window, &path));
}

#[cfg(windows)]
#[test]
fn verbatim_file_grant_matches_the_simplified_native_picker_reply() {
    let (_app, window) = preview_window();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("文献 [a-z].pdf");
    std::fs::write(&path, PDF_SAMPLE).unwrap();
    let verbatim = path.canonicalize().unwrap();
    window.fs_scope().allow_file(&verbatim).unwrap();
    let reply = tauri_plugin_fs::FilePath::Path(verbatim.clone())
        .simplified()
        .into_path()
        .unwrap();
    assert!(can_preview(&window, &verbatim));
    assert!(can_preview(&window, &reply));
    let adjacent = dir.path().join("文献 a.pdf");
    std::fs::write(&adjacent, PDF_SAMPLE).unwrap();
    window.fs_scope().allow_directory(dir.path(), true).unwrap();
    assert!(!can_preview(&window, &adjacent));
}
