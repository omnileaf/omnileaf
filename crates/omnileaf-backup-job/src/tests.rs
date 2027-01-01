use std::{
    cell::Cell,
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::Mutex,
};

use omnileaf_db::{
    Config, Database,
    catalog::{AndroidTree, RootLocator, TreeUri, set_home_root},
};
use omnileaf_engine::{FolderKind, Library, LibraryBackup, SystemClock};
use omnileaf_testkit::{ScratchFolder, write_sample_library};

use crate::{
    AutomaticBackups, BackupFolder, BackupPlace, BackupRecord, BackupRun, BackupSettingsChange,
    BackupStatus, Every, FailureKind, FolderProblemKind, HomeFolders, Keep, ListedFile, Making,
    PRIVATE_FOLDER, PathFolder, SharedTurn, back_up_if_due,
};

mod chosen_folder;
mod late_names;
mod lost_names;

const HOUR_MS: i64 = 3_600_000;
const DAY_MS: i64 = 24 * HOUR_MS;
const FIRST_RUN_MS: i64 = 1_797_775_320_000;
const HOME_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FHome";

/// A home folder Android no longer lets the app reach: every step fails, as the Kotlin side answers then.
struct GoneFolder;

impl BackupFolder for GoneFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        Err(io::ErrorKind::PermissionDenied.into())
    }

    fn put(&self, _name: &str, _bytes: &[u8]) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }

    fn read(&self, _name: &str, _limit: u64) -> io::Result<Vec<u8>> {
        Err(io::ErrorKind::PermissionDenied.into())
    }

    fn rename(&self, _from: &str, _to: &str) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }

    fn delete(&self, _name: &str) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

/// A folder on disk that answers as one reached through Android does: a file that is missing is only one that was not read, renamed or deleted, and listing makes no folder.
struct ProviderFolder(PathBuf);

impl ProviderFolder {
    fn unanswered(error: &io::Error) -> io::Error {
        io::Error::other(format!("the documents provider did not do it: {error}"))
    }
}

impl BackupFolder for ProviderFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        if self.0.exists() {
            PathFolder(self.0.clone()).files()
        } else {
            Ok(Vec::new())
        }
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        PathFolder(self.0.clone())
            .put(name, bytes)
            .map_err(|error| Self::unanswered(&error))
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        PathFolder(self.0.clone())
            .read(name, limit)
            .map_err(|error| Self::unanswered(&error))
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        PathFolder(self.0.clone())
            .rename(from, to)
            .map_err(|error| Self::unanswered(&error))
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        PathFolder(self.0.clone())
            .delete(name)
            .map_err(|error| Self::unanswered(&error))
    }
}

struct NoHomeFolders;

impl HomeFolders for NoHomeFolders {
    fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(GoneFolder)
    }

    fn chosen(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(GoneFolder)
    }
}

/// The home folder's Backups folder as a folder on disk, gone while `reachable` is off.
struct HomeBackups {
    folder: PathBuf,
    reachable: Cell<bool>,
    asked_for: Cell<Option<String>>,
}

impl HomeBackups {
    fn in_scratch(scratch: &ScratchFolder) -> Self {
        Self {
            folder: scratch.path().join("Backups"),
            reachable: Cell::new(true),
            asked_for: Cell::new(None),
        }
    }

    fn names(&self) -> Vec<String> {
        names_in(&self.folder)
    }
}

impl HomeFolders for HomeBackups {
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        self.asked_for.set(Some(tree.to_owned()));
        if self.reachable.get() {
            Box::new(ProviderFolder(self.folder.clone()))
        } else {
            Box::new(GoneFolder)
        }
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        self.backups_in(tree)
    }
}

/// Keeps only half of each file, so reading a backup back fails as it does on a provider that cuts files.
struct UnreadableFolder(ProviderFolder);

impl BackupFolder for UnreadableFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.0.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        fs::create_dir_all(&self.0.0)?;
        fs::write(self.0.0.join(name), &bytes[..bytes.len() / 2])?;
        Err(io::Error::other(
            "the file read back differs from what was written",
        ))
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

#[derive(Clone, Copy)]
enum RefusedStep {
    OpeningForWriting,
    Renaming,
}

/// A documents provider that lists and deletes but refuses one step for good, as the Kotlin side reports such a provider.
struct RefusingFolder {
    inner: ProviderFolder,
    refuses: RefusedStep,
}

impl BackupFolder for RefusingFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        match self.refuses {
            RefusedStep::OpeningForWriting => Err(io::ErrorKind::Unsupported.into()),
            RefusedStep::Renaming => self.inner.put(name, bytes),
        }
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        match self.refuses {
            RefusedStep::OpeningForWriting => self.inner.rename(from, to),
            RefusedStep::Renaming => Err(io::ErrorKind::Unsupported.into()),
        }
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

struct Fixed<'a>(&'a dyn BackupFolder);

impl HomeFolders for Fixed<'_> {
    fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(Borrowed(self.0))
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        self.backups_in(tree)
    }
}

struct Borrowed<'a>(&'a dyn BackupFolder);

impl BackupFolder for Borrowed<'_> {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.0.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.0.put(name, bytes)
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

    fn delete_if_holds(&self, name: &str, contents: &crate::Contents) -> io::Result<()> {
        self.0.delete_if_holds(name, contents)
    }
}

/// A turn always free, with no restore ever begun.
struct FreeTurn;

impl SharedTurn for FreeTurn {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        Some(())
    }

    fn take(&self) {}

    fn restores_begun(&self) -> u64 {
        0
    }
}

/// A turn a restore or another backup always holds.
struct HeldTurn;

impl SharedTurn for HeldTurn {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        None
    }

    fn take(&self) {
        panic!("a turn always held is never given");
    }

    fn restores_begun(&self) -> u64 {
        0
    }
}

/// Runs another whole backup run before granting the turn, as a run that waited for it would find.
struct RunsFirst<F: Fn()>(F);

impl<F: Fn()> SharedTurn for RunsFirst<F> {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        (self.0)();
        Some(())
    }

    fn take(&self) {
        (self.0)();
    }

    fn restores_begun(&self) -> u64 {
        0
    }
}

struct MutexTurn<'a>(&'a Mutex<()>);

impl<'a> SharedTurn for MutexTurn<'a> {
    type Held = std::sync::MutexGuard<'a, ()>;

    fn try_take(&self) -> Option<Self::Held> {
        self.0.try_lock().ok()
    }

    fn take(&self) -> Self::Held {
        self.0.lock().unwrap()
    }

    fn restores_begun(&self) -> u64 {
        0
    }
}

/// A turn free when the run takes it, with a restore beginning while the run works on the folders.
struct RestoredDuringTheRun(Cell<u64>);

impl SharedTurn for RestoredDuringTheRun {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        Some(())
    }

    fn take(&self) {}

    fn restores_begun(&self) -> u64 {
        let begun = self.0.get();
        self.0.set(begun + 1);
        begun
    }
}

/// A restore that begins and ends while the run waits for the turn, so the run reads the restored library and its backup stands.
struct RestoredBeforeTheTurn(Cell<u64>);

impl SharedTurn for RestoredBeforeTheTurn {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        self.0.set(self.0.get() + 1);
        Some(())
    }

    fn take(&self) {
        self.0.set(self.0.get() + 1);
    }

    fn restores_begun(&self) -> u64 {
        self.0.get()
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
        self.home_at(HOME_TREE).await;
    }

    async fn home_at(&self, tree: &str) {
        let tree = tree.to_owned();
        let database = Database::open(&Config {
            path: self.data.path().join("library.sqlite"),
            backup_dir: self.data.path().join("migrations"),
            mmap_size_bytes: 0,
        })
        .unwrap();
        let tree = AndroidTree::new(
            TreeUri::parse(tree).unwrap(),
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
    back_up_if_due(
        library.path(),
        homes,
        &making_at(now_ms),
        &Mutex::new(()),
        &FreeTurn,
    )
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
async fn reports_the_current_destination_before_it_has_written_a_backup() {
    let library = TestLibrary::empty("job-destination").await;
    let private = BackupStatus::read(library.path(), FIRST_RUN_MS);

    library.home_on_android().await;
    let picked = BackupStatus::read(library.path(), FIRST_RUN_MS);
    library.link_folder("Shelf").await;
    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    let fallback = BackupStatus::read(library.path(), FIRST_RUN_MS);

    assert_eq!(private.last_backup, None);
    assert_eq!(private.destination, BackupPlace::InsideApp);
    assert_eq!(picked.last_backup, None);
    assert_eq!(picked.destination, BackupPlace::HomeBackups);
    assert_eq!(fallback.destination, BackupPlace::InsideApp);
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
async fn tells_of_an_automatic_run_that_is_due_and_how_it_ended() {
    use crate::AutomaticRun;

    let library = TestLibrary::with_a_folder("job-telling").await;
    let told_at = |now_ms: i64| {
        let told = Mutex::new(Vec::new());
        crate::back_up_if_due_telling(
            library.path(),
            &NoHomeFolders,
            &making_at(now_ms),
            (&Mutex::new(()), &FreeTurn),
            |step| told.lock().unwrap().push(step),
        );
        told.into_inner().unwrap()
    };

    let due = told_at(FIRST_RUN_MS);
    let too_soon = told_at(FIRST_RUN_MS + HOUR_MS);

    assert_eq!(
        due,
        [
            AutomaticRun::Began,
            AutomaticRun::Ended(BackupRun::Written(BackupPlace::InsideApp)),
        ]
    );
    assert!(too_soon.is_empty());
}

struct PanickingFolders;

impl HomeFolders for PanickingFolders {
    fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
        panic!("the folder's provider panics")
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        self.backups_in(tree)
    }
}

#[tokio::test]
async fn an_automatic_run_that_panics_is_told_as_ended() {
    use crate::AutomaticRun;

    let library = TestLibrary::with_a_folder("job-telling-panic").await;
    library.home_on_android().await;
    let told = Mutex::new(Vec::new());

    let run = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        crate::back_up_if_due_telling(
            library.path(),
            &PanickingFolders,
            &making_at(FIRST_RUN_MS),
            (&Mutex::new(()), &FreeTurn),
            |step| told.lock().unwrap().push(step),
        )
    }));

    assert!(run.is_err());
    assert_eq!(
        told.into_inner().unwrap(),
        [
            AutomaticRun::Began,
            AutomaticRun::Ended(BackupRun::Failed(FailureKind::Crashed)),
        ]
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
        &Mutex::new(()),
        &HeldTurn,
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
        &Mutex::new(()),
        &crate::EngineTurn,
    );
    drop(restoring);

    assert_eq!(skipped, BackupRun::Busy);
    assert!(library.private_names().is_empty());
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
fn the_status_tells_when_backups_began_to_fail_find_no_folder_or_run_late() {
    let weekly = AutomaticBackups {
        every: Every::Week,
        ..AutomaticBackups::default()
    };
    let backed_up = BackupRecord {
        last_success: Some(crate::record::LastSuccess {
            at_ms: FIRST_RUN_MS,
            place: BackupPlace::InsideApp,
            folder: None,
            location: None,
            file: "omnileaf-backup".to_owned(),
            digest: String::new(),
        }),
        checked_at_ms: Some(FIRST_RUN_MS),
        ..BackupRecord::default()
    };
    let failing = BackupRecord {
        last_failure: Some(crate::LastFailure {
            at_ms: FIRST_RUN_MS + 7 * DAY_MS,
            kind: FailureKind::Unwritable,
        }),
        attempting_since_ms: Some(FIRST_RUN_MS + 6 * DAY_MS),
        ..backed_up.clone()
    };
    let no_folder = BackupRecord {
        folder_problem: Some(crate::record::FolderProblem {
            kind: FolderProblemKind::Unreachable,
            since_ms: FIRST_RUN_MS + 5 * DAY_MS,
            tree: HOME_TREE.to_owned(),
        }),
        ..failing.clone()
    };

    let fresh = BackupStatus::of(weekly, &backed_up, FIRST_RUN_MS + 6 * DAY_MS);
    let failed_once = BackupStatus::of(weekly, &failing, FIRST_RUN_MS + 7 * DAY_MS);
    let folder_first = BackupStatus::of(weekly, &no_folder, FIRST_RUN_MS + 7 * DAY_MS);
    let late = BackupStatus::of(
        AutomaticBackups::default(),
        &backed_up,
        FIRST_RUN_MS + 4 * DAY_MS,
    );

    assert_eq!(fresh.stopped_since_ms, None);
    assert_eq!(
        failed_once.stopped_since_ms,
        Some(FIRST_RUN_MS + 6 * DAY_MS)
    );
    assert_eq!(
        folder_first.stopped_since_ms,
        Some(FIRST_RUN_MS + 5 * DAY_MS)
    );
    assert!(late.late);
    assert_eq!(late.stopped_since_ms, Some(FIRST_RUN_MS + 3 * DAY_MS));
}

#[test]
fn backups_that_were_turned_off_do_not_count_as_failing() {
    let data = ScratchFolder::new("job-failing-since");
    let failed = BackupRecord {
        last_failure: Some(crate::LastFailure {
            at_ms: FIRST_RUN_MS,
            kind: FailureKind::Unwritable,
        }),
        ..BackupRecord::default()
    };
    failed.save(data.path()).unwrap();

    let failing_since = [true, false].map(|on| {
        let settings = AutomaticBackups {
            on,
            ..AutomaticBackups::default()
        };
        settings.save(data.path()).unwrap();
        crate::failing_since_ms(data.path(), FIRST_RUN_MS)
    });

    assert_eq!(failing_since, [Some(FIRST_RUN_MS), None]);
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
        &Mutex::new(()),
        &RunsFirst(|| {
            let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
            assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
        }),
    );

    assert_eq!(waited, BackupRun::NotDue);
    assert_eq!(library.private_names().len(), 1);
}

/// Runs a day apart, each after linking one more folder so the library changed, returning the files written.
async fn backed_up_daily(library: &TestLibrary, homes: &dyn HomeFolders, days: i64) -> Vec<String> {
    let mut written = Vec::new();
    for day in 0..days {
        if day > 0 {
            library.link_folder(&format!("Shelf {day}")).await;
        }
        let run = run_at(library, homes, FIRST_RUN_MS + day * DAY_MS);
        assert!(matches!(run, BackupRun::Written(_)), "day {day}: {run:?}");
        written.push(library.record().last_success.unwrap().file);
    }
    written
}

