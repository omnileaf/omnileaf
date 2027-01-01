//! Restores that leave word of themselves: each marks the library in its own transaction and notes itself beside it first, so the next launch can tell whether one the app was killed in happened.

use std::{
    future::poll_fn,
    panic::{AssertUnwindSafe, catch_unwind},
    path::Path,
    pin::pin,
    task::Poll,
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
    own_files::off_the_runtime,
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
    older_day: Option<String>,
    keep: impl FnOnce(SafetyCopy) -> Kept,
) -> Result<Restored<Option<KeptBackup>>, RestoreRefused<Option<KeptBackup>, FailureKind>>
where
    Kept: Future<Output = Result<Option<KeptBackup>, FailureKind>>,
{
    let _noting = NOTING.lock().await;
    let marks = marks(library).await;
    let (folder, folders) = (
        data_folder.to_owned(),
        linked_folders(backup.folders().to_vec()),
    );
    let note = off_the_runtime(move || RestoreNote::of_restore(&folder, marks, folders))
        .await
        .from_older_day(older_day);
    save(data_folder, note.clone()).await;
    working.marked(note.mark);
    let mark = note.mark;
    let failed = note.clone().failed();
    let restored = library
        .restore_backup_keeping(
            backup.marked_as(RestoreId::from_bytes(mark)),
            making,
            |copy| async move {
                if copy.history_left_out.is_some() || copy.covers_left_out > 0 {
                    let history = copy.history_left_out.map(|left_out| HistoryLeftOut {
                        sessions: left_out.sessions,
                        kept_from_ms: left_out.kept_from_ms,
                    });
                    save(data_folder, note.leaving_out(history, copy.covers_left_out)).await;
                }
                let kept = keep(copy).await;
                if kept.is_ok() {
                    working.reached(BackupStage::Restoring);
                }
                kept
            },
        )
        .await;
    match &restored {
        Ok(_) => {}
        Err(RestoreRefused::Failed(..)) => save(data_folder, failed).await,
        Err(_) => forget(data_folder, mark).await,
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
    let note = RestoreNote::of_undo(mark, earlier_mark);
    save(data_folder, note.clone()).await;
    working.marked(mark);
    working.reached(BackupStage::Restoring);
    let undone = library
        .restore_backup(safety_copy.marked_as(RestoreId::from_bytes(mark)))
        .await;
    match &undone {
        Ok(()) => {}
        Err(error) if error.is_book_open() => forget(data_folder, mark).await,
        Err(_) => save(data_folder, note.failed()).await,
    }
    undone
}

/// Runs a whole restore or Undo and answers as it does. Should any part of it panic, answers instead what the library's own mark tells became of it, since a panic after the commit leaves the library replaced, or nothing when neither the mark nor the note can tell; one that changed nothing has failed, for the person who asked for it is still there to be told.
#[expect(
    clippy::result_large_err,
    reason = "the command that hears it settles it at once"
)]
pub(super) async fn run<Answer>(
    library: &Library,
    data_folder: &Path,
    working: &Progress,
    body: impl Future<Output = Answer>,
) -> Result<Answer, Option<Untold>> {
    if let Some(answer) = caught(body).await {
        return Ok(answer);
    }
    tracing::error!("a restore or its undo panicked");
    let Some(mark) = working.mark() else {
        return Err(Some(Untold::RestoreFailed {
            unused_copies: Vec::new(),
        }));
    };
    let _noting = NOTING.lock().await;
    let told = untold(library, data_folder).await;
    Err(told.and_then(|(noted, untold)| (noted == mark).then(|| untold.or_failed())))
}

/// Polls `body` to its answer, or to nothing once it panics, after which it is never polled again.
async fn caught<Answer>(body: impl Future<Output = Answer>) -> Option<Answer> {
    let mut body = pin!(body);
    poll_fn(
        |context| match catch_unwind(AssertUnwindSafe(|| body.as_mut().poll(context))) {
            Ok(polled) => polled.map(Some),
            Err(_) => Poll::Ready(None),
        },
    )
    .await
}

