use std::cell::RefCell;

use super::*;

/// Renames by copying, slower than the run waits: the partial can be deleted meanwhile, and the copy arrives under its name later.
pub(super) struct CopiedLate {
    inner: ProviderFolder,
    is_slow: Cell<bool>,
    on_its_way: RefCell<Option<(String, Vec<u8>)>>,
}

impl CopiedLate {
    pub(super) fn new(folder: PathBuf) -> Self {
        Self {
            inner: ProviderFolder(folder),
            is_slow: Cell::new(true),
            on_its_way: RefCell::new(None),
        }
    }

    pub(super) fn arrive(&self) -> String {
        let (name, bytes) = self.on_its_way.take().unwrap();
        fs::write(self.inner.0.join(&name), bytes).unwrap();
        self.is_slow.set(false);
        name
    }
}

impl BackupFolder for CopiedLate {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        if !self.is_slow.get() {
            return self.inner.rename(from, to);
        }
        let bytes = self.inner.read(from, u64::MAX)?;
        *self.on_its_way.borrow_mut() = Some((to.to_owned(), bytes));
        Err(io::Error::other("the provider took too long"))
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_backup_named_after_its_partial_was_deleted_joins_the_record_on_the_next_run() {
    let (library, scratch) = keeping_three("job-copied-late").await;
    let path = scratch.path().join("Backups");
    let folder = CopiedLate::new(path.clone());

    let slow = run_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let arrived = folder.arrive();
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(slow, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(names_in(&path), std::slice::from_ref(&arrived));
    assert_eq!(
        recorded_in(&library, BackupPlace::HomeBackups),
        [(arrived, FIRST_RUN_MS)]
    );
    assert!(library.private_names().is_empty());
    assert!(library.record().unfinished.is_empty());
}

#[tokio::test]
async fn a_backup_named_late_while_moving_out_is_found_though_that_run_wrote_another() {
    let (library, scratch) = keeping_three("job-moved-late").await;
    let path = scratch.path().join("Backups");
    let folder = CopiedLate::new(path.clone());
    let inside = kept_inside(&library, 0, 1).await;

    library.link_folder("One more").await;
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);
    let arrived = folder.arrive();
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * DAY_MS);

    let kept = names_in(&path);
    assert_eq!(kept.len(), 2, "{kept:?}");
    assert!(kept.contains(&arrived), "{kept:?}");
    assert!(kept.contains(&inside[0]), "{kept:?}");
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.into_iter().map(|(name, _)| name).eq(kept));
    assert!(library.record().unfinished.is_empty());
}

/// Another device writes its own file under the partial's name between this run's listing and its write.
struct TakenBeforeTheWrite(ProviderFolder);

const ANOTHER_DEVICES: &[u8] = b"another device's backup under way";

impl BackupFolder for TakenBeforeTheWrite {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.0.files()
    }

    fn put(&self, name: &str, _bytes: &[u8]) -> io::Result<()> {
        self.0.put(name, ANOTHER_DEVICES)?;
        Err(io::ErrorKind::AlreadyExists.into())
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.0.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.0.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.0.delete(name)
    }
}