#[tokio::test]
async fn writes_into_the_home_folder_s_backups_and_falls_back_inside_the_app_when_it_is_gone() {
    let library = TestLibrary::with_a_folder("job-home").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-home-backups");
    let home = HomeBackups::in_scratch(&scratch);

    let in_home = run_at(&library, &home, FIRST_RUN_MS);
    home.reachable.set(false);
    library.link_folder("Another shelf").await;
    let gone = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    library.link_folder("Third shelf").await;
    let still_gone = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);
    let problem = library.record().folder_problem;
    home.reachable.set(true);
    library.link_folder("Fourth shelf").await;
    let back = run_at(&library, &home, FIRST_RUN_MS + 3 * DAY_MS);

    assert_eq!(home.asked_for.take().as_deref(), Some(HOME_TREE));
    assert_eq!(in_home, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(gone, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(still_gone, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        problem.map(|problem| (problem.kind, problem.since_ms)),
        Some((FolderProblemKind::Unreachable, FIRST_RUN_MS + DAY_MS))
    );
    assert_eq!(back, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(library.record().folder_problem, None);
    assert_eq!(home.names().len(), 4);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn a_home_backups_folder_that_cannot_be_made_sends_the_backup_inside_the_app() {
    let library = TestLibrary::with_a_folder("job-in-the-way").await;
    library.home_on_android().await;
    let not_a_folder = ScratchFolder::new("job-in-the-way-home");
    let file_in_the_way = not_a_folder.write("Backups", b"not a folder");
    let blocked = ProviderFolder(file_in_the_way);

    let run = run_at(&library, &Fixed(&blocked), FIRST_RUN_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        library.record().folder_problem.map(|problem| problem.kind),
        Some(FolderProblemKind::Unreachable)
    );
}

#[tokio::test]
async fn an_unchanged_library_is_backed_up_again_once_its_last_backup_is_gone() {
    let library = TestLibrary::with_a_folder("job-deleted").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-deleted-home");
    let home = HomeBackups::in_scratch(&scratch);
    run_at(&library, &home, FIRST_RUN_MS);
    let unchanged = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    fs::remove_dir_all(&home.folder).unwrap();

    let after_deleting = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(after_deleting, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(home.names().len(), 1);
}

#[tokio::test]
async fn an_unchanged_library_moves_back_to_the_home_folder_once_it_can_be_reached() {
    let library = TestLibrary::with_a_folder("job-returned").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-returned-home");
    let home = HomeBackups::in_scratch(&scratch);
    home.reachable.set(false);
    let inside = run_at(&library, &home, FIRST_RUN_MS);
    let unchanged_while_gone = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    home.reachable.set(true);

    let returned = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(inside, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(unchanged_while_gone, BackupRun::Unchanged);
    assert_eq!(returned, BackupRun::Unchanged);
    let record = library.record();
    assert_eq!(record.folder_problem, None);
    assert_eq!(
        record.last_success.map(|success| success.place),
        Some(BackupPlace::HomeBackups)
    );
    assert_eq!(home.names().len(), 1);
    assert!(library.private_names().is_empty());
}

/// Whose home folder was gone for the runs of `days` days, and what each wrote inside the app.
async fn kept_inside(library: &TestLibrary, from: i64, days: i64) -> Vec<String> {
    let inside = backed_up_later(library, &NoHomeFolders, from, days).await;
    assert_eq!(library.private_names(), inside);
    inside
}

fn recorded_in(library: &TestLibrary, place: BackupPlace) -> Vec<(String, i64)> {
    library
        .record()
        .written
        .into_iter()
        .filter(|kept| kept.place == place)
        .map(|kept| (kept.file, kept.at_ms))
        .collect()
}

#[tokio::test]
async fn backups_kept_inside_the_app_move_to_the_home_folder_with_their_own_dates_once_it_is_back()
{
    let (library, scratch) = keeping_three("job-brought-home").await;
    let home = HomeBackups::in_scratch(&scratch);
    let first = backed_up_by_hand(&library, &home, 0..3);
    let inside = kept_inside(&library, 3, 2).await;

    let returned = run_at(&library, &home, FIRST_RUN_MS + 5 * DAY_MS);

    assert_eq!(returned, BackupRun::Unchanged);
    assert!(library.private_names().is_empty());
    let kept = [&first[2..], &inside[..]].concat();
    assert_eq!(home.names(), kept);
    assert!(kept.iter().all(|name| reads_back(&home.folder.join(name))));
    let dated: Vec<(String, i64)> = kept
        .into_iter()
        .zip((2..5).map(|day| FIRST_RUN_MS + day * DAY_MS))
        .collect();
    assert_eq!(recorded_in(&library, BackupPlace::HomeBackups), dated);
    assert!(recorded_in(&library, BackupPlace::InsideApp).is_empty());
    let recent = crate::recent(library.path(), &home, "Sample Phone");
    assert_eq!(
        recent.iter().map(|backup| backup.at_ms).collect::<Vec<_>>(),
        dated
            .iter()
            .rev()
            .map(|(_, at_ms)| *at_ms)
            .collect::<Vec<_>>()
    );
}

#[tokio::test]
async fn a_run_stopped_anywhere_while_moving_backups_home_loses_none_and_leaves_none_twice() {
    let mut stopped = 0;
    for step in 0.. {
        let (library, scratch) = keeping_three("job-stopped-moving").await;
        let path = scratch.path().join("Backups");
        let folder = StoppableFolder::new(path.clone());
        let inside = kept_inside(&library, 0, 3).await;

        let ended = folder.run_stopped_at(&library, Some(step), FIRST_RUN_MS + 3 * DAY_MS);
        let kept_somewhere: std::collections::BTreeSet<String> = library
            .private_names()
            .into_iter()
            .chain(names_in(&path))
            .filter(|name| crate::names::name_of_partial(name).is_none())
            .collect();
        folder.run_stopped_at(&library, None, FIRST_RUN_MS + 4 * DAY_MS);

        assert!(
            kept_somewhere.into_iter().eq(inside.clone()),
            "stopped at {step}"
        );
        assert_eq!(names_in(&path), inside, "stopped at {step}");
        assert!(library.private_names().is_empty(), "stopped at {step}");
        let recorded = recorded_in(&library, BackupPlace::HomeBackups);
        assert!(
            recorded.into_iter().map(|(name, _)| name).eq(inside),
            "stopped at {step}"
        );
        assert!(library.record().unfinished.is_empty());
        if ended.is_some() {
            break;
        }
        stopped += 1;
    }
    assert!(stopped >= 7, "stopped at {stopped} steps of moving");
}

#[tokio::test]
async fn a_run_stopped_before_or_after_deleting_what_it_moved_is_finished_by_the_next() {
    for is_deleted in [false, true] {
        let (library, scratch) = keeping_three("job-moved-twice").await;
        let home = HomeBackups::in_scratch(&scratch);
        let inside = kept_inside(&library, 0, 2).await;
        let first = library.record().written.first().cloned().unwrap();
        let bytes = fs::read(library.path().join(PRIVATE_FOLDER).join(&first.file)).unwrap();
        run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);
        let mut record = library.record();
        record.written.insert(1, first.clone());
        record.save(library.path()).unwrap();
        if !is_deleted {
            fs::write(library.path().join(PRIVATE_FOLDER).join(&first.file), bytes).unwrap();
        }

        run_at(&library, &home, FIRST_RUN_MS + 3 * DAY_MS);

        assert_eq!(home.names(), inside, "deleted: {is_deleted}");
        assert!(library.private_names().is_empty(), "deleted: {is_deleted}");
        assert!(recorded_in(&library, BackupPlace::InsideApp).is_empty());
        let recorded = recorded_in(&library, BackupPlace::HomeBackups);
        assert!(recorded.into_iter().map(|(name, _)| name).eq(inside));
    }
}

#[tokio::test]
async fn a_file_inside_the_app_that_is_not_the_backup_written_there_is_neither_moved_nor_deleted() {
    let (library, scratch) = keeping_three("job-not-moved").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 2).await;
    let changed = library.path().join(PRIVATE_FOLDER).join(&inside[0]);
    fs::write(&changed, b"something else").unwrap();

    run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(home.names(), inside[1..]);
    assert_eq!(fs::read(&changed).unwrap(), b"something else");
}

#[tokio::test]
async fn backups_stay_inside_the_app_while_the_home_folder_takes_no_files() {
    let (library, scratch) = keeping_three("job-still-offline").await;
    let folder = FlakyFolder {
        inner: ProviderFolder(scratch.path().join("Backups")),
        failing: Cell::new(true),
    };
    let inside = kept_inside(&library, 0, 2).await;

    let offline = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * DAY_MS);
    let still_inside = library.private_names();
    folder.failing.set(false);
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 3 * DAY_MS);

    assert_eq!(offline, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(still_inside[..2], inside);
    assert_eq!(folder.names().unwrap().len(), 3);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn slow_renames_while_moving_backups_home_leave_no_backup_twice_and_none_untracked() {
    let (library, scratch) = keeping_three("job-slow-moving").await;
    let path = scratch.path().join("Backups");
    let folder = UnheardRename {
        inner: ProviderFolder(path.clone()),
        ends: Cell::new(RenameEnds::TimedOut),
    };
    let inside = kept_inside(&library, 0, 1).await;

    for day in 1..4 {
        run_at(&library, &Fixed(&folder), FIRST_RUN_MS + day * DAY_MS);
    }
    folder.ends.set(RenameEnds::Heard);
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 4 * DAY_MS);

    let kept = names_in(&path);
    assert!(kept.contains(&inside[0]), "{kept:?}");
    assert!(kept.len() <= 3, "{kept:?}");
    assert!(!kept.iter().any(|name| name.contains("-2.")), "{kept:?}");
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.into_iter().map(|(name, _)| name).eq(kept));
    assert!(library.record().unfinished.is_empty());
}

/// Gives up on naming a file, and names it only once the file is to be deleted for the second time, as a provider slow with both.
struct RenamedAtTheLast {
    inner: ProviderFolder,
    pending: Cell<Option<(String, String)>>,
    deletes: Cell<usize>,
}

impl BackupFolder for RenamedAtTheLast {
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
        if self.deletes.get() > 0 {
            return self.inner.rename(from, to);
        }
        self.pending.set(Some((from.to_owned(), to.to_owned())));
        Err(io::Error::other("the provider took too long"))
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.deletes.set(self.deletes.get() + 1);
        if self.deletes.get() == 1 {
            return Err(io::Error::other("the provider took too long"));
        }
        if let Some((from, to)) = self.pending.take() {
            self.inner.rename(&from, &to)?;
        }
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_backup_named_just_as_its_partial_is_deleted_is_still_found_by_the_next_run() {
    let (library, scratch) = keeping_three("job-late-moving").await;
    let path = scratch.path().join("Backups");
    let folder = RenamedAtTheLast {
        inner: ProviderFolder(path.clone()),
        pending: Cell::new(None),
        deletes: Cell::new(0),
    };
    kept_inside(&library, 0, 1).await;

    for day in 1..3 {
        run_at(&library, &Fixed(&folder), FIRST_RUN_MS + day * DAY_MS);
    }

    let kept = names_in(&path);
    assert_eq!(kept.len(), 2, "{kept:?}");
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.into_iter().map(|(name, _)| name).eq(kept));
    assert!(library.private_names().is_empty());
}

/// Names a file late, answering that it did not, and lists nothing from then on while `offline`.
struct GoneAfterRename {
    inner: UnheardRename,
    offline: Cell<bool>,
    renames: Cell<usize>,
}

impl BackupFolder for GoneAfterRename {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        if self.offline.get() && self.renames.get() > 0 {
            return Err(io::Error::other("the provider is offline"));
        }
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.renames.set(self.renames.get() + 1);
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_home_folder_that_can_no_longer_be_listed_after_a_slow_rename_gets_no_more_that_run() {
    let (library, scratch) = keeping_three("job-gone-moving").await;
    let path = scratch.path().join("Backups");
    let folder = GoneAfterRename {
        inner: UnheardRename {
            inner: ProviderFolder(path.clone()),
            ends: Cell::new(RenameEnds::TimedOut),
        },
        offline: Cell::new(true),
        renames: Cell::new(0),
    };
    let inside = kept_inside(&library, 0, 1).await;
    library.link_folder("Another shelf").await;

    let ended = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);
    let renames = folder.renames.get();
    let problem = library.record().folder_problem.map(|problem| problem.kind);
    folder.offline.set(false);
    folder.inner.ends.set(RenameEnds::Heard);
    run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(ended, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(renames, 1);
    assert_eq!(problem, Some(FolderProblemKind::Unreachable));
    let kept = names_in(&path);
    assert_eq!(kept.len(), 2, "{kept:?}");
    assert_eq!(kept[0], inside[0]);
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert!(recorded.into_iter().map(|(name, _)| name).eq(kept));
    assert!(library.private_names().is_empty());
}

/// Why the record of a backup brought home does not reach the disk.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Unrecorded {
    NotSaved,
    #[cfg(unix)]
    FolderNotSynced,
}

impl Unrecorded {
    const EACH: &[Self] = &[
        Self::NotSaved,
        #[cfg(unix)]
        Self::FolderNotSynced,
    ];

    fn set(self, data_folder: &Path, is_failing: bool) {
        match self {
            Self::NotSaved => {
                let in_the_way = data_folder.join("automatic-backup-record.json.partial");
                if is_failing {
                    fs::create_dir(in_the_way).unwrap();
                } else {
                    fs::remove_dir(in_the_way).unwrap();
                }
            }
            #[cfg(unix)]
            Self::FolderNotSynced => {
                use std::os::unix::fs::PermissionsExt;
                let mode = if is_failing { 0o300 } else { 0o700 };
                fs::set_permissions(data_folder, fs::Permissions::from_mode(mode)).unwrap();
            }
        }
    }
}

/// Names a file and then stops the record in `data_folder` from reaching the disk, once.
struct UnrecordedAfterRename<'a> {
    inner: ProviderFolder,
    data_folder: &'a Path,
    why: Cell<Option<Unrecorded>>,
}

impl BackupFolder for UnrecordedAfterRename<'_> {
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
        self.inner.rename(from, to)?;
        if let Some(why) = self.why.take() {
            why.set(self.data_folder, true);
        }
        Ok(())
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_backup_moved_home_stays_inside_until_the_record_of_its_copy_is_on_the_disk() {
    for &why in Unrecorded::EACH {
        let (library, scratch) = keeping_three("job-unrecorded-moving").await;
        let path = scratch.path().join("Backups");
        let folder = UnrecordedAfterRename {
            inner: ProviderFolder(path.clone()),
            data_folder: library.path(),
            why: Cell::new(Some(why)),
        };
        let inside = kept_inside(&library, 0, 2).await;

        run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 2 * DAY_MS);
        why.set(library.path(), false);
        let still_inside = library.private_names();
        run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 3 * DAY_MS);

        assert_eq!(still_inside, inside, "{why:?}");
        let home = names_in(&path);
        assert!(home.starts_with(&inside), "{why:?}: {home:?}");
        assert!(library.private_names().is_empty(), "{why:?}");
        let recorded = recorded_in(&library, BackupPlace::HomeBackups);
        assert!(recorded.into_iter().map(|(name, _)| name).eq(home));
    }
}

/// A turn free when the run takes it, and wanted by a restore ever after.
struct WantedAtOnce(Cell<bool>);

impl SharedTurn for WantedAtOnce {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        self.0.replace(false).then_some(())
    }

    fn take(&self) {}

    fn restores_begun(&self) -> u64 {
        0
    }
}

