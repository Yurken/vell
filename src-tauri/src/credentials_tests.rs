use super::*;
use serde_json::json;
use std::cell::{Cell, RefCell};

const KEY: &str = "test-fixture-only";
#[derive(Default)]
struct Fake<'a> {
    value: RefCell<Option<(String, String)>>,
    reads: Cell<usize>,
    on_read: Option<&'a dyn Fn()>,
}
impl Vault for Fake<'_> {
    fn read(&self, account: &str) -> Result<String, String> {
        self.reads.set(self.reads.get() + 1);
        if let Some(action) = self.on_read {
            action();
        }
        self.value
            .borrow()
            .as_ref()
            .filter(|(name, _)| name == account)
            .map(|(_, text)| text.clone())
            .ok_or_else(|| MISSING.into())
    }
    fn store(&self, account: &str, secret: &str) -> Result<(), String> {
        self.value
            .replace(Some((account.to_string(), secret.to_string())));
        Ok(())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        if !self
            .value
            .borrow()
            .as_ref()
            .is_some_and(|(name, _)| name == account)
        {
            return Err(MISSING.into());
        }
        self.value.replace(None);
        Ok(())
    }
}
fn endpoint() -> Endpoint {
    Endpoint {
        provider: "openai".into(),
        base_url: "https://example.invalid/v1".into(),
        model: "test-model".into(),
    }
}
fn unlocked() -> Mutex<Session> {
    Mutex::new(Session {
        unlocked: true,
        ..Default::default()
    })
}
fn request(token: &str) -> Value {
    json!({"baseUrl":endpoint().base_url,"provider":endpoint().provider,"model":endpoint().model,"apiKey":"","credentialToken":token})
}
fn save(session: &Mutex<Session>, vault: &impl Vault) -> String {
    configure(session, vault, Action::Store, endpoint(), Some(KEY.into()))
        .unwrap()
        .unwrap()
}

#[test]
fn opt_in_grant_is_exact_and_not_forwarded() {
    let session = unlocked();
    let vault = Fake::default();
    let token = save(&session, &vault);
    assert!(!token.contains(KEY));
    let mut plain = json!({"apiKey":"transient"});
    attach(&session, &vault, &mut plain).unwrap();
    assert_eq!(plain["apiKey"], "transient");
    for (field, value) in [
        ("baseUrl", "https://example.invalid/v1/"),
        ("baseUrl", "https://example.invalid.other/v1"),
        ("provider", "responses"),
        ("model", "test-model-2"),
        ("credentialToken", "unknown"),
        ("apiKey", "explicit"),
    ] {
        let mut input = request(&token);
        input[field] = json!(value);
        assert!(attach(&session, &vault, &mut input).is_err());
    }
    assert_eq!(vault.reads.get(), 0);
    let mut input = request(&token);
    attach(&session, &vault, &mut input).unwrap();
    assert!(input.get("credentialToken").is_none());
    assert_eq!(input["apiKey"], KEY);
}

#[test]
fn restarting_requires_consent_and_changed_or_removed_credentials_are_rejected() {
    let vault = Fake::default();
    let token = save(&unlocked(), &vault);
    let session = unlocked();
    assert!(attach(&session, &vault, &mut request(&token)).is_err());
    assert_eq!(vault.reads.get(), 0);
    let grant = configure(&session, &vault, Action::Use, endpoint(), None)
        .unwrap()
        .unwrap();
    attach(&session, &vault, &mut request(&grant)).unwrap();
    vault
        .store(&endpoint().account().unwrap(), "changed-fixture")
        .unwrap();
    assert!(attach(&session, &vault, &mut request(&grant)).is_err());
    assert!(
        configure(&session, &vault, Action::Delete, endpoint(), None)
            .unwrap()
            .is_none()
    );
    assert!(vault.value.borrow().is_none());
    assert!(attach(&session, &vault, &mut request(&grant)).is_err());
    assert!(configure(&session, &vault, Action::Use, endpoint(), None).is_err());
}

#[test]
fn lock_or_revoke_during_native_prompt_never_returns_a_grant_or_attaches_a_key() {
    let session = unlocked();
    let invalidate = || session.lock().unwrap().clear();
    let vault = Fake {
        on_read: Some(&invalidate),
        ..Default::default()
    };
    let mut input = request(&save(&session, &vault));
    assert!(attach(&session, &vault, &mut input).is_err());
    assert_eq!(input["apiKey"], "");
    assert!(configure(&session, &vault, Action::Use, endpoint(), None).is_err());
    session.lock().unwrap().unlocked = false;
    assert!(configure(&session, &vault, Action::Delete, endpoint(), None).is_err());
    assert!(vault.value.borrow().is_some());
}

#[test]
fn validates_storage_inputs_without_disclosing_secrets() {
    let session = unlocked();
    let vault = Fake::default();
    for url in [
        "http://service.invalid",
        "https://u:p@host.invalid",
        "https://service.invalid/?key=x",
        "https://host.invalid/test-fixture-only",
        "file:///tmp",
    ] {
        let config = Endpoint {
            base_url: url.into(),
            ..endpoint()
        };
        let err = configure(&session, &vault, Action::Store, config, Some(KEY.into())).unwrap_err();
        assert!(!err.contains(KEY));
    }
    for key in [
        String::new(),
        "invalid\nheader".into(),
        "x".repeat(MAX_BYTES + 1),
    ] {
        assert!(configure(&session, &vault, Action::Store, endpoint(), Some(key)).is_err());
    }
    assert!(vault.value.borrow().is_none());
    assert_eq!(vault.reads.get(), 0);
}
