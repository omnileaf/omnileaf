#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

mod support;

use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime},
};

use omnileaf_engine::{
    AndroidTree, BookId, CoverPath, Library, LibraryListing, OpenBookError, OpenedBook, Resource,
    ResourceRouter, RootLocator, SeriesBookListing, TreeUri,
};
use omnileaf_formats::{
    Details, Entry, FormatError, LocalStorage, ServedFile, Storage, StoredFile,
};
use omnileaf_testkit::{ArchiveEntry, Compression, DrawnScan, cbz};
use support::{FixedClock, ScratchFolder};

const TREE: &str = "content://documents.test/tree/shelf";
const PROVIDER: &str = "documents.test";
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const WRITTEN_SERIES: &str = "Sample Series 02";
const BOOK: &str = "Sample Series 01 v01";
const PAGES: u32 = 8;
const NOT_THE_FIRST_PAGE: u32 = 2;
const PAGE_PAST_THE_OPENING_ONES: usize = 6;
const LATER: Duration = Duration::from_hours(500_000);
/// More than any reader takes in at once, so nothing read beside the details reaches their middle.
const PADDING: usize = 64 * 1024;

/// Serves the files of a folder read by read, and leaves any read that reaches the bytes at `silent_at` unanswered.
#[derive(Debug)]
struct Provider {
    folder: PathBuf,
    silent_at: Mutex<Option<Vec<u8>>>,
}

#[derive(Debug)]
struct ServedBytes {
    provider: Arc<Provider>,
    bytes: Vec<u8>,
    modified: Option<SystemTime>,
}

#[derive(Debug)]
struct ServedFolder(Arc<Provider>);

impl Provider {
    fn on_device(&self, path: &Path) -> PathBuf {
        self.folder.join(path)
    }

    fn falls_silent_at(&self, bytes: &[u8]) {
        *self.silent_at.lock().unwrap() = Some(bytes.to_vec());
    }

    fn answers_again(&self) {
        *self.silent_at.lock().unwrap() = None;
    }
}

impl ServedFile for ServedBytes {
    fn provider(&self) -> &'static str {
        PROVIDER
    }

    fn size(&self) -> u64 {
        self.bytes.len() as u64
    }

    fn modified(&self) -> Option<SystemTime> {
        self.modified
    }

    fn read_at(&mut self, offset: u64, buffer: &mut [u8]) -> io::Result<usize> {
        let start = usize::try_from(offset).unwrap().min(self.bytes.len());
        let count = io::Read::read(&mut self.bytes.get(start..).unwrap_or_default(), buffer)?;
        let silent_at = self.provider.silent_at.lock().unwrap();
        let reaches_silence = silent_at.as_ref().is_some_and(|silent| {
            self.bytes
                .windows(silent.len())
                .position(|window| window == silent)
                .is_some_and(|at| at < start + count && start < at + silent.len())
        });
        if reaches_silence {
            return Err(io::ErrorKind::TimedOut.into());
        }
        Ok(count)
    }
}

impl Storage for ServedFolder {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        LocalStorage.entries(&self.0.on_device(folder))
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(&self.0.on_device(path))
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        let on_device = self.0.on_device(file);
        Ok(StoredFile::served(Box::new(ServedBytes {
            provider: Arc::clone(&self.0),
            modified: fs::metadata(&on_device)?.modified().ok(),
            bytes: fs::read(on_device)?,
        })))
    }
}

struct Shelf {
    provider: Arc<Provider>,
    library: Library,
    router: ResourceRouter,
    _served: ScratchFolder,
    _home: ScratchFolder,
    _cache: ScratchFolder,
}

/// A page of more bytes than a reader takes in at once.
fn page(index: u32) -> Vec<u8> {
    DrawnScan {
        width: 600,
        height: 900,
        seed: u64::from(index) << 32,
        grain: 250,
    }
    .to_jpeg(|_, _| [255; 3])
    .unwrap()
}

/// Bytes read for the size of a page, yet past those a reader takes in with the page before it.
fn inside(page: &[u8]) -> &[u8] {
    page.get(12 * 1024..13 * 1024).unwrap()
}

