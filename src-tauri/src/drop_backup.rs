//! The initial native event is consumed by the preview. Keep only a bounded
//! confirmation grant, not a file handle, bytes, or a reusable raw-file ticket.
use super::{opened::Opens, source, Drops, REDROP};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak},
    time::{Duration, Instant},
};
use tauri::{Manager, Runtime, Window};
use tokio::fs::File;

const EXPIRED: &str = "备份预览已失效，请重新拖入。";
const REVIEW_TTL: Duration = Duration::from_secs(30 * 60);

pub(super) fn matches(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("vell"))
}

struct Preview {
    id: String,
    path: PathBuf,
    token: String,
    source: Arc<source::Source>,
    issued: Instant,
}

#[derive(Default)]
struct Grants {
    pending: Weak<source::Source>,
    active: Option<Preview>,
}

#[derive(Default)]
pub(super) struct Previews(Arc<Mutex<Grants>>);

pub(super) fn revoke<R: Runtime>(window: &Window<R>, id: &str) {
    let state = window.state::<Previews>();
    if let Ok(mut current) = state.0.lock() {
        if current.active.as_ref().is_some_and(|p| p.id == id) {
            current.active = None;
        }
    };
}

pub(crate) struct Reader {
    pub(crate) file: File,
    source: Arc<source::Source>,
}

impl Reader {
    pub(crate) async fn open<R: Runtime>(
        window: &Window<R>,
        path: &Path,
        confirmation: Option<(&str, &str)>,
    ) -> Result<Self, &'static str> {
        if window.label() != "main" || !matches(path) {
            return Err(REDROP);
        }
        let source = match confirmation {
            None => {
                // A refreshed webview may start a new scan while the old one
                // still runs. Order by ticket claim, never by scan completion.
                let state = window.state::<Previews>();
                let mut grants = state.0.lock().map_err(|_| EXPIRED)?;
                let ticket = match window.state::<Opens>().claim(path) {
                    Some(source) => source,
                    None => window.state::<Drops>().claim(path)?,
                };
                let source = Arc::new(ticket);
                grants.pending = Arc::downgrade(&source);
                source
            }
            Some((id, token)) => {
                let state = window.state::<Previews>();
                let current = state.0.lock().map_err(|_| EXPIRED)?;
                current
                    .active
                    .as_ref()
                    .filter(|p| {
                        p.id == id
                            && p.path.as_os_str() == path.as_os_str()
                            && p.token == token
                            && p.issued.elapsed() < REVIEW_TTL
                    })
                    .ok_or(EXPIRED)?
                    .source
                    .clone()
            }
        };
        let file = source.open(window, path).await?;
        Ok(Self { file, source })
    }

    pub(crate) async fn verify(&self) -> Result<(), &'static str> {
        self.source.check(&self.file).await
    }

    pub(crate) fn remember<R: Runtime>(
        self,
        window: &Window<R>,
        id: String,
        path: PathBuf,
        token: String,
    ) -> Result<(), &'static str> {
        let state = window.state::<Previews>();
        let issued = Instant::now();
        let mut grants = state.0.lock().map_err(|_| EXPIRED)?;
        let source = Arc::downgrade(&self.source);
        if !grants.pending.ptr_eq(&source) {
            return Err(EXPIRED);
        }
        grants.pending = Weak::new();
        grants.active = Some(Preview {
            id,
            path,
            token,
            source: self.source,
            issued,
        });
        drop(grants);
        let weak = Arc::downgrade(&state.0);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(REVIEW_TTL).await;
            if let Some(state) = weak.upgrade() {
                if let Ok(mut current) = state.lock() {
                    if current
                        .active
                        .as_ref()
                        .is_some_and(|p| source.ptr_eq(&Arc::downgrade(&p.source)))
                    {
                        current.active = None;
                    }
                }
            }
        });
        Ok(())
    }

    pub(crate) fn finish<R: Runtime>(self, window: &Window<R>) {
        let state = window.state::<Previews>();
        if let Ok(mut current) = state.0.lock() {
            if current
                .active
                .as_ref()
                .is_some_and(|p| Arc::ptr_eq(&p.source, &self.source))
            {
                current.active = None;
            }
        };
    }
}
