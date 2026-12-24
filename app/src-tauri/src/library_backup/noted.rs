//! Restores that leave word of themselves: each marks the library in its own transaction and notes itself beside it first, so the next launch can tell whether one the app was killed in happened.

use std::{
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use omnileaf_backup_job::{
    FailureKind, HistoryLeftOut, KeptBackup, NotedEnding, Replacing, RestoreMark, RestoreNote,
};
use omnileaf_engine::{
    BackupMaking, Library, LibraryBackup, LibraryError, RestoreId, RestoreRefused, Restored,
    SafetyCopy, describe_error,
};
use tokio::sync::Mutex;

use super::{
    linked, linked_folders,
    work::{BackupStage, Progress},
};

/// Held from before a restore or its Undo is noted until it ends, and while the launch settles an earlier one, so no note is written over another still needed.
pub(super) static NOTING: Mutex<()> = Mutex::const_new(());

/// Restores `backup` as `Library::restore_backup_keeping` does, noted before anything is written and marked in the library with everything it writes; a note that cannot be saved is logged and the restore goes on.
#[expect(
    clippy::result_large_err,
    reason = "the engine refuses with what the kept copy was"
)]
pub(super) async fn restore<Kept>(
    library: &Library,
    data_folder: &Path,
    working: &Progress,
    (backup, making): (LibraryBackup, BackupMaking),
    keep: impl FnOnce(SafetyCopy) -> Kept,
) -> Result<Restored<Option<KeptBackup>>, RestoreRefused<Option<KeptBackup>, FailureKind>>
where
    Kept: Future<Output = Result<Option<KeptBackup>, FailureKind>>,
{
    let _noting = NOTING.lock().await;
    let marks = marks(library).await;
    let note = RestoreNote::of_restore(
        data_folder,
        marks,
        linked_folders(backup.folders().to_vec()),
    );
    save(data_folder, note.clone()).await;
    working.marked(note.mark);
    let mark = note.mark;
    let restored = library
        .restore_backup_keeping(
            backup.marked_as(RestoreId::from_bytes(mark)),
            making,
            |copy| async move {
                if let Some(left_out) = copy.history_left_out {
                    let left_out = HistoryLeftOut {
                        sessions: left_out.sessions,
                        kept_from_ms: left_out.kept_from_ms,
                    };
                    save(data_folder, note.leaving_out(Some(left_out))).await;
                }
                let kept = keep(copy).await;
                if kept.is_ok() {
                    working.reached(BackupStage::Restoring);
                }
                kept
            },
        )
        .await;
    if let Err(refused) = &restored
        && !matches!(refused, RestoreRefused::Failed(..))
    {
        forget(data_folder, mark).await;
    }
    restored
}

/// Restores a safety copy over the library, noted and marked as a restore is.
pub(super) async fn undo(
    library: &Library,
    data_folder: &Path,
    working: &Progress,
    safety_copy: LibraryBackup,
) -> Result<(), LibraryError> {
    let _noting = NOTING.lock().await;
    let (mark, earlier_mark) = marks(library).await;
    save(data_folder, RestoreNote::of_undo(mark, earlier_mark)).await;
    working.marked(mark);
    working.reached(BackupStage::Restoring);
    let undone = library
        .restore_backup(safety_copy.marked_as(RestoreId::from_bytes(mark)))
        .await;
    if undone.as_ref().is_err_and(LibraryError::is_book_open) {
        forget(data_folder, mark).await;
    }
    undone
}

/// What became of a restore or an Undo whose end nobody was told of before the app was closed.
#[derive(Debug)]
pub(super) enum Untold {
    Restored(Restored<Option<KeptBackup>>),
    Undone,
    /// Nothing changed, so the copies written for the restore undo nothing.
    RestoreNotFinished {
        unused_copies: Vec<KeptBackup>,
    },
    UndoNotFinished,
}

/// What this install's note and the library's own mark tell together; a missing or torn note, or a library neither knows, tells nothing.
pub(super) async fn untold(library: &Library, data_folder: &Path) -> Option<(RestoreMark, Untold)> {
    let note = RestoreNote::read(data_folder)?;
    let library_mark = match library.last_marked_restore().await {
        Ok(mark) => mark.map(|id| *id.as_bytes()),
        Err(error) => {
            tracing::warn!(error = %describe_error(&error), "read whether a restore finished");
            return None;
        }
    };
    let own_copies = note.own_copies(data_folder);
    let untold = match (note.ending(library_mark)?, note.replacing) {
        (
            NotedEnding::Replaced,
            Replacing::Restore {
                folders,
                history_left_out,
                ..
            },
        ) => Untold::Restored(Restored {
            kept: own_copies.into_iter().next_back(),
            folders: folders.into_iter().map(linked).collect(),
            history_left_out: history_left_out.map(|left_out| omnileaf_engine::HistoryLeftOut {
                sessions: left_out.sessions,
                kept_from_ms: left_out.kept_from_ms,
            }),
        }),
        (NotedEnding::Replaced, Replacing::Undo) => Untold::Undone,
        (NotedEnding::NothingChanged, Replacing::Restore { .. }) => Untold::RestoreNotFinished {
            unused_copies: own_copies,
        },
        (NotedEnding::NothingChanged, Replacing::Undo) => Untold::UndoNotFinished,
    };
    Some((note.mark, untold))
}

