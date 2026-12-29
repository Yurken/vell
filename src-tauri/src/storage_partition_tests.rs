use super::*;
use serde_json::{json, Value};
fn sample() -> Value {
    let v = json!({"id":"snap","blocks":[{"text":"archived sentence"}]});
    json!({"schema":1,"active":"a","theme":"system","projects":[
      {"id":"a","name":"A","scrolls":{"notes":15},"papers":[{"id":"p","page":5,"scroll":22,"zoom":2,"studies":[{"text":"this is a long study"}]}],
       "drafts":[{"id":"d","blocks":[],"versions":[v],"title":"稿件"}],"submissions":[{"snapshot":v}],
       "codeSnapshots":[{"id":"c","files":[{"text":"shared code","path":"main.rs"}]}]},
      {"id":"b","name":"B","papers":[],"codeSnapshots":[{"id":"c2","files":[{"text":"shared code","path":"file.rs"}]}]}
    ]})
}
fn edit(value: Value) -> projects::Delta {
    serde_json::from_value(value).unwrap()
}
fn rename(id: &str, name: &str) -> projects::Delta {
    edit(json!({"id":id,"fields":{"name":name},"remove":[]}))
}
async fn read(store: &Storage) -> Value {
    serde_json::from_str(&store.load().await.unwrap().data.unwrap()).unwrap()
}
async fn legacy(path: &Path, data: &Value) {
    let pool = SqlitePoolOptions::new()
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    sqlx::raw_sql(include_str!("schema.sql"))
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE workspace SET data=?,revision=7")
        .bind(data.to_string())
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
}
#[tokio::test]
async fn upgrades_in_place_preserving_revision_and_links() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("old.db");
    let data = sample();
    legacy(&path, &data).await;
    let store = Storage::open(&path).await.unwrap();
    assert_eq!(store.load().await.unwrap().revision, 7);
    assert_eq!(read(&store).await, data);
    let header: String = sqlx::query_scalar("SELECT data FROM workspace")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&header).unwrap()["projects"],
        json!(["a", "b"])
    );
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM workspace_blobs")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(rows, 3);
    let body: String = sqlx::query_scalar("SELECT body FROM project_rows WHERE id='a'")
        .fetch_one(&store.db)
        .await
        .unwrap();
    for s in ["scrolls", "shared code", "archived sentence", "long study"] {
        assert!(!body.contains(s));
    }
    let view = edit(
        json!({"id":"a","fields":{},"remove":[],"view":{"scrolls":{"notes":21},"positions":[{"id":"p","zoom":1.5,"page":8,"scroll":0}]}}),
    );
    assert_eq!(store.delta(7, vec![view], None).await, Ok(8));
    let (data, rev): (String, i64) =
        sqlx::query_as("SELECT body,revision FROM project_rows WHERE id='a'")
            .fetch_one(&store.db)
            .await
            .unwrap();
    assert_eq!((data, rev), (body, 7));
    let update = edit(
        json!({"id":"a","fields":{"drafts":[{"id":"d","blocks":[],"title":"新稿"}]},"remove":[],"keepVersions":true}),
    );
    assert_eq!(store.delta(8, vec![update], None).await, Ok(9));
    store.db.close().await;
    let store = Storage::open(&path).await.unwrap();
    let data = read(&store).await;
    let a = &data["projects"][0];
    assert_eq!(a["scrolls"]["notes"], 21);
    assert_eq!(a["papers"][0]["page"], 8);
    assert_eq!(a["drafts"][0]["title"], "新稿");
    assert_eq!(
        a["drafts"][0]["versions"],
        sample()["projects"][0]["drafts"][0]["versions"]
    );
}
#[tokio::test]
async fn upgrade_failure_rolls_back_schema_and_document() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("old.db");
    let mut bad = sample();
    bad["projects"][1]["id"] = json!("a");
    legacy(&path, &bad).await;
    assert!(Storage::open(&path).await.is_err());
    let pool = SqlitePoolOptions::new()
        .connect_with(SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    let v: i64 = sqlx::query_scalar("PRAGMA user_version")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(v, 1);
    let data: String = sqlx::query_scalar("SELECT data FROM workspace")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(data, bad.to_string());
}
#[tokio::test]
async fn concurrent_distinct_projects_merge_and_same_project_rolls_back_entire_patch() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("two.db");
    let a = Storage::open(&path).await.unwrap();
    let b = Storage::open(&path).await.unwrap();
    a.save(0, sample().to_string()).await.unwrap();
    assert_eq!(a.delta(1, vec![rename("a", "一")], None).await, Ok(2));
    assert_eq!(
        b.delta(1, vec![rename("b", "二")], Some("b".into())).await,
        Ok(3)
    );
    let before = read(&a).await;
    assert_eq!(before["active"], "b");
    assert_eq!(before["projects"][0]["name"], "一");
    assert_eq!(before["projects"][1]["name"], "二");
    assert_eq!(
        a.delta(
            2,
            vec![rename("a", "x"), rename("b", "x")],
            Some("a".into())
        )
        .await,
        Err(CONFLICT.into())
    );
    assert_eq!(read(&a).await, before);
    assert_eq!(a.load().await.unwrap().revision, 3);
    assert_eq!(a.save(1, sample().to_string()).await, Err(CONFLICT.into()));
}
#[tokio::test]
async fn blobs_are_cleaned_only_after_last_reference_and_checked_before_read() {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("blob.db")).await.unwrap();
    db.save(0, sample().to_string()).await.unwrap();
    let del = |id| edit(json!({"id":id,"fields":{},"remove":["codeSnapshots"]}));
    db.delta(1, vec![del("a")], None).await.unwrap();
    assert_eq!(
        read(&db).await["projects"][1]["codeSnapshots"][0]["files"][0]["text"],
        "shared code"
    );
    db.delta(2, vec![del("b")], None).await.unwrap();
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM workspace_blobs")
        .fetch_one(&db.db)
        .await
        .unwrap();
    assert_eq!(count, 2);
    sqlx::query("UPDATE workspace_blobs SET content=X'7b7d'")
        .execute(&db.db)
        .await
        .unwrap();
    assert!(db.load().await.is_err());
}

