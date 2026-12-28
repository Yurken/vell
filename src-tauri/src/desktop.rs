use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Emitter, Manager, Runtime,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const CAPTURE: &str = "alt+shift+v";

fn reveal<R: Runtime>(app: &AppHandle<R>, capture: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        if capture {
            let _ = window.emit("vell-quick-capture", ());
        }
    }
}

pub fn install_tray<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "vell-show", "打开 Vell", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "vell-capture", "快速摘录", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &capture])?;
    let mut tray = TrayIconBuilder::with_id("vell-main")
        .tooltip("Vell")
        .menu(&menu);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(|app, event| match event.id().as_ref() {
        "vell-show" => reveal(app, false),
        "vell-capture" => reveal(app, true),
        _ => {}
    })
    .build(app)?;
    Ok(())
}

#[tauri::command]
pub async fn set_capture_shortcut<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
) -> Result<(), String> {
    let manager = app.global_shortcut();
    if enabled == manager.is_registered(CAPTURE) {
        return Ok(());
    }
    if enabled {
        manager
            .on_shortcut(CAPTURE, |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    reveal(app, true);
                }
            })
            .map_err(|_| "快捷键不可用，请检查是否已被其他应用占用。".to_string())
    } else {
        manager
            .unregister(CAPTURE)
            .map_err(|_| "未能关闭快捷键，请退出 Vell 后重试。".to_string())
    }
}