#[tokio::test]
async fn moving_backups_home_waits_for_a_later_run_once_a_restore_waits() {
    let (library, scratch) = keeping_three("job-restore-waits").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 2).await;

    back_up_if_due(
        library.path(),
        &home,
        &making_at(FIRST_RUN_MS + 2 * DAY_MS),
        &Mutex::new(()),
        &WantedAtOnce(Cell::new(true)),
    );
    let while_waiting = library.private_names();
    run_at(&library, &home, FIRST_RUN_MS + 3 * DAY_MS);

    assert_eq!(while_waiting, inside);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn reaching_the_home_folder_again_clears_its_problem_even_when_nothing_changed() {
    let library = TestLibrary::with_a_folder("job-clears").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-clears-home");
    let home = HomeBackups::in_scratch(&scratch);
    run_at(&library, &home, FIRST_RUN_MS);
    home.reachable.set(false);
    library.link_folder("Another shelf").await;
    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    home.reachable.set(true);
    fs::create_dir_all(&home.folder).unwrap();
    let mut record = library.record();
    let inside = record.last_success.clone().unwrap();
    record.last_success = Some(crate::LastSuccess {
        place: BackupPlace::HomeBackups,
        ..inside.clone()
    });
    for kept in &mut record.written {
        kept.place = BackupPlace::HomeBackups;
        kept.folder = Some(HOME_TREE.to_owned());
    }
    record.save(library.path()).unwrap();
    fs::copy(
        library.path().join(PRIVATE_FOLDER).join(&inside.file),
        home.folder.join(&inside.file),
    )
    .unwrap();

    let unchanged = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(library.record().folder_problem, None);
}

#[tokio::test]
async fn prunes_only_backups_this_device_wrote_and_keeps_the_number_chosen() {
    let library = TestLibrary::with_a_folder("job-prune").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let scratch = ScratchFolder::new("job-prune-home");
    let home = HomeBackups::in_scratch(&scratch);
    fs::create_dir_all(&home.folder).unwrap();
    let not_ours = [
        "omnileaf-2026-12-01-0900.omnileaf-backup",
        "omnileaf-2026-12-02-0900.omnileaf-backup",
        "omnileaf-before-restore-2026-12-03-0900.omnileaf-backup",
        "omnileaf-2026-12-04-0900.omnileaf-backup.partial",
        "notes.txt",
    ];
    for name in not_ours {
        fs::write(home.folder.join(name), b"not written by this device").unwrap();
    }

    let written = backed_up_daily(&library, &home, 5).await;

    let mut expected: Vec<String> = written[2..].to_vec();
    expected.extend(not_ours.map(str::to_owned));
    expected.sort_unstable();
    assert_eq!(home.names(), expected);
    assert_eq!(library.record().written.len(), 3);
}

/// Changes the settings as a backup is being written, as someone on the page may.
struct ChangingFolder<'a> {
    inner: PathFolder,
    data: &'a Path,
    change: Cell<BackupSettingsChange>,
}

impl BackupFolder for ChangingFolder<'_> {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.change.take().save(self.data)?;
        self.inner.put(name, bytes)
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
async fn a_change_made_during_a_run_counts_from_the_next_one() {
    let library = TestLibrary::with_a_folder("job-changed-midway").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-changed-midway-home");
    let folder = ChangingFolder {
        inner: PathFolder(scratch.path().join("Backups")),
        data: library.path(),
        change: Cell::default(),
    };
    let kept = || names_in(&scratch.path().join("Backups")).len();
    backed_up_by_hand(&library, &Fixed(&folder), 0..4);

    folder.change.set(BackupSettingsChange {
        on: Some(false),
        every: Some(Every::Week),
        keep: Some(Keep::Three),
    });
    library.link_folder("Fifth shelf").await;
    let during = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 4 * DAY_MS);
    let kept_during = kept();
    library.link_folder("Sixth shelf").await;
    let once_off = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + 20 * DAY_MS);
    let by_hand = now_at(&library, &Fixed(&folder), FIRST_RUN_MS + 21 * DAY_MS);

    assert_eq!(during, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(kept_during, 5);
    assert_eq!(
        AutomaticBackups::read(library.path()),
        AutomaticBackups {
            on: false,
            every: Every::Week,
            keep: Keep::Three,
        }
    );
    assert_eq!(once_off, BackupRun::Off);
    assert_eq!(by_hand, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(kept(), 3);
}

/// A home folder on Android whose Backups folder keeps three automatic backups.
async fn keeping_three(name: &str) -> (TestLibrary, ScratchFolder) {
    let library = TestLibrary::with_a_folder(name).await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    (library, ScratchFolder::new(&format!("{name}-home")))
}

/// Backs up by hand a day apart, changed or not, returning the files written.
fn backed_up_by_hand(
    library: &TestLibrary,
    homes: &dyn HomeFolders,
    days: std::ops::Range<i64>,
) -> Vec<String> {
    days.map(|day| {
        let run = now_at(library, homes, FIRST_RUN_MS + day * DAY_MS);
        assert!(matches!(run, BackupRun::Written(_)), "day {day}: {run:?}");
        library.record().last_success.unwrap().file
    })
    .collect()
}

/// Links a folder and backs up a day apart, from `from` for `days` days, returning the files written.
async fn backed_up_later(
    library: &TestLibrary,
    homes: &dyn HomeFolders,
    from: i64,
    days: i64,
) -> Vec<String> {
    let mut written = Vec::new();
    for day in from..from + days {
        library.link_folder(&format!("Later shelf {day}")).await;
        let run = run_at(library, homes, FIRST_RUN_MS + day * DAY_MS);
        assert!(matches!(run, BackupRun::Written(_)), "day {day}: {run:?}");
        written.push(library.record().last_success.unwrap().file);
    }
    written
}

#[tokio::test]
async fn a_copy_saved_over_an_automatic_backup_is_never_pruned_or_counted() {
    for saved_over in [0, 2] {
        let (library, scratch) = keeping_three("job-saved-over").await;
        let home = HomeBackups::in_scratch(&scratch);
        let written = backed_up_daily(&library, &home, 3).await;
        let by_hand = home.folder.join(&written[saved_over]);
        fs::write(&by_hand, b"a copy saved by hand").unwrap();

        let next = backed_up_later(&library, &home, 3, 1).await;
        let after_one = home.names();
        let later = backed_up_later(&library, &home, 4, 3).await;

        let mut all: Vec<String> = written.iter().chain(&next).cloned().collect();
        all.sort_unstable();
        assert_eq!(after_one, all, "saved over {saved_over}");
        let mut expected = later.clone();
        expected.push(written[saved_over].clone());
        expected.sort_unstable();
        assert_eq!(home.names(), expected, "saved over {saved_over}");
        assert_eq!(fs::read(&by_hand).unwrap(), b"a copy saved by hand");
        assert_eq!(library.record().written.len(), 3);
    }
}

#[tokio::test]
async fn an_unchanged_library_is_backed_up_again_once_a_copy_is_saved_over_its_last_backup() {
    let (library, scratch) = keeping_three("job-last-saved-over").await;
    let home = HomeBackups::in_scratch(&scratch);
    run_at(&library, &home, FIRST_RUN_MS);
    let last = library.record().last_success.unwrap().file;
    fs::write(home.folder.join(&last), b"a copy saved by hand").unwrap();

    let after = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    let unchanged = run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(after, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(home.names().len(), 2);
    assert_eq!(
        fs::read(home.folder.join(last)).unwrap(),
        b"a copy saved by hand"
    );
}

#[tokio::test]
async fn a_backup_the_reader_deleted_is_forgotten_without_an_error() {
    let (library, scratch) = keeping_three("job-reader-deleted").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_daily(&library, &home, 3).await;
    fs::remove_file(home.folder.join(&written[1])).unwrap();

    let next = backed_up_later(&library, &home, 3, 1).await;

    let recorded: Vec<String> = library
        .record()
        .written
        .into_iter()
        .map(|kept| kept.file)
        .collect();
    assert_eq!(
        recorded,
        [written[0].clone(), written[2].clone(), next[0].clone()]
    );
    assert_eq!(home.names(), recorded);
    assert_eq!(library.record().last_failure, None);
}

#[tokio::test]
async fn a_copy_saved_over_a_file_the_next_run_would_tidy_away_stays() {
    let (library, scratch) = keeping_three("job-tidy-saved-over").await;
    let homes = HomeBackups::in_scratch(&scratch);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
    homes.reachable.set(false);
    crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &copy);
    homes.reachable.set(true);
    fs::write(homes.folder.join(&copy.file), b"a copy saved by hand").unwrap();

    let run = run_at(&library, &homes, FIRST_RUN_MS + DAY_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(
        fs::read(homes.folder.join(&copy.file)).unwrap(),
        b"a copy saved by hand"
    );
    assert!(library.record().unfinished.is_empty());
}

#[tokio::test]
async fn a_copy_saved_over_a_safety_copy_outlives_the_restore_it_was_made_for() {
    let (library, scratch) = keeping_three("job-safety-saved-over").await;
    let homes = HomeBackups::in_scratch(&scratch);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
    fs::write(homes.folder.join(&copy.file), b"a copy saved by hand").unwrap();

    crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &copy);

    assert_eq!(homes.names(), [copy.file]);
    let record = library.record();
    assert!(record.unfinished.is_empty());
    assert!(record.before_restore.is_empty());
}

/// Counts the steps taken in a folder and stops the process, as Android may, at the one chosen; a panic stands in for the stop, since nothing after it runs.
struct StoppableFolder {
    inner: ProviderFolder,
    steps: Cell<usize>,
    full_reads: Cell<usize>,
    stops_at: Cell<Option<usize>>,
}

impl StoppableFolder {
    fn new(folder: PathBuf) -> Self {
        Self {
            inner: ProviderFolder(folder),
            steps: Cell::new(0),
            full_reads: Cell::new(0),
            stops_at: Cell::new(None),
        }
    }

    fn step(&self) {
        let step = self.steps.get();
        self.steps.set(step + 1);
        assert_ne!(self.stops_at.get(), Some(step), "{STOPPED}");
    }

    /// Runs the job at `now_ms`, stopping it at step `stops_at`, and answers how it ended unless it was stopped.
    fn run_stopped_at(
        &self,
        library: &TestLibrary,
        stops_at: Option<usize>,
        now_ms: i64,
    ) -> Option<BackupRun> {
        self.steps.set(0);
        self.full_reads.set(0);
        self.stops_at.set(stops_at);
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            run_at(library, &Fixed(self), now_ms)
        }))
        .ok()
    }
}

const STOPPED: &str = "the process was stopped here";
/// Listing the folder, writing the partial and naming it, before the backup is recorded.
const STEPS_TO_WRITE: usize = 3;

impl BackupFolder for StoppableFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.step();
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.step();
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.step();
        self.full_reads.set(self.full_reads.get() + 1);
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.step();
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.step();
        self.inner.delete(name)
    }

    fn delete_if_holds(&self, name: &str, contents: &crate::Contents) -> io::Result<()> {
        self.step();
        self.inner.delete_if_holds(name, contents)
    }
}

#[tokio::test]
async fn a_run_stopped_anywhere_while_pruning_is_recorded_as_done() {
    let (library, scratch) = keeping_three("job-stopped").await;
    let folder = StoppableFolder::new(scratch.path().join("Backups"));
    backed_up_by_hand(&library, &Fixed(&folder), 0..3);

    let mut stopped = 0;
    for step in STEPS_TO_WRITE.. {
        let day = 3 + i64::try_from(step).unwrap();
        library.link_folder(&format!("Later shelf {day}")).await;
        let now_ms = FIRST_RUN_MS + day * DAY_MS;

        let ended = folder.run_stopped_at(&library, Some(step), now_ms);

        let record = library.record();
        assert_eq!(record.checked_at_ms, Some(now_ms), "stopped at {step}");
        assert_eq!(
            record.last_success.map(|success| success.at_ms),
            Some(now_ms)
        );
        if ended.is_some() {
            break;
        }
        stopped += 1;
    }
    assert!(stopped >= 2, "stopped at {stopped} steps of pruning");
}

#[tokio::test]
async fn runs_stopped_while_pruning_never_grow_the_folder_past_one_more_than_kept() {
    let (library, scratch) = keeping_three("job-stopped-again").await;
    let path = scratch.path().join("Backups");
    let folder = StoppableFolder::new(path.clone());
    backed_up_by_hand(&library, &Fixed(&folder), 0..3);
    library.link_folder("The only change").await;

    for day in 3..11 {
        folder.run_stopped_at(
            &library,
            Some(STEPS_TO_WRITE + 1),
            FIRST_RUN_MS + day * DAY_MS,
        );
        assert!(
            names_in(&path).len() <= 4,
            "day {day}: {:?}",
            names_in(&path)
        );
    }
}

#[tokio::test]
async fn pruning_reads_only_the_backup_it_deletes() {
    let (library, scratch) = keeping_three("job-one-read").await;
    let path = scratch.path().join("Backups");
    let folder = StoppableFolder::new(path.clone());
    let written = backed_up_by_hand(&library, &Fixed(&folder), 0..3);
    let reads_below_the_limit = folder.full_reads.get();
    library.choose(AutomaticBackups {
        keep: Keep::Seven,
        ..AutomaticBackups::default()
    });
    backed_up_by_hand(&library, &Fixed(&folder), 3..7);
    fs::write(path.join(&written[2]), b"a copy saved by hand").unwrap();
    library.link_folder("One more").await;

    folder.run_stopped_at(&library, None, FIRST_RUN_MS + 7 * DAY_MS);
    let reads_with_a_copy_saved_over_one = folder.full_reads.get();
    library.link_folder("And another").await;
    folder.run_stopped_at(&library, None, FIRST_RUN_MS + 8 * DAY_MS);

    assert_eq!(reads_below_the_limit, 0);
    assert_eq!(reads_with_a_copy_saved_over_one, 0);
    assert_eq!(folder.full_reads.get(), 1);
    assert_eq!(names_in(&path).len(), 8);
    assert!(names_in(&path).contains(&written[2]));
}

#[tokio::test]
async fn a_copy_saved_over_a_backup_and_just_as_long_is_never_deleted() {
    let (library, scratch) = keeping_three("job-same-size").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..3);
    let by_hand = home.folder.join(&written[0]);
    let as_long = vec![7; fs::read(&by_hand).unwrap().len()];
    fs::write(&by_hand, &as_long).unwrap();

    backed_up_by_hand(&library, &home, 3..7);

    assert_eq!(fs::read(&by_hand).unwrap(), as_long);
    assert_eq!(home.names().len(), 4);
}

#[tokio::test]
async fn backups_made_while_the_clock_ran_ahead_go_in_the_order_they_were_written() {
    let (library, scratch) = keeping_three("job-clock-ahead").await;
    let home = HomeBackups::in_scratch(&scratch);
    backed_up_by_hand(&library, &home, 400..403);

    let real = backed_up_by_hand(&library, &home, 0..4);

    assert_eq!(home.names(), real[1..]);
}

#[tokio::test]
async fn a_backup_that_could_not_be_recorded_is_never_written() {
    let (library, scratch) = keeping_three("job-unrecordable").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..3);
    let in_the_way = library.path().join("automatic-backup-record.json.partial");
    fs::create_dir(&in_the_way).unwrap();

    let runs = (3..6).map(|day| now_at(&library, &home, FIRST_RUN_MS + day * DAY_MS));

    assert!(
        runs.into_iter()
            .all(|run| run == BackupRun::Failed(FailureKind::Unwritable))
    );
    assert_eq!(home.names(), written);
    assert!(library.private_names().is_empty());
    fs::remove_dir(&in_the_way).unwrap();
    let after = now_at(&library, &home, FIRST_RUN_MS + 6 * DAY_MS);
    assert_eq!(after, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(library.record().folder_problem, None);
    assert_eq!(home.names().len(), 3);
}

/// Lists every file as holding nothing, as a provider that tells no size may.
struct UnsizedFolder(ProviderFolder);

