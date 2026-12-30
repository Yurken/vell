//! Only GitHub's stable Vell release is eligible. The webview never supplies
//! an endpoint, a public key, an installer path, or bytes to install.
use reqwest::{redirect::Policy, Client, StatusCode};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{cmp::Ordering, sync::Mutex, time::Duration};
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::oneshot;

mod delta;

const API: &str = "https://api.github.com/repos/Yurken/vell/releases/latest";
const RELEASES: &str = "https://github.com/Yurken/vell/releases";
const CURRENT: &str = env!("CARGO_PKG_VERSION");
const INVALID: &str = "GitHub 发布信息无效，请稍后重试。";
const RECHECK: &str = "更新包与所选版本不符，请重新检查更新。";
const BUSY: &str = "已有更新正在处理。";
const LOCKED: &str = "请先解锁 Vell。";
const TARGET: (&str, &str) = (std::env::consts::OS, std::env::consts::ARCH);

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    state: String,
    size: u64,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Status {
    Available,
    Current,
    Ahead,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current_version: String,
    latest_version: String,
    status: Status,
    release_url: String,
    download_url: Option<String>,
    notes: String,
    can_install: bool,
    full_bytes: Option<u64>,
    delta_bytes: Option<u64>,
}

fn stable(version: &str) -> Result<Version, &'static str> {
    let v = Version::parse(version).map_err(|_| INVALID)?;
    if !v.pre.is_empty() || !v.build.is_empty() {
        return Err(INVALID);
    }
    Ok(v)
}

fn package(version: &str, target: (&str, &str)) -> Option<String> {
    let suffix = match target {
        ("macos", "aarch64") => "macOS-arm64.app.tar.gz",
        ("windows", "x86_64") => "Windows-x64-compact-setup.exe",
        _ => return None,
    };
    Some(format!("Vell-v{version}-{suffix}"))
}

fn release_info(
    release: Release,
    current: &str,
    target: (&str, &str),
    signed_build: bool,
) -> Result<UpdateInfo, &'static str> {
    if release.draft || release.prerelease {
        return Err(INVALID);
    }
    let tag = &release.tag_name;
    let version = tag.strip_prefix('v').ok_or(INVALID)?;
    let status = match stable(version)?.cmp(&stable(current)?) {
        Ordering::Greater => Status::Available,
        Ordering::Equal => Status::Current,
        Ordering::Less => Status::Ahead,
    };
    let available = status == Status::Available;
    let uploaded_size = |name: &str| {
        release
            .assets
            .iter()
            .find(|asset| asset.name == name && asset.state == "uploaded" && asset.size > 0)
            .map(|asset| asset.size)
    };
    let installers: &[&str] = match target {
        ("macos", "aarch64") => &["macOS-arm64.zip"],
        ("windows", "x86_64") => &[
            "Windows-x64-compact-setup.exe",
            "Windows-x64-offline-setup.exe",
        ],
        _ => &[],
    };
    let download_url = installers.iter().find_map(|suffix| {
        let name = format!("Vell-{tag}-{suffix}");
        (available && uploaded_size(&name).is_some())
            .then(|| format!("{RELEASES}/download/{tag}/{name}"))
    });
    let full_bytes = package(version, target)
        .filter(|_| available && signed_build && uploaded_size("latest.json").is_some())
        .and_then(|name| uploaded_size(&name));
    Ok(UpdateInfo {
        full_bytes,
        delta_bytes: None,
        current_version: current.into(),
        latest_version: version.into(),
        status,
        release_url: format!("{RELEASES}/tag/{tag}"),
        download_url,
        notes: release
            .body
            .unwrap_or_default()
            .chars()
            .take(4000)
            .collect(),
        can_install: full_bytes.is_some(),
    })
}

// On a shared network the anonymous REST quota can run out. GitHub also
// publishes the stable tag as a redirect. Never follow the supplied URL.
fn redirected_release(location: &str) -> Result<Release, &'static str> {
    let tag = location
        .strip_prefix(&format!("{RELEASES}/tag/"))
        .ok_or(INVALID)?;
    stable(tag.strip_prefix('v').ok_or(INVALID)?)?;
    Ok(Release {
        tag_name: tag.into(),
        draft: false,
        prerelease: false,
        body: None,
        assets: Vec::new(),
    })
}

