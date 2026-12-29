use super::*;
use crate::pdf::checked_digest;
use serde_json::json;
pub(super) const PDF: &[u8] = b"%PDF-1.7\n1 0 obj <<>> endobj\nstartxref\n9\n%%EOF";

pub(super) async fn seed_pdf(store: &Storage) -> serde_json::Value {
    let id = checked_digest(PDF).unwrap();
    store.folders.store_media(&id, PDF.to_vec()).await.unwrap();
    json!({"id":id,"size":PDF.len()})
}

async fn fixture() -> (tempfile::TempDir, PathBuf, String) {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::open(&dir.path().join("source.db")).await.unwrap();
    let entry = seed_pdf(&store).await;
    let raw =
        json!({"version":1,"projects":[{"papers":[entry]},{"papers":[entry]}],"files":[entry]})
            .to_string();
    let path = dir.path().join("备份.vell");
    write_file(&store, &raw, &path).await.unwrap();
    store.db.close().await;
    (dir, path, raw)
}

#[tokio::test]
async fn roundtrip_preserves_shared_pdf_and_protects_existing_files() {
    let (dir, path, raw) = fixture().await;
    let store = Storage::open(&dir.path().join("target.db")).await.unwrap();
    assert!(write_file(&store, &raw, &path).await.is_err());
    assert_eq!(scan(&path, None, None).await.unwrap(), raw);
    assert_eq!(
        fs::metadata(&path).await.unwrap().len() as usize,
        43 + raw.len() + PDF.len()
    );
    let mut tx = crate::storage::folders::Batch::new().unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    scan(&path, Some(&token), Some(&mut tx)).await.unwrap();
    assert_eq!(commit(&store, tx, 0, &raw).await.unwrap(), 1);
    let bytes = store
        .folders
        .read_media(&checked_digest(PDF).unwrap())
        .await
        .unwrap();
    assert_eq!(bytes, PDF);
    let workspace: String = store.load().await.unwrap().data.unwrap();
    assert_eq!(workspace, raw);
}

#[tokio::test]
async fn stale_revision_or_bad_archive_never_commits_bytes() {
    let (dir, path, raw) = fixture().await;
    let store = Storage::open(&dir.path().join("target.db")).await.unwrap();
    let mut tx = crate::storage::folders::Batch::new().unwrap();
    scan(&path, None, Some(&mut tx)).await.unwrap();
    assert_eq!(
        commit(&store, tx, 3, &raw).await.unwrap_err(),
        "workspace_conflict"
    );
    assert!(scan(&path, Some("old"), None).await.is_err());
    let bytes = fs::read(&path).await.unwrap();
    for i in [0, 8, 20, 47, bytes.len() - 1] {
        let mut damaged = bytes.clone();
        damaged[i] ^= 1;
        fs::write(&path, damaged).await.unwrap();
        assert!(scan(&path, None, None).await.is_err());
    }
    for damaged in [
        &bytes[..bytes.len() - 2],
        &[bytes.as_slice(), b"extra"].concat(),
    ] {
        fs::write(&path, damaged).await.unwrap();
        assert!(scan(&path, None, None).await.is_err());
    }
    let count: i64 = store.folders.stored_ids().await.len() as i64;
    assert_eq!(count, 0);
    let missing = dir.path().join("partial.vell");
    assert!(write_file(&store, &raw, &missing).await.is_err());
    assert!(!missing.exists());
}

#[test]
fn requires_exactly_the_referenced_files() {
    let item = json!({"id":"a".repeat(64),"size":128});
    for files in [
        json!([]),
        json!([item, item]),
        json!([{"id":"a".repeat(64),"size":127}]),
    ] {
        let raw = json!({"version":1,"projects":[{"papers":[item]}],"files":files}).to_string();
        assert!(entries(&raw).is_err());
    }
}

#[test]
fn submitted_pdf_only_is_accounted_for_and_shared_by_rounds() {
    let id = checked_digest(PDF).unwrap();
    let entry = json!({"id":id,"size":PDF.len()});
    let paper = json!({"submittedPdf":entry});
    let project = json!({"papers":[],"submissions":[paper,paper,{}]});
    let mut raw = json!({"version":1,"projects":[project],"files":[entry]});
    assert_eq!(entries(&raw.to_string()).unwrap().len(), 1);
    raw["files"] = json!([]);
    assert!(entries(&raw.to_string()).is_err());
}

