use super::*;
use serde_json::json;
use std::fs;

#[test]
fn generated_names_are_portable() {
    let name = folder_name("a/b", "中文");
    assert!(name.starts_with("Project-"));
    assert_ne!(name, folder_name("other", "中文"));
    assert!(folder_name("1", "../../HORIZON: temporal").starts_with("HORIZON-temporal-"));
}

fn note(first: &str) -> serde_json::Value {
    json!({"id":"n","title":"实验/结论","text":first})
}
fn edit(id: &str, fields: serde_json::Value) -> projects::Delta {
    serde_json::from_value(json!({"id":id,"fields":fields,"remove":[]})).unwrap()
}
fn file(dir: &Path, ext: &str) -> PathBuf {
    fs::read_dir(dir)
        .unwrap()
        .flatten()
        .map(|f| f.path())
        .find(|p| p.extension().is_some_and(|e| e == ext))
        .unwrap()
}

fn root(db: &Storage, id: &str, label: &str) -> PathBuf {
    db.folders
        .root
        .join("Projects")
        .join(folder_name(id, label))
}
async fn read(db: &Storage) -> Value {
    serde_json::from_str(&db.load().await.unwrap().data.unwrap()).unwrap()
}

#[tokio::test]
async fn memory_quote_keys_survive_external_edits_and_index_rebuild() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("vell.sqlite3");
    let db = Storage::open(&path).await.unwrap();
    let memories = json!([{
        "id":"m", "text":"复测结论", "updated":1, "recall":"always",
        "origin":{
            "kind":"note", "id":"n", "version":"751215718a7e233d",
            "range":{"field":"text","start":0,"end":2},
            "quoteKey":"0002000f385476412e11005cd1a9"
        },
        "additionalOrigins":[{
            "kind":"run", "id":"r", "version":"75fa10322bda98e4",
            "range":{"field":"result","start":0,"end":3},
            "quoteKey":"00030000fb9507c064970b87bd48"
        }]
    }]);
    let data = json!({"schema":1,"active":"p","projects":[{
        "id":"p","name":"复测","notes":[note("第一条")],
        "runs":[{"id":"r","log":"","result":"A=1"}], "assistantMemories":memories
    }]});
    db.save(0, data.to_string()).await.unwrap();
    let project = root(&db, "p", "复测");
    let manifest: Value =
        serde_json::from_slice(&fs::read(project.join("Project.json")).unwrap()).unwrap();
    assert_eq!(manifest["project"]["assistantMemories"], memories);
    assert_eq!(read(&db).await, data);
    db.db.close().await;
    db.folders.index.close().await;
    drop(db);
    fs::remove_file(&path).unwrap();
    fs::remove_file(tmp.path().join("Index.sqlite3")).unwrap();
    fs::write(file(&project.join("Notes"), "md"), "补充\n第一条").unwrap();
    let restored = Storage::open(&path).await.unwrap();
    let after = read(&restored).await;
    assert_eq!(after["projects"][0]["notes"][0]["text"], "补充\n第一条");
    assert_eq!(after["projects"][0]["assistantMemories"], memories);
}

