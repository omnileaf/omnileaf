use std::{
    io::{Read, Write},
    path::Path,
};

use omnileaf_db::store::portable_backup::{
    BackupSummary, PortableBackup, export_backup_from_file, read_backup_header,
};
use serde::Serialize;
use specta::Type;

use crate::LibraryError;

pub use omnileaf_db::store::portable_backup::{
    BackupHeader, BackupMaking, BackupPassword, ExportedBackup, FolderHint as BackupFolder,
    FolderKind as BackupFolderKind, HistoryLeftOut,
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
    PasswordEmpty,
    PasswordTooLong,
}

/// Why sealing a backup with a password was refused, told apart so each can be worded on its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupSaveFailure {
    /// The key derivation needs more memory than this device gives.
    NeedsMoreMemory,
    PasswordEmpty,
    PasswordTooLong,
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

/// Writes a backup from the library database in `database_folder` without opening the library, so a job can run beside the app or while it is closed.
pub fn write_backup_from_folder<W: Write>(
    database_folder: &Path,
    making: &BackupMaking,
    out: W,
) -> Result<ExportedBackup<W>, LibraryError> {
    Ok(export_backup_from_file(
        &database_folder.join(crate::library::DATABASE_FILE),
        making,
        out,
    )?)
}

impl LibraryError {
    #[must_use]
    pub const fn backup_save_failure(&self) -> Option<BackupSaveFailure> {
        match self {
            Self::Database(omnileaf_db::Error::PortableBackupNeedsMoreMemory) => {
                Some(BackupSaveFailure::NeedsMoreMemory)
            }
            Self::Database(omnileaf_db::Error::BackupPasswordEmpty) => {
                Some(BackupSaveFailure::PasswordEmpty)
            }
            Self::Database(omnileaf_db::Error::BackupPasswordTooLong) => {
                Some(BackupSaveFailure::PasswordTooLong)
            }
            _ => None,
        }
    }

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
            Self::Database(omnileaf_db::Error::BackupPasswordEmpty) => {
                Some(BackupRefusal::PasswordEmpty)
            }
            Self::Database(omnileaf_db::Error::BackupPasswordTooLong) => {
                Some(BackupRefusal::PasswordTooLong)
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_db::Error;

    use super::*;

    fn of(error: Error) -> LibraryError {
        LibraryError::from(error)
    }

    #[test]
    fn a_password_or_memory_failure_has_its_own_outcome_when_saving_and_when_opening() {
        assert_eq!(
            of(Error::BackupPasswordEmpty).backup_refusal(),
            Some(BackupRefusal::PasswordEmpty)
        );
        assert_eq!(
            of(Error::BackupPasswordTooLong).backup_refusal(),
            Some(BackupRefusal::PasswordTooLong)
        );
        assert_eq!(
            of(Error::BackupPasswordEmpty).backup_save_failure(),
            Some(BackupSaveFailure::PasswordEmpty)
        );
        assert_eq!(
            of(Error::BackupPasswordTooLong).backup_save_failure(),
            Some(BackupSaveFailure::PasswordTooLong)
        );
        assert_eq!(
            of(Error::PortableBackupNeedsMoreMemory).backup_save_failure(),
            Some(BackupSaveFailure::NeedsMoreMemory)
        );
        assert_eq!(
            of(Error::PortableBackupNeedsMoreMemory).backup_refusal(),
            None
        );
        assert_eq!(of(Error::BackupNeedsMoreMemory).backup_save_failure(), None);
    }
}