#[test]
fn removed_papers_share_one_file_across_projects_and_submissions_but_cannot_disagree() {
    let file = json!({"id": checked_digest(PDF).unwrap(), "size": PDF.len()});
    let mut raw = json!({
        "version": 1,
        "projects": [
            {"papers": [file], "submissions": [{"submittedPdf": file}]},
            {"papers": [], "removedPapers": [{"paper": file, "removed": 123}]}
        ],
        "files": [file]
    });
    assert_eq!(entries(&raw.to_string()).unwrap().len(), 1);
    raw["projects"][1]["removedPapers"][0]["paper"]["size"] = json!(PDF.len() + 1);
    assert!(entries(&raw.to_string()).is_err());
    raw["projects"][1]["removedPapers"] = json!([{"removed": 123}]);
    assert!(entries(&raw.to_string()).is_err());
    raw["projects"][1]["removedPapers"] = json!([]);
    assert_eq!(entries(&raw.to_string()).unwrap().len(), 1);
}

#[tokio::test]
async fn removed_only_pdf_survives_local_backup_restore() {
    let dir = tempfile::tempdir().unwrap();
    let source = Storage::open(&dir.path().join("source.db")).await.unwrap();
    let file = seed_pdf(&source).await;
    let removed = json!({"paper":file, "removed":123, "position":4});
    let mut manifest = json!({
        "version": 1,
        "projects": [
            {"papers": [], "removedPapers": [removed]},
            {"papers": [], "removedPapers": [removed]}
        ],
        "files": [file]
    });
    let raw = manifest.to_string();
    let path = dir.path().join("removed.vell");
    write_file(&source, &raw, &path).await.unwrap();
    assert_eq!(
        fs::metadata(&path).await.unwrap().len() as usize,
        43 + raw.len() + PDF.len()
    );
    let preview = scan(&path, None, None).await.unwrap();
    assert_eq!(preview, raw);
    let token = format!("{:x}", Sha256::digest(preview.as_bytes()));
    let target = Storage::open(&dir.path().join("restored.db"))
        .await
        .unwrap();
    let mut tx = crate::storage::folders::Batch::new().unwrap();
    scan(&path, Some(&token), Some(&mut tx)).await.unwrap();
    commit(&target, tx, 0, &preview).await.unwrap();
    assert_eq!(target.folders.stored_ids().await.len(), 1);
    assert_eq!(
        target
            .folders
            .read_media(&checked_digest(PDF).unwrap())
            .await
            .unwrap(),
        PDF
    );
    for invalid in [json!([]), json!([file, file])] {
        manifest["files"] = invalid;
        assert!(entries(&manifest.to_string()).is_err());
    }
}

#[test]
fn manuscript_title_cannot_choose_a_path_or_change_the_archive_extension() {
    assert_eq!(writer::archive_name(false, Some("标题")), "Vell.vell");
    assert_eq!(
        writer::archive_name(true, Some("交流稿")),
        "Vell-交流稿.vell"
    );
    for bad in [
        r"..\foo",
        "/tmp/test",
        "C:foo",
        "  ",
        "x\u{202e}exe",
        &"字".repeat(51),
    ] {
        assert_eq!(writer::archive_name(true, Some(bad)), "Vell-文稿.vell");
    }
}

#[tokio::test]
async fn schema_one_restore_publishes_real_project_files_and_exports_from_those_files() {
    let (_source, path, raw) = fixture().await;
    let target = tempfile::tempdir().unwrap();
    let db = Storage::open(&target.path().join("vell.sqlite3"))
        .await
        .unwrap();
    let hash = checked_digest(PDF).unwrap();
    let data = json!({"schema":1,"active":"copy","projects":[
        {"id":"copy","name":"论文","papers":[{"id":hash,"size":PDF.len(),"title":"论文"}],
         "notes":[{"id":"n","text":"校对"}]}
    ]});
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    restore_file(&db, &path, &token, 0, &data.to_string(), None)
        .await
        .unwrap();
    let current: serde_json::Value =
        serde_json::from_str(&db.load().await.unwrap().data.unwrap()).unwrap();
    assert_eq!(current, data);
    let dir = std::fs::read_dir(target.path().join("Projects"))
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .find(|p| p.join("Project.json").exists())
        .unwrap();
    let original = std::fs::read_dir(dir.join("Papers"))
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|e| e == "pdf"))
        .unwrap();
    assert_eq!(std::fs::read(&original).unwrap(), PDF);
    let out = target.path().join("copy.vell");
    write_file(&db, &raw, &out).await.unwrap();
    assert_eq!(fs::read(out).await.unwrap(), fs::read(path).await.unwrap());
    std::fs::remove_file(original).unwrap();
    assert!(write_file(&db, &raw, &target.path().join("missing.vell"))
        .await
        .is_err());
}