impl BackupFolder for UnsizedFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        let mut files = self.0.files()?;
        for file in &mut files {
            file.size = Some(0);
        }
        Ok(files)
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.0.put(name, bytes)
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
async fn a_folder_that_lists_every_size_as_nothing_is_still_pruned() {
    let (library, scratch) = keeping_three("job-unsized").await;
    let folder = UnsizedFolder(ProviderFolder(scratch.path().join("Backups")));

    let written = backed_up_by_hand(&library, &Fixed(&folder), 0..5);

    assert_eq!(names_in(&folder.0.0), written[2..]);
}

/// A provider that stalls on every read, or on every delete, until told to go on, and says when each begins.
struct StallingFolder {
    inner: ProviderFolder,
    begun: std::sync::mpsc::Sender<()>,
    go_on: std::sync::mpsc::Receiver<()>,
    stalls_on: StalledStep,
    reads: Cell<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum StalledStep {
    Reading,
    Deleting,
}

impl StallingFolder {
    fn reach(&self, step: StalledStep) {
        if step == self.stalls_on {
            self.begun.send(()).unwrap();
            self.go_on.recv().unwrap();
        }
    }
}

impl BackupFolder for StallingFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        self.reads.set(self.reads.get() + 1);
        self.reach(StalledStep::Reading);
        self.inner.read(name, limit)
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.reach(StalledStep::Deleting);
        self.inner.delete(name)
    }

    fn delete_if_holds(&self, name: &str, contents: &crate::Contents) -> io::Result<()> {
        self.reach(StalledStep::Deleting);
        self.inner.delete_if_holds(name, contents)
    }
}

#[tokio::test]
async fn a_restore_asked_for_while_a_run_tidies_waits_for_one_step_at_most() {
    waits_for_one_step(StalledStep::Reading, 0, 8).await;
    waits_for_one_step(StalledStep::Deleting, 0, 7).await;
    waits_for_one_step(StalledStep::Reading, 3, 11).await;
}

/// Asks for a restore once a run that settles `unfinished_files` and then prunes five backups has reached its first `step`, after which `left` files stay.
async fn waits_for_one_step(step: StalledStep, unfinished_files: usize, left: usize) {
    let (library, scratch) = keeping_three("job-restore-waits").await;
    let path = scratch.path().join("Backups");
    library.choose(AutomaticBackups {
        keep: Keep::Seven,
        ..AutomaticBackups::default()
    });
    backed_up_by_hand(&library, &Fixed(&ProviderFolder(path.clone())), 0..7);
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    library.link_folder("Before the restore").await;
    let bytes = backup_of(&library).await;
    let mut record = library.record();
    for number in 0..unfinished_files {
        let file = format!("unfinished-{number}.omnileaf-backup.partial");
        fs::write(path.join(&file), &bytes).unwrap();
        record.unfinished.push(crate::KeptBackup {
            place: BackupPlace::HomeBackups,
            folder: Some(HOME_TREE.to_owned()),
            ..unfinished(file, &bytes)
        });
    }
    record.save(library.path()).unwrap();
    let (begun, reading) = std::sync::mpsc::channel();
    let (go_on, told) = std::sync::mpsc::channel();
    let (folder_steps, turn) = (Mutex::new(()), Mutex::new(()));

    let (reads, copy) = std::thread::scope(|threads| {
        let (library, turn, folder_steps, bytes) = (&library, &turn, &folder_steps, &bytes);
        let restore = threads.spawn(move || {
            reading.recv().unwrap();
            let _held = turn.lock().unwrap();
            for _ in 0..8 {
                go_on.send(()).unwrap();
            }
            crate::keep_before_restore(
                library.path(),
                &NoHomeFolders,
                &making_at(FIRST_RUN_MS + 8 * DAY_MS),
                folder_steps,
                bytes,
            )
        });
        let folder = StallingFolder {
            inner: ProviderFolder(path.clone()),
            begun,
            go_on: told,
            stalls_on: step,
            reads: Cell::new(0),
        };
        let run = back_up_if_due(
            library.path(),
            &Fixed(&folder),
            &making_at(FIRST_RUN_MS + 7 * DAY_MS),
            folder_steps,
            &MutexTurn(turn),
        );
        assert_eq!(run, BackupRun::Written(BackupPlace::HomeBackups));
        (folder.reads.get(), restore.join().unwrap())
    });

    assert_eq!(reads, 1);
    assert!(copy.is_ok());
    assert_eq!(names_in(&path).len(), left);
    library.link_folder("After the restore").await;
    run_at(
        &library,
        &Fixed(&ProviderFolder(path.clone())),
        FIRST_RUN_MS + 9 * DAY_MS,
    );
    assert_eq!(names_in(&path).len(), 3);
}

#[test]
fn reads_a_listed_file_s_size_and_name() {
    assert!(ListedFile::parse("folder/Older").unwrap().is_folder);
    assert!(!ListedFile::parse("/Older").unwrap().is_folder);
    let listed = |text| ListedFile::parse(text).map(|file| (file.size, file.name));

    assert_eq!(listed("3/copy").unwrap(), (Some(3), "copy".to_owned()));
    assert_eq!(listed("/a/b").unwrap(), (None, "a/b".to_owned()));
    assert!(listed("copy").is_err());
}

/// Renames a file but answers that it did not, or stops the process, as a rename that outlasts its time limit or a run stopped just after it does.
struct UnheardRename {
    inner: ProviderFolder,
    ends: Cell<RenameEnds>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RenameEnds {
    Heard,
    TimedOut,
    Stopped,
}

impl BackupFolder for UnheardRename {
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
        self.inner.rename(from, to)?;
        match self.ends.get() {
            RenameEnds::Heard => Ok(()),
            RenameEnds::TimedOut => Err(io::Error::other("the provider took too long")),
            RenameEnds::Stopped => panic!("{STOPPED}"),
        }
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_backup_named_but_not_recorded_is_recorded_by_the_next_run_and_pruned_in_its_turn() {
    for ends in [RenameEnds::TimedOut, RenameEnds::Stopped] {
        let (library, scratch) = keeping_three("job-unheard").await;
        library.choose(AutomaticBackups::default());
        let path = scratch.path().join("Backups");
        let folder = UnheardRename {
            inner: ProviderFolder(path.clone()),
            ends: Cell::new(ends),
        };
        for day in 0..5 {
            drop(std::panic::catch_unwind(std::panic::AssertUnwindSafe(
                || now_at(&library, &Fixed(&folder), FIRST_RUN_MS + day * DAY_MS),
            )));
        }
        assert_eq!(names_in(&path).len(), 5, "{ends:?}");
        folder.ends.set(RenameEnds::Heard);
        library.choose(AutomaticBackups {
            keep: Keep::Three,
            ..AutomaticBackups::default()
        });

        let last = backed_up_by_hand(&library, &Fixed(&folder), 5..6);

        let record = library.record();
        let kept = names_in(&path);
        assert_eq!(kept.len(), 3, "{ends:?}");
        assert_eq!(kept.last(), last.first());
        assert!(record.unfinished.is_empty());
        let recorded: Vec<String> = record
            .written
            .into_iter()
            .filter(|backup| backup.place == BackupPlace::HomeBackups)
            .map(|backup| backup.file)
            .collect();
        assert_eq!(recorded, kept, "{ends:?}");
    }
}

/// Refuses to delete one file while `refusing`, as a provider busy with it.
struct UndeletableFolder {
    inner: ProviderFolder,
    name: String,
    refusing: Cell<bool>,
}

impl BackupFolder for UndeletableFolder {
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
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        if self.refusing.get() && name == self.name {
            return Err(io::Error::other("the provider is busy with the file"));
        }
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_backup_copied_to_its_name_before_its_partial_went_is_recorded_once_and_pruned() {
    let (library, scratch) = keeping_three("job-copied-rename").await;
    let path = scratch.path().join("Backups");
    fs::create_dir_all(&path).unwrap();
    let bytes = backup_of(&library).await;
    let name = "omnileaf-2026-12-19-0900.omnileaf-backup";
    let partial = format!("{name}.partial");
    fs::write(path.join(name), &bytes).unwrap();
    fs::write(path.join(&partial), &bytes).unwrap();
    let mut record = library.record();
    record.unfinished.push(crate::KeptBackup {
        place: BackupPlace::HomeBackups,
        folder: Some(HOME_TREE.to_owned()),
        ..unfinished(partial.clone(), &bytes)
    });
    record.save(library.path()).unwrap();
    let folder = UndeletableFolder {
        inner: ProviderFolder(path.clone()),
        name: partial.clone(),
        refusing: Cell::new(true),
    };

    let mut written = backed_up_by_hand(&library, &Fixed(&folder), 0..2);
    let recorded: Vec<String> = library
        .record()
        .written
        .into_iter()
        .map(|kept| kept.file)
        .collect();
    let unsettled = library.record().unfinished.len();
    folder.refusing.set(false);
    written.extend(backed_up_by_hand(&library, &Fixed(&folder), 2..3));

    assert_eq!(
        recorded,
        [name.to_owned(), written[0].clone(), written[1].clone()]
    );
    assert_eq!(unsettled, 1);
    assert!(library.record().unfinished.is_empty());
    assert_eq!(names_in(&path), written);
}

#[tokio::test]
async fn a_safety_copy_named_but_not_recorded_is_listed_and_never_pruned() {
    let (library, scratch) = keeping_three("job-unheard-safety").await;
    let path = scratch.path().join("Backups");
    let folder = UnheardRename {
        inner: ProviderFolder(path.clone()),
        ends: Cell::new(RenameEnds::TimedOut),
    };
    let bytes = backup_of(&library).await;
    keep_copy_at(&library, &Fixed(&folder), FIRST_RUN_MS, &bytes).unwrap();
    let [copy] = names_in(&path).try_into().unwrap();
    folder.ends.set(RenameEnds::Heard);

    backed_up_by_hand(&library, &Fixed(&folder), 1..6);

    assert!(names_in(&path).contains(&copy));
    assert_eq!(names_in(&path).len(), 4);
    let record = library.record();
    assert!(record.unfinished.is_empty());
    assert!(
        record
            .before_restore
            .iter()
            .any(|kept| { kept.file == copy && kept.place == BackupPlace::HomeBackups })
    );
}

#[tokio::test]
async fn a_file_saved_under_the_name_an_unrecorded_backup_was_given_is_not_taken_for_it() {
    let (library, scratch) = keeping_three("job-unheard-saved-over").await;
    let path = scratch.path().join("Backups");
    let folder = UnheardRename {
        inner: ProviderFolder(path.clone()),
        ends: Cell::new(RenameEnds::TimedOut),
    };
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let [named] = names_in(&path).try_into().unwrap();
    let as_long = vec![7; fs::read(path.join(&named)).unwrap().len()];
    fs::write(path.join(&named), &as_long).unwrap();
    folder.ends.set(RenameEnds::Heard);

    backed_up_by_hand(&library, &Fixed(&folder), 1..2);
    let mut recorded = library.record().written.into_iter();
    assert!(!recorded.any(|kept| kept.place == BackupPlace::HomeBackups && kept.file == named));
    backed_up_by_hand(&library, &Fixed(&folder), 2..6);

    assert_eq!(fs::read(path.join(&named)).unwrap(), as_long);
    assert_eq!(names_in(&path).len(), 4);
}

/// Reads nothing while `failing`, as a provider gone offline since it listed the folder, or not the one file `only` names.
struct UnreadFolder {
    inner: ProviderFolder,
    only: Option<String>,
    failing: Cell<bool>,
}

impl BackupFolder for UnreadFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        if self.failing.get() && self.only.as_ref().is_none_or(|only| only == name) {
            return Err(io::Error::other("the provider is offline"));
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
async fn backups_that_cannot_be_read_now_are_kept_until_a_run_can_tell_whose_they_are() {
    let (library, scratch) = keeping_three("job-unread").await;
    let folder = scratch.path().join("Backups");
    let unread = UnreadFolder {
        inner: ProviderFolder(folder.clone()),
        only: None,
        failing: Cell::new(false),
    };
    let written = backed_up_daily(&library, &Fixed(&unread), 3).await;

    unread.failing.set(true);
    let offline = backed_up_later(&library, &Fixed(&unread), 3, 1).await;
    let kept_offline = names_in(&folder);
    unread.failing.set(false);
    let online = backed_up_later(&library, &Fixed(&unread), 4, 1).await;

    let all: Vec<String> = written.iter().chain(&offline).cloned().collect();
    assert_eq!(kept_offline, all);
    assert_eq!(
        names_in(&folder),
        [written[2].clone(), offline[0].clone(), online[0].clone()]
    );
    assert_eq!(library.record().last_failure, None);
}

#[tokio::test]
async fn a_backup_that_can_never_be_read_costs_no_newer_backup() {
    let (library, scratch) = keeping_three("job-never-read").await;
    let folder = ProviderFolder(scratch.path().join("Backups"));
    let [unread] = backed_up_by_hand(&library, &Fixed(&folder), 0..1)
        .try_into()
        .unwrap();
    let folder = UnreadFolder {
        inner: folder,
        only: Some(unread.clone()),
        failing: Cell::new(true),
    };

    let written = backed_up_by_hand(&library, &Fixed(&folder), 1..7);

    let mut expected = vec![unread];
    expected.extend_from_slice(&written[3..]);
    assert_eq!(names_in(&folder.inner.0), expected);
}

#[tokio::test]
async fn an_unfinished_file_that_cannot_be_read_now_is_left_for_a_run_that_can() {
    let library = TestLibrary::with_a_folder("job-unfinished-unread").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-unfinished-unread-home");
    let path = scratch.path().join("Backups");
    let folder = UnreadFolder {
        inner: ProviderFolder(path.clone()),
        only: None,
        failing: Cell::new(true),
    };
    let bytes = backup_of(&library).await;
    let in_home = |file: &str| crate::KeptBackup {
        place: BackupPlace::HomeBackups,
        folder: Some(HOME_TREE.to_owned()),
        ..unfinished(file.to_owned(), &bytes)
    };
    let as_long = vec![7; bytes.len()];
    let files: [(&str, &[u8]); 3] = [
        ("saved-over.omnileaf-backup.partial", b"saved by hand"),
        ("named-saved-over.omnileaf-backup", &as_long),
        ("named.omnileaf-backup", &bytes),
    ];
    let mut record = library.record();
    fs::create_dir_all(&path).unwrap();
    for (name, held) in files {
        fs::write(path.join(name), held).unwrap();
        let partial = format!("{}.partial", name.trim_end_matches(".partial"));
        record.unfinished.push(in_home(&partial));
    }
    let entries = record.unfinished.clone();
    record.save(library.path()).unwrap();

    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let after_unread = library.record().unfinished;
    folder.failing.set(false);
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(after_unread, entries);
    for (name, held) in files {
        assert_eq!(fs::read(path.join(name)).unwrap(), held, "{name}");
    }
    let record = library.record();
    assert!(record.unfinished.is_empty());
    let recorded: Vec<&str> = record
        .written
        .iter()
        .map(|kept| kept.file.as_str())
        .filter(|file| file.starts_with("named"))
        .collect();
    assert_eq!(recorded, ["named.omnileaf-backup"]);
}

#[tokio::test]
async fn a_cut_or_empty_file_saved_over_a_safety_copy_is_not_taken_for_a_half_written_one() {
    for kept_bytes in [0, 2] {
        let (library, scratch) = keeping_three("job-cut-safety").await;
        let homes = HomeBackups::in_scratch(&scratch);
        let bytes = backup_of(&library).await;
        let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
        homes.reachable.set(false);
        crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &copy);
        homes.reachable.set(true);
        let cut = &bytes[..bytes.len() * kept_bytes / 3];
        fs::write(homes.folder.join(&copy.file), cut).unwrap();

        now_at(&library, &homes, FIRST_RUN_MS + DAY_MS);

        assert_eq!(fs::read(homes.folder.join(&copy.file)).unwrap(), cut);
        assert!(library.record().unfinished.is_empty());
    }
}

#[tokio::test]
async fn a_backup_recorded_twice_counts_once() {
    let (library, scratch) = keeping_three("job-twice").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..2);
    let mut record = library.record();
    let [first, latest] = record.written.clone().try_into().unwrap();
    let mut stale = latest.clone();
    stale.digest = Some("0718".to_owned());
    record.written.insert(0, stale);
    record.written.push(record.written[1].clone());
    record.save(library.path()).unwrap();

