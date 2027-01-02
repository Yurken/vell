use super::*;

const MAC: (&str, &str) = ("macos", "aarch64");
const WIN: (&str, &str) = ("windows", "x86_64");

fn fixture() -> Release {
    Release {
        tag_name: "v0.42.10".into(),
        draft: false,
        prerelease: false,
        body: Some("版本说明".into()),
        assets: [
            "latest.json",
            "Vell-v0.42.10-macOS-arm64.dmg",
            "Vell-v0.42.10-macOS-arm64.app.tar.gz",
            "Vell-v0.42.10-Windows-x64-offline-setup.exe",
            "Vell-v0.42.10-Windows-x64-compact-setup.exe",
        ]
        .into_iter()
        .map(|name| Asset {
            name: name.into(),
            state: "uploaded".into(),
            size: 1,
        })
        .collect(),
    }
}

#[test]
fn compares_stable_versions_numerically_and_never_downgrades() {
    let info = release_info(fixture(), "0.42.9", MAC, true).unwrap();
    assert_eq!(info.status, Status::Available);
    assert!(info.can_install);
    assert_eq!(info.full_bytes, Some(1));
    assert!(info.delta_bytes.is_none());
    assert_eq!(info.release_url, format!("{RELEASES}/tag/v0.42.10"));
    assert_eq!(info.notes, "版本说明");
    assert!(info
        .download_url
        .unwrap()
        .ends_with("Vell-v0.42.10-macOS-arm64.dmg"));
    for (v, status) in [("0.42.10", Status::Current), ("0.43.0", Status::Ahead)] {
        let info = release_info(fixture(), v, MAC, true).unwrap();
        assert_eq!(info.status, status);
        assert!(!info.can_install && info.download_url.is_none());
    }
    for tag in [
        "v01.2.3",
        "v2.0.0-beta",
        "v2.0.0+foo",
        "v2.0",
        "v2.0.0/../x",
    ] {
        let mut release = fixture();
        release.tag_name = tag.into();
        assert!(release_info(release, "0.1.0", WIN, true).is_err());
    }
    for draft in [false, true] {
        let mut release = fixture();
        release.prerelease = !draft;
        release.draft = draft;
        assert!(release_info(release, "0.1.0", WIN, true).is_err());
    }
}

#[test]
fn rate_limited_check_only_accepts_a_stable_vell_release_redirect() {
    let page = format!("{RELEASES}/tag/v0.43.1");
    let release = redirected_release(&page).unwrap();
    let info = release_info(release, "0.43.0", MAC, true).unwrap();
    assert_eq!(info.status, Status::Available);
    assert_eq!(info.release_url, page);
    assert!(info.download_url.is_none() && !info.can_install);
    for location in [
        page.replace("Yurken", "other"),
        page.replace("https://", "http://"),
        page.replace("/tag/", "/download/"),
        format!("{page}-beta.1"),
        format!("{page}?redirect=1"),
        format!("{page}/extra"),
    ] {
        assert!(redirected_release(&location).is_err());
    }
}

#[test]
fn matches_only_uploaded_assets_for_this_platform_and_build() {
    let mut mac = fixture();
    mac.assets[1].name = "Vell-v0.42.10-macOS-arm64.zip".into();
    let info = release_info(mac, "0.1.0", MAC, true).unwrap();
    assert!(info.can_install && info.download_url.is_none());
    let info = release_info(fixture(), "0.1.0", WIN, true).unwrap();
    assert!(info.can_install);
    assert!(info
        .download_url
        .unwrap()
        .ends_with("Windows-x64-compact-setup.exe"));
    let mut release = fixture();
    release.assets.last_mut().unwrap().state = "starter".into();
    let info = release_info(release, "0.1.0", WIN, true).unwrap();
    assert!(!info.can_install);
    assert!(info
        .download_url
        .unwrap()
        .ends_with("Windows-x64-offline-setup.exe"));
    let mut release = fixture();
    release.assets[0].size = 0;
    let info = release_info(release, "0.1.0", MAC, true).unwrap();
    assert!(!info.can_install && info.download_url.is_some());
    assert!(info.full_bytes.is_none());
    assert!(
        !release_info(fixture(), "0.1.0", MAC, false)
            .unwrap()
            .can_install
    );
    let info = release_info(fixture(), "0.1.0", ("macos", "x86_64"), true).unwrap();
    assert!(!info.can_install && info.download_url.is_none());
}

