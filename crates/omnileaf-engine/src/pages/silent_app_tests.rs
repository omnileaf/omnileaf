use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc,
};

use omnileaf_db::catalog::{AndroidTree, TreeUri};
use omnileaf_formats::{Entry, LocalStorage, StoredFile};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, ScratchFolder, cbz, page_png};
use tokio::{task::JoinHandle, time::timeout};

use super::*;

const SILENT_APP: &str = "content://silent.test/tree/shelf";
const OTHER_APP: &str = "content://other.test/tree/shelf";
const ON_DEVICE: &str = "Local";
const PACKED_ON_DEVICE: &str = "Packed Local";
const PAGES: u32 = 8;
const LAST_PAGE: usize = 7;
const WAIT: Duration = Duration::from_secs(10);
/// Far longer than a small book takes to open, and far shorter than a read held for good.
const SOON: Duration = Duration::from_secs(2);

/// Enough for a second reader, where there is one, to take up what it is given.
const MOMENT: Duration = Duration::from_millis(200);

struct FixedClock;

impl crate::Clock for FixedClock {
    fn now_unix_ms(&self) -> u64 {
        1_000
    }
}

#[derive(Debug)]
struct Held {
    file: String,
    reached: mpsc::Sender<()>,
    released: mpsc::Receiver<()>,
}

/// The files of one app, some of which it never lets be read until they are let go.
#[derive(Debug)]
struct AppFiles {
    folder: PathBuf,
    held: Mutex<Vec<Held>>,
}

impl AppFiles {
    /// Holds the next opening of `file` until what is handed back is dropped.
    fn hold(&self, file: &str) -> Hold {
        let (reached, has_reached) = mpsc::channel();
        let (release, released) = mpsc::channel();
        self.held.lock().unwrap().push(Held {
            file: file.to_owned(),
            reached,
            released,
        });
        Hold {
            has_reached,
            _release: release,
        }
    }
}

struct Hold {
    has_reached: mpsc::Receiver<()>,
    _release: mpsc::Sender<()>,
}

impl Hold {
    fn is_reached(&self) {
        self.has_reached.recv_timeout(WAIT).unwrap();
    }
}

impl Storage for AppFiles {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        LocalStorage.entries(&self.folder.join(folder))
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(&self.folder.join(path))
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        LocalStorage.file_version(&self.folder.join(path))
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        let held = {
            let mut held = self.held.lock().unwrap();
            held.iter()
                .position(|held| file.ends_with(&held.file))
                .map(|at| held.swap_remove(at))
        };
        if let Some(held) = held {
            held.reached.send(()).unwrap();
            let _ = held.released.recv();
        }
        LocalStorage.open(&self.folder.join(file))
    }
}

struct Shelf {
    folder: ScratchFolder,
    library: Arc<Library>,
    pages: Arc<Pages>,
    silent: Arc<AppFiles>,
}

fn write_books(folder: &ScratchFolder, series: &str, books: &[&str]) {
    for book in books {
        for index in 0..PAGES {
            folder.write(
                &format!("{series}/{book}/{book}-{index}.png"),
                &page_png(3, index, PageShape::Portrait).unwrap(),
            );
        }
    }
}

fn write_archive(folder: &ScratchFolder, series: &str, book: &str, seed: u64) {
    let pages: Vec<_> = (0..PAGES)
        .map(|index| ArchiveEntry {
            name: format!("{index:03}.png"),
            bytes: page_png(seed, index, PageShape::Portrait).unwrap(),
        })
        .collect();
    folder.write(
        &format!("{series}/{book}.cbz"),
        &cbz(&pages, Compression::Stored).unwrap(),
    );
}

fn tree(uri: &str, name: &str) -> RootLocator {
    let uri = TreeUri::parse(uri.to_owned()).unwrap();
    RootLocator::AndroidTree(
        AndroidTree::new(uri, name.to_owned(), "Sample Cloud".to_owned()).unwrap(),
    )
}

