use std::{
    fmt::Write as _,
    fs::File,
    io::{self, BufReader, BufWriter, Seek, SeekFrom},
    path::Path,
};

use omnileaf_engine::{BackupMaking, BackupSnapshot, LibraryBackup, LibraryError};

use crate::{
    AutomaticBackups, BackupPlace, BackupRecord, FailureKind, HistoryLeftOut, LastFailure,
    LastSuccess,
    folder::{BackupFolder, HomeFolders, PRIVATE_FOLDER, PathFolder},
    names::{automatic_key, backup_name, free_name, is_abandoned_partial, partial_name},
};

const WRITE_BUFFER_BYTES: usize = 64 * 1024;

/// Who is asking and when, which the backup's header and name carry.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Making {
    pub app_version: String,
    pub device: String,
    pub now_ms: i64,
    pub utc_offset_minutes: i16,
}

/// How one automatic backup run ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRun {
    Off,
    NotDue,
    /// Another backup or a restore holds the turn, so this run leaves the library to it.
    Busy,
    /// The app was updated but not opened since, so its library waits for an upgrade only the app makes.
    WaitsForUpgrade,
    NoLibrary,
    FromNewerApp,
    NothingToBackUp,
    Unchanged,
    Written(BackupPlace),
    Failed(FailureKind),
}

impl BackupRun {
    /// The number the Android job reads.
    #[must_use]
    pub const fn code(self) -> i32 {
        match self {
            Self::Off => 0,
            Self::NotDue => 1,
            Self::Busy => 2,
            Self::WaitsForUpgrade => 3,
            Self::NoLibrary => 4,
            Self::FromNewerApp => 5,
            Self::NothingToBackUp => 6,
            Self::Unchanged => 7,
            Self::Written(BackupPlace::HomeBackups) => 8,
            Self::Written(BackupPlace::InsideApp) => 9,
            Self::Failed(FailureKind::OutOfSpace) => 10,
            Self::Failed(FailureKind::Unwritable) => 11,
        }
    }
}

/// Why writing into one folder failed, told apart because only an unreachable folder sends the backup, still unwritten, inside the app instead.
enum WriteFailure {
    FolderUnreachable(Box<BackupSnapshot>),
    Failed(FailureKind),
}

/// Backs up the library in `data_folder` when automatic backups are on, one is due and the library changed since the last, taking the turn with `take_turn` before reading the record and skipping when another holds it.
pub fn back_up_if_due<Turn>(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    take_turn: impl FnOnce() -> Option<Turn>,
) -> BackupRun {
    let settings = AutomaticBackups::read(data_folder);
    if !settings.on {
        return BackupRun::Off;
    }
    let Some(_turn) = take_turn() else {
        return BackupRun::Busy;
    };
    let mut record = BackupRecord::read(data_folder);
    if !is_due(record.checked_at_ms, settings, making.now_ms) {
        return BackupRun::NotDue;
    }
    let snapshot = match omnileaf_engine::read_backup_snapshot(data_folder) {
        Ok(snapshot) => snapshot,
        Err(error) => return skipped_or_failed(&error, data_folder, &mut record, making),
    };
    if !snapshot.holds_anything() {
        if record.last_success.is_some() {
            record.checked_at_ms = Some(making.now_ms);
            keep(&record, data_folder);
        }
        return BackupRun::NothingToBackUp;
    }
    let digest = hex(&snapshot.digest());
    if record
        .last_success
        .as_ref()
        .is_some_and(|success| success.digest == digest)
    {
        record.checked_at_ms = Some(making.now_ms);
        keep(&record, data_folder);
        return BackupRun::Unchanged;
    }
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    let unreachable_since = Some(record.folder_unavailable_since_ms.unwrap_or(making.now_ms));
    let home = snapshot.home_tree().map(|tree| homes.backups_in(tree));
    let (place, written, unavailable_since) = match home {
        Some(Some(backups)) => match write_into(backups.as_ref(), snapshot, settings, making) {
            Err(WriteFailure::FolderUnreachable(snapshot)) => (
                BackupPlace::InsideApp,
                write_into(&private, *snapshot, settings, making),
                unreachable_since,
            ),
            written => (BackupPlace::HomeBackups, written, None),
        },
        Some(None) => (
            BackupPlace::InsideApp,
            write_into(&private, snapshot, settings, making),
            unreachable_since,
        ),
        None => (
            BackupPlace::InsideApp,
            write_into(&private, snapshot, settings, making),
            None,
        ),
    };
    match written {
        Ok((file, history_left_out)) => {
            record.last_success = Some(LastSuccess {
                at_ms: making.now_ms,
                place,
                file,
                digest,
            });
            record.checked_at_ms = Some(making.now_ms);
            record.folder_unavailable_since_ms = unavailable_since;
            record.history_left_out = history_left_out;
            keep(&record, data_folder);
            BackupRun::Written(place)
        }
        Err(WriteFailure::Failed(kind)) => fail(kind, data_folder, &mut record, making),
        Err(WriteFailure::FolderUnreachable(_)) => {
            fail(FailureKind::Unwritable, data_folder, &mut record, making)
        }
    }
}

type Written = Result<(String, Option<HistoryLeftOut>), WriteFailure>;