    let recorded = library.record().written;
    let next = backed_up_by_hand(&library, &home, 2..3);

    assert_eq!(recorded, [latest, first]);
    assert_eq!(
        home.names(),
        [written[0].clone(), written[1].clone(), next[0].clone()]
    );
}

#[tokio::test]
async fn backups_recorded_by_name_alone_are_never_pruned_or_counted() {
    let (library, scratch) = keeping_three("job-by-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let by_name = backed_up_daily(&library, &home, 3).await;
    let mut record = library.record();
    for kept in &mut record.written {
        kept.size = None;
        kept.digest = None;
    }
    record.save(library.path()).unwrap();

    let unchanged = run_at(&library, &home, FIRST_RUN_MS + 3 * DAY_MS);
    let first = library.record().last_success.unwrap().file;
    let later = backed_up_later(&library, &home, 4, 3).await;

    assert_eq!(unchanged, BackupRun::Written(BackupPlace::HomeBackups));
    assert!(!home.names().contains(&first));
    let expected: Vec<String> = by_name.into_iter().chain(later).collect();
    assert_eq!(home.names(), expected);
}

#[tokio::test]
async fn a_whole_backup_saved_over_a_half_written_one_stays() {
    let library = TestLibrary::with_a_folder("job-half-saved-over").await;
    let private = library.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&private).unwrap();
    let saved = backup_of(&library).await;
    let mut written = saved.clone();
    written.extend([0; 4096]);
    let sealed =
        include_bytes!("../../omnileaf-db/tests/fixtures/library-backup-v3-sealed.omnileaf-backup");
    let by_hand: [(&str, &[u8]); 3] = [
        ("whole.omnileaf-backup.partial", &saved),
        ("sealed.omnileaf-backup.partial", sealed),
        ("notes.omnileaf-backup.partial", b"not a backup"),
    ];
    let mut record = library.record();
    for (name, bytes) in by_hand {
        assert!(bytes.len() < written.len());
        fs::write(private.join(name), bytes).unwrap();
        record
            .unfinished
            .push(unfinished(name.to_owned(), &written));
    }
    record.save(library.path()).unwrap();

    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    for (name, bytes) in by_hand {
        assert_eq!(fs::read(private.join(name)).unwrap(), bytes, "{name}");
    }
    assert!(library.record().unfinished.is_empty());
}

fn sample_record() -> BackupRecord {
    let tree = "content://com.android.externalstorage.documents/tree/home".to_owned();
    let kept = |place, folder, file: &str, at_ms, size, digest: &str| crate::KeptBackup {
        place,
        folder,
        file: file.to_owned(),
        at_ms,
        device: Some("Sample Phone".to_owned()),
        size: Some(size),
        digest: Some(digest.to_owned()),
        travelled: false,
        begun_ms: None,
    };
    let failed_at_ms = FIRST_RUN_MS - DAY_MS;
    BackupRecord {
        last_success: Some(crate::LastSuccess {
            at_ms: FIRST_RUN_MS,
            place: BackupPlace::HomeBackups,
            folder: Some(tree.clone()),
            location: None,
            file: "omnileaf-2026-12-20-1402.omnileaf-backup".to_owned(),
            digest: "a1b2".to_owned(),
        }),
        checked_at_ms: Some(FIRST_RUN_MS),
        last_failure: Some(crate::LastFailure {
            at_ms: failed_at_ms,
            kind: FailureKind::OutOfSpace,
        }),
        attempting_since_ms: Some(failed_at_ms),
        folder_problem: Some(crate::FolderProblem {
            kind: FolderProblemKind::CannotHoldBackups,
            since_ms: failed_at_ms,
            tree: tree.clone(),
        }),
        history_left_out: Some(crate::HistoryLeftOut {
            sessions: 3,
            kept_from_ms: Some(1_797_000_000_000),
        }),
        covers_left_out: 4,
        written: vec![kept(
            BackupPlace::HomeBackups,
            Some(tree),
            "omnileaf-2026-12-20-1402.omnileaf-backup",
            FIRST_RUN_MS,
            4096,
            "c3d4",
        )],
        unfinished: vec![crate::KeptBackup {
            begun_ms: Some(FIRST_RUN_MS + 60_000),
            ..kept(
                BackupPlace::InsideApp,
                None,
                "omnileaf-2026-12-20-1403.omnileaf-backup.partial",
                FIRST_RUN_MS + 60_000,
                4097,
                "e5f6",
            )
        }],
        before_restore: vec![kept(
            BackupPlace::InsideApp,
            None,
            "omnileaf-before-restore-2026-12-20-1404.omnileaf-backup",
            FIRST_RUN_MS + 120_000,
            4098,
            "0718",
        )],
    }
}

#[test]
fn the_record_is_stored_as_its_golden_file() {
    let golden = include_str!("../tests/fixtures/automatic-backup-record.json");
    let data = ScratchFolder::new("record-golden");

    sample_record().save(data.path()).unwrap();
    let stored = fs::read(data.path().join("automatic-backup-record.json")).unwrap();

    let golden_value: serde_json::Value = serde_json::from_str(golden).unwrap();
    let stored_value: serde_json::Value = serde_json::from_slice(&stored).unwrap();
    assert_eq!(stored_value, golden_value);
    data.write("automatic-backup-record.json", golden.as_bytes());
    assert_eq!(BackupRecord::read(data.path()), sample_record());
}

#[test]
fn a_record_from_before_contents_were_kept_reads_with_its_backups_unidentified() {
    let data = ScratchFolder::new("record-by-name");
    data.write(
        "automatic-backup-record.json",
        include_bytes!("../tests/fixtures/automatic-backup-record-by-name.json"),
    );

    let record = BackupRecord::read(data.path());

    let mut expected = sample_record();
    expected.last_failure = None;
    expected.attempting_since_ms = None;
    expected.folder_problem = None;
    expected.history_left_out = None;
    expected.covers_left_out = 0;
    expected.unfinished = Vec::new();
    if let Some(success) = &mut expected.last_success {
        success.folder = None;
    }
    for kept in &mut expected.written {
        kept.size = None;
        kept.digest = None;
    }
    for kept in &mut expected.before_restore {
        kept.size = None;
    }
    assert_eq!(record, expected);
}

#[tokio::test]
async fn a_lost_record_prunes_nothing_older_in_the_home_folder() {
    let (library, scratch) = keeping_three("job-lost").await;
    let home = HomeBackups::in_scratch(&scratch);
    let mut written = backed_up_daily(&library, &home, 3).await;
    fs::remove_file(library.path().join("automatic-backup-record.json")).unwrap();
    library.link_folder("After the record was lost").await;

    let after = run_at(&library, &home, FIRST_RUN_MS + 10 * DAY_MS);

    assert_eq!(after, BackupRun::Written(BackupPlace::HomeBackups));
    written.push(library.record().last_success.unwrap().file);
    written.sort_unstable();
    assert_eq!(home.names(), written);
}

/// Three automatic backups and a copy made before a restore on an earlier phone, brought to a new one inside the app without their record.
async fn on_a_new_phone(name: &str) -> (TestLibrary, Vec<String>) {
    let new = TestLibrary::with_a_folder(name).await;
    new.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let names = brought_to(&new, name).await;
    assert_eq!(new.private_names(), names);
    (new, names)
}

/// Brings `new` what an earlier phone kept inside the app, without its record, and answers the names.
async fn brought_to(new: &TestLibrary, name: &str) -> Vec<String> {
    let earlier = TestLibrary::with_a_folder(&format!("{name}-earlier")).await;
    backed_up_daily(&earlier, &NoHomeFolders, 3).await;
    let bytes = backup_of(&earlier).await;
    keep_copy_at(&earlier, &NoHomeFolders, FIRST_RUN_MS + 3 * DAY_MS, &bytes).unwrap();
    let brought = new.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&brought).unwrap();
    for file in earlier.private_names() {
        fs::copy(
            earlier.path().join(PRIVATE_FOLDER).join(&file),
            brought.join(&file),
        )
        .unwrap();
    }
    let names = earlier.private_names();
    assert_eq!(names.len(), 4);
    names
}

fn asked_for_recent(
    library: &TestLibrary,
    homes: &dyn HomeFolders,
    folder_steps: &Mutex<()>,
) -> Vec<(crate::RecentKind, String, i64, String)> {
    let making = Making {
        device: "New Phone".to_owned(),
        ..making_at(FIRST_RUN_MS + 20 * DAY_MS)
    };
    let reply = crate::answer(
        library.path(),
        homes,
        &making,
        (folder_steps, &FreeTurn),
        crate::FolderRequest::Recent,
    );
    let crate::FolderReply::Recent { backups } = reply else {
        panic!("{reply:?}");
    };
    backups
        .into_iter()
        .map(|backup| (backup.kind, backup.id.file, backup.at_ms, backup.device))
        .collect()
}

#[tokio::test]
async fn backups_brought_to_a_new_phone_are_recent_ones_there_by_their_own_dates() {
    let (library, brought) = on_a_new_phone("job-brought").await;

    let recent = asked_for_recent(&library, &NoHomeFolders, &Mutex::new(()));

    let phone = || "Sample Phone".to_owned();
    let day = |day| FIRST_RUN_MS + day * DAY_MS;
    assert_eq!(
        recent,
        [
            (
                crate::RecentKind::Automatic,
                brought[2].clone(),
                day(2),
                phone()
            ),
            (
                crate::RecentKind::Automatic,
                brought[1].clone(),
                day(1),
                phone()
            ),
            (
                crate::RecentKind::Automatic,
                brought[0].clone(),
                day(0),
                phone()
            ),
            (
                crate::RecentKind::BeforeRestoring,
                brought[3].clone(),
                1,
                phone()
            ),
        ]
    );
    assert_eq!(library.private_names(), brought);
}

#[tokio::test]
async fn backups_brought_to_a_new_phone_are_pruned_before_any_it_makes_and_safety_copies_never() {
    let (library, brought) = on_a_new_phone("job-brought-pruned").await;

    let own = backed_up_later(&library, &NoHomeFolders, 10, 2).await;

    let mut kept = vec![brought[2].clone(), brought[3].clone()];
    kept.extend(own);
    kept.sort_unstable();
    assert_eq!(library.private_names(), kept);
    assert_eq!(library.record().before_restore.len(), 1);
}

#[tokio::test]
async fn backups_brought_to_a_phone_that_has_its_own_go_before_any_of_those() {
    let library = TestLibrary::with_a_folder("job-brought-after-own").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let mut own = backed_up_later(&library, &NoHomeFolders, 10, 2).await;
    let brought = brought_to(&library, "job-brought-after-own").await;

    own.extend(backed_up_later(&library, &NoHomeFolders, 12, 1).await);

    let kept = [&own[..], &brought[3..]].concat();
    assert_eq!(library.private_names(), kept);
}

#[tokio::test]
async fn backups_brought_to_a_new_phone_are_known_there_with_automatic_backups_off() {
    let (library, brought) = on_a_new_phone("job-brought-off").await;
    library.choose(AutomaticBackups {
        on: false,
        ..AutomaticBackups::default()
    });

    let run = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 10 * DAY_MS);

    assert_eq!(run, BackupRun::Off);
    let recorded: Vec<String> = recorded_in(&library, BackupPlace::InsideApp)
        .into_iter()
        .map(|(file, _)| file)
        .collect();
    assert_eq!(recorded, brought[..3]);
    assert_eq!(library.private_names(), brought);
}

#[tokio::test]
async fn a_file_brought_to_a_new_phone_that_is_no_whole_backup_of_the_app_s_is_left_and_not_listed()
{
    let (library, brought) = on_a_new_phone("job-brought-other").await;
    let folder = library.path().join(PRIVATE_FOLDER);
    let whole = fs::read(folder.join(&brought[0])).unwrap();
    for name in &brought {
        fs::remove_file(folder.join(name)).unwrap();
    }
    fs::create_dir(folder.join("omnileaf-2026-10-01-0900.omnileaf-backup")).unwrap();
    let files: [(&str, &[u8]); 6] = [
        ("omnileaf-2026-10-02-0900.omnileaf-backup", &whole[..0]),
        (
            "omnileaf-2026-10-03-0900.omnileaf-backup",
            &whole[..whole.len() / 2],
        ),
        (
            "omnileaf-2026-10-04-0900.omnileaf-backup",
            &whole[..whole.len() - 1],
        ),
        (
            "omnileaf-2026-10-05-0900.omnileaf-backup",
            b"something else",
        ),
        (
            "omnileaf-2026-10-06-0900.omnileaf-backup.partial",
            &whole[..],
        ),
        ("saved by hand.omnileaf-backup", &whole[..]),
    ];
    for (name, bytes) in files {
        fs::write(folder.join(name), bytes).unwrap();
    }
    let others = library.private_names();

    let recent = asked_for_recent(&library, &NoHomeFolders, &Mutex::new(()));
    let own = backed_up_later(&library, &NoHomeFolders, 10, 4).await;

    assert!(recent.is_empty(), "{recent:?}");
    let left: Vec<String> = library
        .private_names()
        .into_iter()
        .filter(|name| !own.contains(name))
        .collect();
    assert_eq!(left, others);
}

#[tokio::test]
async fn a_backup_begun_and_never_recorded_is_not_taken_for_one_a_transfer_brought() {
    let library = TestLibrary::with_a_folder("job-begun-here").await;
    let bytes = backup_of(&library).await;
    let folder = library.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&folder).unwrap();
    let name = "omnileaf-2026-10-02-0900.omnileaf-backup";
    fs::write(folder.join(name), &bytes).unwrap();
    let mut record = library.record();
    record
        .unfinished
        .push(unfinished(format!("{name}.partial"), &bytes));
    record.save(library.path()).unwrap();

    let recent = asked_for_recent(&library, &NoHomeFolders, &Mutex::new(()));

    assert!(recent.is_empty(), "{recent:?}");
    assert!(library.record().written.is_empty());
}

#[tokio::test]
async fn recent_backups_are_told_while_a_run_writes_and_those_brought_later() {
    let (library, _) = on_a_new_phone("job-brought-busy").await;
    let folder_steps = Mutex::new(());
    let writing = folder_steps.lock().unwrap();

    let while_writing = asked_for_recent(&library, &NoHomeFolders, &folder_steps);
    drop(writing);
    let after = asked_for_recent(&library, &NoHomeFolders, &folder_steps);

    assert!(while_writing.is_empty());
    assert_eq!(after.len(), 4);
}

