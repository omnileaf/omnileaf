#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

mod support;

use std::{
    fs, io,
    ops::Range,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, SystemTime},
};

use omnileaf_engine::{
    AndroidTree, BookId, CoverPath, Library, LibraryListing, OpenBookError, OpenedBook, PagePanels,
    PagePanelsRequest, PagePath, ReadingDirection, Resource, ResourceRouter, RootLocator,
    SeriesBook, SeriesBookListing, TreeUri,
};
use omnileaf_formats::{
    Details, Entry, FormatError, LocalStorage, ServedFile, Storage, StoredFile, Wear,
};
use omnileaf_testkit::{ArchiveEntry, Compression, DrawnScan, cbz};
use support::{FixedClock, ScratchFolder};

const TREE: &str = "content://documents.test/tree/shelf";
const PROVIDER: &str = "documents.test";
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const WRITTEN_SERIES: &str = "Sample Series 02";
const OTHER_SERIES: &str = "Sample Series 03";
const BOOK: &str = "Sample Series 01 v01";
const WRITTEN_TITLE: &str = "Sample Title";
const PAGES: u32 = 8;
const NOT_THE_FIRST_PAGE: u32 = 2;
const PAGE_AMONG_THE_OPENING_ONES: usize = 3;
const PAGE_PAST_THE_OPENING_ONES: usize = 6;
const LATER: Duration = Duration::from_hours(500_000);
/// More than any reader takes in at once, so nothing read beside the details reaches their middle.
const PADDING: usize = 64 * 1024;

/// The record every zip ends with, which tells where its index is.
const END_OF_AN_ARCHIVE: &[u8] = b"PK\x05\x06";
/// What Linux answers a read of a card that was pulled out.
const CARD_PULLED_OUT: i32 = 5;

#[derive(Clone, Copy, Debug)]
enum Failure {
    Silent,
    ReadError,
}

/// Fails the reads that reach `bytes` after as many went well as `spared`, only the first of them or all.
#[derive(Debug)]
struct Fault {
    bytes: Vec<u8>,
    failure: Failure,
    spared: usize,
    is_over_after_one: bool,
}

/// Serves the files of a folder read by read, and fails any read that reaches the bytes at `failing_at`.
#[derive(Debug)]
struct Provider {
    folder: PathBuf,
    failing_at: Mutex<Option<Fault>>,
    hands_files_over: bool,
    files_opened: AtomicUsize,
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
        self.fails(bytes, Failure::Silent);
    }

    fn cannot_read(&self, bytes: &[u8]) {
        self.fails(bytes, Failure::ReadError);
    }

    fn cannot_read_once(&self, bytes: &[u8], spared: usize) {
        *self.failing_at.lock().unwrap() = Some(Fault {
            bytes: bytes.to_vec(),
            failure: Failure::ReadError,
            spared,
            is_over_after_one: true,
        });
    }

    fn fails(&self, bytes: &[u8], failure: Failure) {
        *self.failing_at.lock().unwrap() = Some(Fault {
            bytes: bytes.to_vec(),
            failure,
            spared: 0,
            is_over_after_one: false,
        });
    }

    fn has_failed(&self) -> bool {
        self.failing_at.lock().unwrap().is_none()
    }

    fn files_opened(&self) -> usize {
        self.files_opened.load(Ordering::SeqCst)
    }

    fn answers_again(&self) {
        *self.failing_at.lock().unwrap() = None;
    }
}

impl Failure {
    fn error(self) -> io::Error {
        match self {
            Self::Silent => io::ErrorKind::TimedOut.into(),
            Self::ReadError => io::Error::from_raw_os_error(CARD_PULLED_OUT),
        }
    }
}

impl ServedBytes {
    fn check(&self, read: Range<usize>) -> io::Result<()> {
        let mut failing_at = self.provider.failing_at.lock().unwrap();
        let Some(fault) = failing_at.as_mut().filter(|fault| {
            self.bytes
                .windows(fault.bytes.len())
                .position(|window| window == fault.bytes)
                .is_some_and(|at| at < read.end && read.start < at + fault.bytes.len())
        }) else {
            return Ok(());
        };
        if fault.spared > 0 {
            fault.spared -= 1;
            return Ok(());
        }
        let error = fault.failure.error();
        if fault.is_over_after_one {
            *failing_at = None;
        }
        Err(error)
    }
}