#[tokio::test]
async fn running_legacy_writer_and_invalid_deltas_cannot_damage_an_upgraded_header() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("live.db");
    legacy(&path, &sample()).await;
    let old = SqlitePoolOptions::new()
        .connect_with(SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    let db = Storage::open(&path).await.unwrap();
    assert!(
        sqlx::query("UPDATE workspace SET data=?,revision=revision+1 WHERE revision=7")
            .bind(sample().to_string())
            .execute(&old)
            .await
            .is_err()
    );
    for data in [
        json!({"fields":{"drafts":null},"id":"a","remove":[]}),
        json!({"fields":{},"id":"a","remove":[],"view":{"positions":[{"id":"wrong"}]}}),
        json!({"fields":{"drafts":[{"id":"d2"}]},"id":"a","remove":[],"keepVersions":true}),
    ] {
        assert!(db.delta(7, vec![edit(data)], None).await.is_err());
    }
    assert_eq!(read(&db).await, sample());
    assert_eq!(db.load().await.unwrap().revision, 7);
}

#[tokio::test]
async fn empty_workspace_rejects_a_first_write_from_a_still_running_old_build() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("empty.db");
    let old = SqlitePoolOptions::new()
        .connect_with(
            SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    sqlx::raw_sql(include_str!("schema.sql"))
        .execute(&old)
        .await
        .unwrap();
    let db = Storage::open(&path).await.unwrap();
    assert!(
        sqlx::query("UPDATE workspace SET data=?,revision=1 WHERE revision=0")
            .bind(sample().to_string())
            .execute(&old)
            .await
            .is_err()
    );
    assert_eq!(db.load().await.unwrap().data, None);
    assert_eq!(db.save(0, sample().to_string()).await, Ok(1));
    assert_eq!(read(&db).await, sample());
}