/// Bytes past those a reader takes in for the size of a page and keeps.
fn end_of(page: &[u8]) -> &[u8] {
    assert!(page.len() > 128 * 1024);
    page.last_chunk::<1024>().unwrap()
}

fn comic_info() -> Vec<u8> {
    let padding = " ".repeat(PADDING);
    format!(
        r#"<ComicInfo>{padding}<Series>{WRITTEN_SERIES}</Series><Pages><Page Image="{NOT_THE_FIRST_PAGE}" Type="FrontCover"/></Pages>{padding}</ComicInfo>"#
    )
    .into_bytes()
}

fn entries() -> Vec<ArchiveEntry> {
    let mut entries: Vec<ArchiveEntry> = (0..PAGES)
        .map(|index| ArchiveEntry {
            name: format!("{index:03}.jpg"),
            bytes: page(index),
        })
        .collect();
    entries.push(ArchiveEntry {
        name: "ComicInfo.xml".to_owned(),
        bytes: comic_info(),
    });
    entries
}

fn shelf_folder() -> RootLocator {
    let tree = TreeUri::parse(TREE.to_owned()).unwrap();
    RootLocator::AndroidTree(
        AndroidTree::new(tree, FOLDER.to_owned(), "Sample Cloud".to_owned()).unwrap(),
    )
}

impl Shelf {
    async fn holding(name: &str, write: impl FnOnce(&Path)) -> Self {
        let served = ScratchFolder::new(&format!("{name}-provider"));
        let provider = Arc::new(Provider {
            folder: served.path().to_path_buf(),
            silent_at: Mutex::default(),
        });
        let series = provider.on_device(Path::new(FOLDER)).join(SERIES);
        fs::create_dir_all(&series).unwrap();
        write(&series);
        let home = ScratchFolder::new(&format!("{name}-home"));
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let storage: Arc<dyn Storage> = Arc::new(ServedFolder(Arc::clone(&provider)));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |_| Arc::clone(&storage)));
        Self {
            provider,
            library,
            router: ResourceRouter::open(cache.path()).unwrap(),
            _served: served,
            _home: home,
            _cache: cache,
        }
    }

    async fn with_an_archive(name: &str) -> Self {
        Self::holding(name, |series| {
            let archive = cbz(&entries(), Compression::Stored).unwrap();
            fs::write(series.join(format!("{BOOK}.cbz")), archive).unwrap();
        })
        .await
    }

    async fn with_a_folder_of_images(name: &str) -> Self {
        Self::holding(name, |series| {
            let book = series.join(BOOK);
            fs::create_dir(&book).unwrap();
            for entry in entries() {
                fs::write(book.join(entry.name), entry.bytes).unwrap();
            }
        })
        .await
    }

    fn archive_changed(&self) {
        let archive = self
            .provider
            .on_device(Path::new(FOLDER))
            .join(SERIES)
            .join(format!("{BOOK}.cbz"));
        fs::File::options()
            .write(true)
            .open(archive)
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH + LATER)
            .unwrap();
    }

    /// The series of the one book and its cover, none while no book is in the library.
    async fn listed(&self) -> Option<(String, CoverPath)> {
        let listed = self.library.series(LibraryListing::default(), None);
        let series = listed.await.unwrap().series.into_iter().next()?;
        Some((series.title, series.cover.unwrap()))
    }

    async fn book(&self) -> BookId {
        let listed = self.library.series(LibraryListing::default(), None);
        let series = listed.await.unwrap().series.first().unwrap().id;
        let books = self
            .library
            .series_books(series, SeriesBookListing::default(), None);
        books.await.unwrap().books.first().unwrap().id
    }

    /// The book, or why its file couldn't be read.
    async fn open(&self, book: BookId) -> Result<OpenedBook, Option<io::ErrorKind>> {
        let opened = self.router.open_book(&self.library, book, Vec::new());
        opened.await.map_err(|error| match error {
            OpenBookError::Unreadable {
                source: FormatError::Read { source, .. },
                ..
            } => Some(source.kind()),
            _ => None,
        })
    }

    async fn request(&self, path: impl ToString) -> Resource {
        let path = format!("/{}", path.to_string());
        self.router.respond(&self.library, &path).await
    }
}

