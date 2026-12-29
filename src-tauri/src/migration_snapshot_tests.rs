use super::*;

async fn set_snapshot(path: &Path, n: u8, snapshot: &str) {
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(path))
        .await
        .unwrap();
    sqlx::query("UPDATE experiment_attachments SET snapshot_id = ? WHERE id = ?")
        .bind(snapshot)
        .bind(id(n))
        .execute(&mut db)
        .await
        .unwrap();
    db.close().await.unwrap();
}

#[tokio::test]
async fn snapshot_owner_is_checked_before_reading_and_again_before_commit() {
    let (dir, path) = library().await;
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::raw_sql(
        "ALTER TABLE experiment_attachments ADD COLUMN snapshot_id TEXT;
         CREATE TABLE experiment_snapshots(id TEXT PRIMARY KEY,experiment_id TEXT,title TEXT);
         INSERT INTO experiment_snapshots VALUES('s1','a','第一轮'),('s2','a','第二轮'),('s3',NULL,'未知');",
    )
    .execute(&mut db)
    .await
    .unwrap();
    sqlx::query("UPDATE experiment_attachments SET experiment_id = 'a' WHERE id = ?")
        .bind(id(3))
        .execute(&mut db)
        .await
        .unwrap();
    db.close().await.unwrap();
    for (n, snapshot) in [
        (1, "s1"),
        (3, "s2"),
        (4, "s1"),
        (5, "s1"),
        (6, "gone"),
        (7, "s3"),
    ] {
        set_snapshot(&path, n, snapshot).await;
    }
    let before = fs::read(&path).await.unwrap();
    let count_only = inspect(&path, false, false, None).await.unwrap();
    assert!(!count_only.rows.contains_key(ATTACHMENTS));
    let preview = inspect(&path, false, true, None).await.unwrap();
    let rows = &preview.rows[ATTACHMENTS];
    assert_eq!(rows[0]["snapshot_id"], "s1");
    assert_eq!(rows[1]["snapshot_id"], ""); // NULL remains a parent-run attachment.
    assert_eq!(rows[1]["attachmentKind"], "pdf");
    assert_eq!(rows[2]["snapshot_id"], "s2");
    assert_eq!(rows[0]["attachmentId"], rows[2]["attachmentId"]);
    for (row, issue) in rows[3..7].iter().zip([
        "snapshotMismatch",
        "orphan",
        "missingSnapshot",
        "snapshotMismatch",
    ]) {
        assert_eq!(row["attachmentIssue"], issue);
        assert!(!row.contains_key("attachmentId"));
        assert!(!row.contains_key("file_path"));
    }
    assert_eq!(fs::read(&path).await.unwrap(), before);

    let store = Storage::open(&dir.path().join("target.sqlite"))
        .await
        .unwrap();
    let payload = r#"{"projects":[{"id":"copy"}]}"#;
    let count = || sqlx::query_scalar::<_, i64>("SELECT count(*) FROM pdf").fetch_one(&store.db);
    // The bytes still match, but changing just the owning snapshot invalidates the preview.
    set_snapshot(&path, 1, "s2").await;
    assert_eq!(
        apply(&store, &path, false, true, &preview.token, 0, payload)
            .await
            .unwrap_err(),
        CHANGED
    );
    assert_eq!(count().await.unwrap(), 0);
    let current = inspect(&path, false, true, None).await.unwrap();
    apply(&store, &path, false, true, &current.token, 0, payload)
        .await
        .unwrap();
    // A PDF plus one shared PNG. The mismatched snapshot's valid JPEG was skipped.
    assert_eq!(count().await.unwrap(), 2);
}
