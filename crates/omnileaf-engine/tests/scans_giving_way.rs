#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

mod adds_giving_way;
mod support;

use std::{
    collections::BTreeSet,
    fmt::Write as _,
    fs,
    future::ready,
    io,
    ops::RangeInclusive,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc,
    },
    time::Duration,
};

use omnileaf_db::rusqlite::Connection;
use omnileaf_engine::{
    AndroidTree, DetailEdits, FileChanges, FileFate, FolderId, FolderRescan, FolderScan,
    FolderScanState, ImportStep, Library, LibraryError, LibraryListing, PowerMode, RemovalTarget,
    RescanConditions, RescanOutcome, ResultKept, RootLocator, ScanCount, ScanId, ScanStep,
    ScanTask, SeriesBookListing, Storage as StorageKind, TreeUri,
};
use omnileaf_formats::{Details, Entry, LocalStorage, RefusedRead, Storage, StoredFile};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, cbz, colliding_books, page_png};
use support::{FixedClock, ScratchFolder};
use tokio::{
    sync::broadcast::Receiver,
    task::JoinHandle,
    time::{sleep, timeout},
};

const DATABASE_FILE: &str = "library.sqlite";
const TREE: &str = "content://documents.test/tree/shelf";
const CLOUD: &str = "Sample Cloud Library";
const OTHER_TREE: &str = "content://documents.test/tree/other";
const OTHER_CLOUD: &str = "Sample Other Cloud Library";
const DEVICE: &str = "Sample Device Library";
const CLOUD_SERIES: &str = "Sample Series 01";
const DEVICE_SERIES: &str = "Sample Series 02";
const RENAMED_FOLDER: &str = "Sample Series 03";
const FIRST_FOLDER: &str = "Sample Series 00";
const SECOND_FOLDER: &str = "Sample Series 001";
const LAST_FOLDER: &str = "Sample Series 04";
const NAMED: &str = "Sample Series 07";
const OTHER_NAMED: &str = "Sample Series 08";
const GIVEN: &str = "Sample Series Renamed";
const SETTLING: &str = "Sample Series 05/v01.cbz";
const BOOKS: usize = 40;
const RECORDED_TOGETHER: usize = 32;
const LATE_BOOK: usize = 12;
const READ_AT_ONCE: usize = 8;
/// Lets the books asked for at once all come late, as those of an app that answers none in time do.
const LATE_AFTER: Duration = Duration::from_millis(50);
const LATE_IN_A_ROW: usize = 20;
/// Past the books a scan reads and records together, so some are recorded before it.
const HELD_BOOK: usize = 36;
const LONG_SILENT: Duration = Duration::from_secs(6);
const SOON: Duration = Duration::from_secs(3);
const WAIT: Duration = Duration::from_secs(20);
const MOMENT: Duration = Duration::from_millis(400);

/// The folder of an app that leaves some questions unanswered until they are let go.
#[derive(Debug)]
struct Shelf {
    device: PathBuf,
    held: Mutex<BTreeSet<PathBuf>>,
    waiting: AtomicUsize,
    is_slow_only: AtomicBool,
    has_fallen_silent: AtomicBool,
    reached: Mutex<Option<mpsc::Sender<()>>>,
    listings: AtomicUsize,
    opened: Mutex<BTreeSet<PathBuf>>,
    late: Mutex<BTreeSet<PathBuf>>,
    came_late: Mutex<BTreeSet<PathBuf>>,
    is_late_first: AtomicBool,
    is_refusing: AtomicBool,
    is_undated: AtomicBool,
    refuses_looks_once: Mutex<BTreeSet<PathBuf>>,
}

#[derive(Debug)]
struct ShelfStorage(Arc<Shelf>);

impl Shelf {
    fn hold(&self, book: usize) -> mpsc::Receiver<()> {
        self.leave_unanswered(book_file(book))
    }

    /// Hands back what tells that the place was asked for.
    fn leave_unanswered(&self, place: PathBuf) -> mpsc::Receiver<()> {
        let (reached, has_reached) = mpsc::channel();
        self.held.lock().unwrap().insert(place);
        *self.reached.lock().unwrap() = Some(reached);
        has_reached
    }

    /// Answers for the places held so far, and holds this one from the same moment.
    fn leaves_only_unanswered(&self, place: PathBuf) -> mpsc::Receiver<()> {
        let (reached, has_reached) = mpsc::channel();
        *self.reached.lock().unwrap() = Some(reached);
        *self.held.lock().unwrap() = BTreeSet::from([place]);
        has_reached
    }

    fn answers_again(&self) {
        self.held.lock().unwrap().clear();
    }

    /// Answers for the book too late, and refuses every other read until it has.
    fn is_late_with(&self, book: usize) {
        self.late.lock().unwrap().insert(book_file(book));
    }

    /// Reads no other book until each late one has come late, however slowly the threads of a scan start.
    fn lets_the_late_come_first(&self, file: &Path) {
        if !self.is_late_first.load(Ordering::SeqCst) || self.late.lock().unwrap().contains(file) {
            return;
        }
        while !self.is_refusing() && !self.has_met_every_late_book() {
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn has_met_every_late_book(&self) -> bool {
        let late = self.late.lock().unwrap();
        late.is_subset(&self.came_late.lock().unwrap())
    }

    /// Lets every question time out from now on.
    fn falls_silent(&self) {
        self.has_fallen_silent.store(true, Ordering::SeqCst);
    }

    fn answers_in_time(&self) -> io::Result<()> {
        if self.has_fallen_silent.load(Ordering::SeqCst) {
            return Err(io::ErrorKind::TimedOut.into());
        }
        Ok(())
    }

    fn answers_late(&self) {
        self.is_refusing.store(false, Ordering::SeqCst);
    }

    fn is_refusing(&self) -> bool {
        self.is_refusing.load(Ordering::SeqCst)
    }

    /// Leaves out the dates of its files, which only opening each then tells.
    fn leaves_dates_out(&self) {
        self.is_undated.store(true, Ordering::SeqCst);
    }

    fn has_undated(&self, path: &Path) -> bool {
        self.is_undated.load(Ordering::SeqCst) && self.device.join(path).is_file()
    }

    fn is_held(&self, place: &Path) -> bool {
        self.held.lock().unwrap().contains(place)
    }

    fn answer(&self, place: &Path) {
        if !self.is_held(place) {
            return;
        }
        self.waiting.fetch_add(1, Ordering::SeqCst);
        if let Some(reached) = self.reached.lock().unwrap().take() {
            reached.send(()).unwrap();
        }
        while self.is_held(place) {
            std::thread::sleep(Duration::from_millis(5));
        }
        self.waiting.fetch_sub(1, Ordering::SeqCst);
    }
}

impl Storage for ShelfStorage {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        if folder.starts_with(CLOUD) {
            self.0.listings.fetch_add(1, Ordering::SeqCst);
        }
        self.0.answer(folder);
        self.0.answers_in_time()?;
        LocalStorage.entries(&self.0.device.join(folder))
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        if self.0.refuses_looks_once.lock().unwrap().remove(path) {
            return Err(RefusedRead::error("an earlier read is unanswered".into()));
        }
        if self.0.has_undated(path) {
            self.open(path)?;
        }
        LocalStorage.details(&self.0.device.join(path))
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        self.0.opened.lock().unwrap().insert(file.to_path_buf());
        self.0.answer(file);
        self.0.answers_in_time()?;
        self.0.lets_the_late_come_first(file);
        if self.0.is_refusing() {
            return Err(RefusedRead::error("an earlier read is unanswered".into()));
        }
        let is_late = self.0.late.lock().unwrap().contains(file);
        if is_late {
            std::thread::sleep(LATE_AFTER);
            let mut came_late = self.0.came_late.lock().unwrap();
            came_late.insert(file.to_path_buf());
            self.0.is_refusing.store(true, Ordering::SeqCst);
            return Err(io::ErrorKind::TimedOut.into());
        }
        LocalStorage.open(&self.0.device.join(file))
    }

    fn tells_details(&self, path: &Path) -> bool {
        !self.0.has_undated(path)
    }

    fn refuses_reads(&self) -> bool {
        self.0.is_refusing()
    }

    fn silent_for(&self) -> Option<Duration> {
        let is_silent = self.0.waiting.load(Ordering::SeqCst) > 0;
        let silence = if self.0.is_slow_only.load(Ordering::SeqCst) {
            Duration::ZERO
        } else {
            LONG_SILENT
        };
        is_silent.then_some(silence)
    }
}

/// Whether a scan stops midway, since others make it give way, the catalog fails or nobody waits for it any more, and is then finished by another.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Reading {
    InOneGo,
    FinishedLater,
    FinishedAfterAnError,
    FinishedAfterBeingDropped,
}