/// What became of a restore or an Undo whose end nobody was told of before the app was closed.
#[derive(Debug)]
pub(super) enum Untold {
    /// Restored, with the day of the backup when newer ones could not be read.
    Restored {
        restored: Restored<Option<KeptBackup>>,
        older_day: Option<String>,
    },
    Undone,
    /// Nothing changed, so the copies written for the restore undo nothing.
    RestoreNotFinished {
        unused_copies: Vec<KeptBackup>,
    },
    UndoNotFinished,
    /// The restore ended as failed, which changed nothing.
    RestoreFailed {
        unused_copies: Vec<KeptBackup>,
    },
    UndoFailed,
}

impl Untold {
    /// What stopped before its end and changed nothing, as failed.
    fn or_failed(self) -> Self {
        match self {
            Self::RestoreNotFinished { unused_copies } => Self::RestoreFailed { unused_copies },
            Self::UndoNotFinished => Self::UndoFailed,
            told => told,
        }
    }
}

/// What this install's note and the library's own mark tell together; a missing or torn note, or a library neither knows, tells nothing.
pub(super) async fn untold(library: &Library, data_folder: &Path) -> Option<(RestoreMark, Untold)> {
    let folder = data_folder.to_owned();
    let note = off_the_runtime(move || RestoreNote::read(&folder)).await?;
    let library_mark = match library.last_marked_restore().await {
        Ok(mark) => mark.map(|id| *id.as_bytes()),
        Err(error) => {
            tracing::warn!(error = %describe_error(&error), "read whether a restore finished");
            return None;
        }
    };
    let (folder, noted) = (data_folder.to_owned(), note.clone());
    let (own_copies, begun_copies) =
        off_the_runtime(move || (noted.own_copies(&folder), noted.begun_copies(&folder))).await;
    let unused_copies = || [own_copies.clone(), begun_copies.clone()].concat();
    let untold = match (note.ending(library_mark)?, note.replacing.clone()) {
        (
            NotedEnding::Replaced,
            Replacing::Restore {
                folders,
                history_left_out,
                covers_left_out,
                older_day,
                ..
            },
        ) => Untold::Restored {
            restored: Restored {
                kept: own_copies.into_iter().next_back(),
                folders: folders.into_iter().map(linked).collect(),
                history_left_out: history_left_out.map(|left_out| {
                    omnileaf_engine::HistoryLeftOut {
                        sessions: left_out.sessions,
                        kept_from_ms: left_out.kept_from_ms,
                    }
                }),
                covers_left_out,
            },
            older_day,
        },
        (NotedEnding::Replaced, Replacing::Undo) => Untold::Undone,
        (NotedEnding::NothingChanged, Replacing::Restore { .. }) if note.has_failed => {
            Untold::RestoreFailed {
                unused_copies: unused_copies(),
            }
        }
        (NotedEnding::NothingChanged, Replacing::Restore { .. }) => Untold::RestoreNotFinished {
            unused_copies: unused_copies(),
        },
        (NotedEnding::NothingChanged, Replacing::Undo) if note.has_failed => Untold::UndoFailed,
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
    use std::{fs, future::pending, path::Path, time::Duration};

    use omnileaf_backup_job::{
        BackupFolder, BackupRecord, HomeFolders, Making, PRIVATE_FOLDER, PathFolder,
        keep_before_restore,
    };
    use omnileaf_engine::SystemClock;
    use omnileaf_testkit::ScratchFolder;
    use tokio::sync::oneshot;

    use super::*;
    use crate::library_backup::work::{BackupSource, BackupWorkKind, BackupWorks, Working};

    /// Long enough for a busy machine to let every other test in the program have its turn at `NOTING` first.
    const LONGEST_NOTING: Duration = Duration::from_secs(60);

    struct OwnFolder(PathFolder);

    impl HomeFolders for OwnFolder {
        fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
            Box::new(PathFolder(self.0.0.clone()))
        }

        fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
            self.backups_in(tree)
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
            Some("2026-12-20".to_owned()),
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

            let Untold::Restored {
                restored,
                older_day,
            } = told
            else {
                panic!("{copy:?}: {told:?}");
            };
            assert_eq!(older_day.as_deref(), Some("2026-12-20"));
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
            None,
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
            None,
            |_| async { Ok(None) },
        )
        .await;

        assert!(restored.is_ok());
        assert!(untold(&library, &blocked).await.is_none());
    }

    /// A restore's own steps, up to the moment `killed` names, where the command that runs it panics.
    async fn restore_panicking(
        library: &Library,
        data: &Path,
        progress: &Progress,
        killed: Killed,
    ) {
        let restored = restore(
            library,
            data,
            progress,
            (exported(library).await, making()),
            None,
            |made| async move {
                assert_ne!(killed, Killed::BeforeTheSafetyCopy, "the command panics");
                let kept = keep_copy(data, &made.bytes, 300);
                assert_ne!(killed, Killed::AfterTheSafetyCopy, "the command panics");
                Ok(Some(kept))
            },
        )
        .await;
        assert!(restored.is_ok());
        panic!("the command panics once the restore has committed");
    }

    #[tokio::test]
    async fn a_restore_whose_command_panics_after_its_commit_is_told_as_restored() {
        let data = ScratchFolder::new("restore-panics-late");
        let library = open(data.path()).await;
        let progress = working();
        let body = restore_panicking(&library, data.path(), &progress, Killed::AfterTheCommit);

        let stopped = run(&library, data.path(), &progress, Box::pin(body)).await;

        let Err(Some(Untold::Restored { restored, .. })) = stopped else {
            panic!("{stopped:?}");
        };
        assert!(restored.kept.is_some());
        assert_eq!(restored.kept, recorded_copies(data.path()).pop());
    }

    #[tokio::test]
    async fn a_restore_whose_command_panics_before_its_commit_failed_and_names_the_copy_it_leaves()
    {
        for killed in [Killed::BeforeTheSafetyCopy, Killed::AfterTheSafetyCopy] {
            let data = ScratchFolder::new("restore-panics-early");
            let library = open(data.path()).await;
            let progress = working();
            let body = restore_panicking(&library, data.path(), &progress, killed);

            let stopped = tokio::time::timeout(LONGEST_NOTING, async {
                let stopped = run(&library, data.path(), &progress, Box::pin(body)).await;
                drop(NOTING.lock().await);
                stopped
            })
            .await
            .expect("the panic left the noting lock held");

            let Err(Some(Untold::RestoreFailed { unused_copies })) = stopped else {
                panic!("{killed:?}: {stopped:?}");
            };
            assert_eq!(unused_copies, recorded_copies(data.path()));
        }
    }

    #[tokio::test]
    async fn an_undo_whose_command_panics_is_told_as_undone_only_after_its_commit() {
        let data = ScratchFolder::new("undo-panics");
        let library = open(data.path()).await;
        let copy = exported(&library).await;
        let early = working();
        let before = run(&library, data.path(), &early, async {
            panic!("the command panics before anything is noted")
        });
        let before: Result<(), _> = before.await;
        let late = working();
        let undoing = Box::pin(async {
            undo(&library, data.path(), &late, copy).await.unwrap();
            panic!("the command panics once the Undo has committed")
        });
        let after: Result<(), _> = run(&library, data.path(), &late, undoing).await;
        let noted = working();
        let (mark, earlier) = marks(&library).await;
        let stopping = async {
            save(data.path(), RestoreNote::of_undo(mark, earlier)).await;
            noted.marked(mark);
            panic!("the command panics once the Undo is noted")
        };
        let stopped: Result<(), _> = run(&library, data.path(), &noted, stopping).await;

        assert!(matches!(
            before,
            Err(Some(Untold::RestoreFailed { unused_copies })) if unused_copies.is_empty()
        ));
        assert!(matches!(after, Err(Some(Untold::Undone))));
        assert!(matches!(stopped, Err(Some(Untold::UndoFailed))));
    }

    #[tokio::test]
    async fn a_command_that_panics_is_never_told_with_the_note_of_another_restore() {
        let data = ScratchFolder::new("restore-panics-unnoted");
        let library = open(data.path()).await;
        restore_killed(&library, data.path(), Killed::AfterTheCommit, Copy::Kept).await;
        let progress = working();
        progress.marked([9; 16]);

        let stopped: Result<(), _> = run(&library, data.path(), &progress, async {
            panic!("the command panics with its own note not saved")
        })
        .await;

        assert!(matches!(stopped, Err(None)));
    }

    #[tokio::test]
    async fn a_command_that_answers_is_answered_as_it_does() {
        let data = ScratchFolder::new("restore-answers");
        let library = open(data.path()).await;

        let answer = run(&library, data.path(), &working(), async { "its own" }).await;

        assert!(matches!(answer, Ok("its own")));
    }

    /// Makes every restore of the library in `data` fail in its transaction.
    fn refuse_restores(data: &Path) {
        rusqlite::Connection::open(data.join("library.sqlite"))
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER refuse_restore BEFORE INSERT ON sync_register
                    BEGIN SELECT RAISE(ABORT, 'restore refused'); END",
            )
            .unwrap();
    }

    #[tokio::test]
    async fn a_restore_that_failed_with_nobody_told_is_told_as_failed_at_the_next_launch() {
        let data = ScratchFolder::new("restore-failed-untold");
        let library = open(data.path()).await;
        refuse_restores(data.path());

        let failed = restore(
            &library,
            data.path(),
            &working(),
            (exported(&library).await, making()),
            None,
            |made| {
                let kept = keep_copy(data.path(), &made.bytes, 400);
                async move { Ok(Some(kept)) }
            },
        )
        .await;
        let (_, told) = untold(&library, data.path()).await.unwrap();
        let undone = undo(&library, data.path(), &working(), exported(&library).await).await;
        let (_, undo_told) = untold(&library, data.path()).await.unwrap();

        assert!(matches!(failed, Err(RestoreRefused::Failed(..))));
        let Untold::RestoreFailed { unused_copies } = told else {
            panic!("{told:?}");
        };
        assert_eq!(unused_copies, recorded_copies(data.path()));
        assert!(undone.is_err());
        assert!(matches!(undo_told, Untold::UndoFailed), "{undo_told:?}");
    }

    #[cfg(target_os = "linux")]
    mod while_storage_answers_late {
        use super::{
            super::super::held_file::{HeldFile, OneWorker},
            *,
        };

        const RECORD: &str = "automatic-backup-record.json";
        const NOTE: &str = "restore-note.json";

        #[test]
        fn a_restore_keeps_nothing_else_waiting() {
            let data = ScratchFolder::new("restore-held");
            let folder = data.path().to_owned();
            let worker = OneWorker::new();
            let (library, backup) = worker.block_on(async {
                let library = open(&folder).await;
                let backup = exported(&library).await;
                (library, backup)
            });
            let record = HeldFile::at(folder.join(RECORD));

            let restored = worker.run(async move {
                let progress = working();
                let keep = |_| async { Ok(None) };
                restore(&library, &folder, &progress, (backup, making()), None, keep)
                    .await
                    .is_ok()
            });
            let reader = record.until_read();
            let is_free = worker.is_free();
            reader.answer(b"{}");

            assert!(is_free);
            assert_eq!(restored.wait(), Some(true));
        }

        #[test]
        fn finding_how_a_restore_ended_keeps_nothing_else_waiting() {
            for name in [NOTE, RECORD] {
                let data = ScratchFolder::new("restore-untold-held");
                let folder = data.path().to_owned();
                let worker = OneWorker::new();
                let library = worker.block_on(async {
                    let library = open(&folder).await;
                    restore_killed(&library, &folder, Killed::AfterTheCommit, Copy::Kept).await;
                    library
                });
                let bytes = fs::read(folder.join(name)).unwrap();
                fs::remove_file(folder.join(name)).unwrap();
                let held = HeldFile::at(folder.join(name));

                let told = worker.run(async move { untold(&library, &folder).await });
                let reader = held.until_read();
                let is_free = worker.is_free();
                reader.answer(&bytes);

                assert!(is_free, "{name}");
                let (_, told) = told.wait().unwrap().unwrap();
                assert!(matches!(told, Untold::Restored { .. }), "{name}: {told:?}");
            }
        }
    }
}