impl Wear for ServedBytes {
    fn read(&self, bytes: Range<u64>) -> io::Result<()> {
        self.check(bytes.start.try_into().unwrap()..bytes.end.try_into().unwrap())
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
        self.check(start..start + count)?;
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
        self.0.files_opened.fetch_add(1, Ordering::SeqCst);
        let on_device = self.0.on_device(file);
        let bytes = ServedBytes {
            provider: Arc::clone(&self.0),
            modified: fs::metadata(&on_device)?.modified().ok(),
            bytes: fs::read(&on_device)?,
        };
        if self.0.hands_files_over {
            return Ok(StoredFile::worn_out(
                fs::File::open(on_device)?,
                Arc::new(bytes),
            ));
        }
        Ok(StoredFile::served(Box::new(bytes)))
    }
}

struct Shelf {
    provider: Arc<Provider>,
    library: Library,
    router: ResourceRouter,
    _served: ScratchFolder,
    home: ScratchFolder,
    cache: ScratchFolder,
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

fn comic_info(series: &str) -> Vec<u8> {
    let padding = " ".repeat(PADDING);
    format!(
        r#"<ComicInfo>{padding}<Series>{series}</Series><Title>{WRITTEN_TITLE}</Title><Manga>YesAndRightToLeft</Manga><Pages><Page Image="{NOT_THE_FIRST_PAGE}" Type="FrontCover"/></Pages>{padding}</ComicInfo>"#
    )
    .into_bytes()
}

fn entries() -> Vec<ArchiveEntry> {
    entries_of(WRITTEN_SERIES)
}

fn entries_of(series: &str) -> Vec<ArchiveEntry> {
    let mut entries: Vec<ArchiveEntry> = (0..PAGES)
        .map(|index| ArchiveEntry {
            name: format!("{index:03}.jpg"),
            bytes: page(index),
        })
        .collect();
    entries.push(ArchiveEntry {
        name: "ComicInfo.xml".to_owned(),
        bytes: comic_info(series),
    });
    entries
}

fn write_archive(series: &Path, entries: &[ArchiveEntry]) {
    let archive = cbz(entries, Compression::Stored).unwrap();
    fs::write(series.join(format!("{BOOK}.cbz")), archive).unwrap();
}

fn shelf_folder() -> RootLocator {
    let tree = TreeUri::parse(TREE.to_owned()).unwrap();
    RootLocator::AndroidTree(
        AndroidTree::new(tree, FOLDER.to_owned(), "Sample Cloud".to_owned()).unwrap(),
    )
}

fn body(resource: Resource) -> Vec<u8> {
    match resource {
        Resource::Immutable { body, .. } | Resource::Volatile { body, .. } => body,
        _ => Vec::new(),
    }
}

impl Shelf {
    async fn holding(name: &str, write: impl FnOnce(&Path)) -> Self {
        Self::holding_files(name, false, write).await
    }

