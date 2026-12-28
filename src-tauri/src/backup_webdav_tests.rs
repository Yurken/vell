use super::*;
use crate::backup::{
    attachment_tests::seed_image,
    commit, scan,
    tests::{seed_pdf, PDF},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
};

// HTTP is available only to these loopback fixtures. Production Dav::new requires TLS.
async fn fixture() -> (Dav, TcpListener) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let folder = Url::parse(&format!(
        "http://{}/documents/Vell-v1/",
        listener.local_addr().unwrap()
    ))
    .unwrap();
    (
        Dav {
            client: builder().build().unwrap(),
            folder,
            account: Account {
                server: String::new(),
                username: "fixture".into(),
                password: "not-a-secret".into(),
            },
        },
        listener,
    )
}

async fn request(listener: &TcpListener, method: &str) -> (TcpStream, String, Vec<u8>) {
    let (stream, _) = listener.accept().await.unwrap();
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line).await.unwrap();
    assert!(line.starts_with(&format!("{method} /documents/Vell-v1/")));
    let path = line.split_whitespace().nth(1).unwrap().to_owned();
    let mut len = 0;
    let mut guarded = false;
    let mut authorized = false;
    loop {
        line.clear();
        assert!(reader.read_line(&mut line).await.unwrap() > 0);
        if line == "\r\n" {
            break;
        }
        let key = line.trim().to_ascii_lowercase();
        if let Some(n) = key.strip_prefix("content-length: ") {
            len = n.parse().unwrap()
        }
        if key.starts_with("authorization: basic ") {
            authorized = true
        }
        if key == "if-none-match: *" {
            guarded = true
        }
    }
    assert!(authorized);
    if method == "PUT" {
        assert!(guarded)
    }
    let mut body = vec![0; len];
    reader.read_exact(&mut body).await.unwrap();
    (reader.into_inner(), path, body)
}
async fn answer(mut socket: TcpStream, status: u16, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status} Test\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    socket.write_all(header.as_bytes()).await.unwrap();
    socket.write_all(body).await.unwrap();
}

#[test]
fn requires_https_and_only_accepts_own_digest_filenames() {
    for url in [
        "http://127.0.0.1/x",
        "https://example.invalid/dav?key=1",
        "https://user@host.test",
        "https://host.test/#x",
        "https://host.test/%2e%2e",
    ] {
        assert!(destination(url).is_err())
    }
    let folder = destination("https://example.invalid/dav/").unwrap();
    assert_eq!(folder.path(), "/dav/Vell-v1/");
    let name = format!("1800000000000-{}.vell", "a".repeat(64));
    assert!(!valid_name(&format!("../{name}")));
    let xml = format!(
        "<D:multistatus xmlns:D='DAV:'>
        <D:href>https://other.invalid/dav/Vell-v1/{name}</D:href>
        <D:href>/dav/old/{name}</D:href>
        <D:href>/dav/Vell-v1/invalid.vell</D:href>
        </D:multistatus>"
    );
    assert!(names(xml.as_bytes(), &folder).unwrap().is_empty());
    assert!(names(b"<!DOCTYPE items><items/>", &folder).is_err());
}

#[tokio::test]
async fn upload_verify_list_preview_and_restore_with_temporary_databases() {
    roundtrip(false).await;
    roundtrip(true).await;
}

