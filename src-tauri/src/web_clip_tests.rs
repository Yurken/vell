//! Synthetic URL, DNS and HTTP inputs only. Never send a request.
use super::*;
use reqwest::header::HeaderValue;

const PAGE: &str = "https://arxiv.org/abs/2401.01234";
const HOST: &str = "arxiv.org";
const V4: &str = "8.8.8.8:443";
const V6: &str = "[2606:4700:4700::1111]:443";

#[test]
fn limits_each_origin_to_public_page_shapes() {
    for sample in [
        PAGE,
        "https://arxiv.org/html/2401.01234v3",
        "https://arxiv.org/abs/math.GT/0301234",
        "https://dblp.org/rec/conf/example/Paper23.html",
        "https://openreview.net/forum?id=example_1-2",
        "https://www.semanticscholar.org/paper/Title/0123456789abcdef0123456789abcdef01234567",
        "https://patents.google.com/patent/US1234567A/en",
        "https://github.com/example/synthetic-data",
        "https://pubmed.ncbi.nlm.nih.gov/12345678/",
        "https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/",
    ] {
        assert_eq!(public_url(sample).unwrap().as_str(), sample);
    }
    assert_eq!(
        public_url("HTTPS://ARXIV.ORG:443/abs/2401.01234#summary")
            .unwrap()
            .as_str(),
        PAGE
    );
}

#[test]
fn rejects_disguised_authorities_credentials_and_non_article_requests() {
    for raw in [
        "file:///abs/2401.01234",
        "http://arxiv.org/abs/2401.01234",
        "https://arxiv.org:444/abs/2401.01234",
        "https://arxiv.org:0443/abs/2401.01234",
        "https:///arxiv.org/abs/2401.01234",
        "https://arxiv.org.evil.example/abs/2401.01234",
        "https://sub.arxiv.org/abs/2401.01234",
        "https://arxiv.org./abs/2401.01234",
        "https://%61rxiv.org/abs/2401.01234",
        "https://arxiv.org@127.0.0.1/abs/2401.01234",
        "https://secret@example.org/",
        "https://username:secret@arxiv.org/abs/2401.01234",
        "https://@arxiv.org/abs/2401.01234",
        "https://169.254.169.254/",
        "https://[::1]/",
        "https://localhost/",
        "https://github.com/example/repo/issues",
        "https://github.com/Settings/profile",
        "https://github.com/login/oauth",
        "https://github.com/example/repo/..#sample",
        "https://arxiv.org/abs/2401.01234?token=secret",
        "https://arxiv.org/pdf/2401.01234",
        "https://openreview.net/forum?id=x&id=y",
        "https://openreview.net/forum?id=x&token=secret",
        "https://arxiv.org\\abs\\2401.01234",
        "https://arxiv.org/other/../abs/2401.01234",
        "https://arxiv.org/abs%2f2401.01234",
        "https://arxiv.org/abs/2401.01234\nhttps://arxiv.org/abs/2401.01234",
        "https://arxiv.org/abs/2401.01234\r\nCookie:secret",
    ] {
        let message = public_url(raw).unwrap_err();
        assert!(message.contains("本地网页或粘贴正文"));
        assert!(!message.contains("secret"));
    }
    assert!(public_url(&format!("{PAGE}#{}", "a".repeat(2048))).is_err());
}

fn addr(s: &str) -> SocketAddr {
    s.parse().unwrap()
}

#[test]
fn refuses_an_entire_mixed_dns_answer_for_any_special_use_address() {
    assert!(Pinned::new(HOST, std::iter::empty()).is_err());
    assert!(Pinned::new(HOST, std::iter::repeat(addr(V4)).take(65)).is_err());
    for ip in [
        "0.0.0.0",
        "10.0.1.1",
        "100.64.0.1",
        "100.127.255.254",
        "127.0.0.1",
        "169.254.169.254",
        "168.63.129.16",
        "172.16.0.1",
        "172.31.255.255",
        "192.0.0.1",
        "192.0.2.1",
        "192.88.99.1",
        "192.168.1.1",
        "198.18.0.1",
        "198.51.100.2",
        "203.0.113.1",
        "224.0.0.1",
        "240.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "fc00::1",
        "fe80::2",
        "ff02::1",
        "::ffff:127.0.0.1",
        "64:ff9b::a00:1",
        "2001::1",
        "2001:db8::1",
        "2002:7f00:1::",
        "3fff::1",
        "2606:4700::5efe:7f00:1",
    ] {
        let mixed = [
            addr(V4),
            SocketAddr::new(ip.parse().unwrap(), 443),
            addr(V6),
        ];
        assert!(Pinned::new(HOST, mixed.into_iter()).is_err(), "{ip}");
    }
    assert!(Pinned::new(HOST, [addr("8.8.8.8:80")].into_iter()).is_err());
}

