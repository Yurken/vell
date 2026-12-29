use super::*;
use serde_json::json;
use std::fs::{create_dir, hard_link, rename, write};
use tempfile::tempdir;

#[tokio::test]
async fn pdf_discovery_exposes_only_names_and_local_read_requires_a_live_grant() {
    let tmp = tempdir().unwrap();
    let db = Storage::open(&tmp.path().join("workspace.sqlite"))
        .await
        .unwrap()
        .db;
    let id = Uuid::new_v4().to_string();
    let root = tmp.path().join("selected");
    create_dir(&root).unwrap();
    create_dir(root.join("资料")).unwrap();
    let file = "资料/Trial.PDF";
    let bytes = b"%PDF-1.7\nUnattached-Study\nstartxref\n0\n%%EOF";
    write(root.join(file), bytes).unwrap();
    write(root.join("copy.txt"), bytes).unwrap();
    write(root.join("invalid.pdf"), "not a pdf").unwrap();
    write(root.join("partial.pdf"), "%PDF-1.7\n").unwrap();
    write(root.join(".hidden.pdf"), bytes).unwrap();
    write(root.join("credentials.pdf"), bytes).unwrap();
    write(tmp.path().join("outside.pdf"), bytes).unwrap();
    hard_link(tmp.path().join("outside.pdf"), root.join("hard.pdf")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(tmp.path().join("outside.pdf"), root.join("alias.pdf")).unwrap();
    std::fs::File::create(root.join("large.pdf"))
        .unwrap()
        .set_len(64 * 1024 * 1024 + 1)
        .unwrap();
    let grant = LocalDirectory::selected(&root).unwrap();
    save(&db, &id, &grant).await.unwrap();
    let token = &grant.binding;
    let listed = execute(&db, &id, token, "list_files", json!({"path":"资料"}))
        .await
        .unwrap();
    let found = execute(&db, &id, token, "search_files", json!({"query":"trial"}))
        .await
        .unwrap();
    let metadata = json!([{"path":file, "type":"pdf","bytes":bytes.len()}]);
    assert_eq!(listed["entries"], metadata);
    assert_eq!(found["matches"], metadata);
    let by_text = execute(
        &db,
        &id,
        token,
        "search_files",
        json!({"query":"Unattached-Study"}),
    )
    .await
    .unwrap();
    assert_eq!(by_text["matches"], json!([]));
    for name in [file, "copy.txt"] {
        assert!(execute(&db, &id, token, "read_file", json!({"path":name}))
            .await
            .is_err());
    }
    assert_eq!(pdf(&db, &id, token, file).await.unwrap(), bytes);
    for path in [
        "copy.txt",
        "invalid.pdf",
        "partial.pdf",
        "large.pdf",
        ".hidden.pdf",
        "credentials.pdf",
        "../outside.pdf",
        "hard.pdf",
        "alias.pdf",
        "资料/../Trial.PDF",
    ] {
        assert!(pdf(&db, &id, token, path).await.is_err(), "{path}");
    }
    assert!(pdf(&db, &Uuid::new_v4().to_string(), token, file)
        .await
        .is_err());
    forget(&db, &id).await.unwrap();
    assert!(pdf(&db, &id, token, file).await.is_err());
}

#[tokio::test]
async fn persistent_project_grants_are_revocable_and_never_follow_replacements() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("workspace.sqlite");
    let storage = Storage::open(&path).await.unwrap();
    let id = Uuid::new_v4().to_string();
    let other = Uuid::new_v4().to_string();
    let root = tmp.path().join("本地项目");
    create_dir(&root).unwrap();
    write(root.join("results.csv"), "seed,score\n7,0.97").unwrap();
    let dir = LocalDirectory::selected(&root).unwrap();
    save(&storage.db, &id, &dir).await.unwrap();
    storage.db.close().await;
    let reopened = Storage::open(&path).await.unwrap();
    let db = reopened.db.clone();
    let info = label(lookup(&db, &id).await.unwrap().unwrap());
    assert_eq!(info.name, "本地项目");
    assert!(!serde_json::to_string(&info).unwrap().contains('/'));
    let raw = reopened.load().await.unwrap().data;
    assert!(raw.is_none());
    let read = |project, token| {
        execute(
            &db,
            project,
            token,
            "read_file",
            json!({"path":"results.csv"}),
        )
    };
    let next = LocalDirectory::selected(&root).unwrap();
    assert_eq!(
        read(&id, &info.token).await.unwrap()["text"],
        "seed,score\n7,0.97"
    );
    assert!(read(&other, &info.token).await.is_err());
    save(&db, &id, &next).await.unwrap();
    assert!(read(&id, &info.token).await.is_err());
    assert!(read(&id, &next.binding).await.is_ok());
    rename(&root, tmp.path().join("moved")).unwrap();
    create_dir(&root).unwrap();
    write(root.join("results.csv"), "different folder").unwrap();
    assert!(read(&id, &next.binding).await.is_err());
    forget(&db, &id).await.unwrap();
    assert!(lookup(&db, &id).await.unwrap().is_none());
    assert!(root.join("results.csv").is_file());
}

