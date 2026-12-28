use reqwest::{redirect::Policy, Client, Url};
use std::time::Duration;

fn works_url(query: &str) -> Result<Url, String> {
    let term = query.trim();
    if term.is_empty() || term.chars().count() > 500 || term.chars().any(char::is_control) {
        return Err("请输入 1 至 500 个字符的检索词。".into());
    }
    let mut url = Url::parse("https://api.crossref.org/works").unwrap();
    url.query_pairs_mut()
        .append_pair("query", term)
        .append_pair("rows", "20");
    Ok(url)
}

#[tauri::command]
pub async fn search_papers(query: String) -> Result<String, String> {
    let url = works_url(&query)?;
    let client = Client::builder()
        .https_only(true)
        .user_agent(concat!(
            "Vell/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/Yurken/vell)"
        ))
        .redirect(Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "无法初始化文献检索。")?;
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "无法连接 Crossref，请检查网络。")?;
    if !response.status().is_success() {
        return Err(format!(
            "Crossref 暂不可用（{}）。请稍后重试。",
            response.status().as_u16()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "检索结果读取中断。")? {
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err("结果过大，请缩小检索范围。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "文献检索返回了无法识别的数据。".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixes_destination_and_encodes_single_query() {
        let url = works_url(" 论文&rows=100#2026 ").unwrap();
        assert_eq!(
            url.origin().ascii_serialization(),
            "https://api.crossref.org"
        );
        assert_eq!(url.query_pairs().count(), 2);
        assert_eq!(url.query_pairs().next().unwrap().1, "论文&rows=100#2026");
        assert!(works_url("   ").is_err());
        assert!(works_url(&"a".repeat(501)).is_err());
    }
}

#[tauri::command]
pub async fn lookup_repositories(query: String) -> Result<String, String> {
    if query.trim().is_empty() || query.chars().count() > 160 {
        return Err("请输入 1 至 160 个字符的检索词。".into());
    }
    let client = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("Vell/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "无法初始化检索服务。")?;
    let mut response = client
        .get("https://api.github.com/search/repositories")
        .query(&[("q", query.trim()), ("per_page", "12")])
        .send()
        .await
        .map_err(|_| "无法连接 GitHub。")?;
    if !response.status().is_success() {
        return Err(format!(
            "GitHub 暂不可用（{}）。",
            response.status().as_u16()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "检索结果读取中断。")? {
        if bytes.len() + chunk.len() > 3 * 1024 * 1024 {
            return Err("结果过大，请缩小检索范围。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "返回数据无效。".into())
}

fn resource_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "链接无效")?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || !matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "patents.google.com"
                    | "dblp.org"
                    | "arxiv.org"
                    | "www.crossref.org"
                    | "www.semanticscholar.org"
                    | "openreview.net"
                    | "www.scimagojr.com"
                    | "www.zotero.org"
                    | "doi.org"
            )
        )
    {
        return Err("不支持此链接".into());
    }
    Ok(url)
}
#[tauri::command]
pub fn open_resource(url: String) -> Result<(), String> {
    let url = resource_url(&url).or_else(|_| crate::web_clip::public_url(&url))?;
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("/usr/bin/open");
    #[cfg(windows)]
    let mut command = std::process::Command::new(
        std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("系统目录不可用")?)
            .join("explorer.exe"),
    );
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(url.as_str())
        .spawn()
        .map_err(|_| "请检查系统默认浏览器。")?;
    Ok(())
}