impl Reading {
    const EVERY: [Self; 4] = [
        Self::InOneGo,
        Self::FinishedLater,
        Self::FinishedAfterAnError,
        Self::FinishedAfterBeingDropped,
    ];
}

struct Conditions;

impl RescanConditions for Conditions {
    fn storage_of(&self, _folder: &Path) -> impl Future<Output = StorageKind> + Send {
        ready(StorageKind::Local)
    }

    fn power_mode(&self) -> impl Future<Output = PowerMode> + Send {
        ready(PowerMode::Normal)
    }
}

struct Scanned {
    shelf: Arc<Shelf>,
    library: Arc<Library>,
    scratch: ScratchFolder,
    home: ScratchFolder,
}

/// Lets a held opening go even when a test fails, since the library waits for it to end.
impl Drop for Scanned {
    fn drop(&mut self) {
        self.shelf.answers_again();
    }
}

fn book_file(book: usize) -> PathBuf {
    Path::new(CLOUD)
        .join(CLOUD_SERIES)
        .join(format!("{CLOUD_SERIES} v{book:02}.cbz"))
}

/// A book in another folder of the cloud than the series.
fn in_the_cloud(folder: &str, book: usize) -> PathBuf {
    Path::new(CLOUD)
        .join(folder)
        .join(format!("v{book:02}.cbz"))
}

fn archive(seed: usize) -> Vec<u8> {
    let page = ArchiveEntry {
        name: "001.png".to_owned(),
        bytes: page_png(seed as u64, 0, PageShape::Portrait).unwrap(),
    };
    cbz(&[page], Compression::Stored).unwrap()
}

fn archive_naming(seed: usize, series: &str) -> Vec<u8> {
    let page = ArchiveEntry {
        name: "001.png".to_owned(),
        bytes: page_png(seed as u64, 0, PageShape::Portrait).unwrap(),
    };
    let details = ArchiveEntry {
        name: "ComicInfo.xml".to_owned(),
        bytes: format!("<ComicInfo><Series>{series}</Series></ComicInfo>").into_bytes(),
    };
    cbz(&[page, details], Compression::Stored).unwrap()
}

fn cloud_tree() -> AndroidTree {
    let tree = TreeUri::parse(TREE.to_owned()).unwrap();
    AndroidTree::new(tree, CLOUD.to_owned(), "Sample Cloud".to_owned()).unwrap()
}

fn cloud() -> RootLocator {
    RootLocator::AndroidTree(cloud_tree())
}

/// The same folder, chosen again by another address.
fn cloud_chosen_again() -> RootLocator {
    let tree = TreeUri::parse(OTHER_TREE.to_owned()).unwrap();
    let app = "Sample Cloud".to_owned();
    RootLocator::AndroidTree(AndroidTree::new(tree, CLOUD.to_owned(), app).unwrap())
}

fn other_cloud() -> RootLocator {
    let tree = TreeUri::parse(OTHER_TREE.to_owned()).unwrap();
    let app = "Sample Other Cloud".to_owned();
    RootLocator::AndroidTree(AndroidTree::new(tree, OTHER_CLOUD.to_owned(), app).unwrap())
}

/// The outcomes among the states told since the last look.
fn outcomes_told(told: &mut Receiver<FolderScanState>) -> Vec<RescanOutcome> {
    std::iter::from_fn(|| told.try_recv().ok())
        .filter_map(|state| outcome_in(&state))
        .collect()
}

fn outcome_in(state: &FolderScanState) -> Option<RescanOutcome> {
    match &state.task {
        ScanTask::Rescanning {
            step: ScanStep::Finished { result },
            ..
        } => Some(result.outcome.clone()),
        _ => None,
    }
}

impl Scanned {
    async fn new(name: &str) -> Self {
        let scratch = ScratchFolder::new(name);
        let home = ScratchFolder::new(&format!("{name}-home"));
        for series in [
            Path::new(CLOUD).join(CLOUD_SERIES),
            Path::new(DEVICE).join(DEVICE_SERIES),
        ] {
            fs::create_dir_all(scratch.path().join(series)).unwrap();
        }
        let shelf = Arc::new(Shelf {
            device: scratch.path().to_path_buf(),
            held: Mutex::default(),
            waiting: AtomicUsize::new(0),
            is_slow_only: AtomicBool::new(false),
            has_fallen_silent: AtomicBool::new(false),
            reached: Mutex::default(),
            listings: AtomicUsize::new(0),
            opened: Mutex::default(),
            late: Mutex::default(),
            came_late: Mutex::default(),
            is_late_first: AtomicBool::new(false),
            is_refusing: AtomicBool::new(false),
            is_undated: AtomicBool::new(false),
            refuses_looks_once: Mutex::default(),
        });
        let library = opens(&shelf, &home).await;
        let scanned = Self {
            shelf,
            library,
            scratch,
            home,
        };
        let local = Path::new(DEVICE).join(DEVICE_SERIES).join("Local v01.cbz");
        fs::write(scanned.scratch.path().join(local), archive(1_000)).unwrap();
        let device = scanned.scratch.path().join(DEVICE);
        scanned.library.add_folder(device).await.unwrap();
        scanned
    }

    fn write(&self, books: impl IntoIterator<Item = usize>) {
        for book in books {
            fs::write(self.shelf.device.join(book_file(book)), archive(book)).unwrap();
        }
    }

    fn write_in(&self, folder: &str, books: impl IntoIterator<Item = usize>) {
        fs::create_dir_all(self.shelf.device.join(CLOUD).join(folder)).unwrap();
        for book in books {
            let file = self.shelf.device.join(in_the_cloud(folder, book));
            fs::write(file, archive(book)).unwrap();
        }
    }

    /// Writes books whose own details name a series into a folder of the cloud.
    fn write_naming(&self, folder: &str, books: impl IntoIterator<Item = usize>, series: &str) {
        let folder = self.shelf.device.join(CLOUD).join(folder);
        fs::create_dir_all(&folder).unwrap();
        for book in books {
            let file = folder.join(format!("v{book:02}.cbz"));
            fs::write(file, archive_naming(book, series)).unwrap();
        }
    }

    /// Reads the cloud folder, whose last book is the one a scan gives way at.
    async fn reads(&self, reading: Reading, last: &Path) {
        match reading {
            Reading::InOneGo => {}
            Reading::FinishedLater => self.gives_way_at(last).await,
            Reading::FinishedAfterAnError => self.fails_over(&file_beside(last)).await,
            Reading::FinishedAfterBeingDropped => self.is_dropped_at(last).await,
        }
        let rescan = self.rescans().await.await.unwrap();
        assert!(matches!(rescan.outcome, RescanOutcome::Rescanned(_)));
    }

    /// Reads the cloud folder while the catalog does not take in the row.
    async fn fails_over(&self, row: &str) {
        let catalog = self.does_not_take_in(row);
        let id = self.id(CLOUD).await;

        let rescan = self.library.rescan_folder(id).await;

        assert!(
            matches!(rescan, Err(LibraryError::Database(_))),
            "{rescan:?}"
        );
        takes_in_everything_again(&catalog);
    }

    fn does_not_take_in(&self, row: &str) -> Connection {
        let catalog = Connection::open(self.home.path().join(DATABASE_FILE)).unwrap();
        catalog
            .execute_batch(&format!(
                "CREATE TRIGGER has_no_room BEFORE INSERT ON {row}
                 BEGIN SELECT RAISE(ABORT, 'no room is left'); END"
            ))
            .unwrap();
        catalog
    }

