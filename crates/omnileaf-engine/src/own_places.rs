use std::{
    collections::BTreeSet,
    ffi::{OsStr, OsString},
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_db::{
    Error,
    catalog::{RootKind, every_root, forget_own_files, remove_root},
    rusqlite::Transaction,
};
use omnileaf_formats::{Details, Entry, FileVersion, LocalStorage, Storage};

use crate::home_folder_setting::canonical;

/// The folders of the app's own that a library folder can hold or lie in.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct OwnPlaces {
    private: Vec<PathBuf>,
    beside_books: Vec<PathBuf>,
}

impl OwnPlaces {
    /// `private` folders hold nothing the reader could have put there, so no scan looks inside, while the folders `beside_books`, where the reader could keep a book too, are only passed over by the folder watcher.
    #[must_use]
    pub fn new(private: Vec<PathBuf>, beside_books: Vec<PathBuf>) -> Self {
        Self {
            private,
            beside_books,
        }
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub(crate) fn unwatched(&self) -> impl Iterator<Item = &Path> {
        self.private
            .iter()
            .chain(&self.beside_books)
            .map(PathBuf::as_path)
    }

    /// Follows the links on the way to each private folder, which asks the disk.
    pub(crate) fn private_resolved(self) -> PrivatePlaces {
        let mut folders = Vec::new();
        for folder in self.private {
            let target = canonical(&folder);
            if target != folder {
                folders.extend(PrivateFolder::of(target));
            }
            folders.extend(PrivateFolder::of(folder));
        }
        PrivatePlaces { folders }
    }
}

#[derive(Debug)]
pub(crate) struct PrivatePlaces {
    folders: Vec<PrivateFolder>,
}

#[derive(Debug)]
struct PrivateFolder {
    path: PathBuf,
    name: OsString,
    resolved_parent: PathBuf,
}

impl PrivateFolder {
    fn of(path: PathBuf) -> Option<Self> {
        let name = path.file_name()?.to_owned();
        let resolved_parent = canonical(path.parent()?);
        Some(Self {
            path,
            name,
            resolved_parent,
        })
    }

    fn is_in(&self, folder: &Path) -> bool {
        self.path.parent() == Some(folder)
            || fs::canonicalize(folder).is_ok_and(|resolved| resolved == self.resolved_parent)
    }

    /// Where it is inside the library folder `root`, which is nowhere further in when it holds all of it.
    fn within(&self, root: &Path) -> Option<PathBuf> {
        let spellings = [self.path.clone(), self.resolved_parent.join(&self.name)];
        spellings.iter().find_map(|own| {
            if root.starts_with(own) {
                Some(PathBuf::new())
            } else {
                own.strip_prefix(root).ok().map(Path::to_path_buf)
            }
        })
    }
}

impl PrivatePlaces {
    pub(crate) fn is_private(&self, folder: &Path, name: &OsStr) -> bool {
        self.folders
            .iter()
            .any(|own| own.name == name && own.is_in(folder))
    }

    fn hold(&self, folder: &Path) -> bool {
        self.folders.iter().any(|own| folder.starts_with(&own.path))
    }

    /// Takes what an earlier version listed from the private folders out of the library, going by the stored paths alone, since a library folder's drive may not answer.
    #[tracing::instrument(skip_all)]
    pub(crate) fn forget_listed(&self, transaction: &Transaction<'_>) -> Result<(), Error> {
        for root in every_root(transaction)? {
            let Some(folder) = root.locator.local_path() else {
                continue;
            };
            let own: BTreeSet<PathBuf> = self
                .folders
                .iter()
                .filter_map(|own| own.within(folder))
                .collect();
            let mut forgotten = 0_usize;
            for own in &own {
                forgotten = forgotten.saturating_add(forget_own_files(transaction, &root, own)?);
            }
            if forgotten > 0 {
                tracing::info!(folder = %root.id, books = forgotten, "forget what was listed from the app's own folders");
            }
            let is_the_apps = own.contains(Path::new(""));
            if is_the_apps && root.kind == RootKind::Linked {
                remove_root(transaction, root.id)?;
            }
        }
        Ok(())
    }
}

/// The device's file system as a scan may see it, without the app's private folders, so no scan can take what the app writes for a book.
#[derive(Debug)]
pub(crate) struct ReadersStorage(pub(crate) Arc<PrivatePlaces>);

impl Storage for ReadersStorage {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        if self.0.hold(folder) {
            return Ok(Vec::new());
        }
        let mut entries = LocalStorage.entries(folder)?;
        entries.retain(|entry| !self.0.is_private(folder, &entry.name));
        Ok(entries)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(path)
    }

    fn details_now(&self, path: &Path) -> io::Result<Option<Details>> {
        LocalStorage.details_now(path)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        LocalStorage.file_version(path)
    }

    fn open(&self, file: &Path) -> io::Result<File> {
        LocalStorage.open(file)
    }

    fn remove(&self, file: &Path) -> io::Result<()> {
        LocalStorage.remove(file)
    }
}
