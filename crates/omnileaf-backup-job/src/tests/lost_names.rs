use super::{
    late_names::{CopiedLate, TWO_MINUTES_MS, WrittenLate},
    *,
};

/// Undoes the rename of `name`, as a power cut does before the folder is written to storage.
pub(super) fn lose_name(folder: &Path, name: &str) -> PathBuf {
    let partial = folder.join(crate::names::partial_name(name));
    fs::rename(folder.join(name), &partial).unwrap();
    partial
}

#[tokio::test]
async fn a_backup_whose_name_was_lost_in_a_power_cut_gets_it_again_on_the_next_run() {
    let (library, scratch) = keeping_three("job-lost-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..1);
    lose_name(&home.folder, &written[0]);

    let next = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    assert_eq!(next, BackupRun::Unchanged);
    assert_eq!(home.names(), written);
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert_eq!(recorded, [(written[0].clone(), FIRST_RUN_MS)]);
}

#[tokio::test]
async fn a_copy_made_before_a_restore_whose_name_was_lost_is_listed_again_after_the_next_run() {
    let (library, scratch) = keeping_three("copy-lost-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &home, FIRST_RUN_MS, &bytes).unwrap();
    lose_name(&home.folder, &copy.file);

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    let recent = crate::recent(library.path(), &home, "Sample Phone");
    assert!(recent.iter().any(|row| row.id.file == copy.file));
}

#[tokio::test]
async fn a_backup_that_cannot_be_named_again_now_stays_recorded_for_a_later_run() {
    let (library, scratch) = keeping_three("job-lost-name-refused").await;
    let path = scratch.path().join("Backups");
    let folder = UnreadFolder {
        inner: ProviderFolder(path.clone()),
        only: Some("nothing yet".to_owned()),
        failing: Cell::new(true),
    };
    let written = backed_up_by_hand(&library, &Fixed(&folder), 0..1);
    let partial = lose_name(&path, &written[0]);
    let unread = UnreadFolder {
        only: Some(partial.file_name().unwrap().to_string_lossy().into_owned()),
        ..folder
    };

    now_at(&library, &Fixed(&unread), FIRST_RUN_MS + DAY_MS);
    let while_unread = names_in(&path);
    unread.failing.set(false);
    now_at(&library, &Fixed(&unread), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(while_unread.len(), 2);
    assert!(
        partial
            .file_name()
            .is_some_and(|name| while_unread.contains(&name.to_string_lossy().into_owned()))
    );
    assert_eq!(names_in(&path).len(), 3);
    assert!(names_in(&path).contains(&written[0]));
    assert!(!partial.exists());
}

#[tokio::test]
async fn a_lost_name_taken_by_another_file_is_left_to_it_and_a_changed_partial_is_not_named() {
    let (library, scratch) = keeping_three("job-lost-name-taken").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..2);
    let taken = lose_name(&home.folder, &written[0]);
    fs::write(home.folder.join(&written[0]), b"a copy saved by hand").unwrap();
    let changed = lose_name(&home.folder, &written[1]);
    let as_long = vec![7; fs::read(&changed).unwrap().len()];
    fs::write(&changed, &as_long).unwrap();

    now_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(
        fs::read(home.folder.join(&written[0])).unwrap(),
        b"a copy saved by hand"
    );
    assert!(reads_back(&taken));
    assert_eq!(fs::read(&changed).unwrap(), as_long);
    assert!(!home.folder.join(&written[1]).exists());
}

#[tokio::test]
async fn a_backup_inside_the_app_whose_name_was_lost_still_moves_to_the_home_folder() {
    let (library, scratch) = keeping_three("job-lost-name-inside").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 1).await;
    lose_name(&library.path().join(PRIVATE_FOLDER), &inside[0]);

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    assert_eq!(home.names(), inside);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn a_backup_moved_out_whose_name_was_lost_is_not_copied_a_second_time() {
    let (library, scratch) = keeping_three("job-lost-name-moved").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 1).await;
    let recorded_inside = library.record().written.first().cloned().unwrap();
    let kept = library.path().join(PRIVATE_FOLDER).join(&inside[0]);
    let bytes = fs::read(&kept).unwrap();
    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    let mut record = library.record();
    record.written.push(recorded_inside);
    record.save(library.path()).unwrap();
    fs::write(&kept, bytes).unwrap();
    lose_name(&home.folder, &inside[0]);

    run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(home.names(), inside);
    assert!(library.private_names().is_empty());
}

/// Another file takes the wanted name just before the rename, so the provider numbers the backup, and then gives it its old name back or not, and may leave the numbered file out of its listing at first.
struct TakenMeanwhile {
    inner: ProviderFolder,
    is_name_taken: Cell<bool>,
    gives_the_old_name_back: bool,
    is_deleting_refused: Cell<bool>,
    is_listing_behind: Cell<bool>,
}

const SAVED_MEANWHILE: &[u8] = b"a copy saved by hand meanwhile";

impl TakenMeanwhile {
    fn new(folder: PathBuf, gives_the_old_name_back: bool) -> Self {
        Self {
            inner: ProviderFolder(folder),
            is_name_taken: Cell::new(false),
            gives_the_old_name_back,
            is_deleting_refused: Cell::new(false),
            is_listing_behind: Cell::new(false),
        }
    }

    fn leaves_out(&self, name: &str) -> bool {
        self.is_listing_behind.get() && name.contains(" (1)")
    }
}

fn numbered(name: &str) -> String {
    name.replace(".omnileaf-backup", " (1).omnileaf-backup")
}

impl BackupFolder for TakenMeanwhile {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        let mut files = self.inner.files()?;
        files.retain(|file| !self.leaves_out(&file.name));
        Ok(files)
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        if self.leaves_out(name) {
            return Err(io::Error::other("the provider lists no such file"));
        }
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        if !self.is_name_taken.get() {
            return self.inner.rename(from, to);
        }
        fs::write(self.inner.0.join(to), SAVED_MEANWHILE)?;
        if self.gives_the_old_name_back {
            return Err(io::Error::other("the provider did not rename the file"));
        }
        self.inner.rename(from, &numbered(to))?;
        Err(io::Error::other(crate::NamedOtherwise(numbered(to))))
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        if self.is_deleting_refused.get() {
            return Err(io::Error::other("the provider is busy with the file"));
        }
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_copy_made_before_a_restore_outlives_a_name_taken_as_it_is_given_back() {
    let (library, scratch) = keeping_three("copy-name-taken-meanwhile").await;
    let path = scratch.path().join("Backups");
    let folder = TakenMeanwhile::new(path.clone(), true);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();
    let partial = lose_name(&path, &copy.file);
    folder.is_name_taken.set(true);

    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(fs::read(&partial).unwrap(), bytes);
    assert_eq!(fs::read(path.join(&copy.file)).unwrap(), SAVED_MEANWHILE);
    assert_eq!(library.record().before_restore, [copy]);
}

#[tokio::test]
async fn a_copy_made_before_a_restore_is_listed_under_the_name_its_folder_gave_it() {
    let (library, scratch) = keeping_three("copy-given-another-name").await;
    let path = scratch.path().join("Backups");
    let folder = TakenMeanwhile::new(path.clone(), false);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();
    lose_name(&path, &copy.file);
    folder.is_name_taken.set(true);

    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    let given = numbered(&copy.file);
    assert_eq!(fs::read(path.join(&given)).unwrap(), bytes);
    assert_eq!(fs::read(path.join(&copy.file)).unwrap(), SAVED_MEANWHILE);
    let recent = crate::recent(library.path(), &Fixed(&folder), "Sample Phone");
    assert!(recent.iter().any(|row| row.id.file == given));
    assert!(recent.iter().all(|row| row.id.file != copy.file));
}

#[tokio::test]
async fn a_backup_its_folder_gave_another_name_still_counts_as_the_last_and_is_pruned_in_its_turn()
{
    let (library, scratch) = keeping_three("job-given-another-name").await;
    let path = scratch.path().join("Backups");
    let folder = TakenMeanwhile::new(path.clone(), false);
    let written = backed_up_by_hand(&library, &Fixed(&folder), 0..1);
    lose_name(&path, &written[0]);
    folder.is_name_taken.set(true);

    let next = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);
    folder.is_name_taken.set(false);
    let given = numbered(&written[0]);
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    backed_up_by_hand(&library, &Fixed(&folder), 2..5);

    assert_eq!(next, BackupRun::Unchanged);
    assert_eq!(recorded, [(given.clone(), FIRST_RUN_MS)]);
    assert!(!path.join(&given).exists());
    assert_eq!(fs::read(path.join(&written[0])).unwrap(), SAVED_MEANWHILE);
    assert_eq!(recorded_in(&library, BackupPlace::HomeBackups).len(), 3);
}

#[tokio::test]
async fn a_new_backup_its_folder_gave_another_name_is_deleted_now_or_by_a_later_run() {
    for is_refused_at_first in [false, true] {
        let (library, scratch) = keeping_three("job-new-given-another-name").await;
        let path = scratch.path().join("Backups");
        fs::create_dir_all(&path).unwrap();
        let folder = TakenMeanwhile::new(path.clone(), false);
        folder.is_name_taken.set(true);
        folder.is_deleting_refused.set(is_refused_at_first);

        let run = run_at(&library, &Fixed(&folder), FIRST_RUN_MS);
        let left = names_in(&path).len();
        let waiting = library.record().unfinished.len();
        folder.is_name_taken.set(false);
        folder.is_deleting_refused.set(false);
        now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

        assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
        assert_eq!(left, if is_refused_at_first { 2 } else { 1 });
        assert_eq!(waiting, usize::from(is_refused_at_first));
        assert!(!names_in(&path).iter().any(|name| name.contains(" (1)")));
        assert!(library.record().unfinished.is_empty());
    }
}

#[tokio::test]
async fn a_copy_made_before_a_restore_inside_the_app_gets_its_lost_name_again() {
    let (library, scratch) = keeping_three("copy-lost-name-inside").await;
    let home = HomeBackups::in_scratch(&scratch);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &NoHomeFolders, FIRST_RUN_MS, &bytes).unwrap();
    let inside = library.path().join(PRIVATE_FOLDER);
    lose_name(&inside, &copy.file);

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    assert_eq!(copy.place, BackupPlace::InsideApp);
    assert_eq!(names_in(&inside), [copy.file]);
}

