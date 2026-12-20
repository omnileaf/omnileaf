use std::io::Read;

use omnileaf_db::store::portable_backup::{BackupSummary, PortableBackup, read_backup_header};
use serde::Serialize;
use specta::Type;

use crate::LibraryError;

pub use omnileaf_db::store::portable_backup::{
    BackupHeader, BackupMaking, BackupPassword, FolderHint as BackupFolder,
    FolderKind as BackupFolderKind,
};

pub struct LibraryBackup(pub(crate) PortableBackup);

/// What a restore preview shows of a backup; counts are always filled and the caller leaves them out where they must not show.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBackupPreview {
    pub made_at_ms: Option<i64>,
    pub utc_offset_minutes: Option<i16>,
    pub device: Option<String>,
    pub books: u32,
    pub bookmarks: u32,
    pub categories: u32,
    pub tags: u32,
    pub newest_history_at_ms: Option<i64>,
}

/// Why a file was refused, told apart so each can be worded on its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRefusal {
    NotABackup,
    Damaged,
    FromNewerApp,
    NeedsPassword,
    WrongPassword,
    /// The file's key derivation asks for more memory than this device gives.
    NeedsMoreMemory,
}

impl LibraryBackup {
    /// Reads and checks a whole backup without restoring it.
    pub fn read(source: impl Read) -> Result<Self, LibraryError> {
        Ok(Self(PortableBackup::read(source)?))
    }

    pub fn parse(bytes: &[u8]) -> Result<Self, LibraryError> {
        Self::read(bytes)
    }

    /// Reads and checks a whole backup sealed with a password, or one without, which ignores the password.
    pub fn read_with_password(
        source: impl Read,
        password: &BackupPassword,
    ) -> Result<Self, LibraryError> {
        Ok(Self(PortableBackup::read_with_password(source, password)?))
    }

    /// Reads only a backup's header, unchecked, which is enough to list a backup by when and where it was made.
    pub fn header(source: impl Read) -> Result<Option<BackupHeader>, LibraryError> {
        Ok(read_backup_header(source)?)
    }

    #[must_use]
    pub fn preview(&self) -> LibraryBackupPreview {
        let BackupSummary {
            header,
            counts,
            newest_history_at_ms,
        } = self.0.summary();
        LibraryBackupPreview {
            made_at_ms: header
                .as_ref()
                .and_then(|header| i64::try_from(header.made_at_ms).ok()),
            utc_offset_minutes: header.as_ref().map(|header| header.utc_offset_minutes),
            device: header.map(|header| header.device),
            books: counts.books,
            bookmarks: counts.bookmarks,
            categories: counts.categories,
            tags: counts.tags,
            newest_history_at_ms,
        }
    }

    #[must_use]
    pub fn folders(&self) -> &[BackupFolder] {
        self.0.folders()
    }
}

impl LibraryError {
    #[must_use]
    pub const fn backup_refusal(&self) -> Option<BackupRefusal> {
        match self {
            Self::Database(omnileaf_db::Error::NotABackup) => Some(BackupRefusal::NotABackup),
            Self::Database(omnileaf_db::Error::BackupDamaged) => Some(BackupRefusal::Damaged),
            Self::Database(omnileaf_db::Error::BackupFromNewerApp { .. }) => {
                Some(BackupRefusal::FromNewerApp)
            }
            Self::Database(omnileaf_db::Error::BackupNeedsPassword) => {
                Some(BackupRefusal::NeedsPassword)
            }
            Self::Database(omnileaf_db::Error::BackupWrongPassword) => {
                Some(BackupRefusal::WrongPassword)
            }
            Self::Database(omnileaf_db::Error::BackupNeedsMoreMemory) => {
                Some(BackupRefusal::NeedsMoreMemory)
            }
            _ => None,
        }
    }
}
