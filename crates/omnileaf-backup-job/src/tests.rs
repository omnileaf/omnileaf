use std::{
    cell::Cell,
    fs::{self, File, OpenOptions},
    io,
    path::{Path, PathBuf},
};

use omnileaf_db::{
    Config, Database,
    catalog::{AndroidTree, RootLocator, TreeUri, set_home_root},
};
use omnileaf_engine::{FolderKind, Library, LibraryBackup, SystemClock};
use omnileaf_testkit::{ScratchFolder, write_sample_library};

use crate::{
    AutomaticBackups, BackupFolder, BackupPlace, BackupRecord, BackupRun, BackupStatus, Every,
    FailureKind, HomeFolders, Keep, Making, PRIVATE_FOLDER, PathFolder, back_up_if_due,
};

const HOUR_MS: i64 = 3_600_000;
const DAY_MS: i64 = 24 * HOUR_MS;
const FIRST_RUN_MS: i64 = 1_797_775_320_000;
const HOME_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FHome";

struct NoHomeFolders;

impl HomeFolders for NoHomeFolders {
    fn backups_in(&self, _tree: &str) -> Option<Box<dyn BackupFolder + '_>> {
        None
    }
}

/// The home folder's Backups folder as a folder on disk, or none when `reachable` is off.
struct HomeBackups {
    folder: PathBuf,
    reachable: Cell<bool>,
    asked_for: Cell<Option<String>>,
}

impl HomeFolders for HomeBackups {
    fn backups_in(&self, tree: &str) -> Option<Box<dyn BackupFolder + '_>> {
        self.asked_for.set(Some(tree.to_owned()));
        self.reachable
            .get()
            .then(|| Box::new(PathFolder(self.folder.clone())) as Box<dyn BackupFolder>)
    }
}

/// Opens each new file for writing only, so reading a backup back fails as it would on a provider that hands over a cut file.
struct UnreadableFolder(PathFolder);

impl BackupFolder for UnreadableFolder {
    fn names(&self) -> io::Result<Vec<String>> {
        self.0.names()
    }

    fn create(&self, name: &str) -> io::Result<File> {
        fs::create_dir_all(&self.0.0)?;
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(self.0.0.join(name))
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.0.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.0.delete(name)
    }
}

struct Fixed<'a>(&'a dyn BackupFolder);

impl HomeFolders for Fixed<'_> {
    fn backups_in(&self, _tree: &str) -> Option<Box<dyn BackupFolder + '_>> {
        Some(Box::new(Borrowed(self.0)))
    }
}

struct Borrowed<'a>(&'a dyn BackupFolder);

impl BackupFolder for Borrowed<'_> {
    fn names(&self) -> io::Result<Vec<String>> {
        self.0.names()
    }

    fn create(&self, name: &str) -> io::Result<File> {
        self.0.create(name)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.0.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.0.delete(name)
    }
}

struct TestLibrary {
    data: ScratchFolder,
    books: ScratchFolder,
}

impl TestLibrary {
    async fn empty(name: &str) -> Self {
        let data = ScratchFolder::new(&format!("{name}-data"));
        drop(open(data.path()).await);
        Self {
            data,
            books: ScratchFolder::new(&format!("{name}-books")),
        }
    }

    /// A library with one linked folder, which a backup holds by name.
    async fn with_a_folder(name: &str) -> Self {
        let library = Self::empty(name).await;
        library.link_folder("Shelf").await;
        library
    }

    async fn link_folder(&self, name: &str) {
        let folder = self.books.path().join(name);
        write_sample_library(&folder).unwrap();
        open(self.data.path())
            .await
            .add_folder(folder)
            .await
            .unwrap();
    }

    async fn unlink_folders(&self) {
        let opened = open(self.path()).await;
        for folder in opened.folders(None).await.unwrap().folders {
            if folder.kind == FolderKind::Linked {
                opened.remove_folder(folder.id).await.unwrap();
            }
        }
    }

    async fn home_on_android(&self) {
        let database = Database::open(&Config {
            path: self.data.path().join("library.sqlite"),
            backup_dir: self.data.path().join("migrations"),
            mmap_size_bytes: 0,
        })
        .unwrap();
        let tree = AndroidTree::new(
            TreeUri::parse(HOME_TREE.to_owned()).unwrap(),
            "Home".to_owned(),
            "Internal storage › Documents".to_owned(),
        )
        .unwrap();
        database
            .write(move |transaction| {
                set_home_root(transaction, &RootLocator::AndroidTree(tree), 0)?;
                Ok(())
            })
            .await
            .unwrap();
    }

