use super::*;
use crate::attachment::tests::sample;
use serde_json::json;

#[path = "migration_snapshot_tests.rs"]
mod snapshots;

fn id(n: u8) -> String {
    format!("00000000-0000-4000-9000-{n:012}")
}

fn jpeg() -> Vec<u8> {
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new(&mut bytes)
        .encode(&[9, 10, 11], 1, 1, image::ExtendedColorType::Rgb8)
        .unwrap();
    bytes
}

async fn library() -> (tempfile::TempDir, PathBuf) {
    let (dir, path) = fixture(true).await;
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::raw_sql(
        "CREATE TABLE experiment_records(id TEXT PRIMARY KEY,title TEXT);
         INSERT INTO experiment_records VALUES('a','实验一'),('b','实验二');
         DELETE FROM experiment_attachments;
         ALTER TABLE experiment_attachments ADD COLUMN experiment_id TEXT;
         ALTER TABLE experiment_attachments ADD COLUMN label TEXT;
         ALTER TABLE experiment_attachments ADD COLUMN private TEXT;",
    )
    .execute(&mut db)
    .await
    .unwrap();
    let folder = dir.path().join(ATTACHMENTS);
    fs::create_dir(&folder).await.unwrap();
    for (n, run, ext, bytes) in [
        (1, "a", "png", sample()),
        (2, "a", "pdf", PDF.to_vec()),
        (3, "b", "PNG", sample()),
        (4, "b", "JPG", jpeg()),
        (5, "absent", "png", sample()),
        (6, "a", "gif", vec![]),
        (7, "a", "png", b"broken".to_vec()),
        (8, "a", "png", vec![]),
        (9, "a", "png", sample()),
    ] {
        let name = format!("{}.{ext}", id(n));
        let raw = match n {
            1 => format!(r"\\?\C:\PRIVATE\experiment_attachments\{name}"),
            2 => format!("{ATTACHMENTS}/{name}"),
            9 => format!("/PRIVATE/other/{name}"),
            _ => format!("/PRIVATE/{ATTACHMENTS}/{name}"),
        };
        sqlx::query("INSERT INTO experiment_attachments VALUES(?,?,?,'观察结果','PRIVATE')")
            .bind(id(n))
            .bind(raw)
            .bind(run)
            .execute(&mut db)
            .await
            .unwrap();
        if !bytes.is_empty() {
            fs::write(folder.join(&name), bytes).await.unwrap();
        }
    }
    fs::write(folder.join(format!("{}.png", id(10))), sample())
        .await
        .unwrap();
    db.close().await.unwrap();
    (dir, path)
}

