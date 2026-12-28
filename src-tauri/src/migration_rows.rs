//! Only these table and column names can reach SQL. Do not introspect user settings or credentials.
use super::{Legacy, Record, INVALID};
use sqlx::{sqlite::SqliteConnectOptions, Connection, Row, SqliteConnection};
use std::{collections::BTreeSet, path::Path};
use tokio::fs;

const COLUMNS: &[(&str, &str)] = &[
    ("research_interests", "id topic"),
    (
        "papers",
        "id title authors abstract year doi tags file_path file_sha256 notes research_interest_id created_at",
    ),
    (
        "knowledge_notes",
        "id title content tags research_interest_id updated_at",
    ),
    (
        "paper_notes",
        "id paper_id page content highlight_text highlight_positions style updated_at",
    ),
    ("paper_corpus", "id paper_id text note page created_at"),
    (
        "writing_drafts",
        "id project_name main_tex bibtex tex_files notes research_interest_id updated_at",
    ),
    (
        "writing_versions",
        "id draft_id main_tex bibtex tex_files notes created_at",
    ),
    (
        "experiment_records",
        "id title config result notes created_at",
    ),
    (
        "experiment_snapshots",
        "id experiment_id title config_snapshot result_snapshot notes_snapshot created_at",
    ),
    ("submissions", "id title venue_name status deadline"),
    (
        "review_comments",
        "id submission_id reviewer round content response resolved",
    ),
    (
        "paper_versions",
        "id submission_id label tag content notes created_at",
    ),
    ("experiment_attachments", ""),
    ("experiment_code_sessions", ""),
    ("paper_figures", ""),
    ("paper_chunks", ""),
    (
        "submission_checklist",
        "id submission_id label checked sort_order",
    ),
    ("review_rounds", ""),
];

async fn snapshot(path: &Path) -> Result<(u64, std::time::SystemTime), String> {
    // immutable=1 has no WAL recovery or hot-journal handling. Require a quiescent copy.
    for suffix in ["-wal", "-journal"] {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        match fs::symlink_metadata(name).await {
            Ok(m) if m.is_file() && m.len() == 0 => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            _ => {
                return Err(
                    "旧库有未合并的日志。请先关闭小妍，使用完整的独立数据库副本，勿删除日志。"
                        .into(),
                )
            }
        }
    }
    let info = fs::symlink_metadata(path).await.map_err(|_| INVALID)?;
    if !info.is_file() {
        return Err(INVALID.into());
    }
    Ok((info.len(), info.modified().map_err(|_| INVALID)?))
}