    fn path(&self) -> &Path {
        self.data.path()
    }

    fn private_names(&self) -> Vec<String> {
        names_in(&self.path().join(PRIVATE_FOLDER))
    }

    fn record(&self) -> BackupRecord {
        BackupRecord::read(self.path())
    }

    fn choose(&self, settings: AutomaticBackups) {
        settings.save(self.path()).unwrap();
    }
}

async fn open(data: &Path) -> Library {
    Library::open(data.to_path_buf(), SystemClock)
        .await
        .unwrap()
}

fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .map(|entries| {
            entries
                .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

fn making_at(now_ms: i64) -> Making {
    Making {
        app_version: "0.1.0".to_owned(),
        device: "Sample Phone".to_owned(),
        now_ms,
        utc_offset_minutes: 0,
    }
}

fn run_at(library: &TestLibrary, homes: &dyn HomeFolders, now_ms: i64) -> BackupRun {
    back_up_if_due(library.path(), homes, &making_at(now_ms), || Some(()))
}

fn reads_back(file: &Path) -> bool {
    LibraryBackup::read(File::open(file).unwrap()).is_ok()
}

#[tokio::test]
async fn a_new_library_holds_nothing_to_back_up_until_something_is_added() {
    let library = TestLibrary::empty("job-empty").await;

    let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    library.link_folder("Shelf").await;
    let once_filled = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 60_000);

    assert_eq!(first, BackupRun::NothingToBackUp);
    assert_eq!(once_filled, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        library.private_names(),
        ["omnileaf-2026-12-20-1403.omnileaf-backup"]
    );
}

#[tokio::test]
async fn backs_up_only_when_due_and_changed() {
    let library = TestLibrary::with_a_folder("job-due").await;
    let a_day_later = FIRST_RUN_MS + DAY_MS;

    let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    let too_soon = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 20 * HOUR_MS);
    let unchanged = run_at(&library, &NoHomeFolders, a_day_later);
    let checked_after_unchanged = library.record().checked_at_ms;
    library.link_folder("Another shelf").await;
    let not_due_again = run_at(&library, &NoHomeFolders, a_day_later + HOUR_MS);
    let changed = run_at(&library, &NoHomeFolders, a_day_later + DAY_MS);

    assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(too_soon, BackupRun::NotDue);
    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(checked_after_unchanged, Some(a_day_later));
    assert_eq!(not_due_again, BackupRun::NotDue);
    assert_eq!(changed, BackupRun::Written(BackupPlace::InsideApp));
    let names = library.private_names();
    assert_eq!(
        names,
        [
            "omnileaf-2026-12-20-1402.omnileaf-backup",
            "omnileaf-2026-12-22-1402.omnileaf-backup",
        ]
    );
    assert!(
        names
            .iter()
            .all(|name| reads_back(&library.path().join(PRIVATE_FOLDER).join(name)))
    );
}

#[tokio::test]
async fn a_run_android_makes_early_in_its_period_counts_as_due() {
    let library = TestLibrary::with_a_folder("job-early").await;
    library.choose(AutomaticBackups {
        every: Every::SixHours,
        ..AutomaticBackups::default()
    });

    let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    library.link_folder("Another shelf").await;
    let before_the_early_share = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 5 * HOUR_MS);
    let in_the_early_share = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 21 * HOUR_MS / 4);

    assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(before_the_early_share, BackupRun::NotDue);
    assert_eq!(
        in_the_early_share,
        BackupRun::Written(BackupPlace::InsideApp)
    );
}

#[tokio::test]
async fn turned_off_or_busy_writes_nothing() {
    let library = TestLibrary::with_a_folder("job-off").await;
    library.choose(AutomaticBackups {
        on: false,
        ..AutomaticBackups::default()
    });

    let off = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    library.choose(AutomaticBackups::default());
    let busy = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        || None::<()>,
    );

    assert_eq!(off, BackupRun::Off);
    assert_eq!(busy, BackupRun::Busy);
    assert!(library.private_names().is_empty());
    assert_eq!(library.record(), BackupRecord::default());
}

