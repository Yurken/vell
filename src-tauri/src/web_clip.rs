//! Single public article preview. The webview handles consent and inert HTML parsing.
//! No cookies, ambient proxies, redirects, remote subresources, or background queue.
use regex::Regex;
use reqwest::{
    dns::{Addrs, Name, Resolve, Resolving},
    header::{HeaderMap, ACCEPT, ACCEPT_ENCODING, CONTENT_ENCODING, CONTENT_TYPE},
    redirect::Policy,
    Client, StatusCode, Url,
};
use std::{
    net::{IpAddr, SocketAddr},
    sync::{Arc, LazyLock},
    time::Duration,
};
use tauri::{Runtime, Window};
use tokio::{net::lookup_host, sync::Semaphore, time::timeout};

#[cfg(test)]
#[path = "web_clip_tests.rs"]
mod tests;

const MAX_BYTES: usize = 2 * 1024 * 1024;
const TOTAL: Duration = Duration::from_secs(10);
const INVALID: &str = "仅支持指定学术站点的公开 HTTPS 页面。";
const ADDRESS: &str = "无法确认网页的公开地址。";
const NETWORK: &str = "未能读取公开网页。";
const LARGE: &str = "网页超过 2 MiB。";
const FORMAT: &str = "仅支持 UTF-8 编码的 HTML 网页。";
static PREVIEW: Semaphore = Semaphore::const_new(1);

fn fallback(reason: &str) -> String {
    format!("{reason}请改用本地网页或粘贴正文。")
}

// Match normalized URLs with a narrow route per host. No arbitrary query values,
// signed links, free-form search endpoints, or percent-encoded path separators.
static ARTICLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"\Ahttps://(?:",
        r"arxiv\.org/(?:abs|html)/(?:[0-9]{4}\.[0-9]{4,5}|[A-Za-z.-]+/[0-9]{7})(?:v[0-9]+)?",
        r"|dblp\.org/rec/(?:[A-Za-z0-9_+.-]+/){1,6}[A-Za-z0-9_+.-]+",
        r"|openreview\.net/forum\?id=[A-Za-z0-9_-]{1,128}",
        r"|www\.semanticscholar\.org/paper/(?:[A-Za-z0-9._-]+/)?[0-9A-Fa-f]{40}",
        r"|patents\.google\.com/patent/[A-Z]{2}[A-Za-z0-9.-]+(?:/[a-z]{2})?",
        r"|github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}/?",
        r"|pubmed\.ncbi\.nlm\.nih\.gov/[0-9]{1,12}/?",
        r"|pmc\.ncbi\.nlm\.nih\.gov/articles/PMC[0-9]{1,12}/?",
        r")\z",
    ))
    .expect("fixed public article routes")
});

pub(crate) fn public_url(raw: &str) -> Result<Url, String> {
    let invalid = || fallback(INVALID);
    if raw.len() > 2048
        || !raw.bytes().all(|b| b.is_ascii_graphic())
        || raw.contains(['@', '\\', '%'])
        || !raw
            .get(..8)
            .is_some_and(|p| p.eq_ignore_ascii_case("https://"))
        || raw
            .split(['/', '?', '#'])
            .any(|part| matches!(part, "." | ".."))
    {
        return Err(invalid());
    }
    let mut url = Url::parse(raw).map_err(|_| invalid())?;
    // Reject odd authorities that WHATWG parsing would silently normalize.
    let host = url.host_str().ok_or_else(invalid)?;
    let authority = raw[8..].split('/').next().ok_or_else(invalid)?;
    if !authority
        .strip_suffix(":443")
        .unwrap_or(authority)
        .eq_ignore_ascii_case(host)
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid());
    }
    // These GitHub account and site routes can resemble owner/repository names.
    if host == "github.com" {
        let owner = url.path().split('/').nth(1).unwrap_or_default();
        if matches!(
            owner.to_ascii_lowercase().as_str(),
            "account"
                | "apps"
                | "auth"
                | "codespaces"
                | "contact"
                | "dashboard"
                | "enterprise"
                | "enterprises"
                | "features"
                | "gist"
                | "issues"
                | "join"
                | "login"
                | "logout"
                | "marketplace"
                | "new"
                | "notifications"
                | "oauth"
                | "organizations"
                | "orgs"
                | "password_reset"
                | "pulls"
                | "search"
                | "security"
                | "sessions"
                | "settings"
                | "signup"
                | "sponsors"
                | "users"
        ) {
            return Err(invalid());
        }
    }
    url.set_fragment(None);
    if !ARTICLE.is_match(url.as_str()) {
        return Err(invalid());
    }
    Ok(url)
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => !matches!(
            v4.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 168, ..]
                | [192, 0, 0 | 2, _]
                | [192, 88, 99, _]
                | [198, 18 | 19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
                | [168, 63, 129, 16]
                | [192, 31, 196, _]
                | [192, 52, 193, _]
                | [192, 175, 48, _]
        ),
        IpAddr::V6(v6) => {
            // Only global unicast, excluding special-use, documentation, and
            // transition addresses. In particular never accept IPv4-mapped IPv6.
            let segments = v6.segments();
            (0x2000..=0x3fff).contains(&segments[0])
                && !matches!(
                    segments,
                    [0x2001, 0..=0x1ff | 0xdb8, ..]
                        | [0x2002, ..]
                        | [0x3fff, 0..=0xfff, ..]
                        | [0x2620, 0x4f, 0x8000, ..]
                        | [_, _, _, _, 0 | 0x200, 0x5efe, ..]
                )
        }
    }
}