#[test]
fn rejects_changed_version_or_target_and_untrusted_manifest_links() {
    let next = "9999.10.2";
    let mac = format!("{RELEASES}/download/v{next}/Vell-v{next}-macOS-arm64.app.tar.gz");
    let win = format!("{RELEASES}/download/v{next}/Vell-v{next}-Windows-x64-compact-setup.exe");
    validate_package(next, next, &mac, MAC).unwrap();
    validate_package(next, next, &win, WIN).unwrap();
    assert!(validate_package(next, CURRENT, &mac, MAC).is_err());
    assert!(validate_package(next, next, &win, MAC).is_err());
    assert!(validate_package(next, next, &mac.replace("Yurken", "other"), MAC).is_err());
    assert!(validate_package(next, next, &format!("{mac}?query"), MAC).is_err());
    assert!(validate_package(CURRENT, CURRENT, &mac.replace(next, CURRENT), MAC).is_err());
}

#[tokio::test]
#[ignore = "Read-only smoke test against the public GitHub release, no download or installation"]
async fn live_github_release() {
    let info = release_info(latest().await.unwrap(), CURRENT, TARGET, false).unwrap();
    println!(
        "Vell {} · GitHub {} · {:?}",
        info.current_version, info.latest_version, info.status
    );
    assert!(info.release_url.starts_with(RELEASES));
}

// Signed "test update" with scripts/release-updates.mjs and a disposable key.
// Exercise the same plugin as production, stopping before any installation.
#[cfg(debug_assertions)]
#[tokio::test]
async fn updater_accepts_signed_bytes_and_rejects_tampering_and_version_replay() {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };

    let mut context = mock_context(noop_assets());
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let mut updater = config["plugins"]["updater"].clone();
    updater["pubkey"] = json!("dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEZGQTUwRDM3NkJCMjNGN0MKUldSOFA3SnJOdzJsLzl4ZTFRV0Vua3ltdWMrSEtFcWo4RVFQamhtYTA4dHc5ajFiVzZTa2F5czEK");
    let signature = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSOFA3SnJOdzJsLzlJclF5b2dJRFBUeGpoK1RSK09tcVJRLzM4aEd3RWRPSG5ZSmxndllxeHVGSWFENGorZXlSZm1yNnRpY3prQjNVTDVJeXFoaW9HV1IybkMzalFjWlF3PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjQ0MzM4CWZpbGU6VmVsbC12MS4yLjMtbWFjT1MtYXJtNjQuYXBwLnRhci5negl2ZXJzaW9uOjEuMi4zCkNFTC82UjFROUU2V01rOGxXMUNGMW8xTFQxOFM1czJnTkFGRmM2RVBOODhPUWY3ZXJRUkJrTDVQekhmbFEvdUJadkFRb05OZEIwVXlwaDZRTWZTMUNBPT0K";
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    assert_eq!(updater["requireSignedVersion"], true);
    updater["endpoints"] = json!([format!("{base}/latest.json")]);
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), updater);
    let app = mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap();
    let updater = app
        .updater_builder()
        .target("darwin-aarch64")
        .no_proxy()
        .timeout(Duration::from_secs(4))
        .build()
        .unwrap();

    for (version, body, success) in [
        ("1.2.3", "test update", true),
        ("1.2.3", "changed", false),
        ("1.2.4", "test update", false),
    ] {
        let manifest = json!({
            "version": version,
            "platforms": {
                "darwin-aarch64": { "signature": signature, "url": format!("{base}/asset") },
                "windows-x86_64": { "signature": signature, "url": format!("{base}/asset") }
            }
        })
        .to_string();
        let serve = async {
            for data in [manifest.as_str(), body] {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = [0; 4096];
                stream.read_exact(&mut buf[..4]).await.unwrap();
                assert_eq!(&buf[..4], b"GET ");
                let _ = stream.read(&mut buf).await.unwrap();
                let reply = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",
                    data.len()
                );
                stream.write_all(reply.as_bytes()).await.unwrap();
            }
        };
        let fetch = async {
            let update = updater.check().await.unwrap().unwrap();
            let result = update.download(|_, _| {}, || {}).await;
            assert_eq!(result.is_ok(), success, "{result:?}");
        };
        tokio::time::timeout(Duration::from_secs(8), async { tokio::join!(serve, fetch) })
            .await
            .unwrap();
    }
}