pub(super) async fn read(path: &Path) -> Result<Legacy, String> {
    let before = snapshot(path).await?;
    let options = SqliteConnectOptions::new()
        .filename(path)
        .read_only(true)
        .immutable(true)
        .pragma("trusted_schema", "OFF")
        .pragma("query_only", "ON")
        .pragma("temp_store", "MEMORY");
    let mut db = SqliteConnection::connect_with(&options)
        .await
        .map_err(|_| INVALID)?;
    let mut tx = db.begin().await.map_err(|_| INVALID)?;
    let tables:BTreeSet<String>=sqlx::query_scalar(
        "SELECT name FROM sqlite_schema WHERE type='table' AND upper(sql) LIKE 'CREATE TABLE %' LIMIT 4096")
        .fetch_all(&mut *tx).await.map_err(|_|INVALID)?.into_iter().collect();
    let edition = if tables.contains("xiaoyan_write_audit") || tables.contains("app_settings") {
        "com.xiaoyan.desktop"
    } else if tables.contains("settings") || tables.contains("paper_corpus") {
        "com.researchcopilot.desktop"
    } else {
        return Err(INVALID.into());
    };
    if !tables.contains("papers")
        || ![
            "paper_notes",
            "writing_drafts",
            "knowledge_notes",
            "experiment_records",
        ]
        .iter()
        .any(|s| tables.contains(*s))
    {
        return Err(INVALID.into());
    }

    let mut result = Legacy {
        edition,
        bytes: before.0,
        ..Legacy::default()
    };
    let mut budget = 32_i64 * 1024 * 1024;
    let mut left = 50_000;
    for &(table, fields) in COLUMNS {
        if !tables.contains(table) {
            continue;
        }
        let count: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM {table}"))
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| INVALID)?;
        result.counts.insert(table, count);
        if fields.is_empty() || count == 0 {
            continue;
        }
        let columns: BTreeSet<String> = sqlx::query_scalar("SELECT name FROM pragma_table_info(?)")
            .bind(table)
            .fetch_all(&mut *tx)
            .await
            .map_err(|_| INVALID)?
            .into_iter()
            .collect();
        let fields: Vec<_> = fields
            .split_whitespace()
            .filter(|f| columns.contains(*f))
            .collect();
        if !fields.contains(&"id") || fields.len() < 2 {
            return Err(INVALID.into());
        }
        // Bound the allocation before materializing rows or a JS-facing preview.
        left -= count;
        let lengths = fields
            .iter()
            .map(|s| format!("coalesce(length(cast({s} as blob)),0)"))
            .collect::<Vec<_>>()
            .join("+");
        let size: i64 = sqlx::query_scalar(&format!("SELECT sum({lengths}) FROM {table}"))
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| INVALID)?;
        budget -= size;
        if budget < 0 || left < 0 {
            return Err("试迁移最多读取 5 万条记录和 32 MiB 正文，请分批导出。".into());
        }
        let projection = fields
            .iter()
            .map(|s| format!("coalesce(cast({s} as text),'')"))
            .collect::<Vec<_>>()
            .join(",");
        let rows = sqlx::query(&format!("SELECT {projection} FROM {table} ORDER BY id"))
            .fetch_all(&mut *tx)
            .await
            .map_err(|_| INVALID)?;
        let mut mapped = Vec::with_capacity(rows.len());
        let mut ids = BTreeSet::new();
        for row in rows {
            let mut record = Record::new();
            for (i, field) in fields.iter().enumerate() {
                record.insert(*field, row.try_get(i).map_err(|_| INVALID)?);
            }
            if record["id"].is_empty() || !ids.insert(record["id"].clone()) {
                return Err(INVALID.into());
            }
            mapped.push(record)
        }
        result.rows.insert(table, mapped);
    }
    // The standalone uploader recorded the original digest in the paper_upload audit row.
    // Do not return raw JSON, absolute paths or details of any other operation.
    if tables.contains("xiaoyan_write_audit") {
        let hashes: Vec<(String, String)> = sqlx::query_as(
            "SELECT entity_id, CASE WHEN json_valid(detail) THEN
              substr(CAST(json_extract(detail,'$.fileSha256') AS TEXT),1,65) ELSE '' END
             FROM xiaoyan_write_audit
             WHERE entity_type='paper' AND action='paper_upload'
               AND length(entity_id)<=128 ORDER BY created_at LIMIT 50001",
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| INVALID)?;
        if hashes.len() > 50000 {
            return Err(INVALID.into());
        }
        let hashes = hashes
            .into_iter()
            .collect::<std::collections::BTreeMap<_, _>>();
        if let Some(papers) = result.rows.get_mut("papers") {
            for paper in papers {
                if let Some(hash) = hashes.get(&paper["id"]) {
                    let disagreement = paper
                        .get("file_sha256")
                        .is_some_and(|h| !h.is_empty() && !h.eq_ignore_ascii_case(hash));
                    paper.insert(
                        "file_sha256",
                        if disagreement || hash.len() != 64 {
                            "invalid".into()
                        } else {
                            hash.clone()
                        },
                    );
                }
            }
        }
    }
    tx.commit().await.map_err(|_| INVALID)?;
    db.close().await.map_err(|_| INVALID)?;
    if before != snapshot(path).await? {
        return Err(super::CHANGED.into());
    }
    Ok(result)
}
