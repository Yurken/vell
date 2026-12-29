use super::tests::{seed_pdf, PDF};
use super::*;
use serde_json::{json, Value};

async fn assert_byte_roundtrip(path: &Path) {
    let dir = tempfile::tempdir().unwrap();
    let target = Storage::open(&dir.path().join("target.db")).await.unwrap();
    let raw = scan(path, None, None).await.unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    let mut tx = target.db.begin().await.unwrap();
    scan(path, Some(&token), Some(&mut tx)).await.unwrap();
    assert_eq!(commit(tx, 0, &raw).await.unwrap(), 1);
    let restored = dir.path().join("restored.vell");
    write_file(&target, &raw, &restored).await.unwrap();
    assert!(fs::read(path).await.unwrap() == fs::read(&restored).await.unwrap());
}

pub(super) async fn seed_image(storage: &Storage) -> (Value, Value, Vec<u8>) {
    let png = attachment::tests::sample();
    let id = format!("{:x}", Sha256::digest(&png));
    let image = json!({"id":id,"size":png.len(),"kind":"png","name":"观察结果.png"});
    let file = json!({"id":id,"size":png.len(),"kind":"png"});
    let mut conn = storage.db.acquire().await.unwrap();
    attachment::put_verified(&mut conn, &id, png.clone())
        .await
        .unwrap();
    (image, file, png)
}

#[tokio::test]
async fn repeated_papers_and_images_across_projects_survive_once_and_roundtrip_byte_for_byte() {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("source.db")).await.unwrap();
    let pdf = seed_pdf(&db).await;
    let (image, file, png) = seed_image(&db).await;
    let attachment = json!({"id":pdf["id"],"size":pdf["size"],"kind":"pdf","name":"方法.pdf"});
    let raw = json!({
        "version":2, "files":[pdf,file],
        "projects":[
            {"papers":[pdf], "runs":[{"attachments":[attachment,image]}]},
            {"papers":[], "removedPapers":[{"paper":pdf}],
             "drafts":[{"blocks":[{"image":image}], "versions":[{"blocks":[{"image":image}]}]}],
             "submissions":[{"submittedPdf":pdf,"snapshot":{"blocks":[{"image":image}]}}]}
        ]
    })
    .to_string();
    let path = dir.path().join("mix.vell");
    write_file(&db, &raw, &path).await.unwrap();
    let data = fs::read(&path).await.unwrap();
    assert!(data.starts_with(b"VELL01\n"));
    assert_eq!(&data[43 + raw.len()..], &[PDF, png.as_slice()].concat());
    assert_byte_roundtrip(&path).await;
}

#[test]
fn attachments_in_any_approved_position_are_required_even_without_an_experiment() {
    let bytes = attachment::tests::sample();
    let file = json!({"id":format!("{:x}",Sha256::digest(&bytes)),"kind":"png","size":bytes.len()});
    let mut image = file.clone();
    image["name"] = json!("图.png");
    let block = json!({"image":image});
    for project in [
        json!({"papers":[],"runs":[{"attachments":[image]}]}),
        json!({"papers":[],"drafts":[{"blocks":[block]}]}),
        json!({"papers":[],"drafts":[{"versions":[{"blocks":[block]}]}]}),
        json!({"papers":[],"submissions":[{"snapshot":{"blocks":[block]}}]}),
    ] {
        let mut raw = json!({"version":2,"projects":[project],"files":[file]});
        assert!(entries(&raw.to_string()).is_ok());
        raw["version"] = json!(1);
        assert!(entries(&raw.to_string()).is_err());
        raw["version"] = json!(2);
        for files in [
            json!([]),
            json!([file, file]),
            json!([{"id":file["id"],"size":file["size"]}]),
        ] {
            raw["files"] = files;
            assert!(entries(&raw.to_string()).is_err());
        }
    }
    let empty =
        json!({"version":2,"projects":[{"papers":[],"runs":[{"attachments":[]}]}],"files":[]});
    assert!(entries(&empty.to_string()).is_err());
}

#[test]
fn invalid_or_unreferenced_files_and_edit_history_cannot_authorize_export() {
    let id = "b".repeat(64);
    let file = json!({"id":id,"size":90,"kind":"png"});
    let pdf = json!({"id":id,"size":90});
    let doc = json!({"id":id,"size":90,"kind":"pdf","name":"a.pdf"});
    let image = json!({"id":id,"size":90,"kind":"png","name":"a.png"});
    let attach = |value: &Value| json!({"papers":[],"runs":[{"attachments":[value]}]});
    let valid = |project: Value, file: &Value| {
        entries(&json!({"version":2,"projects":[project],"files":[file]}).to_string()).is_ok()
    };
    assert!(valid(attach(&doc), &pdf));
    assert!(!valid(attach(&doc), &doc));
    assert!(!valid(attach(&image), &pdf));
    assert!(!valid(
        json!({"papers":[pdf],"runs":[{"attachments":[image]}]}),
        &file
    ));
    assert!(!valid(
        json!({"papers":[file],"runs":[{"attachments":[image]}]}),
        &file
    ));
    assert!(!valid(
        json!({"papers":[],"drafts":[{"blocks":[{"image":doc}]}]}),
        &pdf
    ));
    assert!(!valid(
        json!({"papers":[],"runs":[{"attachments":[image,image]}]}),
        &file
    ));
    for name in [
        json!("  "),
        json!("a\nb"),
        json!("../a"),
        json!(r"C:\a"),
        json!(null),
    ] {
        let mut sample = image.clone();
        sample["name"] = name;
        assert!(!valid(attach(&sample), &file));
    }
    for invalid in [
        json!({"kind":"jpg","id":id,"size":90}),
        json!({"kind":"png","id":id.to_uppercase(),"size":90}),
        json!({"kind":"png","id":id,"size":attachment::MAX_PNG+1}),
        json!({"kind":"png","id":id,"size":0}),
    ] {
        let mut reference = invalid.clone();
        reference["name"] = json!("a.png");
        assert!(!valid(attach(&reference), &invalid));
    }
    let mut conflict = image.clone();
    conflict["size"] = json!(93);
    assert!(!valid(
        json!({"papers":[],"runs":[{"attachments":[image]},{"attachments":[conflict]}]}),
        &file
    ));
    for draft in [
        json!({"lastInsert":{"replaced":{"image":image}}}),
        json!({"lastRewrite":{"before":{"image":image}}}),
        json!({"lastRewrite":{"after":{"image":image}}}),
    ] {
        let mut project = json!({"papers":[],"drafts":[draft]});
        assert!(!valid(project.clone(), &file));
        project["runs"] = json!([{"attachments":[image]}]);
        assert!(valid(project, &file));
    }
}

