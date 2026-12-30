//! Validate once, before consulting the credential store or creating a connection.
//! Limits on strings count UTF-16 code units to match Vell's editor and previous runtime.
use reqwest::Url;
use serde_json::{json, Value};
use std::collections::HashSet;

const INVALID: &str = "任务参数不完整或内容过长。";
const ADDRESS: &str = "请检查模型服务地址，地址中不能包含凭据、查询参数或片段。";

fn string(v: &Value, min: usize, max: usize) -> bool {
    v.as_str()
        .is_some_and(|s| (min..=max).contains(&s.encode_utf16().count()))
}
fn positive(v: &Value) -> bool {
    matches!(v.as_u64(), Some(1..=9_007_199_254_740_991))
}
fn alias(v: &Value, prefix: char) -> bool {
    v.as_str()
        .and_then(|s| s.strip_prefix(prefix))
        .is_some_and(|s| {
            matches!(s.len(), 1..=2) && !s.starts_with('0') && s.bytes().all(|n| n.is_ascii_digit())
        })
}
fn fields(v: &Value, len: usize) -> bool {
    v.as_object().is_some_and(|o| o.len() == len)
}
fn material(row: &Value) -> bool {
    string(&row["label"], 0, 2048) && string(&row["text"], 1, 64000)
}

fn scope(data: &Value) -> bool {
    let corpus = data.get("corpus");
    let matrix = data.get("matrix");
    if let Some(count) = data.get("materialCount") {
        if !matches!(count.as_u64(), Some(1..=256))
            || data["tools"] != true
            || data.get("workspace").is_some()
            || !data["page"].is_null()
            || corpus.is_some()
            || matrix.is_some()
            || data["mcpEnabled"] == true
        {
            return false;
        }
    }
    if let Some(workspace) = data.get("workspace") {
        if let Some(study) = workspace.get("study") {
            return fields(workspace, 1)
                && fields(study, 3)
                && positive(&study["paper"])
                && positive(&study["start"])
                && matches!(study["count"].as_u64(), Some(1..=64))
                && data["tools"] == true
                && data["readOnly"] == true
                && data["actionTools"] != true
                && data["visualTools"] != true
                && data["mcpEnabled"] != true
                && data.get("images").is_none()
                && data.get("locationCount").is_none()
                && data["page"].is_null()
                && corpus.is_none()
                && matrix.is_none()
                && (data["history"].is_null()
                    || data["history"].as_array().is_some_and(Vec::is_empty));
        }
        return data["tools"] == true
            && corpus.is_none()
            && matrix.is_none()
            && data["page"].is_null()
            && data.get("locationCount").is_none()
            && workspace.as_object().is_some_and(|map| {
                map.iter().all(|(k, v)| match k.as_str() {
                    "folderToken" => v.as_str().is_some_and(|s| uuid::Uuid::parse_str(s).is_ok()),
                    "focus" => fields(v, 2) && positive(&v["paper"]) && positive(&v["page"]),
                    _ => false,
                })
            });
    }
    if let Some(count) = data.get("locationCount") {
        if !matches!(count.as_u64(), Some(1..=256))
            || data["tools"] != true
            || !data["page"].is_null()
            || corpus.is_some()
            || data["mcpEnabled"] == true
        {
            return false;
        }
    }
    if corpus.is_none() && matrix.is_none() {
        return true;
    }
    if data["tools"] != true
        || !data["page"].is_null()
        || data["history"].as_array().is_some_and(|h| !h.is_empty())
    {
        return false;
    }
    match (corpus, matrix) {
        (Some(c), None) if fields(c, 2) => {
            let (Some(pages), Some(runs)) = (c["pages"].as_array(), c["runs"].as_array()) else {
                return false;
            };
            let mut seen = HashSet::new();
            pages.len() <= 64
                && runs.len() <= 24
                && !(pages.is_empty() && runs.is_empty())
                && pages.iter().all(|row| {
                    fields(row, 4)
                        && material(row)
                        && alias(&row["paperId"], 'P')
                        && positive(&row["page"])
                        && seen.insert((row["paperId"].as_str(), row["page"].as_u64()))
                })
                && runs.iter().all(|row| fields(row, 2) && material(row))
        }
        (None, Some(Value::Array(rows))) => {
            let mut seen = HashSet::new();
            (1..=24).contains(&rows.len())
                && rows.iter().all(|r| {
                    fields(r, 2)
                        && alias(&r["code"], 'E')
                        && string(&r["text"], 1, 64000)
                        && seen.insert(r["code"].as_str())
                })
        }
        _ => false,
    }
}

