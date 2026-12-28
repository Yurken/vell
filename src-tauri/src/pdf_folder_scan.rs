use super::{
    file::{component, denied, stamp, visible, Stamp},
    Entry, Listing,
};
use crate::{
    local_directory::{Directory, Kind},
    pdf::MAX_SIZE,
};
use std::{
    collections::HashMap,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::Arc,
};
use uuid::Uuid;

pub(super) const MAX_FILES: usize = 500;
const MAX_VISITS: usize = 10_000;
const MAX_DEPTH: usize = 8;

pub(super) struct Ticket {
    relative: String,
    // Root followed by each selected subdirectory, never provided by JS.
    ancestors: Vec<String>,
    identity: Stamp,
}

impl Ticket {
    pub fn read(self, root: &Path) -> io::Result<(String, Vec<u8>)> {
        let mut path = root.to_owned();
        let mut parts = self.relative.split('/');
        let name = parts.next_back().ok_or_else(denied)?;
        let mut parent = Arc::new(Directory::root(root)?);
        if !visible(root, true) || parent.identity()? != self.ancestors[0] {
            return Err(denied());
        }
        for (index, part) in parts.enumerate() {
            path.push(part);
            parent = Arc::new(parent.child(part, false)?);
            if !visible(&path, true) || parent.identity()? != self.ancestors[index + 1] {
                return Err(denied());
            }
        }
        path.push(name);
        if !matches!(parent.kind(name)?, Kind::File(size) if size == self.identity.len) {
            return Err(denied());
        }
        let mut file = parent.read(name)?;
        if stamp(&file, &path)? != self.identity {
            return Err(denied());
        }
        let mut bytes = Vec::with_capacity(self.identity.len as usize + 1);
        (&mut file)
            .take(self.identity.len + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() as u64 != self.identity.len || stamp(&file, &path)? != self.identity {
            return Err(denied());
        }
        Ok((name.to_owned(), bytes))
    }
}

#[derive(Default)]
struct Scan {
    visited: usize,
    skipped: usize,
    truncated: bool,
    tickets: HashMap<String, Ticket>,
}

impl Scan {
    fn walk(
        &mut self,
        parent: &Arc<Directory>,
        path: &Path,
        prefix: &str,
        ancestors: &[String],
    ) -> io::Result<()> {
        let mut names = parent.names(MAX_VISITS - self.visited + 1)?;
        names.sort_unstable();
        for name in names {
            if self.visited >= MAX_VISITS || self.tickets.len() >= MAX_FILES {
                self.truncated = true;
                break;
            }
            self.visited += 1;
            if !component(&name)
                || prefix.len() + name.len() > 1024
                || self
                    .inspect(parent, path, prefix, ancestors, &name)
                    .is_err()
            {
                self.skipped += 1;
            }
        }
        Ok(())
    }

    fn inspect(
        &mut self,
        parent: &Arc<Directory>,
        path: &Path,
        prefix: &str,
        ancestors: &[String],
        name: &str,
    ) -> io::Result<()> {
        let path = path.join(name);
        match parent.kind(name)? {
            Kind::Folder => {
                if !visible(&path, true) {
                    return Err(denied());
                }
                if ancestors.len() > MAX_DEPTH {
                    self.truncated = true;
                    return Err(denied());
                }
                let child = Arc::new(parent.child(name, false)?);
                let mut chain = ancestors.to_vec();
                chain.push(child.identity()?);
                self.walk(&child, &path, &format!("{prefix}{name}/"), &chain)
            }
            Kind::File(1..=MAX_SIZE)
                if path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf")) =>
            {
                let identity = stamp(&parent.read(name)?, &path)?;
                self.tickets.insert(
                    Uuid::new_v4().to_string(),
                    Ticket {
                        relative: format!("{prefix}{name}"),
                        ancestors: ancestors.to_vec(),
                        identity,
                    },
                );
                Ok(())
            }
            _ => Err(denied()),
        }
    }
}

pub(super) struct Selection {
    pub listing: Listing,
    pub root: PathBuf,
    pub tickets: HashMap<String, Ticket>,
}

pub(super) fn scan(path: &Path) -> io::Result<Selection> {
    let dir = Arc::new(Directory::root(path)?);
    let root = path.canonicalize()?;
    let name = root
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| component(n))
        .ok_or_else(denied)?;
    let identity = dir.identity()?;
    if !visible(&root, true) || Directory::root(&root)?.identity()? != identity {
        return Err(denied());
    }
    let mut scan = Scan::default();
    scan.walk(&dir, &root, "", &[identity])?;
    let mut entries = scan
        .tickets
        .iter()
        .map(|(id, item)| Entry {
            id: id.clone(),
            relative: item.relative.clone(),
            size: item.identity.len,
        })
        .collect::<Vec<_>>();
    entries.sort_unstable_by(|a, b| a.relative.cmp(&b.relative));
    Ok(Selection {
        listing: Listing {
            token: Uuid::new_v4().to_string(),
            name: name.to_owned(),
            entries,
            skipped: scan.skipped,
            truncated: scan.truncated,
        },
        root,
        tickets: scan.tickets,
    })
}
