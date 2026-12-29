use super::{attachment_tests::seed_image, tests::seed_pdf, *};
use crate::pdf::checked_digest;
use serde_json::{json, Value};
use std::collections::BTreeSet;

async fn extra_pdf(db: &Storage, name: &str) -> Value {
    let bytes = format!("%PDF-1.7\n% {name}\nstartxref\n9\n%%EOF").into_bytes();
    let id = checked_digest(&bytes).unwrap();
    sqlx::query("INSERT INTO pdf(id,bytes) VALUES(?,?)")
        .bind(&id)
        .bind(&bytes)
        .execute(&db.db)
        .await
        .unwrap();
    json!({"id": id, "size":bytes.len()})
}

struct Fixture {
    _dir: tempfile::TempDir,
    path: PathBuf,
    token: String,
    manifest: Value,
}

async fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("origin.db")).await.unwrap();
    let shared = seed_pdf(&db).await;
    let submitted = extra_pdf(&db, "B only").await;
    let other = extra_pdf(&db, "A only").await;
    let (image, file, _) = seed_image(&db).await;
    let manifest = json!({
        "version":2,
        "projects":[
            {"id":"A", "papers":[shared,other]},
            {"id":"B", "papers":[], "removedPapers":[{"paper":shared}],
             "drafts":[{"versions":[{"blocks":[{"image":image}]}]}],
             "submissions":[{"submittedPdf":submitted, "snapshot":{"blocks":[{"image":image}]}}]},
            {"id":"C", "papers":[], "codeSnapshots":[{"name":"C only"}]}
        ],
        "files":[shared,other,submitted,file]
    });
    let path = dir.path().join("selection.vell");
    write_file(&db, &manifest.to_string(), &path).await.unwrap();
    let raw = scan(&path, None, None).await.unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    Fixture {
        _dir: dir,
        path,
        token,
        manifest,
    }
}

async fn stored(db: &Storage) -> BTreeSet<String> {
    sqlx::query_scalar::<_, String>("SELECT id FROM pdf")
        .fetch_all(&db.db)
        .await
        .unwrap()
        .into_iter()
        .collect()
}

#[tokio::test]
async fn only_the_selected_projects_originals_reach_sqlite() {
    let f = fixture().await;
    for (indices, entries) in [
        (Some(vec![0]), vec![0, 1]),
        (Some(vec![1]), vec![0, 2, 3]),
        (Some(vec![2]), vec![]),
        (Some(vec![0, 1]), vec![0, 1, 2, 3]),
        (None, vec![0, 1, 2, 3]),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let db = Storage::open(&dir.path().join("destination.db"))
            .await
            .unwrap();
        let local = extra_pdf(&db, "local").await;
        let projects = indices
            .clone()
            .unwrap_or_else(|| vec![0, 1, 2])
            .into_iter()
            .map(|index| f.manifest["projects"][index].clone())
            .collect::<Vec<_>>();
        let data = json!({"projects":projects}).to_string();
        let result = restore_file(&db, &f.path, &f.token, 0, &data, indices.as_deref())
            .await
            .unwrap();
        assert_eq!(result, 1);
        let expected = entries
            .into_iter()
            .map(|i: usize| f.manifest["files"][i]["id"].as_str().unwrap().to_owned())
            .chain([local["id"].as_str().unwrap().to_owned()])
            .collect::<BTreeSet<_>>();
        assert_eq!(stored(&db).await, expected);
        let saved: String = sqlx::query_scalar("SELECT data FROM workspace")
            .fetch_one(&db.db)
            .await
            .unwrap();
        assert_eq!(saved, data);
    }
}

#[tokio::test]
async fn invalid_selections_concurrent_edits_and_unselected_damage_abort_the_entire_restore() {
    let f = fixture().await;
    let db = Storage::open(&f._dir.path().join("rollback.db"))
        .await
        .unwrap();
    for bad in [vec![], vec![0, 0], vec![1, 3]] {
        assert!(restore_file(&db, &f.path, &f.token, 0, "{}", Some(&bad))
            .await
            .is_err());
    }
    assert_eq!(
        restore_file(&db, &f.path, "older", 0, "{}", Some(&[0]))
            .await
            .unwrap_err(),
        CHANGED
    );
    assert_eq!(
        restore_file(&db, &f.path, &f.token, 3, "{}", Some(&[0]))
            .await
            .unwrap_err(),
        "workspace_conflict"
    );
    // The final PNG belongs only to B. A's PDFs have already been staged by
    // the time this error is discovered, and both must be rolled back.
    let mut damaged = fs::read(&f.path).await.unwrap();
    *damaged.last_mut().unwrap() ^= 1;
    fs::write(&f.path, damaged).await.unwrap();
    assert!(restore_file(&db, &f.path, &f.token, 0, "{}", Some(&[0]))
        .await
        .is_err());
    assert!(stored(&db).await.is_empty());
    let version: i64 = sqlx::query_scalar("SELECT revision FROM workspace")
        .fetch_one(&db.db)
        .await
        .unwrap();
    assert_eq!(version, 0);
}

#[test]
fn omitted_projects_cannot_supply_an_otherwise_unreferenced_undo_image() {
    let id = "a".repeat(64);
    let file = json!({"id":id,"kind":"png","size":42});
    let image = json!({"id":id,"kind":"png","name":"图.png","size":42});
    let raw = json!({"version":2,"files":[file],"projects":[
        {"papers":[],"drafts":[{"lastInsert":{"replaced":{"image":image}}}]},
        {"papers":[],"runs":[{"attachments":[image]}]}
    ]})
    .to_string();
    assert!(manifest::plan(&raw, None).is_ok());
    assert!(manifest::plan(&raw, Some(&[0])).is_err());
    assert!(manifest::plan(&raw, Some(&[1])).is_ok());
}