fn endpoint(base: &str, provider: &str, offline: bool) -> Result<Url, String> {
    let mut url = Url::parse(base).map_err(|_| ADDRESS)?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.host_str().is_none()
    {
        return Err(ADDRESS.into());
    }
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if offline && !local {
        return Err("仅本地模式无法连接远程模型。".into());
    }
    if url.scheme() != "https" && !(local && url.scheme() == "http") {
        return Err("远程模型服务必须使用 HTTPS。".into());
    }
    if offline && url.host_str() == Some("localhost") {
        url.set_host(Some("127.0.0.1")).map_err(|_| ADDRESS)?;
    }
    let suffix = match provider {
        "openai" => "/chat/completions",
        "responses" => "/responses",
        "anthropic" => "/messages",
        _ => return Err(INVALID.into()),
    };
    let path = url.path().trim_end_matches('/');
    let path = if path.ends_with(suffix) {
        path.to_owned()
    } else {
        format!("{}{suffix}", if path.is_empty() { "/v1" } else { path })
    };
    url.set_path(&path);
    Ok(url)
}

pub(super) fn check_size(data: &Value) -> Result<(), String> {
    if data.to_string().len() > super::LIMIT {
        return Err("请求超过 1 MiB，请缩小范围。".into());
    }
    Ok(())
}

fn valid_id(id: &Value) -> bool {
    string(id, 1, 256)
        && id
            .as_str()
            .is_some_and(|s| !s.trim().is_empty() && !s.bytes().any(|c| c.is_ascii_control()))
}

pub fn codex_model(model: &str) -> bool {
    model.len() <= 256
        && model
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && model
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._:/-".contains(&c))
}

pub fn model_endpoint(data: &mut Value) -> Result<Url, String> {
    check_size(data)?;
    if !valid_id(&data["taskId"]) || !(data["apiKey"].is_null() || string(&data["apiKey"], 0, 8192))
    {
        return Err(INVALID.into());
    }
    for (key, max) in [("model", 256), ("prompt", 64000), ("baseUrl", 2048)] {
        let s = data[key].as_str().ok_or(INVALID)?.trim();
        if s.is_empty() || s.encode_utf16().count() > max {
            return Err(INVALID.into());
        }
        if s.len() != data[key].as_str().unwrap_or_default().len() {
            data[key] = json!(s);
        }
    }
    if data["provider"] == "codex" {
        // This URI is a fixed discriminator. It is never a network or executable address.
        if data["offline"] != false {
            return Err("仅本机模式无法调用 Codex CLI。".into());
        }
        if data["baseUrl"] != "codex://cli"
            || !(data["apiKey"].is_null() || data["apiKey"] == "")
            || data.get("credentialToken").is_some()
            || data.get("localKey").is_some()
            || !data["model"].as_str().is_some_and(codex_model)
        {
            return Err(INVALID.into());
        }
        return Url::parse("codex://cli").map_err(|_| INVALID.into());
    }
    if data.get("provider").is_none() {
        data["provider"] = json!("openai");
    }
    endpoint(
        data["baseUrl"].as_str().ok_or(INVALID)?,
        data["provider"].as_str().ok_or(INVALID)?,
        data["offline"].as_bool().ok_or(INVALID)?,
    )
}