#[tokio::test]
async fn corrupted_image_or_workspace_conflict_rolls_back_all_files() {
    let dir = tempfile::tempdir().unwrap();
    let source = Storage::open(&dir.path().join("source.db")).await.unwrap();
    let target = Storage::open(&dir.path().join("target.db")).await.unwrap();
    let pdf = seed_pdf(&source).await;
    let (image, file, _) = seed_image(&source).await;
    let raw = json!({"version":2, "files":[pdf,file],
        "projects":[{"papers":[pdf],"runs":[{"attachments":[image]}]}]})
    .to_string();
    let path = dir.path().join("mix.vell");
    write_file(&source, &raw, &path).await.unwrap();
    let token = format!("{:x}", Sha256::digest(raw.as_bytes()));
    let mut tx = target.db.begin().await.unwrap();
    scan(&path, Some(&token), Some(&mut tx)).await.unwrap();
    assert_eq!(commit(tx, 8, &raw).await.unwrap_err(), "workspace_conflict");
    let mut bytes = fs::read(&path).await.unwrap();
    *bytes.last_mut().unwrap() ^= 1;
    fs::write(&path, bytes).await.unwrap();
    let mut tx = target.db.begin().await.unwrap();
    assert!(scan(&path, Some(&token), Some(&mut tx)).await.is_err());
    tx.rollback().await.unwrap();
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM pdf")
        .fetch_one(&target.db)
        .await
        .unwrap();
    assert_eq!(count, 0);
    let revision: i64 = sqlx::query_scalar("SELECT revision FROM workspace")
        .fetch_one(&target.db)
        .await
        .unwrap();
    assert_eq!(revision, 0);

    // A matching digest cannot turn mislabeled bytes into a valid PNG.
    let mut disguised = image;
    disguised["id"] = pdf["id"].clone();
    disguised["size"] = pdf["size"].clone();
    let raw = json!({"version":2,"projects":[{"papers":[],"runs":[{"attachments":[disguised]}]}],
        "files":[{"kind":"png","id":pdf["id"],"size":pdf["size"]}]})
    .to_string();
    let missing = dir.path().join("invalid.vell");
    assert!(write_file(&source, &raw, &missing).await.is_err());
    assert!(!missing.exists());
}

#[tokio::test]
async fn manuscript_embeds_only_verified_crops_without_storing_them_or_falling_back_to_originals() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("manuscript.db"))
        .await
        .unwrap();
    let png = attachment::tests::sample();
    let id = format!("{:x}", Sha256::digest(&png));
    let file = json!({"id":id,"size":png.len(),"kind":"png"});
    let mut image = file.clone();
    image["name"] = json!("figure-1.png");
    let block = json!({"figure":true,"embedded":true,"image":image});
    let path = dir.path().join("draft.vell");
    let raw=json!({"version":2,"files":[file],"projects":[{"papers":[],"drafts":[{"blocks":[block,block]}]}]}).to_string();
    let figures = writer::Figures::from([(id.clone(), STANDARD.encode(&png))]);
    let save = |figures| writer::write_archive(&db, &raw, &path, Some(figures));
    assert!(save(writer::Figures::new()).await.is_err());
    let mut extra = figures.clone();
    extra.insert("unrelated".into(), STANDARD.encode(&png));
    assert!(save(extra).await.is_err());
    assert!(save(writer::Figures::from([(
        id.clone(),
        STANDARD.encode(vec![0; png.len()])
    )]))
    .await
    .is_err());
    assert!(!path.exists());
    save(figures.clone()).await.unwrap();
    assert_eq!(
        &fs::read(&path).await.unwrap()[43 + raw.len()..],
        png.as_slice()
    );
    assert_byte_roundtrip(&path).await;
    let stored: i64 = sqlx::query_scalar("SELECT count(*) FROM pdf")
        .fetch_one(&db.db)
        .await
        .unwrap();
    assert_eq!(stored, 0);
    let full = seed_pdf(&db).await;
    let raw_with_pdf=json!({"version":2,"files":[full,file],"projects":[{"papers":[full],"drafts":[{"blocks":[block]}]}]}).to_string();
    let second = dir.path().join("with-source.vell");
    writer::write_archive(&db, &raw_with_pdf, &second, Some(figures))
        .await
        .unwrap();
    assert_byte_roundtrip(&second).await;
}