#[tokio::test]
async fn files_a_book_only_once_its_details_came() {
    let shelf = Shelf::with_an_archive("served-details").await;
    shelf.provider.falls_silent_at(WRITTEN_SERIES.as_bytes());

    shelf.library.add_folder(shelf_folder()).await.unwrap();

    assert_eq!(shelf.listed().await, None);
    shelf.provider.answers_again();
    shelf.library.rescan_folders().await.unwrap();
    assert_eq!(shelf.listed().await.unwrap().0, WRITTEN_SERIES);
}

#[tokio::test]
async fn keeps_the_details_of_a_changed_book_that_did_not_come() {
    let shelf = Shelf::with_an_archive("served-changed").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let before = shelf.listed().await;
    shelf.archive_changed();
    shelf.provider.falls_silent_at(WRITTEN_SERIES.as_bytes());

    shelf.library.rescan_folders().await.unwrap();

    assert_eq!(shelf.listed().await, before);
}

#[tokio::test]
async fn makes_no_cover_of_the_wrong_page_while_the_details_do_not_come() {
    let shelf = Shelf::with_a_folder_of_images("served-cover").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let (_, cover) = shelf.listed().await.unwrap();
    shelf.provider.falls_silent_at(WRITTEN_SERIES.as_bytes());

    let unanswered = shelf.request(cover).await;

    assert_eq!(unanswered, Resource::Failed);
    shelf.provider.answers_again();
    assert!(matches!(
        shelf.request(cover).await,
        Resource::Immutable { .. }
    ));
}

#[tokio::test]
async fn opens_a_book_once_the_pages_it_opens_at_come() {
    let shelf = Shelf::with_an_archive("served-opening").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let book = shelf.book().await;
    shelf
        .provider
        .falls_silent_at(inside(&page(NOT_THE_FIRST_PAGE)));

    assert_eq!(
        shelf.open(book).await.unwrap_err(),
        Some(io::ErrorKind::TimedOut)
    );

    shelf.provider.answers_again();
    assert_eq!(
        shelf.open(book).await.unwrap().pages.len(),
        usize::try_from(PAGES).unwrap()
    );
}

#[tokio::test]
async fn learns_the_size_of_a_page_that_did_not_come_the_next_time() {
    let shelf = Shelf::with_a_folder_of_images("served-sizes").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let book = shelf.book().await;
    let past = u32::try_from(PAGE_PAST_THE_OPENING_ONES).unwrap();
    shelf.provider.falls_silent_at(inside(&page(past)));
    let opened = shelf.open(book).await.unwrap();
    assert_eq!(opened.pages[PAGE_PAST_THE_OPENING_ONES].size, None);
    let _ = shelf.open(book).await;
    shelf.provider.answers_again();

    shelf.open(book).await.unwrap();
    let opened = shelf.open(book).await.unwrap();

    assert!(opened.pages.iter().all(|page| page.size.is_some()));
}

#[tokio::test]
async fn serves_a_page_that_did_not_come_when_asked_again() {
    let shelf = Shelf::with_an_archive("served-page").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let opened = shelf.open(shelf.book().await).await.unwrap();
    let past = u32::try_from(PAGE_PAST_THE_OPENING_ONES).unwrap();
    let path = opened.pages[PAGE_PAST_THE_OPENING_ONES].path;
    shelf.provider.falls_silent_at(end_of(&page(past)));

    let unanswered = shelf.request(path).await;

    assert_eq!(unanswered, Resource::Failed);
    assert!(shelf.router.page_came_too_late(path));
    shelf.provider.answers_again();
    assert_eq!(
        shelf.request(path).await,
        Resource::Immutable {
            content_type: "image/jpeg",
            body: page(past),
        }
    );
    assert!(!shelf.router.page_came_too_late(path));
}
