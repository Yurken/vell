//! Handle-relative traversal for user-selected experiment and PDF directories.
//! Callers must validate that each name is a single component.
use std::{fs::File, io, path::Path};

pub(super) enum Kind {
    Folder,
    File(u64),
}

fn denied() -> io::Error {
    io::ErrorKind::PermissionDenied.into()
}

#[cfg(unix)]
pub(super) use unix::Directory;
#[cfg(unix)]
mod unix {
    use super::*;
    use rustix::fs::{mkdirat, open, openat, statat, AtFlags, Dir, FileType, Mode, OFlags};
    use std::os::unix::fs::MetadataExt;

    pub(crate) struct Directory(File);

    fn directory_flags() -> OFlags {
        OFlags::RDONLY | OFlags::CLOEXEC | OFlags::DIRECTORY | OFlags::NOFOLLOW
    }
    #[cfg(target_os = "macos")]
    const EXCLUDED: u32 = 0x8000 | 0x40000000; // UF_HIDDEN and SF_DATALESS
    impl Directory {
        pub(crate) fn sync(&self) -> io::Result<()> {
            self.0.sync_all()
        }
        pub(crate) fn identity(&self) -> io::Result<String> {
            let meta = self.0.metadata()?;
            let created = meta
                .created()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or_default();
            Ok(format!("{}:{}:{created}", meta.dev(), meta.ino()))
        }
        pub(crate) fn root(path: &Path) -> io::Result<Self> {
            if !path.is_absolute() {
                return Err(denied());
            }
            let dir = open(path, directory_flags(), Mode::empty())?;
            #[cfg(target_os = "macos")]
            if rustix::fs::fstatfs(&dir)?.f_flags & 0x1000 == 0
                || rustix::fs::fstat(&dir)?.st_flags & EXCLUDED != 0
            {
                return Err(denied()); // require MNT_LOCAL
            }
            Ok(Self(dir.into()))
        }
        pub(crate) fn names(&self, limit: usize) -> io::Result<Vec<String>> {
            let mut names = Vec::new();
            for entry in Dir::read_from(&self.0)? {
                let entry = entry?;
                let name = entry.file_name().to_str().unwrap_or_default();
                if name != "." && name != ".." {
                    names.push(name.to_owned());
                    if names.len() >= limit {
                        break;
                    }
                }
            }
            Ok(names)
        }
        pub(crate) fn kind(&self, name: &str) -> io::Result<Kind> {
            let stat = statat(&self.0, name, AtFlags::SYMLINK_NOFOLLOW)?;
            #[cfg(target_os = "macos")]
            if stat.st_flags & EXCLUDED != 0 || stat.st_dev != rustix::fs::fstat(&self.0)?.st_dev {
                return Err(denied());
            }
            match FileType::from_raw_mode(stat.st_mode) {
                FileType::Directory => Ok(Kind::Folder),
                FileType::RegularFile if stat.st_nlink == 1 => Ok(Kind::File(stat.st_size as u64)),
                _ => Err(denied()),
            }
        }
        pub(crate) fn child(&self, name: &str, create: bool) -> io::Result<Self> {
            if create {
                mkdirat(&self.0, name, Mode::RWXU)?;
            } else if !matches!(self.kind(name)?, Kind::Folder) {
                return Err(denied());
            }
            Ok(Self(
                openat(&self.0, name, directory_flags(), Mode::empty())?.into(),
            ))
        }
        pub(crate) fn read(&self, name: &str) -> io::Result<File> {
            let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK;
            let file = File::from(openat(&self.0, name, flags, Mode::empty())?);
            let meta = file.metadata()?;
            if !meta.is_file() || meta.nlink() != 1 {
                return Err(denied());
            }
            Ok(file)
        }
        pub(crate) fn publish(&self, temp: &str, name: &str, replace: bool) -> io::Result<()> {
            if replace {
                rustix::fs::renameat(&self.0, temp, &self.0, name)?;
            } else {
                // linkat refuses a pre-existing target, even if it appeared after our check.
                rustix::fs::linkat(&self.0, temp, &self.0, name, AtFlags::empty())?;
                self.unlink(temp)?;
            }
            Ok(())
        }
        pub(crate) fn unlink(&self, name: &str) -> io::Result<()> {
            rustix::fs::unlinkat(&self.0, name, AtFlags::empty())?;
            Ok(())
        }
        pub(crate) fn create(&self, name: &str) -> io::Result<File> {
            let flags =
                OFlags::WRONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::CREATE | OFlags::EXCL;
            Ok(openat(&self.0, name, flags, Mode::RUSR | Mode::WUSR)?.into())
        }
    }
}

#[cfg(windows)]
pub(super) use windows::Directory;
#[cfg(windows)]
mod windows {
    use super::*;
    use std::{
        fs::{self, OpenOptions},
        os::windows::{
            fs::{MetadataExt, OpenOptionsExt},
            io::AsRawHandle,
        },
        path::{Component, PathBuf, Prefix},
        sync::Arc,
    };
    use windows_sys::Win32::Storage::FileSystem::*;

    // Opening a directory without FILE_SHARE_DELETE keeps that component from
    // being renamed or replaced by a junction while a descendant is in use.
    pub(crate) struct Directory {
        path: PathBuf,
        _guard: File,
        _ancestors: Option<Arc<Directory>>,
    }