impl Shelf {
    async fn new(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        write_books(&folder, "device/Sample Series 01", &[ON_DEVICE]);
        write_books(
            &folder,
            "silent/Silent Shelf/Sample Series 02",
            &["Stuck", "Next", "Third"],
        );
        write_archive(&folder, "device/Sample Series 01", PACKED_ON_DEVICE, 4);
        write_archive(&folder, "silent/Silent Shelf/Sample Series 02", "Packed", 5);
        write_books(&folder, "other/Other Shelf/Sample Series 03", &["Other"]);
        let files = |app: &str| {
            Arc::new(AppFiles {
                folder: folder.path().join(app),
                held: Mutex::default(),
            })
        };
        let (silent, other) = (files("silent"), files("other"));
        let answering = Arc::clone(&silent);
        let library = Library::open(folder.path().join("home"), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree| {
                let files = if tree.uri().as_str() == SILENT_APP {
                    &answering
                } else {
                    &other
                };
                Arc::clone(files) as Arc<dyn Storage>
            }));
        for root in [
            RootLocator::Path(folder.path().join("device")),
            tree(SILENT_APP, "Silent Shelf"),
            tree(OTHER_APP, "Other Shelf"),
        ] {
            library.add_folder(root).await.unwrap();
        }
        let pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        Self {
            folder,
            library: Arc::new(library),
            pages: Arc::new(pages),
            silent,
        }
    }

    async fn book(&self, title: &str) -> BookId {
        self.listed(title).await.id
    }

    async fn cover(&self, title: &str) -> String {
        format!("/{}", self.listed(title).await.cover.unwrap())
    }

    async fn listed(&self, title: &str) -> crate::SeriesBook {
        let listed = self
            .library
            .series(crate::LibraryListing::default(), None)
            .await
            .unwrap();
        for series in listed.series {
            let books = self
                .library
                .series_books(series.id, crate::SeriesBookListing::default(), None)
                .await
                .unwrap();
            if let Some(book) = books.books.into_iter().find(|book| book.title == title) {
                return book;
            }
        }
        panic!(
            "{title} isn't in the library of {}",
            self.folder.path().display()
        );
    }

    /// Leaves the last page of the book held while it is read, with the reader gone from the book.
    async fn leaves_stuck(&self, title: &str) -> Hold {
        let book = self.book(title).await;
        let opened = self.open(title).await.unwrap();
        self.settles(title).await;
        let hold = self.silent.hold(&format!("{title}-{LAST_PAGE}.png"));
        let last = opened.pages[LAST_PAGE].path;
        let (pages, library) = (Arc::clone(&self.pages), Arc::clone(&self.library));
        tokio::spawn(async move { pages.page(&library, last).await.map(|_| ()) });
        hold.is_reached();
        self.library.close_book(book).await.unwrap();
        hold
    }

    /// Waits until the sizes of the book's pages are all read, so nothing of it is still queued.
    async fn settles(&self, title: &str) {
        let book = self.book(title).await;
        self.pages
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
    }

    async fn open(&self, title: &str) -> Result<OpenedBook, OpenBookError> {
        let book = self.book(title).await;
        self.pages.open_book(&self.library, book, Vec::new()).await
    }

    fn gives_up_after(&mut self, limit: Duration) {
        Arc::get_mut(&mut self.pages).unwrap().opening_limit = limit;
    }

    async fn makes_ready(&self, title: &str, generation: u64) -> JoinHandle<bool> {
        let request = ReadyBookRequest {
            book: self.book(title).await,
            crop: PageCrop::Whole,
            cause: ReadyCause::UpNext,
            generation,
        };
        let (pages, library) = (Arc::clone(&self.pages), Arc::clone(&self.library));
        tokio::spawn(async move { pages.ready_book(&library, request).await })
    }

    /// Has the silent app's reader wait at work with a page to read ahead, which notes when it is read.
    async fn reads_ahead(&self) -> (mpsc::Sender<()>, Arc<AtomicBool>, Arc<BookLanes>) {
        let book = BookFileAt {
            book: self.book("Stuck").await.0,
            rev: 1,
        };
        let app = CloudApp::behind(&tree(SILENT_APP, "Silent Shelf"));
        let lanes = self.pages.lanes.of(app.as_ref());
        let (release, released) = mpsc::channel::<()>();
        let (started, has_started) = mpsc::channel();
        drop(tokio::spawn(lanes.pages.run(book, move || {
            started.send(()).unwrap();
            let _ = released.recv();
        })));
        has_started.recv_timeout(WAIT).unwrap();
        let is_read = Arc::new(AtomicBool::new(false));
        let reading = Arc::clone(&is_read);
        let ahead: Job = Box::new(move || reading.store(true, Ordering::SeqCst));
        lanes.pages.prefetch(book, vec![ahead]);
        (release, is_read, lanes)
    }

    async fn opens_soon(&self, title: &str) -> bool {
        timeout(SOON, self.open(title))
            .await
            .is_ok_and(|opened| opened.is_ok())
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_page_an_app_never_sends_holds_up_no_book_on_the_device() {
    let shelf = Shelf::new("silent-app-device").await;
    let _stuck = shelf.leaves_stuck("Stuck").await;

    assert!(shelf.opens_soon(ON_DEVICE).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_page_an_app_never_sends_holds_up_no_book_of_another_app() {
    let shelf = Shelf::new("silent-app-other").await;
    let _stuck = shelf.leaves_stuck("Stuck").await;

    assert!(shelf.opens_soon("Other").await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn leaving_a_book_whose_page_never_comes_ends_its_wait_for_the_next_of_its_app() {
    let shelf = Shelf::new("silent-app-next").await;
    let _stuck = shelf.leaves_stuck("Stuck").await;

    assert!(shelf.opens_soon("Next").await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_book_behind_two_that_never_come_gives_up_within_the_time_of_one() {
    let mut shelf = Shelf::new("silent-app-two").await;
    shelf.gives_up_after(SOON);
    let _stuck = shelf.leaves_stuck("Stuck").await;
    let _next = shelf.leaves_stuck("Next").await;

    let asked_at = Instant::now();
    let third = timeout(WAIT, shelf.open("Third")).await.unwrap();
    let waited = asked_at.elapsed();

    assert!(has_timed_out(&third.unwrap_err()));
    assert!((SOON..SOON * 2).contains(&waited), "{waited:?}");
    assert!(shelf.opens_soon(ON_DEVICE).await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_book_behind_two_that_never_came_opens_once_one_of_them_does() {
    let shelf = Shelf::new("silent-app-comes-back").await;
    let _stuck = shelf.leaves_stuck("Stuck").await;
    let next = shelf.leaves_stuck("Next").await;
    let opening = {
        let (pages, library) = (Arc::clone(&shelf.pages), Arc::clone(&shelf.library));
        let third = shelf.book("Third").await;
        tokio::spawn(async move {
            pages
                .open_book(&library, third, Vec::new())
                .await
                .map(|_| ())
        })
    };

    drop(next);

    timeout(WAIT, opening).await.unwrap().unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_next_book_an_app_never_sends_leaves_the_device_to_make_its_own_ready() {
    let shelf = Shelf::new("silent-app-next-book").await;
    let hold = shelf.silent.hold("Packed.cbz");
    let readying = shelf.makes_ready("Packed", 1).await;
    hold.is_reached();

    let local = shelf.makes_ready(PACKED_ON_DEVICE, 2).await;

    timeout(SOON, local).await.unwrap().unwrap();
    assert!(
        shelf
            .pages
            .shared
            .ready
            .take(shelf.book(PACKED_ON_DEVICE).await)
            .is_some()
    );
    drop(hold);
    readying.await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn covers_an_app_never_sends_hold_up_no_cover_on_the_device() {
    let shelf = Shelf::new("silent-app-covers").await;
    let router = Arc::new(crate::ResourceRouter::open(&shelf.folder.path().join("cache")).unwrap());
    let holds =
        ["Stuck", "Next"].map(|title| (title, shelf.silent.hold(&format!("{title}-0.png"))));
    for (title, hold) in &holds {
        let cover = shelf.cover(title).await;
        let (router, library) = (Arc::clone(&router), Arc::clone(&shelf.library));
        tokio::spawn(async move {
            router.respond(&library, &cover).await;
        });
        let _ = hold.has_reached.recv_timeout(MOMENT);
    }

    let local = shelf.cover(ON_DEVICE).await;
    let shown = timeout(SOON, router.respond(&shelf.library, &local)).await;

    assert!(matches!(
        shown,
        Ok(crate::Resource::Immutable { .. } | crate::Resource::Volatile { .. })
    ));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn opening_a_book_ends_the_reading_ahead_of_every_other_app() {
    let shelf = Shelf::new("silent-app-ahead").await;
    let (release, is_read, lanes) = shelf.reads_ahead().await;

    shelf.open(ON_DEVICE).await.unwrap();

    drop(release);
    let next = shelf.book("Next").await.0;
    let next = BookFileAt { book: next, rev: 1 };
    lanes.pages.run(next, || ()).await.unwrap();
    assert!(!is_read.load(Ordering::SeqCst));
}