    async fn is_dropped_at(&self, book: &Path) {
        let held = self.shelf.leave_unanswered(Path::new(CLOUD).join(book));
        let rescan = self.rescans().await;
        is_asked_for(&held);
        rescan.abort();
        assert!(rescan.await.unwrap_err().is_cancelled());
        self.shelf.answers_again();
    }

    async fn gives_way_at(&self, book: &Path) {
        let held = self.shelf.leave_unanswered(Path::new(CLOUD).join(book));
        let rescan = self.rescans().await;
        is_asked_for(&held);
        let removed = timeout(SOON, self.removes(DEVICE).await).await;
        removed.unwrap().unwrap();
        let rescan = timeout(SOON, rescan).await.unwrap().unwrap();
        assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
        self.shelf.answers_again();
    }

    /// Gives a series another title and the 18+ mark.
    async fn edits(&self, series: &str) {
        let edits = DetailEdits {
            title: Some(GIVEN.to_owned()),
            people: None,
            tags: Some(vec!["storms".to_owned()]),
            summary: None,
            is_marked_adult: true,
        };
        let listed = self.library.series(LibraryListing::default(), None);
        let listed = listed.await.unwrap().series;
        let edited = listed.into_iter().find(|listed| listed.title == series);
        let edited = edited.unwrap().id;
        self.library
            .edit_series_details(edited, edits)
            .await
            .unwrap();
    }

    /// The series listed, with the tags set on each and whether it is marked 18+.
    async fn titles(&self) -> Vec<(String, Option<Vec<String>>, bool)> {
        let listed = self.library.series(LibraryListing::default(), None);
        let mut titles = Vec::new();
        for series in listed.await.unwrap().series {
            let details = self.library.series_details(series.id).await.unwrap();
            titles.push((series.title, details.tags.edited, details.is_marked_adult));
        }
        titles
    }

