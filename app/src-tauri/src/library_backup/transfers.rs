use std::{
    collections::HashSet,
    fs,
    future::poll_fn,
    io,
    path::{Path, PathBuf},
    pin::pin,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    task::Poll,
};

use super::{
    own_files::off_the_runtime,
    work::{BackupStage, Progress},
};

/// The files copied into the app's cache for one step of backup work each, and which of them are still in use.
#[derive(Clone, Default)]
pub(crate) struct Transfers {
    in_use: Arc<Mutex<HashSet<PathBuf>>>,
}

/// A file copied into the app's cache for one step, deleted when dropped.
pub(crate) struct Staged {
    path: PathBuf,
    transfers: Transfers,
}

impl Transfers {
    /// Names a file for one step to write, in use until the returned guard is dropped.
    pub(crate) fn stage(&self, folder: &Path, name: &str) -> io::Result<Staged> {
        fs::create_dir_all(folder)?;
        let path = folder.join(name);
        self.in_use().insert(path.clone());
        Ok(Staged {
            path,
            transfers: self.clone(),
        })
    }

    /// Deletes what a step that never ended left in `folder`, as the app was closed during it, and no file still in use.
    pub(crate) fn sweep(&self, folder: &Path) {
        let Ok(files) = fs::read_dir(folder) else {
            return;
        };
        for file in files.flatten() {
            let path = file.path();
            if !self.in_use().contains(&path) {
                drop(fs::remove_file(path));
            }
        }
    }

    fn in_use(&self) -> MutexGuard<'_, HashSet<PathBuf>> {
        self.in_use.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Staged {
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    #[cfg_attr(
        not(any(target_os = "android", target_os = "linux")),
        expect(
            dead_code,
            reason = "used on Android, and tested where a file can be held open"
        )
    )]
    pub(crate) async fn written(self, bytes: Vec<u8>) -> io::Result<Self> {
        off_the_runtime(move || fs::write(&self.path, bytes).map(|()| self)).await
    }
}

/// Waits for the copy into `staged` and moves its work on to being checked, whatever the copy answered, unless the work was cancelled first; `stop` is then asked to end the copy, and until the copy answers the file stays in use, so nothing it still writes outlasts it.
pub(crate) async fn unless_cancelled<Reply, Stopping>(
    staged: Staged,
    progress: &Progress,
    copying: impl Future<Output = Reply> + Send + 'static,
    stop: impl FnOnce() -> Stopping,
) -> Option<(Reply, Staged)>
where
    Reply: Send + 'static,
    Stopping: Future<Output = ()> + Send + 'static,
{
    let mut copying = Box::pin(copying);
    let mut ended = pin!(progress.ended());
    let answered = poll_fn(|context| match copying.as_mut().poll(context) {
        Poll::Ready(reply) => Poll::Ready(Some(reply)),
        Poll::Pending => ended.as_mut().poll(context).map(|()| None),
    })
    .await;
    if let Some(reply) = answered {
        return progress
            .reached(BackupStage::Checking)
            .then_some((reply, staged));
    }
    let stopping = stop();
    tokio::spawn(async move {
        stopping.await;
        copying.await;
        drop(staged);
    });
    None
}

/// Has `read` read the file in `staged`, asking it to stop once the work is cancelled; the file of a cancelled one goes and nothing read is handed over, and once one was read a cancel is refused.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android reads a backup so far")
)]
pub(crate) async fn read_unless_cancelled<Read: Send + 'static>(
    staged: Staged,
    progress: &Progress,
    read: impl FnOnce(&Staged, &dyn Fn() -> bool) -> Read + Send + 'static,
) -> Result<Option<(Read, Staged)>, tokio::task::JoinError> {
    let reading = progress.clone();
    let read = tokio::task::spawn_blocking(move || {
        let read = read(&staged, &|| reading.is_cancelled());
        (read, staged)
    })
    .await?;
    Ok(progress.was_read().then_some(read))
}

/// Copies `file`, which is the app's own, into `staged` unless the work is cancelled, answering whether it was copied whole.
#[cfg_attr(
    not(any(target_os = "android", target_os = "linux")),
    expect(
        dead_code,
        reason = "used on Android, and tested where a file can be held open"
    )
)]
pub(crate) async fn copy_of(
    file: PathBuf,
    staged: Staged,
    progress: &Progress,
) -> Option<(bool, Staged)> {
    let path = staged.path().to_owned();
    let copying = off_the_runtime(move || fs::copy(file, path).is_ok());
    unless_cancelled(staged, progress, copying, || async {}).await
}

