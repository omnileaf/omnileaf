use std::{
    io::Read,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

use omnileaf_db::store::portable_backup::{BackupSummary, PortableBackup, read_backup_header};
use serde::Serialize;
use specta::Type;
use tokio::sync::{Mutex, MutexGuard};

use crate::LibraryError;

pub use omnileaf_db::store::portable_backup::{
    BackupHeader, BackupMaking, BackupPassword, BackupSnapshot, ExportedBackup,
    FolderHint as BackupFolder, FolderKind as BackupFolderKind, HistoryLeftOut, RecordCounts,
    RestoreId,
};

pub struct LibraryBackup(pub(crate) PortableBackup);

/// Shows nothing of what the backup holds, since it can name the person's series and people.
impl std::fmt::Debug for LibraryBackup {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("LibraryBackup")
            .finish_non_exhaustive()
    }
}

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

/// What a restore preview tells of a backup on this device.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RestorePreview {
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = Option<i32>)]
    pub made_at_ms: Option<i64>,
    pub utc_offset_minutes: Option<i16>,
    pub device: Option<String>,
    /// Left out while 18+ series are hidden here, in the backup or by Screenshot mode, since any count could tell that some are there.
    pub holds: Option<BackupHolds>,
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = Option<i32>)]
    pub newest_history_at_ms: Option<i64>,
    /// This device has reading newer than the backup, which restoring it would lose.
    pub read_since: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BackupHolds {
    pub books: u32,
    pub bookmarks: u32,
    pub categories: u32,
    pub tags: u32,
}

/// A restore that wrote its safety copy first, the folders the restored backup names, and the oldest history and the chosen covers the safety copy left out to stay within the format's limits, which Undo cannot bring back.
#[derive(Debug)]
pub struct Restored<K> {
    pub kept: K,
    pub folders: Vec<BackupFolder>,
    pub history_left_out: Option<HistoryLeftOut>,
    pub covers_left_out: u32,
}

/// A backup of the library as it is, handed over to be kept before a restore replaces it.
#[derive(Debug)]
pub struct SafetyCopy {
    pub bytes: Vec<u8>,
    /// The oldest history the copy leaves out to stay within the format's limits.
    pub history_left_out: Option<HistoryLeftOut>,
    /// How many series' chosen covers it left out.
    pub covers_left_out: u32,
}

/// Why a restore that keeps a safety copy first changed nothing, giving back what it was handed so it can be tried again.
#[derive(Debug)]
pub enum RestoreRefused<K, E> {
    BookOpen(Box<LibraryBackup>),
    /// The library as it is could not be read into a backup.
    NotExported(LibraryError, Box<LibraryBackup>),
    /// The safety copy could not be kept, so nothing was restored.
    NotKept(E, Box<LibraryBackup>),
    /// The restore itself failed and rolled back, leaving the kept safety copy for the caller to take away again.
    Failed(LibraryError, K),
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
    /// Whoever asked for the file had its reading stopped.
    Stopped,
}

/// Why sealing a backup with a password was refused, told apart so each can be worded on its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupSaveFailure {
    /// The key derivation needs more memory than this device gives.
    NeedsMoreMemory,
    /// The library holds more than a backup may.
    TooLarge,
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

    /// Has the restore of this backup leave `id` in the library, in the same transaction as everything it replaces.
    #[must_use]
    pub fn marked_as(self, id: RestoreId) -> Self {
        Self(self.0.marked_as(id))
    }

    /// Reads and checks a whole backup sealed with a password, or one without, which ignores the password.
    pub fn read_with_password(
        source: impl Read,
        password: &BackupPassword,
    ) -> Result<Self, LibraryError> {
        Ok(Self(PortableBackup::read_with_password(source, password)?))
    }

    /// Reads and checks a whole backup, sealed or not, asking before every record of any but a version 1 file whether to stop; `BackupRefusal::Stopped` tells that it did.
    pub fn read_unless(
        source: impl Read,
        password: Option<&BackupPassword>,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Self, LibraryError> {
        Ok(Self(PortableBackup::read_unless(
            source, password, is_stopped,
        )?))
    }

    /// Reads only a backup's header, unchecked, which is enough to list a backup by when and where it was made.
    pub fn header(source: impl Read) -> Result<Option<BackupHeader>, LibraryError> {
        Ok(read_backup_header(source)?)
    }

    /// Checks a whole backup this app wrote without a password and tells its preview, its pictures known by their names and not decoded, so it hands back nothing to restore.
    pub fn check(source: impl Read) -> Result<LibraryBackupPreview, LibraryError> {
        Ok(preview_of(PortableBackup::check(source, None)?))
    }

    #[must_use]
    pub fn preview(&self) -> LibraryBackupPreview {
        preview_of(self.0.summary())
    }

    #[must_use]
    pub fn folders(&self) -> &[BackupFolder] {
        self.0.folders()
    }

    /// The preview with counts only when `tells_counts`, and whether reading this device finished at `newest_reading_at_ms` is newer than the backup.
    #[must_use]
    pub fn restore_preview(
        &self,
        tells_counts: bool,
        newest_reading_at_ms: Option<i64>,
    ) -> RestorePreview {
        let preview = self.preview();
        let made_or_newest = preview.made_at_ms.or(preview.newest_history_at_ms);
        RestorePreview {
            made_at_ms: preview.made_at_ms,
            utc_offset_minutes: preview.utc_offset_minutes,
            device: preview.device,
            holds: (tells_counts && !self.0.hides_adult()).then_some(BackupHolds {
                books: preview.books,
                bookmarks: preview.bookmarks,
                categories: preview.categories,
                tags: preview.tags,
            }),
            newest_history_at_ms: preview.newest_history_at_ms,
            read_since: newest_reading_at_ms
                .is_some_and(|read| made_or_newest.is_none_or(|made| read > made)),
        }
    }
}

