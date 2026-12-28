use super::*;
use crate::ipc_tests::call;
use serde_json::json;
use std::fs;
use tauri::{
    test::{mock_builder, mock_context, noop_assets},
    Manager, WebviewWindowBuilder,
};
use tauri_plugin_fs::FsExt;

#[test]
fn scoped_ipc_accepts_a_single_entry_without_granting_file_or_folder_access() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("文库");
    fs::create_dir(&root).unwrap();
    let pdf = b"%PDF-1.7\n1 0 obj <<>> endobj\nstartxref\n9\n%%EOF";
    let file = root.join("文献 [1].pdf");
    fs::write(&file, pdf).unwrap();
    fs::write(root.join("2.pdf"), pdf).unwrap();
    fs::write(root.join("3.pdf"), b"invalid PDF").unwrap();
    let storage =
        tauri::async_runtime::block_on(Storage::open(&dir.path().join("db.sqlite"))).unwrap();
    let app = mock_builder()
        .plugin(tauri_plugin_fs::init())
        .manage(storage)
        .manage(FolderState::default())
        .invoke_handler(tauri::generate_handler![
            choose_pdf_folder,
            import_folder_pdf,
            release_pdf_folder,
            crate::pdf::import_pdf,
            crate::pdf::preview_pdf
        ])
        .build(mock_context(noop_assets()))
        .unwrap();
    let main = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let other = WebviewWindowBuilder::new(&app, "child", Default::default())
        .build()
        .unwrap();
    assert!(call(&other, "choose_pdf_folder", json!({})).is_err());
    // Bypass only the native picker. Use the real scanner, IPC and local storage.
    let listed = app
        .state::<FolderState>()
        .install(scan(&root).unwrap())
        .unwrap();
    let token = &listed.token;
    let request = |name: &str| {
        let entry = listed.entries.iter().find(|e| e.relative == name).unwrap();
        json!({"id":entry.id,"token":token})
    };
    let selected = request("文献 [1].pdf");
    assert!(!main.fs_scope().is_allowed(&file));
    assert!(call(&other, "import_folder_pdf", selected.clone()).is_err());
    assert!(call(&other, "release_pdf_folder", json!({"token":token})).is_err());
    for fake in [
        "../文献 [1].pdf",
        "文献 [1].pdf",
        file.to_str().unwrap(),
        "",
    ] {
        assert!(call(&main, "import_folder_pdf", json!({"token":token,"id":fake})).is_err());
    }
    assert!(call(
        &main,
        "import_folder_pdf",
        json!({"token":"wrong","id":selected["id"]})
    )
    .is_err());
    assert!(call(&main, "import_folder_pdf", request("3.pdf")).is_err());
    let hash = crate::pdf::checked_digest(pdf).unwrap();
    assert_eq!(
        call(&main, "import_folder_pdf", selected.clone()),
        Ok(json!({"name":"文献 [1].pdf","id":hash,"size":pdf.len()}))
    );
    assert!(call(&main, "import_folder_pdf", selected).is_err());
    assert_eq!(
        call(&main, "import_folder_pdf", request("2.pdf")).unwrap()["id"],
        hash
    );
    assert!(!main.fs_scope().is_allowed(&file));
    for cmd in ["import_pdf", "preview_pdf"] {
        assert!(call(&main, cmd, json!({"path":file})).is_err());
    }
    let next = app
        .state::<FolderState>()
        .install(scan(&root).unwrap())
        .unwrap();
    call(&main, "release_pdf_folder", json!({"token":next.token})).unwrap();
    assert!(call(
        &main,
        "import_folder_pdf",
        json!({"token":next.token,"id":next.entries[0].id})
    )
    .is_err());
    tauri::async_runtime::block_on(async {
        let storage = app.state::<Storage>();
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM pdf")
            .fetch_one(&storage.db)
            .await
            .unwrap();
        assert_eq!(count, 1);
        assert_eq!(storage.get_pdf(&hash).await.unwrap(), pdf);
        storage.db.close().await;
    });
}