#[tokio::test]
async fn backups_brought_to_a_new_phone_show_until_a_run_moves_them_to_its_home_folder() {
    let (library, brought) = on_a_new_phone("job-brought-home").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-brought-home-folder");
    let home = HomeBackups::in_scratch(&scratch);
    fs::create_dir_all(&home.folder).unwrap();

    let before = asked_for_recent(&library, &home, &Mutex::new(()));
    run_at(&library, &home, FIRST_RUN_MS + 10 * DAY_MS);
    let after = asked_for_recent(&library, &home, &Mutex::new(()));

    assert_eq!(before.len(), 4);
    assert_eq!(library.private_names(), brought[3..]);
    assert_eq!(home.names().len(), 3);
    assert_eq!(home.names()[..2], brought[1..3]);
    assert_eq!(after.len(), 4);
}

#[tokio::test]
async fn keeps_the_backup_just_written_even_when_the_clock_went_back() {
    let library = TestLibrary::with_a_folder("job-clock").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let later = backed_up_daily(&library, &NoHomeFolders, 3).await;
    library.link_folder("Clock went back").await;

    let run = run_at(&library, &NoHomeFolders, FIRST_RUN_MS - 10 * DAY_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    let mut expected = vec![
        library.record().last_success.unwrap().file,
        later[1].clone(),
        later[2].clone(),
    ];
    expected.sort_unstable();
    assert_eq!(library.private_names(), expected);
}

#[tokio::test]
async fn a_backup_that_does_not_read_back_is_never_named_prunes_nothing_and_goes_inside_the_app() {
    let library = TestLibrary::with_a_folder("job-unreadable").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let scratch = ScratchFolder::new("job-unreadable-home");
    let home = HomeBackups::in_scratch(&scratch);
    let older = backed_up_daily(&library, &home, 3).await;
    let unreadable = UnreadableFolder(ProviderFolder(home.folder.clone()));
    library.link_folder("Unreadable").await;

    let run = run_at(&library, &Fixed(&unreadable), FIRST_RUN_MS + 3 * DAY_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    let mut expected = older;
    expected.sort_unstable();
    assert_eq!(home.names(), expected);
    let record = library.record();
    assert_eq!(
        record
            .folder_problem
            .map(|problem| (problem.kind, problem.since_ms)),
        Some((FolderProblemKind::Unreachable, FIRST_RUN_MS + 3 * DAY_MS))
    );
    assert!(record.unfinished.is_empty());
}

#[tokio::test]
async fn a_folder_that_refuses_writing_or_renaming_sends_backups_inside_the_app_and_says_so() {
    for refuses in [RefusedStep::OpeningForWriting, RefusedStep::Renaming] {
        let library = TestLibrary::with_a_folder("job-refusing").await;
        library.home_on_android().await;
        let scratch = ScratchFolder::new("job-refusing-home");
        let refusing = RefusingFolder {
            inner: ProviderFolder(scratch.path().join("Backups")),
            refuses,
        };

        let first = run_at(&library, &Fixed(&refusing), FIRST_RUN_MS);
        library.link_folder("Another shelf").await;
        let second = run_at(&library, &Fixed(&refusing), FIRST_RUN_MS + DAY_MS);

        assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
        assert_eq!(second, BackupRun::Written(BackupPlace::InsideApp));
        assert_eq!(
            library
                .record()
                .folder_problem
                .map(|problem| (problem.kind, problem.since_ms)),
            Some((FolderProblemKind::CannotHoldBackups, FIRST_RUN_MS))
        );
        assert_eq!(
            names_in(&scratch.path().join("Backups")),
            Vec::<String>::new()
        );
        assert_eq!(library.private_names().len(), 2);
    }
}

#[tokio::test]
async fn a_half_written_backup_left_by_a_stopped_run_is_deleted_by_the_next() {
    let library = TestLibrary::with_a_folder("job-unfinished").await;
    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    let bytes = backup_of(&library).await;
    let private = library.path().join(PRIVATE_FOLDER);
    let not_kept = [Vec::new(), bytes[..bytes.len() / 2].to_vec(), bytes.clone()];
    let left_behind =
        |number: usize| format!("omnileaf-2026-12-20-150{number}.omnileaf-backup.partial");
    let mut record = library.record();
    for (number, left) in not_kept.iter().enumerate() {
        record
            .unfinished
            .push(unfinished(left_behind(number), &bytes));
        fs::write(private.join(left_behind(number)), left).unwrap();
    }
    record.save(library.path()).unwrap();
    library.link_folder("Another shelf").await;

    run_at(&library, &NoHomeFolders, FIRST_RUN_MS + DAY_MS);

    assert_eq!(library.private_names().len(), 2);
    assert!(library.record().unfinished.is_empty());
}

fn unfinished(file: String, bytes: &[u8]) -> crate::KeptBackup {
    crate::KeptBackup {
        place: BackupPlace::InsideApp,
        folder: None,
        file,
        at_ms: FIRST_RUN_MS,
        device: None,
        size: Some(bytes.len() as u64),
        digest: Some(blake3::hash(bytes).to_hex().to_string()),
        travelled: false,
        begun_ms: None,
    }
}

/// Notes whether the shared turn was free each time the run listed the folder.
struct TurnWatchingFolder<'a> {
    inner: ProviderFolder,
    turn: &'a Mutex<()>,
    turn_was_free: Cell<bool>,
}

impl BackupFolder for TurnWatchingFolder<'_> {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.turn_was_free.set(self.turn.try_lock().is_ok());
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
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
async fn the_shared_turn_is_free_before_any_folder_step_so_a_slow_folder_never_holds_up_a_restore()
{
    let library = TestLibrary::with_a_folder("job-turn-free").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-turn-free-home");
    let turn = Mutex::new(());
    let watching = TurnWatchingFolder {
        inner: ProviderFolder(scratch.path().join("Backups")),
        turn: &turn,
        turn_was_free: Cell::new(false),
    };

    let run = back_up_if_due(
        library.path(),
        &Fixed(&watching),
        &making_at(FIRST_RUN_MS),
        &Mutex::new(()),
        &MutexTurn(&turn),
    );

    assert_eq!(run, BackupRun::Written(BackupPlace::HomeBackups));
    assert!(watching.turn_was_free.get());
}

#[tokio::test]
async fn a_run_skips_while_another_writes_into_the_folders() {
    let library = TestLibrary::with_a_folder("job-folder-steps").await;
    let folder_steps = Mutex::new(());
    let writing = folder_steps.lock().unwrap();

    let skipped = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        &folder_steps,
        &FreeTurn,
    );
    drop(writing);

    assert_eq!(skipped, BackupRun::Busy);
    assert!(library.private_names().is_empty());
}

const OTHER_HOME_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FOther";

/// One Backups folder on disk for each home folder's tree.
struct HomesByTree {
    first: PathBuf,
    other: PathBuf,
}

impl HomeFolders for HomesByTree {
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        let folder = if tree == OTHER_HOME_TREE {
            &self.other
        } else {
            &self.first
        };
        Box::new(ProviderFolder(folder.clone()))
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        self.backups_in(tree)
    }
}

