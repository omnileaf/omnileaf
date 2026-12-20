use std::path::Path;

use serde::Serialize;
use specta::Type;

use crate::{
    AutomaticBackups, BackupPlace, BackupRecord, FolderProblemKind, HistoryLeftOut, LastFailure,
};

const DAY_MS: i64 = 86_400_000;

/// What the Backups page shows about automatic backups.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub settings: AutomaticBackups,
    pub last_backup: Option<LastBackup>,
    /// The last failure, only when no backup succeeded after it.
    pub failure: Option<LastFailure>,
    /// Automatic backups are on but none ran for longer than twice the interval and a day, as when Android stops the app's jobs.
    pub late: bool,
    /// Why backups go inside the app instead of the home folder's Backups folder, and since when.
    pub folder_problem: Option<HomeFolderProblem>,
    pub history_left_out: Option<HistoryLeftOut>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HomeFolderProblem {
    pub kind: FolderProblemKind,
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub since_ms: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LastBackup {
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub at_ms: i64,
    pub place: BackupPlace,
}

impl BackupStatus {
    /// Reads the settings and the record kept in `data_folder`.
    #[must_use]
    pub fn read(data_folder: &Path, now_ms: i64) -> Self {
        Self::of(
            AutomaticBackups::read(data_folder),
            &BackupRecord::read(data_folder),
            now_ms,
        )
    }

    pub(crate) fn of(settings: AutomaticBackups, record: &BackupRecord, now_ms: i64) -> Self {
        let last_backup = record.last_success.as_ref().map(|success| LastBackup {
            at_ms: success.at_ms,
            place: success.place,
        });
        let failure = record
            .last_failure
            .filter(|failure| last_backup.is_none_or(|backup| failure.at_ms > backup.at_ms));
        let late = settings.on
            && record.checked_at_ms.is_some_and(|checked| {
                now_ms.saturating_sub(checked) > 2 * settings.every.period_ms() + DAY_MS
            });
        Self {
            settings,
            last_backup,
            failure,
            late,
            folder_problem: record
                .folder_problem
                .as_ref()
                .map(|problem| HomeFolderProblem {
                    kind: problem.kind,
                    since_ms: problem.since_ms,
                }),
            history_left_out: record.history_left_out,
        }
    }
}
