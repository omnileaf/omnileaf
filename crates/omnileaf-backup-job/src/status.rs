use std::path::Path;

use serde::Serialize;
use specta::Type;

use crate::{
    AutomaticBackups, BackupPlace, BackupRecord, FailureKind, FolderProblem, FolderProblemKind,
    LastFailure,
    chosen_folder::{ChosenFolder, Meant},
    record::CrashNote,
};

const DAY_MS: i64 = 86_400_000;

/// What the Backups page shows about automatic backups.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub settings: AutomaticBackups,
    pub last_backup: Option<LastBackup>,
    pub destination: BackupPlace,
    /// Where the folder chosen for backups alone is, while there is one, as "Internal storage › Documents › Backups".
    pub chosen_folder: Option<String>,
    /// The last failure, only when no backup succeeded after it.
    pub failure: Option<LastFailure>,
    /// Automatic backups are on but none ran for longer than twice the interval and a day, as when Android stops the app's jobs.
    pub late: bool,
    /// Why backups go inside the app instead of the folder they are meant for, and since when.
    pub folder_problem: Option<HomeFolderProblem>,
    pub history_left_out: Option<HistoryLeftOutShown>,
    pub covers_left_out: Option<CoversLeftOutShown>,
    /// When backups began failing, finding no folder or running late, whichever came first, crossing as a plain number.
    #[specta(type = Option<i32>)]
    pub stopped_since_ms: Option<i64>,
}

/// Reading sessions the last backup left out, as the page may tell them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryLeftOutShown {
    /// Left out while 18+ series are hidden or Screenshot mode is on, and crosses as a plain number, which holds every count a backup can leave out exactly.
    #[specta(type = Option<u32>)]
    pub sessions: Option<u64>,
    /// When the oldest session the backup kept started, crossing as a plain number.
    #[specta(type = Option<i32>)]
    pub kept_from_ms: Option<i64>,
}

/// Chosen covers a backup had no room for, as the app may tell them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CoversLeftOutShown {
    /// How many series' covers, left out while 18+ series are hidden or Screenshot mode is on.
    pub series: Option<u32>,
}

impl CoversLeftOutShown {
    /// Nothing when none was left out.
    #[must_use]
    pub fn of(series: u32, tells_counts: bool) -> Option<Self> {
        (series > 0).then(|| Self {
            series: tells_counts.then_some(series),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HomeFolderProblem {
    pub kind: FolderProblemKind,
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub since_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LastBackup {
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub at_ms: i64,
    pub place: BackupPlace,
    /// Where the folder chosen for backups alone was when it was written there, which may not be the one chosen now.
    pub location: Option<String>,
}

impl BackupStatus {
    /// Reads the settings, the record and any note of a failure the engine never saw, all kept in `data_folder`.
    #[must_use]
    pub fn read(data_folder: &Path, now_ms: i64) -> Self {
        let mut record = BackupRecord::read(data_folder);
        let crash = CrashNote::read(data_folder);
        if let Some(at_ms) = crash.at_ms {
            if record
                .last_failure
                .is_none_or(|failure| failure.at_ms < at_ms)
            {
                record.last_failure = Some(LastFailure {
                    at_ms,
                    kind: FailureKind::Crashed,
                });
            }
            if record.checked_at_ms.is_none_or(|checked| checked < at_ms) {
                let first = crash
                    .first_at_ms
                    .filter(|first| record.checked_at_ms.is_none_or(|checked| *first > checked))
                    .unwrap_or(at_ms);
                record.attempting_since_ms = Some(
                    record
                        .attempting_since_ms
                        .map_or(first, |since| since.min(first)),
                );
            }
        }
        let meant = Meant::read(data_folder);
        match &meant {
            Meant::Folder(destination) => {
                record
                    .folder_problem
                    .take_if(|problem| problem.tree != destination.tree);
            }
            Meant::InsideApp => record.folder_problem = None,
            Meant::ChoiceLost => {
                record
                    .folder_problem
                    .take_if(|problem| problem.kind != FolderProblemKind::ChoiceLost);
                record.folder_problem.get_or_insert(FolderProblem {
                    kind: FolderProblemKind::ChoiceLost,
                    since_ms: now_ms,
                    tree: String::new(),
                });
            }
        }
        let mut status = Self::of(AutomaticBackups::read(data_folder), &record, now_ms);
        if status.folder_problem.is_none()
            && let Some(destination) = meant.folder()
        {
            status.destination = destination.place;
        }
        status.chosen_folder = ChosenFolder::read(data_folder).map(|chosen| chosen.location);
        status
    }

    /// Late counts from the last check, or from the first failed attempt when none was checked since, so backups that keep failing turn late too.
    pub(crate) fn of(settings: AutomaticBackups, record: &BackupRecord, now_ms: i64) -> Self {
        let last_backup = record.last_success.as_ref().map(|success| LastBackup {
            at_ms: success.at_ms,
            place: success.place,
            location: success.location.clone(),
        });
        let failure = record.last_failure.filter(|failure| {
            last_backup
                .as_ref()
                .is_none_or(|backup| failure.at_ms > backup.at_ms)
                && record
                    .checked_at_ms
                    .is_none_or(|checked| failure.at_ms > checked)
        });
        let since = match (record.checked_at_ms, record.attempting_since_ms) {
            (Some(checked), Some(attempting)) => Some(checked.max(attempting)),
            (checked, attempting) => checked.or(attempting),
        };
        let late_from =
            since.map(|since| since.saturating_add(2 * settings.every.period_ms() + DAY_MS));
        let late = settings.on && late_from.is_some_and(|from| now_ms > from);
        let failing_from = failure.map(|failure| {
            record
                .attempting_since_ms
                .map_or(failure.at_ms, |first| first.min(failure.at_ms))
        });
        let stopped_since_ms = [
            failing_from,
            record
                .folder_problem
                .as_ref()
                .map(|problem| problem.since_ms),
            late_from.filter(|_| late),
        ]
        .into_iter()
        .flatten()
        .min();
        Self {
            settings,
            last_backup,
            destination: BackupPlace::InsideApp,
            chosen_folder: None,
            failure,
            late,
            folder_problem: record
                .folder_problem
                .as_ref()
                .map(|problem| HomeFolderProblem {
                    kind: problem.kind,
                    since_ms: problem.since_ms,
                }),
            history_left_out: record.history_left_out.map(|left_out| HistoryLeftOutShown {
                sessions: Some(left_out.sessions),
                kept_from_ms: left_out.kept_from_ms,
            }),
            covers_left_out: CoversLeftOutShown::of(record.covers_left_out, true),
            stopped_since_ms,
        }
    }

    /// The status with no count in it, for while a count could tell that hidden 18+ series are there.
    #[must_use]
    pub fn without_counts(mut self) -> Self {
        if let Some(left_out) = &mut self.history_left_out {
            left_out.sessions = None;
        }
        if let Some(left_out) = &mut self.covers_left_out {
            left_out.series = None;
        }
        self
    }
}

/// When automatic backups that are on began to fail, find no folder or run late, reading nothing more while they are off.
#[must_use]
pub fn failing_since_ms(data_folder: &Path, now_ms: i64) -> Option<i64> {
    AutomaticBackups::read(data_folder)
        .on
        .then(|| BackupStatus::read(data_folder, now_ms).stopped_since_ms)
        .flatten()
}
