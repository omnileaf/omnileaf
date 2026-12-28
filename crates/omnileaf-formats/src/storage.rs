use std::{
    ffi::OsString,
    fmt,
    fs::{self, File},
    io,
    path::Path,
    time::{Duration, SystemTime},
};

use crate::StoredFile;

pub trait Storage: fmt::Debug + Send + Sync {
    /// What is directly inside `folder`, without following links.
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>>;
    /// Whether `path` is a folder or a file, following links.
    fn details(&self, path: &Path) -> io::Result<Details>;
    /// Returns a version when the storage can verify the identity of the current regular file.
    fn file_version(&self, _path: &Path) -> io::Result<Option<FileVersion>> {
        Ok(None)
    }
    /// What `details` would answer now, asked of `path` alone, or nothing when only listing a folder or opening a file could tell.
    fn details_now(&self, _path: &Path) -> io::Result<Option<Details>> {
        Ok(None)
    }
    /// Whether `details` answers for `path` without opening the file.
    fn tells_details(&self, _path: &Path) -> bool {
        true
    }
    fn open(&self, file: &Path) -> io::Result<StoredFile>;
    /// Whether what holds `folder` still answers something small asked of it now, which tells one file that never comes from a storage that has fallen silent.
    fn still_answers(&self, folder: &Path) -> bool {
        self.details(folder).is_ok()
    }
    /// How long what the storage last asked of an app has gone unanswered, nothing while it waits for none.
    fn silent_for(&self) -> Option<Duration> {
        None
    }
    /// Whether it would answer a read with [`RefusedRead`](crate::RefusedRead) now, as long as an earlier one is unanswered.
    fn refuses_reads(&self) -> bool {
        false
    }
    fn remove(&self, _file: &Path) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub name: OsString,
    pub kind: EntryKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryKind {
    Folder,
    File { size: u64 },
    Other,
    Unreadable(io::ErrorKind),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Details {
    Folder {
        modified: Option<SystemTime>,
    },
    File {
        size: u64,
        modified: Option<SystemTime>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileVersion {
    size: u64,
    modified: SystemTime,
    identity: FileIdentity,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum FileIdentity {
    #[cfg(unix)]
    Unix {
        device: u64,
        inode: u64,
        changed: (i64, i64),
    },
    #[cfg(not(unix))]
    Created(SystemTime),
}

impl FileVersion {
    pub fn from_open_file(file: &File) -> io::Result<Option<Self>> {
        Ok(Self::of(&file.metadata()?))
    }

    #[must_use]
    pub const fn size_bytes(&self) -> u64 {
        self.size
    }

    #[must_use]
    pub const fn modified_at(&self) -> SystemTime {
        self.modified
    }

    fn of(metadata: &fs::Metadata) -> Option<Self> {
        if !metadata.is_file() {
            return None;
        }
        Some(Self {
            size: metadata.len(),
            modified: metadata.modified().ok()?,
            identity: local_identity(metadata)?,
        })
    }
}

#[cfg(unix)]
fn local_identity(metadata: &fs::Metadata) -> Option<FileIdentity> {
    use std::os::unix::fs::MetadataExt;

    let inode = metadata.ino();
    (inode != 0).then(|| FileIdentity::Unix {
        device: metadata.dev(),
        inode,
        changed: (metadata.ctime(), metadata.ctime_nsec()),
    })
}

#[cfg(not(unix))]
fn local_identity(metadata: &fs::Metadata) -> Option<FileIdentity> {
    metadata.created().ok().map(FileIdentity::Created)
}

#[derive(Clone, Copy, Debug)]
pub struct LocalStorage;

impl Storage for LocalStorage {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        fs::read_dir(folder)?
            .map(|entry| {
                let entry = entry?;
                Ok(Entry {
                    name: entry.file_name(),
                    kind: EntryKind::of(&entry),
                })
            })
            .collect()
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        let metadata = fs::metadata(path)?;
        let modified = metadata.modified().ok();
        Ok(if metadata.is_dir() {
            Details::Folder { modified }
        } else {
            Details::File {
                size: metadata.len(),
                modified,
            }
        })
    }

    fn details_now(&self, path: &Path) -> io::Result<Option<Details>> {
        self.details(path).map(Some)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        Ok(FileVersion::of(&fs::metadata(path)?))
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        File::open(file).map(StoredFile::from)
    }
}

impl EntryKind {
    fn of(entry: &fs::DirEntry) -> Self {
        match entry.file_type() {
            Err(error) => Self::Unreadable(error.kind()),
            Ok(kind) if kind.is_dir() => Self::Folder,
            Ok(kind) if kind.is_file() => match entry.metadata() {
                Ok(metadata) => Self::File {
                    size: metadata.len(),
                },
                Err(error) => Self::Unreadable(error.kind()),
            },
            Ok(_) => Self::Other,
        }
    }
}
