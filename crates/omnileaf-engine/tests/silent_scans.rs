#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

mod support;

use std::{
    collections::BTreeSet,
    fs, io,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

use omnileaf_engine::{
    AndroidTree, DetailEdits, FolderId, FolderRescan, Library, LibraryListing, RescanOutcome,
    RootLocator, SeriesBookListing, TreeUri,
};
use omnileaf_formats::{Details, Entry, LocalStorage, Storage, StoredFile};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, cbz, page_png};
use support::{FixedClock, ScratchFolder};

const TREE: &str = "content://documents.test/tree/shelf";
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const RENAMED_FOLDER: &str = "Sample Series 03";
const LAST_FOLDER: &str = "Sample Series 04";
const NAMED: &str = "Sample Series 07";
const GIVEN: &str = "Sample Series Renamed";
const BOOKS: usize = 24;
const FIRST_LATE: usize = 10;
/// Enough that two in a row are read alone, however many were read beside others.
const NEVER_COME: usize = 4;
const READ_AT_ONCE: usize = 8;
const TIME_OUTS_BEFORE_STOPPING: usize = 2;
const NEVER: usize = usize::MAX;

/// The folder of an app that lets some books never come, or from one opening on answers nothing.
#[derive(Debug)]
struct Shelf {
    device: PathBuf,
    never_come: Mutex<BTreeSet<PathBuf>>,
    silent_from: AtomicUsize,
    opens: AtomicUsize,
}

#[derive(Debug)]
struct ShelfStorage(Arc<Shelf>);

impl Shelf {
    fn on_device(&self, path: &Path) -> PathBuf {
        self.device.join(path)
    }

    fn is_silent(&self) -> bool {
        self.is_silent_at(self.opens.load(Ordering::SeqCst))
    }

    fn is_silent_at(&self, opening: usize) -> bool {
        opening > self.silent_from.load(Ordering::SeqCst)
    }

    fn falls_silent_after(&self, opens: usize) {
        self.opens.store(0, Ordering::SeqCst);
        self.silent_from.store(opens, Ordering::SeqCst);
    }
}

impl Storage for ShelfStorage {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        LocalStorage.entries(&self.0.on_device(folder))
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(&self.0.on_device(path))
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        let opening = self.0.opens.fetch_add(1, Ordering::SeqCst) + 1;
        let never_comes = self.0.never_come.lock().unwrap().contains(file);
        if never_comes || self.0.is_silent_at(opening) {
            return Err(io::ErrorKind::TimedOut.into());
        }
        LocalStorage.open(&self.0.on_device(file))
    }

    fn still_answers(&self, _folder: &Path) -> bool {
        !self.0.is_silent()
    }
}

struct Scanned {
    shelf: Arc<Shelf>,
    library: Library,
    _scratch: [ScratchFolder; 2],
}

fn book_name(book: usize) -> String {
    format!("{SERIES} v{book:02}")
}

fn book_file(book: usize) -> PathBuf {
    Path::new(FOLDER)
        .join(SERIES)
        .join(format!("{}.cbz", book_name(book)))
}

impl Scanned {
    async fn new(name: &str) -> Self {
        let device = ScratchFolder::new(name);
        let shelf = Arc::new(Shelf {
            device: device.path().to_path_buf(),
            never_come: Mutex::default(),
            silent_from: AtomicUsize::new(NEVER),
            opens: AtomicUsize::new(0),
        });
        let home = ScratchFolder::new(&format!("{name}-home"));
        let storage: Arc<dyn Storage> = Arc::new(ShelfStorage(Arc::clone(&shelf)));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |_| Arc::clone(&storage)));
        fs::create_dir_all(shelf.on_device(Path::new(FOLDER)).join(SERIES)).unwrap();
        Self {
            shelf,
            library,
            _scratch: [device, home],
        }
    }

    fn write(&self, books: impl IntoIterator<Item = usize>) {
        for book in books {
            let page = ArchiveEntry {
                name: "001.png".to_owned(),
                bytes: page_png(book as u64, 0, PageShape::Portrait).unwrap(),
            };
            let archive = cbz(&[page], Compression::Stored).unwrap();
            fs::write(self.shelf.on_device(&book_file(book)), archive).unwrap();
        }
    }

    /// Writes a book into a folder of the cloud, with the series its own details name.
    fn write_in(&self, folder: &str, book: usize, series: &str) {
        let page = ArchiveEntry {
            name: "001.png".to_owned(),
            bytes: page_png(book as u64, 0, PageShape::Portrait).unwrap(),
        };
        let details = ArchiveEntry {
            name: "ComicInfo.xml".to_owned(),
            bytes: format!("<ComicInfo><Series>{series}</Series></ComicInfo>").into_bytes(),
        };
        let folder = self.shelf.on_device(&Path::new(FOLDER).join(folder));
        fs::create_dir_all(&folder).unwrap();
        let archive = cbz(&[page, details], Compression::Stored).unwrap();
        fs::write(folder.join(format!("v{book:02}.cbz")), archive).unwrap();
    }

    /// Gives the only series another title and the 18+ mark.
    async fn edit(&self) {
        let edits = DetailEdits {
            title: Some(GIVEN.to_owned()),
            people: None,
            tags: Some(vec!["storms".to_owned()]),
            summary: None,
            is_marked_adult: true,
        };
        let listed = self.library.series(LibraryListing::default(), None);
        let series = listed.await.unwrap().series.pop().unwrap();
        self.library
            .edit_series_details(series.id, edits)
            .await
            .unwrap();
    }

    async fn add(&self) -> omnileaf_engine::FolderScan {
        let tree = TreeUri::parse(TREE.to_owned()).unwrap();
        let tree = AndroidTree::new(tree, FOLDER.to_owned(), "Sample Cloud".to_owned()).unwrap();
        self.library
            .add_folder(RootLocator::AndroidTree(tree))
            .await
            .unwrap()
    }

    async fn folder(&self) -> (FolderId, bool) {
        let folders = self.library.folders(None).await.unwrap().folders;
        let folder = folders.iter().find(|folder| folder.name == FOLDER).unwrap();
        (folder.id, folder.is_available)
    }

    async fn rescan(&self) -> FolderRescan {
        let (id, _) = self.folder().await;
        self.library.rescan_folder(id).await.unwrap()
    }

    async fn listed(&self) -> usize {
        let listed = self.library.series(LibraryListing::default(), None);
        let Some(series) = listed.await.unwrap().series.into_iter().next() else {
            return 0;
        };
        let books = self
            .library
            .series_books(series.id, SeriesBookListing::default(), None);
        books.await.unwrap().books.len()
    }
}

