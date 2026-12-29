//! Stateless Streamable HTTP with JSON responses. No CORS, SSE or session cookies.
use super::Bridge;
use base64::{engine::general_purpose::STANDARD, Engine};
use bytes::Bytes;
use http_body_util::{BodyExt, Full, LengthLimitError, Limited};
use hyper::{
    body::Incoming, header, server::conn::http1, service::service_fn, HeaderMap, Method, Request,
    Response, StatusCode,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{convert::Infallible, sync::Arc, time::Duration};
use tokio::{net::TcpStream, time::timeout};

const MAX_BODY: usize = 2 * 1024 * 1024;
const MODERN: &str = "2026-07-28";
const VERSIONS: [&str; 4] = [MODERN, "2025-11-25", "2025-06-18", "2025-03-26"];
type Reply = Response<Full<Bytes>>;

pub(super) async fn serve_one(stream: TcpStream, bridge: Arc<Bridge>) {
    let service = service_fn(|request| async {
        let response = handle(request, &bridge).await.unwrap_or_else(empty);
        Ok::<_, Infallible>(response)
    });
    let mut builder = http1::Builder::new();
    builder
        .timer(TokioTimer::new())
        .header_read_timeout(Duration::from_secs(5))
        .max_buf_size(16 * 1024)
        .max_headers(48)
        .keep_alive(false);
    // Also bound a client that stops reading its response.
    let _ = timeout(
        super::REPLY_TIMEOUT + Duration::from_secs(30),
        builder.serve_connection(TokioIo::new(stream), service),
    )
    .await;
}

fn empty(status: StatusCode) -> Reply {
    let mut reply = Response::new(Full::new(Bytes::new()));
    *reply.status_mut() = status;
    let headers = reply.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    if status == StatusCode::METHOD_NOT_ALLOWED {
        headers.insert(header::ALLOW, header::HeaderValue::from_static("POST"));
    }
    if status == StatusCode::UNAUTHORIZED {
        headers.insert(
            header::WWW_AUTHENTICATE,
            header::HeaderValue::from_static("Bearer"),
        );
    }
    reply
}

fn json_reply(status: StatusCode, message: Value) -> Reply {
    let mut reply = empty(status);
    reply.headers_mut().insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static("application/json"),
    );
    *reply.body_mut() = Full::new(Bytes::from(message.to_string()));
    reply
}

fn invalid(id: &Value, code: i32, message: &str) -> Reply {
    json_reply(
        StatusCode::BAD_REQUEST,
        json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}),
    )
}

// Reject duplicates instead of choosing one of several possible identities.
fn single<'a>(headers: &'a HeaderMap, key: &str) -> Option<&'a str> {
    let mut values = headers.get_all(key).iter();
    let first = values.next()?.to_str().ok()?;
    values.next().is_none().then_some(first)
}

fn authorize(bridge: &Bridge, headers: &HeaderMap) -> Result<(), StatusCode> {
    if single(headers, "host") != Some(&bridge.authority)
        || (headers.contains_key(header::ORIGIN)
            && single(headers, "origin").and_then(|s| s.strip_prefix("http://"))
                != Some(&bridge.authority))
    {
        return Err(StatusCode::FORBIDDEN);
    }
    let Some((scheme, token)) = single(headers, "authorization").and_then(|s| s.split_once(' '))
    else {
        return Err(StatusCode::UNAUTHORIZED);
    };
    if !scheme.eq_ignore_ascii_case("Bearer")
        || <[u8; 32]>::from(Sha256::digest(token.as_bytes())) != bridge.token_hash
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    Ok(())
}

fn name_matches(header: &str, name: &str) -> bool {
    match header
        .strip_prefix("=?base64?")
        .and_then(|s| s.strip_suffix("?="))
    {
        Some(data) => STANDARD.decode(data).is_ok_and(|v| v == name.as_bytes()),
        None => header == name,
    }
}

// Tauri inlines small JSON messages as JavaScript literals, but parses large
// messages as JSON. Reject keys whose meaning differs between the two paths.
fn safe_for_channel(value: &Value) -> bool {
    match value {
        Value::Object(map) => !map.contains_key("__proto__") && map.values().all(safe_for_channel),
        Value::Array(items) => items.iter().all(safe_for_channel),
        _ => true,
    }
}

