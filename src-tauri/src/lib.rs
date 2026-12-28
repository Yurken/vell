mod assistant;
mod export;
#[cfg(test)]
mod ipc_tests;
mod pdf;
mod storage;

use pdf::{import_pdf, read_pdf, store_pdf};
use storage::{load_workspace, save_workspace, Storage};
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(assistant::AssistantState::default())
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = tauri::async_runtime::block_on(Storage::open(&dir.join("vell.sqlite3")))?;
            app.manage(db);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            store_pdf,
            read_pdf,
            import_pdf,
            export::export_text,
            assistant::start_assistant,
            assistant::stop_assistant
        ])
        .run(tauri::generate_context!())
        .expect("Vell 无法启动");
}