#[tokio::test]
async fn workspace_is_recoverable_from_files_without_either_database() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("vell.sqlite3");
    let db = Storage::open(&path).await.unwrap();
    let pdf = b"%PDF-1.7\nexample\nstartxref\n0\n%%EOF\n".to_vec();
    let hash = crate::pdf::checked_digest(&pdf).unwrap();
    let image = crate::attachment::tests::sample();
    let png = digest(&image);
    for (id, data) in [(&hash, &pdf), (&png, &image)] {
        db.folders.store_media(id, data.clone()).await.unwrap();
    }
    let mut claim = note("第一条");
    claim["source"] = json!({"paperId":hash,"page":4,"quote":"结论"});
    claim["premises"] = json!([{
        "source":{"paperId":hash,"page":1,"quote":"有限维","start":2,"end":5},
        "scope":"本节"
    }]);
    let data = json!({"schema":1,"active":"a","theme":"dark","projects":[
        {"id":"a","name":"HORIZON 中文","notes":[claim],"papers":[{"id":hash,"size":pdf.len(),"title":"../../xERTE","studies":[{"text":"证据"}],"page":4,
            "lineTranslations":[{"id":"line","source":{"paperId":hash,"page":4,"start":7,"end":14,"quote":"results"},"language":"中文","text":"实验结果","hidden":true}]}],
        "drafts":[{"id":"d","title":"初稿",
            "texProject":{"main":"paper.tex","files":[{"name":"sections/method.tex","text":"方法"},{"name":"refs.bib","text":"@book{x,title={X}}"}]},
            "tex":{"head":"\\documentclass[12pt]{ctexart}\n\\begin{document}","tail":"\n\\end{document}\n"},
            "cursor":{"blockId":"intro","offset":0,"selectionAt":7,"tex":{"name":"sections/method.tex","offset":0,"end":2,"backward":true}},
            "blocks":[{"id":"intro","text":"背景","section":true,"tex":{"before":"\n\\section*{","after":"}"}},{"text":"论点"}],
            "versions":[{"id":"old","tex":{"head":"% 旧版\n\\begin{document}","tail":"\\end{document}"},
            "blocks":[{"text":"历史内容","image":{"id":png,"name":"1.png","kind":"png","size":image.len()}}]}]}],
        "plots":[{"id":"graph","kind":"diagram","name":"结构","canvasWidth":1350,"height":1920,
            "nodes":[{"id":"a","groupId":"pair","graphic":{"kind":"network","stroke":"#335577","fill":"none"}},{"id":"b","groupId":"pair"},
                {"id":"c","graphic":{"kind":"outline","stroke":"#000000","fill":"none","contours":[[[5,200],[4000,5000],[6000,3000]]]}}],
            "edges":[{"id":"line","from":"","startPoint":[30,80],"waypoints":[[40,80],[40,50]],"ink":"#123456","to":"b","label":"结果"}]}],
        "mindMaps":[{"id":"tree","nodes":[{"topic":"方法"}]}],
        "plans":[{"id":"plan","versions":[]}],"runs":[{"id":"r","log":"output","result":"A=1","repository":"repo"}],
        "codeSnapshots":[{"id":"c","name":"test","files":[{"path":"../../x","text":"print('test')"}]}],
        "assistantMemories":[
            {"id":"m1","text":"只在此项目自动使用","updated":12,"recall":"always","origin":{"kind":"note","id":"n","version":"751215718a7e233d","range":{"field":"text","start":0,"end":2}},"additionalOrigins":[{"kind":"run","id":"r","version":"75fa10322bda98e4","range":{"field":"result","start":0,"end":3}}]},
            {"id":"m2","text":"相关文献","updated":13,"recall":"relevant","scope":"pdf","paused":true,"triggers":["批量大小","batch size"],"origin":{"kind":"run","id":"r","version":"75fa10322bda98e4"}}
        ],
        "submissions":[{"id":"s","snapshot":{"blocks":[]}}],
        "messages":[
            {"answer":"对话","conflictingMemories":2,"memoryRefs":[{"id":"m1","updated":12}],"materialLabels":["tex","bib","pdf"],"coverage":{"total":3,"pages":[1],"partial":[0],"order":[2,0,1]},"context":{"capacity":16384,"estimated":345,"history":2,"summarized":3},"receipts":[{"action":"vell_save_note","label":"保存笔记","key":"a".repeat(64),"status":"saved","time":1,"target":{"field":"noteId","id":"n"}}]},
            {"answer":"核对","excludeFromHistory":true,
                "materialLabels":["项目记忆 · 2","图片","pdf"],
                "coverage":{"total":2,"pages":[1],"partial":[0],"order":[2,0]},
                "materialMemoryRefs":[{"index":0,"id":"m2","updated":13}]}
        ]},
        {"id":"b","name":"HORIZON 中文","notes":[note("第二条")],"papers":[]}
    ]});
    db.save(0, data.to_string()).await.unwrap();
    let a = root(&db, "a", "HORIZON 中文");
    let b = root(&db, "b", "HORIZON 中文");
    let manifest: Value =
        serde_json::from_slice(&fs::read(a.join("Project.json")).unwrap()).unwrap();
    assert_eq!(
        manifest["project"]["assistantMemories"][1]["triggers"],
        json!(["批量大小", "batch size"])
    );
    assert_eq!(
        manifest["project"]["messages"][1]["materialMemoryRefs"],
        json!([{"index":0,"id":"m2","updated":13}])
    );
    for &section in writer::SECTIONS {
        assert!(
            section.bytes().all(|b| b.is_ascii_alphabetic())
                && a.join(section).is_dir()
                && b.join(section).is_dir()
        );
    }
    assert_eq!(fs::read(file(&a.join("Papers"), "pdf")).unwrap(), pdf);
    assert_eq!(
        fs::read(file(&a.join("Attachments"), "png")).unwrap(),
        image
    );
    assert!(!tmp.path().join("Projects/Pending").join(&hash).exists());
    assert!(fs::read_to_string(a.join("Papers/Library.json"))
        .unwrap()
        .contains("证据"));
    assert!(fs::read_to_string(a.join("Papers/Library.json"))
        .unwrap()
        .contains("实验结果"));
    let markdown = file(&a.join("Drafts"), "md");
    let md = fs::read_to_string(&markdown).unwrap();
    assert!(md.contains("## 背景") && md.contains("论点") && !md.contains("历史内容"));
    assert!(!fs::read_to_string(file(&a.join("Drafts"), "json"))
        .unwrap()
        .contains("论点"));
    let note_path = file(&a.join("Notes"), "md");
    let index: Value =
        serde_json::from_slice(&fs::read(a.join("Notes/Index.json")).unwrap()).unwrap();
    assert_eq!(index[0]["record"]["premises"], claim["premises"]);
    assert_eq!(fs::read_to_string(&note_path).unwrap(), "第一条");
    assert_eq!(
        fs::read_to_string(file(&b.join("Notes"), "md")).unwrap(),
        "第二条"
    );
    assert_eq!(read(&db).await, data);
    db.db.close().await;
    db.folders.index.close().await;
    drop(db);
    fs::remove_file(&path).unwrap();
    fs::remove_file(tmp.path().join("Index.sqlite3")).unwrap();
    let db = Storage::open(&path).await.unwrap();
    let recovered = read(&db).await;
    assert_eq!(
        recovered["projects"][0]["messages"][1]["materialMemoryRefs"],
        manifest["project"]["messages"][1]["materialMemoryRefs"]
    );
    assert_eq!(recovered, data);
    assert_eq!(db.folders.read_media(&hash).await.unwrap(), pdf);
    assert_eq!(db.folders.read_media(&png).await.unwrap(), image);
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM media")
        .fetch_one(&db.folders.index)
        .await
        .unwrap();
    assert_eq!(n, 2);
    fs::write(&markdown, md.replace("论点", "新结论")).unwrap();
    fs::write(&note_path, "在外部修改").unwrap();
    let mut expected = data.clone();
    expected["projects"][0]["drafts"][0]["blocks"][1]["text"] = json!("新结论");
    expected["projects"][0]["notes"][0]["text"] = json!("在外部修改");
    assert_eq!(read(&db).await, expected);
    assert_eq!(db.load().await.unwrap().revision, 2);
    db.delta(2, vec![edit("a", json!({"name":"改名"}))], None)
        .await
        .unwrap();
    assert!(fs::read_to_string(a.join("Project.json"))
        .unwrap()
        .contains("改名"));
    assert_eq!(
        read(&db).await["projects"][0]["messages"][0]["answer"],
        "对话"
    );
    fs::remove_file(file(&a.join("Papers"), "pdf")).unwrap();
    assert!(db.folders.read_media(&hash).await.is_err());
}
#[tokio::test]
async fn edits_are_authoritative_and_stale_writes_do_not_publish_other_files() {
    let tmp = tempfile::tempdir().unwrap();
    let db = Storage::open(&tmp.path().join("vell.sqlite3"))
        .await
        .unwrap();
    let data = json!({"schema":1,"active":"p","projects":[{"id":"p","name":"测试","notes":[note("before")]},{"id":"q","name":"Q","notes":[note("old")]}]});
    db.save(0, data.to_string()).await.unwrap();
    let dir = root(&db, "p", "测试").join("Notes");
    let n = file(&dir, "md");
    fs::write(&n, "manual").unwrap();
    assert_eq!(
        db.delta(
            1,
            vec![
                edit("q", json!({"notes":[note("new")]})),
                edit("p", json!({"notes":[note("after!")]}))
            ],
            None
        )
        .await,
        Err(CONFLICT.into())
    );
    assert_eq!(db.save(1, data.to_string()).await, Err(CONFLICT.into()));
    let saved = read(&db).await;
    assert_eq!(saved["projects"][0]["notes"][0]["text"], "manual");
    assert_eq!(saved["projects"][1]["notes"][0]["text"], "old");
    assert_eq!(
        db.delta(1, vec![edit("p", json!({"notes":[]}))], None)
            .await,
        Err(CONFLICT.into())
    );
    fs::write(dir.join("unmanaged.md"), "用户文件").unwrap();
    db.delta(2, vec![edit("p", json!({"notes":[]}))], None)
        .await
        .unwrap();
    assert!(!n.exists());
    assert_eq!(
        fs::read_to_string(dir.join("unmanaged.md")).unwrap(),
        "用户文件"
    );
}
#[cfg(unix)]
#[tokio::test]
async fn refuses_linked_directories_or_files_and_missing_records() {
    let tmp = tempfile::tempdir().unwrap();
    let target = tempfile::tempdir().unwrap();
    let db = Storage::open(&tmp.path().join("vell.sqlite3"))
        .await
        .unwrap();
    let data = json!({"schema":1,"active":"../a","projects":[{"id":"../a","name":"../../","notes":[note("test")]}]});
    let dir = root(&db, "../a", "../../");
    std::os::unix::fs::symlink(target.path(), &dir).unwrap();
    assert!(db.save(0, data.to_string()).await.is_err());
    assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
    fs::remove_file(&dir).unwrap();
    db.save(0, data.to_string()).await.unwrap();
    let original = file(&dir.join("Notes"), "md");
    fs::remove_file(&original).unwrap();
    assert!(db.load().await.is_err());
    let other = target.path().join("secret");
    fs::write(&other, "secret").unwrap();
    std::os::unix::fs::symlink(&other, &original).unwrap();
    assert!(db.load().await.is_err());
    assert!(db.save(1, data.to_string()).await.is_err());
    assert_eq!(fs::read_to_string(other).unwrap(), "secret");
}

