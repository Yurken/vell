use super::*;
use std::fs;

const ID: &str = "00000000-0000-4000-9000-000000000001";

#[test]
fn path_labels_are_redacted_without_losing_normal_scientific_text() {
    for label in [
        r"C:\old\result.png",
        "/old/result.png",
        "file:///old/result.png",
        "~/result.png",
    ] {
        let mut value = label.to_owned();
        label_only(&mut value);
        assert_eq!(value, "result.png");
    }
    let mut value = "收敛/趋势.jpg".to_owned();
    label_only(&mut value);
    assert_eq!(value, "收敛/趋势.jpg");
}

#[test]
fn accepts_only_the_managed_uuid_and_relative_or_relocated_managed_folder() {
    for prefix in ["", "/Users/old/", r"C:\old\", r"\\?\C:\old\"] {
        let path = format!("{prefix}experiment_attachments/{ID}.PNG");
        assert_eq!(source(&path, ID).unwrap().name, format!("{ID}.PNG"));
    }
    for path in [
        format!("{ID}.png"),
        format!("somewhere/{ID}.png"),
        format!("../experiment_attachments/{ID}.png"),
        format!("/old/../experiment_attachments/{ID}.png"),
        format!("nested/experiment_attachments/{ID}.png"),
        format!("experiment_attachments/.{ID}.png"),
        format!("experiment_attachments/{ID}.foo.png"),
        format!("experiment_attachments/{ID}.png:stream"),
        format!("experiment_attachments/{ID}.png\0"),
        "experiment_attachments/00000000-0000-4000-9000-000000000002.pdf".into(),
    ] {
        assert!(matches!(source(&path, ID), Err("outside")));
    }
    assert!(matches!(
        source("experiment_attachments/link.pdf", "link"),
        Err("outside")
    ));
}

#[test]
fn checks_file_count_total_bytes_and_per_file_cap_before_reading() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(ATTACHMENTS);
    fs::create_dir(&path).unwrap();
    let item = source(&format!("{ATTACHMENTS}/{ID}.png"), ID).unwrap();
    let file = path.join(&item.name);
    fs::write(&file, b"four").unwrap();
    let mut total = Budget { files: 2, bytes: 7 };
    assert_eq!(total.read(dir.path(), &item).unwrap(), b"four");
    assert_eq!(total.read(dir.path(), &item).unwrap_err(), "limit");
    let mut count = Budget { files: 1, bytes: 8 };
    count.read(dir.path(), &item).unwrap();
    assert_eq!(count.read(dir.path(), &item).unwrap_err(), "limit");
    fs::OpenOptions::new()
        .write(true)
        .open(&file)
        .unwrap()
        .set_len(MAX_PNG as u64 + 1)
        .unwrap();
    let mut allowance = Budget {
        files: MAX_FILES,
        bytes: MAX_BYTES,
    };
    assert_eq!(allowance.read(dir.path(), &item).unwrap_err(), "large");
    assert_eq!(allowance.bytes, MAX_BYTES);
}

#[cfg(unix)]
#[test]
fn rejects_symbolic_and_hard_links_and_symlinked_attachment_directory() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(ATTACHMENTS);
    fs::create_dir(&path).unwrap();
    let item = source(&format!("{ATTACHMENTS}/{ID}.png"), ID).unwrap();
    let other = dir.path().join("other");
    fs::create_dir(&other).unwrap();
    let original = other.join(&item.name);
    fs::write(&original, crate::attachment::tests::sample()).unwrap();
    let link = path.join(&item.name);
    let mut budget = Budget {
        files: 3,
        bytes: MAX_BYTES,
    };
    symlink(&original, &link).unwrap();
    assert_eq!(budget.read(dir.path(), &item).unwrap_err(), "outside");
    fs::remove_file(&link).unwrap();
    fs::hard_link(&original, &link).unwrap();
    assert_eq!(budget.read(dir.path(), &item).unwrap_err(), "outside");
    fs::remove_file(&link).unwrap();
    fs::remove_dir(path.clone()).unwrap();
    symlink(other, path).unwrap();
    assert_eq!(budget.read(dir.path(), &item).unwrap_err(), "outside");
}