#[test]
fn discovers_unattached_files_and_paginates_unicode_without_gaps() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("selected");
    create_dir(&path).unwrap();
    create_dir(path.join("手稿")).unwrap();
    let content = "标题\n".to_owned() + &"结果[a] 1.23\n".repeat(15000);
    write(path.join("手稿/论文.md"), &content).unwrap();
    let root = LocalDirectory::selected(&path).unwrap().verify().unwrap();
    let list = tools::run(root.clone(), "list_files", json!({})).unwrap();
    assert_eq!(list["entries"][0]["path"], "手稿");
    for (offset, line) in [(0, 2), (16, 18)] {
        let hits = tools::run(
            root.clone(),
            "search_files",
            json!({"query":"[A]", "offset":offset}),
        )
        .unwrap();
        assert_eq!(hits["matches"][0]["path"], "手稿/论文.md");
        assert_eq!(hits["matches"][0]["line"], line);
        assert_eq!(hits["nextOffset"], offset + 16);
    }
    let matches = tools::run(
        root.clone(),
        "search_files",
        json!({"query":"论文","path":"手稿"}),
    )
    .unwrap();
    let file = matches["matches"][0]["path"].as_str().unwrap();
    let mut collected = String::new();
    loop {
        let page = tools::run(
            root.clone(),
            "read_file",
            json!({"path":file, "offset":collected.len()}),
        )
        .unwrap();
        assert!(page.to_string().len() <= 48 * 1024);
        collected.push_str(page["text"].as_str().unwrap());
        if page["nextOffset"].is_null() {
            break;
        }
        assert_eq!(page["nextOffset"], collected.len());
    }
    assert_eq!(collected, content);
}

#[test]
fn list_paging_is_stable_and_large_files_do_not_block_other_results() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("selected");
    create_dir(&path).unwrap();
    for i in (1..=32).rev() {
        write(path.join(format!("report-{i:02}.txt")), "measurement").unwrap();
    }
    std::fs::File::create(path.join("large.csv"))
        .unwrap()
        .set_len(8 * 1024 * 1024 + 1)
        .unwrap();
    let dir = LocalDirectory::selected(&path).unwrap().verify().unwrap();
    let first = tools::run(dir.clone(), "list_files", json!({"path":"."})).unwrap();
    assert_eq!(first["entries"][0]["path"], "large.csv");
    assert_eq!(first["nextOffset"], 32);
    let next = tools::run(
        dir.clone(),
        "list_files",
        json!({"offset":first["nextOffset"]}),
    )
    .unwrap();
    assert_eq!(next["entries"][0]["path"], "report-32.txt");
    assert!(next["nextOffset"].is_null());
    assert!(tools::run(dir.clone(), "read_file", json!({"path":"large.csv"})).is_err());
    let result = tools::run(dir, "search_files", json!({"query":"measurement"})).unwrap();
    assert_eq!(result["matches"][0]["path"], "report-01.txt");
    assert!(result["skipped"].as_u64().unwrap() >= 1);
}

#[test]
fn denies_escapes_links_hidden_files_binary_data_and_secrets_in_all_read_paths() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("selected");
    create_dir(&path).unwrap();
    let outside = tmp.path().join("outside.txt");
    write(&outside, "private").unwrap();
    hard_link(&outside, path.join("hard.txt")).unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&outside, path.join("alias.txt")).unwrap();
        std::os::unix::fs::symlink(tmp.path(), path.join("alias")).unwrap();
    }
    for (name, value) in [
        (".env", "private"),
        ("credentials.txt", "private"),
        ("config.toml", "API_KEY = 'private'"),
        ("读我.md", "实验配置\nBearer private000"),
        ("bytes.csv", "private\0"),
        ("root.key", "private"),
        ("foo.pdf", "private"),
    ] {
        write(path.join(name), value).unwrap();
    }
    let root = LocalDirectory::selected(&path).unwrap().verify().unwrap();
    for path in [
        "../outside.txt",
        "/outside.txt",
        "C:/outside.txt",
        "folder\\outside.txt",
        "alias/outside.txt",
        "file:stream",
        "alias.txt",
        "hard.txt",
        ".env",
        "credentials.txt",
        "config.toml",
        "读我.md",
        "bytes.csv",
        "foo.pdf",
        "root.key",
        "CON",
        "node_modules/x.js",
        "a//b",
        "a/../b",
    ] {
        assert!(
            tools::run(root.clone(), "read_file", json!({"path":path})).is_err(),
            "{path}"
        );
    }
    let hits = tools::run(root.clone(), "search_files", json!({"query":"private"})).unwrap();
    assert_eq!(hits["matches"], json!([]));
    for (name, args) in [
        ("list_files", json!({"path":".."})),
        ("list_files", json!({"other":1})),
        ("read_file", json!({})),
        ("read_file", json!({"path":"a","offset":-1})),
        ("search_files", json!({"query":""})),
        ("search_files", json!({"path":"alias","query":"private"})),
        ("write_file", json!({})),
    ] {
        assert!(tools::run(root.clone(), name, args).is_err());
    }
}