impl Drop for Staged {
    fn drop(&mut self) {
        drop(fs::remove_file(&self.path));
        self.transfers.in_use().remove(&self.path);
    }
}

#[cfg(test)]
mod tests {
    use std::{
        cell::Cell,
        future::{pending, ready},
        time::Duration,
    };

    use omnileaf_engine::{BackupRefusal, LibraryBackup};
    use omnileaf_testkit::ScratchFolder;
    use tokio::sync::{mpsc, oneshot};

    use super::{
        super::work::{BackupSource, BackupWorkKind, BackupWorks, Working},
        *,
    };

    fn fetch(works: &BackupWorks) -> (Working, u32) {
        let source = BackupSource::File;
        let working = works.begin(
            BackupWorkKind::GettingFile { source },
            BackupStage::GettingFile,
        );
        let id = works.current().works.last().unwrap().id;
        (working, id)
    }

    async fn until(is_so: impl Fn() -> bool) {
        while !is_so() {
            tokio::time::sleep(Duration::from_millis(1)).await;
        }
    }

    #[tokio::test]
    async fn a_file_that_arrives_is_handed_over_and_kept() {
        let folder = ScratchFolder::new("backup-transfers-arrives");
        let works = BackupWorks::default();
        let (fetching, _) = fetch(&works);
        let staged = Transfers::default()
            .stage(folder.path(), "fetched")
            .unwrap();
        fs::write(staged.path(), "whole").unwrap();

        let arrived = unless_cancelled(staged, &fetching, ready("copied"), || async {
            panic!("nothing is to be stopped")
        })
        .await;

        let (reply, staged) = arrived.unwrap();
        assert_eq!(reply, "copied");
        assert_eq!(fs::read_to_string(staged.path()).unwrap(), "whole");
    }

    #[tokio::test]
    async fn a_cancel_answers_at_once_and_the_file_goes_once_the_copy_answers_late() {
        let folder = ScratchFolder::new("backup-transfers-late");
        let works = BackupWorks::default();
        let (fetching, id) = fetch(&works);
        let transfers = Transfers::default();
        let staged = transfers.stage(folder.path(), "fetched").unwrap();
        let other = transfers.stage(folder.path(), "other").unwrap();
        fs::write(other.path(), "another fetch").unwrap();
        let path = staged.path().to_owned();
        let (answer, answered) = oneshot::channel::<()>();
        let (stopped, stops) = oneshot::channel();

        assert!(works.cancel(id));
        let cancelled = unless_cancelled(staged, &fetching, answered, || async {
            stopped.send(()).unwrap();
        })
        .await;
        stops.await.unwrap();
        fs::write(&path, "written late").unwrap();
        transfers.sweep(folder.path());
        let is_in_use = path.exists();
        answer.send(()).unwrap();
        until(|| !path.exists()).await;

        assert!(cancelled.is_none());
        assert!(is_in_use);
        assert_eq!(fs::read_to_string(other.path()).unwrap(), "another fetch");
    }

    #[tokio::test]
    async fn a_copy_that_answers_as_it_is_cancelled_leaves_no_file() {
        let folder = ScratchFolder::new("backup-transfers-crossing");
        let works = BackupWorks::default();
        let (fetching, id) = fetch(&works);
        let staged = Transfers::default()
            .stage(folder.path(), "fetched")
            .unwrap();
        fs::write(staged.path(), "whole").unwrap();
        let path = staged.path().to_owned();

        assert!(works.cancel(id));
        let crossed = unless_cancelled(staged, &fetching, ready("copied"), || async {}).await;

        assert!(crossed.is_none());
        until(|| !path.exists()).await;
    }

    #[tokio::test]
    async fn an_answer_that_comes_after_an_accepted_cancel_is_heard_by_nobody_whatever_it_is() {
        for answer in [Ok("copied"), Ok("too large"), Ok("failed"), Err("broke")] {
            let folder = ScratchFolder::new("backup-transfers-last-byte");
            let works = BackupWorks::default();
            let (fetching, id) = fetch(&works);
            let staged = Transfers::default()
                .stage(folder.path(), "fetched")
                .unwrap();
            fs::write(staged.path(), "whole").unwrap();
            let path = staged.path().to_owned();
            let cancelling = works.clone();
            let copying = async move {
                assert!(cancelling.cancel(id));
                answer
            };

            let arrived = unless_cancelled(staged, &fetching, copying, || async {}).await;

            assert!(arrived.is_none(), "{answer:?} was handed over");
            assert!(!path.exists());
        }
    }

