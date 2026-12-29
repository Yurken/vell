use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
    SqlitePool,
};
use std::path::Path;
use std::time::Duration;
use tauri::State;

const INVALID: &str = "工作区数据不完整或校验失败。";
const STORE: &str = "无法保存工作区。请检查磁盘空间和写入权限。";
const CONFLICT: &str = "workspace_conflict";
#[path = "project_folders.rs"]
pub(crate) mod folders;
#[path = "storage_projects.rs"]
mod projects;

pub struct Storage {
    pub(crate) db: SqlitePool,
    pub(crate) folders: folders::ProjectFolders,
    pub(crate) key_cipher: crate::key_cipher::KeyCipher,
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
            .foreign_keys(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Full)
            .busy_timeout(Duration::from_secs(5));
        let db = SqlitePoolOptions::new()
            .max_connections(3)
            .connect_with(opts)
            .await?;
        // The local database holds credentials and grants. Only project files
        // determine which workspace to load.
        sqlx::query(
            "CREATE TABLE IF NOT EXISTS model_keys (
                account TEXT PRIMARY KEY, secret BLOB
            ) WITHOUT ROWID",
        )
        .execute(&db)
        .await?;
        let folders = folders::ProjectFolders::new(path).map_err(sqlx::Error::Protocol)?;
        folders.bootstrap().await.map_err(sqlx::Error::Protocol)?;
        Ok(Self {
            db,
            folders,
            key_cipher: crate::key_cipher::KeyCipher::new(path),
        })
    }
    pub(crate) async fn load(&self) -> Result<Workspace, String> {
        self.folders.load().await
    }
    async fn save(&self, revision: i64, data: String) -> Result<i64, String> {
        self.folders.save(revision, data, None).await
    }
    async fn delta(
        &self,
        base: i64,
        updates: Vec<projects::Delta>,
        active: Option<String>,
    ) -> Result<i64, String> {
        self.folders.delta(base, updates, active).await
    }
}
pub(crate) async fn commit(
    storage: &Storage,
    batch: folders::Batch,
    revision: i64,
    data: &str,
) -> Result<i64, String> {
    storage
        .folders
        .save(revision, data.into(), Some(batch))
        .await
}

#[tauri::command]
pub async fn save_workspace_delta(
    storage: State<'_, Storage>,
    revision: i64,
    updates: Vec<projects::Delta>,
    active: Option<String>,
) -> Result<i64, String> {
    storage.delta(revision, updates, active).await
}

#[derive(Serialize)]
pub struct Loaded {
    #[serde(flatten)]
    workspace: Workspace,
    incremental: bool,
}

#[tauri::command]
pub async fn load_workspace(storage: State<'_, Storage>) -> Result<Loaded, String> {
    Ok(Loaded {
        workspace: storage.load().await?,
        incremental: true,
    })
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
#[path = "storage_partition_tests.rs"]
mod partitions;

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
}