async fn roundtrip(include_image: bool) {
    let dir = tempfile::tempdir().unwrap();
    let db = Storage::open(&dir.path().join("source.db")).await.unwrap();
    let target = Storage::open(&dir.path().join("target.db")).await.unwrap();
    let file = seed_pdf(&db).await;
    let mut manifest = serde_json::json!({
        "version":1, "files":[file],
        "projects":[{"papers":[], "removedPapers":[{"paper":file, "removed":123}]}]
    });
    let png = if include_image {
        let (image, entry, bytes) = seed_image(&db).await;
        manifest["version"] = serde_json::json!(2);
        manifest["files"] = serde_json::json!([file, entry]);
        manifest["projects"][0]["runs"] = serde_json::json!([{"attachments":[image]}]);
        bytes
    } else {
        Vec::new()
    };
    let manifest = manifest.to_string();
    let raw = manifest.as_str();
    let (dav, listener) = fixture().await;
    let client = async {
        let key = dav.upload(&db, raw).await.unwrap();
        assert_eq!(dav.list().await.unwrap(), vec![key.clone()]);
        let preview = dav.download(&key).await.unwrap();
        let manifest = scan(&preview.path().join("copy.vell"), None, None)
            .await
            .unwrap();
        assert_eq!(manifest, raw);
        let token = format!("{:x}", Sha256::digest(manifest.as_bytes()));
        let archive = dav.download(&key).await.unwrap();
        let mut tx = target.db.begin().await.unwrap();
        scan(
            &archive.path().join("copy.vell"),
            Some(&token),
            Some(&mut tx),
        )
        .await
        .unwrap();
        assert_eq!(commit(tx, 0, &manifest).await.unwrap(), 1);
        let bytes: Vec<u8> = sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=?")
            .bind(file["id"].as_str().unwrap())
            .fetch_one(&target.db)
            .await
            .unwrap();
        assert_eq!(bytes, PDF);
        if include_image {
            let restored: Vec<u8> = sqlx::query_scalar("SELECT bytes FROM pdf WHERE id=?")
                .bind(format!("{:x}", Sha256::digest(&png)))
                .fetch_one(&target.db)
                .await
                .unwrap();
            assert_eq!(restored, png);
        }
    };
    let server = async {
        let (socket, _, _) = request(&listener, "MKCOL").await;
        answer(socket, 201, b"").await;
        let (socket, key, _) = request(&listener, "HEAD").await;
        answer(socket, 404, b"").await;
        let (socket, path, backup) = request(&listener, "PUT").await;
        assert_eq!(path, key);
        assert_eq!(backup.len(), 43 + raw.len() + PDF.len() + png.len());
        assert!(!backup.windows(12).any(|w| w == b"not-a-secret"));
        answer(socket, 201, b"").await;
        let (socket, _, _) = request(&listener, "GET").await;
        answer(socket, 200, &backup).await;
        let (socket, _, _) = request(&listener, "PROPFIND").await;
        let xml = format!(
            r#"<D:multistatus xmlns:D="DAV:"><D:response><D:href>{key}</D:href></D:response></D:multistatus>"#
        );
        answer(socket, 207, xml.as_bytes()).await;
        for _ in 0..2 {
            let (socket, _, _) = request(&listener, "GET").await;
            answer(socket, 200, &backup).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(8), async {
        tokio::join!(client, server)
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn rejects_redirect_existing_key_and_tampered_remote_data() {
    let (dav, listener) = fixture().await;
    let name = format!("1800000000000-{}.vell", "a".repeat(64));
    let client = async {
        let error = dav.list().await.unwrap_err();
        assert!(error.contains("重定向") && !error.contains("fixture"));
        assert_eq!(dav.put(&name, vec![]).await.unwrap_err(), NO_REPLACE);
        assert_eq!(dav.fetch(&name).await.unwrap_err(), INVALID);
    };
    let server = async {
        let (mut socket, _, _) = request(&listener, "PROPFIND").await;
        socket.write_all(b"HTTP/1.1 307 Redirect\r\nLocation: /private\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
        let (socket, _, _) = request(&listener, "MKCOL").await;
        answer(socket, 405, b"").await;
        let (socket, _, _) = request(&listener, "HEAD").await;
        answer(socket, 200, b"").await;
        let (socket, _, _) = request(&listener, "GET").await;
        answer(socket, 200, b"tampered").await;
    };
    tokio::time::timeout(Duration::from_secs(8), async {
        tokio::join!(client, server)
    })
    .await
    .unwrap();
}
