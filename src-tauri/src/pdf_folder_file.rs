//! Match an open file and its change metadata. Raw paths and handle identities
//! never cross IPC. No file content is read while enumerating the folder.
use std::{fs::File, io, path::Path, time::SystemTime};

pub(super) fn denied() -> io::Error {
    io::ErrorKind::PermissionDenied.into()
}

pub(super) fn component(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':'])
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

pub(super) fn visible(path: &Path, folder: bool) -> bool {
    if folder {
        let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("");
        if matches!(
            ext.to_ascii_lowercase().as_str(),
            "app"
                | "bundle"
                | "framework"
                | "plugin"
                | "pkg"
                | "rtfd"
                | "photoslibrary"
                | "photolibrary"
                | "pages"
                | "numbers"
                | "key"
                | "xcodeproj"
                | "xcworkspace"
                | "xpc"
                | "appex"
                | "kext"
                | "sparsebundle"
                | "playground"
                | "workflow"
        ) {
            return false;
        }
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{
            NSNumber, NSString, NSURLIsAliasFileKey, NSURLIsHiddenKey, NSURLIsPackageKey, NSURL,
        };
        let Some(path) = path.to_str() else {
            return false;
        };
        objc2::rc::autoreleasepool(|_| {
            let url = NSURL::fileURLWithPath_isDirectory(&NSString::from_str(path), folder);
            // SAFETY: these Foundation keys return NSNumber objects. Request an
            // object out-parameter and check its class before reading the value.
            unsafe {
                [
                    NSURLIsHiddenKey,
                    if folder {
                        NSURLIsPackageKey
                    } else {
                        NSURLIsAliasFileKey
                    },
                ]
                .into_iter()
                .all(|key| {
                    let mut value = None;
                    url.getResourceValue_forKey_error(&mut value, key).is_ok()
                        && value
                            .as_deref()
                            .and_then(|v| v.downcast_ref::<NSNumber>())
                            .is_some_and(|n| !n.boolValue())
                })
            }
        })
    }
    #[cfg(not(target_os = "macos"))]
    true
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Stamp {
    pub len: u64,
    volume: u64,
    node: u64,
    changed: i128,
    modified: SystemTime,
}

pub(super) fn stamp(file: &File, path: &Path) -> io::Result<Stamp> {
    let meta = file.metadata()?;
    if !meta.is_file() || !(1..=super::super::MAX_SIZE).contains(&meta.len()) {
        return Err(denied());
    }
    #[cfg(any(target_os = "macos", windows))]
    if !crate::pdf::matches_handle(file, path) {
        return Err(denied());
    }
    if !visible(path, false) {
        return Err(denied());
    }
    #[cfg(unix)]
    let (volume, node, changed) = {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() != 1 {
            return Err(denied());
        }
        (
            meta.dev(),
            meta.ino(),
            meta.ctime() as i128 * 1_000_000_000 + meta.ctime_nsec() as i128,
        )
    };
    #[cfg(windows)]
    let (volume, node, changed) = {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::*;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        let mut basic = FILE_BASIC_INFO::default();
        // SAFETY: file owns the live handle. The output types and buffer sizes
        // match their respective FileSystem calls.
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
            || info.nNumberOfLinks != 1
            || unsafe {
                GetFileInformationByHandleEx(
                    file.as_raw_handle(),
                    FileBasicInfo,
                    (&mut basic as *mut FILE_BASIC_INFO).cast(),
                    std::mem::size_of::<FILE_BASIC_INFO>() as u32,
                )
            } == 0
        {
            return Err(denied());
        }
        (
            info.dwVolumeSerialNumber as u64,
            (info.nFileIndexHigh as u64) << 32 | info.nFileIndexLow as u64,
            basic.ChangeTime as i128,
        )
    };
    Ok(Stamp {
        len: meta.len(),
        volume,
        node,
        changed,
        modified: meta.modified()?,
    })
}
