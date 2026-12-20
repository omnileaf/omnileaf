use omnileaf_db::store::portable_backup::{BackupCounts, PortableBackup};
use serde::Serialize;
use specta::Type;

use crate::LibraryError;

pub use omnileaf_db::store::portable_backup::MAX_LIBRARY_BACKUP_BYTES;

pub struct LibraryBackup(pub(crate) PortableBackup);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBackupPreview {
    pub books: u32,
    pub series: u32,
    pub bookmarks: u32,
    pub categories: u32,
}

impl LibraryBackup {
    pub fn parse(bytes: &[u8]) -> Result<Self, LibraryError> {
        Ok(Self(PortableBackup::parse(bytes)?))
    }

    #[must_use]
    pub fn preview(&self) -> LibraryBackupPreview {
        let BackupCounts {
            books,
            series,
            bookmarks,
            categories,
        } = self.0.counts();
        LibraryBackupPreview {
            books,
            series,
            bookmarks,
            categories,
        }
    }
}
