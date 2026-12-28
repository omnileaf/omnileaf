use std::{
    fmt, io,
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::FingerprintError;

use crate::ComicInfoError;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnsupportedArchive {
    Rar,
}

impl fmt::Display for UnsupportedArchive {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Rar => "RAR",
        })
    }
}

#[derive(Debug, thiserror::Error)]
pub enum FormatError {
    #[error("read {}", path.display())]
    Read { path: PathBuf, source: io::Error },
    #[error("{} isn't a comic archive or folder this app can read", path.display())]
    Unsupported { path: PathBuf },
    #[error("{} is a {archive} archive, which this version can't open", path.display())]
    ArchiveNotSupportedYet {
        path: PathBuf,
        archive: UnsupportedArchive,
    },
    #[error("{} is damaged", path.display())]
    Corrupt {
        path: PathBuf,
        source: zip::result::ZipError,
    },
    #[error("{} is damaged", path.display())]
    CorruptSevenZip {
        path: PathBuf,
        source: sevenz_rust2::Error,
    },
    #[error("{} is damaged: {message}", path.display())]
    CorruptRar { path: PathBuf, message: String },
    #[error("{} is password-protected, which this app can't open", path.display())]
    Encrypted { path: PathBuf },
    #[error("the index of {} is larger than the {limit} bytes allowed", path.display())]
    HeaderTooLarge { path: PathBuf, limit: u64 },
    #[error("{} is compressed with {method}, which this app can't decode", path.display())]
    UnsupportedCompression { path: PathBuf, method: String },
    #[error("{} needs a decoding dictionary larger than the {limit} bytes allowed", path.display())]
    DictionaryTooLarge { path: PathBuf, limit: u64 },
    #[error("{name} in {} is a link or another kind of entry this app can't open", path.display())]
    UnsupportedEntry { path: PathBuf, name: String },
    #[error("{} needs more than the {limit} bytes of memory allowed to decode it", path.display())]
    DecoderOutOfMemory { path: PathBuf, limit: u64 },
    #[error("the decoder for {} could not start", path.display())]
    DecoderUnavailable { path: PathBuf },
    #[error("{} needs more than {limit} bytes decoded to reach one of its pages", path.display())]
    TooMuchToSkip { path: PathBuf, limit: u64 },
    #[error("{} is one part of a multi-volume archive, which this app can't open", path.display())]
    MultiVolume { path: PathBuf },
    #[error("{} has an entry name longer than the {limit} bytes allowed", path.display())]
    NameTooLong { path: PathBuf, limit: usize },
    #[error("{} has no pages", path.display())]
    NoPages { path: PathBuf },
    #[error("{} has {count} entries, more than the {limit} allowed", path.display())]
    TooManyEntries {
        path: PathBuf,
        count: usize,
        limit: usize,
    },
    #[error("page {name} in {} is larger than the {limit} bytes allowed", path.display())]
    PageTooLarge {
        path: PathBuf,
        name: String,
        limit: u64,
    },
    #[error("{} holds more than the {limit} bytes allowed in total", path.display())]
    TooLargeInTotal { path: PathBuf, limit: u64 },
    #[error("page {name} in {} expands suspiciously far", path.display())]
    SuspiciousCompression { path: PathBuf, name: String },
    #[error("{} has no page {index}", path.display())]
    NoSuchPage { path: PathBuf, index: usize },
    #[error("the ComicInfo in {} is larger than the {limit} bytes allowed", path.display())]
    ComicInfoTooLarge { path: PathBuf, limit: u64 },
    #[error("read the ComicInfo in {}", path.display())]
    BadComicInfo {
        path: PathBuf,
        source: ComicInfoError,
    },
    #[error("fingerprint {}", path.display())]
    Fingerprint {
        path: PathBuf,
        source: FingerprintError,
    },
}

impl FormatError {
    /// Whether the book's file didn't come, which tells nothing of the book itself.
    #[must_use]
    pub fn has_timed_out(&self) -> bool {
        matches!(self, Self::Read { source, .. } if source.kind() == io::ErrorKind::TimedOut)
    }

    /// Whether a read of the book's file failed, which tells nothing of what the file holds.
    #[must_use]
    pub fn is_failed_read(&self) -> bool {
        matches!(self, Self::Read { .. })
    }
}

pub(crate) fn read_failed(path: &Path) -> impl FnOnce(io::Error) -> FormatError {
    move |source| FormatError::Read {
        path: path.to_owned(),
        source,
    }
}
