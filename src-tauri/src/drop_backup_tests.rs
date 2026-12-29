use super::*;
use crate::{
    backup::{preview_backup, restore_backup},
    storage::Storage,
};
use sha2::{Digest, Sha256};
const PREVIEW: &str = "00000000-0000-4000-8000-000000000001";

pub(super) fn backup() -> Vec<u8> {
    let raw = br#"{"version":1,"projects":[{"papers":[]}],"files":[]}"#;
    let mut bytes = b"VELL01\n".to_vec();
    bytes.extend((raw.len() as u32).to_le_bytes());
    bytes.extend(Sha256::digest(raw));
    bytes.extend(raw);
    bytes
}

#[test]
fn only_one_authentic_drop_can_preview_and_restore_the_exact_archive() {
    let (app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("合作者.VELL");
    fs::write(&path, backup()).unwrap();
    window.fs_scope().allow_file(&path).unwrap();
    let preview = || preview_backup(window.as_ref().window(), path.clone(), Some(PREVIEW.into()));
    assert!(tauri::async_runtime::block_on(preview()).is_err());
    drop_one(&window, &path);
    assert!(read(&window, &path).is_err());
    tauri::async_runtime::block_on(async {
        app.manage(Storage::open(&dir.path().join("restore.db")).await.unwrap());
        let raw = preview().await.unwrap();
        assert!(preview().await.is_err());
        let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
        let restore = |revision, token| {
            restore_backup(
                window.as_ref().window(),
                window.state::<Storage>(),
                path.clone(),
                token,
                revision,
                raw.clone(),
                Some(vec![0]),
                Some(PREVIEW.into()),
            )
        };
        assert!(restore(0, "other".into()).await.is_err());
        assert_eq!(
            restore(9, token.clone()).await.unwrap_err(),
            "workspace_conflict"
        );
        assert_eq!(restore(0, token.clone()).await.unwrap(), 1);
        assert!(restore(1, token).await.is_err());
    });
}

#[test]
fn no_ticket_for_mixed_drops_or_file_substitutions() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("草稿.vell");
    let other = dir.path().join("other.pdf");
    let preview = || {
        tauri::async_runtime::block_on(preview_backup(
            window.as_ref().window(),
            path.clone(),
            Some(PREVIEW.into()),
        ))
    };
    fs::write(&path, b"%PDF-1.7").unwrap();
    drop_one(&window, &path);
    assert!(preview().is_err());
    fs::write(&path, backup()).unwrap();
    drop_one(&window, &path);
    window
        .state::<Drops>()
        .record(&window.as_ref().window(), &[path.clone(), other.clone()]);
    assert!(preview().is_err());
    drop_one(&window, &path);
    fs::rename(&path, &other).unwrap();
    fs::write(&path, backup()).unwrap();
    assert!(preview().is_err());
    drop_one(&window, &path);
    let raw = preview().unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    fs::remove_file(&other).unwrap();
    fs::rename(&path, &other).unwrap();
    fs::write(&path, backup()).unwrap();
    let win = window.as_ref().window();
    let check = archive::Reader::open(&win, &path, Some((PREVIEW, &token)));
    assert!(tauri::async_runtime::block_on(check).is_err());
}

#[test]
fn delayed_scan_cannot_displace_newer_preview_of_the_same_path() {
    let (_app, window) = mock();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("共享草稿.vell");
    fs::write(&path, backup()).unwrap();
    let win = window.as_ref().window();
    tauri::async_runtime::block_on(async {
        drop_one(&window, &path);
        let slow = archive::Reader::open(&win, &path, None).await.unwrap();
        drop_one(&window, &path);
        let id = uuid::Uuid::new_v4().to_string();
        let raw = preview_backup(win.clone(), path.clone(), Some(id.clone()))
            .await
            .unwrap();
        let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
        slow.verify().await.unwrap();
        assert!(slow
            .remember(&win, PREVIEW.into(), path.clone(), token.clone())
            .is_err());
        assert!(archive::Reader::open(&win, &path, Some((PREVIEW, &token)))
            .await
            .is_err());
        assert!(archive::Reader::open(&win, &path, Some((&id, &token)))
            .await
            .is_ok());
    });
}

#[test]
fn closing_old_previews_never_revokes_new_grants_or_pending_drops() {
    let (app, window) = mock();
    let other = WebviewWindowBuilder::new(&app, "other", Default::default())
        .build()
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("原稿.vell");
    fs::write(&path, backup()).unwrap();
    let win = window.as_ref().window();
    let preview = |id: &str| {
        tauri::async_runtime::block_on(preview_backup(
            win.clone(),
            path.clone(),
            Some(id.to_owned()),
        ))
    };
    drop_one(&window, &path);
    preview(PREVIEW).unwrap();
    drop_one(&window, &path);
    let next = uuid::Uuid::new_v4().to_string();
    let raw = preview(&next).unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    let allowed = |id: &str| {
        tauri::async_runtime::block_on(archive::Reader::open(&win, &path, Some((id, &token))))
            .is_ok()
    };
    revoke_backup_preview(win.clone(), PREVIEW.into());
    revoke_backup_preview(other.as_ref().window(), next.clone());
    assert!(!allowed(PREVIEW));
    assert!(allowed(&next));
    drop_one(&window, &path);
    revoke_backup_preview(win.clone(), next.clone());
    assert!(!allowed(&next));
    assert!(preview(&uuid::Uuid::new_v4().to_string()).is_ok());
}
