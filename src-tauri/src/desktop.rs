//! Only a registered hotkey may request a one-shot, read-only selection.
//! Tray actions never read text, and a locked capture is never queued.
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Emitter, Manager, Runtime, Window,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[path = "desktop_selection.rs"]
mod selection;

const CAPTURE: &str = "alt+shift+v";
const MAIN_ONLY: &str = "请从 Vell 主窗口更改桌面设置。";

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Privacy {
    #[default]
    Loading,
    Off,
    Unlocked,
    Locked,
}

#[derive(Clone, Copy, Default)]
struct Status {
    privacy: Privacy,
    shortcut: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Action {
    Show,
    Capture,
    Shortcut,
    Lock,
    Quit,
}

impl Status {
    fn can_capture(self) -> bool {
        matches!(self.privacy, Privacy::Off | Privacy::Unlocked)
    }

    fn resolve(self, action: Action) -> Option<Action> {
        match action {
            Action::Shortcut if !self.shortcut => None,
            Action::Shortcut | Action::Capture if !self.can_capture() => Some(Action::Show),
            Action::Shortcut => Some(Action::Capture),
            Action::Lock if self.privacy != Privacy::Unlocked => None,
            _ => Some(action),
        }
    }

    fn capture_label(self) -> &'static str {
        if !self.shortcut || !self.can_capture() {
            "快速摘录"
        } else if cfg!(target_os = "macos") {
            "快速摘录　⌥⇧V"
        } else {
            "快速摘录　Alt+Shift+V"
        }
    }
}

#[derive(Default)]
struct Desktop {
    status: Mutex<Status>,
    selection: Arc<selection::Gate>,
    // Serialize overlapping restore / preferences changes, without blocking a
    // menu or shortcut callback while the native plugin waits on the UI thread.
    registration: tokio::sync::Mutex<()>,
}

struct TrayMenu<R: Runtime> {
    menu: Menu<R>,
    show: MenuItem<R>,
    capture: MenuItem<R>,
    lock: MenuItem<R>,
}

fn status<R: Runtime>(app: &AppHandle<R>) -> Status {
    app.state::<Desktop>()
        .status
        .lock()
        .map(|s| *s)
        .unwrap_or_default()
}

fn update<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut Status)) {
    let desktop = app.state::<Desktop>();
    if let Ok(mut state) = desktop.status.lock() {
        change(&mut state);
        crate::credentials::set_unlocked(state.can_capture());
        desktop.selection.cancel();
    }
    // Apply the latest state on the UI thread, never while holding the mutex.
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(items) = handle.try_state::<TrayMenu<R>>() else {
            return;
        };
        let state = status(&handle);
        let _ = items.show.set_text(if state.privacy == Privacy::Locked {
            "解锁 Vell"
        } else {
            "打开 Vell"
        });
        let _ = items.capture.set_text(state.capture_label());
        let _ = items.capture.set_enabled(state.can_capture());
        let visible = items.menu.get("vell-lock").is_some();
        if state.privacy == Privacy::Unlocked && !visible {
            let _ = items.menu.insert(&items.lock, 2);
        } else if state.privacy != Privacy::Unlocked && visible {
            let _ = items.menu.remove(&items.lock);
        }
    });
}

fn dispatch<R: Runtime>(app: &AppHandle<R>, source: Action) {
    let intent = app.state::<Desktop>().selection.begin();
    let Some(action) = status(app).resolve(source) else {
        return;
    };
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if action == Action::Lock {
        // Do not bring private content to the front before it is covered.
        update(app, |s| s.privacy = Privacy::Locked);
        let _ = window.emit("vell-lock", ());
        return;
    }
    if source == Action::Shortcut && action == Action::Capture {
        selection::shortcut(app, &window, intent);
        return;
    }
    reveal(&window, action);
}

fn raise<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

fn reveal<R: Runtime>(window: &tauri::WebviewWindow<R>, action: Action) {
    raise(window);
    match action {
        Action::Capture => {
            let _ = window.emit("vell-quick-capture", "");
        }
        Action::Quit => {
            // The same close-request handler flushes pending edits and asks
            // before discarding unsaved work. Never force an app exit here.
            let _ = window.close();
        }
        _ => {}
    }
}

