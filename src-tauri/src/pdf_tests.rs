use super::*;

fn granted(path: &Path) -> Option<PathBuf> {
    path.canonicalize().ok()
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn rejects_a_parent_replaced_between_authorization_and_open() {
    use std::{fs, os::unix::fs::symlink};
    let dir = tempfile::tempdir().unwrap();
    let selected = dir.path().join("selected");
    let other = dir.path().join("other");
    for folder in [&selected, &other] {
        fs::create_dir(folder).unwrap();
        fs::write(folder.join("article.pdf"), SAMPLE).unwrap();
    }
    let result = selected_bytes(&selected.join("article.pdf"), |file| {
        let target = granted(file)?;
        fs::rename(&selected, dir.path().join("previous")).unwrap();
        symlink(&other, &selected).unwrap();
        Some(target)
    })
    .await;
    assert_eq!(result.unwrap_err(), RESELECT);
}

const SAMPLE: &[u8] = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Root 1 0 R /Size 1 >>\nstartxref\n45\n%%EOF\n";

#[tokio::test]
async fn duplicate_imports_share_bytes_across_projects_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("vell.sqlite");
    let store = Storage::open(&db).await.unwrap();
    let p = dir.path().join("第 1 篇.PDF");
    std::fs::write(&p, SAMPLE).unwrap();
    let meta = store.import_selected(&p, None, granted).await.unwrap();
    assert_eq!(meta.name, "第 1 篇.PDF");
    assert_eq!(meta.size, SAMPLE.len());
    assert_eq!(meta.id.len(), 64);
    let id = store.put_pdf(SAMPLE.into(), Some(&meta.id)).await.unwrap();
    assert_eq!(id, meta.id);
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pdf")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(count, 1);
    store.db.close().await;
    std::fs::write(p, b"new file").unwrap();
    let storage = Storage::open(&db).await.unwrap();
    assert_eq!(storage.get_pdf(&id).await.unwrap(), SAMPLE);
}

#[tokio::test]
async fn unselected_non_pdf_and_large_files_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::open(&dir.path().join("vell.sqlite"))
        .await
        .unwrap();
    let path = dir.path().join("paper.pdf");
    std::fs::write(&path, SAMPLE).unwrap();
    assert!(store.import_selected(&path, None, |_| None).await.is_err());
    assert!(store
        .import_selected(Path::new("paper.pdf"), None, granted)
        .await
        .is_err());
    std::fs::write(&path, b"This is text, not a PDF.").unwrap();
    assert!(store.import_selected(&path, None, granted).await.is_err());
    assert!(store
        .put_pdf(b"%PDF-1.7 truncated".to_vec(), None)
        .await
        .is_err());
    std::fs::File::create(&path)
        .unwrap()
        .set_len(MAX_SIZE + 1)
        .unwrap();
    assert_eq!(
        store
            .import_selected(&path, None, granted)
            .await
            .unwrap_err(),
        TOO_LARGE
    );
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pdf")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[tokio::test]
async fn detects_wrong_ids_and_repairs_corruption_only_by_reimport() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::open(&dir.path().join("vell.sqlite"))
        .await
        .unwrap();
    for invalid in [
        "../../pdf",
        "",
        &"A".repeat(64),
        &"g".repeat(64),
        &"a".repeat(63),
    ] {
        assert!(check_id(invalid).is_err());
        assert!(store.get_pdf(invalid).await.is_err());
    }
    let fake_id = "a".repeat(64);
    assert_eq!(
        store
            .put_pdf(SAMPLE.to_vec(), Some(&fake_id))
            .await
            .unwrap_err(),
        INTEGRITY_ERROR
    );
    assert!(store.get_pdf(&fake_id).await.is_err());
    let id = store.put_pdf(SAMPLE.into(), None).await.unwrap();
    sqlx::query("UPDATE pdf SET bytes = ? WHERE id = ?")
        .bind(b"damaged".as_slice())
        .bind(&id)
        .execute(&store.db)
        .await
        .unwrap();
    assert_eq!(store.get_pdf(&id).await.unwrap_err(), INTEGRITY_ERROR);
    store.put_pdf(SAMPLE.into(), Some(&id)).await.unwrap();
    assert_eq!(store.get_pdf(&id).await.unwrap(), SAMPLE);
}
