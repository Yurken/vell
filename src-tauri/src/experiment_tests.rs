use super::*;
use std::fs::{create_dir, hard_link, read_to_string, write};
use tempfile::tempdir;

fn file(path: &str, text: &str) -> CodeFile {
    CodeFile {
        path: path.into(),
        sha256: digest(text),
        text: text.into(),
    }
}

#[test]
fn lists_only_vetted_relative_paths_then_consumes_exact_selection() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("fixture");
    create_dir(&root).unwrap();
    for folder in [".git", "node_modules", "build", "src"] {
        create_dir(root.join(folder)).unwrap();
        write(root.join(folder).join("main.py"), "print(42)").unwrap();
    }
    for (name, text) in [
        ("settings.yaml", "seed: 7"),
        ("数据.csv", "epoch,loss\n1,0.5"),
        ("credentials.json", "{}"),
        ("id_rsa.txt", "not a key"),
        (".hidden.py", "print(4)"),
        ("run.log", "API_KEY = synthetic"),
        ("dataset.txt", "x\0x"),
        ("unknown.exe", "text"),
        ("config.toml", "password='synthetic'"),
        ("log.txt", "Authorization: Bearer example"),
        ("database.ini", "postgres://user:pass@localhost"),
    ] {
        write(root.join(name), text).unwrap();
    }
    write(root.join("huge.csv"), vec![b'x'; FILE_LIMIT + 1]).unwrap();
    write(root.join("other.txt"), [0xff, 0xff]).unwrap();
    write(tmp.path().join("external.txt"), "must not read").unwrap();
    hard_link(tmp.path().join("external.txt"), root.join("link.txt")).unwrap();
    let (listing, grant) = scan(&root).unwrap();
    let paths: Vec<_> = listing.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["settings.yaml", "src/main.py", "数据.csv"]);
    let raw = serde_json::to_string(&listing).unwrap();
    assert!(!raw.contains("print(42)") && !raw.contains("fixture") && !raw.contains("credentials"));
    let state = ExperimentState(Mutex::new(Some(grant)));
    assert!(state.take("another").is_err());
    let data = read_selected(
        state.take(&listing.token).unwrap(),
        vec!["src/main.py".into()],
    )
    .unwrap();
    assert_eq!(data.len(), 1);
    assert_eq!(data[0].text, "print(42)");
    assert!(state.take(&listing.token).is_err());
}

#[test]
fn changed_paths_and_even_equal_length_edits_require_reselection() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("fixture");
    create_dir(&root).unwrap();
    write(root.join("cfg.toml"), "seed=4").unwrap();
    let (_, grant) = scan(&root).unwrap();
    write(root.join("cfg.toml"), "seed=8").unwrap();
    assert!(read_selected(grant, vec!["cfg.toml".into()]).is_err());
    for paths in [
        vec![],
        vec!["cfg.toml", "cfg.toml"],
        vec!["../data.txt"],
        vec!["unlisted.log"],
    ] {
        let (_, grant) = scan(&root).unwrap();
        assert!(read_selected(grant, paths.into_iter().map(String::from).collect()).is_err());
    }
    let (_, mut grant) = scan(&root).unwrap();
    grant.started -= Duration::from_secs(901);
    assert!(read_selected(grant, vec!["cfg.toml".into()]).is_err());
}

#[cfg(unix)]
#[test]
fn links_cannot_escape_even_when_swapped_after_scan() {
    use std::os::unix::fs::symlink;
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("fixture");
    let folder = root.join("src");
    create_dir(&root).unwrap();
    create_dir(&folder).unwrap();
    write(folder.join("a.py"), "print(42)").unwrap();
    symlink(&folder, root.join("shortcut")).unwrap();
    symlink(folder.join("a.py"), root.join("alias.py")).unwrap();
    let (listing, grant) = scan(&root).unwrap();
    assert_eq!(listing.files.len(), 1);
    assert!(scan(&root.join("shortcut")).is_err());
    let outside = tmp.path().join("moved");
    std::fs::rename(&folder, &outside).unwrap();
    symlink(&outside, &folder).unwrap();
    assert!(read_selected(grant, vec!["src/a.py".into()]).is_err());
    assert!(export_to(&folder, &[file("x.py", "print(1)")]).is_err());
}

#[test]
fn rejects_forged_exports_before_any_write() {
    let tmp = tempdir().unwrap();
    for path in [
        "../file.py",
        "a/../file.py",
        "/tmp/file.py",
        "C:/file.py",
        r"dir\file.py",
        "a//file.py",
        "log.txt:stream.log",
        "con.py",
        "lpt1.txt",
        "dir./file.py",
        ".git/file.py",
        "keys/file.py",
        "run.exe",
        "token.txt",
        "dir/\u{202e}evil.log",
    ] {
        assert!(export_to(tmp.path(), &[file(path, "x")]).is_err(), "{path}");
    }
    let mut forged = file("log.txt", "seed=1");
    forged.text = "seed=2".into();
    for files in [
        vec![forged],
        vec![file("a.py", "x"), file("A.py", "y")],
        vec![file("config.yml", "api_key: test")],
        vec![file("a.csv", &"x".repeat(FILE_LIMIT + 1))],
        (0..9)
            .map(|i| file(&format!("{i}.log"), &"x".repeat(FILE_LIMIT)))
            .collect(),
        (0..41).map(|i| file(&format!("{i}.log"), "")).collect(),
    ] {
        assert!(export_to(tmp.path(), &files).is_err());
    }
    assert_eq!(tmp.path().read_dir().unwrap().count(), 0);
}

#[test]
fn exports_only_to_new_directories_with_preserved_utf8_and_no_overwrite() {
    let tmp = tempdir().unwrap();
    write(tmp.path().join("analysis.py"), "existing").unwrap();
    let files = [
        file("analysis.py", "print(42)"),
        file("logs/样本.txt", "结果\r\n"),
        file("logs/test.log", "ok"),
    ];
    let first = export_to(tmp.path(), &files).unwrap();
    let second = export_to(tmp.path(), &files).unwrap();
    assert_ne!(first, second);
    assert_eq!(
        read_to_string(tmp.path().join("analysis.py")).unwrap(),
        "existing"
    );
    for path in [first, second] {
        let folder = tmp.path().join(path);
        for file in &files {
            assert_eq!(read_to_string(folder.join(&file.path)).unwrap(), file.text);
        }
        let dir = Directory::root(&folder).unwrap();
        assert!(dir.create("analysis.py").is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            assert_eq!(
                std::fs::metadata(folder.join("analysis.py"))
                    .unwrap()
                    .mode()
                    & 0o177,
                0
            );
        }
    }
}
