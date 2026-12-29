use super::*;
use crate::ipc_tests::call;
use serde_json::json;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};
use tauri::{
    test::{mock_builder, mock_context, noop_assets, MockRuntime},
    Listener, RunEvent, WebviewWindow,
};

#[tauri::command]
fn app_data() -> &'static str {
    "private"
}

fn app() -> App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    context.config_mut().app.windows =
        serde_json::from_value(config["app"]["windows"].clone()).unwrap();
    assert!(!context
        .config()
        .app
        .windows
        .iter()
        .any(|w| w.label == MAIN && w.create));
    mock_builder()
        .on_window_event(window_event)
        .invoke_handler(main_only(tauri::generate_handler![
            close_side_panel,
            app_data
        ]))
        .build(context)
        .unwrap()
}

fn child(app: &App<MockRuntime>) -> WebviewWindow<MockRuntime> {
    WebviewWindowBuilder::new(
        app,
        PANEL,
        WebviewUrl::External("about:blank".parse().unwrap()),
    )
    .build()
    .unwrap()
}

#[test]
fn only_a_single_blank_panel_can_open_from_a_live_main() {
    let app = app();
    let url = Url::parse("about:blank").unwrap();
    assert!(!can_open(app.handle(), &url));
    create_main(&app).unwrap();
    assert!(can_open(app.handle(), &url));
    for other in [
        "about:blank?q=1",
        "about:blank#fragment",
        "about:srcdoc",
        "https://example.org",
        "tauri://localhost/",
        "file:///tmp/report.pdf",
        "data:text/html,other",
    ] {
        assert!(!can_open(app.handle(), &Url::parse(other).unwrap()));
    }
    child(&app);
    assert!(!can_open(app.handle(), &url));
}

#[test]
fn panel_cannot_call_custom_commands_and_main_close_is_idempotent() {
    let app = app();
    create_main(&app).unwrap();
    let main = app.get_webview_window(MAIN).unwrap();
    assert!(call(&main, "close_side_panel", json!({})).is_ok());
    assert_eq!(call(&main, "app_data", json!({})).unwrap(), "private");
    let panel = child(&app);
    assert!(call(&panel, "app_data", json!({})).is_err());
    assert!(call(&panel, "close_side_panel", json!({})).is_err());
    assert!(close_side_panel(panel.as_ref().window()).is_err());
    assert!(call(&main, "close_side_panel", json!({})).is_ok());
}

#[test]
fn native_destruction_notifies_only_main() {
    let app = app();
    create_main(&app).unwrap();
    let main = app.get_webview_window(MAIN).unwrap();
    let panel = child(&app);
    let count = Arc::new(AtomicUsize::new(0));
    let observed = count.clone();
    main.listen(CLOSED, move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    panel.listen(CLOSED, |_| {
        panic!("panel received its own close notification")
    });
    // The mock runtime does not synthesize Destroyed on native teardown.
    window_event(&panel.as_ref().window(), &WindowEvent::Focused(false));
    assert_eq!(count.load(Ordering::Relaxed), 0);
    window_event(&panel.as_ref().window(), &WindowEvent::Destroyed);
    assert_eq!(count.load(Ordering::Relaxed), 1);
}

#[test]
fn destroying_main_releases_the_last_panel() {
    let app = app();
    create_main(&app).unwrap();
    let main = app.get_webview_window(MAIN).unwrap();
    child(&app);
    window_event(&main.as_ref().window(), &WindowEvent::Destroyed);
    app.run_return(move |_, event| match event {
        RunEvent::Ready => main.destroy().unwrap(),
        RunEvent::MainEventsCleared => panic!("orphaned panel prevented exit"),
        _ => {}
    });
}