    /// A library whose cloud folder once held a series with edits, which was deleted since.
    async fn with_edits_left_behind(name: &str) -> Self {
        let scanned = Self::new(name).await;
        let folder = scanned.shelf.device.join(CLOUD).join(LAST_FOLDER);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("v90.cbz"), archive(90)).unwrap();
        scanned.write(0..1);
        scanned.library.add_folder(cloud()).await.unwrap();
        scanned.edits(LAST_FOLDER).await;
        fs::remove_dir_all(folder).unwrap();
        scanned.rescans().await.await.unwrap();
        scanned
    }

    /// A library whose cloud folder holds a file listed as a book of the device's folder, which could not be read to tell them apart.
    async fn with_a_file_waiting_to_settle(name: &str) -> Self {
        let scanned = Self::new(name).await;
        let twins = colliding_books(Compression::Stored).unwrap();
        let device = scanned.scratch.path().join(DEVICE);
        fs::write(device.join(DEVICE_SERIES).join("Local v02.cbz"), &twins[0]).unwrap();
        let id = scanned.id(DEVICE).await;
        scanned.library.rescan_folder(id).await.unwrap();
        let unplugged = device.with_extension("unplugged");
        fs::rename(&device, &unplugged).unwrap();
        scanned.write(0..=RECORDED_TOGETHER);
        let settling = scanned.shelf.device.join(CLOUD).join(SETTLING);
        fs::create_dir_all(settling.parent().unwrap()).unwrap();
        fs::write(settling, &twins[1]).unwrap();
        scanned.library.add_folder(cloud()).await.unwrap();
        fs::rename(&unplugged, &device).unwrap();
        scanned
    }

    /// A library whose cloud folder holds its first book, with the others written since.
    async fn with_books_to_find(name: &str) -> Self {
        let scanned = Self::new(name).await;
        scanned.write(0..1);
        scanned.library.add_folder(cloud()).await.unwrap();
        scanned.write(1..BOOKS);
        scanned
    }

    async fn folder(&self, name: &str) -> Option<(FolderId, bool)> {
        let folders = self.library.folders(None).await.unwrap().folders;
        let folder = folders.iter().find(|folder| folder.name == name)?;
        Some((folder.id, folder.is_available))
    }

    async fn is_available(&self, name: &str) -> bool {
        self.folder(name).await.unwrap().1
    }

    /// Rescans while the cloud folder is gone, then brings it back.
    async fn misses_the_folder_once(&self) {
        let (folder, aside) = (
            self.shelf.device.join(CLOUD),
            self.shelf.device.join("Aside"),
        );
        fs::rename(&folder, &aside).unwrap();
        self.rescans().await.await.unwrap();
        assert!(!self.is_available(CLOUD).await);
        fs::rename(&aside, &folder).unwrap();
    }

    async fn id(&self, name: &str) -> FolderId {
        self.folder(name).await.unwrap().0
    }

    async fn rescans(&self) -> JoinHandle<FolderRescan> {
        self.rescans_folder(CLOUD).await
    }

    async fn rescans_folder(&self, name: &str) -> JoinHandle<FolderRescan> {
        let (library, id) = (Arc::clone(&self.library), self.id(name).await);
        tokio::spawn(async move { library.rescan_folder(id).await.unwrap() })
    }

    /// Rescans as the folder settings do, which show the result until it is dismissed.
    async fn rescans_for_the_page(&self) -> JoinHandle<()> {
        let (library, id) = (Arc::clone(&self.library), self.id(CLOUD).await);
        tokio::spawn(async move {
            let ended = library.rescan_folder_followed(id, ResultKept::UntilForgotten);
            assert_eq!(ended.await.failure, None);
        })
    }

    async fn imports(&self) -> (ScanId, JoinHandle<()>) {
        self.imports_tree(cloud_tree()).await
    }

    async fn imports_tree(&self, tree: AndroidTree) -> (ScanId, JoinHandle<()>) {
        let queued = self.library.queue_android_import(tree).await;
        let import = queued.unwrap();
        let (id, library) = (import.id(), Arc::clone(&self.library));
        let running =
            tokio::spawn(async move { library.run_android_import(import).await.unwrap() });
        (id, running)
    }

    async fn gives_way_to_a_removal(&self, scan: JoinHandle<()>) {
        let removed = timeout(SOON, self.removes(DEVICE).await).await;
        removed.unwrap().unwrap();
        timeout(SOON, scan).await.unwrap().unwrap();
    }

    fn outcomes_kept(&self) -> Vec<RescanOutcome> {
        let kept = self.library.folder_scans().current();
        kept.iter().filter_map(outcome_in).collect()
    }

    async fn keeps_an_outcome_in_time(&self) -> RescanOutcome {
        self.keeps_in_time(Some).await
    }

    /// The changes a scan that read the folder to its end tells.
    async fn keeps_changes_in_time(&self) -> FileChanges {
        self.keeps_in_time(|outcome| match outcome {
            RescanOutcome::Rescanned(changes) => Some(changes),
            _ => None,
        })
        .await
    }

    async fn keeps_in_time<T>(&self, sought: impl Fn(RescanOutcome) -> Option<T>) -> T {
        let kept = timeout(WAIT, async {
            loop {
                if let Some(found) = self.outcomes_kept().pop().and_then(&sought) {
                    return found;
                }
                sleep(Duration::from_millis(20)).await;
            }
        });
        kept.await.unwrap()
    }

    async fn removes(&self, name: &str) -> JoinHandle<()> {
        let (library, id) = (Arc::clone(&self.library), self.id(name).await);
        tokio::spawn(async move { library.remove_folder(id).await.unwrap() })
    }

    /// What the app runs for as long as it is open, which here has regular rescans turned off.
    fn runs_in_the_background(&self) -> JoinHandle<()> {
        let library = Arc::clone(&self.library);
        tokio::spawn(async move { library.rescan_on_schedule(&Conditions, || ready(())).await })
    }

    /// Answers each late read a moment after the scan has given up on it.
    fn keeps_answering_late(&self) -> JoinHandle<()> {
        let app = Arc::clone(&self.shelf);
        tokio::spawn(async move {
            loop {
                sleep(MOMENT).await;
                app.answers_late();
            }
        })
    }

    /// Has two books come late, then answers for the first alone, the second coming late once that has been read.
    async fn answers_for_one_of_two(&self, [first, second]: &[PathBuf; 2]) {
        assert_eq!(
            *self.shelf.came_late.lock().unwrap(),
            [first.clone(), second.clone()].into()
        );
        self.shelf.late.lock().unwrap().remove(first);
        let held = self.shelf.leave_unanswered(second.clone());
        self.shelf.answers_late();
        is_asked_for(&held);
        sleep(MOMENT).await;
        self.shelf.answers_again();
        self.starts_to_refuse_in_time().await;
        self.shelf.late.lock().unwrap().clear();
    }

    async fn starts_to_refuse_in_time(&self) {
        let refusing = timeout(WAIT, async {
            while !self.shelf.is_refusing() {
                sleep(Duration::from_millis(20)).await;
            }
        });
        refusing.await.unwrap();
    }

    /// Has the app answer after each scan it refused, until each of these books has come late and no other has been read.
    async fn meets_only_late_books(&self, late: RangeInclusive<usize>) {
        self.shelf.is_late_first.store(true, Ordering::SeqCst);
        for book in late {
            self.shelf.is_late_with(book);
        }
        self.rescans_for_the_page().await.await.unwrap();
        let met = timeout(WAIT, async {
            loop {
                if self.has_ended_refused() {
                    if self.shelf.has_met_every_late_book() {
                        return;
                    }
                    self.shelf.answers_late();
                }
                sleep(Duration::from_millis(20)).await;
            }
        });
        met.await.unwrap();
    }

    /// Whether the app refuses reads and no scan is left running that would go on once it answers.
    fn has_ended_refused(&self) -> bool {
        let scans = self.library.folder_scans().current();
        self.shelf.is_refusing() && scans.iter().all(|scan| outcome_in(scan).is_some())
    }

    async fn listed(&self) -> usize {
        let listed = self.library.series(LibraryListing::default(), None);
        let Some(series) = listed
            .await
            .unwrap()
            .series
            .into_iter()
            .find(|series| series.title == CLOUD_SERIES)
        else {
            return 0;
        };
        let books = self
            .library
            .series_books(series.id, SeriesBookListing::default(), None);
        books.await.unwrap().books.len()
    }

    /// Takes every book of the cloud folder out of the library, and the folder too.
    async fn removes_every_book(&self) {
        self.removes_the_series().await;
        self.removes(CLOUD).await.await.unwrap();
    }

    fn adds_the_cloud_folder(&self) -> JoinHandle<()> {
        let library = Arc::clone(&self.library);
        tokio::spawn(async move {
            library.add_folder(cloud()).await.unwrap();
        })
    }

    /// Adds a folder whose books had all been removed from the library, and gives way midway.
    async fn half_adds_removed_books(&self) {
        self.write(0..BOOKS);
        self.adds_the_cloud_folder().await.unwrap();
        self.removes_every_book().await;
        self.half_adds_the_cloud_folder().await;
    }

    async fn half_adds_the_cloud_folder(&self) {
        let held = self.shelf.hold(HELD_BOOK);
        let adding = self.adds_the_cloud_folder();
        is_asked_for(&held);
        self.gives_way_to_a_removal(adding).await;
        self.shelf.answers_again();
    }

    /// Takes the books listed so far out of the library, and says how many those were.
    async fn removes_the_series(&self) -> usize {
        let books = self.listed().await;
        let listed = self.library.series(LibraryListing::default(), None).await;
        let series = listed.unwrap().series.into_iter();
        let series = series.filter(|series| series.title == CLOUD_SERIES);
        let targets: Vec<_> = series
            .map(|series| RemovalTarget::Series { id: series.id })
            .collect();
        let removed = self.library.remove_from_library(&targets, FileFate::keep());
        removed.await.unwrap();
        books
    }

    async fn lists_every_book_in_time(&self) -> bool {
        timeout(WAIT, async {
            while self.listed().await < BOOKS {
                sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .is_ok()
    }

    fn listings(&self) -> usize {
        self.shelf.listings.load(Ordering::SeqCst)
    }
}

/// Opens the library as the app does with regular rescans turned off.
async fn opens(shelf: &Arc<Shelf>, home: &ScratchFolder) -> Arc<Library> {
    let storage: Arc<dyn Storage> = Arc::new(ShelfStorage(Arc::clone(shelf)));
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap()
        .reading_trees_with(Arc::new(move |_| Arc::clone(&storage)));
    library.set_scheduled_rescans(false);
    Arc::new(library)
}

fn takes_in_everything_again(catalog: &Connection) {
    catalog.execute_batch("DROP TRIGGER has_no_room").unwrap();
}

/// A file in the folder of the book.
fn file_beside(book: &Path) -> String {
    let folder = as_stored(book.parent().unwrap());
    format!("book_file WHEN instr(new.location, {folder}) > 0")
}

/// What is set on a series once the book is filed, which comes last in the write that files it.
fn setting_after(book: &Path) -> String {
    let book = as_stored(book);
    format!("sync_register WHEN EXISTS (SELECT 1 FROM book_file WHERE instr(location, {book}) > 0)")
}

/// The path as the catalog spells it on this platform, written as an SQL blob.
fn as_stored(path: &Path) -> String {
    let mut blob = "x'".to_owned();
    for byte in platform_bytes(path) {
        write!(blob, "{byte:02x}").unwrap();
    }
    blob.push('\'');
    blob
}

#[cfg(unix)]
fn platform_bytes(path: &Path) -> Vec<u8> {
    use std::os::unix::ffi::OsStrExt;

    path.as_os_str().as_bytes().to_vec()
}

#[cfg(windows)]
fn platform_bytes(path: &Path) -> Vec<u8> {
    use std::os::windows::ffi::OsStrExt;

    path.as_os_str()
        .encode_wide()
        .flat_map(u16::to_le_bytes)
        .collect()
}

#[track_caller]
fn is_asked_for(book: &mpsc::Receiver<()>) {
    book.recv_timeout(WAIT).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_silent_scan_gives_way_to_a_folder_being_removed_and_keeps_what_it_had() {
    let scanned = Scanned::with_books_to_find("gives-way").await;
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    let removed = timeout(SOON, scanned.removes(DEVICE).await).await;

    removed.unwrap().unwrap();
    assert!(scanned.folder(DEVICE).await.is_none());
    let rescan = timeout(SOON, rescan).await.unwrap().unwrap();
    assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
    assert!(scanned.folder(CLOUD).await.unwrap().1);
    assert!(scanned.listed().await >= 32);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gave_way_is_tried_again_by_itself() {
    let scanned = Scanned::with_books_to_find("tried-again").await;
    let background = scanned.runs_in_the_background();
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    let removal = scanned.removes(DEVICE).await;
    timeout(SOON, rescan).await.unwrap().unwrap();
    scanned.shelf.answers_again();

    assert!(scanned.lists_every_book_in_time().await);
    removal.await.unwrap();
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_gives_way_while_its_app_lists_nothing_and_is_tried_again() {
    let scanned = Scanned::with_books_to_find("lists-nothing").await;
    let background = scanned.runs_in_the_background();
    let held = scanned.shelf.leave_unanswered(PathBuf::from(CLOUD));
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    let removed = timeout(SOON, scanned.removes(DEVICE).await).await;

    removed.unwrap().unwrap();
    let rescan = timeout(SOON, rescan).await.unwrap().unwrap();
    assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
    assert!(scanned.folder(CLOUD).await.unwrap().1);
    scanned.shelf.answers_again();
    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_folder_whose_app_lists_nothing_is_not_added_while_others_wait() {
    let scanned = Scanned::new("new-lists-nothing").await;
    scanned.write(0..1);
    let held = scanned.shelf.leave_unanswered(PathBuf::from(CLOUD));
    let library = Arc::clone(&scanned.library);
    let adding = tokio::spawn(async move { library.add_folder(cloud()).await });
    is_asked_for(&held);

    let removed = timeout(SOON, scanned.removes(DEVICE).await).await;

    removed.unwrap().unwrap();
    let added = timeout(SOON, adding).await.unwrap().unwrap();
    assert!(matches!(
        added,
        Err(LibraryError::FolderUnreadable { source, .. }) if source.kind() == io::ErrorKind::TimedOut
    ));
    assert!(scanned.folder(CLOUD).await.is_none());
    scanned.shelf.answers_again();
    sleep(MOMENT).await;
    assert_eq!(scanned.listings(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gave_way_waits_for_the_open_book_to_close() {
    let scanned = Scanned::with_books_to_find("book-open").await;
    let background = scanned.runs_in_the_background();
    scanned.library.set_book_open(true);
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);
    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    timeout(SOON, rescan).await.unwrap().unwrap();
    scanned.shelf.answers_again();

    let listings = scanned.listings();
    sleep(MOMENT).await;
    assert_eq!(scanned.listings(), listings);
    scanned.library.set_book_open(false);

    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gave_way_waits_for_a_book_opened_while_another_folder_was_read() {
    let scanned = Scanned::with_books_to_find("opened-meanwhile").await;
    fs::create_dir_all(scanned.shelf.device.join(OTHER_CLOUD)).unwrap();
    scanned.library.add_folder(other_cloud()).await.unwrap();
    let background = scanned.runs_in_the_background();
    scanned.library.set_book_open(true);
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);
    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    timeout(SOON, rescan).await.unwrap().unwrap();
    scanned.shelf.answers_again();
    let other_listed = scanned.shelf.leave_unanswered(PathBuf::from(OTHER_CLOUD));
    let other_rescan = scanned.rescans_folder(OTHER_CLOUD).await;
    is_asked_for(&other_listed);

    scanned.library.set_book_open(false);
    sleep(MOMENT).await;
    scanned.library.set_book_open(true);
    let listings = scanned.listings();
    scanned.shelf.answers_again();
    other_rescan.await.unwrap();

    sleep(MOMENT).await;
    assert_eq!(scanned.listings(), listings);
    scanned.library.set_book_open(false);
    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_the_app_closed_in_the_middle_of_is_completed_by_the_rescan_at_its_start() {
    let mut scanned = Scanned::new("closed-midway").await;
    scanned.write(0..BOOKS);
    let held = scanned.shelf.hold(HELD_BOOK);
    let adding = scanned.adds_the_cloud_folder();
    is_asked_for(&held);
    adding.abort();
    assert!(adding.await.unwrap_err().is_cancelled());
    scanned.shelf.answers_again();

    scanned.library = opens(&scanned.shelf, &scanned.home).await;
    assert_eq!(scanned.listed().await, RECORDED_TOGETHER);
    scanned.library.rescan_folders().await.unwrap();

    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gives_way_a_second_time_waits_for_the_next_rescan() {
    let scanned = Scanned::with_books_to_find("second-time").await;
    let background = scanned.runs_in_the_background();
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);
    let held_again = scanned.shelf.hold(HELD_BOOK);
    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    timeout(SOON, rescan).await.unwrap().unwrap();
    is_asked_for(&held_again);
    let held_once_more = scanned.shelf.hold(HELD_BOOK);

    let device = scanned.scratch.path().join(DEVICE);
    let added = timeout(SOON, scanned.library.add_folder(device)).await;

    added.unwrap().unwrap();
    assert_eq!(
        held_once_more.recv_timeout(MOMENT),
        Err(mpsc::RecvTimeoutError::Timeout)
    );
    scanned.shelf.answers_again();
    scanned.rescans().await.await.unwrap();
    assert_eq!(scanned.listed().await, BOOKS);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_goes_while_its_own_scan_is_silent() {
    let scanned = Scanned::with_books_to_find("own-folder").await;
    let background = scanned.runs_in_the_background();
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    let removed = timeout(SOON, scanned.removes(CLOUD).await).await;

    removed.unwrap().unwrap();
    rescan.await.unwrap();
    let listings = scanned.listings();
    sleep(MOMENT).await;
    assert!(scanned.folder(CLOUD).await.is_none());
    assert_eq!((scanned.listed().await, scanned.listings()), (0, listings));
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_silent_scan_goes_on_while_nothing_waits_for_the_library() {
    let scanned = Scanned::with_books_to_find("nothing-waits").await;
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    sleep(MOMENT).await;
    assert!(!rescan.is_finished());
    scanned.shelf.answers_again();

    let rescan = rescan.await.unwrap();
    assert!(matches!(rescan.outcome, RescanOutcome::Rescanned(_)));
    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_its_app_still_answers_makes_the_others_wait() {
    let scanned = Scanned::with_books_to_find("still-answers").await;
    scanned.shelf.is_slow_only.store(true, Ordering::SeqCst);
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans().await;
    is_asked_for(&held);

    let removal = scanned.removes(DEVICE).await;
    sleep(MOMENT).await;
    assert!(!removal.is_finished());
    scanned.shelf.answers_again();

    let rescan = rescan.await.unwrap();
    assert!(matches!(rescan.outcome, RescanOutcome::Rescanned(_)));
    removal.await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_being_added_gives_way_too_and_is_read_to_its_end_later() {
    let scanned = Scanned::new("adding-gives-way").await;
    scanned.write(0..BOOKS);
    let background = scanned.runs_in_the_background();
    let held = scanned.shelf.hold(HELD_BOOK);
    let adding: JoinHandle<FolderScan> = {
        let library = Arc::clone(&scanned.library);
        tokio::spawn(async move { library.add_folder(cloud()).await.unwrap() })
    };
    is_asked_for(&held);

    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    let added = timeout(SOON, adding).await.unwrap().unwrap();

    assert_eq!((added.books, added.unreadable_books), (Some(32), Some(8)));
    scanned.shelf.answers_again();
    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_import_whose_app_is_silent_ends_when_cancelled() {
    let scanned = Scanned::new("import-cancelled").await;
    scanned.write(0..BOOKS);
    let held = scanned.shelf.hold(HELD_BOOK);
    let (id, running) = scanned.imports().await;
    is_asked_for(&held);

    let cancelled = timeout(SOON, scanned.library.cancel_android_import(id)).await;

    cancelled.unwrap().unwrap();
    running.await.unwrap();
    assert!(scanned.folder(CLOUD).await.is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_rescan_that_gave_way_tells_no_result_until_it_was_repeated() {
    let scanned = Scanned::with_books_to_find("rescan-tells").await;
    let background = scanned.runs_in_the_background();
    let mut told = scanned.library.folder_scans().subscribe();
    let mut replaced = scanned.library.folder_scans().subscribe_replaced();
    scanned.library.set_book_open(true);
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);

    scanned.gives_way_to_a_removal(rescan).await;

    assert_eq!(outcomes_told(&mut told), []);
    assert_eq!(scanned.library.folder_scans().current(), []);
    replaced.try_recv().unwrap();
    scanned.shelf.answers_again();
    scanned.library.set_book_open(false);
    let outcome = scanned.keeps_an_outcome_in_time().await;
    assert!(matches!(
        outcome,
        RescanOutcome::Rescanned(changes) if changes.unreadable_books == Some(0)
    ));
    assert_eq!(scanned.listed().await, BOOKS);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gives_way_a_second_time_tells_its_result() {
    let scanned = Scanned::with_books_to_find("second-tells").await;
    let background = scanned.runs_in_the_background();
    let mut told = scanned.library.folder_scans().subscribe();
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);
    let held_again = scanned.shelf.hold(HELD_BOOK);
    scanned.gives_way_to_a_removal(rescan).await;
    is_asked_for(&held_again);
    assert_eq!(outcomes_told(&mut told), []);

    let device = scanned.scratch.path().join(DEVICE);
    let added = timeout(SOON, scanned.library.add_folder(device)).await;

    added.unwrap().unwrap();
    assert_eq!(
        scanned.keeps_an_outcome_in_time().await,
        RescanOutcome::Unreachable
    );
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_past_late_books_deleted_since_gives_way_and_is_still_repeated() {
    let scanned = Scanned::with_books_to_find("late-deleted").await;
    let late = 1..=5 * READ_AT_ONCE;
    scanned.write(late.clone());
    let others = 100..100 + 2 * RECORDED_TOGETHER + 2;
    scanned.write_naming(LAST_FOLDER, others.clone(), NAMED);
    let other = |book: usize| in_the_cloud(LAST_FOLDER, book);
    let background = scanned.runs_in_the_background();
    scanned.meets_only_late_books(late.clone()).await;
    for book in late {
        fs::remove_file(scanned.shelf.device.join(book_file(book))).unwrap();
    }

    let second_part = other(others.start + RECORDED_TOGETHER);
    let held = scanned.shelf.leave_unanswered(second_part.clone());
    scanned.shelf.answers_late();
    is_asked_for(&held);
    let held_again = scanned.shelf.leave_unanswered(second_part);
    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    is_asked_for(&held_again);
    let held_at_the_end = scanned.shelf.leaves_only_unanswered(other(others.end - 1));
    is_asked_for(&held_at_the_end);
    let device = scanned.scratch.path().join(DEVICE);
    let added = timeout(SOON, scanned.library.add_folder(device)).await;
    added.unwrap().unwrap();
    scanned.shelf.answers_again();

    let changes = scanned.keeps_changes_in_time().await;

    assert_eq!(changes.unreadable_books, Some(0));
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_that_is_back_can_be_read_after_its_scan_gave_way() {
    let scanned = Scanned::with_books_to_find("back-again").await;
    scanned.misses_the_folder_once().await;
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);

    scanned.gives_way_to_a_removal(rescan).await;

    assert!(scanned.is_available(CLOUD).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_missing_folder_stays_missing_when_its_scan_gave_way_before_it_was_listed() {
    let scanned = Scanned::with_books_to_find("still-missing").await;
    scanned.misses_the_folder_once().await;
    let held = scanned.shelf.leave_unanswered(PathBuf::from(CLOUD));
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);

    scanned.gives_way_to_a_removal(rescan).await;

    assert!(!scanned.is_available(CLOUD).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_that_is_back_can_be_read_after_adding_it_again_gave_way() {
    let scanned = Scanned::with_books_to_find("added-again").await;
    scanned.misses_the_folder_once().await;
    let held = scanned.shelf.hold(HELD_BOOK);
    let adding = scanned.adds_the_cloud_folder();
    is_asked_for(&held);

    scanned.gives_way_to_a_removal(adding).await;

    assert!(scanned.is_available(CLOUD).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn books_refused_after_one_that_came_late_are_read_once_the_app_has_answered() {
    let scanned = Scanned::with_books_to_find("came-late").await;
    let background = scanned.runs_in_the_background();
    let mut told = scanned.library.folder_scans().subscribe();
    scanned.shelf.is_late_with(LATE_BOOK);

    scanned.rescans_for_the_page().await.await.unwrap();

    assert!(scanned.shelf.is_refusing());
    let (listed, listings) = (scanned.listed().await, scanned.listings());
    assert!((1..BOOKS - 1).contains(&listed), "{listed}");
    sleep(MOMENT).await;
    assert_eq!(scanned.listings(), listings);
    assert_eq!(outcomes_told(&mut told), [RescanOutcome::Unreachable]);
    scanned.shelf.late.lock().unwrap().clear();
    scanned.shelf.answers_late();
    let changes = scanned.keeps_changes_in_time().await;
    assert_eq!(changes.unreadable_books, Some(0));
    assert_eq!(scanned.listed().await, BOOKS);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_rescan_the_reader_asked_for_tells_its_result_when_the_app_refuses_for_good() {
    let scanned = Scanned::with_books_to_find("refuses-for-good").await;
    let background = scanned.runs_in_the_background();
    scanned.shelf.is_late_with(LATE_BOOK);

    scanned.rescans_for_the_page().await.await.unwrap();

    assert_eq!(scanned.outcomes_kept(), [RescanOutcome::Unreachable]);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_repeat_refused_in_its_turn_leaves_the_reader_told() {
    let scanned = Scanned::with_books_to_find("refused-in-turn").await;
    scanned.write(BOOKS..2 * BOOKS);
    let background = scanned.runs_in_the_background();
    scanned.shelf.is_late_with(LATE_BOOK);
    scanned.shelf.is_late_with(HELD_BOOK);
    scanned.rescans_for_the_page().await.await.unwrap();

    scanned.shelf.answers_late();

    let refused_again = timeout(WAIT, async {
        while !scanned.shelf.is_refusing() {
            sleep(Duration::from_millis(5)).await;
        }
    });
    refused_again.await.unwrap();
    assert_eq!(
        scanned.keeps_an_outcome_in_time().await,
        RescanOutcome::Unreachable
    );
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_rescan_nobody_asked_for_tells_no_result_when_its_app_refuses_reads() {
    let scanned = Scanned::with_books_to_find("nobody-asked").await;
    let mut told = scanned.library.folder_scans().subscribe();
    scanned.shelf.is_late_with(LATE_BOOK);

    scanned.rescans().await.await.unwrap();

    assert!(scanned.shelf.is_refusing());
    assert_eq!(outcomes_told(&mut told), []);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_book_that_always_comes_late_keeps_no_other_from_being_read() {
    let scanned = Scanned::with_books_to_find("always-late").await;
    let background = scanned.runs_in_the_background();
    scanned.shelf.is_late_with(1);
    let answering = scanned.keeps_answering_late();

    scanned.rescans_for_the_page().await.await.unwrap();

    let changes = scanned.keeps_changes_in_time().await;
    assert_eq!(changes.unreadable_books, Some(1));
    assert_eq!(scanned.listed().await, BOOKS - 1);
    answering.abort();
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_long_stretch_of_books_that_come_late_keeps_no_other_from_being_read() {
    let scanned = Scanned::with_books_to_find("late-stretch").await;
    let background = scanned.runs_in_the_background();
    for book in 1..=LATE_IN_A_ROW {
        scanned.shelf.is_late_with(book);
    }
    let answering = scanned.keeps_answering_late();

    scanned.rescans_for_the_page().await.await.unwrap();

    let changes = scanned.keeps_changes_in_time().await;
    assert_eq!(
        changes.unreadable_books.map(usize::try_from),
        Some(Ok(LATE_IN_A_ROW))
    );
    assert_eq!(scanned.listed().await, BOOKS - LATE_IN_A_ROW);
    answering.abort();
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_import_whose_app_refuses_reads_is_finished_once_it_answers() {
    let scanned = Scanned::new("import-refused").await;
    scanned.write(0..BOOKS);
    let background = scanned.runs_in_the_background();
    scanned.shelf.is_late_with(LATE_BOOK);

    scanned.imports().await.1.await.unwrap();

    let left = scanned.library.folder_scans().current();
    assert!(left.iter().all(|state| matches!(
        state.task,
        ScanTask::Importing {
            step: ImportStep::Finished { .. },
            ..
        }
    )));
    scanned.shelf.late.lock().unwrap().clear();
    scanned.shelf.answers_late();
    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_repeat_of_adding_a_folder_brings_its_removed_books_back() {
    let scanned = Scanned::new("repeat-brings-back").await;
    scanned.half_adds_removed_books().await;
    assert!(scanned.listed().await < BOOKS);

    let background = scanned.runs_in_the_background();

    assert!(scanned.lists_every_book_in_time().await);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_repeat_leaves_out_books_removed_since_the_folder_was_added() {
    let scanned = Scanned::new("removed-after-cut").await;
    scanned.write(0..BOOKS);
    scanned.half_adds_the_cloud_folder().await;
    let removed = scanned.removes_the_series().await;
    assert!((1..BOOKS).contains(&removed));

    scanned.rescans().await.await.unwrap();

    assert_eq!(scanned.listed().await, BOOKS - removed);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn adding_the_folder_once_more_brings_back_books_removed_since() {
    let scanned = Scanned::new("added-once-more").await;
    scanned.write(0..BOOKS);
    scanned.half_adds_the_cloud_folder().await;
    scanned.removes_the_series().await;

    scanned.adds_the_cloud_folder().await.unwrap();

    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_rescan_before_the_repeat_brings_removed_books_back_in_its_place() {
    let scanned = Scanned::new("rescan-brings-back").await;
    scanned.half_adds_removed_books().await;

    scanned.rescans().await.await.unwrap();

    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_rescan_before_the_repeat_keeps_the_result_asked_for() {
    let scanned = Scanned::with_books_to_find("rescan-keeps").await;
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);
    scanned.gives_way_to_a_removal(rescan).await;
    scanned.shelf.answers_again();

    scanned.rescans().await.await.unwrap();

    assert!(matches!(
        scanned.outcomes_kept()[..],
        [RescanOutcome::Rescanned(_)]
    ));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn no_scan_is_repeated_of_a_folder_removed_since() {
    let scanned = Scanned::with_books_to_find("removed-since").await;
    let background = scanned.runs_in_the_background();
    scanned.library.set_book_open(true);
    let held = scanned.shelf.hold(HELD_BOOK);
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);
    scanned.gives_way_to_a_removal(rescan).await;
    scanned.shelf.answers_again();
    scanned.removes(CLOUD).await.await.unwrap();
    let mut told = scanned.library.folder_scans().subscribe();

    scanned.library.set_book_open(false);

    sleep(MOMENT).await;
    assert!(told.try_recv().is_err());
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_that_gave_way_begins_no_other_book_once_its_app_answers() {
    let scanned = Scanned::with_books_to_find("begins-no-other").await;
    let held = scanned.shelf.hold(1);
    for book in 2..=READ_AT_ONCE {
        scanned.shelf.held.lock().unwrap().insert(book_file(book));
    }
    scanned.shelf.opened.lock().unwrap().clear();
    let rescan = scanned.rescans_for_the_page().await;
    is_asked_for(&held);
    while scanned.shelf.waiting.load(Ordering::SeqCst) < READ_AT_ONCE {
        sleep(Duration::from_millis(5)).await;
    }
    scanned.gives_way_to_a_removal(rescan).await;

    scanned.shelf.answers_again();

    sleep(MOMENT).await;
    assert_eq!(scanned.shelf.opened.lock().unwrap().len(), READ_AT_ONCE);
}

fn edited(title: &str) -> (String, Option<Vec<String>>, bool) {
    (title.to_owned(), Some(vec!["storms".to_owned()]), true)
}

fn unedited(title: &str) -> (String, Option<Vec<String>>, bool) {
    (title.to_owned(), None, false)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_finished_later_takes_along_what_was_set_on_a_series_whose_books_left_it_before() {
    for reading in Reading::EVERY {
        let scanned = Scanned::new(&format!("edits-go-along-{reading:?}")).await;
        scanned.write(0..=RECORDED_TOGETHER);
        scanned.library.add_folder(cloud()).await.unwrap();
        scanned.edits(CLOUD_SERIES).await;
        fs::remove_dir_all(scanned.shelf.device.join(CLOUD).join(CLOUD_SERIES)).unwrap();
        scanned.write_naming(RENAMED_FOLDER, 0..RECORDED_TOGETHER, NAMED);
        scanned.write_naming(LAST_FOLDER, [90], OTHER_NAMED);

        scanned
            .reads(reading, &Path::new(LAST_FOLDER).join("v90.cbz"))
            .await;

        let titles = scanned.titles().await;
        assert!(titles.contains(&edited(GIVEN)), "{reading:?}: {titles:?}");
        assert!(
            titles.contains(&unedited(OTHER_NAMED)),
            "{reading:?}: {titles:?}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_finished_later_joins_a_series_that_held_no_book_when_it_began() {
    for reading in Reading::EVERY {
        let name = format!("joins-as-in-one-go-{reading:?}");
        let scanned = Scanned::with_edits_left_behind(&name).await;
        scanned.write_naming(RENAMED_FOLDER, 10..10 + RECORDED_TOGETHER, NAMED);
        scanned.write_naming(LAST_FOLDER, [91], NAMED);

        scanned
            .reads(reading, &Path::new(LAST_FOLDER).join("v91.cbz"))
            .await;

        let titles = scanned.titles().await;
        assert!(titles.contains(&edited(GIVEN)), "{reading:?}: {titles:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_finished_later_splits_a_series_as_one_go_does() {
    for reading in Reading::EVERY {
        let scanned = Scanned::new(&format!("splits-as-in-one-go-{reading:?}")).await;
        scanned.write(0..=RECORDED_TOGETHER);
        scanned.library.add_folder(cloud()).await.unwrap();
        scanned.edits(CLOUD_SERIES).await;
        fs::remove_dir_all(scanned.shelf.device.join(CLOUD).join(CLOUD_SERIES)).unwrap();
        scanned.write_naming(RENAMED_FOLDER, 0..RECORDED_TOGETHER, NAMED);
        scanned.write_naming(LAST_FOLDER, [RECORDED_TOGETHER], OTHER_NAMED);

        scanned
            .reads(reading, &Path::new(LAST_FOLDER).join("v32.cbz"))
            .await;

        let titles = scanned.titles().await;
        for named in [NAMED, OTHER_NAMED] {
            let marked = (named.to_owned(), None, true);
            assert!(titles.contains(&marked), "{reading:?}: {titles:?}");
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_folder_whose_adding_is_finished_later_joins_a_series_that_held_no_book_when_it_began() {
    for reading in [
        Reading::InOneGo,
        Reading::FinishedLater,
        Reading::FinishedAfterAnError,
    ] {
        let name = format!("added-as-in-one-go-{reading:?}");
        let scanned = Scanned::with_edits_left_behind(&name).await;
        scanned.removes(CLOUD).await.await.unwrap();
        scanned.write_naming(RENAMED_FOLDER, 10..10 + RECORDED_TOGETHER, NAMED);
        scanned.write_naming(LAST_FOLDER, [91], NAMED);
        let last = Path::new(LAST_FOLDER).join("v91.cbz");

        match reading {
            Reading::InOneGo => scanned.adds_the_cloud_folder().await.unwrap(),
            Reading::FinishedAfterAnError => {
                let catalog = scanned.does_not_take_in(&file_beside(&last));
                let added = scanned.library.add_folder(cloud()).await;
                assert!(matches!(added, Err(LibraryError::Database(_))), "{added:?}");
                takes_in_everything_again(&catalog);
                scanned.rescans().await.await.unwrap();
            }
            Reading::FinishedLater | Reading::FinishedAfterBeingDropped => {
                let last = Path::new(CLOUD).join(last);
                let held = scanned.shelf.leave_unanswered(last);
                let adding = scanned.adds_the_cloud_folder();
                is_asked_for(&held);
                scanned.gives_way_to_a_removal(adding).await;
                scanned.shelf.answers_again();
                scanned.rescans().await.await.unwrap();
            }
        }

        let titles = scanned.titles().await;
        assert!(titles.contains(&edited(GIVEN)), "{reading:?}: {titles:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_finished_later_joins_no_series_that_got_other_books_meanwhile() {
    for came_with_its_folder in [true, false] {
        let name = format!("joined-by-others-meanwhile-{came_with_its_folder}");
        let scanned = Scanned::with_edits_left_behind(&name).await;
        scanned.write_naming(RENAMED_FOLDER, 10..10 + RECORDED_TOGETHER, NAMED);
        scanned.write_naming(LAST_FOLDER, [91], NAMED);
        scanned
            .gives_way_at(&Path::new(LAST_FOLDER).join("v91.cbz"))
            .await;
        let device = scanned.scratch.path().join(DEVICE);
        let copy = device.join(DEVICE_SERIES).join("Local v02.cbz");
        if came_with_its_folder {
            fs::write(copy, archive_naming(95, NAMED)).unwrap();
            scanned.library.add_folder(device).await.unwrap();
        } else {
            scanned.library.add_folder(device).await.unwrap();
            fs::write(copy, archive_naming(95, NAMED)).unwrap();
            let id = scanned.id(DEVICE).await;
            scanned.library.rescan_folder(id).await.unwrap();
        }

        scanned.rescans().await.await.unwrap();

        let titles = scanned.titles().await;
        let named = unedited(NAMED);
        assert!(
            titles.contains(&named),
            "{came_with_its_folder}: {titles:?}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_finished_after_an_error_takes_no_account_of_what_the_catalog_did_not_take_in() {
    let scanned = Scanned::new("error-leaves-nothing").await;
    scanned.write(0..=RECORDED_TOGETHER);
    scanned.library.add_folder(cloud()).await.unwrap();
    scanned.edits(CLOUD_SERIES).await;
    fs::remove_dir_all(scanned.shelf.device.join(CLOUD).join(CLOUD_SERIES)).unwrap();
    scanned.write_naming(RENAMED_FOLDER, 0..RECORDED_TOGETHER, NAMED);
    scanned.write_naming(LAST_FOLDER, [RECORDED_TOGETHER], OTHER_NAMED);
    let last = Path::new(LAST_FOLDER).join("v32.cbz");
    scanned.fails_over(&setting_after(&last)).await;
    scanned.write_naming(LAST_FOLDER, [RECORDED_TOGETHER], NAMED);

    scanned.reads(Reading::InOneGo, &last).await;

    let titles = scanned.titles().await;
    assert!(titles.contains(&edited(GIVEN)), "{titles:?}");
}

/// How the app behaves over a file that waits to settle, once every other book has been read.
#[derive(Clone, Copy, Debug)]
enum WhileSettling {
    GivesWay,
    StaysSilent,
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_whose_app_falls_silent_over_a_file_waiting_to_settle_keeps_the_edits() {
    for while_settling in [WhileSettling::GivesWay, WhileSettling::StaysSilent] {
        let name = format!("silent-while-settling-{while_settling:?}");
        let scanned = Scanned::with_a_file_waiting_to_settle(&name).await;
        scanned.edits(CLOUD_SERIES).await;
        fs::remove_dir_all(scanned.shelf.device.join(CLOUD).join(CLOUD_SERIES)).unwrap();
        scanned.write_naming(RENAMED_FOLDER, 0..=RECORDED_TOGETHER, NAMED);

        match while_settling {
            WhileSettling::GivesWay => scanned.gives_way_at(Path::new(SETTLING)).await,
            WhileSettling::StaysSilent => {
                let settling = Path::new(CLOUD).join(SETTLING);
                scanned.shelf.late.lock().unwrap().insert(settling);
                scanned.rescans().await.await.unwrap();
                assert!(scanned.shelf.is_refusing());
                scanned.shelf.late.lock().unwrap().clear();
                scanned.shelf.answers_late();
            }
        }
        scanned.reads(Reading::InOneGo, Path::new(SETTLING)).await;

        let titles = scanned.titles().await;
        let given = titles.iter().filter(|series| **series == edited(GIVEN));
        assert_eq!(given.count(), 1, "{while_settling:?}: {titles:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_renamed_series_whose_books_came_late_is_moved_once_they_are_read() {
    let scanned = Scanned::with_books_to_find("late-renamed").await;
    let folder = scanned.shelf.device.join(CLOUD);
    scanned.write_in(LAST_FOLDER, [201, 202]);
    scanned.rescans().await.await.unwrap();
    scanned.write(BOOKS..2 * BOOKS);
    fs::rename(folder.join(LAST_FOLDER), folder.join(FIRST_FOLDER)).unwrap();
    let late = [201, 202].map(|book| in_the_cloud(FIRST_FOLDER, book));
    scanned.shelf.late.lock().unwrap().extend(late.clone());
    scanned.rescans_for_the_page().await.await.unwrap();
    let background = scanned.runs_in_the_background();

    scanned.answers_for_one_of_two(&late).await;
    scanned.shelf.answers_late();

    let changes = scanned.keeps_changes_in_time().await;
    let titles = scanned.titles().await.into_iter().map(|(title, ..)| title);
    let titles: BTreeSet<_> = titles.collect();
    assert_eq!(changes.unreadable_books, Some(0));
    assert!(
        titles.contains(FIRST_FOLDER) && !titles.contains(LAST_FOLDER),
        "{titles:?}"
    );
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn another_folder_chosen_whose_books_came_late_is_read_to_its_end() {
    let scanned = Scanned::new("late-chosen-again").await;
    scanned.write(0..2 * BOOKS);
    scanned.write_in(FIRST_FOLDER, [201]);
    scanned.write_in(SECOND_FOLDER, [202]);
    scanned.library.add_folder(cloud()).await.unwrap();
    scanned.edits(FIRST_FOLDER).await;
    let replaced = in_the_cloud(FIRST_FOLDER, 201);
    fs::write(scanned.shelf.device.join(&replaced), archive(301)).unwrap();
    let late = [replaced, in_the_cloud(SECOND_FOLDER, 202)];
    scanned.shelf.late.lock().unwrap().extend(late.clone());
    let mut told = scanned.library.folder_scans().subscribe();
    let id = scanned.id(CLOUD).await;
    let chosen = scanned.library.relocate_folder(id, cloud_chosen_again());
    assert_eq!(chosen.await.unwrap().outcome, RescanOutcome::Unreachable);
    let background = scanned.runs_in_the_background();

    scanned.answers_for_one_of_two(&late).await;
    scanned.shelf.answers_late();

    let read = timeout(WAIT, async {
        while !outcomes_told(&mut told)
            .iter()
            .any(|outcome| matches!(outcome, RescanOutcome::Rescanned(_)))
        {
            sleep(Duration::from_millis(20)).await;
        }
    });
    read.await.unwrap();
    let titles = scanned.titles().await.into_iter().map(|(title, ..)| title);
    let titles: BTreeSet<_> = titles.collect();
    assert!(
        titles.contains(FIRST_FOLDER) && !titles.contains(GIVEN),
        "{titles:?}"
    );
    background.abort();
}

/// How many books are listed once the folder whose app leaves the dates out has been read as far as it can be, one coming late each time.
async fn listed_beside_an_undated_book_that_comes_late(name: &str, late: usize) -> usize {
    let scanned = Scanned::with_books_to_find(name).await;
    scanned.shelf.leaves_dates_out();
    scanned.shelf.is_late_with(late);
    let background = scanned.runs_in_the_background();
    let answering = scanned.keeps_answering_late();

    scanned.rescans_for_the_page().await.await.unwrap();

    let changes = scanned.keeps_changes_in_time().await;
    assert_eq!(changes.unreadable_books, Some(1));
    answering.abort();
    background.abort();
    scanned.listed().await
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_undated_book_that_comes_late_keeps_no_other_from_being_read() {
    let listed = listed_beside_an_undated_book_that_comes_late("late-undated-new", 1).await;

    assert_eq!(listed, BOOKS - 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_known_undated_book_that_comes_late_keeps_no_other_from_being_read() {
    let listed = listed_beside_an_undated_book_that_comes_late("late-undated-known", 0).await;

    assert_eq!(listed, BOOKS);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_scan_with_only_late_books_left_that_gives_way_twice_is_still_repeated() {
    let scanned = Scanned::with_books_to_find("late-only").await;
    let late = 1..=5 * READ_AT_ONCE;
    scanned.write(late.clone());
    scanned.write_naming(LAST_FOLDER, 100..100 + RECORDED_TOGETHER, NAMED);
    let background = scanned.runs_in_the_background();
    scanned.meets_only_late_books(late).await;
    scanned.shelf.late.lock().unwrap().clear();

    let held = scanned.shelf.leave_unanswered(book_file(1));
    scanned.shelf.answers_late();
    is_asked_for(&held);
    let held_again = scanned.shelf.leave_unanswered(book_file(1));
    timeout(SOON, scanned.removes(DEVICE).await)
        .await
        .unwrap()
        .unwrap();
    is_asked_for(&held_again);
    let held_after_a_batch = scanned.shelf.leaves_only_unanswered(book_file(HELD_BOOK));
    is_asked_for(&held_after_a_batch);
    let device = scanned.scratch.path().join(DEVICE);
    let added = timeout(SOON, scanned.library.add_folder(device)).await;
    added.unwrap().unwrap();
    scanned.shelf.answers_again();

    let changes = scanned.keeps_changes_in_time().await;

    assert_eq!(changes.unreadable_books, Some(0));
    assert_eq!(scanned.listed().await, 1 + 5 * READ_AT_ONCE);
    background.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unchanged_books_are_not_told_as_updated_after_a_refused_look() {
    let scanned = Scanned::new("refused-unchanged").await;
    scanned.write_naming(LAST_FOLDER, 1..=5, NAMED);
    scanned.library.add_folder(cloud()).await.unwrap();
    let unchanged = scanned.rescans().await.await.unwrap().outcome;
    let looks = (1..=5).map(|book| in_the_cloud(LAST_FOLDER, book));
    scanned
        .shelf
        .refuses_looks_once
        .lock()
        .unwrap()
        .extend(looks);

    let refused = scanned.rescans().await.await.unwrap().outcome;

    assert_eq!(refused, unchanged);
    assert!(scanned.shelf.refuses_looks_once.lock().unwrap().is_empty());
}