#[cfg(target_os = "macos")]
fn menu_bar_icon() -> tauri::image::Image<'static> {
    // The two clockwise strokes of icons/vell.svg, without the Dock tile.
    const STROKES: [[(f32, f32); 4]; 2] = [
        [(1.5, 4.5), (10., 4.5), (20., 27.5), (11.5, 27.5)],
        [(22., 4.5), (30.5, 4.5), (21.3, 25.5), (17.1, 15.8)],
    ];
    // The tray renders at 18 pt high. Center a 15 pt mark at 2x resolution,
    // sampling subpixels to keep the diagonal gap clear on both displays.
    const WIDTH: usize = 40;
    const HEIGHT: usize = 36;
    const SAMPLES: usize = 8;
    let coord = |pixel: usize, sub: usize, size: usize| {
        let offset = (sub as f32 + 0.5) / SAMPLES as f32;
        16.0 + (pixel as f32 + offset - size as f32 / 2.0) * (23.0 / 30.0)
    };
    let mut rgba = vec![0; WIDTH * HEIGHT * 4];
    for (i, pixel) in rgba.chunks_exact_mut(4).enumerate() {
        let mut covered = 0;
        for sy in 0..SAMPLES {
            let y = coord(i / WIDTH, sy, HEIGHT);
            for sx in 0..SAMPLES {
                let x = coord(i % WIDTH, sx, WIDTH);
                let filled = STROKES.iter().any(|stroke| {
                    (0..4).all(|j| {
                        let (a, b) = stroke[j];
                        let (c, d) = stroke[(j + 1) % 4];
                        (c - a) * (y - b) >= (d - b) * (x - a)
                    })
                });
                covered += usize::from(filled);
            }
        }
        pixel[3] = (covered * 255 / (SAMPLES * SAMPLES)) as u8;
    }
    tauri::image::Image::new_owned(rgba, WIDTH as u32, HEIGHT as u32)
}

pub fn install_tray<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    // Keep shortcuts functional even when a desktop has no tray support.
    app.manage(Desktop::default());
    let show = MenuItem::with_id(app, "vell-show", "打开 Vell", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "vell-capture", "快速摘录", false, None::<&str>)?;
    let lock = MenuItem::with_id(app, "vell-lock", "锁定工作区", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "vell-quit", "退出 Vell", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &capture, &separator, &quit])?;
    let tray = TrayIconBuilder::with_id("vell-main")
        .tooltip("Vell")
        .menu(&menu);
    #[cfg(target_os = "macos")]
    let tray = tray.icon(menu_bar_icon()).icon_as_template(true);
    #[cfg(not(target_os = "macos"))]
    let tray = match app.default_window_icon() {
        Some(icon) => tray.icon(icon.clone()),
        None => tray,
    };
    // On Windows, one click opens capture and right click keeps the full menu.
    // On macOS retain the native menu bar interaction.
    #[cfg(windows)]
    let tray = tray
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                dispatch(tray.app_handle(), Action::Capture);
            }
        });
    tray.on_menu_event(|app, event| match event.id().as_ref() {
        "vell-show" => dispatch(app, Action::Show),
        "vell-capture" => dispatch(app, Action::Capture),
        "vell-lock" => dispatch(app, Action::Lock),
        "vell-quit" => dispatch(app, Action::Quit),
        _ => {}
    })
    .build(app)?;
    app.manage(TrayMenu {
        menu,
        show,
        capture,
        lock,
    });
    Ok(())
}

#[tauri::command]
pub fn set_tray_lock<R: Runtime>(
    window: Window<R>,
    enabled: bool,
    locked: bool,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err(MAIN_ONLY.into());
    }
    update(window.app_handle(), |state| {
        state.privacy = if locked {
            Privacy::Locked
        } else if enabled {
            Privacy::Unlocked
        } else {
            Privacy::Off
        };
    });
    Ok(())
}

#[tauri::command]
pub async fn set_capture_shortcut<R: Runtime>(
    window: Window<R>,
    enabled: bool,
    selection: Option<bool>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err(MAIN_ONLY.into());
    }
    let app = window.app_handle();
    let desktop = app.state::<Desktop>();
    let change = desktop.selection.suspend();
    let _guard = desktop.registration.lock().await;
    let manager = app.global_shortcut();
    if enabled != manager.is_registered(CAPTURE) {
        desktop.selection.pressed(false);
        if enabled {
            manager
                .on_shortcut(CAPTURE, |app, _, event| {
                    if app
                        .state::<Desktop>()
                        .selection
                        .pressed(event.state == ShortcutState::Pressed)
                    {
                        dispatch(app, Action::Shortcut);
                    }
                })
                .map_err(|_| "快捷键不可用，请检查是否已被其他应用占用。".to_string())?;
        } else {
            manager
                .unregister(CAPTURE)
                .map_err(|_| "未能关闭快捷键，请退出 Vell 后重试。".to_string())?;
        }
    }
    update(app, |state| state.shortcut = enabled);
    desktop
        .selection
        .configure(change, enabled && selection.unwrap_or(false));
    Ok(())
}

#[cfg(test)]
#[path = "desktop_tests.rs"]
mod tests;