/// Removes the note of a restore whose end has been told.
pub(super) async fn forget(data_folder: &Path, mark: RestoreMark) {
    let folder = data_folder.to_owned();
    let removed =
        tauri::async_runtime::spawn_blocking(move || RestoreNote::remove(&folder, mark)).await;
    if !matches!(removed, Ok(Ok(()))) {
        tracing::warn!("remove the note of a restore that ended");
    }
}

async fn marks(library: &Library) -> (RestoreMark, Option<RestoreMark>) {
    let mark = new_mark();
    let earlier = library.last_marked_restore().await.unwrap_or_else(|error| {
        tracing::warn!(error = %describe_error(&error), "read the mark of the restore before");
        None
    });
    (mark, earlier.map(|id| *id.as_bytes()))
}

/// A mark no restore had before: a random one, or the moment itself should the system give none.
fn new_mark() -> RestoreMark {
    let mut mark = [0; 16];
    if getrandom::fill(&mut mark).is_err() {
        mark = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
            .to_be_bytes();
    }
    mark
}

async fn save(data_folder: &Path, note: RestoreNote) {
    let folder = data_folder.to_owned();
    let saved = tauri::async_runtime::spawn_blocking(move || note.save(&folder)).await;
    if !matches!(saved, Ok(Ok(()))) {
        tracing::warn!("note a restore before it begins");
    }
}

#[cfg(test)]
mod tests {
    use std::{fs, future::pending, path::Path};

    use omnileaf_backup_job::{
        BackupFolder, BackupRecord, HomeFolders, Making, PRIVATE_FOLDER, PathFolder,
        keep_before_restore,
    };
    use omnileaf_engine::SystemClock;
    use omnileaf_testkit::ScratchFolder;
    use tokio::sync::oneshot;

    use super::*;
    use crate::library_backup::work::{BackupSource, BackupWorkKind, BackupWorks, Working};

    struct OwnFolder(PathFolder);