#[tokio::test]
async fn a_new_home_folder_prunes_only_what_was_written_there() {
    let library = TestLibrary::with_a_folder("job-new-home").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let scratch = ScratchFolder::new("job-new-home-folders");
    let homes = HomesByTree {
        first: scratch.path().join("First"),
        other: scratch.path().join("Other"),
    };
    let in_first = backed_up_daily(&library, &homes, 3).await;
    fs::create_dir_all(&homes.other).unwrap();
    for file in &in_first {
        fs::copy(homes.first.join(file), homes.other.join(file)).unwrap();
    }
    library.home_at(OTHER_HOME_TREE).await;
    library.link_folder("In the new home").await;
    let first_in_other = run_at(&library, &homes, FIRST_RUN_MS + 10 * DAY_MS);
    library.link_folder("Again in the new home").await;
    let second_in_other = run_at(&library, &homes, FIRST_RUN_MS + 11 * DAY_MS);

    assert_eq!(first_in_other, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(
        second_in_other,
        BackupRun::Written(BackupPlace::HomeBackups)
    );
    let mut first = in_first.clone();
    first.sort_unstable();
    assert_eq!(names_in(&homes.first), first);
    assert_eq!(names_in(&homes.other).len(), 5);
}

/// A folder whose writes fail for a while, as an offline cloud provider's do, and work again afterwards.
struct FlakyFolder {
    inner: ProviderFolder,
    failing: Cell<bool>,
}

impl BackupFolder for FlakyFolder {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        if self.failing.get() {
            return Err(io::Error::other("the provider is offline"));
        }
        self.inner.put(name, bytes)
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
async fn recent_lists_private_fallback_and_readable_home_safety_copies() {
    let library = TestLibrary::with_a_folder("recent-private-fallback").await;
    library.home_on_android().await;
    let home = ScratchFolder::new("recent-private-fallback-home");
    let provider = FlakyFolder {
        inner: ProviderFolder(home.path().join("Backups")),
        failing: Cell::new(true),
    };
    let homes = Fixed(&provider);
    assert!(provider.names().unwrap().is_empty());

    assert_eq!(
        now_at(&library, &homes, FIRST_RUN_MS + HOUR_MS),
        BackupRun::Written(BackupPlace::InsideApp)
    );
    let fallback = crate::recent(library.path(), &homes, "Test Phone");
    assert!(
        fallback
            .iter()
            .any(|row| row.kind == crate::RecentKind::Automatic
                && row.id.place == BackupPlace::InsideApp)
    );
    provider.failing.set(false);
    let bytes = backup_of(&library).await;
    let safety = keep_copy_at(&library, &homes, FIRST_RUN_MS + HOUR_MS, &bytes).unwrap();
    let with_safety = crate::recent(library.path(), &homes, "Test Phone");
    assert!(
        with_safety
            .iter()
            .any(|row| row.kind == crate::RecentKind::Automatic
                && row.id.place == BackupPlace::InsideApp)
    );
    assert!(with_safety.iter().any(|row| row.kind == crate::RecentKind::BeforeRestoring && row.id.file == safety.file));

    assert_eq!(
        now_at(&library, &homes, FIRST_RUN_MS + 2 * HOUR_MS),
        BackupRun::Written(BackupPlace::HomeBackups)
    );
    let recovered = crate::recent(library.path(), &homes, "Test Phone");
    assert!(
        recovered
            .iter()
            .all(|row| row.id.place == BackupPlace::HomeBackups)
    );
    assert!(recovered.iter().any(|row| row.kind == crate::RecentKind::BeforeRestoring && row.id.file == safety.file));
}

#[tokio::test]
async fn a_transient_failure_is_tried_again_on_the_next_run_and_keeps_its_first_time() {
    let library = TestLibrary::with_a_folder("job-flaky").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-flaky-home");
    let flaky = FlakyFolder {
        inner: ProviderFolder(scratch.path().join("Backups")),
        failing: Cell::new(true),
    };

    let offline = run_at(&library, &Fixed(&flaky), FIRST_RUN_MS);
    library.link_folder("Another shelf").await;
    let still_offline = run_at(&library, &Fixed(&flaky), FIRST_RUN_MS + DAY_MS);
    let problem = library.record().folder_problem;
    flaky.failing.set(false);
    library.link_folder("Third shelf").await;
    let online = run_at(&library, &Fixed(&flaky), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(offline, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(still_offline, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        problem.map(|problem| (problem.kind, problem.since_ms)),
        Some((FolderProblemKind::Unreachable, FIRST_RUN_MS))
    );
    assert_eq!(online, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(library.record().folder_problem, None);
}

#[tokio::test]
async fn a_folder_that_cannot_hold_backups_is_tried_again_once_a_home_folder_is_chosen() {
    let library = TestLibrary::with_a_folder("job-chosen-again").await;
    library.home_on_android().await;
    let scratch = ScratchFolder::new("job-chosen-again-home");
    let refusing = RefusingFolder {
        inner: ProviderFolder(scratch.path().join("Backups")),
        refuses: RefusedStep::OpeningForWriting,
    };
    let working = ProviderFolder(scratch.path().join("Backups"));

    let refused = run_at(&library, &Fixed(&refusing), FIRST_RUN_MS);
    library.link_folder("Another shelf").await;
    let skipped_folder = run_at(&library, &Fixed(&working), FIRST_RUN_MS + DAY_MS);
    crate::home_folder_chosen(library.path()).unwrap();
    library.link_folder("Third shelf").await;
    let chosen_again = run_at(&library, &Fixed(&working), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(refused, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(skipped_folder, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(chosen_again, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(library.record().folder_problem, None);
}

#[tokio::test]
async fn failed_attempts_keep_the_first_one_and_turn_late_when_none_succeeds() {
    let library = TestLibrary::with_a_folder("job-failing").await;
    fs::write(library.path().join(PRIVATE_FOLDER), b"a file in the way").unwrap();

    let first = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    let second = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + DAY_MS);
    let record = library.record();
    let in_time = BackupStatus::read(library.path(), FIRST_RUN_MS + 3 * DAY_MS);
    let late = BackupStatus::read(library.path(), FIRST_RUN_MS + 3 * DAY_MS + 1);
    fs::remove_file(library.path().join(PRIVATE_FOLDER)).unwrap();
    let succeeded = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + 4 * DAY_MS);

    assert_eq!(first, BackupRun::Failed(FailureKind::Unwritable));
    assert_eq!(second, BackupRun::Failed(FailureKind::Unwritable));
    assert_eq!(record.attempting_since_ms, Some(FIRST_RUN_MS));
    assert_eq!(
        record.last_failure.map(|failure| failure.at_ms),
        Some(FIRST_RUN_MS + DAY_MS)
    );
    assert!(!in_time.late);
    assert!(late.late);
    assert_eq!(succeeded, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(library.record().attempting_since_ms, None);
}

#[tokio::test]
async fn a_crash_is_recorded_as_a_failed_attempt() {
    let library = TestLibrary::with_a_folder("job-crash").await;

    crate::record_crash(library.path(), FIRST_RUN_MS).unwrap();
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS + 3 * DAY_MS + 1);

    assert_eq!(
        status.failure.map(|failure| (failure.kind, failure.at_ms)),
        Some((FailureKind::Crashed, FIRST_RUN_MS))
    );
    assert!(status.late);
}

#[tokio::test]
async fn a_failure_the_engine_never_saw_is_read_from_the_note_the_app_left() {
    let library = TestLibrary::with_a_folder("job-crash-note").await;
    fs::write(
        library.path().join("automatic-backup-crash.json"),
        format!(
            r#"{{"atMs":{},"firstAtMs":{FIRST_RUN_MS}}}"#,
            FIRST_RUN_MS + DAY_MS
        ),
    )
    .unwrap();

    let in_time = BackupStatus::read(library.path(), FIRST_RUN_MS + 3 * DAY_MS);
    let late = BackupStatus::read(library.path(), FIRST_RUN_MS + 3 * DAY_MS + 1);

    assert_eq!(
        late.failure.map(|failure| (failure.kind, failure.at_ms)),
        Some((FailureKind::Crashed, FIRST_RUN_MS + DAY_MS))
    );
    assert!(!in_time.late);
    assert!(late.late);
}

#[tokio::test]
async fn a_run_a_restore_overtook_records_nothing_and_prunes_nothing() {
    let library = TestLibrary::with_a_folder("job-overtaken").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let mut written = backed_up_daily(&library, &NoHomeFolders, 3).await;
    let before = library.record();
    library.link_folder("Restored meanwhile").await;

    let overtaken = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS + 3 * DAY_MS),
        &Mutex::new(()),
        &RestoredDuringTheRun(Cell::new(0)),
    );

    assert_eq!(overtaken, BackupRun::Overtaken);
    let after = library.record();
    assert_eq!(after.checked_at_ms, before.checked_at_ms);
    assert_eq!(after.last_success, before.last_success);
    let names = library.private_names();
    assert_eq!(names.len(), 4);
    written.sort_unstable();
    assert!(written.iter().all(|file| names.contains(file)));
}

#[tokio::test]
async fn the_ledger_holds_only_backups_runs_wrote() {
    let library = TestLibrary::with_a_folder("job-ledger-only").await;
    let private = library.path().join(PRIVATE_FOLDER);
    fs::create_dir_all(&private).unwrap();
    let restored_from = "omnileaf-2026-12-01-0900.omnileaf-backup";
    let before_restoring = "omnileaf-before-restore-2026-12-01-0900.omnileaf-backup";
    for name in [restored_from, before_restoring] {
        fs::write(private.join(name), b"not written by a run").unwrap();
    }

    let written = backed_up_daily(&library, &NoHomeFolders, 2).await;

    let ledger: Vec<String> = library
        .record()
        .written
        .into_iter()
        .map(|kept| kept.file)
        .collect();
    assert_eq!(ledger, written);
}

#[tokio::test]
async fn a_failure_older_than_the_last_check_no_longer_shows() {
    let library = TestLibrary::with_a_folder("job-old-failure").await;
    run_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    fs::write(
        library.path().join("automatic-backup-crash.json"),
        format!(r#"{{"atMs":{0},"firstAtMs":{0}}}"#, FIRST_RUN_MS + HOUR_MS),
    )
    .unwrap();
    let before_check = BackupStatus::read(library.path(), FIRST_RUN_MS + 2 * HOUR_MS);

    let unchanged = run_at(&library, &NoHomeFolders, FIRST_RUN_MS + DAY_MS);
    let after_check = BackupStatus::read(library.path(), FIRST_RUN_MS + DAY_MS + HOUR_MS);

    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(
        before_check.failure.map(|failure| failure.kind),
        Some(FailureKind::Crashed)
    );
    assert_eq!(after_check.failure, None);
}

#[tokio::test]
async fn a_successful_check_starts_the_app_s_crash_note_over() {
    let library = TestLibrary::with_a_folder("job-note-reset").await;
    let note = library.path().join("automatic-backup-crash.json");
    fs::write(
        &note,
        format!(r#"{{"atMs":{0},"firstAtMs":{0}}}"#, FIRST_RUN_MS - DAY_MS),
    )
    .unwrap();

    let written = run_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    assert_eq!(written, BackupRun::Written(BackupPlace::InsideApp));
    assert!(!note.exists());
}

#[tokio::test]
async fn the_restore_count_is_read_once_the_turn_is_held() {
    let library = TestLibrary::with_a_folder("job-count-after-turn").await;

    let run = back_up_if_due(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        &Mutex::new(()),
        &RestoredBeforeTheTurn(Cell::new(0)),
    );

    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(library.record().checked_at_ms, Some(FIRST_RUN_MS));
}

/// A turn another run holds at first and gives back once waited for.
struct HeldUntilWaitedFor {
    given: Cell<bool>,
    waited: Cell<bool>,
}

impl SharedTurn for HeldUntilWaitedFor {
    type Held = ();

    fn try_take(&self) -> Option<()> {
        self.given.get().then_some(())
    }

    fn take(&self) {
        self.waited.set(true);
        self.given.set(true);
    }

    fn restores_begun(&self) -> u64 {
        0
    }
}

fn now_at(library: &TestLibrary, homes: &dyn HomeFolders, now_ms: i64) -> BackupRun {
    crate::back_up_now(
        library.path(),
        homes,
        &making_at(now_ms),
        &Mutex::new(()),
        &FreeTurn,
    )
}

fn keep_copy_at(
    library: &TestLibrary,
    homes: &dyn HomeFolders,
    now_ms: i64,
    bytes: &[u8],
) -> Result<crate::KeptBackup, FailureKind> {
    crate::keep_before_restore(
        library.path(),
        homes,
        &making_at(now_ms),
        &Mutex::new(()),
        bytes,
    )
}

async fn backup_of(library: &TestLibrary) -> Vec<u8> {
    open(library.path())
        .await
        .export_backup(
            omnileaf_engine::BackupMaking {
                app_version: "0.1.0".to_owned(),
                device: "Sample Phone".to_owned(),
                made_at_ms: 1,
                utc_offset_minutes: 0,
                tells_counts: true,
            },
            Vec::new(),
        )
        .await
        .unwrap()
        .out
}

async fn categorise(library: &TestLibrary, name: &str) {
    let opened = open(library.path()).await;
    let listed = opened
        .series(omnileaf_engine::LibraryListing::default(), None)
        .await
        .unwrap();
    opened
        .label_series(
            vec![listed.series.first().unwrap().id],
            omnileaf_engine::LabelChanges {
                categories_created: vec![name.to_owned()],
                ..omnileaf_engine::LabelChanges::default()
            },
        )
        .await
        .unwrap();
}

async fn category_names(library: &TestLibrary) -> Vec<String> {
    open(library.path())
        .await
        .categories()
        .await
        .unwrap()
        .into_iter()
        .map(|category| category.name)
        .collect()
}

#[tokio::test]
async fn backing_up_now_writes_even_when_off_not_due_and_unchanged() {
    let library = TestLibrary::with_a_folder("job-now").await;
    library.choose(AutomaticBackups {
        on: false,
        ..AutomaticBackups::default()
    });

    let first = now_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    let again = now_at(&library, &NoHomeFolders, FIRST_RUN_MS + 60_000);

    assert_eq!(first, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(again, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(
        library.private_names(),
        [
            "omnileaf-2026-12-20-1402.omnileaf-backup",
            "omnileaf-2026-12-20-1403.omnileaf-backup"
        ]
    );
    let record = library.record();
    assert_eq!(record.written.len(), 2);
    assert_eq!(
        record.last_success.map(|success| success.at_ms),
        Some(FIRST_RUN_MS + 60_000)
    );
}

#[tokio::test]
async fn backing_up_now_prunes_past_the_number_kept_as_automatic_backups_do() {
    let library = TestLibrary::with_a_folder("job-now-prunes").await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });

    for minute in 0..5 {
        now_at(&library, &NoHomeFolders, FIRST_RUN_MS + minute * 60_000);
    }

    assert_eq!(library.private_names().len(), 3);
    assert_eq!(
        library.private_names().last().map(String::as_str),
        Some("omnileaf-2026-12-20-1406.omnileaf-backup")
    );
}

#[tokio::test]
async fn backing_up_now_waits_for_a_turn_another_run_holds() {
    let library = TestLibrary::with_a_folder("job-now-waits").await;
    let turn = HeldUntilWaitedFor {
        given: Cell::new(false),
        waited: Cell::new(false),
    };

    let run = crate::back_up_now(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        &Mutex::new(()),
        &turn,
    );

    assert!(turn.waited.get());
    assert_eq!(run, BackupRun::Written(BackupPlace::InsideApp));
}

#[tokio::test]
async fn backing_up_now_an_empty_library_writes_nothing() {
    let library = TestLibrary::empty("job-now-empty").await;

    let run = now_at(&library, &NoHomeFolders, FIRST_RUN_MS);

    assert_eq!(run, BackupRun::NothingToBackUp);
    assert_eq!(
        crate::BackUpNow::from(run),
        crate::BackUpNow::NothingToBackUp
    );
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn backing_up_now_while_a_restore_begins_says_the_backup_stopped() {
    let library = TestLibrary::with_a_folder("job-now-overtaken").await;

    let run = crate::back_up_now(
        library.path(),
        &NoHomeFolders,
        &making_at(FIRST_RUN_MS),
        &Mutex::new(()),
        &RestoredDuringTheRun(Cell::new(0)),
    );

    assert_eq!(run, BackupRun::Overtaken);
    assert_eq!(crate::BackUpNow::from(run), crate::BackUpNow::Stopped);
    assert_eq!(library.record().last_success, None);
}

#[tokio::test]
async fn a_copy_before_restoring_goes_where_backups_go_and_is_never_pruned() {
    let scratch = ScratchFolder::new("job-before-restore-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-before-restore").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let bytes = backup_of(&library).await;

    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
    for minute in 1..6 {
        now_at(&library, &homes, FIRST_RUN_MS + minute * 60_000);
    }

    assert_eq!(copy.place, BackupPlace::HomeBackups);
    assert_eq!(copy.folder.as_deref(), Some(HOME_TREE));
    assert_eq!(
        copy.file,
        "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup"
    );
    assert!(homes.names().contains(&copy.file));
    assert!(reads_back(&homes.folder.join(&copy.file)));
    assert_eq!(homes.names().len(), 4);
    assert_eq!(library.record().before_restore, [copy]);
}

#[tokio::test]
async fn a_copy_before_restoring_goes_inside_the_app_when_the_home_folder_is_gone() {
    let library = TestLibrary::with_a_folder("job-before-restore-gone").await;
    library.home_on_android().await;
    let bytes = backup_of(&library).await;

    let copy = keep_copy_at(&library, &NoHomeFolders, FIRST_RUN_MS, &bytes).unwrap();

    assert_eq!(copy.place, BackupPlace::InsideApp);
    assert_eq!(copy.folder, None);
    assert_eq!(library.private_names(), std::slice::from_ref(&copy.file));
    assert_eq!(
        library.record().folder_problem.map(|problem| problem.kind),
        Some(FolderProblemKind::Unreachable)
    );
}

#[tokio::test]
async fn a_copy_before_a_restore_that_failed_is_deleted_or_left_for_the_next_run() {
    let scratch = ScratchFolder::new("job-drop-copy-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-drop-copy").await;
    library.home_on_android().await;
    let bytes = backup_of(&library).await;
    let deleted = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
    let left = keep_copy_at(&library, &homes, FIRST_RUN_MS + 60_000, &bytes).unwrap();

    crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &deleted);
    homes.reachable.set(false);
    crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &left);

    assert!(!homes.names().contains(&deleted.file));
    assert!(homes.names().contains(&left.file));
    let record = library.record();
    assert!(record.before_restore.is_empty());
    assert_eq!(record.unfinished, std::slice::from_ref(&left));
    homes.reachable.set(true);
    library.link_folder("Another shelf").await;
    now_at(&library, &homes, FIRST_RUN_MS + DAY_MS);
    assert!(!homes.names().contains(&left.file));
}

/// Leaves the record as a run stopped between giving a safety copy its name and recording it does.
fn unrecord(library: &TestLibrary, copy: &crate::KeptBackup) -> crate::KeptBackup {
    let begun = crate::KeptBackup {
        file: format!("{}.partial", copy.file),
        ..copy.clone()
    };
    let mut record = library.record();
    record.before_restore.retain(|kept| kept != copy);
    record.unfinished.push(begun.clone());
    record.save(library.path()).unwrap();
    begun
}

#[tokio::test]
async fn a_safety_copy_named_but_never_recorded_is_deleted_with_the_restore_that_changed_nothing() {
    let scratch = ScratchFolder::new("job-drop-unrecorded-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-drop-unrecorded").await;
    library.home_on_android().await;
    let bytes = backup_of(&library).await;
    let copied =
        |minute: i64| keep_copy_at(&library, &homes, FIRST_RUN_MS + minute * 60_000, &bytes);
    let named = copied(0).unwrap();
    let still_partial = copied(1).unwrap();
    let saved_over = copied(2).unwrap();
    let entries = [&named, &still_partial, &saved_over].map(|copy| unrecord(&library, copy));
    let path = |file: &str| homes.folder.join(file);
    fs::rename(path(&still_partial.file), path(&entries[1].file)).unwrap();
    fs::write(path(&saved_over.file), b"the person's own").unwrap();

    for entry in &entries {
        crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), entry);
    }

    assert_eq!(homes.names(), std::slice::from_ref(&saved_over.file));
    assert!(library.record().unfinished.is_empty());
    now_at(&library, &homes, FIRST_RUN_MS + DAY_MS);
    assert!(library.record().before_restore.is_empty());
}

#[tokio::test]
async fn a_safety_copy_never_recorded_that_cannot_be_deleted_now_is_not_listed_later() {
    let scratch = ScratchFolder::new("job-keep-unrecorded-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-keep-unrecorded").await;
    library.home_on_android().await;
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS, &bytes).unwrap();
    let entry = unrecord(&library, &copy);

    homes.reachable.set(false);
    crate::drop_before_restore(library.path(), &homes, &Mutex::new(()), &entry);
    homes.reachable.set(true);
    library.link_folder("Another shelf").await;
    now_at(&library, &homes, FIRST_RUN_MS + DAY_MS);

    assert!(!homes.names().contains(&copy.file));
    let record = library.record();
    assert!(record.unfinished.is_empty());
    assert!(record.before_restore.is_empty());
}

#[tokio::test]
async fn recent_lists_this_device_s_backups_where_they_go_now_newest_first() {
    let scratch = ScratchFolder::new("job-recent-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-recent").await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let bytes = backup_of(&library).await;
    now_at(&library, &homes, FIRST_RUN_MS);
    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS + 60_000, &bytes).unwrap();
    now_at(&library, &homes, FIRST_RUN_MS + 120_000);
    now_at(&library, &homes, FIRST_RUN_MS + 180_000);
    fs::write(
        homes
            .folder
            .join("omnileaf-2026-12-20-1500.omnileaf-backup"),
        &bytes,
    )
    .unwrap();
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    let mut record = library.record();
    record.written.first_mut().unwrap().device = None;
    record.save(library.path()).unwrap();
    fs::remove_file(
        homes
            .folder
            .join("omnileaf-2026-12-20-1405.omnileaf-backup"),
    )
    .unwrap();

    let listed = crate::recent(library.path(), &homes, "This Phone");

    let shown: Vec<(&str, crate::RecentKind, &str)> = listed
        .iter()
        .map(|recent| (recent.id.file.as_str(), recent.kind, recent.device.as_str()))
        .collect();
    assert_eq!(
        shown,
        [
            (
                "omnileaf-2026-12-20-1404.omnileaf-backup",
                crate::RecentKind::Automatic,
                "Sample Phone"
            ),
            (
                copy.file.as_str(),
                crate::RecentKind::BeforeRestoring,
                "Sample Phone"
            ),
            (
                "omnileaf-2026-12-20-1402.omnileaf-backup",
                crate::RecentKind::Automatic,
                "This Phone"
            ),
        ]
    );
    assert!(
        listed
            .iter()
            .all(|recent| recent.id.place == BackupPlace::HomeBackups)
    );
}

#[tokio::test]
async fn recent_lists_backups_inside_the_app_when_the_home_folder_is_gone() {
    let scratch = ScratchFolder::new("job-recent-gone-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-recent-gone").await;
    library.home_on_android().await;
    let bytes = backup_of(&library).await;
    now_at(&library, &homes, FIRST_RUN_MS);
    homes.reachable.set(false);
    now_at(&library, &homes, FIRST_RUN_MS + 60_000);
    let copy = keep_copy_at(&library, &homes, FIRST_RUN_MS + 120_000, &bytes).unwrap();

    let listed = crate::recent(library.path(), &homes, "Sample Phone");

    let files: Vec<&str> = listed
        .iter()
        .map(|recent| recent.id.file.as_str())
        .collect();
    assert_eq!(
        files,
        [
            copy.file.as_str(),
            "omnileaf-2026-12-20-1403.omnileaf-backup"
        ]
    );
    assert!(
        listed
            .iter()
            .all(|recent| recent.id.place == BackupPlace::InsideApp)
    );
}

#[tokio::test]
async fn only_a_backup_this_device_recorded_can_be_found_from_recent() {
    let library = TestLibrary::with_a_folder("job-recorded").await;
    now_at(&library, &NoHomeFolders, FIRST_RUN_MS);
    fs::write(
        library
            .path()
            .join(PRIVATE_FOLDER)
            .join("saved.omnileaf-backup"),
        b"saved",
    )
    .unwrap();
    let named = |file: &str| crate::RecentId {
        place: BackupPlace::InsideApp,
        file: file.to_owned(),
    };

    let found = crate::recorded(
        library.path(),
        &named("omnileaf-2026-12-20-1402.omnileaf-backup"),
    );

    assert_eq!(found.map(|kept| kept.at_ms), Some(FIRST_RUN_MS));
    assert_eq!(
        crate::recorded_safety_copy(
            library.path(),
            &named("omnileaf-2026-12-20-1402.omnileaf-backup"),
            "forged",
        ),
        None
    );
    assert_eq!(
        crate::recorded(library.path(), &named("saved.omnileaf-backup")),
        None
    );
    assert_eq!(
        crate::recorded(library.path(), &named("../library.sqlite")),
        None
    );
}

#[tokio::test]
async fn the_copy_kept_before_a_restore_undoes_it_from_recent_after_the_notice() {
    let library = TestLibrary::with_a_folder("job-undo-from-recent").await;
    let earlier = backup_of(&library).await;
    categorise(&library, "Later").await;
    let staged = library.path().join("staged.omnileaf-backup");
    let opened = open(library.path()).await;

    let restored = opened
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            omnileaf_engine::BackupMaking {
                app_version: "0.1.0".to_owned(),
                device: "Sample Phone".to_owned(),
                made_at_ms: 2,
                utc_offset_minutes: 0,
                tells_counts: true,
            },
            |copy| {
                fs::write(&staged, copy.bytes).unwrap();
                let reply = crate::answer(
                    library.path(),
                    &NoHomeFolders,
                    &making_at(FIRST_RUN_MS),
                    (&Mutex::new(()), &FreeTurn),
                    crate::FolderRequest::KeepBeforeRestore {
                        staged: staged.clone(),
                    },
                );
                async move {
                    match reply {
                        crate::FolderReply::Kept { copy } => Ok(copy),
                        other => Err(other),
                    }
                }
            },
        )
        .await
        .unwrap();
    drop(opened);
    assert!(category_names(&library).await.is_empty());

    let listed = crate::recent(library.path(), &NoHomeFolders, "Sample Phone");
    let row = listed
        .iter()
        .find(|recent| recent.kind == crate::RecentKind::BeforeRestoring)
        .unwrap();
    let copy = crate::recorded(library.path(), &row.id).unwrap();
    assert_eq!(copy, restored.kept);
    assert_eq!(
        crate::recorded_safety_copy(library.path(), &row.id, "wrong identity"),
        None
    );
    assert_eq!(
        crate::recorded_safety_copy(library.path(), &row.id, copy.digest.as_deref().unwrap(),),
        Some(copy.clone())
    );
    let file = library.path().join(PRIVATE_FOLDER).join(&copy.file);
    open(library.path())
        .await
        .restore_backup(LibraryBackup::read(File::open(file).unwrap()).unwrap())
        .await
        .unwrap();

    assert_eq!(category_names(&library).await, ["Later"]);
}

#[test]
fn the_folders_a_restore_named_are_asked_for_until_put_off_and_again_after_the_next() {
    let data = ScratchFolder::new("job-restored-folders");
    let folder = |name: &str| crate::FolderToLink {
        name: name.to_owned(),
        place: "Internal storage".to_owned(),
    };

    let never = crate::RestoredFolders::read(data.path());
    crate::RestoredFolders::restored(data.path(), vec![folder("Comics")]).unwrap();
    let asked = crate::RestoredFolders::read(data.path());
    crate::RestoredFolders::put_off(data.path()).unwrap();
    let put_off = crate::RestoredFolders::read(data.path());
    crate::RestoredFolders::restored(data.path(), vec![folder("Manga")]).unwrap();
    let again = crate::RestoredFolders::read(data.path());

    assert_eq!(
        (never.restored, asked.restored, put_off.restored),
        (false, true, true)
    );
    assert_eq!(
        (asked.folders, asked.put_off),
        (vec![folder("Comics")], false)
    );
    assert_eq!(
        (put_off.folders, put_off.put_off),
        (vec![folder("Comics")], true)
    );
    assert_eq!(
        (again.folders, again.put_off),
        (vec![folder("Manga")], false)
    );
}

#[test]
fn a_folder_given_up_is_asked_for_no_more_and_one_like_it_still_is() {
    let folder = |name: &str| crate::FolderToLink {
        name: name.to_owned(),
        place: "Internal storage".to_owned(),
    };
    let mut asked =
        crate::RestoredFolders::named(vec![folder("Shelf"), folder("Attic"), folder("Shelf")]);
    asked.put_off = true;

    asked.give_up(&folder("Shelf"));
    asked.give_up(&folder("Never named"));

    assert_eq!(asked.folders, [folder("Attic"), folder("Shelf")]);
    assert!(asked.restored && asked.put_off);
}

#[test]
fn a_linked_folder_removed_from_the_library_is_not_asked_for_again() {
    let folder = |name: &str| crate::FolderToLink {
        name: name.to_owned(),
        place: "Internal storage".to_owned(),
    };
    let mut asked =
        crate::RestoredFolders::named(vec![folder("Shelf"), folder("Shelf"), folder("Attic")]);

    asked.give_up_removed(
        &[folder("Shelf"), folder("Attic")],
        &[folder("Shelf"), folder("Shelf"), folder("Attic")],
    );

    assert_eq!(asked.folders, [folder("Shelf"), folder("Attic")]);
}

#[test]
fn a_folder_request_and_its_reply_cross_as_tagged_json() {
    let request = serde_json::to_value(crate::FolderRequest::KeepBeforeRestore {
        staged: PathBuf::from("/cache/staged"),
    })
    .unwrap();
    let reply: crate::FolderReply = serde_json::from_value(serde_json::json!({
        "kind": "backedUp",
        "outcome": { "kind": "written", "place": "homeBackups" },
    }))
    .unwrap();

    assert_eq!(
        request,
        serde_json::json!({ "kind": "keepBeforeRestore", "staged": "/cache/staged" })
    );
    assert_eq!(
        reply,
        crate::FolderReply::BackedUp {
            outcome: crate::BackUpNow::Written {
                place: BackupPlace::HomeBackups
            }
        }
    );
}

#[test]
fn a_status_without_counts_keeps_that_something_was_left_out_but_not_how_much() {
    let record = BackupRecord {
        history_left_out: Some(crate::HistoryLeftOut {
            sessions: 12,
            kept_from_ms: Some(FIRST_RUN_MS),
        }),
        covers_left_out: 4,
        ..BackupRecord::default()
    };
    let status = BackupStatus::of(AutomaticBackups::default(), &record, FIRST_RUN_MS);

    let (told, told_covers) = (status.history_left_out, status.covers_left_out);
    let without = status.without_counts();
    let withheld = without.history_left_out;

    assert_eq!(told.and_then(|left_out| left_out.sessions), Some(12));
    assert_eq!(withheld.and_then(|left_out| left_out.sessions), None);
    assert_eq!(
        withheld.and_then(|left_out| left_out.kept_from_ms),
        Some(FIRST_RUN_MS)
    );
    assert_eq!(
        told_covers,
        Some(crate::CoversLeftOutShown { series: Some(4) })
    );
    assert_eq!(
        without.covers_left_out,
        Some(crate::CoversLeftOutShown { series: None })
    );
    let nothing = BackupStatus::of(
        AutomaticBackups::default(),
        &BackupRecord::default(),
        FIRST_RUN_MS,
    );
    assert_eq!(nothing.covers_left_out, None);
}

#[tokio::test]
async fn a_copy_before_restoring_that_cannot_be_recorded_is_deleted_and_refused() {
    let library = TestLibrary::with_a_folder("job-before-restore-unrecorded").await;
    let bytes = backup_of(&library).await;
    fs::create_dir_all(library.path().join("automatic-backup-record.json.partial")).unwrap();

    let kept = keep_copy_at(&library, &NoHomeFolders, FIRST_RUN_MS, &bytes);

    assert_eq!(kept, Err(FailureKind::Unwritable));
    assert!(library.private_names().is_empty());
}

fn put_in(homes: &HomeBackups, names: &[&str]) {
    fs::create_dir_all(&homes.folder).unwrap();
    for name in names {
        fs::write(homes.folder.join(name), "a backup").unwrap();
    }
}

fn left_in_home(library: &TestLibrary, homes: &dyn HomeFolders) -> Option<(String, String)> {
    crate::left_in_home(library.path(), homes)
        .into_iter()
        .next()
        .map(|left| (left.file, left.made_on))
}

#[tokio::test]
async fn a_new_install_finds_the_newest_backup_an_earlier_one_left_in_the_home_folder() {
    let scratch = ScratchFolder::new("job-left-in-home");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::empty("job-left").await;
    library.home_on_android().await;
    put_in(
        &homes,
        &[
            "omnileaf-2026-10-12-0900.omnileaf-backup",
            "omnileaf-2026-10-12-0900-2.omnileaf-backup",
            "omnileaf-2026-10-12-0900-10.omnileaf-backup",
            "omnileaf-2026-09-30-2359.omnileaf-backup",
        ],
    );

    let left = left_in_home(&library, &homes);

    assert_eq!(
        left,
        Some((
            "omnileaf-2026-10-12-0900-10.omnileaf-backup".to_owned(),
            "2026-10-12".to_owned()
        ))
    );
    assert_eq!(homes.asked_for.take().as_deref(), Some(HOME_TREE));
}

#[tokio::test]
async fn only_whole_backups_named_by_the_app_count_as_left_in_the_home_folder() {
    let scratch = ScratchFolder::new("job-left-other-files");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::empty("job-left-other").await;
    library.home_on_android().await;
    put_in(
        &homes,
        &[
            "omnileaf-before-restore-2026-10-12-0900.omnileaf-backup",
            "omnileaf-2026-10-12-0900.omnileaf-backup.partial",
            "omnileaf-2026-10-12-0900 (1).omnileaf-backup",
            "omnileaf-2026-10-12-0900-+2.omnileaf-backup",
            "omnileaf-2026-10-12-2460.omnileaf-backup",
            "omnileaf-2026-02-30-0900.omnileaf-backup",
            "omnileaf-2026-00-10-0900.omnileaf-backup",
            "omnileaf-2026-10-12-é00.omnileaf-backup",
            "omnileaf-275761-01-01-0000.omnileaf-backup",
            "my library.omnileaf-backup",
            "library.sqlite",
        ],
    );

    assert_eq!(left_in_home(&library, &homes), None);
}

#[tokio::test]
async fn a_backup_this_install_wrote_is_never_one_an_earlier_install_left() {
    let scratch = ScratchFolder::new("job-left-own");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::with_a_folder("job-left-own").await;
    library.home_on_android().await;
    put_in(&homes, &["omnileaf-2026-10-12-0900.omnileaf-backup"]);

    assert_eq!(
        run_at(&library, &homes, FIRST_RUN_MS),
        BackupRun::Written(BackupPlace::HomeBackups)
    );

    assert_eq!(
        left_in_home(&library, &homes).map(|(file, _)| file),
        Some("omnileaf-2026-10-12-0900.omnileaf-backup".to_owned())
    );
}

#[tokio::test]
async fn no_backup_is_left_in_a_home_folder_inside_the_app_or_out_of_reach() {
    let scratch = ScratchFolder::new("job-left-nowhere");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::empty("job-left-nowhere").await;
    put_in(&homes, &["omnileaf-2026-10-12-0900.omnileaf-backup"]);

    let inside_the_app = left_in_home(&library, &homes);
    library.home_on_android().await;
    let out_of_reach = left_in_home(&library, &NoHomeFolders);

    assert_eq!((inside_the_app, out_of_reach), (None, None));
}

#[tokio::test]
async fn a_folder_named_like_a_backup_is_not_one_left_in_the_home_folder() {
    let scratch = ScratchFolder::new("job-left-folder");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::empty("job-left-folder").await;
    library.home_on_android().await;
    put_in(&homes, &["omnileaf-2026-10-12-0900.omnileaf-backup"]);
    fs::create_dir(
        homes
            .folder
            .join("omnileaf-2026-12-25-0900.omnileaf-backup"),
    )
    .unwrap();

    assert_eq!(
        left_in_home(&library, &homes).map(|(_, made_on)| made_on),
        Some("2026-10-12".to_owned())
    );
}

#[tokio::test]
async fn the_backups_left_in_the_home_folder_come_the_newest_first() {
    let scratch = ScratchFolder::new("job-left-order");
    let homes = HomeBackups::in_scratch(&scratch);
    let library = TestLibrary::empty("job-left-order").await;
    library.home_on_android().await;
    put_in(
        &homes,
        &[
            "omnileaf-2026-10-09-0900.omnileaf-backup",
            "omnileaf-2026-10-12-0900.omnileaf-backup",
            "omnileaf-2026-10-10-0900.omnileaf-backup",
            "omnileaf-2026-10-11-0900.omnileaf-backup",
        ],
    );

    let days: Vec<String> = crate::left_in_home(library.path(), &homes)
        .into_iter()
        .map(|left| left.made_on)
        .collect();

    assert_eq!(
        days,
        ["2026-10-12", "2026-10-11", "2026-10-10", "2026-10-09"]
    );
}

#[tokio::test]
async fn a_backup_this_install_named_but_never_recorded_is_not_one_an_earlier_install_left() {
    let scratch = ScratchFolder::new("job-left-unheard");
    let path = scratch.path().join("Backups");
    let library = TestLibrary::with_a_folder("job-left-unheard").await;
    library.home_on_android().await;
    let folder = UnheardRename {
        inner: ProviderFolder(path.clone()),
        ends: Cell::new(RenameEnds::TimedOut),
    };
    now_at(&library, &Fixed(&folder), FIRST_RUN_MS);
    let own = names_in(&path);
    fs::write(
        path.join("omnileaf-2026-10-12-0900.omnileaf-backup"),
        "a backup",
    )
    .unwrap();

    let left = left_in_home(&library, &Fixed(&folder));

    assert_eq!(own.len(), 1);
    assert_eq!(
        left.map(|(file, _)| file),
        Some("omnileaf-2026-10-12-0900.omnileaf-backup".to_owned())
    );
}
