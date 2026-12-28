//! All tests use synthetic outcomes. No test invokes either operating-system
//! authentication function, even when run on a machine with a configured device.
use super::*;
use serde_json::json;

fn future() -> Instant {
    Instant::now() + Duration::from_secs(1)
}
#[test]
fn preflight_never_opens_a_prompt_or_grants_access() {
    for status in [
        Status::Available,
        Status::Busy,
        Status::Disabled,
        Status::NotConfigured,
        Status::Unsupported,
        Status::Unavailable,
    ] {
        let result = decide(
            status,
            None,
            future(),
            || panic!("preflight must not require focus"),
            |_, _| panic!("unexpected prompt"),
        );
        assert_eq!(result, Outcome::Status(status));
        assert!(result.verification().is_err());
    }
}
#[test]
fn unavailable_or_lost_focus_cannot_start_authentication() {
    for status in [
        Status::NotConfigured,
        Status::Disabled,
        Status::Unsupported,
        Status::Busy,
        Status::Unavailable,
    ] {
        let result = decide(
            status,
            Some(Purpose::Enable),
            future(),
            || true,
            |_, _| panic!("unsupported prompt"),
        );
        assert_eq!(result, Outcome::Status(status));
    }
    assert_eq!(
        decide(
            Status::Available,
            Some(Purpose::Unlock),
            future(),
            || false,
            |_, _| panic!("hidden window")
        ),
        Outcome::Inactive
    );
    assert_eq!(
        decide(
            Status::Available,
            Some(Purpose::Disable),
            Instant::now(),
            || true,
            |_, _| panic!("expired request")
        ),
        Outcome::Timeout
    );
}
#[test]
fn fixed_prompts_distinguish_explicit_success_from_failure_and_cancellation() {
    for action in ["enable", "unlock", "disable"] {
        let purpose: Purpose = serde_json::from_value(json!(action)).unwrap();
        let result = decide(
            Status::Available,
            Some(purpose),
            future(),
            || true,
            |reason, _| {
                assert_eq!(purpose, reason);
                assert!(!reason.reason().is_empty());
                Outcome::Verified
            },
        );
        assert_eq!(result.verification(), Ok(true));
    }
    assert!(serde_json::from_value::<Purpose>(json!("custom prompt")).is_err());
    assert_eq!(
        serde_json::to_value(Status::NotConfigured).unwrap(),
        json!("notConfigured")
    );
    assert_eq!(Outcome::Cancelled.verification(), Ok(false));
    for denied in [Outcome::Inactive, Outcome::Timeout, Outcome::Rejected] {
        assert!(denied.verification().is_err());
    }
}
#[tokio::test]
async fn concurrent_and_late_callbacks_fail_closed() {
    let gate = Arc::new(Semaphore::new(1));
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let first = run(gate.clone(), Duration::from_millis(15), move |_, _| {
        let _ = rx.recv_timeout(Duration::from_secs(3));
        Outcome::Verified
    })
    .await;
    assert_eq!(first, Outcome::Timeout);
    let next = run(gate.clone(), PREFLIGHT, |_, _| panic!("second verifier")).await;
    assert_eq!(next, Outcome::Status(Status::Busy));
    tx.send(()).unwrap();
    let guard = tokio::time::timeout(Duration::from_secs(2), gate.acquire())
        .await
        .unwrap()
        .unwrap();
    drop(guard);
    assert_eq!(
        run(gate, PREFLIGHT, |_, _| Outcome::Cancelled).await,
        Outcome::Cancelled
    );
}
