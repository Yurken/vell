use super::*;
use serde_json::{json, Value};
fn sample() -> Value {
    let v = json!({"id":"snap","blocks":[{"text":"archived sentence"}]});
    json!({"schema":1,"active":"a","theme":"system","projects":[
      {"id":"a","name":"A","scrolls":{"notes":15},"papers":[{"id":"p","page":5,"scroll":22,"zoom":2,"studies":[{"text":"this is a long study"}]}],
       "drafts":[{"id":"d","blocks":[],"versions":[v],"title":"稿件"}],"submissions":[{"id":"submission","snapshot":v}],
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
#[tokio::test]
async fn project_files_preserve_positions_and_version_history() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("vell.sqlite3");
    let data = sample();
    let store = Storage::open(&path).await.unwrap();
    assert_eq!(store.save(0, data.to_string()).await, Ok(1));
    assert_eq!(read(&store).await, data);
    let header: Value = serde_json::from_slice(
        &std::fs::read(store.folders.root.join("Projects/Workspace.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(header["workspace"]["projects"], json!(["a", "b"]));
    assert!(!header.to_string().contains("archived sentence"));
    let view = edit(
        json!({"id":"a","fields":{},"remove":[],"view":{"scrolls":{"notes":21},"positions":[{"id":"p","zoom":1.5,"page":8,"scroll":0}]}}),
    );
    assert_eq!(store.delta(1, vec![view], None).await, Ok(2));
    assert_eq!(read(&store).await["projects"][0]["scrolls"]["notes"], 21);
    let update = edit(
        json!({"id":"a","fields":{"drafts":[{"id":"d","blocks":[],"title":"新稿"}]},"remove":[],"keepVersions":true}),
    );
    assert_eq!(store.delta(2, vec![update], None).await, Ok(3));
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
async fn duplicate_ids_cannot_replace_a_saved_workspace() {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("vell.sqlite3"))
        .await
        .unwrap();
    db.save(0, sample().to_string()).await.unwrap();
    let mut bad = sample();
    bad["projects"][0]["name"] = json!("unsaved");
    bad["projects"][1]["id"] = json!("a");
    assert!(db.save(1, bad.to_string()).await.is_err());
    assert_eq!(db.load().await.unwrap().revision, 1);
    assert_eq!(read(&db).await, sample());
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
async fn independent_snapshots_survive_deletion_and_damaged_files_are_rejected() {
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
    let dir = store_project_dirs(&db);
    for project in &dir {
        assert_eq!(std::fs::read_dir(project.join("Code")).unwrap().count(), 0);
    }
    std::fs::write(dir[0].join("Project.json"), "{").unwrap();
    assert!(db.load().await.is_err());
}
fn store_project_dirs(db: &Storage) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(db.folders.root.join("Projects"))
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.join("Project.json").is_file())
        .collect()
}

#[tokio::test]
async fn invalid_deltas_leave_saved_project_files_intact() {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("vell.sqlite3"))
        .await
        .unwrap();
    db.save(0, sample().to_string()).await.unwrap();
    for data in [
        json!({"fields":{"drafts":null},"id":"a","remove":[]}),
        json!({"fields":{},"id":"a","remove":[],"view":{"positions":[{"id":"wrong"}]}}),
        json!({"fields":{"drafts":[{"id":"d2"}]},"id":"a","remove":[],"keepVersions":true}),
    ] {
        assert!(db.delta(1, vec![edit(data)], None).await.is_err());
    }
    assert_eq!(read(&db).await, sample());
    assert_eq!(db.load().await.unwrap().revision, 1);
}
