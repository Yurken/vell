//! A single blank window for a React portal owned by the main webview.
use std::sync::Mutex;
use tauri::{
    ipc::Invoke, webview::NewWindowResponse, App, AppHandle, Emitter, Manager, Runtime, Url,
    WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
};

const MAIN: &str = "main";
const PANEL: &str = "side-panel";
const CLOSED: &str = "vell-panel-closed";

fn blank(url: &Url) -> bool {
    url.as_str() == "about:blank"
}

fn can_open<R: Runtime>(app: &AppHandle<R>, url: &Url) -> bool {
    blank(url) && app.get_webview_window(MAIN).is_some() && app.get_webview_window(PANEL).is_none()
}

pub fn create_main<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN)
        .ok_or(tauri::Error::WindowNotFound)?;
    let handle = app.handle().clone();
    // WebView2 can dispatch several NewWindowRequested callbacks on separate threads.
    let opening = Mutex::new(());
    WebviewWindowBuilder::from_config(app, config)?
        .on_new_window(move |url, features| {
            let Ok(_guard) = opening.try_lock() else {
                return NewWindowResponse::Deny;
            };
            if !can_open(&handle, &url) {
                return NewWindowResponse::Deny;
            }
            #[cfg(target_os = "macos")]
            {
                let Some(mtm) = objc2::MainThreadMarker::new() else {
                    return NewWindowResponse::Deny;
                };
                // Keep WebKit's opener configuration, but isolate Wry's user scripts and
                // "ipc" handler. Wry removes that handler when the child is dropped.
                // SAFETY: WKUIDelegate calls us on the main thread before WKWebView init.
                unsafe {
                    let controller = objc2_web_kit::WKUserContentController::new(mtm);
                    features
                        .opener()
                        .target_configuration
                        .setUserContentController(&controller);
                }
            }
            // The runtime special-cases exactly about:blank so the new webview is
            // never navigated before the engine connects it to window.open().
            let panel = WebviewWindowBuilder::new(&handle, PANEL, WebviewUrl::External(url))
                .window_features(features)
                .title("Vell")
                .disable_drag_drop_handler()
                .on_navigation(blank)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build();
            let Ok(window) = panel else {
                return NewWindowResponse::Deny;
            };
            if handle.get_webview_window(MAIN).is_none() {
                let _ = window.destroy();
                return NewWindowResponse::Deny;
            }
            NewWindowResponse::Create { window }
        })
        .build()?;
    Ok(())
}

// Capabilities restrict plugin calls. Also keep every custom application command
// on the main webview, including those that don't take a Window argument.
pub fn main_only<R: Runtime>(handler: impl Fn(Invoke<R>) -> bool) -> impl Fn(Invoke<R>) -> bool {
    move |invoke| {
        if invoke.message.webview_ref().label() == MAIN {
            handler(invoke)
        } else {
            invoke.resolver.reject("请从 Vell 主窗口操作。");
            true
        }
    }
}

fn destroy_panel<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        panel.destroy()?;
    }
    Ok(())
}

#[tauri::command]
pub fn close_side_panel<R: Runtime>(window: Window<R>) -> Result<(), String> {
    if window.label() != MAIN {
        return Err("请从 Vell 主窗口操作。".into());
    }
    destroy_panel(window.app_handle()).map_err(|_| "无法关闭独立侧栏。".into())
}

pub fn window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    match window.label() {
        PANEL => {
            let _ = window.emit_to(MAIN, CLOSED, ());
        }
        MAIN => {
            if let Some(console) = window.try_state::<crate::assistant::coding::CodingState>() {
                console.set_locked(true);
            }
            let _ = destroy_panel(window.app_handle());
        }
        _ => {}
    }
}

#[cfg(test)]
#[path = "side_panel_tests.rs"]
mod tests;