async fn latest() -> Result<Release, &'static str> {
    let client = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("Vell/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "无法初始化更新检查。")?;
    let mut response = client
        .get(API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| "无法连接 GitHub，请检查网络后重试。")?;
    match response.status() {
        StatusCode::OK => (),
        StatusCode::NOT_FOUND => return Err("GitHub 上还没有可用的正式版。"),
        StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            let limited = "GitHub 限制了请求，请稍后重试。";
            let page = client
                .head(format!("{RELEASES}/latest"))
                .send()
                .await
                .map_err(|_| limited)?;
            if !page.status().is_redirection() {
                return Err(limited);
            }
            let location = page
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|header| header.to_str().ok())
                .ok_or(limited)?;
            return redirected_release(location);
        }
        _ => return Err("GitHub 暂不可用，请稍后重试。"),
    }
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "更新检查中断，请重试。")?
    {
        if body.len() + chunk.len() > 1024 * 1024 {
            return Err(INVALID);
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| INVALID)
}

fn installed_build(app: &AppHandle) -> bool {
    !cfg!(debug_assertions)
        && app.config().plugins.0["updater"]["pubkey"]
            .as_str()
            .is_some_and(|key| !key.trim().is_empty())
        && (!cfg!(target_os = "macos")
            || std::env::current_exe()
                .is_ok_and(|path| path.ends_with("Vell.app/Contents/MacOS/vell")))
}

#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<UpdateInfo, &'static str> {
    if !crate::desktop::unlocked(&app) {
        return Err(LOCKED);
    }
    let release = latest().await?;
    let signed = installed_build(&app);
    let missing_assets = release.assets.is_empty();
    let mut info = release_info(release, CURRENT, TARGET, signed)?;
    // The manifest identifies the delta for this exact installed executable.
    if (missing_assets || info.can_install)
        && signed
        && info.status == Status::Available
        && package(&info.latest_version, TARGET).is_some()
    {
        if let Ok(update) = checked_update(&app, &info.latest_version).await {
            info.can_install = true;
            let (full, delta) = delta::plan(&update).await;
            if info.full_bytes.is_none() || info.full_bytes == full {
                info.delta_bytes = delta.map(|plan| plan.size);
            }
            info.full_bytes = info.full_bytes.or(full);
        } else {
            info.can_install = false;
        }
    }
    Ok(info)
}

// A cancelled download cannot publish bytes. Only a verified full download
// or a verified reconstruction can cross the install confirmation.
#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    Downloading(Option<oneshot::Sender<()>>),
    Ready(Box<Update>, Vec<u8>),
    Installing,
}

#[derive(Default)]
pub struct UpdateState(Mutex<Phase>);

fn validate_package(
    requested: &str,
    version: &str,
    url: &str,
    target: (&str, &str),
) -> Result<(), &'static str> {
    let name = package(requested, target).ok_or(RECHECK)?;
    if stable(requested)? <= stable(CURRENT)?
        || version != requested
        || url != format!("{RELEASES}/download/v{requested}/{name}")
    {
        return Err(RECHECK);
    }
    Ok(())
}

async fn checked_update(app: &AppHandle, version: &str) -> Result<Update, &'static str> {
    let update = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .configure_client(|client| client.https_only(true))
        .build()
        .map_err(|_| "更新配置不可用。")?
        .check()
        .await
        .map_err(|_| "无法获取更新清单，请稍后重试。")?
        .ok_or(RECHECK)?;
    validate_package(
        version,
        &update.version,
        update.download_url.as_str(),
        TARGET,
    )?;
    Ok(update)
}

#[derive(Serialize)]
pub struct Progress {
    percent: u8,
    delta: bool,
}