/// Has a run move a backup into `path` that an earlier one, still waited for there, was too slow to write, and gives the backup's name.
pub(super) fn moved_out_while_waited_for(
    library: &TestLibrary,
    path: &Path,
    homes: &dyn HomeFolders,
) -> String {
    let slow = WrittenLate::new(path.to_owned());
    now_at(library, &Fixed(&slow), FIRST_RUN_MS);
    now_at(library, homes, FIRST_RUN_MS + TWO_MINUTES_MS);
    let (name, _) = recorded_in(library, BackupPlace::HomeBackups).swap_remove(0);
    let partial = crate::names::partial_name(&name);
    assert!(is_waited_for(library, &partial));
    name
}

fn is_waited_for(library: &TestLibrary, file: &str) -> bool {
    let waiting = library.record().unfinished;
    waiting.iter().any(|kept| kept.file == file)
}

#[tokio::test]
async fn a_recorded_backup_that_lost_its_name_to_another_file_outlives_an_earlier_write_of_it() {
    let (library, scratch) = keeping_three("job-lost-name-waited-for").await;
    let path = scratch.path().join("Backups");
    let folder = ProviderFolder(path.clone());
    let name = moved_out_while_waited_for(&library, &path, &Fixed(&folder));
    let partial = lose_name(&path, &name);
    let whole = fs::read(&partial).unwrap();
    fs::write(path.join(&name), SAVED_MEANWHILE).unwrap();

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * TWO_MINUTES_MS);
    let after_the_run = fs::read(&partial).ok();
    fs::remove_file(path.join(&name)).unwrap();
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(after_the_run.as_ref(), Some(&whole));
    assert_eq!(fs::read(path.join(&name)).unwrap(), whole);
    assert!(!partial.exists());
}

