//! The native picker/drop scope and IPC channel are real Tauri implementations
//! running on MockRuntime. All paths and byte payloads are temporary fixtures.
use super::*;
use std::fs;
use tauri::{
    ipc::{CallbackFn, InvokeResponseBody},
    test::{get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY},
    webview::InvokeRequest,
    WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_fs::FsExt;

fn mock() -> (tauri::App<MockRuntime>, WebviewWindow<MockRuntime>) {
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .plugin(init())
        .invoke_handler(tauri::generate_handler![
            read_drop_file,
            take_pending_backup
        ])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    (app, window)
}
fn read(window: &WebviewWindow<MockRuntime>, path: &Path) -> Result<Vec<u8>, String> {
    let request = InvokeRequest {
        cmd: "read_drop_file".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .unwrap(),
        body: serde_json::json!({"path":path}).into(),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    };
    match get_ipc_response(window, request) {
        Ok(InvokeResponseBody::Raw(bytes)) => Ok(bytes),
        Ok(_) => panic!("expected raw bytes"),
        Err(err) => Err(err.as_str().unwrap().into()),
    }
}
fn drop_one(window: &WebviewWindow<MockRuntime>, path: &Path) {
    window.fs_scope().allow_file(path).unwrap();
    window
        .state::<Drops>()
        .record(&window.as_ref().window(), &[path.to_owned()]);
}

#[path = "drop_backup_tests.rs"]
mod backups;
#[path = "drop_open_tests.rs"]
mod opening;

#[test]
fn enforces_limits_per_extension_and_keeps_pdf_on_its_existing_path() {
    for (mib, extensions) in [
        (2, "tex txt md markdown mdown csv tsv log html htm"),
        (8, "bib bibtex ris"),
        (16, "png jpg jpeg webp"),
        (32, "docx"),
    ] {
        for ext in extensions.split_whitespace() {
            let name = format!("文稿.{}", ext.to_uppercase());
            assert_eq!(limit(Path::new(&name)), Ok(mib * 1024 * 1024));
        }
    }
    for name in [
        "paper.pdf",
        "archive.zip",
        "macro.docm",
        "a.docx.exe",
        "log",
        "file.svg",
        "file.txt ",
    ] {
        assert_eq!(limit(Path::new(name)), Err(UNSUPPORTED));
    }
}

#[test]
fn ipc_consumes_only_the_exact_native_drop_never_picker_or_directory_scope() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("草稿 [1].MD");
    let adjacent = dir.path().join("草稿 1.MD");
    let data = b"<script>ignored</script>\x00\xfa";
    fs::write(&file, data).unwrap();
    fs::write(&adjacent, b"not selected").unwrap();
    window.fs_scope().allow_directory(dir.path(), true).unwrap();
    window
        .state::<Drops>()
        .record(&window.as_ref().window(), std::slice::from_ref(&file));
    assert!(read(&window, &file).is_err());
    window.fs_scope().allow_file(&file).unwrap();
    assert!(read(&window, &file).is_err());
    drop_one(&window, &file);
    assert!(read(&window, &adjacent).is_err());
    let different_spelling = dir.path().join(".").join(file.file_name().unwrap());
    assert!(read(&window, &different_spelling).is_err());
    assert_eq!(read(&window, &file).unwrap(), data);
    assert!(read(&window, &file).is_err());
}

#[test]
fn two_simultaneous_reads_can_only_claim_one_drop_in_the_main_window() {
    let (app, window) = mock();
    let other = WebviewWindowBuilder::new(&app, "other", Default::default())
        .build()
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("results.csv");
    fs::write(&path, b"x,y\n3,4").unwrap();
    drop_one(&window, &path);
    assert!(read(&other, &path).is_err());
    let main = window.as_ref().window();
    let (a, b) = tauri::async_runtime::block_on(async {
        tokio::join!(
            read_drop_file(main.clone(), path.clone(), None),
            read_drop_file(main, path.clone(), None)
        )
    });
    assert_ne!(a.is_ok(), b.is_ok());
    drop_one(&window, &path);
    window.fs_scope().forbid_file(&path).unwrap();
    assert!(read(&window, &path).is_err());
}

