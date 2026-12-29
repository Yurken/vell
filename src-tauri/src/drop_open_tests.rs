use super::*;
use crate::{
    backup::{preview_backup, restore_backup},
    storage::Storage,
};
use sha2::{Digest, Sha256};

#[cfg(target_os = "macos")]
#[test]
fn hot_open_signals_without_a_path_and_cold_open_remains_available_without_a_listener() {
    use tauri::Listener;
    let (app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("未公开 #1.vell");
    fs::write(&path, backups::backup()).unwrap();
    let urls = [tauri::Url::from_file_path(&path).unwrap()];
    opened::opened(app.handle(), &urls);
    assert_eq!(take(&window).unwrap().as_deref(), path.to_str());
    assert!(window.state::<opened::Opens>().claim(&path).is_some());
    let (send, receive) = std::sync::mpsc::channel();
    // The webview's global listen() uses EventTarget::Any, not EventTarget::App.
    app.listen_any("vell-open-archive", move |event| {
        send.send(event.payload().to_string()).unwrap();
    });
    opened::opened(app.handle(), &urls);
    assert_eq!(
        receive.recv_timeout(Duration::from_secs(1)).unwrap(),
        "null"
    );
    assert_eq!(take(&window).unwrap().as_deref(), path.to_str());
    assert!(take(&window).unwrap().is_none());
}

fn take(window: &WebviewWindow<MockRuntime>) -> Result<Option<String>, String> {
    let request = InvokeRequest {
        cmd: "take_pending_backup".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .unwrap(),
        body: serde_json::json!({}).into(),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    };
    get_ipc_response(window, request)
        .map(|body| body.deserialize().unwrap())
        .map_err(|err| err.as_str().unwrap().to_string())
}

#[test]
fn native_open_without_fs_scope_authorizes_only_one_preview_and_confirmation() {
    let (app, window) = mock();
    let other = WebviewWindowBuilder::new(&app, "other", Default::default())
        .build()
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("合作者.VELL");
    let adjacent = dir.path().join("相邻.vell");
    let data = backups::backup();
    fs::write(&path, &data).unwrap();
    fs::write(&adjacent, &data).unwrap();
    let queue = window.state::<opened::Opens>();
    queue.record(Ok(path.clone()));
    assert!(take(&other).is_err());
    assert!(!window.fs_scope().is_allowed(&path));
    let win = window.as_ref().window();
    let id = uuid::Uuid::new_v4().to_string();
    let preview = |file: &Path| preview_backup(win.clone(), file.to_owned(), Some(id.clone()));
    tauri::async_runtime::block_on(async {
        assert!(preview(&path).await.is_err());
        assert_eq!(take(&window).unwrap().as_deref(), path.to_str());
        assert!(take(&window).unwrap().is_none());
        assert!(preview_backup(win.clone(), path.clone(), None)
            .await
            .is_err());
        assert!(read(&window, &path).is_err());
        assert!(preview(&adjacent).await.is_err());
        assert!(
            preview_backup(other.as_ref().window(), path.clone(), Some(id.clone()))
                .await
                .is_err()
        );
        let raw = preview(&path).await.unwrap();
        assert!(preview(&path).await.is_err());
        // Enqueueing another file while the first preview is open cannot change
        // the path, manifest or source that the user is about to confirm.
        queue.record(Ok(adjacent.clone()));
        app.manage(Storage::open(&dir.path().join("restore.db")).await.unwrap());
        let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
        let restore = |file: &Path, token: String| {
            restore_backup(
                win.clone(),
                window.state::<Storage>(),
                file.to_owned(),
                token,
                0,
                raw.clone(),
                Some(vec![0]),
                Some(id.clone()),
            )
        };
        assert!(restore(&adjacent, token.clone()).await.is_err());
        assert!(restore(&path, "wrong".into()).await.is_err());
        assert_eq!(restore(&path, token.clone()).await.unwrap(), 1);
        assert!(restore(&path, token).await.is_err());
        assert_eq!(take(&window).unwrap().as_deref(), adjacent.to_str());
        assert!(preview(&adjacent).await.is_ok());
        assert!(!window.fs_scope().is_allowed(&path));
        assert!(!window.fs_scope().is_allowed(&adjacent));
    });
}

#[test]
fn open_and_drop_tickets_are_independent_and_reject_same_name_replacement() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("打开.vell");
    let dropped = dir.path().join("拖放.vell");
    fs::write(&path, backups::backup()).unwrap();
    fs::write(&dropped, backups::backup()).unwrap();
    let queue = window.state::<opened::Opens>();
    queue.record(Ok(path.clone()));
    drop_one(&window, &dropped);
    assert_eq!(take(&window).unwrap().as_deref(), path.to_str());
    let win = window.as_ref().window();
    let id = uuid::Uuid::new_v4().to_string();
    let preview = |file: &Path| preview_backup(win.clone(), file.to_owned(), Some(id.clone()));
    tauri::async_runtime::block_on(async {
        fs::rename(&path, dir.path().join("旧.vell")).unwrap();
        fs::write(&path, backups::backup()).unwrap();
        assert!(preview(&path).await.is_err());
        let raw = preview(&dropped).await.unwrap();
        let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
        queue.record(Ok(path.clone()));
        assert_eq!(take(&window).unwrap().as_deref(), path.to_str());
        assert!(archive::Reader::open(&win, &dropped, Some((&id, &token)))
            .await
            .is_ok());
        revoke_backup_preview(win.clone(), id.clone());
        assert!(archive::Reader::open(&win, &dropped, Some((&id, &token)))
            .await
            .is_err());
        preview(&path).await.unwrap();
        fs::rename(&path, dir.path().join("替换.vell")).unwrap();
        fs::write(&path, backups::backup()).unwrap();
        assert!(archive::Reader::open(&win, &path, Some((&id, &token)))
            .await
            .is_err());
    });
}
