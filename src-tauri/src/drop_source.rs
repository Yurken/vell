use super::{CHANGED, REDROP, REGULAR};
use crate::pdf::granted_path;
use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::SystemTime,
};
use tauri::{Runtime, Window};
use tokio::{fs::File, io::AsyncReadExt};

#[derive(PartialEq, Eq)]
struct Identity {
    volume: u64,
    file: u64,
    generation: u64,
    modified: SystemTime,
    len: u64,
}

pub(super) struct Source {
    target: PathBuf,
    identity: Identity,
    authorization: Authorization,
}

enum Authorization {
    Drop { limit: u64 },
    OpenArchive,
}

#[cfg(unix)]
fn identity(meta: &fs::Metadata) -> Result<Identity, &'static str> {
    use std::os::unix::fs::MetadataExt;
    if !meta.is_file() || meta.nlink() != 1 {
        return Err(REGULAR);
    }
    Ok(Identity {
        volume: meta.dev(),
        file: meta.ino(),
        generation: (meta.ctime() as u64)
            .wrapping_mul(1_000_000_000)
            .wrapping_add(meta.ctime_nsec() as u64),
        modified: meta.modified().map_err(|_| CHANGED)?,
        len: meta.len(),
    })
}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::{
        os::windows::{
            fs::{MetadataExt, OpenOptionsExt},
            io::AsRawHandle,
        },
        path::Prefix,
    };
    use windows_sys::Win32::Storage::FileSystem::*;

    pub(super) fn local(path: &Path) -> bool {
        let Some(Component::Prefix(prefix)) = path.components().next() else {
            return false;
        };
        let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
            return false;
        };
        if path
            .components()
            .any(|c| matches!(c, Component::Normal(name) if name.to_string_lossy().contains(':')))
        {
            return false;
        }
        let root = [letter as u16, b':' as u16, b'\\' as u16, 0];
        // SAFETY: root is a NUL-terminated UTF-16 drive root.
        matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3 | 6)
    }

    pub(super) fn is_link(meta: &fs::Metadata) -> bool {
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }

    pub(super) fn capture(path: &Path) -> Result<Identity, &'static str> {
        // Acquire attributes only. No user bytes are opened for reading here.
        let file = fs::OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
            .map_err(|_| CHANGED)?;
        identity(&file, &file.metadata().map_err(|_| CHANGED)?)
    }

    pub(super) fn identity(
        file: &impl AsRawHandle,
        meta: &fs::Metadata,
    ) -> Result<Identity, &'static str> {
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: the borrowed handle remains live, and info is writable and initialized.
        if !meta.is_file()
            || is_link(meta)
            || unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
            || info.nNumberOfLinks != 1
        {
            return Err(REGULAR);
        }
        Ok(Identity {
            volume: info.dwVolumeSerialNumber as u64,
            file: (info.nFileIndexHigh as u64) << 32 | info.nFileIndexLow as u64,
            generation: meta.creation_time(),
            modified: meta.modified().map_err(|_| CHANGED)?,
            len: meta.len(),
        })
    }
}

fn check_parent(path: &Path) -> Result<(), &'static str> {
    // Reject linked ancestors before traversing deeper into them.
    let parents: Vec<_> = path.ancestors().skip(1).collect();
    for parent in parents.into_iter().rev() {
        let meta = fs::symlink_metadata(parent).map_err(|_| CHANGED)?;
        #[cfg(target_os = "macos")]
        if matches!(parent.to_str(), Some("/tmp" | "/var" | "/etc"))
            && parent.read_link().is_ok_and(|p| {
                matches!(
                    p.to_str(),
                    Some("private/tmp" | "private/var" | "private/etc")
                )
            })
        {
            continue;
        }
        #[cfg(windows)]
        if windows::is_link(&meta) {
            return Err(REGULAR);
        }
        if !meta.is_dir() {
            return Err(REGULAR);
        }
    }
    Ok(())
}