#[test]
fn expired_superseded_and_multi_file_drops_do_not_grant_access() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("a.txt");
    let b = dir.path().join("b.txt");
    for path in [&a, &b] {
        fs::write(path, "sample").unwrap();
    }
    drop_one(&window, &a);
    drop_one(&window, &b);
    assert!(read(&window, &a).is_err());
    let state = window.state::<Drops>();
    state.0.lock().unwrap().as_mut().unwrap().issued -= TTL;
    assert!(read(&window, &b).is_err());
    drop_one(&window, &a);
    state.record(&window.as_ref().window(), &[a.clone(), b.clone()]);
    assert!(read(&window, &a).is_err());
    assert!(read(&window, &b).is_err());
}

#[test]
fn mixed_chat_drop_requires_the_exact_batch_and_consumes_each_grant_once() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let paths = ["one.md", "two.pdf", "data.csv"].map(|name| {
        let path = dir.path().join(name);
        fs::write(&path, name).unwrap();
        window.fs_scope().allow_file(&path).unwrap();
        path
    });
    let main = window.as_ref().window();
    let state = window.state::<Drops>();
    state.record(&main, &paths);
    let [a, pdf, b] = &paths;
    assert!(state.claim(a).is_err());
    assert!(state.claim_from(a, Some(&paths[..2])).is_err());
    let mut changed = paths.clone();
    changed.swap(0, 2);
    assert!(state.claim_from(b, Some(&changed)).is_err());
    assert!(state.claim_from(pdf, Some(&paths)).is_err());
    assert!(state.claim_from(a, Some(&paths)).is_ok());
    assert!(state.claim_from(a, Some(&paths)).is_err());
    assert!(state.claim(b).is_err());
    let response = tauri::async_runtime::block_on(read_drop_file(
        main.clone(),
        b.clone(),
        Some(paths.to_vec()),
    ));
    assert!(response.is_ok());
    assert!(state.claim_from(b, Some(&paths)).is_err());
    state.record(&main, &paths);
    drop_one(&window, a);
    assert!(state.claim_from(b, Some(&paths)).is_err());
    let mixed = [a.clone(), dir.path().join("private.vell")];
    state.record(&main, &mixed);
    assert!(state.claim_from(a, Some(&mixed)).is_err());
}

#[test]
fn no_file_substitution_modification_or_links() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("selected.txt");
    let other = dir.path().join("other.txt");
    fs::write(&path, "initial").unwrap();
    drop_one(&window, &path);
    fs::rename(&path, &other).unwrap();
    fs::write(&path, "changed").unwrap();
    assert!(read(&window, &path).is_err());
    drop_one(&window, &path);
    fs::write(&path, "larger changed contents").unwrap();
    assert!(read(&window, &path).is_err());
    let hardlink = dir.path().join("duplicate.md");
    fs::hard_link(&path, &hardlink).unwrap();
    drop_one(&window, &hardlink);
    assert!(read(&window, &hardlink).is_err());
    let folder = dir.path().join("folder.log");
    fs::create_dir(&folder).unwrap();
    drop_one(&window, &folder);
    assert!(read(&window, &folder).is_err());
    #[cfg(unix)]
    {
        let alias = dir.path().join("alias.md");
        std::os::unix::fs::symlink(&other, &alias).unwrap();
        drop_one(&window, &alias);
        assert!(read(&window, &alias).is_err());
        let directory = dir.path().join("directory-link");
        std::os::unix::fs::symlink(dir.path(), &directory).unwrap();
        let nested = directory.join("other.txt");
        drop_one(&window, &nested);
        assert!(read(&window, &nested).is_err());
    }
}

#[test]
fn checks_actual_file_sizes_at_each_boundary() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    for name in ["body.html", "refs.bib", "image.png", "paper.docx", "paper.tex"] {
        let path = dir.path().join(name);
        let bound = limit(&path).unwrap();
        let file = fs::File::create(&path).unwrap();
        file.set_len(bound).unwrap();
        drop_one(&window, &path);
        assert!(window.state::<Drops>().claim(&path).is_ok());
        file.set_len(bound + 1).unwrap();
        drop_one(&window, &path);
        assert!(read(&window, &path).unwrap_err().contains("MiB"));
    }
}