#[tokio::test]
async fn a_recorded_backup_that_cannot_be_named_now_outlives_an_earlier_write_of_it() {
    let (library, scratch) = keeping_three("job-lost-name-busy-waited-for").await;
    let path = scratch.path().join("Backups");
    let folder = TakenMeanwhile::new(path.clone(), true);
    let name = moved_out_while_waited_for(&library, &path, &Fixed(&folder));
    let partial = lose_name(&path, &name);
    let whole = fs::read(&partial).unwrap();
    folder.is_name_taken.set(true);

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * TWO_MINUTES_MS);

    assert_eq!(fs::read(&partial).ok(), Some(whole));
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.iter().any(|(kept, _)| *kept == name));
}

#[tokio::test]
async fn a_copy_made_before_a_restore_that_lost_its_name_outlives_an_earlier_write_of_it() {
    let (library, scratch) = keeping_three("copy-lost-name-waited-for").await;
    let path = scratch.path().join("Backups");
    let slow = CopiedLate::new(path.clone());
    let folder = ProviderFolder(path.clone());
    let bytes = backup_of(&library).await;
    keep_copy_at(&library, &Fixed(&slow), FIRST_RUN_MS, &bytes).unwrap();
    let name = slow.arrive();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + TWO_MINUTES_MS);
    assert!(is_waited_for(&library, &crate::names::partial_name(&name)));
    let partial = lose_name(&path, &name);
    fs::write(path.join(&name), SAVED_MEANWHILE).unwrap();

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * TWO_MINUTES_MS);

    assert_eq!(fs::read(&partial).ok(), Some(bytes));
    let copies = library.record().before_restore;
    assert!(copies.iter().any(|kept| kept.file == name));
}

