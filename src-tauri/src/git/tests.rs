use super::*;
use crate::ipc_tests::call;
use serde_json::json;
use std::{fs, path::Path};
use tauri::{
    test::{mock_builder, mock_context, noop_assets},
    WebviewWindowBuilder,
};
use tempfile::tempdir;
use uuid::Uuid;

fn local(path: &Path, args: &[&str]) {
    let output = command::git_command()
        .unwrap()
        .current_dir(path)
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn identity(root: &Path) {
    local(root, &["config", "user.name", "Tester"]);
    local(root, &["config", "user.email", "test@example.invalid"]);
    local(root, &["config", "commit.gpgsign", "false"]);
    local(root, &["config", "core.autocrlf", "false"]);
}

fn selected(path: &Path) -> LocalDirectory {
    fs::create_dir(path).unwrap();
    LocalDirectory::selected(path).unwrap()
}

async fn apply(dir: &LocalDirectory, before: &Report, action: Action) -> Report {
    match execute(dir, Some(&before.revision), action).await.unwrap() {
        Reply::Repository { repository } => repository,
        _ => panic!("expected refreshed repository"),
    }
}

async fn setup(dir: &LocalDirectory) -> Report {
    let before = inspect(dir).await.unwrap();
    assert!(!before.initialized);
    let report = apply(dir, &before, Action::Init).await;
    assert_eq!(report.branch, "main");
    identity(&dir.path);
    report
}

async fn commit(dir: &LocalDirectory, name: &str, content: &str) -> Report {
    fs::write(dir.path.join(name), content).unwrap();
    let report = inspect(dir).await.unwrap();
    let staged = apply(dir, &report, Action::Stage { path: None }).await;
    apply(
        dir,
        &staged,
        Action::Commit {
            message: "保存实验".into(),
        },
    )
    .await
}

#[tokio::test]
async fn initial_partial_staging_literal_paths_and_history() {
    let temp = tempdir().unwrap();
    let dir = selected(&temp.path().join("实验 1"));
    setup(&dir).await;
    let name = "-a [1].py";
    fs::write(dir.path.join(name), "first\n").unwrap();
    fs::write(dir.path.join("-a 1.py"), "other\n").unwrap();
    let status = inspect(&dir).await.unwrap();
    let path = Some(name.to_owned());
    let read = |staged| Action::Diff {
        path: name.into(),
        staged,
    };
    assert!(diff(&dir, &status, &read(false))
        .await
        .unwrap()
        .contains("+first"));
    let staged = apply(&dir, &status, Action::Stage { path: path.clone() }).await;
    assert_eq!(staged.changes.iter().filter(|c| c.matches(true)).count(), 1);
    let undone = apply(&dir, &staged, Action::Unstage { path }).await;
    assert!(undone.changes.iter().all(|c| c.worktree == '?'));
    let first = commit(&dir, name, "first\n").await;
    assert!(first.changes.is_empty());
    assert_eq!(first.history.len(), 1);
    assert!(diff(
        &dir,
        &first,
        &Action::Show {
            hash: first.head.clone()
        }
    )
    .await
    .unwrap()
    .contains("+first"));
    fs::write(dir.path.join(name), "second\n").unwrap();
    let staged = apply(
        &dir,
        &inspect(&dir).await.unwrap(),
        Action::Stage { path: None },
    )
    .await;
    fs::write(dir.path.join(name), "third\n").unwrap();
    assert!(
        matches!(execute(&dir, Some(&staged.revision), Action::Commit { message:"过时".into() }).await, Err(s) if s == CHANGED)
    );
    let both = inspect(&dir).await.unwrap();
    assert!(both.changes[0].matches(true) && both.changes[0].matches(false));
    assert!(diff(&dir, &both, &read(true))
        .await
        .unwrap()
        .contains("+second"));
    assert!(diff(&dir, &both, &read(false))
        .await
        .unwrap()
        .contains("+third"));
    let committed = apply(
        &dir,
        &both,
        Action::Commit {
            message: "仅暂存区".into(),
        },
    )
    .await;
    assert_eq!(committed.changes[0].worktree, 'M');
    assert_eq!(committed.changes[0].index, '.');
    assert!(mutate(
        &dir,
        &committed,
        &Action::SwitchBranch {
            branch: "main".into()
        }
    )
    .await
    .is_err());
    fs::write(dir.path.join(name), "second\n").unwrap();
    local(&dir.path, &["mv", "--", name, "新文件.py"]);
    let renamed = inspect(&dir).await.unwrap();
    assert_eq!(renamed.changes[0].original.as_deref(), Some(name));
    let undone = apply(
        &dir,
        &renamed,
        Action::Unstage {
            path: Some("新文件.py".into()),
        },
    )
    .await;
    assert!(undone.changes.iter().all(|c| !c.matches(true)));
    assert!(dir.path.join("新文件.py").exists());
}

#[tokio::test]
async fn branches_and_non_forcing_sync_against_private_temporary_remote() {
    let temp = tempdir().unwrap();
    let dir = selected(&temp.path().join("local"));
    setup(&dir).await;
    let first = commit(&dir, "run.py", "1\n").await;
    let feature = apply(
        &dir,
        &first,
        Action::CreateBranch {
            branch: "exp/run-1".into(),
        },
    )
    .await;
    assert_eq!(feature.branch, "exp/run-1");
    let main = apply(
        &dir,
        &feature,
        Action::SwitchBranch {
            branch: "main".into(),
        },
    )
    .await;
    assert_eq!(main.branch, "main");
    let bare = temp.path().join("remote");
    fs::create_dir(&bare).unwrap();
    local(&bare, &["init", "--bare", "--initial-branch=main"]);
    let url = reqwest::Url::from_directory_path(&bare)
        .unwrap()
        .to_string();
    let remote = apply(&dir, &main, Action::AddRemote { url: url.clone() }).await;
    let pushed = apply(&dir, &remote, Action::Push).await;
    assert_eq!(pushed.upstream, "origin/main");
    let peer = selected(&temp.path().join("peer"));
    let cloned = apply(&peer, &inspect(&peer).await.unwrap(), Action::Clone { url }).await;
    assert_eq!(cloned.head, first.head);
    identity(&peer.path);
    let next = commit(&peer, "run.py", "2\n").await;
    apply(&peer, &next, Action::Push).await;
    let fetched = apply(&dir, &pushed, Action::Fetch).await;
    assert_eq!(fetched.behind, 1);
    let pulled = apply(&dir, &fetched, Action::Pull).await;
    assert_eq!(pulled.head, next.head);
    assert_eq!(fs::read_to_string(dir.path.join("run.py")).unwrap(), "2\n");
    fs::write(dir.path.join(".git/info/exclude"), "cached.py\n").unwrap();
    fs::write(dir.path.join("cached.py"), "local data\n").unwrap();
    let incoming = commit(&peer, "cached.py", "from remote\n").await;
    apply(&peer, &incoming, Action::Push).await;
    assert!(mutate(&dir, &pulled, &Action::Pull).await.is_err());
    assert_eq!(
        fs::read_to_string(dir.path.join("cached.py")).unwrap(),
        "local data\n"
    );
    fs::rename(dir.path.join("cached.py"), temp.path().join("saved.py")).unwrap();
    let refreshed = inspect(&dir).await.unwrap();
    apply(&dir, &refreshed, Action::Pull).await;
    let ours = commit(&dir, "run.py", "ours\n").await;
    let theirs = commit(&peer, "run.py", "theirs\n").await;
    apply(&peer, &theirs, Action::Push).await;
    assert!(mutate(&dir, &ours, &Action::Push).await.is_err());
    assert!(mutate(&dir, &ours, &Action::Pull).await.is_err());
    let state = inspect(&dir).await.unwrap();
    assert_eq!(state.head, ours.head);
    assert_eq!((state.ahead, state.behind), (1, 1));
    assert_eq!(
        fs::read_to_string(dir.path.join("run.py")).unwrap(),
        "ours\n"
    );
}

#[tokio::test]
async fn conflicts_detached_head_and_interrupted_operations_are_not_silently_committed() {
    let temp = tempdir().unwrap();
    let dir = selected(&temp.path().join("local"));
    setup(&dir).await;
    let initial = commit(&dir, "input data.md", "first\n").await;
    local(&dir.path, &["checkout", "--detach", "HEAD"]);
    let detached = inspect(&dir).await.unwrap();
    assert!(detached.branch.is_empty());
    assert_eq!(detached.head, initial.head);
    apply(
        &dir,
        &detached,
        Action::CreateBranch {
            branch: "compare".into(),
        },
    )
    .await;
    commit(&dir, "input data.md", "ours\n").await;
    local(&dir.path, &["switch", "main"]);
    let main = commit(&dir, "input data.md", "theirs\n").await;
    assert!(run(&dir.path, &["merge", "compare"], None).await.is_err());
    let conflict = inspect(&dir).await.unwrap();
    assert_eq!(conflict.operation.as_deref(), Some("合并"));
    assert!(conflict.changes[0].conflict);
    assert_eq!(conflict.changes[0].path, "input data.md");
    assert!(mutate(&dir, &conflict, &Action::Stage { path: None })
        .await
        .is_err());
    local(&dir.path, &["add", "--", "input data.md"]);
    let ongoing = inspect(&dir).await.unwrap();
    assert!(mutate(
        &dir,
        &ongoing,
        &Action::Commit {
            message: "unexpected".into()
        }
    )
    .await
    .is_err());
    assert_eq!(inspect(&dir).await.unwrap().head, main.head);
}

#[tokio::test]
async fn refuses_ancestor_discovery_outside_paths_and_unreviewed_refs() {
    let temp = tempdir().unwrap();
    let dir = selected(&temp.path().join("parent"));
    setup(&dir).await;
    let nested = selected(&dir.path.join("child"));
    assert!(!inspect(&nested).await.unwrap().initialized);
    fs::write(nested.path.join(".git"), "gitdir: ../.git").unwrap();
    assert!(inspect(&nested).await.is_err());
    let report = inspect(&dir).await.unwrap();
    for path in ["../other", ".", ".git/config", ":(glob)*", "/tmp/file"] {
        assert!(stage(&dir, &report, Some(path), false).await.is_err());
        assert!(diff(
            &dir,
            &report,
            &Action::Diff {
                path: path.into(),
                staged: false
            }
        )
        .await
        .is_err());
    }
    assert!(diff(
        &dir,
        &report,
        &Action::Show {
            hash: "--all".into()
        }
    )
    .await
    .is_err());
    for name in ["--force", "main~1", "@{-1}", "x:y", "a/b..c", "new.lock"] {
        assert!(!valid_name(name));
    }
    for raw in [
        "https://user:pass@example.org/a",
        "ext::foo",
        "https://example.org/?key=1",
        "ssh://user@host/path",
        "http://example.org/repo",
    ] {
        assert!(!valid_address(raw, false));
    }
    assert!(valid_address("git@github.com:group/repo.git", true));
    assert!(valid_address("https://example.org/group/repo.git", false));
    assert!(serde_json::from_value::<Action>(
        json!({"action":"stage","path":"file","args":["-A"]})
    )
    .is_err());
    #[cfg(unix)]
    {
        let outside = temp.path().join("secret");
        fs::write(&outside, "sensitive").unwrap();
        std::os::unix::fs::symlink(outside, dir.path.join("link")).unwrap();
        assert!(untracked(dir.verify().unwrap(), "link").is_err());
    }
}

#[test]
fn ipc_checks_the_active_binding_and_excludes_the_data_directory() {
    let temp = tempdir().unwrap();
    let db =
        tauri::async_runtime::block_on(Storage::open(&temp.path().join("vell.sqlite3"))).unwrap();
    let dir = selected(&temp.path().join("repo"));
    let id = Uuid::new_v4().to_string();
    let app = mock_builder()
        .manage(db)
        .invoke_handler(tauri::generate_handler![
            crate::experiment::experiment_directory,
            super::git_repository
        ])
        .build(mock_context(noop_assets()))
        .unwrap();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    call(&window, "experiment_directory", json!({"projectId":id})).unwrap();
    use tauri::Manager;
    let storage = app.state::<Storage>();
    let bind = |folder: &LocalDirectory| {
        tauri::async_runtime::block_on(sqlx::query("INSERT OR REPLACE INTO experiment_directories (project_id,binding,path,identity) VALUES(?,?,?,?)")
            .bind(&id).bind(&folder.binding).bind(folder.path.to_str().unwrap()).bind(&folder.identity).execute(&storage.db)).unwrap();
    };
    let status = |id: &str, binding: &str| {
        call(
            &window,
            "git_repository",
            json!({"projectId":id,"binding":binding,"request":{"action":"status"}}),
        )
    };
    // Preparing a project must not grant Git access to any other part of
    // Vell's own data, even if the caller supplies the path explicitly.
    let prepare = |project: &str| {
        call(
            &window,
            "experiment_directory",
            json!({"projectId":project, "prepareProject": true, "path":dir.path}),
        )
    };
    assert!(prepare(&id).is_err());
    tauri::async_runtime::block_on(crate::storage::commit(
        &storage,
        crate::storage::folders::Batch::new().unwrap(),
        0,
        &json!({"schema":1,"active":id,"projects":[{"id":id,"name":"Lab"}]}).to_string(),
    ))
    .unwrap();
    let automatic = prepare(&id).unwrap();
    assert_eq!(automatic["automatic"], true);
    assert_eq!(automatic["name"], "Code/Workspace");
    let binding = automatic["binding"].as_str().unwrap();
    assert_eq!(
        status(&id, binding).unwrap()["repository"]["initialized"],
        false
    );
    assert!(status(&Uuid::new_v4().to_string(), binding).is_err());
    bind(&dir);
    assert!(status(&id, binding).is_err());
    assert!(status(&id, &dir.binding).is_err());
    let other = tempdir().unwrap();
    let allowed = selected(&other.path().join("repo"));
    bind(&allowed);
    assert!(status(&Uuid::new_v4().to_string(), &allowed.binding).is_err());
    assert!(status(&id, &dir.binding).is_err());
    let result = status(&id, &allowed.binding).unwrap();
    assert_eq!(result["repository"]["initialized"], false);
    assert!(!result.to_string().contains(&allowed.binding));
    fs::rename(&allowed.path, other.path().join("moved")).unwrap();
    fs::create_dir(&allowed.path).unwrap();
    assert!(status(&id, &allowed.binding).is_err());
}