    #[tokio::test]
    async fn once_the_copy_answered_a_cancel_still_ends_the_work_whatever_it_answered() {
        for answer in ["copied", "too large", "failed"] {
            let folder = ScratchFolder::new("backup-transfers-answered");
            let works = BackupWorks::default();
            let (fetching, id) = fetch(&works);
            let staged = Transfers::default()
                .stage(folder.path(), "fetched")
                .unwrap();

            let arrived = unless_cancelled(staged, &fetching, ready(answer), || async {}).await;
            let is_cancelled = works.cancel(id);

            assert_eq!(arrived.map(|(reply, _)| reply), Some(answer));
            assert!(is_cancelled, "{answer} could not be cancelled");
        }
    }

    /// A fetch whose file, a backup with covers, arrived and is about to be checked.
    fn arrived(folder: &ScratchFolder, works: &BackupWorks) -> (Working, u32, Staged) {
        let (fetching, id) = fetch(works);
        fetching.reached(BackupStage::Checking);
        let staged = Transfers::default()
            .stage(folder.path(), "fetched")
            .unwrap();
        let backup = include_bytes!(
            "../../../../crates/omnileaf-db/tests/fixtures/library-backup-v4.omnileaf-backup"
        );
        fs::write(staged.path(), backup).unwrap();
        (fetching, id, staged)
    }

