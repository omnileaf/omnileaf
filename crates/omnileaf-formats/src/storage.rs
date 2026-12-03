use std::{
    ffi::OsString,
    fmt,
    fs::{self, File},
    io,
    path::Path,
    time::SystemTime,
};

pub trait Storage: fmt::Debug + Send + Sync {
    /// What is directly inside `folder`, without following links.
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>>;
    /// Whether `path` is a folder or a file, following links.
    fn details(&self, path: &Path) -> io::Result<Details>;
    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        Ok(FileVersion::from_details(self.details(path)?))
    }
    fn open(&self, file: &Path) -> io::Result<File>;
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
    identity: Option<FileIdentity>,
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
    Document(String),
}

impl FileVersion {
    fn from_details(details: Details) -> Option<Self> {
        match details {
            Details::File {
                size,
                modified: Some(modified),
            } => Some(Self {
                size,
                modified,
                identity: None,
            }),
            Details::File { modified: None, .. } | Details::Folder { .. } => None,
        }
    }

    #[must_use]
    pub fn document(id: String, size: u64, modified: SystemTime) -> Self {
        Self {
            size,
            modified,
            identity: Some(FileIdentity::Document(id)),
        }
    }
}

#[cfg(unix)]
fn local_identity(metadata: &fs::Metadata) -> Option<FileIdentity> {
    use std::os::unix::fs::MetadataExt;

    metadata.is_file().then(|| FileIdentity::Unix {
        device: metadata.dev(),
        inode: metadata.ino(),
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

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        let metadata = fs::metadata(path)?;
        Ok(Some(FileVersion {
            size: metadata.len(),
            modified: match metadata.modified() {
                Ok(modified) if metadata.is_file() => modified,
                Ok(_) | Err(_) => return Ok(None),
            },
            identity: local_identity(&metadata),
        }))
    }

    fn open(&self, file: &Path) -> io::Result<File> {
        File::open(file)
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
