//! Synthetic metadata, mock windows, and local channels only. Never call the OS reader.
use super::*;
use crate::desktop::{dispatch, set_tray_lock, update, Desktop};
use std::sync::{mpsc, Mutex};
use tauri::{
    test::{mock_builder, mock_context, noop_assets},
    Listener, WebviewWindowBuilder,
};

#[test]
fn confirms_both_window_and_process_before_routing() {
    let vell = Front {
        pid: std::process::id(),
        window: 1,
    };
    let other = Front {
        pid: vell.pid + 1,
        window: 2,
    };
    for enabled in [true, false] {
        assert_eq!(route(Some(true), Some(vell), enabled), Route::Reader);
        assert_eq!(route(Some(true), Some(other), enabled), Route::Blank);
        assert_eq!(route(Some(false), Some(vell), enabled), Route::Blank);
        assert_eq!(route(None, Some(other), enabled), Route::Blank);
        assert_eq!(route(Some(true), None, enabled), Route::Blank);
        assert_eq!(route(Some(false), None, enabled), Route::Blank);
    }
    assert_eq!(route(Some(false), Some(other), false), Route::Blank);
    assert_eq!(
        route(Some(false), Some(other), true),
        Route::External(other)
    );
}

#[test]
fn press_edges_and_text_limits() {
    let gate = Gate::default();
    assert!(gate.pressed(true));
    assert!(!gate.pressed(true));
    assert!(!gate.pressed(false));
    assert!(gate.pressed(true));
    assert!(allowed("  实验结果\nA\tB\r\n"));
    assert!(allowed(&"🙌".repeat(LIMIT / 2)));
    for invalid in ["\0sample", " \t\n", "x\u{7f}", &"🙌".repeat(LIMIT / 2 + 1)] {
        assert!(!allowed(invalid));
    }
}

#[tokio::test]
async fn no_background_read_or_saved_result_after_opt_out_lock_or_another_action() {
    let gate = Arc::new(Gate::default());
    let intent = gate.begin();
    assert!(intent.request(|_| panic!("disabled")).await.is_none());
    gate.configure(gate.suspend(), true);
    assert!(!intent.may_read());
    let click = gate.begin();
    let next = gate.begin();
    assert!(!click.current());
    assert!(next
        .request(|request| {
            request.gate.cancel();
            Some("obsolete".into())
        })
        .await
        .is_none());
    let after = gate.begin();
    gate.configure(gate.suspend(), false);
    gate.configure(gate.suspend(), true);
    assert!(!after.current());
    assert!(after.request(|_| panic!("cancelled")).await.is_none());
}

#[tokio::test]
async fn timeout_holds_single_worker_lease_and_discards_late_reply() {
    let gate = Arc::new(Gate::default());
    gate.configure(gate.suspend(), true);
    let click = gate.begin();
    let (send, wait) = mpsc::channel::<()>();
    let value = click
        .request(move |_| {
            let _ = wait.recv_timeout(Duration::from_secs(2));
            Some("late".into())
        })
        .await;
    assert!(value.is_none());
    assert!(!click.may_read());
    assert!(gate.busy.load(SeqCst));
    assert!(gate.begin().request(|_| panic!("busy")).await.is_none());
    send.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(2), async {
        while gate.busy.load(SeqCst) {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(
        gate.begin()
            .request(|_| Some("fresh".into()))
            .await
            .as_deref(),
        Some("fresh")
    );
}

#[test]
fn only_internal_shortcuts_notify_reader_and_lock_never_replays_pending_text() {
    let app = mock_builder()
        .manage(Desktop::default())
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let main = window.as_ref().window();
    let handle = app.handle();
    let gate = app.state::<Desktop>().selection.clone();
    set_tray_lock(main.clone(), true, false).unwrap();
    update(handle, |s| s.shortcut = true);
    let events = Arc::new(Mutex::new(Vec::new()));
    for name in ["vell-reader-capture", "vell-quick-capture"] {
        let events = events.clone();
        window.listen(name, move |event| {
            events
                .lock()
                .unwrap()
                .push((name, event.payload().to_owned()))
        });
    }
    activate(handle, &window, gate.begin(), Route::Reader);
    gate.configure(gate.suspend(), true);
    deliver(&window, &gate.begin(), Some("摘录".into()));
    dispatch(handle, Action::Capture);
    let previous = gate.begin();
    set_tray_lock(main.clone(), true, true).unwrap();
    set_tray_lock(main, true, false).unwrap();
    deliver(&window, &previous, Some("stale".into()));
    deliver(&window, &gate.begin(), None);
    assert_eq!(
        *events.lock().unwrap(),
        [
            ("vell-reader-capture", "null".into()),
            ("vell-quick-capture", "\"摘录\"".into()),
            ("vell-quick-capture", "\"\"".into()),
            ("vell-quick-capture", "\"\"".into()),
        ]
    );
}

#[test]
fn a_late_registration_cannot_override_a_newer_opt_out() {
    let gate = Arc::new(Gate::default());
    let first = gate.suspend();
    let off = gate.suspend();
    gate.configure(first, true);
    assert!(!gate.begin().may_read());
    gate.configure(off, false);
    gate.configure(first, true);
    assert!(!gate.begin().may_read());
    let next = gate.suspend();
    let earlier = gate.begin();
    gate.configure(next, true);
    assert!(!earlier.may_read());
    assert!(gate.begin().may_read());
}