    fn read_backup(
        staged: &Staged,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<LibraryBackup, Option<BackupRefusal>> {
        let file = fs::File::open(staged.path()).unwrap();
        LibraryBackup::read_unless(file, None, is_stopped).map_err(|error| error.backup_refusal())
    }

    #[tokio::test]
    async fn a_cancel_while_the_file_is_read_stops_it_at_the_next_record() {
        let folder = ScratchFolder::new("backup-transfers-stops");
        let works = BackupWorks::default();
        let (fetching, id, staged) = arrived(&folder, &works);
        let path = staged.path().to_owned();
        let cancelling = works.clone();
        let (tell, told) = oneshot::channel();

        let read = read_unless_cancelled(staged, &fetching, move |staged, is_stopped| {
            let asked = Cell::new(0);
            let backup = read_backup(staged, &|| {
                asked.set(asked.get() + 1);
                if asked.get() == 3 {
                    assert!(cancelling.cancel(id));
                }
                is_stopped()
            });
            tell.send((asked.get(), backup.err())).unwrap();
        })
        .await
        .unwrap();

        assert!(read.is_none());
        assert_eq!(told.await.unwrap(), (3, Some(Some(BackupRefusal::Stopped))));
        assert!(!path.exists());
        assert!(works.current().works.is_empty());
    }

    #[tokio::test]
    async fn a_cancel_as_the_last_of_the_file_is_read_hands_over_nothing() {
        let folder = ScratchFolder::new("backup-transfers-last-record");
        let works = BackupWorks::default();
        let (fetching, id, staged) = arrived(&folder, &works);
        let path = staged.path().to_owned();
        let cancelling = works.clone();

        let read = read_unless_cancelled(staged, &fetching, move |staged, is_stopped| {
            let backup = read_backup(staged, is_stopped);
            assert!(cancelling.cancel(id));
            backup.is_ok()
        })
        .await
        .unwrap();

        assert!(read.is_none());
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn a_file_read_whole_is_handed_over_and_a_cancel_after_it_is_refused() {
        let folder = ScratchFolder::new("backup-transfers-read");
        let works = BackupWorks::default();
        let (fetching, id, staged) = arrived(&folder, &works);

        let read = read_unless_cancelled(staged, &fetching, read_backup)
            .await
            .unwrap();
        let is_cancelled = works.cancel(id);

        let (backup, staged) = read.unwrap();
        assert!(backup.unwrap().preview().books > 0);
        assert!(staged.path().exists());
        assert!(!is_cancelled);
        assert_eq!(works.current().works.len(), 1);
    }

    #[tokio::test]
    async fn the_copy_is_asked_for_before_it_is_stopped() {
        let folder = ScratchFolder::new("backup-transfers-order");
        let works = BackupWorks::default();
        let (fetching, id) = fetch(&works);
        let staged = Transfers::default()
            .stage(folder.path(), "fetched")
            .unwrap();
        let (asked, mut order) = mpsc::unbounded_channel();
        let stopped = asked.clone();

        works.cancel(id);
        let copying = async move {
            asked.send("asked").unwrap();
            pending::<()>().await;
        };
        let cancelled = unless_cancelled(staged, &fetching, copying, || async move {
            stopped.send("stopped").unwrap();
        })
        .await;

        assert!(cancelled.is_none());
        assert_eq!(order.recv().await, Some("asked"));
        assert_eq!(order.recv().await, Some("stopped"));
    }

    #[test]
    fn sweeping_spares_the_files_in_use_and_deletes_the_rest() {
        let folder = ScratchFolder::new("backup-transfers-sweep");
        let transfers = Transfers::default();
        let in_use = transfers.stage(folder.path(), "in-use").unwrap();
        fs::write(in_use.path(), "being read").unwrap();
        let not_written_yet = transfers.stage(folder.path(), "soon").unwrap();
        let left_behind = folder.path().join("left-behind");
        fs::write(&left_behind, "from a run that was killed").unwrap();

        transfers.sweep(folder.path());
        fs::write(not_written_yet.path(), "arrived").unwrap();

        assert_eq!(fs::read_to_string(in_use.path()).unwrap(), "being read");
        assert!(not_written_yet.path().exists());
        assert!(!left_behind.exists());
    }

    #[test]
    fn a_file_goes_with_the_step_that_used_it() {
        let folder = ScratchFolder::new("backup-transfers-drop");
        let transfers = Transfers::default();
        let staged = transfers.stage(folder.path(), "step").unwrap();
        fs::write(staged.path(), "one step").unwrap();
        let path = staged.path().to_owned();

        drop(staged);
        fs::write(&path, "written late").unwrap();
        transfers.sweep(folder.path());

        assert!(!path.exists());
    }

    #[test]
    fn sweeping_a_folder_that_is_not_there_does_nothing() {
        let folder = ScratchFolder::new("backup-transfers-none");

        Transfers::default().sweep(&folder.path().join("missing"));

        assert!(folder.path().exists());
    }
}

#[cfg(test)]
#[cfg(target_os = "linux")]
mod held_tests {
    use omnileaf_testkit::ScratchFolder;

    use super::{
        super::{
            held_file::{HeldFile, OneWorker},
            work::{BackupSource, BackupWorkKind, BackupWorks},
        },
        *,
    };

    const MORE_THAN_A_PIPE_TAKES: usize = 1024 * 1024;

    #[test]
    fn writing_a_file_keeps_nothing_else_waiting() {
        let folder = ScratchFolder::new("backup-transfers-written");
        let staged = Transfers::default().stage(folder.path(), "copy").unwrap();
        let held = HeldFile::at(staged.path().to_owned());
        let worker = OneWorker::new();

        let written = worker.run(staged.written(vec![7; MORE_THAN_A_PIPE_TAKES]));
        let writer = held.until_written();
        let is_free = worker.is_free();
        let bytes = writer.take_all();

        assert!(is_free);
        assert_eq!(bytes, MORE_THAN_A_PIPE_TAKES);
        assert!(written.wait().unwrap().is_ok());
    }

    #[test]
    fn a_cancel_ends_the_copy_of_the_app_s_own_file_while_storage_still_takes_it() {
        let folder = ScratchFolder::new("backup-transfers-own-cancelled");
        let own = folder.path().join("own");
        fs::write(&own, vec![7; MORE_THAN_A_PIPE_TAKES]).unwrap();
        let staged = Transfers::default()
            .stage(folder.path(), "fetched")
            .unwrap();
        let path = staged.path().to_owned();
        let held = HeldFile::at(path.clone());
        let works = BackupWorks::default();
        let source = BackupSource::File;
        let fetching = works.begin(
            BackupWorkKind::GettingFile { source },
            BackupStage::GettingFile,
        );
        let id = works.current().works.last().unwrap().id;
        let worker = OneWorker::new();

        let copied = worker.run(async move { copy_of(own, staged, &fetching).await.is_some() });
        let writer = held.until_written();
        let is_free = worker.is_free();
        let is_cancelled = works.cancel(id);
        let was_copied = copied.wait();
        writer.take_all();

        assert!(is_free);
        assert!(is_cancelled);
        assert_eq!(was_copied, Some(false));
        assert!(omnileaf_testkit::wait_until(
            omnileaf_testkit::GENEROUS_WAIT,
            || !path.exists()
        ));
    }
}