    impl HomeFolders for OwnFolder {
        fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
            Box::new(PathFolder(self.0.0.clone()))
        }
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Killed {
        BeforeTheSafetyCopy,
        AfterTheSafetyCopy,
        AfterTheCommit,
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Copy {
        Kept,
        NotNeeded,
    }

    async fn open(data: &Path) -> Library {
        Library::open(data.to_owned(), SystemClock).await.unwrap()
    }

    fn making() -> BackupMaking {
        BackupMaking {
            app_version: "0.1.0".into(),
            device: "Test Phone".into(),
            made_at_ms: 100,
            utc_offset_minutes: 0,
            tells_counts: true,
        }
    }

    async fn exported(library: &Library) -> LibraryBackup {
        let written = library.export_backup(making(), Vec::new()).await.unwrap();
        LibraryBackup::parse(&written.out).unwrap()
    }

    fn keep_copy(data: &Path, bytes: &[u8], at_ms: i64) -> KeptBackup {
        keep_before_restore(
            data,
            &OwnFolder(PathFolder(data.join(PRIVATE_FOLDER))),
            &Making {
                app_version: "0.1.0".into(),
                device: "Test Phone".into(),
                now_ms: at_ms,
                utc_offset_minutes: 0,
            },
            &std::sync::Mutex::new(()),
            bytes,
        )
        .unwrap()
    }

    fn working() -> Working {
        let kind = BackupWorkKind::Restoring {
            source: BackupSource::File,
            previewed: None,
        };
        BackupWorks::default().begin(kind, BackupStage::KeepingCopy)
    }

    /// Runs a restore until it reaches the moment `killed` names, then drops it there as the app being closed would.
    async fn restore_killed(library: &Library, data: &Path, killed: Killed, copy: Copy) {
        let progress = working();
        let (reached, at_the_moment) = oneshot::channel();
        let restoring = restore(
            library,
            data,
            &progress,
            (exported(library).await, making()),
            |made| async move {
                let keeps = killed != Killed::BeforeTheSafetyCopy && copy == Copy::Kept;
                let kept = keeps.then(|| keep_copy(data, &made.bytes, 300));
                if killed != Killed::AfterTheCommit {
                    reached.send(()).unwrap();
                    pending::<()>().await;
                }
                Ok(kept)
            },
        );
        tokio::select! {
            restored = restoring => {
                restored.unwrap();
                assert_eq!(killed, Killed::AfterTheCommit);
            }
            Ok(()) = at_the_moment => {}
        }
    }

    fn recorded_copies(data: &Path) -> Vec<KeptBackup> {
        BackupRecord::read(data).before_restore
    }

    #[tokio::test]
    async fn a_restore_killed_before_its_commit_changed_nothing_and_names_only_its_own_copy() {
        for killed in [Killed::BeforeTheSafetyCopy, Killed::AfterTheSafetyCopy] {
            for copy in [Copy::Kept, Copy::NotNeeded] {
                let data = ScratchFolder::new("restore-killed-early");
                let library = open(data.path()).await;
                let earlier = keep_copy(data.path(), b"an earlier copy", 200);
                restore_killed(&library, data.path(), killed, copy).await;
                drop(library);

                let library = open(data.path()).await;
                let (_, told) = untold(&library, data.path()).await.unwrap();

                let Untold::RestoreNotFinished { unused_copies } = told else {
                    panic!("{killed:?} {copy:?}: {told:?}");
                };
                let own: Vec<_> = recorded_copies(data.path())
                    .into_iter()
                    .filter(|recorded| *recorded != earlier)
                    .collect();
                assert_eq!(unused_copies, own, "{killed:?} {copy:?}");
                let was_kept = killed == Killed::AfterTheSafetyCopy && copy == Copy::Kept;
                assert_eq!(unused_copies.len(), usize::from(was_kept));
            }
        }
    }

    #[tokio::test]
    async fn a_restore_killed_after_its_commit_happened_even_where_it_changed_no_contents() {
        for copy in [Copy::Kept, Copy::NotNeeded] {
            let data = ScratchFolder::new("restore-killed-late");
            let library = open(data.path()).await;
            restore_killed(&library, data.path(), Killed::AfterTheCommit, copy).await;
            drop(library);

            let library = open(data.path()).await;
            let (_, told) = untold(&library, data.path()).await.unwrap();

            let Untold::Restored(restored) = told else {
                panic!("{copy:?}: {told:?}");
            };
            assert_eq!(restored.kept, recorded_copies(data.path()).pop());
            assert_eq!(restored.kept.is_some(), copy == Copy::Kept);
        }
    }

    #[tokio::test]
    async fn a_second_restore_killed_early_is_not_taken_for_the_first() {
        let data = ScratchFolder::new("restore-killed-second");
        let library = open(data.path()).await;
        restore_killed(&library, data.path(), Killed::AfterTheCommit, Copy::Kept).await;
        let (first, _) = untold(&library, data.path()).await.unwrap();
        forget(data.path(), first).await;
        restore_killed(
            &library,
            data.path(),
            Killed::BeforeTheSafetyCopy,
            Copy::Kept,
        )
        .await;

        let (second, told) = untold(&library, data.path()).await.unwrap();

        assert_ne!(second, first);
        assert!(
            matches!(told, Untold::RestoreNotFinished { unused_copies } if unused_copies.is_empty())
        );
    }

    #[tokio::test]
    async fn an_undo_is_told_as_done_only_once_it_was_committed() {
        let data = ScratchFolder::new("undo-killed");
        let library = open(data.path()).await;
        let (mark, earlier) = marks(&library).await;
        save(data.path(), RestoreNote::of_undo(mark, earlier)).await;
        let (_, killed) = untold(&library, data.path()).await.unwrap();

        undo(&library, data.path(), &working(), exported(&library).await)
            .await
            .unwrap();
        let (_, committed) = untold(&library, data.path()).await.unwrap();

        assert!(matches!(killed, Untold::UndoNotFinished));
        assert!(matches!(committed, Untold::Undone));
    }

    #[tokio::test]
    async fn a_restore_refused_before_it_began_leaves_nothing_to_tell() {
        let data = ScratchFolder::new("restore-refused");
        let library = open(data.path()).await;
        let progress = working();

        let refused = restore(
            &library,
            data.path(),
            &progress,
            (exported(&library).await, making()),
            |_| async { Err(FailureKind::Unwritable) },
        )
        .await;

        assert!(matches!(refused, Err(RestoreRefused::NotKept(..))));
        assert!(untold(&library, data.path()).await.is_none());
    }

    #[tokio::test]
    async fn a_note_that_cannot_be_saved_never_stops_a_restore() {
        let data = ScratchFolder::new("restore-unnoted");
        let library = open(data.path()).await;
        let blocked = data.path().join("not-a-folder");
        fs::write(&blocked, b"").unwrap();
        let progress = working();

        let restored = restore(
            &library,
            &blocked,
            &progress,
            (exported(&library).await, making()),
            |_| async { Ok(None) },
        )
        .await;

        assert!(restored.is_ok());
        assert!(untold(&library, &blocked).await.is_none());
    }
}
