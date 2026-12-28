use super::*;
use std::{fs, path::Path};
const PDF: &[u8] = b"%PDF-1.7\n1 0 obj <<>> endobj\nstartxref\n9\n%%EOF";

fn fixture() -> (tempfile::TempDir, PathBuf) {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("资料 [1]");
    fs::create_dir(&path).unwrap();
    (temp, path)
}

fn write(root: &Path, relative: &str) -> PathBuf {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, PDF).unwrap();
    path
}

#[test]
fn lists_only_relative_names_and_excludes_packages_links_hidden_and_large_files() {
    let (_temp, root) = fixture();
    for path in [
        "A.PDF",
        "主题 [2]/研究.pdf",
        "a.txt",
        ".hidden.pdf",
        ".cache/ignored.pdf",
        "App.app/doc.pdf",
        "A.pages/doc.pdf",
        "t.pdf.txt",
    ] {
        write(&root, path);
    }
    let empty = fs::File::create(root.join("empty.pdf")).unwrap();
    drop(empty);
    fs::File::create(root.join("large.pdf"))
        .unwrap()
        .set_len(super::super::MAX_SIZE + 1)
        .unwrap();
    let shared = write(&root, "hard.pdf");
    fs::hard_link(shared, root.join("also.pdf")).unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root.join("A.PDF"), root.join("alias.pdf")).unwrap();
        std::os::unix::fs::symlink(root.join("主题 [2]"), root.join("alias")).unwrap();
        write(&root, "dir\\fake.pdf");
    }
    let selection = scan(&root).unwrap();
    let list = selection.listing;
    assert_eq!(list.name, "资料 [1]");
    let names = list
        .entries
        .iter()
        .map(|e| e.relative.as_str())
        .collect::<Vec<_>>();
    assert_eq!(names, ["A.PDF", "主题 [2]/研究.pdf"]);
    assert_ne!(list.entries[0].id, list.entries[1].id);
    assert_eq!(list.entries[0].size, PDF.len() as u64);
    assert!(list.skipped >= 10 && !list.truncated);
    let text = serde_json::to_string(&list).unwrap();
    assert!(!text.contains("ignored") && !text.contains(root.parent().unwrap().to_str().unwrap()));
    assert!(scan(&root.join("App.app")).is_err());
    assert!(scan(&root.join(".cache")).is_err());
}

#[test]
fn bounds_depth_and_number_of_files_without_following_more_directories() {
    let (_temp, root) = fixture();
    write(&root, "a/b/c/d/e/f/g/h/i/deep.pdf");
    write(&root, "a/b/c/d/e/f/g/h/eight.pdf");
    write(&root, "z.pdf");
    let list = scan(&root).unwrap().listing;
    assert!(list.truncated);
    assert_eq!(list.entries.len(), 2);
    assert_eq!(list.skipped, 1);
    for i in 0..scan::MAX_FILES {
        write(&root, &format!("file-{i}.pdf"));
    }
    let list = scan(&root).unwrap().listing;
    assert!(list.truncated);
    assert_eq!(list.entries.len(), scan::MAX_FILES);
}

fn ticket(root: &Path) -> Ticket {
    let selection = scan(root).unwrap();
    assert_eq!(selection.tickets.len(), 1);
    selection.tickets.into_values().next().unwrap()
}

#[test]
fn rejects_same_length_replacement_in_place_edits_and_replaced_ancestors() {
    let (temp, root) = fixture();
    let path = write(&root, "sub/test.pdf");
    let root = root.canonicalize().unwrap();
    let old = ticket(&root);
    fs::rename(&path, temp.path().join("old.pdf")).unwrap();
    fs::write(&path, PDF).unwrap();
    assert!(old.read(&root).is_err());

    let old = ticket(&root);
    let mut changed = PDF.to_vec();
    changed[7] = b'6';
    std::thread::sleep(Duration::from_millis(10));
    fs::write(&path, changed).unwrap();
    assert!(old.read(&root).is_err());

    let old = ticket(&root);
    let moved = temp.path().join("retired");
    fs::rename(root.join("sub"), &moved).unwrap();
    fs::create_dir(root.join("sub")).unwrap();
    fs::rename(moved.join("test.pdf"), &path).unwrap();
    assert!(old.read(&root).is_err());

    let old = ticket(&root);
    fs::rename(&root, temp.path().join("old-root")).unwrap();
    fs::create_dir(&root).unwrap();
    fs::rename(temp.path().join("old-root/sub"), root.join("sub")).unwrap();
    assert!(old.read(&root).is_err());
}

#[cfg(unix)]
#[test]
fn refuses_retargeted_directory_and_file_symlinks() {
    use std::os::unix::fs::symlink;
    let (temp, root) = fixture();
    let file = write(&root, "sub/test.pdf");
    let old = ticket(&root);
    let moved = temp.path().join("other");
    fs::rename(root.join("sub"), &moved).unwrap();
    symlink(&moved, root.join("sub")).unwrap();
    assert!(old.read(&root).is_err());
    assert!(scan(&root.join("sub")).is_err());
    let old = ticket(&moved);
    fs::rename(&file, temp.path().join("outside.pdf")).unwrap();
    symlink(temp.path().join("outside.pdf"), &file).unwrap();
    assert!(old.read(&moved).is_err());
}

#[test]
fn replacing_expiring_and_releasing_the_grant_clear_only_its_selection() {
    let (_temp, root) = fixture();
    write(&root, "test.pdf");
    let state = FolderState::default();
    let first = state.install(scan(&root).unwrap()).unwrap();
    let second = state.install(scan(&root).unwrap()).unwrap();
    release(&state.active, &first.token);
    assert!(state.with_grant(&first.token, |_| ()).is_err());
    state
        .with_grant(&second.token, |g| g.issued -= TTL)
        .unwrap();
    assert!(state.with_grant(&second.token, |_| ()).is_err());
    assert!(state.active.lock().unwrap().is_none());
    let third = state.install(scan(&root).unwrap()).unwrap();
    release(&state.active, &third.token);
    assert!(state.with_grant(&third.token, |_| ()).is_err());
}