async fn fetch(
    update: &Update,
    progress: &Channel<Progress>,
    delta: bool,
) -> Result<Vec<u8>, &'static str> {
    let _ = progress.send(Progress { percent: 0, delta });
    let mut received = 0u64;
    let mut last = 0;
    update
        .download(
            |len, total| {
                received += len as u64;
                if let Some(total) = total.filter(|n| *n > 0) {
                    let percent = (received * 100 / total).min(99) as u8;
                    if percent > last {
                        let _ = progress.send(Progress { percent, delta });
                        last = percent;
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|error| match error {
            tauri_plugin_updater::Error::Reqwest(_) | tauri_plugin_updater::Error::Network(_) => {
                "下载中断，请检查网络后重试。"
            }
            _ => "更新签名或版本校验失败，已停止安装。",
        })
}

async fn download(
    app: &AppHandle,
    version: &str,
    progress: Channel<Progress>,
) -> Result<(Update, Vec<u8>), &'static str> {
    let mut update = checked_update(app, version).await?;
    update.timeout = Some(Duration::from_secs(300));
    if let (_, Some(plan)) = delta::plan(&update).await {
        if let Ok(patch) = fetch(&plan.patch, &progress, true).await {
            if let Some(bytes) = plan.rebuild(patch).await {
                return Ok((update, bytes));
            }
        }
    }
    // Keep the original URL and signature for an independent full verification.
    let bytes = fetch(&update, &progress, false).await?;
    Ok((update, bytes))
}

#[tauri::command]
pub async fn download_app_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    version: String,
    progress: Channel<Progress>,
) -> Result<bool, &'static str> {
    if !crate::desktop::unlocked(&app) {
        return Err(LOCKED);
    }
    if !installed_build(&app) || stable(&version)? <= stable(CURRENT)? {
        return Err(RECHECK);
    }
    let (cancel, cancelled) = oneshot::channel();
    {
        let mut phase = state.0.lock().map_err(|_| BUSY)?;
        if matches!(*phase, Phase::Downloading(_) | Phase::Installing) {
            return Err(BUSY);
        }
        *phase = Phase::Downloading(Some(cancel));
    }
    let result = tokio::select! {
        biased;
        _ = cancelled => None,
        result = download(&app, &version, progress) => Some(result),
    };
    let mut phase = state.0.lock().map_err(|_| BUSY)?;
    if !matches!(std::mem::take(&mut *phase), Phase::Downloading(Some(_))) {
        return Ok(false);
    }
    let Some(result) = result else {
        return Ok(false);
    };
    let (update, bytes) = result?;
    *phase = Phase::Ready(Box::new(update), bytes);
    Ok(true)
}

#[tauri::command]
pub fn cancel_app_update(state: State<'_, UpdateState>, discard: bool) -> Result<(), &'static str> {
    let mut phase = state.0.lock().map_err(|_| BUSY)?;
    match &mut *phase {
        Phase::Installing => return Err(BUSY),
        Phase::Downloading(sender) => {
            if let Some(cancel) = sender.take() {
                let _ = cancel.send(());
            }
        }
        // Only discard a completed package when the UI has seen it. A
        // cancellation racing the last chunk may arrive after verification.
        Phase::Ready(..) if discard => *phase = Phase::Idle,
        _ => {}
    }
    Ok(())
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    version: String,
) -> Result<(), &'static str> {
    if !crate::desktop::unlocked(&app) {
        return Err(LOCKED);
    }
    let (update, bytes) = {
        let mut phase = state.0.lock().map_err(|_| BUSY)?;
        if !matches!(&*phase, Phase::Ready(update, _) if update.version == version) {
            return Err(RECHECK);
        }
        let Phase::Ready(update, bytes) = std::mem::replace(&mut *phase, Phase::Installing) else {
            unreachable!()
        };
        (update, bytes)
    };
    // NSIS exits after successfully launching the installer. macOS needs a restart.
    let result = tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await;
    if !matches!(result, Ok(Ok(()))) {
        *state.0.lock().map_err(|_| BUSY)? = Phase::Idle;
        return Err("安装未完成，请重试或前往 GitHub 下载。");
    }
    app.request_restart();
    Ok(())
}

#[cfg(test)]
#[path = "updates_tests.rs"]
mod tests;
