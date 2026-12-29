use super::*;
use std::{ffi::OsString, fs};
use tauri::Url;

#[test]
fn native_inputs_accept_one_local_archive_without_parsing_urls_as_windows_paths() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("论文 #1.VELL");
    fs::write(&path, b"metadata only").unwrap();
    let app = OsString::from("Vell.exe");
    assert!(from_args(std::slice::from_ref(&app)).is_none());
    let queue = Opens::default();
    queue.record(from_args(&[app.clone(), path.clone().into()]).unwrap());
    queue.record(from_urls(&[Url::from_file_path(&path).unwrap()]));
    assert_eq!(queue.take().unwrap().as_deref(), path.to_str());
    assert_eq!(queue.take().unwrap(), None);
    let alternate = dir.path().join(".").join("论文 #1.VELL");
    assert!(queue.claim(&alternate).is_none());
    assert!(queue.claim(&path).is_some());
    assert!(queue.claim(&path).is_none());
    queue.record(from_args(&[app.clone(), path.clone().into(), path.into()]).unwrap());
    assert_eq!(queue.take().unwrap_err(), INVALID);
    for invalid in [
        "relative.vell",
        "--open=some.vell",
        "file:///tmp/test.vell",
        "https://example.org/secret.vell",
    ] {
        queue.record(from_args(&[app.clone(), invalid.into()]).unwrap());
        assert_eq!(queue.take().unwrap_err(), INVALID);
    }
    for invalid in [
        "https://example.org/test.vell",
        "file://host/path/test.vell",
        "file:///%2Fhost/path/test.vell",
        "file:///%5c%5chost/path/test.vell",
        "file:///tmp/test.vell?secret=1",
        "file:///tmp/test.vell#secret",
    ] {
        let url = Url::parse(invalid).unwrap();
        assert!(from_urls(&[url]).is_err());
    }
    let url = Url::parse("file:///tmp/test.vell").unwrap();
    assert!(from_urls(&[url.clone(), url]).is_err());
    assert!(from_urls(&[]).is_err());
}

#[test]
fn fifo_is_bounded_and_does_not_evict_issued_tickets_or_renew_an_old_request() {
    let dir = tempfile::tempdir().unwrap();
    let queue = Opens::default();
    let paths = (0..=CAPACITY)
        .map(|i| dir.path().join(format!("private-{i}.vell")))
        .collect::<Vec<_>>();
    for path in &paths {
        fs::write(path, b"file").unwrap();
        queue.record(Ok(path.clone()));
        queue.record(Ok(path.clone()));
    }
    assert!(queue.claim(&paths[0]).is_none());
    for path in &paths[..CAPACITY] {
        assert_eq!(queue.take().unwrap().as_deref(), path.to_str());
    }
    assert_eq!(queue.take().unwrap_err(), FULL);
    assert!(queue.claim(&paths[CAPACITY]).is_none());
    assert!(queue.claim(&paths[0]).is_some());
    queue.record(Ok(paths[CAPACITY].clone()));
    assert_eq!(queue.take().unwrap().as_deref(), paths[CAPACITY].to_str());
    assert!(queue.claim(&paths[1]).is_some());
    assert!(queue.claim(&paths[0]).is_none());
    assert!(queue.take().unwrap().is_none());
}

#[test]
fn expiration_wipes_queued_and_delivered_paths_separately() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("private-1.vell");
    let second = dir.path().join("private-2.vell");
    let queue = Opens::default();
    for path in [&first, &second] {
        fs::write(path, b"file").unwrap();
        queue.record(Ok(path.clone()));
    }
    queue.0.lock().unwrap().entries[0].expires = Instant::now();
    assert_eq!(queue.take().unwrap().as_deref(), second.to_str());
    assert_eq!(queue.take().unwrap_err(), EXPIRED);
    assert!(queue.claim(&first).is_none());
    queue.0.lock().unwrap().entries[0].expires = Instant::now();
    assert!(queue.claim(&second).is_none());
    assert!(queue.0.lock().unwrap().entries.is_empty());
}

#[test]
fn invalid_requests_never_disclose_paths_or_issue_tickets() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("private.vell");
    fs::create_dir(&folder).unwrap();
    let file = dir.path().join("private.pdf");
    fs::write(&file, b"data").unwrap();
    let hard_link = dir.path().join("hard.vell");
    fs::hard_link(&file, &hard_link).unwrap();
    let mut invalid = vec![
        folder,
        file,
        hard_link,
        dir.path().join("missing.vell"),
        dir.path().join("private.vell/../private.vell"),
    ];
    #[cfg(unix)]
    {
        let link = dir.path().join("private-link.vell");
        let original = dir.path().join("original.vell");
        fs::write(&original, b"data").unwrap();
        std::os::unix::fs::symlink(&original, &link).unwrap();
        invalid.push(link);
        let linked_dir = dir.path().join("linked");
        std::os::unix::fs::symlink(dir.path(), &linked_dir).unwrap();
        invalid.push(linked_dir.join("original.vell"));
    }
    #[cfg(windows)]
    invalid.extend([
        PathBuf::from(r"\\server\share\private.vell"),
        PathBuf::from(r"C:\x:s.vell"),
    ]);
    let queue = Opens::default();
    for path in invalid {
        queue.record(Ok(path.clone()));
        assert!([FAILED, INVALID].contains(&queue.take().unwrap_err().as_str()));
        assert!(queue.take().unwrap().is_none());
        assert!(queue.claim(&path).is_none());
    }
}