/// A run is due once the period, less the early share Android may run a periodic job at, has passed since the last check, or when the clock went back past it.
fn is_due(checked_at_ms: Option<i64>, settings: AutomaticBackups, now_ms: i64) -> bool {
    checked_at_ms.is_none_or(|checked| {
        now_ms < checked
            || now_ms - checked >= settings.every.period_ms() - settings.every.flex_ms()
    })
}

fn skipped_or_failed(
    error: &LibraryError,
    data_folder: &Path,
    record: &mut BackupRecord,
    making: &Making,
) -> BackupRun {
    match error {
        LibraryError::Database(database) => match database {
            omnileaf_db::Error::NotYetUpgraded { .. } => BackupRun::WaitsForUpgrade,
            omnileaf_db::Error::NotALibrary { .. } | omnileaf_db::Error::Open { .. } => {
                BackupRun::NoLibrary
            }
            omnileaf_db::Error::NewerSchema { .. } => BackupRun::FromNewerApp,
            _ => fail(FailureKind::Unwritable, data_folder, record, making),
        },
        _ => fail(FailureKind::Unwritable, data_folder, record, making),
    }
}

fn fail(
    kind: FailureKind,
    data_folder: &Path,
    record: &mut BackupRecord,
    making: &Making,
) -> BackupRun {
    record.last_failure = Some(LastFailure {
        at_ms: making.now_ms,
        kind,
    });
    keep(record, data_folder);
    BackupRun::Failed(kind)
}

/// A record that fails to save costs only a backup written again on the next run, so the run's outcome stands.
fn keep(record: &BackupRecord, data_folder: &Path) {
    drop(record.save(data_folder));
}

/// Writes the backup as a partial file, reads it back whole, and only then gives it its name and prunes the older ones, so a cut or empty file never passes as a backup and no backup is deleted for one that failed.
fn write_into(
    folder: &dyn BackupFolder,
    snapshot: BackupSnapshot,
    settings: AutomaticBackups,
    making: &Making,
) -> Written {
    let Ok(taken) = folder.names() else {
        return Err(WriteFailure::FolderUnreachable(Box::new(snapshot)));
    };
    let name = free_name(
        &backup_name(making.now_ms, making.utc_offset_minutes),
        &taken,
    );
    let partial = partial_name(&name);
    let Ok(file) = folder.create(&partial) else {
        return Err(WriteFailure::FolderUnreachable(Box::new(snapshot)));
    };
    let history_left_out = match write_and_read_back(snapshot, making, file) {
        Ok(left_out) => left_out,
        Err(kind) => {
            drop(folder.delete(&partial));
            return Err(WriteFailure::Failed(kind));
        }
    };
    if folder.rename(&partial, &name).is_err() {
        drop(folder.delete(&partial));
        return Err(WriteFailure::Failed(FailureKind::Unwritable));
    }
    prune(folder, settings, &name);
    Ok((name, history_left_out))
}

fn write_and_read_back(
    snapshot: BackupSnapshot,
    making: &Making,
    file: File,
) -> Result<Option<HistoryLeftOut>, FailureKind> {
    let header = BackupMaking {
        app_version: making.app_version.clone(),
        device: making.device.clone(),
        made_at_ms: u64::try_from(making.now_ms).unwrap_or_default(),
        utc_offset_minutes: making.utc_offset_minutes,
        tells_counts: true,
    };
    let exported = snapshot
        .write(&header, BufWriter::with_capacity(WRITE_BUFFER_BYTES, file))
        .map_err(|error| match error {
            omnileaf_db::Error::BackupWrite(error) => kind_of(&error),
            _ => FailureKind::Unwritable,
        })?;
    let mut file = exported
        .out
        .into_inner()
        .map_err(|error| kind_of(error.error()))?;
    file.sync_all().map_err(|error| kind_of(&error))?;
    file.seek(SeekFrom::Start(0))
        .map_err(|error| kind_of(&error))?;
    LibraryBackup::read(BufReader::new(file)).map_err(|_| FailureKind::Unwritable)?;
    Ok(exported.history_left_out.map(|left_out| HistoryLeftOut {
        sessions: left_out.sessions,
        kept_from_ms: left_out.kept_from_ms,
    }))
}

fn kind_of(error: &io::Error) -> FailureKind {
    if error.kind() == io::ErrorKind::StorageFull {
        FailureKind::OutOfSpace
    } else {
        FailureKind::Unwritable
    }
}

/// Deletes the automatic backups past the number kept, the oldest first, and any left half written, never the one just written and never a copy made before restoring or anything else in the folder.
fn prune(folder: &dyn BackupFolder, settings: AutomaticBackups, written: &str) {
    let Ok(names) = folder.names() else {
        return;
    };
    let mut older: Vec<_> = names
        .iter()
        .filter(|name| name.as_str() != written)
        .filter_map(|name| automatic_key(name).map(|key| (key, name)))
        .collect();
    older.sort_unstable_by(|(left, _), (right, _)| right.cmp(left));
    let kept_besides_written = settings.keep.count().saturating_sub(1);
    let past_kept = older
        .into_iter()
        .skip(kept_besides_written)
        .map(|(_, name)| name);
    let abandoned = names.iter().filter(|name| is_abandoned_partial(name));
    for name in past_kept.chain(abandoned) {
        drop(folder.delete(name));
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        let _ = write!(text, "{byte:02x}");
        text
    })
}
