use std::{
    ffi::{OsStr, OsString},
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_db::{
    Error,
    catalog::{OwnFolder, RootKind, every_root, forget_own_files, remove_root},
    rusqlite::Transaction,
};
use omnileaf_formats::{Details, Entry, FileVersion, LocalStorage, Storage};

use crate::home_folder_setting::canonical;

/// Every place the app or the system keeps something of the app's own, which no scan takes for the reader's books.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct OwnPlaces {
    private: Vec<PathBuf>,
    beside_books: Vec<PathBuf>,
}

impl OwnPlaces {
    /// `private` folders hold nothing the reader could have put there, whatever is in them, while the folders `beside_books` are the app's own in a folder the reader also keeps books in.
    #[must_use]
    pub fn new(private: Vec<PathBuf>, beside_books: Vec<PathBuf>) -> Self {
        Self {
            private,
            beside_books,
        }
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub(crate) fn folders(&self) -> impl Iterator<Item = &Path> {
        self.private
            .iter()
            .chain(&self.beside_books)
            .map(PathBuf::as_path)
    }

    /// Follows the links on the way to each folder, which asks the disk.
    pub(crate) fn resolved(self) -> ResolvedPlaces {
        let mut folders: Vec<ResolvedFolder> = Vec::new();
        for folder in self.private {
            let target = canonical(&folder);
            if target != folder {
                folders.extend(ResolvedFolder::of(target, true));
            }
            folders.extend(ResolvedFolder::of(folder, true));
        }
        folders.extend(
            self.beside_books
                .into_iter()
                .filter_map(|folder| ResolvedFolder::of(folder, false)),
        );
        ResolvedPlaces { folders }
    }
}

#[derive(Debug)]
pub(crate) struct ResolvedPlaces {
    folders: Vec<ResolvedFolder>,
}

#[derive(Debug)]
struct ResolvedFolder {
    path: PathBuf,
    name: OsString,
    resolved_parent: PathBuf,
    is_private: bool,
}

impl ResolvedFolder {
    fn of(path: PathBuf, is_private: bool) -> Option<Self> {
        let name = path.file_name()?.to_owned();
        let resolved_parent = canonical(path.parent()?);
        Some(Self {
            path,
            name,
            resolved_parent,
            is_private,
        })
    }

    fn is_in(&self, folder: &Path) -> bool {
        self.path.parent() == Some(folder)
            || fs::canonicalize(folder).is_ok_and(|resolved| resolved == self.resolved_parent)
    }

    fn within(&self, root: &Path) -> Option<OwnFolder> {
        let spellings = [self.path.clone(), self.resolved_parent.join(&self.name)];
        spellings.iter().find_map(|own| {
            if self.is_private && root.starts_with(own) {
                return Some(self.at(PathBuf::new()));
            }
            own.strip_prefix(root)
                .ok()
                .filter(|location| !location.as_os_str().is_empty())
                .map(|location| self.at(location.to_path_buf()))
        })
    }

    fn at(&self, location: PathBuf) -> OwnFolder {
        OwnFolder {
            location,
            is_private: self.is_private,
        }
    }
}

impl ResolvedPlaces {
    pub(crate) fn is_own(&self, folder: &Path, name: &OsStr) -> bool {
        self.folders
            .iter()
            .any(|own| own.name == name && own.is_in(folder))
    }

    fn hold(&self, folder: &Path) -> bool {
        self.folders
            .iter()
            .any(|own| own.is_private && folder.starts_with(&own.path))
    }

    /// Takes what an earlier version listed from the app's own folders out of the library, going by the stored paths alone, since a library folder's drive may not answer.
    #[tracing::instrument(skip_all)]
    pub(crate) fn forget_listed(&self, transaction: &Transaction<'_>) -> Result<(), Error> {
        for root in every_root(transaction)? {
            let Some(folder) = root.locator.local_path() else {
                continue;
            };
            let own: Vec<OwnFolder> = self
                .folders
                .iter()
                .filter_map(|own| own.within(folder))
                .collect();
            let mut forgotten = 0_usize;
            for own in &own {
                forgotten = forgotten.saturating_add(forget_own_files(transaction, root.id, own)?);
            }
            if forgotten > 0 {
                tracing::info!(folder = %root.id, books = forgotten, "forget what was listed from the app's own folders");
            }
            let is_the_apps = own.iter().any(|own| own.location.as_os_str().is_empty());
            if is_the_apps && root.kind == RootKind::Linked {
                remove_root(transaction, root.id)?;
            }
        }
        Ok(())
    }
}

/// The device's file system as a scan may see it, without the app's own folders, so no scan can take what the app writes for a book.
#[derive(Debug)]
pub(crate) struct ReadersStorage(pub(crate) Arc<ResolvedPlaces>);

impl Storage for ReadersStorage {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        if self.0.hold(folder) {
            return Ok(Vec::new());
        }
        let mut entries = LocalStorage.entries(folder)?;
        entries.retain(|entry| !self.0.is_own(folder, &entry.name));
        Ok(entries)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(path)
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