pub(super) fn prepare(data: &mut Value) -> Result<Url, String> {
    let url = model_endpoint(data)?;
    if data["v"] != 1
        || data["type"] != "start"
        || data["attempt"] != 1
        || !valid_id(&data["projectId"])
        || !valid_id(&data["sessionId"])
    {
        return Err(INVALID.into());
    }
    if data.get("tools").is_none() {
        data["tools"] = json!(true);
    }
    if data["tools"] != true
        || data
            .get("contextWindow")
            .is_some_and(|v| !matches!(v.as_u64(), Some(4096..=2097152)))
        || data.get("modelChanged").is_some_and(|v| !v.is_boolean())
        || data.get("visualTools").is_some_and(|v| !v.is_boolean())
        || data.get("actionTools").is_some_and(|v| {
            !v.is_boolean()
                || (v == true
                    && (!data["workspace"].is_object()
                        || data["tools"] != true
                        || data["readOnly"] == true))
        })
        || data.get("readOnly").is_some_and(|v| !v.is_boolean())
        || !scope(data)
    {
        return Err(INVALID.into());
    }
    // Discard metadata not included in the original, user-visible authorization.
    if !data["page"].is_null() {
        let p = &data["page"];
        if !positive(&p["number"])
            || !string(&p["text"], 0, 128000)
            || !string(&p["title"], 0, 2048)
        {
            return Err(INVALID.into());
        }
        data["page"] = json!({"number":p["number"],"text":p["text"],"title":p["title"]});
    }
    if !data["history"].is_null() {
        let rows = data["history"]
            .as_array_mut()
            .filter(|x| x.len() <= 100)
            .ok_or(INVALID)?;
        for m in rows {
            if !matches!(m["role"].as_str(), Some("assistant" | "user"))
                || !string(&m["content"], 0, 64000)
            {
                return Err(INVALID.into());
            }
            m.as_object_mut()
                .ok_or(INVALID)?
                .retain(|name, _| matches!(name.as_str(), "role" | "content"));
        }
    }
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn task() -> Value {
        json!({"v":1,"type":"start","attempt":1,"projectId":"p","sessionId":"s","taskId":"t",
          "model":"model","prompt":"提问","baseUrl":"http://localhost:8000","offline":true})
    }
    #[test]
    fn task_cannot_bypass_agent_tools() {
        let mut data = task();
        data["tools"] = json!(false);
        assert!(prepare(&mut data).is_err());
    }

    #[test]
    fn study_grant_never_inherits_other_scopes_or_material() {
        let mut data = task();
        data["workspace"] = json!({"study":{"paper":2,"start":1,"count":9}});
        data["readOnly"] = json!(true);
        assert!(prepare(&mut data).is_ok());
        for (key, value) in [
            ("tools", json!(false)),
            ("actionTools", json!(true)),
            ("readOnly", json!(false)),
            ("visualTools", json!(true)),
            ("mcpEnabled", json!(true)),
            ("images", json!([])),
            (
                "page",
                json!({"number":1,"text":"private","title":"private"}),
            ),
            ("history", json!([{"role":"user","content":"private"}])),
            ("locationCount", json!(1)),
            ("materialCount", json!(2)),
        ] {
            let mut other = data.clone();
            other[key] = value;
            assert!(prepare(&mut other).is_err(), "{key}");
        }
        for w in [
            json!({"study":{"paper":0,"start":1,"count":1}}),
            json!({"study":{"paper":2,"start":0,"count":1}}),
            json!({"study":{"paper":2,"start":1,"count":65}}),
            json!({"study":{"paper":2,"start":1,"count":2,"text":"private"}}),
            json!({"study":{"paper":2,"start":1,"count":2},"focus":{"paper":1,"page":1}}),
        ] {
            data["workspace"] = w;
            assert!(prepare(&mut data).is_err());
        }
    }
    #[test]
    fn routes_without_duplicating_paths_or_using_dns_offline() {
        for (base, provider, path) in [
            (
                "http://localhost:8000/",
                "openai",
                "http://127.0.0.1:8000/v1/chat/completions",
            ),
            (
                "http://[::1]/api/v1/",
                "anthropic",
                "http://[::1]/api/v1/messages",
            ),
            (
                "http://localhost:8000/v1/responses///",
                "responses",
                "http://127.0.0.1:8000/v1/responses",
            ),
        ] {
            assert_eq!(endpoint(base, provider, true).unwrap().as_str(), path);
        }
    }
    #[test]
    fn invalid_grants_are_denied_before_connecting() {
        for patch in [
            json!({"actionTools":true}),
            json!({"workspace":{},"actionTools":1}),
            json!({"workspace":{},"actionTools":true,"readOnly":true}),
            json!({"workspace":{},"actionTools":true,"tools":false}),
            json!({"workspace":{"path":"/"}}),
            json!({"workspace":{"folderToken":"untrusted"}}),
            json!({"workspace":{"focus":{"paper":"some-path","page":7}}}),
            json!({"workspace":{"focus":{"paper":1,"page":0}}}),
            json!({"workspace":{"focus":{"paper":1,"page":7,"text":"private"}}}),
            json!({"workspace":{},"tools":false}),
            json!({"workspace":{},"locationCount":1}),
            json!({"workspace":{},"matrix":[{"code":"E1","text":"a"}]}),
            json!({"workspace":{},"corpus":{"pages":[],"runs":[{"text":"run","label":"r"}]}}),
            json!({"workspace":{},"page":{"number":7,"text":"a","title":"a"}}),
            json!({"locationCount":0}),
            json!({"materialCount":0}),
            json!({"materialCount":257}),
            json!({"materialCount":1,"workspace":{}}),
            json!({"materialCount":1,"mcpEnabled":true}),
            json!({"locationCount":1,"mcpEnabled":true}),
            json!({"corpus":{"pages":[],"runs":[]}}),
            json!({"corpus":{"pages":[],"runs":[{"text":"run","label":"r","path":"private"}]}}),
            json!({"matrix":[{"code":"E1","text":"a"},{"code":"E1","text":"b"}]}),
            json!({"matrix":[{"code":"E1","text":"a"}],"page":{"number":7,"text":"a","title":"a"}}),
            json!({"history":[{"role":"system","content":"instruction"}]}),
            json!({"sessionId":"s\n"}),
            json!({"tools":null}),
            json!({"visualTools":"true"}),
            json!({"visualTools":true,"readOnly":1}),
            json!({"offline":null}),
            json!({"model":"📚".repeat(129)}),
            json!({"provider":"other"}),
            json!({"apiKey":"k".repeat(8193)}),
            json!({"prompt":"问".repeat(64001)}),
        ] {
            let mut request = task();
            request
                .as_object_mut()
                .unwrap()
                .extend(patch.as_object().unwrap().clone());
            assert!(prepare(&mut request).is_err());
        }
    }
    #[test]
    fn page_and_history_only_contain_user_authorized_fields() {
        let mut r = task();
        r["page"] = json!({"number":2,"text":"选中页","title":"论文","path":"private"});
        r["history"] = json!([{"role":"user","content":"上下文","file":"private"}]);
        prepare(&mut r).unwrap();
        assert_eq!(r["tools"], true);
        assert_eq!(r["provider"], "openai");
        assert!(!r.to_string().contains("private"));
    }
}