#[tokio::test]
async fn a_restore_holding_the_turn_makes_the_job_skip() {
    let library = TestLibrary::with_a_folder("job-restore").await;
    let restoring = omnileaf_engine::take_backup_turn().await;

    let skipped = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        omnileaf_engine::try_take_backup_turn,
    );
    drop(restoring);

    assert_eq!(skipped, BackupRun::Busy);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn writes_into_the_home_folder_s_backups_and_falls_back_inside_the_app_when_it_is_gone() {
    let library = TestLibrary::with_a_folder("job-home").await;
    library.home_on_android().await;
    let backups = ScratchFolder::new("job-home-backups");
    let home = HomeBackups {
        folder: backups.path().join("Backups"),
        reachable: Cell::new(true),
        asked_for: Cell::new(None),
    };

    let in_home = run_at(&library, &home, FIRST_RUN_MS);
    home.reachable.set(false);
    library.link_folder("Another shelf").await;
    let gone = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    library.link_folder("Third shelf").await;
    let still_gone = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);
    let unavailable = library.record().folder_unavailable_since_ms;
    home.reachable.set(true);
    library.link_folder("Fourth shelf").await;
    let back = run_at(&library, &home, FIRST_RUN_MS + 3 * DAY_MS);

    assert_eq!(home.asked_for.take().as_deref(), Some(HOME_TREE));
    assert_eq!(in_home, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(gone, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(still_gone, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(unavailable, Some(FIRST_RUN_MS + DAY_MS));
    assert_eq!(back, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(library.record().folder_unavailable_since_ms, None);
    assert_eq!(names_in(&home.folder).len(), 2);
    assert_eq!(library.private_names().len(), 2);
}

#[tokio::test]
async fn a_home_backups_folder_that_refuses_files_sends_the_backup_inside_the_app() {
    let library = TestLibrary::with_a_folder("job-refusing").await;
    library.home_on_android().await;
    let not_a_folder = ScratchFolder::new("job-refusing-home");
    let file_in_the_way = not_a_folder.write("Backups", b"not a folder");
    let refusing = PathFolder(file_in_the_way);

    let run = run_at(&library, &Fixed(&refusing), FIRST_RUN_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        library.record().folder_unavailable_since_ms,
        Some(FIRST_RUN_MS)
    );
}

#[tokio::test]
async fn prunes_only_older_automatic_backups_past_the_number_kept() {
    let library = TestLibrary::with_a_folder("job-prune").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let private = library.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&private).unwrap();
    let kept_aside = [
        "omnileaf-before-restore-2020-01-01-0000.omnileaf-backup",
        "notes.txt",
        "omnileaf-2020-01-01-0000.zip",
    ];
    let older = [
        "omnileaf-2026-12-16-1402.omnileaf-backup",
        "omnileaf-2026-12-17-1402.omnileaf-backup",
        "omnileaf-2026-12-18-1402.omnileaf-backup",
        "omnileaf-2026-12-19-1402.omnileaf-backup",
        "omnileaf-2026-12-19-1402-2.omnileaf-backup",
    ];
    for name in kept_aside.iter().chain(&older) {
        fs::write(private.join(name), b"older").unwrap();
    }
    fs::write(
        private.join("omnileaf-2026-12-15-1402.omnileaf-backup.partial"),
        b"cut",
    )
    .unwrap();

    let run = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    let mut expected = vec![
        "omnileaf-2026-12-19-1402.omnileaf-backup",
        "omnileaf-2026-12-19-1402-2.omnileaf-backup",
        "omnileaf-2026-12-20-1402.omnileaf-backup",
    ];
    expected.extend(kept_aside);
    expected.sort_unstable();
    assert_eq!(library.private_names(), expected);
}

#[tokio::test]
async fn keeps_the_backup_just_written_even_when_the_clock_went_back() {
    let library = TestLibrary::with_a_folder("job-clock").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let private = library.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&private).unwrap();
    let later = [
        "omnileaf-2027-01-01-0000.omnileaf-backup",
        "omnileaf-2027-01-02-0000.omnileaf-backup",
        "omnileaf-2027-01-03-0000.omnileaf-backup",
    ];
    for name in later {
        fs::write(private.join(name), b"later").unwrap();
    }

    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    assert_eq!(
        library.private_names(),
        [
            "omnileaf-2026-12-20-1402.omnileaf-backup",
            later[1],
            later[2],
        ]
    );
}

#[tokio::test]
async fn a_backup_that_does_not_read_back_is_never_named_and_prunes_nothing() {
    let library = TestLibrary::with_a_folder("job-unreadable").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let home = ScratchFolder::new("job-unreadable-home");
    let older = [
        "omnileaf-2026-12-17-1402.omnileaf-backup",
        "omnileaf-2026-12-18-1402.omnileaf-backup",
        "omnileaf-2026-12-19-1402.omnileaf-backup",
    ];
    for name in older {
        home.write(name, b"older");
    }
    let unreadable = UnreadableFolder(PathFolder(home.path().to_path_buf()));

    let run = run_at(&library, &Fixed(&unreadable), FIRST_RUN_MS);

    assert_eq!(run, BackupRun::Failed(FailureKind::Unwritable));
    assert_eq!(names_in(home.path()), older);
    let record = library.record();
    assert_eq!(record.last_success, None);
    assert_eq!(record.checked_at_ms, None);
    assert_eq!(
        record.last_failure.map(|failure| failure.at_ms),
        Some(FIRST_RUN_MS)
    );
}

#[tokio::test]
async fn the_status_tells_the_last_backup_a_later_failure_and_lateness() {
    let library = TestLibrary::with_a_folder("job-status").await;
    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    let fresh = BackupStatus::read(library.path(), FIRST_RUN_MS + HOUR_MS);
    let mut record = library.record();
    record.last_failure = Some(crate::LastFailure {
        at_ms: FIRST_RUN_MS + DAY_MS,
        kind: FailureKind::OutOfSpace,
    });
    let failed = BackupStatus::of(AutomaticBackups::default(), &record, FIRST_RUN_MS + DAY_MS);
    let just_in_time = BackupStatus::of(
        AutomaticBackups::default(),
        &record,
        FIRST_RUN_MS + 3 * DAY_MS,
    );
    let late = BackupStatus::of(
        AutomaticBackups::default(),
        &record,
        FIRST_RUN_MS + 3 * DAY_MS + 1,
    );
    let off = BackupStatus::of(
        AutomaticBackups {
            on: false,
            ..AutomaticBackups::default()
        },
        &record,
        FIRST_RUN_MS + 30 * DAY_MS,
    );

    assert_eq!(
        fresh.last_backup.map(|backup| (backup.at_ms, backup.place)),
        Some((FIRST_RUN_MS, BackupPlace::InsideApp))
    );
    assert_eq!(fresh.failure, None);
    assert!(!fresh.late);
    assert_eq!(
        failed.failure.map(|failure| failure.kind),
        Some(FailureKind::OutOfSpace)
    );
    assert!(!just_in_time.late);
    assert!(late.late);
    assert!(!off.late);
}

#[test]
fn settings_default_to_daily_keeping_seven_and_save_what_is_chosen() {
    let data = ScratchFolder::new("job-settings");
    let chosen = AutomaticBackups {
        on: true,
        every: Every::Week,
        keep: Keep::Thirty,
    };

    let before = AutomaticBackups::read(data.path());
    chosen.save(data.path()).unwrap();
    fs::write(
        data.path().join("automatic-backup-record.json"),
        b"{not json",
    )
    .unwrap();

    assert_eq!(
        before,
        AutomaticBackups {
            on: true,
            every: Every::Day,
            keep: Keep::Seven,
        }
    );
    assert_eq!(AutomaticBackups::read(data.path()), chosen);
    assert_eq!(BackupRecord::read(data.path()), BackupRecord::default());
}

#[tokio::test]
async fn a_library_that_became_empty_is_still_checked_so_it_is_never_late() {
    let library = TestLibrary::with_a_folder("job-emptied").await;
    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    library.unlink_folders().await;

    let nothing = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 30 * DAY_MS);
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS + 31 * DAY_MS);

    assert_eq!(nothing, BackupRun::NothingToBackUp);
    assert_eq!(
        library.record().checked_at_ms,
        Some(FIRST_RUN_MS + 30 * DAY_MS)
    );
    assert!(!status.late);
}

#[tokio::test]
async fn a_run_that_waited_for_the_turn_reads_what_the_run_before_it_recorded() {
    let library = TestLibrary::with_a_folder("job-race").await;

    let waited = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        || {
            let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
            assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
            Some(())
        },
    );

    assert_eq!(waited, BackupRun::NotDue);
    assert_eq!(library.private_names().len(), 1);
}
