use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::saved_file;

const RECORD_FILE: &str = "automatic-backup-record.json";

/// What automatic backups last did on this device, for the next run and for the page that tells the person.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupRecord {
    pub last_success: Option<LastSuccess>,
    /// When a run last found the library backed up, by writing a backup or by finding nothing changed since the last one.
    pub checked_at_ms: Option<i64>,
    pub last_failure: Option<LastFailure>,
    /// When backups first had to go inside the app because the home folder's Backups folder could not be reached, until it can be again.
    pub folder_unavailable_since_ms: Option<i64>,
    pub history_left_out: Option<HistoryLeftOut>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastSuccess {
    pub at_ms: i64,
    pub place: BackupPlace,
    pub file: String,
    /// The hex digest of the records the backup holds, which the next run compares to tell whether anything changed.
    pub digest: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum BackupPlace {
    /// The Backups folder inside the person's home folder.
    HomeBackups,
    /// The app's own `backups` folder, erased with the app.
    InsideApp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LastFailure {
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub at_ms: i64,
    pub kind: FailureKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FailureKind {
    OutOfSpace,
    Unwritable,
}

/// Reading sessions the last backup left out to stay within the format's limits, the oldest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryLeftOut {
    /// Crosses as a plain number, which holds every count a backup can leave out exactly.
    #[specta(type = u32)]
    pub sessions: u64,
    /// When the oldest session the backup kept started, crossing as a plain number.
    #[specta(type = Option<i32>)]
    pub kept_from_ms: Option<i64>,
}

impl BackupRecord {
    #[must_use]
    pub fn read(data_folder: &Path) -> Self {
        saved_file::read_or_default(&data_folder.join(RECORD_FILE))
    }

    pub fn save(&self, data_folder: &Path) -> std::io::Result<()> {
        saved_file::save(&data_folder.join(RECORD_FILE), self)
    }
}
