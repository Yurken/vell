use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
    SqlitePool,
};
use std::path::Path;
use std::time::Duration;
use tauri::State;

pub struct Storage {
    pub(crate) db: SqlitePool,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Workspace {
    pub revision: i64,
    pub data: Option<String>,
}

impl Storage {
    pub async fn open(path: &Path) -> Result<Self, sqlx::Error> {
        let opts = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Full)
            .busy_timeout(Duration::from_secs(5));
        let db = SqlitePoolOptions::new()
            .max_connections(3)
            .connect_with(opts)
            .await?;
        let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
        let version: i64 = sqlx::query_scalar("PRAGMA user_version")
            .fetch_one(&mut *tx)
            .await?;
        match version {
            0 => {
                sqlx::raw_sql(include_str!("schema.sql"))
                    .execute(&mut *tx)
                    .await?;
            }
            1 => {}
            _ => {
                return Err(sqlx::Error::Protocol(
                    "资料由较新的 Vell 保存，请先升级应用。".into(),
                ))
            }
        }
        tx.commit().await?;
        Ok(Self { db })
    }

    async fn load(&self) -> Result<Workspace, String> {
        let (revision, data) = sqlx::query_as::<_, (i64, Option<String>)>(
            "SELECT revision, data FROM workspace WHERE id = 1",
        )
        .fetch_one(&self.db)
        .await
        .map_err(|_| "无法读取工作区，现有资料未被修改。")?;
        Ok(Workspace { revision, data })
    }

    async fn save(&self, revision: i64, data: String) -> Result<i64, String> {
        if !serde_json::from_str::<serde_json::Value>(&data).is_ok_and(|v| v.is_object()) {
            return Err("工作区数据格式不正确。".into());
        }
        // An atomic compare-and-swap also works when another instance has the file open.
        let mut tx = self.db.begin().await.map_err(|_| "无法开始保存工作区。")?;
        let updated: Option<i64> = sqlx::query_scalar(
            "UPDATE workspace SET data = ?, revision = revision + 1
             WHERE id = 1 AND revision = ? RETURNING revision",
        )
        .bind(data)
        .bind(revision)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| "无法保存工作区。请检查磁盘空间和写入权限。")?;
        let revision = updated.ok_or("workspace_conflict")?;
        tx.commit()
            .await
            .map_err(|_| "工作区保存失败，请重新核对版本。")?;
        Ok(revision)
    }
}

#[tauri::command]
pub async fn load_workspace(storage: State<'_, Storage>) -> Result<Workspace, String> {
    storage.load().await
}

#[tauri::command]
pub async fn save_workspace(
    storage: State<'_, Storage>,
    revision: i64,
    data: String,
) -> Result<i64, String> {
    storage.save(revision, data).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn snapshot_survives_restart_and_rejects_invalid_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("本地 空间.sqlite3");
        let storage = Storage::open(&path).await.unwrap();
        assert_eq!(
            storage.load().await.unwrap(),
            Workspace {
                revision: 0,
                data: None
            }
        );
        let data = r#"{"active":"甲","projects":[{"id":"甲","draft":"证据"},{"id":"乙"}]}"#;
        assert_eq!(storage.save(0, data.into()).await, Ok(1));
        for invalid in ["", "null", "[]", "false", "{"] {
            assert!(storage.save(1, invalid.into()).await.is_err());
        }
        storage.db.close().await;
        let other = Storage::open(&path).await.unwrap();
        assert_eq!(
            other.load().await.unwrap(),
            Workspace {
                revision: 1,
                data: Some(data.into())
            }
        );
    }

    #[tokio::test]
    async fn concurrent_instances_do_not_overwrite_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vell.sqlite3");
        let left = Storage::open(&path).await.unwrap();
        let right = Storage::open(&path).await.unwrap();
        let a = r#"{"project":"a"}"#;
        let b = r#"{"project":"b"}"#;
        let (ra, rb) = tokio::join!(left.save(0, a.into()), right.save(0, b.into()));
        let value = match (ra, rb) {
            (Ok(1), Err(e)) if e == "workspace_conflict" => a,
            (Err(e), Ok(1)) if e == "workspace_conflict" => b,
            other => panic!("Unexpected results: {other:?}"),
        };
        let actual = left.load().await.unwrap();
        assert_eq!(actual, right.load().await.unwrap());
        assert_eq!(
            actual,
            Workspace {
                revision: 1,
                data: Some(value.into())
            }
        );
        assert_eq!(left.save(1, "{}".into()).await, Ok(2));
    }

    #[tokio::test]
    async fn refuses_future_schema_without_altering_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vell.sqlite3");
        let storage = Storage::open(&path).await.unwrap();
        storage.save(0, "{}".into()).await.unwrap();
        sqlx::query("PRAGMA user_version = 2")
            .execute(&storage.db)
            .await
            .unwrap();
        assert!(Storage::open(&path).await.is_err());
        assert_eq!(storage.load().await.unwrap().revision, 1);
    }
}