struct Pinned {
    host: String,
    addresses: Vec<SocketAddr>,
}

impl Pinned {
    fn new(host: &str, resolved: impl Iterator<Item = SocketAddr>) -> Result<Self, &'static str> {
        let addresses: Vec<_> = resolved.take(65).collect();
        if !(1..=64).contains(&addresses.len())
            || addresses.iter().any(|addr| {
                addr.port() != 443
                    || !public_ip(addr.ip())
                    || matches!(addr, SocketAddr::V6(v6) if v6.scope_id() != 0)
            })
        {
            return Err(ADDRESS);
        }
        Ok(Self {
            host: host.to_owned(),
            addresses,
        })
    }

    fn check_peer(&self, peer: Option<SocketAddr>) -> Result<(), &'static str> {
        if peer.is_some_and(|addr| self.addresses.contains(&addr)) {
            Ok(())
        } else {
            Err(ADDRESS)
        }
    }
}

// No fallback resolver. Use the original host for TLS/SNI, and never repeat a
// DNS lookup between the all-address check and the actual socket connection.
impl Resolve for Pinned {
    fn resolve(&self, name: Name) -> Resolving {
        let allowed = name.as_str() == self.host;
        let addresses = self.addresses.clone();
        Box::pin(async move {
            if !allowed {
                return Err(ADDRESS.into());
            }
            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

fn check_headers(
    status: StatusCode,
    headers: &HeaderMap,
    length: Option<u64>,
) -> Result<(), &'static str> {
    if status.is_redirection() {
        return Err("网页要求跳转，未继续访问。");
    }
    if status != StatusCode::OK {
        return Err(NETWORK);
    }
    if length.is_some_and(|len| len > MAX_BYTES as u64) {
        return Err(LARGE);
    }
    let mut encodings = headers.get_all(CONTENT_ENCODING).iter();
    if encodings
        .next()
        .is_some_and(|v| !v.as_bytes().eq_ignore_ascii_case(b"identity"))
        || encodings.next().is_some()
    {
        return Err(FORMAT);
    }
    let mut types = headers.get_all(CONTENT_TYPE).iter();
    let kind = types.next().and_then(|v| v.to_str().ok()).ok_or(FORMAT)?;
    let mut fields = kind.split(';').map(str::trim);
    if types.next().is_some()
        || !fields
            .next()
            .is_some_and(|v| v.eq_ignore_ascii_case("text/html"))
    {
        return Err(FORMAT);
    }
    if let Some(param) = fields.next() {
        let (key, value) = param.split_once('=').ok_or(FORMAT)?;
        if !key.trim().eq_ignore_ascii_case("charset")
            || !matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "utf-8" | "\"utf-8\""
            )
            || fields.next().is_some()
        {
            return Err(FORMAT);
        }
    }
    Ok(())
}

fn append(bytes: &mut Vec<u8>, chunk: &[u8]) -> Result<(), &'static str> {
    if bytes.len().saturating_add(chunk.len()) > MAX_BYTES {
        return Err(LARGE);
    }
    bytes.extend_from_slice(chunk);
    Ok(())
}

fn decode(bytes: Vec<u8>) -> Result<String, &'static str> {
    let html = String::from_utf8(bytes).map_err(|_| FORMAT)?;
    if html.trim().is_empty() || html.contains('\0') {
        return Err(FORMAT);
    }
    Ok(html)
}

fn request(url: Url, pinned: Arc<Pinned>) -> Result<reqwest::RequestBuilder, &'static str> {
    let client = Client::builder()
        .https_only(true)
        .no_proxy()
        .dns_resolver(pinned)
        .redirect(Policy::none())
        .retry(reqwest::retry::never())
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .no_zstd()
        .connect_timeout(Duration::from_secs(4))
        .timeout(TOTAL)
        .user_agent(concat!("Vell/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| NETWORK)?;
    Ok(client
        .get(url)
        .header(ACCEPT, "text/html")
        .header(ACCEPT_ENCODING, "identity"))
}

async fn read_html(mut response: reqwest::Response) -> Result<String, &'static str> {
    check_headers(
        response.status(),
        response.headers(),
        response.content_length(),
    )?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        append(&mut bytes, &chunk)?;
    }
    decode(bytes)
}

async fn fetch(url: Url) -> Result<String, &'static str> {
    let host = url.host_str().ok_or(INVALID)?;
    let absolute = format!("{host}.");
    let resolved = lookup_host((absolute.as_str(), 443))
        .await
        .map_err(|_| ADDRESS)?;
    let pinned = Arc::new(Pinned::new(host, resolved)?);
    let response = request(url, pinned.clone())?
        .send()
        .await
        .map_err(|_| NETWORK)?;
    pinned.check_peer(response.remote_addr())?;
    read_html(response).await
}

#[tauri::command]
pub async fn read_public_page<R: Runtime>(
    window: Window<R>,
    url: String,
) -> Result<String, String> {
    let page = public_url(&url)?;
    let _permit = PREVIEW
        .try_acquire()
        .map_err(|_| fallback("一次只能预览一个网页。"))?;
    if window.label() != "main"
        || !matches!(window.is_focused(), Ok(true))
        || !matches!(window.is_visible(), Ok(true))
        || !matches!(window.is_minimized(), Ok(false))
    {
        return Err(fallback("请在 Vell 主窗口中预览网页。"));
    }
    timeout(TOTAL, fetch(page))
        .await
        .map_err(|_| fallback("网页读取超时。"))?
        .map_err(fallback)
}