fn preview_of(summary: BackupSummary) -> LibraryBackupPreview {
    let BackupSummary {
        header,
        counts,
        newest_history_at_ms,
    } = summary;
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

/// Reads a backup just written back whole, refusing it as unwritable when it would not restore, so no copy that fails its own reader is kept or handed on.
pub(crate) fn checked_backup(
    bytes: &[u8],
    password: Option<&BackupPassword>,
) -> Result<(), LibraryError> {
    PortableBackup::check(bytes, password)
        .map(drop)
        .map_err(|error| unread(&error).into())
}

/// Why a backup just written did not read back: a key derivation the device has no memory for is told as such, anything else as unwritable.
fn unread(error: &omnileaf_db::Error) -> omnileaf_db::Error {
    match error {
        omnileaf_db::Error::BackupNeedsMoreMemory => {
            omnileaf_db::Error::PortableBackupNeedsMoreMemory
        }
        _ => omnileaf_db::Error::PortableBackupUnwritable,
    }
}

static BACKUP_TURN: Mutex<()> = Mutex::const_new(());

static RESTORES_BEGUN: AtomicU64 = AtomicU64::new(0);

/// How many restores have begun in this process, so a backup that read the library before one began can tell its record would be stale.
#[must_use]
pub fn restores_begun() -> u64 {
    RESTORES_BEGUN.load(Ordering::SeqCst)
}

pub(crate) fn note_restore_begun() {
    RESTORES_BEGUN.fetch_add(1, Ordering::SeqCst);
}

/// Held for as long as a backup is written or a restore replaces the library, one at a time in the whole process.
pub struct BackupTurn(
    #[expect(dead_code, reason = "held only to keep the turn")] MutexGuard<'static, ()>,
);

/// Takes the turn only when no backup or restore holds it, so a background job skips instead of waiting.
#[must_use]
pub fn try_take_backup_turn() -> Option<BackupTurn> {
    BACKUP_TURN.try_lock().ok().map(BackupTurn)
}

/// Waits on a thread outside any async runtime for any backup or restore holding the turn to finish, then takes it.
#[must_use]
pub fn take_backup_turn_blocking() -> BackupTurn {
    BackupTurn(BACKUP_TURN.blocking_lock())
}

/// Waits for any backup or restore holding the turn to finish, then takes it.
pub async fn take_backup_turn() -> BackupTurn {
    BackupTurn(BACKUP_TURN.lock().await)
}

/// The `content://` address of the home folder of the library in `database_folder` when it is a folder picked on Android, read without opening the library.
pub fn read_home_tree(database_folder: &Path) -> Result<Option<String>, LibraryError> {
    Ok(omnileaf_db::store::portable_backup::read_home_tree(
        &database_folder.join(crate::library::DATABASE_FILE),
    )?)
}

/// Reads what a backup of the library in `database_folder` holds without opening the library, so a job can run beside the app or while it is closed.
pub fn read_backup_snapshot(database_folder: &Path) -> Result<BackupSnapshot, LibraryError> {
    Ok(BackupSnapshot::read(
        &database_folder.join(crate::library::DATABASE_FILE),
    )?)
}

impl LibraryError {
    #[must_use]
    pub const fn backup_save_failure(&self) -> Option<BackupSaveFailure> {
        match self {
            Self::Database(omnileaf_db::Error::PortableBackupNeedsMoreMemory) => {
                Some(BackupSaveFailure::NeedsMoreMemory)
            }
            Self::Database(omnileaf_db::Error::PortableBackupTooLarge) => {
                Some(BackupSaveFailure::TooLarge)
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
            Self::Database(omnileaf_db::Error::BackupReadStopped) => Some(BackupRefusal::Stopped),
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
    fn a_written_backup_that_does_not_read_back_whole_is_refused_as_unwritable() {
        let unwritable = |bytes: &[u8]| {
            matches!(
                checked_backup(bytes, None),
                Err(LibraryError::Database(Error::PortableBackupUnwritable))
            )
        };
        let mut cut =
            include_bytes!("../../omnileaf-db/tests/fixtures/library-backup-v2.omnileaf-backup")
                .to_vec();
        assert!(checked_backup(&cut, None).is_ok());
        let corrupt = {
            let mut corrupt = cut.clone();
            if let Some(last) = corrupt.last_mut() {
                *last ^= 1;
            }
            corrupt
        };
        cut.truncate(cut.len() / 2);

        assert!(unwritable(&cut));
        assert!(unwritable(&corrupt));
        assert!(unwritable(b"not a backup"));
    }

    #[tokio::test]
    async fn a_reading_stopped_midway_says_so_and_leaves_the_library_as_it_was() {
        let folder = omnileaf_testkit::ScratchFolder::new("backup-read-stopped");
        let library = crate::Library::open(folder.path().to_path_buf(), crate::SystemClock)
            .await
            .unwrap();
        let chosen: &[u8] =
            include_bytes!("../../omnileaf-db/tests/fixtures/library-backup-v4.omnileaf-backup");
        library
            .restore_backup(LibraryBackup::parse(chosen).unwrap())
            .await
            .unwrap();
        let held = async || {
            let making = BackupMaking {
                app_version: "0.1.0".into(),
                device: "Sample Phone".into(),
                made_at_ms: 1,
                utc_offset_minutes: 0,
                tells_counts: true,
            };
            library.export_backup(making, Vec::new()).await.unwrap().out
        };
        let before = held().await;
        let asked = std::cell::Cell::new(0);

        let read = LibraryBackup::read_unless(chosen, None, &|| {
            asked.set(asked.get() + 1);
            asked.get() > 3
        });

        assert!(matches!(
            read.map_err(|error| error.backup_refusal()),
            Err(Some(BackupRefusal::Stopped))
        ));
        assert_eq!(asked.get(), 4);
        assert_eq!(held().await, before);
    }

    #[tokio::test]
    async fn a_restore_tells_how_much_its_safety_copy_left_out() {
        let folder = omnileaf_testkit::ScratchFolder::new("restore-history-left-out");
        let library = crate::Library::open(folder.path().to_path_buf(), crate::SystemClock)
            .await
            .unwrap();
        let making = BackupMaking {
            app_version: "0.1.0".into(),
            device: "Sample Phone".into(),
            made_at_ms: 1,
            utc_offset_minutes: 0,
            tells_counts: true,
        };
        let earlier = library
            .export_backup(making.clone(), Vec::new())
            .await
            .unwrap()
            .out;
        library
            .restore_backup(
                LibraryBackup::parse(include_bytes!(
                    "../../omnileaf-db/tests/fixtures/library-backup-v2.omnileaf-backup"
                ))
                .unwrap(),
            )
            .await
            .unwrap();
        let (series, unreadable) = (
            omnileaf_sync_proto::SeriesId::local("Sample Series").unwrap(),
            omnileaf_db::store::CoverPicture::new(b"not a picture".to_vec()).unwrap(),
        );
        library
            .store
            .write(move |writer| {
                writer.choose_series_cover(
                    series,
                    omnileaf_db::store::CoverOrigin::Picture,
                    &unreadable,
                )
            })
            .await
            .unwrap();

        let restored = library
            .restore_backup_keeping_sessions(
                LibraryBackup::parse(&earlier).unwrap(),
                making,
                Some(2),
                |copy| async move { Ok::<_, ()>(copy.bytes) },
            )
            .await
            .unwrap();

        assert_eq!(
            restored.history_left_out,
            Some(HistoryLeftOut {
                sessions: 1,
                kept_from_ms: Some(1_789_100_000_000),
            })
        );
        assert_eq!(restored.covers_left_out, 1);
    }

    #[test]
    fn a_written_backup_short_of_memory_or_past_the_budget_says_so_when_saved() {
        let saved = |error: Error| LibraryError::from(unread(&error)).backup_save_failure();

        assert_eq!(
            saved(Error::BackupNeedsMoreMemory),
            Some(BackupSaveFailure::NeedsMoreMemory)
        );
        assert_eq!(saved(Error::BackupDamaged), None);
        assert_eq!(
            of(Error::PortableBackupTooLarge).backup_save_failure(),
            Some(BackupSaveFailure::TooLarge)
        );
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