#[tokio::test]
async fn a_new_backup_given_another_name_is_deleted_once_its_folder_lists_it() {
    let (library, scratch) = keeping_three("job-numbered-listed-late").await;
    let path = scratch.path().join("Backups");
    fs::create_dir_all(&path).unwrap();
    let folder = TakenMeanwhile::new(path.clone(), false);
    folder.is_name_taken.set(true);
    folder.is_listing_behind.set(true);

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let given: Vec<String> = names_in(&path)
        .into_iter()
        .filter(|name| name.contains(" (1)"))
        .collect();
    folder.is_name_taken.set(false);
    folder.is_listing_behind.set(false);
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + TWO_MINUTES_MS);

    assert_eq!(given.len(), 1);
    assert!(!path.join(&given[0]).exists());
}

#[tokio::test]
async fn a_recorded_backup_given_the_name_an_earlier_write_of_it_had_is_not_deleted() {
    let (library, scratch) = keeping_three("job-numbered-twice").await;
    let path = scratch.path().join("Backups");
    fs::create_dir_all(&path).unwrap();
    let folder = TakenMeanwhile::new(path.clone(), false);
    folder.is_name_taken.set(true);
    folder.is_listing_behind.set(true);
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    folder.is_name_taken.set(false);
    folder.is_listing_behind.set(false);
    let [(name, _)] = recorded_in(&library, BackupPlace::InsideApp)
        .try_into()
        .unwrap();
    fs::remove_file(path.join(&name)).unwrap();
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + TWO_MINUTES_MS);
    let whole = fs::read(path.join(&name)).unwrap();
    assert!(!path.join(numbered(&name)).exists());
    assert!(is_waited_for(&library, &numbered(&name)));
    lose_name(&path, &name);
    folder.is_name_taken.set(true);

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * TWO_MINUTES_MS);

    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.iter().any(|(kept, _)| *kept == numbered(&name)));
    assert_eq!(fs::read(path.join(numbered(&name))).ok(), Some(whole));
}