    async fn holding_files(name: &str, hands_files_over: bool, write: impl FnOnce(&Path)) -> Self {
        let served = ScratchFolder::new(&format!("{name}-provider"));
        let provider = Arc::new(Provider {
            folder: served.path().to_path_buf(),
            failing_at: Mutex::default(),
            hands_files_over,
            files_opened: AtomicUsize::default(),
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
            home,
            cache,
        }
    }

    async fn with_an_archive(name: &str) -> Self {
        Self::with_an_archive_of(name, &entries()).await
    }

    async fn with_an_archive_of(name: &str, entries: &[ArchiveEntry]) -> Self {
        Self::holding(name, |series| write_archive(series, entries)).await
    }

    /// A shelf on the device itself, whose files this process reads.
    async fn with_a_local_archive(name: &str) -> Self {
        Self::holding_files(name, true, |series| write_archive(series, &entries())).await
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

    fn archive(&self) -> PathBuf {
        let folder = self.provider.on_device(Path::new(FOLDER));
        folder.join(SERIES).join(format!("{BOOK}.cbz"))
    }

    fn archive_changed(&self) {
        fs::File::options()
            .write(true)
            .open(self.archive())
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH + LATER)
            .unwrap();
    }

    fn archive_replaced(&self) {
        let mut other = entries_of(OTHER_SERIES);
        other.remove(0);
        fs::write(self.archive(), cbz(&other, Compression::Stored).unwrap()).unwrap();
    }

    /// The series of the one book and its cover, none while no book is in the library.
    async fn listed(&self) -> Option<(String, CoverPath)> {
        let listed = self.library.series(LibraryListing::default(), None);
        let series = listed.await.unwrap().series.into_iter().next()?;
        Some((series.title, series.cover.unwrap()))
    }

    async fn series_book(&self) -> SeriesBook {
        let listed = self.library.series(LibraryListing::default(), None);
        let series = listed.await.unwrap().series.first().unwrap().id;
        let books = self
            .library
            .series_books(series, SeriesBookListing::default(), None);
        books.await.unwrap().books.remove(0)
    }

    async fn book(&self) -> BookId {
        self.series_book().await.id
    }

    async fn own_title(&self) -> Option<String> {
        self.series_book().await.own_title
    }

    /// Opens the book until the size of each of its pages is known, then forgets it as a restart does.
    async fn know_the_sizes_of(&mut self, book: BookId) {
        self.open(book).await.unwrap();
        assert_eq!(self.unsized_pages(book).await, Vec::<usize>::new());
        self.restart();
    }

    fn restart(&mut self) {
        self.router = ResourceRouter::open(self.cache.path()).unwrap();
    }

    /// The pages whose size isn't known when the book opens.
    async fn unsized_pages(&self, book: BookId) -> Vec<usize> {
        let pages = self.open(book).await.unwrap().pages;
        (0..)
            .zip(pages)
            .filter(|(_, page)| page.size.is_none())
            .map(|(index, _)| index)
            .collect()
    }

    async fn panels(&self, path: PagePath) -> Option<PagePanels> {
        let direction = ReadingDirection::LeftToRight;
        let request = PagePanelsRequest { path, direction };
        self.router
            .page_panels(&self.library, request)
            .await
            .unwrap()
    }

    async fn finds_panels_after_a_failed_page(&self) {
        self.library.add_folder(shelf_folder()).await.unwrap();
        let opened = self.open(self.book().await).await.unwrap();
        let past = u32::try_from(PAGE_PAST_THE_OPENING_ONES).unwrap();
        let path = |index: usize| opened.pages.get(index).unwrap().path;
        let late = path(PAGE_PAST_THE_OPENING_ONES);
        self.provider.falls_silent_at(end_of(&page(past)));
        assert_eq!(self.request(late).await, Resource::Failed);
        self.provider.answers_again();
        assert!(matches!(
            self.request(late).await,
            Resource::Immutable { .. }
        ));

        let panels = [self.panels(late).await, self.panels(path(0)).await];

        assert!(panels.iter().all(Option::is_some), "{panels:?}");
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
async fn learns_the_size_of_a_page_the_next_time_after_one_read_of_it_failed() {
    for unread in [PAGE_AMONG_THE_OPENING_ONES, PAGE_PAST_THE_OPENING_ONES] {
        let bytes = page(u32::try_from(unread).unwrap());
        for (mut shelf, reads_to_open) in [
            (
                Shelf::with_a_folder_of_images("unread-size-folder").await,
                0,
            ),
            (Shelf::with_an_archive("unread-size-archive").await, 1),
            (Shelf::with_a_local_archive("unread-size-local").await, 1),
        ] {
            shelf.library.add_folder(shelf_folder()).await.unwrap();
            let book = shelf.book().await;
            shelf
                .provider
                .cannot_read_once(inside(&bytes), reads_to_open);
            assert!(shelf.unsized_pages(book).await.contains(&unread));
            shelf.open(book).await.unwrap();
            assert!(shelf.provider.has_failed());

            assert_eq!(shelf.unsized_pages(book).await, Vec::<usize>::new());
            shelf.restart();
            assert_eq!(shelf.unsized_pages(book).await, Vec::<usize>::new());
        }
    }
}

#[tokio::test]
async fn knows_a_damaged_page_to_have_no_size() {
    for damaged in [PAGE_AMONG_THE_OPENING_ONES, PAGE_PAST_THE_OPENING_ONES] {
        let mut entries = entries();
        entries[damaged].bytes = b"no image at all".to_vec();
        let mut shelf = Shelf::with_an_archive_of("damaged-size", &entries).await;
        shelf.library.add_folder(shelf_folder()).await.unwrap();
        let book = shelf.book().await;
        shelf.open(book).await.unwrap();
        assert_eq!(shelf.unsized_pages(book).await, [damaged]);

        shelf.restart();

        assert_eq!(shelf.unsized_pages(book).await, [damaged]);
    }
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

#[tokio::test]
async fn opens_a_book_whose_page_sizes_are_known_only_once_its_direction_comes() {
    let mut shelf = Shelf::with_an_archive("served-direction").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let book = shelf.book().await;
    shelf.know_the_sizes_of(book).await;
    shelf.provider.falls_silent_at(WRITTEN_SERIES.as_bytes());

    let unanswered = shelf
        .open(book)
        .await
        .map(|opened| opened.reading_direction);

    assert_eq!(unanswered, Err(Some(io::ErrorKind::TimedOut)));
    shelf.provider.answers_again();
    assert_eq!(
        shelf.open(book).await.unwrap().reading_direction,
        Some(ReadingDirection::RightToLeft)
    );
}

#[tokio::test]
async fn opens_a_book_in_the_direction_it_had_while_its_details_cannot_be_read() {
    let shelf = Shelf::with_a_folder_of_images("unread-direction").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    shelf.provider.cannot_read(WRITTEN_SERIES.as_bytes());

    let opened = shelf.open(shelf.book().await).await.unwrap();

    assert_eq!(
        opened.reading_direction,
        Some(ReadingDirection::RightToLeft)
    );
}

#[tokio::test]
async fn finds_panels_again_once_a_page_that_did_not_come_is_served() {
    let shelf = Shelf::with_an_archive("served-panels").await;

    shelf.finds_panels_after_a_failed_page().await;
}

#[tokio::test]
async fn finds_panels_again_once_a_page_of_a_local_book_is_read_after_all() {
    let shelf = Shelf::with_a_local_archive("local-panels").await;

    shelf.finds_panels_after_a_failed_page().await;
}

#[tokio::test]
async fn asks_to_try_again_when_the_file_of_a_book_to_verify_does_not_come() {
    let shelf = Shelf::with_an_archive("served-unverified").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let book = shelf.book().await;
    omnileaf_db::rusqlite::Connection::open(shelf.home.path().join("library.sqlite"))
        .unwrap()
        .execute("UPDATE book_file SET rename_eligible = 0", [])
        .unwrap();
    shelf.provider.falls_silent_at(END_OF_AN_ARCHIVE);

    let unanswered = shelf.open(book).await.map(|opened| opened.id);

    assert_eq!(unanswered, Err(Some(io::ErrorKind::TimedOut)));
    shelf.provider.answers_again();
    assert_eq!(shelf.open(book).await.unwrap().id, book);
}

#[tokio::test]
async fn adds_a_new_book_whose_details_cannot_be_read_and_reads_them_at_the_next_scan() {
    let shelf = Shelf::with_an_archive("unread-new").await;
    shelf.provider.cannot_read(WRITTEN_SERIES.as_bytes());

    shelf.library.add_folder(shelf_folder()).await.unwrap();

    assert_eq!(shelf.listed().await.unwrap().0, SERIES);
    let book = shelf.book().await;
    assert_eq!(
        shelf.open(book).await.unwrap().pages.len(),
        usize::try_from(PAGES).unwrap()
    );
    shelf.library.rescan_folders().await.unwrap();
    assert_eq!(shelf.listed().await.unwrap().0, SERIES);
    shelf.provider.answers_again();
    shelf.library.rescan_folders().await.unwrap();
    assert_eq!(shelf.listed().await.unwrap().0, WRITTEN_SERIES);
    assert_eq!(shelf.book().await, book);
}

#[tokio::test]
async fn keeps_the_details_and_cover_of_a_changed_book_whose_details_cannot_be_read() {
    let shelf = Shelf::with_an_archive("unread-changed").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let before = shelf.listed().await;
    shelf.archive_changed();
    shelf.provider.cannot_read(WRITTEN_SERIES.as_bytes());

    shelf.library.rescan_folders().await.unwrap();

    assert_eq!(shelf.listed().await, before);
}

#[tokio::test]
async fn keeps_the_series_of_a_moved_book_whose_details_cannot_be_read() {
    let shelf = Shelf::with_an_archive("unread-moved").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let book = shelf.book().await;
    let elsewhere = shelf
        .provider
        .on_device(Path::new(FOLDER))
        .join(OTHER_SERIES);
    fs::create_dir(&elsewhere).unwrap();
    fs::rename(shelf.archive(), elsewhere.join("v01.cbz")).unwrap();
    shelf.provider.cannot_read(WRITTEN_SERIES.as_bytes());

    shelf.library.rescan_folders().await.unwrap();

    assert_eq!(shelf.listed().await.unwrap().0, WRITTEN_SERIES);
    assert!(shelf.open(book).await.is_ok());
    shelf.provider.answers_again();
    shelf.library.rescan_folders().await.unwrap();
    assert_eq!(shelf.listed().await.unwrap().0, WRITTEN_SERIES);
}

#[tokio::test]
async fn reads_another_book_put_in_the_place_of_one_again_when_its_details_cannot_be_read() {
    let healthy = Shelf::with_an_archive("healthy-replaced").await;
    healthy.library.add_folder(shelf_folder()).await.unwrap();
    healthy.archive_replaced();
    healthy.library.rescan_folders().await.unwrap();
    let shelf = Shelf::with_an_archive("unread-replaced").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let before = shelf.book().await;
    shelf.archive_replaced();
    shelf.provider.cannot_read(OTHER_SERIES.as_bytes());

    shelf.library.rescan_folders().await.unwrap();

    let after = shelf.book().await;
    assert_ne!(after, before);
    assert_eq!(shelf.own_title().await, None);
    assert!(shelf.open(after).await.is_ok());
    shelf.provider.answers_again();
    shelf.library.rescan_folders().await.unwrap();
    assert_eq!(shelf.book().await, after);
    assert_eq!(shelf.own_title().await.unwrap(), WRITTEN_TITLE);
    assert_eq!(
        shelf.listed().await.unwrap().0,
        healthy.listed().await.unwrap().0
    );
}

#[tokio::test]
async fn keeps_no_cover_of_the_first_page_while_the_details_cannot_be_read() {
    let shelf = Shelf::with_a_folder_of_images("unread-cover").await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let (_, cover) = shelf.listed().await.unwrap();
    shelf.provider.cannot_read(WRITTEN_SERIES.as_bytes());

    let for_now = shelf.request(cover).await;

    shelf.provider.answers_again();
    let kept = shelf.request(cover).await;
    assert!(matches!(for_now, Resource::Volatile { .. }));
    assert!(matches!(kept, Resource::Immutable { .. }));
    assert_ne!(body(for_now), body(kept));
}

#[tokio::test]
async fn reads_a_book_with_damaged_details_only_once() {
    let mut entries = entries();
    entries.last_mut().unwrap().bytes = b"<ComicInfo></Series>".to_vec();
    let shelf = Shelf::with_an_archive_of("damaged-details", &entries).await;
    shelf.library.add_folder(shelf_folder()).await.unwrap();
    let opened = shelf.provider.files_opened();

    shelf.library.rescan_folders().await.unwrap();

    assert_eq!(shelf.provider.files_opened(), opened);
}
