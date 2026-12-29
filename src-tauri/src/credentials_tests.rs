use super::*;
use serde_json::json;
use std::sync::Arc;

const KEY: &str = "test-fixture-only";

async fn fixture() -> (tempfile::TempDir, Storage, Access) {
    let dir = tempfile::tempdir().unwrap();
    let storage = Storage::open(&dir.path().join("vell.sqlite3"))
        .await
        .unwrap();
    let access = Access::default();
    access.set_unlocked(true);
    (dir, storage, access)
}

fn endpoint(legacy: bool) -> Endpoint {
    Endpoint {
        provider: "openai".into(),
        base_url: "https://example.invalid/v1".into(),
        model: "test-model".into(),
        legacy,
    }
}

fn request(mode: &str) -> Value {
    let config = endpoint(false);
    json!({"provider":config.provider,"model":config.model,"baseUrl":config.base_url,"apiKey":"","localKey":mode})
}

fn no_import(_: &str) -> Result<Option<String>, String> {
    panic!("unexpected access to a legacy system credential")
}

#[tokio::test]
async fn encrypted_keys_survive_restart_and_are_only_used_for_the_exact_profile() {
    let (dir, storage, access) = fixture().await;
    assert_eq!(
        access
            .configure(&storage, Action::Load, endpoint(false), None, no_import)
            .await,
        Ok(None)
    );
    assert_eq!(
        access
            .configure(
                &storage,
                Action::Store,
                endpoint(false),
                Some(KEY.into()),
                no_import
            )
            .await,
        Ok(None)
    );
    let account = endpoint(false).account().unwrap();
    let bytes = stored(&storage, &account).await.unwrap().unwrap().unwrap();
    assert!(!bytes.windows(KEY.len()).any(|s| s == KEY.as_bytes()));
    for name in ["vell.sqlite3", "vell.sqlite3-wal"] {
        let data = std::fs::read(dir.path().join(name)).unwrap();
        assert!(!data.windows(KEY.len()).any(|s| s == KEY.as_bytes()));
    }
    storage.db.close().await;
    let reopened = Storage::open(&dir.path().join("vell.sqlite3"))
        .await
        .unwrap();
    assert_eq!(
        access
            .configure(&reopened, Action::Load, endpoint(false), None, no_import)
            .await
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    let mut task = request("saved");
    access
        .attach(&reopened, &mut task, no_import)
        .await
        .unwrap();
    assert_eq!(task["apiKey"], KEY);
    assert!(task.get("localKey").is_none());
    for (field, value) in [
        ("baseUrl", "https://example.invalid/v1/"),
        ("baseUrl", "https://example.invalid.other/v1"),
        ("provider", "responses"),
        ("model", "test-model-2"),
    ] {
        let mut other = request("saved");
        other[field] = json!(value);
        assert_eq!(
            access.attach(&reopened, &mut other, no_import).await,
            Err(MISSING.into())
        );
        assert_eq!(other["apiKey"], "");
    }
}

#[tokio::test]
async fn import_legacy_only_once_and_do_not_revive_a_cleared_key() {
    let (_dir, storage, access) = fixture().await;
    let import = |account: &str| {
        assert_eq!(account, endpoint(false).account().unwrap());
        Ok(Some(KEY.to_owned()))
    };
    let mut task = request("legacy");
    let (load, attach) = tokio::join!(
        access.configure(&storage, Action::Load, endpoint(true), None, import),
        access.attach(&storage, &mut task, no_import)
    );
    assert_eq!(load.unwrap().as_deref(), Some(KEY));
    attach.unwrap();
    assert_eq!(task["apiKey"], KEY);
    assert_eq!(
        access
            .configure(&storage, Action::Delete, endpoint(true), None, no_import)
            .await,
        Ok(None)
    );
    assert_eq!(
        access
            .configure(&storage, Action::Load, endpoint(true), None, no_import)
            .await,
        Ok(None)
    );
    let mut empty = request("legacy");
    access
        .attach(&storage, &mut empty, no_import)
        .await
        .unwrap();
    assert_eq!(empty["apiKey"], "");
    assert_eq!(
        access
            .attach(&storage, &mut request("saved"), no_import)
            .await,
        Err(MISSING.into())
    );
}

#[tokio::test]
async fn missing_legacy_entry_is_cached_but_read_errors_are_not_silenced() {
    let (_dir, storage, access) = fixture().await;
    let mut task = request("legacy");
    assert_eq!(
        access
            .attach(&storage, &mut task, |_| Err(FAILED.into()))
            .await,
        Err(FAILED.into())
    );
    assert_eq!(task["apiKey"], "");
    assert_eq!(
        access
            .configure(&storage, Action::Load, endpoint(true), None, |_| Ok(None))
            .await,
        Ok(None)
    );
    access
        .attach(&storage, &mut request("legacy"), no_import)
        .await
        .unwrap();
}

#[tokio::test]
async fn lock_during_a_legacy_prompt_invalidates_the_read_even_after_unlock() {
    let (_dir, storage, access) = fixture().await;
    let access = Arc::new(access);
    let during_prompt = access.clone();
    let mut task = request("legacy");
    let result = access
        .attach(&storage, &mut task, move |_| {
            during_prompt.set_unlocked(false);
            during_prompt.set_unlocked(true);
            Ok(Some(KEY.into()))
        })
        .await;
    assert_eq!(result, Err(DENIED.into()));
    assert_eq!(task["apiKey"], "");
    assert_eq!(
        stored(&storage, &endpoint(true).account().unwrap())
            .await
            .unwrap(),
        None
    );
    access.set_unlocked(false);
    for action in [Action::Store, Action::Load, Action::Delete] {
        assert_eq!(
            access
                .configure(&storage, action, endpoint(true), None, no_import)
                .await,
            Err(DENIED.into())
        );
    }
}

#[tokio::test]
async fn no_implicit_lookup_or_mixed_credential_sources() {
    let (_dir, storage, access) = fixture().await;
    access.set_unlocked(false);
    for task in [
        json!({"apiKey":"temporary"}),
        json!({"apiKey":""}),
        json!({"provider":"codex"}),
    ] {
        let mut copy = task.clone();
        access.attach(&storage, &mut copy, no_import).await.unwrap();
        assert_eq!(copy, task);
    }
    access.set_unlocked(true);
    for (field, value) in [
        ("credentialToken", "old-token"),
        ("localKey", "invalid"),
        ("apiKey", "explicit"),
        ("provider", "codex"),
    ] {
        let mut task = request("saved");
        task[field] = json!(value);
        assert_eq!(
            access.attach(&storage, &mut task, no_import).await,
            Err(INVALID.into())
        );
    }
}

#[tokio::test]
async fn validates_storage_inputs_without_disclosing_secrets() {
    let (_dir, storage, access) = fixture().await;
    for url in [
        "http://service.invalid",
        "https://u:p@host.invalid",
        "https://service.invalid/?key=x",
        "https://host.invalid/test-fixture-only",
        "file:///tmp",
    ] {
        let config = Endpoint {
            base_url: url.into(),
            ..endpoint(false)
        };
        let err = access
            .configure(&storage, Action::Store, config, Some(KEY.into()), no_import)
            .await
            .unwrap_err();
        assert!(!err.contains(KEY));
    }
    for key in [
        String::new(),
        "invalid\nheader".into(),
        "x".repeat(MAX_BYTES + 1),
    ] {
        assert!(access
            .configure(
                &storage,
                Action::Store,
                endpoint(false),
                Some(key),
                no_import
            )
            .await
            .is_err());
    }
    assert_eq!(
        stored(&storage, &endpoint(false).account().unwrap())
            .await
            .unwrap(),
        None
    );
}
