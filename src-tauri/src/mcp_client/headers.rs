//! HTTP routing headers for 2026-07-28. Names from schemas are confined to
//! Mcp-Param-* and each value is read from the exact approved argument path.
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde_json::Value;
use std::collections::HashMap;

const INVALID: &str = "MCP 工具的路由参数无效或过长。";
const SAFE_INTEGER: u64 = 9_007_199_254_740_991;
#[derive(Default)]
pub(super) struct Routes(HashMap<String, Vec<Field>>);
struct Field {
    header: HeaderName,
    path: Vec<String>,
    kind: String,
}

fn encode(value: &str) -> Result<HeaderValue, String> {
    let plain = value.trim() == value
        && value.bytes().all(|b| (32..=126).contains(&b))
        && !(value.starts_with("=?base64?") && value.ends_with("?="));
    let formatted = if plain {
        value.to_string()
    } else {
        format!("=?base64?{}?=", STANDARD.encode(value))
    };
    if formatted.len() > 8192 {
        return Err(INVALID.into());
    }
    let mut header = HeaderValue::from_str(&formatted).map_err(|_| INVALID)?;
    header.set_sensitive(true);
    Ok(header)
}

fn annotations(schema: &Value) -> usize {
    match schema {
        Value::Object(map) => {
            usize::from(map.contains_key("x-mcp-header"))
                + map.values().map(annotations).sum::<usize>()
        }
        Value::Array(items) => items.iter().map(annotations).sum(),
        _ => 0,
    }
}

fn collect(schema: &Value, path: &mut Vec<String>, fields: &mut Vec<Field>) -> Option<()> {
    if let Some(properties) = schema["properties"].as_object() {
        for (key, value) in properties {
            path.push(key.clone());
            if let Some(header) = value.get("x-mcp-header") {
                let suffix = header.as_str()?.parse::<HeaderName>().ok()?;
                let name = format!("mcp-param-{suffix}").parse::<HeaderName>().ok()?;
                let kind = value["type"].as_str()?;
                if !matches!(kind, "string" | "integer" | "boolean")
                    || fields.len() >= 64
                    || fields.iter().any(|f| f.header == name)
                {
                    return None;
                }
                fields.push(Field {
                    header: name,
                    path: path.clone(),
                    kind: kind.into(),
                });
            }
            collect(value, path, fields)?;
            path.pop();
        }
    }
    Some(())
}

impl Routes {
    pub fn register(&mut self, name: &str, schema: &Value) -> bool {
        let mut fields = vec![];
        if collect(schema, &mut Vec::new(), &mut fields).is_none()
            || fields.len() != annotations(schema)
        {
            return false;
        }
        self.0.insert(name.into(), fields);
        true
    }

    pub fn headers(&self, message: &Value) -> Result<HeaderMap, String> {
        let mut headers = HeaderMap::new();
        let method = message["method"].as_str().ok_or(INVALID)?;
        headers.insert(
            "mcp-method",
            HeaderValue::from_str(method).map_err(|_| INVALID)?,
        );
        if method == "tools/call" {
            let name = message["params"]["name"].as_str().ok_or(INVALID)?;
            headers.insert("mcp-name", encode(name)?);
            for field in self.0.get(name).ok_or(INVALID)? {
                let mut value = &message["params"]["arguments"];
                for part in &field.path {
                    value = &value[part];
                }
                if value.is_null() {
                    continue;
                }
                let header = match field.kind.as_str() {
                    "string" => encode(value.as_str().ok_or(INVALID)?)?,
                    "boolean" if value.is_boolean() => encode(&value.to_string())?,
                    "integer"
                        if value
                            .as_i64()
                            .is_some_and(|n| n.unsigned_abs() <= SAFE_INTEGER) =>
                    {
                        encode(&value.to_string())?
                    }
                    _ => return Err(INVALID.into()),
                };
                headers.insert(field.header.clone(), header);
            }
        }
        Ok(headers)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn routes_validate_paths_names_types_and_encoded_values() {
        let mut routes = Routes::default();
        let field = json!({"type":"string","x-mcp-header":"Group"});
        assert!(!routes.register("items", &json!({"items":field})));
        assert!(!routes.register(
            "duplicate",
            &json!({"properties":{"a":field,"b":{"type":"string","x-mcp-header":"GROUP"}}})
        ));
        assert!(!routes.register(
            "control",
            &json!({"properties":{"a":{"type":"string","x-mcp-header":"x\n"}}})
        ));
        assert!(routes.register(
            "lookup",
            &json!({"properties":{"filter":{"properties":{"group":field}}}})
        ));
        let request = |group: Value| json!({"method":"tools/call","params":{"name":"lookup","arguments":{"filter":{"group":group}}}});
        assert!(routes.headers(&request(json!(17))).is_err());
        let headers = routes.headers(&request(json!("书"))).unwrap();
        assert_eq!(
            headers["mcp-param-group"],
            format!("=?base64?{}?=", STANDARD.encode("书"))
        );
        assert!(!routes
            .headers(&request(Value::Null))
            .unwrap()
            .contains_key("mcp-param-group"));
    }
}