    fn visible(meta: &fs::Metadata) -> bool {
        let excluded = FILE_ATTRIBUTE_REPARSE_POINT
            | FILE_ATTRIBUTE_HIDDEN
            | FILE_ATTRIBUTE_SYSTEM
            | FILE_ATTRIBUTE_OFFLINE
            | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
            | FILE_ATTRIBUTE_RECALL_ON_OPEN;
        meta.file_attributes() & excluded == 0
    }

    fn local_drive(path: &Path) -> bool {
        let Some(Component::Prefix(prefix)) = path.components().next() else {
            return false;
        };
        let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
            return false;
        };
        let root = [letter as u16, b':' as u16, b'\\' as u16, 0];
        // SAFETY: root is a NUL-terminated UTF-16 drive root. Permit only
        // removable, fixed and RAM disks, rejecting mapped network drives.
        matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3 | 6)
    }

    impl Directory {
        pub(crate) fn identity(&self) -> io::Result<String> {
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            // SAFETY: the directory guard owns the live handle for the duration
            // of this call. The destination is writable and fully initialized.
            if unsafe { GetFileInformationByHandle(self._guard.as_raw_handle(), &mut info) } == 0 {
                return Err(denied());
            }
            Ok(format!(
                "{}:{}:{}:{}:{}",
                info.dwVolumeSerialNumber,
                info.nFileIndexHigh,
                info.nFileIndexLow,
                info.ftCreationTime.dwHighDateTime,
                info.ftCreationTime.dwLowDateTime
            ))
        }
        // Windows does not support FlushFileBuffers on directory handles.
        // Staged file contents are flushed before the same-volume move.
        pub(crate) fn sync(&self) -> io::Result<()> {
            Ok(())
        }
        fn open(path: PathBuf, parent: Option<Arc<Self>>) -> io::Result<Self> {
            if !visible(&fs::symlink_metadata(&path)?) {
                return Err(denied());
            }
            let guard = OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
                .open(&path)?;
            let meta = guard.metadata()?;
            if !meta.is_dir() || !visible(&meta) {
                return Err(denied());
            }
            Ok(Self {
                path,
                _guard: guard,
                _ancestors: parent,
            })
        }
        pub(crate) fn root(path: &Path) -> io::Result<Self> {
            if !path.is_absolute() || !local_drive(path) {
                return Err(denied());
            }
            if !visible(&fs::symlink_metadata(path)?) {
                return Err(denied());
            }
            let canonical = path.canonicalize()?;
            if !local_drive(&canonical) {
                return Err(denied());
            }
            Self::open(canonical, None)
        }
        pub(crate) fn names(&self, limit: usize) -> io::Result<Vec<String>> {
            fs::read_dir(&self.path)?
                .take(limit)
                .map(|item| Ok(item?.file_name().into_string().unwrap_or_default()))
                .collect()
        }
        pub(crate) fn kind(&self, name: &str) -> io::Result<Kind> {
            let meta = fs::symlink_metadata(self.path.join(name))?;
            if !visible(&meta) {
                return Err(denied());
            }
            if meta.is_dir() {
                Ok(Kind::Folder)
            } else if meta.is_file() {
                Ok(Kind::File(meta.len()))
            } else {
                Err(denied())
            }
        }
        pub(crate) fn child(self: &Arc<Self>, name: &str, create: bool) -> io::Result<Self> {
            let path = self.path.join(name);
            if create {
                fs::create_dir(&path)?;
            }
            Self::open(path, Some(self.clone()))
        }
        pub(crate) fn read(&self, name: &str) -> io::Result<File> {
            let file = OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(self.path.join(name))?;
            let meta = file.metadata()?;
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            // SAFETY: the file owns a live HANDLE for this call and info points
            // to writable storage for exactly one BY_HANDLE_FILE_INFORMATION.
            if !meta.is_file()
                || !visible(&meta)
                || unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
                || info.nNumberOfLinks != 1
            {
                return Err(denied());
            }
            Ok(file)
        }
        pub(crate) fn publish(&self, temp: &str, name: &str, replace: bool) -> io::Result<()> {
            let target = self.path.join(name);
            let source = self.path.join(temp);
            if replace {
                fs::rename(source, target)
            } else {
                // MoveFileW refuses a pre-existing target.
                use std::os::windows::ffi::OsStrExt;
                let wide = |p: &Path| {
                    p.as_os_str()
                        .encode_wide()
                        .chain(Some(0))
                        .collect::<Vec<_>>()
                };
                let from = wide(&source);
                let to = wide(&target);
                // SAFETY: both paths are live, nul-terminated UTF-16 buffers.
                if unsafe {
                    windows_sys::Win32::Storage::FileSystem::MoveFileW(from.as_ptr(), to.as_ptr())
                } == 0
                {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            }
        }
        pub(crate) fn unlink(&self, name: &str) -> io::Result<()> {
            fs::remove_file(self.path.join(name))
        }
        pub(crate) fn create(&self, name: &str) -> io::Result<File> {
            OpenOptions::new()
                .write(true)
                .create_new(true)
                .share_mode(0)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(self.path.join(name))
        }
    }
}