// Newer clients mirror request metadata in HTTP headers. Validate the envelope
// before dispatch so a mismatched method/name can never reach a write operation.
fn check_version(headers: &HeaderMap, message: &Value) -> Result<bool, Reply> {
    let id = &message["id"];
    let mismatch = || invalid(id, -32020, "Header mismatch");
    let meta = message["params"]["_meta"].get("io.modelcontextprotocol/protocolVersion");
    let version = if headers.contains_key("mcp-protocol-version") {
        single(headers, "mcp-protocol-version").ok_or_else(mismatch)?
    } else {
        "2025-03-26"
    };
    if !VERSIONS.contains(&version) {
        return Err(json_reply(
            StatusCode::BAD_REQUEST,
            json!({
                "jsonrpc":"2.0", "id":id,
                "error":{"code":-32022,"message":"Unsupported protocol version",
                    "data":{"requested":version,"supported":VERSIONS}}
            }),
        ));
    }
    if version != MODERN && meta.is_none() {
        return Ok(false);
    }
    if version != MODERN
        || meta.and_then(Value::as_str) != Some(version)
        || single(headers, "mcp-method") != message["method"].as_str()
    {
        return Err(mismatch());
    }
    let field = match message["method"].as_str() {
        Some("tools/call" | "prompts/get") => "name",
        Some("resources/read") => "uri",
        _ if headers.contains_key("mcp-name") => return Err(mismatch()),
        _ => return Ok(true),
    };
    let name = message["params"][field].as_str().ok_or_else(mismatch)?;
    if !single(headers, "mcp-name").is_some_and(|s| name_matches(s, name)) {
        return Err(mismatch());
    }
    Ok(true)
}

async fn handle(request: Request<Incoming>, bridge: &Bridge) -> Result<Reply, StatusCode> {
    let (parts, body) = request.into_parts();
    let headers = &parts.headers;
    authorize(bridge, headers)?;
    if parts.uri.authority().is_some() || parts.uri != "/mcp" {
        return Err(StatusCode::NOT_FOUND);
    }
    if parts.method != Method::POST {
        return Err(StatusCode::METHOD_NOT_ALLOWED);
    }
    let media = single(headers, "content-type").and_then(|s| s.split(';').next());
    if !media.is_some_and(|s| s.trim().eq_ignore_ascii_case("application/json"))
        || headers.contains_key(header::CONTENT_ENCODING)
    {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    if single(headers, "content-length")
        .and_then(|n| n.parse::<u64>().ok())
        .is_some_and(|n| n > MAX_BODY as u64)
    {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let data = timeout(
        Duration::from_secs(10),
        Limited::new(body, MAX_BODY).collect(),
    )
    .await
    .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
    .map_err(|e| {
        if e.is::<LengthLimitError>() {
            StatusCode::PAYLOAD_TOO_LARGE
        } else {
            StatusCode::BAD_REQUEST
        }
    })?
    .to_bytes();
    let Ok(message) = serde_json::from_slice::<Value>(&data) else {
        return Ok(invalid(&Value::Null, -32700, "Parse error"));
    };
    let method = message["method"].as_str().unwrap_or_default();
    let notification = method.starts_with("notifications/");
    let valid_id = match message.get("id") {
        None => notification,
        Some(Value::String(_)) => !notification,
        Some(value) => {
            !notification && value.as_i64().is_some_and(|n| n.unsigned_abs() < (1 << 53))
        }
    };
    if message["jsonrpc"] != "2.0" || method.is_empty() || !valid_id || !safe_for_channel(&message)
    {
        return Ok(invalid(&Value::Null, -32600, "Invalid request"));
    }
    let modern = match check_version(headers, &message) {
        Ok(v) => v,
        Err(reply) => return Ok(reply),
    };
    let answer = bridge.forward(message).await?;
    if notification {
        return Ok(empty(StatusCode::ACCEPTED));
    }
    if !answer.is_object() {
        return Err(StatusCode::BAD_GATEWAY);
    }
    let status = if modern && answer["error"]["code"] == -32601 {
        StatusCode::NOT_FOUND
    } else {
        StatusCode::OK
    };
    Ok(json_reply(status, answer))
}
