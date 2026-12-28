use super::*;

async fn library() -> (tempfile::TempDir, PathBuf) {
    let (dir, path) = fixture(false).await;
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::raw_sql(
        "CREATE TABLE research_interests(id TEXT PRIMARY KEY,topic TEXT,parent_id TEXT,folder_name TEXT);
         INSERT INTO research_interests VALUES ('a','检索',NULL,'PRIVATE'),('b','召回','a','PRIVATE');
         ALTER TABLE papers ADD COLUMN venue TEXT;
         ALTER TABLE papers ADD COLUMN research_interest_id TEXT;
         UPDATE papers SET venue='期刊', research_interest_id='b' WHERE id='p';
         INSERT INTO papers VALUES ('z','同一原文','papers/测试.pdf','会议','a');
         ALTER TABLE paper_notes ADD COLUMN highlight_color TEXT;
         ALTER TABLE paper_notes ADD COLUMN style TEXT;
         ALTER TABLE paper_notes ADD COLUMN fill_color TEXT;
         UPDATE paper_notes SET highlight_color='green',style='underline',fill_color='none';
         CREATE TABLE paper_corpus(id TEXT,paper_id TEXT,text TEXT,tags TEXT);
         INSERT INTO paper_corpus VALUES('h','p','摘录','标签');
         CREATE TABLE surveys(id TEXT,query TEXT,markdown TEXT,report_json TEXT,papers_json TEXT);
         INSERT INTO surveys VALUES ('s','检索综述','# 研究设计','PRIVATE','PRIVATE');
         CREATE TABLE wiki_pages(id TEXT,research_interest_id TEXT,slug TEXT,title TEXT,content TEXT,source_manifest_hash TEXT);
         INSERT INTO wiki_pages VALUES ('w','a','query','问题','[[搜索]]','PRIVATE'),('v','a','search','搜索','策略','PRIVATE');
         CREATE TABLE wiki_page_links(id TEXT,from_page_id TEXT,to_page_id TEXT,target_slug TEXT,relation_kind TEXT);
         INSERT INTO wiki_page_links VALUES ('l','w','v','search','related');
         CREATE TABLE wiki_page_revisions(id TEXT,page_id TEXT,revision_number INTEGER,content TEXT,change_summary TEXT,generator TEXT);
         INSERT INTO wiki_page_revisions VALUES ('v','w',2,'旧稿','重写','PRIVATE');
         CREATE TABLE chat_messages(id TEXT,content TEXT);
         INSERT INTO chat_messages VALUES ('c','PRIVATE');")
        .execute(&mut db)
        .await
        .unwrap();
    db.close().await.unwrap();
    (dir, path)
}

#[tokio::test]
async fn only_explicit_library_and_manuscript_fields_enter_the_read_only_preview() {
    let (_dir, path) = library().await;
    let original = fs::read(&path).await.unwrap();
    let data = inspect(&path, true, false, None).await.unwrap();
    assert_eq!(data.rows["research_interests"][1]["parent_id"], "a");
    assert_eq!(data.rows["papers"][0]["venue"], "期刊");
    assert_eq!(data.rows["papers"][0]["research_interest_id"], "b");
    let note = &data.rows["paper_notes"][0];
    assert_eq!(note["style"], "underline");
    assert_eq!(note["highlight_color"], "green");
    assert_eq!(note["fill_color"], "none");
    assert_eq!(data.rows["paper_corpus"][0]["tags"], "标签");
    assert_eq!(data.rows["surveys"][0]["markdown"], "# 研究设计");
    assert_eq!(data.rows["wiki_pages"][1]["content"], "[[搜索]]");
    assert_eq!(data.rows["wiki_page_links"][0]["to_page_id"], "v");
    assert_eq!(data.rows["wiki_page_revisions"][0]["revision_number"], "2");
    assert_eq!(data.counts["wiki_pages"], 2);
    for table in ["settings", "chat_messages"] {
        assert!(!data.counts.contains_key(table));
    }
    let preview = serde_json::to_string(&data).unwrap();
    for field in [
        "PRIVATE",
        "do-not-copy",
        "file_path",
        "folder_name",
        "report_json",
    ] {
        assert!(!preview.contains(field));
    }
    assert_eq!(fs::read(path).await.unwrap(), original);
}

#[tokio::test]
async fn wiki_changes_and_stale_revisions_rollback_before_storing_shared_pdf_once() {
    let (dir, path) = library().await;
    let store = Storage::open(&dir.path().join("target.sqlite"))
        .await
        .unwrap();
    let old = inspect(&path, true, false, None).await.unwrap();
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::query("UPDATE wiki_page_revisions SET content='改稿'")
        .execute(&mut db)
        .await
        .unwrap();
    db.close().await.unwrap();
    let original = fs::read(&path).await.unwrap();
    let preview = inspect(&path, true, false, None).await.unwrap();
    let data = r#"{"active":"copy","projects":[{"id":"source"},{"id":"copy"}]}"#;
    let state = || {
        sqlx::query_as::<_, (i64, i64)>(
            "SELECT revision, (SELECT count(*) FROM pdf) FROM workspace WHERE id=1",
        )
        .fetch_one(&store.db)
    };
    assert_eq!(
        apply(&store, &path, true, false, &old.token, 0, data)
            .await
            .unwrap_err(),
        CHANGED
    );
    assert_eq!(state().await.unwrap(), (0, 0));
    assert_eq!(
        apply(&store, &path, true, false, &preview.token, 1, data)
            .await
            .unwrap_err(),
        "workspace_conflict"
    );
    assert_eq!(state().await.unwrap(), (0, 0));
    assert_eq!(
        apply(&store, &path, true, false, &preview.token, 0, data).await,
        Ok(1)
    );
    assert_eq!(state().await.unwrap(), (1, 1));
    let bytes: Vec<u8> = sqlx::query_scalar("SELECT bytes FROM pdf")
        .fetch_one(&store.db)
        .await
        .unwrap();
    assert_eq!(bytes, PDF);
    assert_eq!(fs::read(path).await.unwrap(), original);
    store.db.close().await;
}