#[tokio::test]
async fn missing_workspace_manifest_does_not_hide_existing_projects() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("vell.sqlite3");
    let db = Storage::open(&path).await.unwrap();
    let data =
        json!({"schema":1,"active":"p","projects":[{"id":"p","name":"P","notes":[note("保留")]}]});
    db.save(0, data.to_string()).await.unwrap();
    let body = file(&root(&db, "p", "P").join("Notes"), "md");
    db.db.close().await;
    let catalog = tmp.path().join("Projects/Workspace.json");
    fs::remove_file(&catalog).unwrap();
    assert!(Storage::open(&path).await.is_err());
    assert!(!catalog.exists());
    assert_eq!(fs::read_to_string(body).unwrap(), "保留");
}

#[tokio::test]
async fn index_can_be_incomplete_or_unavailable_without_changing_the_source() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("vell.sqlite3");
    let db = Storage::open(&path).await.unwrap();
    let data = b"%PDF-1.7\none\nstartxref\n0\n%%EOF\n".to_vec();
    let id = digest(&data);
    db.folders.store_media(&id, data.clone()).await.unwrap();
    let snapshot = json!({"schema":1,"active":"a","projects":[{"id":"a","papers":[{"id":id,"size":data.len(),"title":"paper"}]}]});
    db.save(0, snapshot.to_string()).await.unwrap();
    sqlx::query("UPDATE media SET path='../file'")
        .execute(&db.folders.index)
        .await
        .unwrap();
    assert_eq!(db.folders.read_media(&id).await.unwrap(), data);
    db.folders.index.close().await;
    db.delta(1, vec![edit("a", json!({"notes":[note("更新")]}))], None)
        .await
        .unwrap();
    assert_eq!(read(&db).await["projects"][0]["notes"][0]["text"], "更新");
    assert_eq!(db.folders.read_media(&id).await.unwrap(), data);
    let count:i64=sqlx::query_scalar("SELECT count(*) FROM sqlite_master WHERE name IN ('workspace','pdf','project_rows','workspace_blobs')").fetch_one(&db.db).await.unwrap();
    assert_eq!(count, 0);
}

