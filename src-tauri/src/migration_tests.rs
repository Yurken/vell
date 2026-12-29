use super::*;
use crate::pdf::checked_digest;
use sqlx::{sqlite::SqliteConnectOptions, Connection, SqliteConnection};
use tokio::fs;
const PDF: &[u8] = b"%PDF-1.6\n1 0 obj <<>> endobj\nstartxref\n9\n%%EOF";

#[path = "migration_attachment_tests.rs"]
mod attachments;
#[path = "migration_library_tests.rs"]
mod library;
#[path = "migration_review_tests.rs"]
mod reviews;

async fn fixture(standalone: bool) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(if standalone {
        "xiaoyan.db"
    } else {
        "research_copilot.db"
    });
    let mut db = SqliteConnection::connect_with(
        &SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true),
    )
    .await
    .unwrap();
    let schema = if standalone {
        "app_settings"
    } else {
        "settings"
    };
    sqlx::raw_sql(&format!(
        "CREATE TABLE {schema}(key TEXT PRIMARY KEY,value TEXT);
         INSERT INTO {schema} VALUES('apiKey','do-not-copy');
         CREATE TABLE papers(id TEXT PRIMARY KEY,title TEXT,file_path TEXT);
         INSERT INTO papers VALUES('p','文献','papers/测试.pdf'),('q','外部','../private.pdf'),('u','丢失','papers/absent.pdf');
         CREATE TABLE paper_notes(id TEXT PRIMARY KEY,paper_id TEXT,page INTEGER,content TEXT,highlight_positions TEXT);
         INSERT INTO paper_notes VALUES('n','p',3,'批注','[0.25]');
         CREATE TABLE writing_drafts(id TEXT PRIMARY KEY,project_name TEXT,main_tex TEXT);
         INSERT INTO writing_drafts VALUES('d','文稿','正文');
         CREATE TABLE writing_versions(id TEXT PRIMARY KEY,draft_id TEXT,main_tex TEXT);
         INSERT INTO writing_versions VALUES ('v','d','版本');
         CREATE TABLE experiment_attachments(id TEXT,file_path TEXT);
         INSERT INTO experiment_attachments VALUES('a','private.pdf');"))
         .execute(&mut db).await.unwrap();
    db.close().await.unwrap();
    fs::create_dir(dir.path().join("papers")).await.unwrap();
    fs::write(dir.path().join("papers/测试.pdf"), PDF)
        .await
        .unwrap();
    (dir, path)
}

#[tokio::test]
async fn two_editions_are_read_only_and_never_include_credentials_or_paths() {
    for standalone in [false, true] {
        let (_dir, path) = fixture(standalone).await;
        let before = fs::read(&path).await.unwrap();
        let metadata_only = inspect(&path, false, false, None).await.unwrap();
        assert_eq!(metadata_only.rows["papers"][0]["issue"], "skipped");
        let data = inspect(&path, true, false, None).await.unwrap();
        assert_eq!(
            data.edition,
            if standalone {
                "com.xiaoyan.desktop"
            } else {
                "com.researchcopilot.desktop"
            }
        );
        assert_eq!(
            data.rows["papers"][0]["pdfId"],
            checked_digest(PDF).unwrap()
        );
        assert_eq!(data.rows["papers"][1]["issue"], "outside");
        assert_eq!(data.rows["papers"][2]["issue"], "missing");
        assert_eq!(data.rows["paper_notes"][0]["highlight_positions"], "[0.25]");
        assert_eq!(data.rows["writing_versions"][0]["draft_id"], "d");
        assert_eq!(data.counts["experiment_attachments"], 1);
        let preview = serde_json::to_string(&data).unwrap();
        assert!(!preview.contains("do-not-copy") && !preview.contains("private.pdf"));
        assert_eq!(fs::read(&path).await.unwrap(), before);
        assert_eq!(
            std::fs::read_dir(path.parent().unwrap()).unwrap().count(),
            2
        );
    }
}
#[tokio::test]
async fn changed_files_and_unmerged_journals_cannot_be_silently_imported() {
    let (dir, path) = fixture(false).await;
    let preview = inspect(&path, true, false, None).await.unwrap();
    fs::write(dir.path().join("papers/测试.pdf"), b"broken")
        .await
        .unwrap();
    let later = inspect(&path, true, false, None).await.unwrap();
    assert_ne!(preview.token, later.token);
    assert_eq!(later.rows["papers"][0]["issue"], "invalid");
    fs::write(dir.path().join("research_copilot.db-wal"), b"pending")
        .await
        .unwrap();
    assert!(inspect(&path, true, false, None).await.is_err());
}
#[cfg(unix)]
#[tokio::test]
async fn refuses_linked_external_pdfs() {
    let (dir, _) = fixture(false).await;
    std::os::unix::fs::symlink(
        dir.path().join("papers/测试.pdf"),
        dir.path().join("papers/link.pdf"),
    )
    .unwrap();
    assert!(managed_pdf(dir.path(), "papers/link.pdf", "p", None)
        .await
        .is_err());
}

#[tokio::test]
async fn relocated_standalone_library_binds_the_upload_hash_and_uses_only_its_uuid_subdirectory() {
    let (dir, path) = fixture(true).await;
    let id = "12345678-1234-1234-1234-1234567890ab";
    let nested = dir.path().join("papers").join(id);
    fs::create_dir(&nested).await.unwrap();
    fs::write(nested.join("copy.pdf"), PDF).await.unwrap();
    let hash = checked_digest(PDF).unwrap();
    let raw = format!(r"\\?\C:\old\papers\{id}\copy.pdf");
    assert!(managed_pdf(dir.path(), &raw, id, None).await.is_err());
    assert!(managed_pdf(dir.path(), &raw, "different", Some(&hash))
        .await
        .is_err());
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::raw_sql("CREATE TABLE xiaoyan_write_audit (entity_id TEXT, action TEXT, entity_type TEXT, detail TEXT,created_at TEXT);
        DELETE FROM papers;").execute(&mut db).await.unwrap();
    sqlx::query("INSERT INTO papers VALUES (?,'Test',?)")
        .bind(id)
        .bind(raw)
        .execute(&mut db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO xiaoyan_write_audit VALUES (?,'paper_upload','paper',?,'2026-01-01')")
        .bind(id)
        .bind(serde_json::json!({"fileSha256":hash,"storedPath":"private"}).to_string())
        .execute(&mut db)
        .await
        .unwrap();
    db.close().await.unwrap();
    let report = inspect(&path, true, false, None).await.unwrap();
    assert_eq!(report.rows["papers"][0]["pdfId"], hash);
    assert!(!serde_json::to_string(&report).unwrap().contains("private"));
    fs::write(nested.join("copy.pdf"), [PDF, b"\n"].concat())
        .await
        .unwrap();
    assert_eq!(
        inspect(&path, true, false, None).await.unwrap().rows["papers"][0]["issue"],
        "mismatch"
    );
}