#[tokio::test]
async fn a_partial_another_device_wrote_under_the_same_name_is_never_deleted() {
    let (library, scratch) = keeping_three("job-taken-partial").await;
    let path = scratch.path().join("Backups");
    let folder = TakenBeforeTheWrite(ProviderFolder(path.clone()));

    let run = run_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let left = names_in(&path);
    run_at(&library, &Fixed(&folder.0), FIRST_RUN_MS + DAY_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    let [partial] = left.try_into().unwrap();
    assert_eq!(fs::read(path.join(&partial)).unwrap(), ANOTHER_DEVICES);
    assert!(library.record().unfinished.is_empty());
}

#[tokio::test]
async fn a_backup_moved_out_leaves_the_file_that_has_its_name_there_and_takes_the_next() {
    let (library, scratch) = keeping_three("job-moved-to-a-taken-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 1).await;
    fs::create_dir_all(&home.folder).unwrap();
    fs::write(home.folder.join(&inside[0]), SAVED_BY_HAND).unwrap();

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    let next = inside[0].replace(".omnileaf-backup", "-2.omnileaf-backup");
    assert_eq!(
        fs::read(home.folder.join(&inside[0])).unwrap(),
        SAVED_BY_HAND
    );
    assert!(reads_back(&home.folder.join(&next)));
    assert_eq!(home.names().len(), 2);
    assert_eq!(
        recorded_in(&library, BackupPlace::HomeBackups),
        [(next, FIRST_RUN_MS)]
    );
    assert!(library.private_names().is_empty());
}

const SAVED_BY_HAND: &[u8] = b"a copy saved by hand";

/// Reads one file once, then fails to read it the next time, as a provider that goes offline between the two.
struct GoneAfterOneRead {
    inner: ProviderFolder,
    name: String,
    reads: Cell<usize>,
}

impl BackupFolder for GoneAfterOneRead {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        if name == self.name {
            self.reads.set(self.reads.get() + 1);
            if self.reads.get() == 2 {
                return Err(io::Error::other("the provider is offline"));
            }
        }
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_cut_file_that_cannot_be_read_again_waits_for_a_later_run() {
    let (library, scratch) = keeping_three("job-cut-unread").await;
    let path = scratch.path().join("Backups");
    fs::create_dir_all(&path).unwrap();
    let bytes = backup_of(&library).await;
    let partial = "omnileaf-2026-12-19-0900.omnileaf-backup.partial".to_owned();
    fs::write(path.join(&partial), &bytes[..bytes.len() / 2]).unwrap();
    let mut record = library.record();
    record.unfinished.push(crate::KeptBackup {
        place: BackupPlace::HomeBackups,
        folder: Some(HOME_TREE.to_owned()),
        ..unfinished(partial.clone(), &bytes)
    });
    record.save(library.path()).unwrap();
    let folder = GoneAfterOneRead {
        inner: ProviderFolder(path.clone()),
        name: partial.clone(),
        reads: Cell::new(0),
    };

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let waiting = library.record().unfinished.len();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(waiting, 1);
    assert!(!path.join(&partial).exists());
    assert!(library.record().unfinished.is_empty());
}

/// Writes half of each file only after the run gave up on it, as a slow provider does, and lists nothing until then.
pub(super) struct WrittenLate {
    inner: ProviderFolder,
    is_slow: Cell<bool>,
    on_their_way: RefCell<Vec<(String, Vec<u8>)>>,
}

impl WrittenLate {
    pub(super) fn new(folder: PathBuf) -> Self {
        fs::create_dir_all(&folder).unwrap();
        Self {
            inner: ProviderFolder(folder),
            is_slow: Cell::new(true),
            on_their_way: RefCell::new(Vec::new()),
        }
    }

    fn arrive(&self) -> Vec<String> {
        self.is_slow.set(false);
        self.on_their_way
            .take()
            .into_iter()
            .map(|(name, bytes)| {
                fs::write(self.inner.0.join(&name), bytes).unwrap();
                name
            })
            .collect()
    }
}

impl BackupFolder for WrittenLate {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        if !self.is_slow.get() {
            return self.inner.put(name, bytes);
        }
        let half = bytes[..bytes.len() / 2].to_vec();
        self.on_their_way.borrow_mut().push((name.to_owned(), half));
        Err(io::Error::other("the provider took too long"))
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

pub(super) const TWO_MINUTES_MS: i64 = 2 * 60 * 1000;

#[tokio::test]
async fn a_file_written_after_its_run_gave_up_is_deleted_by_the_next() {
    let (library, scratch) = keeping_three("job-written-late").await;
    let path = scratch.path().join("Backups");
    let folder = WrittenLate::new(path.clone());

    let slow = run_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let arrived = folder.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(slow, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(arrived.len(), 1);
    assert!(!path.join(&arrived[0]).exists());
    assert!(library.record().unfinished.is_empty());
}

#[tokio::test]
async fn files_written_late_by_backups_tried_minutes_apart_are_all_deleted() {
    let (library, scratch) = keeping_three("job-written-late-twice").await;
    let path = scratch.path().join("Backups");
    let folder = WrittenLate::new(path.clone());

    for tried in 0..3 {
        let now_ms = FIRST_RUN_MS + tried * TWO_MINUTES_MS;
        now_at(&library, &Fixed(&folder), now_ms);
    }
    let arrived = folder.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS / 2);

    assert!(arrived.len() >= 3, "{arrived:?}");
    for file in arrived {
        assert!(!path.join(&file).exists(), "{file}");
    }
}

#[tokio::test]
async fn a_copy_made_in_the_same_minute_does_not_take_a_name_still_awaited() {
    let (library, scratch) = keeping_three("copy-written-late-same-minute").await;
    let path = scratch.path().join("Backups");
    let folder = WrittenLate::new(path.clone());
    let bytes = backup_of(&library).await;
    library.link_folder("One more").await;
    let newer_bytes = backup_of(&library).await;

    keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();
    folder.is_slow.set(false);
    let newer = keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &newer_bytes).unwrap();
    let arrived = folder.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(newer.place, BackupPlace::HomeBackups);
    assert_ne!(crate::names::partial_name(&newer.file), arrived[0]);
    assert_eq!(fs::read(path.join(newer.file)).unwrap(), newer_bytes);
    assert!(!path.join(&arrived[0]).exists());
}

#[tokio::test]
async fn a_file_that_never_arrives_is_forgotten_a_day_later_whichever_way_the_clock_went() {
    for later_ms in [DAY_MS, -DAY_MS] {
        let (library, scratch) = keeping_three("job-never-arrives").await;
        let folder = WrittenLate::new(scratch.path().join("Backups"));

        now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
        folder.is_slow.set(false);
        now_at(&library, &Fixed(&folder), FIRST_RUN_MS + TWO_MINUTES_MS);
        let awaited = library.record().unfinished.len();
        now_at(&library, &Fixed(&folder), FIRST_RUN_MS + later_ms);

        assert!(awaited > 0);
        assert!(library.record().unfinished.is_empty());
    }
}

#[tokio::test]
async fn a_copy_named_only_after_a_second_run_joins_the_record() {
    let (library, scratch) = keeping_three("copy-named-after-two-runs").await;
    let folder = CopiedLate::new(scratch.path().join("Backups"));
    let bytes = backup_of(&library).await;

    keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();
    let on_its_way = folder.on_its_way.take();
    folder.is_slow.set(false);
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + TWO_MINUTES_MS);
    folder.on_its_way.replace(on_its_way);
    let arrived = folder.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS / 2);

    let copies = library.record().before_restore;
    assert!(
        copies
            .iter()
            .any(|kept| kept.place == BackupPlace::HomeBackups && kept.file == arrived)
    );
}

/// Another device is writing its own backup under the partial's name between this run's listing and its write.
struct TakenByABackupUnderWay {
    inner: ProviderFolder,
    theirs: Vec<u8>,
}

impl BackupFolder for TakenByABackupUnderWay {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, _bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, &self.theirs)?;
        Err(io::ErrorKind::AlreadyExists.into())
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn another_devices_half_written_backup_under_the_same_name_is_not_deleted() {
    let (library, scratch) = keeping_three("job-theirs-under-way").await;
    let other = TestLibrary::with_a_folder("job-theirs-under-way-other").await;
    let whole = backup_of(&other).await;
    let path = scratch.path().join("Backups");
    let folder = TakenByABackupUnderWay {
        inner: ProviderFolder(path.clone()),
        theirs: whole[..whole.len() / 2].to_vec(),
    };

    run_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    now_at(&library, &Fixed(&folder.inner), FIRST_RUN_MS + DAY_MS);

    let partials: Vec<String> = names_in(&path)
        .into_iter()
        .filter(|name| crate::names::name_of_partial(name).is_some())
        .collect();
    assert_eq!(partials.len(), 1, "{partials:?}");
    assert_eq!(fs::read(path.join(&partials[0])).unwrap(), folder.theirs);
}

#[tokio::test]
async fn a_copy_named_late_for_a_restore_that_failed_is_deleted_and_never_listed() {
    let (library, scratch) = keeping_three("copy-late-for-a-failed-restore").await;
    let path = scratch.path().join("Backups");
    let folder = CopiedLate::new(path.clone());
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();

    crate::drop_before_restore(library.path(), &Fixed(&folder), &Mutex::new(()), &copy);
    let arrived = folder.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(copy.place, BackupPlace::InsideApp);
    assert!(library.record().before_restore.is_empty());
    assert!(library.record().unfinished.is_empty());
    assert!(!path.join(arrived).exists());
}

/// Renames by copying as [`CopiedLate`] does, and keeps every copy on its way until all arrive at once.
struct AllCopiedLate {
    slow: CopiedLate,
    earlier: RefCell<Vec<(String, Vec<u8>)>>,
}

impl BackupFolder for AllCopiedLate {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.slow.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.slow.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.slow.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.earlier
            .borrow_mut()
            .extend(self.slow.on_its_way.take());
        self.slow.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.slow.delete(name)
    }
}

#[tokio::test]
async fn a_backup_moved_out_and_a_new_one_both_named_late_in_one_run_join_the_record() {
    let (library, scratch) = keeping_three("job-both-named-late").await;
    let path = scratch.path().join("Backups");
    let folder = AllCopiedLate {
        slow: CopiedLate::new(path.clone()),
        earlier: RefCell::new(Vec::new()),
    };
    let inside = kept_inside(&library, 0, 1).await;

    library.link_folder("One more").await;
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);
    for (name, bytes) in folder.earlier.take() {
        fs::write(path.join(name), bytes).unwrap();
    }
    let new = folder.slow.arrive();
    now_at(
        &library,
        &Fixed(&folder),
        FIRST_RUN_MS + DAY_MS + TWO_MINUTES_MS,
    );

    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    for name in [&inside[0], &new] {
        assert!(path.join(name).exists(), "{name}");
        assert!(recorded.iter().any(|(kept, _)| kept == name), "{name}");
    }
    let mut names: Vec<String> = recorded.into_iter().map(|(name, _)| name).collect();
    names.sort();
    assert_eq!(names, names_in(&path));
}
