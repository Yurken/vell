// Link the same Common Controls v6 manifest as vell.exe. Without it the
// Windows loader cannot resolve TaskDialogIndirect in the test executable.
#[cfg(all(test, target_os = "windows", target_env = "msvc"))]
#[link(name = "resource")]
extern "C" {}

mod assistant;
mod attachment;
mod backup;
mod compile;
mod credentials;
mod desktop;
mod discovery;
mod drop_file;
mod experiment;
mod export;
mod git;
#[cfg(test)]
mod ipc_tests;
mod key_cipher;
mod local_directory;
mod local_embeddings;
mod mcp_client;
mod mcp_host;
mod migration;
mod ocr;
mod pdf;
mod presence;
mod side_panel;
mod storage;
mod updates;
mod web_clip;

use pdf::{import_pdf, preview_pdf, read_pdf, store_pdf, verify_pdf};
use storage::{load_workspace, save_workspace, Storage};
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(drop_file::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::UpdateState::default())
        .manage(mcp_host::HostState::default())
        .manage(mcp_client::ClientState::default())
        .manage(assistant::AssistantState::default())
        .manage(assistant::coding::CodingState::default())
        .manage(compile::CompileState::default())
        .manage(pdf::folder::FolderState::default())
        .manage(experiment::ExperimentState::default())
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = tauri::async_runtime::block_on(Storage::open(&dir.join("vell.sqlite3")))?;
            app.manage(db);
            // A missing system tray should not prevent access to local projects.
            let _ = desktop::install_tray(app);
            side_panel::create_main(app)?;
            Ok(())
        })
        .on_window_event(side_panel::window_event)
        .invoke_handler(side_panel::main_only(tauri::generate_handler![
            side_panel::close_side_panel,
            mcp_host::mcp_listen,
            mcp_host::mcp_reply,
            mcp_host::mcp_stop,
            mcp_client::mcp_connect,
            mcp_client::mcp_disconnect,
            mcp_client::mcp_allow,
            mcp_client::mcp_call,
            mcp_client::mcp_approve,
            desktop::set_capture_shortcut,
            desktop::set_tray_lock,
            updates::check_app_update,
            updates::download_app_update,
            updates::cancel_app_update,
            updates::install_app_update,
            credentials::model_credential,
            drop_file::read_drop_file,
            drop_file::take_pending_backup,
            presence::presence_status,
            presence::verify_presence,
            web_clip::read_public_page,
            ocr::recognize_text,
            experiment::bind_experiment_directory,
            experiment::experiment_directory,
            experiment::forget_experiment_directory,
            experiment::open_experiment_directory,
            experiment::scan_experiment_directory,
            git::git_repository,
            experiment::choose_code_directory,
            experiment::read_code_files,
            experiment::release_code_directory,
            experiment::export_code_snapshot,
            backup::export_backup,
            backup::preview_backup,
            drop_file::revoke_backup_preview,
            backup::restore_backup,
            backup::list_webdav,
            backup::upload_webdav,
            backup::preview_webdav,
            backup::restore_webdav,
            migration::preview_migration,
            migration::apply_migration,
            local_embeddings::local_embeddings,
            discovery::search_papers,
            discovery::lookup_repositories,
            discovery::open_resource,
            export::export_package,
            compile::compile_draft,
            compile::save_compiled_pdf,
            compile::read_compiled_pdf,
            load_workspace,
            save_workspace,
            storage::save_workspace_delta,
            storage::folders::open_project_folder,
            store_pdf,
            read_pdf,
            verify_pdf,
            attachment::store_image,
            attachment::read_image,
            preview_pdf,
            import_pdf,
            pdf::folder::choose_pdf_folder,
            pdf::folder::import_folder_pdf,
            pdf::folder::release_pdf_folder,
            export::export_text,
            assistant::folder::assistant_folder,
            assistant::folder::bind_assistant_folder,
            assistant::folder::forget_assistant_folder,
            assistant::workspace::assistant_workspace_reply,
            assistant::workspace::assistant_workspace_pdf,
            assistant::start_assistant,
            assistant::codex_status,
            assistant::coding::codex_chat,
            assistant::coding::codex_control,
            assistant::start_figure_guide,
            assistant::stop_assistant
        ]))
        .run(tauri::generate_context!())
        .expect("Vell 无法启动");
}