#[tokio::test]
async fn adds_the_books_after_some_in_a_row_that_never_come() {
    let scanned = Scanned::new("some-never-come").await;
    scanned.write(0..1);
    scanned.add().await;
    scanned.write(1..BOOKS);
    scanned
        .shelf
        .never_come
        .lock()
        .unwrap()
        .extend((FIRST_LATE..FIRST_LATE + NEVER_COME).map(book_file));

    let rescan = scanned.rescan().await;

    assert!(matches!(rescan.outcome, RescanOutcome::Rescanned(_)));
    assert_eq!(scanned.listed().await, BOOKS - NEVER_COME);
    scanned.shelf.never_come.lock().unwrap().clear();
    scanned.rescan().await;
    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test]
async fn stops_a_rescan_once_its_app_answers_nothing_more_and_keeps_what_it_had() {
    let scanned = Scanned::new("rescan-falls-silent").await;
    scanned.write(0..2);
    scanned.add().await;
    fs::remove_file(scanned.shelf.on_device(&book_file(0))).unwrap();
    scanned.write(2..BOOKS);
    scanned.shelf.falls_silent_after(FIRST_LATE);

    let rescan = scanned.rescan().await;

    assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
    let opens = scanned.shelf.opens.load(Ordering::SeqCst);
    assert!(
        opens <= FIRST_LATE + READ_AT_ONCE + TIME_OUTS_BEFORE_STOPPING,
        "{opens}"
    );
    assert_eq!(scanned.listed().await, 2 + FIRST_LATE);
    assert!(scanned.folder().await.1);
    scanned.shelf.falls_silent_after(NEVER);
    scanned.rescan().await;
    assert_eq!(scanned.listed().await, BOOKS - 1);
}

#[tokio::test]
async fn stops_adding_a_folder_whose_app_falls_silent_and_tells_how_many_books_are_left() {
    let scanned = Scanned::new("adding-falls-silent").await;
    scanned.write(0..BOOKS);
    scanned.shelf.falls_silent_after(FIRST_LATE);

    let added = scanned.add().await;

    let opens = scanned.shelf.opens.load(Ordering::SeqCst);
    assert!(
        opens <= FIRST_LATE + READ_AT_ONCE + TIME_OUTS_BEFORE_STOPPING,
        "{opens}"
    );
    assert_eq!(added.books, Some(u32::try_from(FIRST_LATE).unwrap()));
    assert_eq!(
        added.unreadable_books,
        Some(u32::try_from(BOOKS - FIRST_LATE).unwrap())
    );
    scanned.shelf.falls_silent_after(NEVER);
    scanned.rescan().await;
    assert_eq!(scanned.listed().await, BOOKS);
}

#[tokio::test]
async fn a_folder_that_is_back_can_be_read_though_its_app_fell_silent_midway() {
    let scanned = Scanned::new("back-then-silent").await;
    scanned.write(0..2);
    scanned.add().await;
    let (folder, aside) = (
        scanned.shelf.on_device(Path::new(FOLDER)),
        scanned.shelf.on_device(Path::new("Aside")),
    );
    fs::rename(&folder, &aside).unwrap();
    scanned.rescan().await;
    assert!(!scanned.folder().await.1);
    fs::rename(&aside, &folder).unwrap();
    scanned.write(2..BOOKS);
    scanned.shelf.falls_silent_after(FIRST_LATE);

    let rescan = scanned.rescan().await;

    assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
    assert!(scanned.folder().await.1);
}

#[tokio::test]
async fn the_rescan_after_a_silent_one_takes_along_what_was_set_on_a_series_whose_books_left_it() {
    let scanned = Scanned::new("silent-after-books-left").await;
    scanned.write(0..=FIRST_LATE);
    scanned.add().await;
    scanned.edit().await;
    fs::remove_dir_all(scanned.shelf.on_device(&Path::new(FOLDER).join(SERIES))).unwrap();
    for book in 0..FIRST_LATE {
        scanned.write_in(RENAMED_FOLDER, book, NAMED);
    }
    for book in FIRST_LATE + 1..BOOKS {
        scanned.write_in(LAST_FOLDER, book, LAST_FOLDER);
    }
    scanned.shelf.falls_silent_after(FIRST_LATE);
    let cut_short = scanned.rescan().await;
    assert_eq!(cut_short.outcome, RescanOutcome::Unreachable);
    scanned.shelf.falls_silent_after(NEVER);

    scanned.rescan().await;

    let listed = scanned.library.series(LibraryListing::default(), None);
    let listed = listed.await.unwrap().series;
    let given = listed.iter().find(|series| series.title == GIVEN).unwrap();
    let details = scanned.library.series_details(given.id).await.unwrap();
    assert_eq!(details.tags.edited, Some(vec!["storms".to_owned()]));
    assert!(details.is_marked_adult);
}