#[tokio::test]
async fn binds_only_validated_peers_and_builds_one_anonymous_request() {
    let known = [addr(V4), addr(V6)];
    let pinned = Arc::new(Pinned::new(HOST, known.into_iter()).unwrap());
    let result = pinned
        .resolve(HOST.parse().unwrap())
        .await
        .unwrap()
        .collect::<Vec<_>>();
    assert_eq!(result, known);
    assert!(pinned
        .resolve("other.example".parse().unwrap())
        .await
        .is_err());
    assert!(pinned.check_peer(None).is_err());
    assert!(pinned.check_peer(Some(addr("8.8.4.4:443"))).is_err());
    assert!(pinned.check_peer(Some(addr(V6))).is_ok());
    let req = request(public_url(PAGE).unwrap(), pinned)
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(req.url().as_str(), PAGE);
    assert_eq!(req.method(), reqwest::Method::GET);
    assert!(req.body().is_none());
    assert_eq!(req.headers()[ACCEPT_ENCODING], "identity");
    assert_eq!(req.headers()[ACCEPT], "text/html");
    for key in ["cookie", "authorization", "proxy-authorization", "referer"] {
        assert!(!req.headers().contains_key(key));
    }
}

#[test]
fn rejects_redirects_non_html_compression_and_ambiguous_headers() {
    let mut headers = HeaderMap::new();
    assert!(check_headers(StatusCode::OK, &headers, None).is_err());
    for invalid in [
        "application/json",
        "text/html-archive",
        "text/plain",
        "text/html; charset=big5",
        "text/html; charset=utf-8; charset=gbk",
        "text/html, text/xml",
    ] {
        headers.insert(CONTENT_TYPE, HeaderValue::from_static(invalid));
        assert_eq!(check_headers(StatusCode::OK, &headers, None), Err(FORMAT));
    }
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("Text/Html; Charset=\"UTF-8\""),
    );
    assert!(check_headers(StatusCode::OK, &headers, None).is_ok());
    for status in [301, 302, 307, 308, 206, 403, 500] {
        assert!(check_headers(StatusCode::from_u16(status).unwrap(), &headers, None).is_err());
    }
    assert_eq!(
        check_headers(StatusCode::OK, &headers, Some(MAX_BYTES as u64 + 1)),
        Err(LARGE)
    );
    headers.insert(CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    assert!(check_headers(StatusCode::OK, &headers, None).is_err());
    headers.remove(CONTENT_ENCODING);
    headers.append(CONTENT_TYPE, HeaderValue::from_static("text/html"));
    assert!(check_headers(StatusCode::OK, &headers, None).is_err());
}

#[tokio::test]
async fn validates_actual_bytes_and_never_follows_embedded_links() {
    fn response(data: Vec<u8>) -> reqwest::Response {
        tauri::http::Response::builder()
            .header(CONTENT_TYPE, "text/html")
            .body(data)
            .unwrap()
            .into()
    }
    let inert = r#"<p>样本</p><img src="https://invalid.example/test">"#;
    assert_eq!(
        read_html(response(inert.as_bytes().to_vec()))
            .await
            .unwrap(),
        inert
    );
    for bytes in [vec![0xff], vec![0], Vec::new()] {
        assert_eq!(read_html(response(bytes)).await, Err(FORMAT));
    }
    let mut bytes = vec![b'a'; MAX_BYTES - 1];
    assert!(append(&mut bytes, b"b").is_ok());
    assert_eq!(append(&mut bytes, b"c"), Err(LARGE));
    assert_eq!(bytes.len(), MAX_BYTES);
    assert_eq!(
        read_html(response(vec![b'a'; MAX_BYTES + 1])).await,
        Err(LARGE)
    );
}
