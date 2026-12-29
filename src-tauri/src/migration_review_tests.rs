use super::*;

#[tokio::test]
async fn separate_rounds_are_read_only_and_change_the_preview_token() {
    for standalone in [false, true] {
        let (_dir, path) = fixture(standalone).await;
        let options = SqliteConnectOptions::new().filename(&path);
        let mut db = SqliteConnection::connect_with(&options).await.unwrap();
        sqlx::raw_sql(
            "CREATE TABLE submissions(id TEXT PRIMARY KEY,title TEXT);
             INSERT INTO submissions VALUES('a','稿一'),('b','稿二');
             CREATE TABLE review_rounds(id TEXT PRIMARY KEY,submission_id TEXT,round INTEGER,
                   verdict TEXT,received_at TEXT,raw_report TEXT,UNIQUE(submission_id,round));
             INSERT INTO review_rounds VALUES
               ('r1','a',1,'major_revision','2025-02-12','private-report'),
               ('r2','b',1,'reject',NULL,'private-report'),
               ('r3','a',3,'pending',NULL,'private-report');
             CREATE TABLE review_comments(id TEXT PRIMARY KEY,submission_id TEXT,round INTEGER,
                   reviewer TEXT,content TEXT,response TEXT,resolved INTEGER);
             INSERT INTO review_comments VALUES
               ('c1','b',1,'R2','细化方法','见附录',1),('c2','a',1,'R1','对照组','',0);",
        )
        .execute(&mut db)
        .await
        .unwrap();
        db.close().await.unwrap();
        let before = fs::read(&path).await.unwrap();
        let preview = inspect(&path, false, false, None).await.unwrap();
        assert_eq!(fs::read(&path).await.unwrap(), before);
        assert_eq!(preview.counts["review_rounds"], 3);
        let rounds = &preview.rows["review_rounds"];
        assert_eq!(rounds[0]["submission_id"], "a");
        assert_eq!(rounds[0]["round"], "1");
        assert_eq!(rounds[0]["verdict"], "major_revision");
        assert_eq!(rounds[0]["received_at"], "2025-02-12");
        assert_eq!(rounds[1]["submission_id"], "b");
        assert_eq!(rounds[1]["received_at"], "");
        assert_eq!(rounds[2]["round"], "3");
        assert!(!serde_json::to_string(&preview)
            .unwrap()
            .contains("private-report"));
        assert_eq!(preview.rows["review_comments"][0]["submission_id"], "b");
        assert_eq!(preview.rows["review_comments"][0]["resolved"], "1");
        let mut db = SqliteConnection::connect_with(&options).await.unwrap();
        sqlx::query("UPDATE review_rounds SET verdict='minor_revision' WHERE id='r1'")
            .execute(&mut db)
            .await
            .unwrap();
        db.close().await.unwrap();
        let changed = inspect(&path, false, false, None).await.unwrap();
        assert_ne!(preview.token, changed.token);
    }
}

#[tokio::test]
async fn legacy_comments_without_a_round_column_stay_unnumbered() {
    let (_dir, path) = fixture(false).await;
    let mut db = SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(&path))
        .await
        .unwrap();
    sqlx::raw_sql(
        "CREATE TABLE submissions(id TEXT PRIMARY KEY,title TEXT);
         INSERT INTO submissions VALUES('a','稿件');
         CREATE TABLE review_comments(id TEXT PRIMARY KEY,submission_id TEXT,content TEXT);
         INSERT INTO review_comments VALUES ('old','a','原意见');",
    )
    .execute(&mut db)
    .await
    .unwrap();
    db.close().await.unwrap();
    let preview = inspect(&path, false, false, None).await.unwrap();
    assert!(!preview.rows.contains_key("review_rounds"));
    assert!(!preview.rows["review_comments"][0].contains_key("round"));
    assert_eq!(preview.rows["review_comments"][0]["content"], "原意见");
}
