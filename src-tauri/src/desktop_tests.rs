//! Mock webview only. No system tray, clipboard, hotkey, or authentication APIs.
use super::*;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};
use tauri::{
    test::{mock_builder, mock_context, noop_assets, MockRuntime},
    Listener, RunEvent, WebviewWindowBuilder, WindowEvent,
};

fn app() -> App<MockRuntime> {
    let app = mock_builder()
        .manage(Desktop::default())
        .build(mock_context(noop_assets()))
        .unwrap();
    WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    app
}

#[cfg(target_os = "macos")]
#[test]
fn menu_bar_template_preserves_the_two_strokes_without_a_tile() {
    let image = menu_bar_icon();
    assert_eq!((image.width(), image.height()), (40, 36));
    let alpha = |x: usize, y: usize| image.rgba()[(y * 40 + x) * 4 + 3];
    for y in 0..36 {
        for x in 0..40 {
            if !(3..33).contains(&y) || x == 0 || x == 39 {
                assert_eq!(alpha(x, y), 0);
            }
        }
    }
    assert_eq!((alpha(7, 5), alpha(20, 5), alpha(32, 5)), (255, 0, 255));
    assert_eq!((alpha(17, 22), alpha(22, 22), alpha(25, 22)), (255, 0, 255));
    assert_eq!(alpha(20, 30), 255);
    assert!(image
        .rgba()
        .chunks_exact(4)
        .any(|p| (1..255).contains(&p[3])));
}

#[test]
fn loading_and_locked_capture_only_reveal_the_window() {
    for privacy in [Privacy::Loading, Privacy::Locked] {
        let state = Status {
            privacy,
            shortcut: true,
        };
        assert_eq!(state.resolve(Action::Shortcut), Some(Action::Show));
        assert_eq!(state.resolve(Action::Capture), Some(Action::Show));
        assert_eq!(state.resolve(Action::Lock), None);
        assert_eq!(state.resolve(Action::Quit), Some(Action::Quit));
        assert_eq!(state.capture_label(), "快速摘录");
    }
}

#[test]
fn turning_off_the_shortcut_keeps_manual_capture_available() {
    for privacy in [Privacy::Off, Privacy::Unlocked] {
        let mut state = Status {
            privacy,
            shortcut: true,
        };
        assert_eq!(state.resolve(Action::Shortcut), Some(Action::Capture));
        assert_ne!(state.capture_label(), "快速摘录");
        state.shortcut = false;
        assert_eq!(state.resolve(Action::Shortcut), None);
        assert_eq!(state.resolve(Action::Capture), Some(Action::Capture));
        assert_eq!(state.capture_label(), "快速摘录");
    }
}

#[test]
fn dispatch_respects_lock_changes_without_replaying_earlier_clicks() {
    let app = app();
    let main = app.get_webview_window("main").unwrap().as_ref().window();
    let events = Arc::new(Mutex::new(Vec::new()));
    for event in ["vell-quick-capture", "vell-lock"] {
        let log = events.clone();
        app.listen(event, move |_| log.lock().unwrap().push(event));
    }
    let handle = app.handle();
    dispatch(handle, Action::Capture);
    set_tray_lock(main.clone(), true, false).unwrap();
    dispatch(handle, Action::Capture);
    dispatch(handle, Action::Lock);
    set_tray_lock(main.clone(), true, true).unwrap();
    update(handle, |s| s.shortcut = true);
    dispatch(handle, Action::Capture);
    dispatch(handle, Action::Shortcut);
    dispatch(handle, Action::Lock);
    set_tray_lock(main.clone(), true, false).unwrap();
    assert_eq!(*events.lock().unwrap(), ["vell-quick-capture", "vell-lock"]);
    dispatch(handle, Action::Shortcut);
    set_tray_lock(main, false, false).unwrap();
    dispatch(handle, Action::Lock);
    assert_eq!(
        *events.lock().unwrap(),
        ["vell-quick-capture", "vell-lock", "vell-quick-capture"]
    );
}

#[test]
fn tray_quit_uses_a_cancellable_close_request() {
    let app = app();
    let count = Arc::new(AtomicUsize::new(0));
    let observed = count.clone();
    let mut ticks = 0;
    app.run_return(move |handle, event| match event {
        RunEvent::Ready => dispatch(handle, Action::Quit),
        RunEvent::WindowEvent {
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } => {
            if observed.fetch_add(1, Ordering::SeqCst) == 0 {
                api.prevent_close();
                dispatch(handle, Action::Quit);
            }
        }
        RunEvent::MainEventsCleared => {
            ticks += 1;
            assert!(
                ticks < 5,
                "mock quit did not reach the close-request handler"
            );
        }
        _ => {}
    });
    assert_eq!(count.load(Ordering::SeqCst), 2);
}
