//! Match a tool event to this request before forwarding it to the UI.
use serde_json::Value;
pub(crate) const NAMES: [&str; 7] = [
    "read_page",
    "read_selected_pages",
    "propose_draft",
    "search_selected_papers",
    "read_selected_page",
    "inspect_selected_runs",
    "propose_matrix_patch",
];

pub(super) fn workspace_tool(name: &Value, request: &Value) -> bool {
    match name.as_str() {
        Some("list_actions" | "run_action") => {
            request["workspace"].is_object()
                && request["actionTools"] == true
                && request["tools"] == true
                && request["readOnly"] != true
        }
        Some("read_location") => request["locationCount"].is_number(),
        Some(
            "list_project" | "search_project" | "read_project" | "search_paper" | "read_paper",
        ) => request["workspace"].is_object(),
        Some("list_files" | "search_files" | "read_file" | "read_pdf_file") => {
            request["workspace"]["folderToken"].is_string()
        }
        _ => false,
    }
}

pub(super) fn permitted(event: &Value, request: &Value) -> bool {
    if request["tools"] == false {
        return false;
    }
    let corpus = &request["corpus"];
    if let Some(rows) = request["matrix"].as_array() {
        if event["name"] != "propose_matrix_patch" || !corpus.is_null() {
            return false;
        }
        let Some(raw) = event["row"].as_str() else {
            return false;
        };
        let fields: Vec<_> = raw.split('｜').collect();
        return fields.len() == 4
            && matches!(fields[1], "方法" | "数据集" | "结果")
            && !raw.contains(['\n', '\r', '|'])
            && !fields[2].trim().is_empty()
            && !fields[3].trim().is_empty()
            && rows.iter().any(|row| {
                row["code"] == fields[0]
                    && row["text"]
                        .as_str()
                        .is_some_and(|text| text.contains(fields[3]))
            });
    }
    match event["name"].as_str() {
        Some("read_page") => request["page"].is_object(),
        Some("propose_draft") => true,
        Some("inspect_selected_runs") => corpus["runs"].as_array().is_some_and(|r| !r.is_empty()),
        Some("search_selected_papers" | "read_selected_page" | "read_selected_pages") => {
            let Some(pages) = corpus["pages"].as_array().filter(|v| !v.is_empty()) else {
                return false;
            };
            let Some(ids) = event["pages"].as_array() else {
                return false;
            };
            let valid_count = if event["name"] == "read_selected_page" {
                ids.len() == 1
            } else if event["name"] == "read_selected_pages" {
                pages.len() > 1
                    && (1..=8).contains(&ids.len())
                    && ids
                        .windows(2)
                        .all(|w| w[0].as_u64().and_then(|n| n.checked_add(1)) == w[1].as_u64())
            } else {
                ids.len() <= 8
            };
            valid_count
                && ids
                    .iter()
                    .all(|v| v.as_u64().is_some_and(|i| i < pages.len() as u64))
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn scopes_are_explicit_and_disjoint() {
        let mut req = json!({"corpus":{"pages":[{}],"runs":[]}});
        let read = json!({"name":"read_selected_page","pages":[0]});
        assert!(permitted(&read, &req));
        assert!(!permitted(
            &json!({"name":"read_selected_page","pages":[1]}),
            &req
        ));
        assert!(!permitted(
            &json!({"name":"search_selected_papers","pages":[-1]}),
            &req
        ));
        assert!(!permitted(&json!({"name":"inspect_selected_runs"}), &req));
        assert!(!permitted(&json!({"name":"read_page"}), &req));
        req["tools"] = json!(false);
        assert!(!permitted(&read, &req));
        let matrix = json!({"matrix":[{"code":"E1","text":"真实原句"}]});
        assert!(permitted(
            &json!({"name":"propose_matrix_patch","row":"E1｜方法｜概括｜真实原句"}),
            &matrix
        ));
        assert!(!permitted(
            &json!({"name":"propose_matrix_patch","row":"E1｜方法｜概括｜虚构原句"}),
            &matrix
        ));
        assert!(!permitted(&json!({"name":"propose_draft"}), &matrix));
    }
}