#[test]
fn ipc_defaults_to_count_only_then_allows_only_the_selected_copy() {
    use crate::ipc_tests::call;
    use tauri::{
        async_runtime::block_on,
        test::{mock_builder, mock_context, noop_assets},
        Manager, WebviewWindowBuilder,
    };
    use tauri_plugin_fs::FsExt;
    let (dir, path) = block_on(library());
    let original = std::fs::read(&path).unwrap();
    let store = block_on(Storage::open(&dir.path().join("target.sqlite"))).unwrap();
    let app = mock_builder()
        .manage(store)
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![preview_migration, apply_migration])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let args = json!({"path":path,"pdfs":false,"attachments":true});
    assert!(call(&window, "preview_migration", args.clone()).is_err());
    window.fs_scope().allow_directory(dir.path(), true).unwrap();
    assert!(call(&window, "preview_migration", args.clone()).is_err());
    window.fs_scope().allow_file(&path).unwrap();
    let default = call(
        &window,
        "preview_migration",
        json!({"path":path,"pdfs":false}),
    )
    .unwrap();
    assert_eq!(default["counts"][ATTACHMENTS], 9);
    assert!(default["rows"].get(ATTACHMENTS).is_none());
    let preview = call(&window, "preview_migration", args).unwrap();
    assert_ne!(preview["token"], default["token"]);
    assert!(!preview.to_string().contains("PRIVATE"));
    assert!(!preview.to_string().contains("file_path"));
    let rows = preview["rows"][ATTACHMENTS].as_array().unwrap();
    assert_eq!(rows.len(), 9);
    assert_eq!(
        rows[0],
        json!({
            "id":id(1),"label":"观察结果","experiment_id":"a","attachmentName":format!("{}.png",id(1)),
            "attachmentId":format!("{:x}",Sha256::digest(sample())),"attachmentSize":sample().len().to_string(),"attachmentKind":"png"
        })
    );
    assert_eq!(rows[0]["attachmentId"], rows[2]["attachmentId"]);
    assert_eq!(rows[1]["attachmentId"], checked_digest(PDF).unwrap());
    assert_eq!(rows[1]["attachmentKind"], "pdf");
    assert_eq!(rows[3]["attachmentName"], format!("{}.png", id(4)));
    assert_eq!(rows[3]["attachmentKind"], "png");
    for (row, issue) in
        rows[4..]
            .iter()
            .zip(["orphan", "unsupported", "invalid", "missing", "outside"])
    {
        assert_eq!(row["attachmentIssue"], issue);
        assert!(row.get("attachmentId").is_none());
    }
    let store = app.state::<Storage>();
    let count = || {
        block_on(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM pdf").fetch_one(&store.db))
            .unwrap()
    };
    assert_eq!(count(), 0);
    let runs: Vec<_> = ["a", "b"].into_iter().map(|id| {
        let files: Vec<_> = rows.iter()
            .filter(|row| row["experiment_id"] == id && row.get("attachmentId").is_some())
            .map(|row| json!({
                "id":row["attachmentId"], "kind":row["attachmentKind"], "name":row["attachmentName"],
                "size":row["attachmentSize"].as_str().unwrap().parse::<u64>().unwrap()
            })).collect();
        json!({"id":id, "attachments":files})
    }).collect();
    let workspace = json!({"projects":[{"runs":runs}]}).to_string();
    let mut apply = json!({
        "path":path, "pdfs":false, "token":preview["token"], "data":workspace, "revision":0
    });
    assert_eq!(
        call(&window, "apply_migration", apply.clone()).unwrap_err(),
        json!(CHANGED)
    );
    apply["attachments"] = json!(true);
    assert_eq!(call(&window, "apply_migration", apply).unwrap(), json!(1));
    assert_eq!(count(), 3);
    let bytes: Vec<u8> = block_on(
        sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=?")
            .bind(rows[3]["attachmentId"].as_str().unwrap())
            .fetch_one(&store.db),
    )
    .unwrap();
    assert!(bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert_eq!(rows[3]["attachmentSize"], bytes.len().to_string());
    assert_eq!(std::fs::read(&path).unwrap(), original);
}

#[tokio::test]
async fn changed_attachment_or_workspace_conflict_never_leaves_partial_imports() {
    let (dir, path) = library().await;
    let store = Storage::open(&dir.path().join("target.sqlite"))
        .await
        .unwrap();
    let mut tx = store.db.begin().await.unwrap();
    let old_pdf = [PDF, b" "].concat();
    add_pdf(&mut tx, &checked_digest(&old_pdf).unwrap(), old_pdf.clone())
        .await
        .unwrap();
    let previous = r#"{"projects":[{"id":"existing"}]}"#;
    let merged = r#"{"projects":[{"id":"existing"},{"id":"new"}]}"#;
    commit(tx, 0, previous).await.unwrap();
    let first = inspect(&path, true, true, None).await.unwrap();
    let folder = dir.path().join(ATTACHMENTS);
    let imported = folder.join(format!("{}.pdf", id(2)));
    // Valid content of the same length is not the same preview.
    let mut changed = PDF.to_vec();
    changed[7] = b'7';
    fs::write(&imported, &changed).await.unwrap();
    assert_eq!(
        apply(&store, &path, true, true, &first.token, 1, merged)
            .await
            .unwrap_err(),
        CHANGED
    );
    let second = inspect(&path, true, true, None).await.unwrap();
    fs::write(folder.join(format!("{}.png", id(7))), b"broken again")
        .await
        .unwrap();
    assert_eq!(
        apply(&store, &path, true, true, &second.token, 1, merged)
            .await
            .unwrap_err(),
        CHANGED
    );
    fs::write(imported, PDF).await.unwrap();
    let current = inspect(&path, true, true, None).await.unwrap();
    assert_eq!(
        apply(&store, &path, true, true, &current.token, 0, merged)
            .await
            .unwrap_err(),
        "workspace_conflict"
    );
    let files: Vec<Vec<u8>> = sqlx::query_scalar("SELECT bytes FROM pdf")
        .fetch_all(&store.db)
        .await
        .unwrap();
    assert_eq!(files, [old_pdf]);
    let row: (String, i64) = sqlx::query_as("SELECT data,revision FROM workspace")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(row, (previous.to_string(), 1));
    assert_eq!(
        apply(&store, &path, true, true, &current.token, 1, merged)
            .await
            .unwrap(),
        2
    );
    let files: i64 = sqlx::query_scalar("SELECT count(*) FROM pdf")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(files, 4); // Existing + one common paper/PDF + two unique images.
}