fn inspect(path: &Path, limit: u64) -> Result<Identity, &'static str> {
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err(REGULAR);
    }
    #[cfg(windows)]
    if !windows::local(path) {
        return Err(REGULAR);
    }
    check_parent(path)?;
    let meta = fs::symlink_metadata(path).map_err(|_| CHANGED)?;
    if !meta.is_file() {
        return Err(REGULAR);
    }
    #[cfg(unix)]
    let identity = identity(&meta)?;
    #[cfg(windows)]
    let identity = windows::capture(path)?;
    if identity.len > limit {
        return Err(match limit / (1024 * 1024) {
            2 => "文本文件不能超过 2 MiB。",
            8 => "书目文件不能超过 8 MiB。",
            16 => "图片不能超过 16 MiB。",
            _ => "Word 文件不能超过 32 MiB。",
        });
    }
    Ok(identity)
}

pub(super) fn capture<R: Runtime>(
    window: &Window<R>,
    path: &Path,
    limit: u64,
) -> Result<Source, &'static str> {
    let identity = inspect(path, limit)?;
    Ok(Source {
        target: granted_path(window, path).ok_or(REDROP)?,
        identity,
        authorization: Authorization::Drop { limit },
    })
}

fn archive_target(path: &Path) -> Result<PathBuf, &'static str> {
    #[cfg(target_os = "macos")]
    if rustix::fs::statfs(path).map_err(|_| CHANGED)?.f_flags & 0x1000 == 0
        || rustix::fs::stat(path).map_err(|_| CHANGED)?.st_flags & 0x40000000 != 0
    {
        return Err(REGULAR); // Require MNT_LOCAL and reject SF_DATALESS cloud placeholders.
    }
    path.canonicalize().map_err(|_| CHANGED)
}

// Only the native file association queue may issue this kind of source.
// It never changes the picker/drag scope and cannot be used by the raw file IPC.
pub(super) fn capture_open(path: &Path) -> Result<Source, &'static str> {
    if !super::archive::matches(path) {
        return Err(REGULAR);
    }
    let identity = inspect(path, u64::MAX)?;
    Ok(Source {
        target: archive_target(path)?,
        identity,
        authorization: Authorization::OpenArchive,
    })
}

impl Source {
    pub(super) async fn check(&self, file: &File) -> Result<(), &'static str> {
        #[cfg(any(target_os = "macos", windows))]
        if !crate::pdf::matches_handle(file, &self.target) {
            return Err(CHANGED);
        }
        let meta = file.metadata().await.map_err(|_| CHANGED)?;
        #[cfg(unix)]
        let now = identity(&meta)?;
        #[cfg(windows)]
        let now = windows::identity(file, &meta)?;
        if now != self.identity {
            return Err(CHANGED);
        }
        Ok(())
    }

    pub(super) async fn open<R: Runtime>(
        &self,
        window: &Window<R>,
        original: &Path,
    ) -> Result<File, &'static str> {
        check_parent(original)?;
        let meta = fs::symlink_metadata(original).map_err(|_| CHANGED)?;
        #[cfg(windows)]
        if windows::is_link(&meta) {
            return Err(REGULAR);
        }
        if !meta.is_file() {
            return Err(REDROP);
        }
        let permitted = match self.authorization {
            Authorization::Drop { .. } => granted_path(window, original).ok_or(REDROP)?,
            Authorization::OpenArchive => archive_target(original)?,
        };
        if permitted != self.target {
            return Err(REDROP);
        }
        let mut options = tokio::fs::OpenOptions::new();
        #[cfg(unix)]
        options.custom_flags(
            (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
        );
        #[cfg(windows)]
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
        let file = options
            .read(true)
            .open(&self.target)
            .await
            .map_err(|_| CHANGED)?;
        self.check(&file).await?;
        Ok(file)
    }

    pub(super) async fn read<R: Runtime>(
        &self,
        window: &Window<R>,
        original: &Path,
    ) -> Result<Vec<u8>, &'static str> {
        let Authorization::Drop { limit } = self.authorization else {
            return Err(REDROP);
        };
        if super::archive::matches(original) {
            return Err(REDROP);
        }
        let mut file = self.open(window, original).await?;
        let mut bytes = Vec::with_capacity(self.identity.len as usize + 1);
        (&mut file)
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| CHANGED)?;
        self.check(&file).await?;
        if bytes.len() as u64 != self.identity.len {
            return Err(CHANGED);
        }
        Ok(bytes)
    }
}