#[tokio::test]
async fn case_only_title_changes_preserve_originals_and_editable_bodies() {
    let tmp = tempfile::tempdir().unwrap();
    let db = Storage::open(&tmp.path().join("vell.sqlite3"))
        .await
        .unwrap();
    let bytes = b"%PDF-1.7\ncase\nstartxref\n0\n%%EOF\n".to_vec();
    let id = digest(&bytes);
    db.folders.store_media(&id, bytes.clone()).await.unwrap();
    let state = |title: &str| {
        json!({"schema":1,"active":"p","projects":[{"id":"p","name":"P",
        "papers":[{"id":id,"title":title,"size":bytes.len()}],
        "drafts":[{"id":"d","title":title,"blocks":[{"text":"draft"}],"versions":[]}],
        "notes":[{"id":"n","title":title,"text":"note"}]}]})
    };
    db.save(0, state("xERTE").to_string()).await.unwrap();
    let folder = root(&db, "p", "P");
    let original = file(&folder.join("Papers"), "pdf");
    let note = file(&folder.join("Notes"), "md");
    let draft = file(&folder.join("Drafts"), "md");
    db.save(1, state("Xerte").to_string()).await.unwrap();
    assert_eq!(fs::read(original).unwrap(), bytes);
    assert_eq!(fs::read_to_string(note).unwrap(), "note");
    assert_eq!(fs::read_to_string(draft).unwrap(), "draft");
    assert_eq!(read(&db).await, state("Xerte"));
}
