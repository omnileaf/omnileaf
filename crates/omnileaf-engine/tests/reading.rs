#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests need scratch folders but none of the files support can put in them"
)]
mod support;

use std::{fs, path::Path, sync::mpsc, thread, time::Duration};

use omnileaf_engine::{
    BookId, BookReading, LIBRARY_CHANGES_GATHERED_FOR, Library, LibraryChanged, LibraryChanges,
    LibraryListing, LibrarySeries, LibraryView, OpenedBook, ProbedFormat, READING_SAVE_DELAY,
    ReadMark, ReadingArrival, ReadingSaved, ResourceRouter, SeriesBookListing, SeriesId, UtcOffset,
};
use omnileaf_testkit::{
    ArchiveEntry, CapturedLog, Compression, PageShape, cbz, page_jpeg, strip_jpeg,
};
use support::{FixedClock, ScratchFolder};
use tokio::{
    sync::{
        broadcast::{self, error::TryRecvError},
        oneshot,
    },
    task,
    time::{Instant, sleep, timeout},
};

const SEED: u64 = 47;
const PAGES: u32 = 6;
const LAST_PAGE: u32 = PAGES - 1;
const SMALL_PAGE_WIDTH: u16 = 32;
const SMALL_PAGE_HEIGHT: u16 = 48;
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const FIRST_BOOK: &str = "Sample Series 01 v01";
const SECOND_BOOK: &str = "Sample Series 01 v02";
const MOVED_TO_SERIES: &str = "Sample Series 02";
const NAMED_SERIES: &str = "Sample Series 09";
const HANG_LIMIT: Duration = Duration::from_secs(60);
const DATABASE_FILE: &str = "library.sqlite";
const MARK_UNREAD_AS_BEFORE: &str = "UPDATE sync_register SET value = x'f4' WHERE field = 'read';
    UPDATE book_state SET is_read = 0";
const REFUSE_SAVES: &str = "CREATE TRIGGER refuse_saves BEFORE INSERT ON sync_register
    BEGIN SELECT RAISE(ABORT, 'saves refused'); END";

#[tokio::test(start_paused = true)]
async fn undo_leaves_a_book_finished_since_and_puts_the_other_back_whether_saved_or_pending() {
    use omnileaf_engine::LibraryUndoOutcome;

    for save_first in [false, true] {
        let shelf = Shelf::with_two_books("undo-reading-ended").await;
        let opened = shelf.restore(0).await;
        let other = shelf.book(1).await;
        let undo = shelf
            .library
            .mark_books_undoable(vec![opened.id, other], ReadMark::Read)
            .await
            .unwrap()
            .unwrap();
        shelf.show(&opened, LAST_PAGE).await;
        if save_first {
            shelf.close(&opened).await;
        }

        let outcome = shelf.library.undo_library_change(undo).await.unwrap();

        assert_eq!(
            outcome,
            LibraryUndoOutcome::Restored,
            "save first: {save_first}"
        );
        assert_eq!(shelf.reading(0).await, BookReading::Read);
        assert_eq!(shelf.reading(1).await, BookReading::NotStarted);
    }
}

#[tokio::test(start_paused = true)]
async fn an_older_undo_leaves_a_book_read_and_marked_again_to_the_newer_one() {
    use omnileaf_engine::LibraryUndoOutcome;

    let shelf = Shelf::with_two_books("undo-older-then-newer").await;
    let book = shelf.book(0).await;
    let mut undos = Vec::new();
    for page in [2, 4] {
        let opened = shelf.restore(0).await;
        shelf.show(&opened, page).await;
        shelf.close(&opened).await;
        let undo = shelf
            .library
            .mark_books_undoable(vec![book], ReadMark::Unread)
            .await
            .unwrap();
        undos.push(undo.unwrap());
    }

    let mut undone = Vec::new();
    for undo in undos {
        let outcome = shelf.library.undo_library_change(undo).await.unwrap();
        undone.push((outcome, shelf.reading(0).await));
    }

    assert_eq!(
        undone,
        [
            (LibraryUndoOutcome::Unavailable, BookReading::NotStarted),
            (LibraryUndoOutcome::Restored, started_on(5)),
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn undo_does_not_flush_pages_into_the_profile_that_replaced_its_own() {
    use omnileaf_engine::LibraryUndoOutcome;
    use omnileaf_sync_proto::ProfileId;

    let shelf = Shelf::with_two_books("undo-only-in-origin-profile").await;
    let book = shelf.restore(0).await.id;
    let undo = shelf
        .library
        .mark_books_undoable(vec![book], ReadMark::Read)
        .await
        .unwrap()
        .unwrap();
    shelf
        .library
        .page_shown(book, 2, UtcOffset::UTC)
        .await
        .unwrap();
    let other: ProfileId = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d".parse().unwrap();
    let connection =
        omnileaf_db::rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE)).unwrap();
    connection
        .execute("UPDATE sync_local SET profile = ?1", [other.as_bytes()])
        .unwrap();

    assert_eq!(
        shelf.library.undo_library_change(undo).await.unwrap(),
        LibraryUndoOutcome::Unavailable
    );

    let written: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sync_register WHERE profile = ?1)",
            [other.as_bytes()],
            |row| row.get(0),
        )
        .unwrap();
    assert!(!written);
}

fn assert_preview_of_two_read_books(preview: &omnileaf_engine::LibraryBackupPreview) {
    assert_eq!(
        (
            preview.books,
            preview.bookmarks,
            preview.categories,
            preview.tags
        ),
        (2, 2, 2, 1)
    );
    assert_eq!(preview.made_at_ms, Some(1_790_000_000_000));
    assert_eq!(preview.device.as_deref(), Some("Sample Phone"));
    assert!(preview.newest_history_at_ms.is_some());
}

fn backup_making() -> omnileaf_engine::BackupMaking {
    omnileaf_engine::BackupMaking {
        app_version: "0.1.0".into(),
        device: "Sample Phone".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: 0,
        tells_counts: false,
    }
}

async fn shelf_with_a_series_named_in_its_files() -> (Shelf, SeriesId, SeriesId) {
    let comics = ScratchFolder::new("backup-original-comics");
    let shelf = comics.path().join(FOLDER);
    write_book(&shelf.join(SERIES).join(format!("{FIRST_BOOK}.cbz")), SEED);
    write_book(
        &shelf.join(SERIES).join(format!("{SECOND_BOOK}.cbz")),
        SEED + 1,
    );
    let mut named = (0..PAGES)
        .map(|index| ArchiveEntry {
            name: format!("{:03}.jpg", index + 1),
            bytes: page_jpeg(SEED + 2, index, PageShape::Portrait).unwrap(),
        })
        .collect::<Vec<_>>();
    named.push(ArchiveEntry {
        name: "ComicInfo.xml".into(),
        bytes: format!("<ComicInfo><Series>{NAMED_SERIES}</Series></ComicInfo>").into_bytes(),
    });
    write_entries(&shelf.join("Loose Files").join("v01.cbz"), &named);
    let source = Shelf::on("backup-original", comics).await;
    let listed = source
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series;
    let id_of = |title: &str| {
        listed
            .iter()
            .find(|series| series.title == title)
            .unwrap()
            .id
    };
    let series = id_of(SERIES);
    let named_series = id_of(NAMED_SERIES);
    (source, series, named_series)
}

async fn label_edit_and_arrange(
    library: &Library,
    series: SeriesId,
    named_series: SeriesId,
) -> (LibraryListing, LibraryView) {
    use omnileaf_engine::{DetailEdits, LabelChanges, LibrarySortBy, SortDirection};

    library
        .label_series(
            vec![series, named_series],
            LabelChanges {
                categories_created: vec!["読みかけ".into(), "Archive".into()],
                tags_added: vec!["Évasion".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    for (edited, title) in [(series, "星々の本"), (named_series, "Named again")] {
        library
            .edit_series_details(
                edited,
                DetailEdits {
                    title: Some(title.into()),
                    people: None,
                    tags: None,
                    summary: Some("もう一度読む".into()),
                    is_marked_adult: false,
                },
            )
            .await
            .unwrap();
    }
    let mut listing = library.listing().await.unwrap();
    listing.sort.by = LibrarySortBy::DateAdded;
    listing.sort.direction = SortDirection::Descending;
    library.set_listing(listing.clone()).await.unwrap();
    let mut view = library.view().await.unwrap();
    view.shows_item_counts = !view.shows_item_counts;
    library.set_view(view).await.unwrap();
    (listing, view)
}

struct Shelf {
    library: Library,
    router: ResourceRouter,
    home: ScratchFolder,
    comics: ScratchFolder,
    cache: ScratchFolder,
}

impl Shelf {
    async fn with_two_books(name: &str) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = comics.path().join(FOLDER).join(SERIES);
        write_book(&series.join(format!("{FIRST_BOOK}.cbz")), SEED);
        write_book(&series.join(format!("{SECOND_BOOK}.cbz")), SEED + 1);
        Self::on(name, comics).await
    }

    async fn with_a_book_of(name: &str, pages: u32) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = comics.path().join(FOLDER).join(SERIES);
        write_small_book(&series.join(format!("{FIRST_BOOK}.cbz")), pages);
        Self::on(name, comics).await
    }

    async fn on(name: &str, comics: ScratchFolder) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().join(FOLDER))
            .await
            .unwrap();
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let router = ResourceRouter::open(cache.path()).unwrap();
        Self {
            library,
            router,
            home,
            comics,
            cache,
        }
    }

    async fn reopened(self) -> Self {
        let Self {
            library,
            router,
            home,
            comics,
            cache,
        } = self;
        drop(router);
        drop(library);
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        let router = ResourceRouter::open(cache.path()).unwrap();
        Self {
            library,
            router,
            home,
            comics,
            cache,
        }
    }

    async fn series(&self) -> SeriesId {
        self.listed_series().await.id
    }

    async fn listed_series(&self) -> LibrarySeries {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        listed.series.into_iter().next().unwrap()
    }

    async fn book(&self, index: usize) -> BookId {
        self.books().await.get(index).unwrap().0
    }

    async fn reading(&self, index: usize) -> BookReading {
        self.books().await.get(index).unwrap().1
    }

    async fn books(&self) -> Vec<(BookId, BookReading)> {
        let page = self
            .library
            .series_books(self.series().await, SeriesBookListing::default(), None)
            .await
            .unwrap();
        page.books
            .into_iter()
            .map(|book| (book.id, book.reading))
            .collect()
    }

    async fn open(&self, index: usize) -> OpenedBook {
        self.open_book(self.book(index).await).await
    }

    async fn open_book(&self, book: BookId) -> OpenedBook {
        self.router
            .open_book(&self.library, book, Vec::<ProbedFormat>::new())
            .await
            .unwrap()
    }

    async fn restore(&self, index: usize) -> OpenedBook {
        let opened = self.open(index).await;
        self.library
            .reading_restored(
                opened.id,
                opened.start_page,
                UtcOffset::UTC,
                ReadingArrival::Opened,
            )
            .await
            .unwrap();
        opened
    }

    fn refuse_saves(&self) {
        rusqlite::Connection::open(self.home.path().join(DATABASE_FILE))
            .unwrap()
            .execute_batch(REFUSE_SAVES)
            .unwrap();
    }

    async fn show(&self, opened: &OpenedBook, page: u32) {
        self.library
            .page_shown(opened.id, page, UtcOffset::UTC)
            .await
            .unwrap();
    }

    /// Closes the library and its page reader but keeps their folders, since Windows moves no folder while the reader still holds a book in it open.
    fn closed(self) -> (ScratchFolder, ScratchFolder, ScratchFolder) {
        let Self {
            library,
            router,
            home,
            comics,
            cache,
        } = self;
        drop(router);
        drop(library);
        (home, comics, cache)
    }

    async fn close(&self, opened: &OpenedBook) {
        self.library.close_book(opened.id).await.unwrap();
    }
}

fn write_book(path: &Path, seed: u64) {
    let entries: Vec<ArchiveEntry> = (0..PAGES)
        .map(|index| ArchiveEntry {
            name: format!("{:03}.jpg", index + 1),
            bytes: page_jpeg(seed, index, PageShape::Portrait).unwrap(),
        })
        .collect();
    write_entries(path, &entries);
}

fn write_small_book(path: &Path, pages: u32) {
    let page = strip_jpeg(SMALL_PAGE_WIDTH, SMALL_PAGE_HEIGHT).unwrap();
    let entries: Vec<ArchiveEntry> = (0..pages)
        .map(|index| ArchiveEntry {
            name: format!("{:03}.jpg", index + 1),
            bytes: page.clone(),
        })
        .collect();
    write_entries(path, &entries);
}

fn write_entries(path: &Path, entries: &[ArchiveEntry]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, cbz(entries, Compression::Stored).unwrap()).unwrap();
}

/// Waits for the next save, failing on the real clock rather than hanging, since a paused clock's timeout would fire while the store writes on its own thread.
async fn saved(changes: &mut broadcast::Receiver<omnileaf_engine::Changed>) {
    let (expired, expiry) = oneshot::channel();
    thread::spawn(move || {
        thread::sleep(HANG_LIMIT);
        expired.send(()).ok();
    });
    let saved = tokio::select! {
        saved = changes.recv() => Some(saved),
        _ = expiry => None,
    };
    saved.expect("a save in time").unwrap();
}

/// Runs `call` with the paused clock held still, so no save waiting out the save delay can land during it.
async fn before_the_save_delay<T>(call: impl Future<Output = T>) -> T {
    let (release, released) = mpsc::channel::<()>();
    let clock_held = task::spawn_blocking(move || released.recv());
    let output = call.await;
    drop(release);
    clock_held.await.unwrap().unwrap_err();
    output
}

fn started_on(page_from_one: u32) -> BookReading {
    BookReading::Started {
        page: Some(page_from_one),
    }
}

#[tokio::test(start_paused = true)]
async fn saves_the_page_reading_reached_when_the_book_closes() {
    let shelf = Shelf::with_two_books("closed").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 1).await;
    shelf.show(&opened, 3).await;

    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, started_on(4));
}

#[tokio::test(start_paused = true)]
async fn saves_nothing_the_reader_shows_before_it_restores_the_book() {
    let shelf = Shelf::with_two_books("before-restore").await;
    let opened = shelf.open(0).await;
    shelf.show(&opened, 3).await;

    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::NotStarted);
}

#[tokio::test]
async fn opens_a_new_series_with_the_same_folder_identity_after_linking_again() {
    let shelf = Shelf::with_two_books("reading-order-folder").await;
    let first = shelf.open(0).await;
    shelf.close(&first).await;

    let linked_again = shelf
        .library
        .add_folder(shelf.comics.path().join(FOLDER))
        .await
        .unwrap();
    let second = shelf.open(1).await;

    assert!(linked_again.folder.is_some());
    assert_eq!(first.new_series_folder, linked_again.folder);
    assert_eq!(second.new_series_folder, linked_again.folder);
}

#[tokio::test(start_paused = true)]
async fn omits_the_folder_default_for_a_series_with_restored_progress() {
    assert_no_folder_default_after_restore("reading-order-progress", Some(2)).await;
}

#[tokio::test(start_paused = true)]
async fn omits_the_folder_default_for_a_series_with_only_a_restored_session() {
    assert_no_folder_default_after_restore("reading-order-session", None).await;
}

async fn assert_no_folder_default_after_restore(name: &str, page: Option<u32>) {
    use omnileaf_engine::LibraryBackup;

    let source = Shelf::with_two_books(name).await;
    let first = source.restore(0).await;
    source.show(&first, page.unwrap_or_default()).await;
    tokio::time::advance(Duration::from_secs(30)).await;
    source.close(&first).await;
    assert_eq!(source.sessions_recorded().len(), 1);
    assert_eq!(
        source.reading(0).await,
        page.map_or(BookReading::NotStarted, |index| started_on(index + 1))
    );
    let second = source.book(1).await;
    let bytes = source
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let (_source_home, comics, cache) = source.closed();
    let destination = ScratchFolder::new(&format!("{name}-restored"));
    let fresh = Library::open(destination.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    fresh
        .restore_backup(LibraryBackup::parse(&bytes).unwrap())
        .await
        .unwrap();
    fresh.add_folder(comics.path().join(FOLDER)).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();

    let opened = router.open_book(&fresh, second, Vec::new()).await.unwrap();

    assert_eq!(opened.new_series_folder, None);
}

#[tokio::test(start_paused = true)]
async fn saves_the_page_shown_once_the_save_delay_has_passed_with_the_book_still_open() {
    let shelf = Shelf::with_two_books("delayed").await;
    let opened = shelf.restore(0).await;
    let mut changes = shelf.library.subscribe();

    shelf.show(&opened, 2).await;
    let shown_at = Instant::now();
    saved(&mut changes).await;

    assert_eq!(shown_at.elapsed(), READING_SAVE_DELAY);
    assert_eq!(shelf.reading(0).await, started_on(3));
}

#[tokio::test(start_paused = true)]
async fn opens_the_book_on_the_page_saved_once_the_library_opens_again() {
    let shelf = Shelf::with_two_books("resumed").await;
    let opened = shelf.restore(0).await;
    let mut changes = shelf.library.subscribe();
    shelf.show(&opened, 4).await;
    saved(&mut changes).await;

    let shelf = shelf.reopened().await;
    let again = shelf.open(0).await;

    assert_eq!(again.start_page, 4);
}

#[tokio::test(start_paused = true)]
async fn reads_a_series_with_the_page_reached_in_its_book_read_now_before_that_page_saves() {
    let shelf = Shelf::with_two_books("series-read-early").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 4).await;

    let overview = before_the_save_delay(shelf.library.series_overview(opened.series))
        .await
        .unwrap();

    assert_eq!(
        overview.up_next.map(|book| book.reading),
        Some(started_on(5))
    );
}

#[tokio::test(start_paused = true)]
async fn continues_a_series_from_the_book_and_page_its_reading_reached() {
    let shelf = Shelf::with_two_books("continued").await;
    let second = shelf.restore(1).await;
    shelf.show(&second, 3).await;
    shelf.close(&second).await;

    let continued = match shelf.listed_series().await.continues_from {
        Some(book) => Some((book, shelf.open_book(book).await.start_page)),
        None => None,
    };

    assert_eq!(continued, Some((shelf.book(1).await, 3)));
}

#[tokio::test(start_paused = true)]
async fn saves_the_page_shown_when_asked_to_with_the_book_still_open() {
    let shelf = Shelf::with_two_books("asked").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 2).await;

    shelf.library.put_away().await.unwrap();

    assert_eq!(shelf.reading(0).await, started_on(3));
}

#[tokio::test(start_paused = true)]
async fn marks_the_book_read_once_its_last_page_is_saved() {
    let shelf = Shelf::with_two_books("finished").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, LAST_PAGE).await;

    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::Read);
}

#[tokio::test(start_paused = true)]
async fn marks_a_read_book_unread_once_a_page_before_its_last_is_saved() {
    let shelf = Shelf::with_two_books("read-again-unread").await;
    let finished = shelf.restore(0).await;
    shelf.show(&finished, LAST_PAGE).await;
    shelf.close(&finished).await;
    let again = shelf.restore(0).await;
    shelf.show(&again, 3).await;

    shelf.close(&again).await;

    assert_eq!(shelf.reading(0).await, started_on(4));
}

const LONG_BOOK_PAGES: u32 = 192;
const PAGED_BACK_BOOK_PAGES: u32 = 20;
const PAGE_LEFT_ON: u32 = 9;

#[derive(Clone, Copy, Debug)]
enum Step {
    Open,
    PageBackInto,
    Show(u32),
    TurnPastEnd,
    Close,
    MarkUnread,
    MarkUnreadAsBefore,
}

struct LastPageCase {
    name: &'static str,
    pages: u32,
    steps: Vec<Step>,
    reading: BookReading,
}

fn shown(pages: impl IntoIterator<Item = u32>) -> impl Iterator<Item = Step> {
    pages.into_iter().map(Step::Show)
}

fn left_on_page_ten() -> Vec<Step> {
    vec![Step::Open, Step::Show(PAGE_LEFT_ON), Step::Close]
}

fn read_to_the_end_then_marked_unread() -> Vec<Step> {
    let last = PAGED_BACK_BOOK_PAGES - 1;
    vec![Step::Open, Step::Show(last), Step::Close, Step::MarkUnread]
}

/// A book an earlier version marked unread, which left it on its last page.
fn left_unread_on_its_last_page(pages: u32) -> Vec<Step> {
    let mut steps = vec![Step::Open];
    steps.extend((pages > 1).then(|| Step::Show(pages - 1)));
    with(steps, [Step::Close, Step::MarkUnreadAsBefore, Step::Open])
}

fn with(mut before: Vec<Step>, after: impl IntoIterator<Item = Step>) -> Vec<Step> {
    before.extend(after);
    before
}

fn case(name: &'static str, pages: u32, steps: Vec<Step>, reading: BookReading) -> LastPageCase {
    LastPageCase {
        name,
        pages,
        steps,
        reading,
    }
}

fn cases_arriving_without_reading() -> Vec<LastPageCase> {
    let last = PAGED_BACK_BOOK_PAGES - 1;
    vec![
        case(
            "paged-back-into-then-forward",
            PAGED_BACK_BOOK_PAGES,
            with(
                left_on_page_ten(),
                [Step::PageBackInto, Step::TurnPastEnd, Step::Close],
            ),
            started_on(PAGE_LEFT_ON + 1),
        ),
        case(
            "paged-back-into-then-a-page-back",
            PAGED_BACK_BOOK_PAGES,
            with(
                left_on_page_ten(),
                [Step::PageBackInto, Step::Show(last - 1), Step::Close],
            ),
            started_on(last),
        ),
        case(
            "marked-unread-and-opened-again",
            PAGED_BACK_BOOK_PAGES,
            with(
                read_to_the_end_then_marked_unread(),
                [Step::Open, Step::Close],
            ),
            BookReading::NotStarted,
        ),
        case(
            "marked-unread-opened-again-and-read-on",
            PAGED_BACK_BOOK_PAGES,
            with(
                read_to_the_end_then_marked_unread(),
                [Step::Open, Step::Show(1), Step::Close],
            ),
            started_on(2),
        ),
        case(
            "left-unread-on-its-last-page-and-opened-again",
            PAGED_BACK_BOOK_PAGES,
            with(
                left_unread_on_its_last_page(PAGED_BACK_BOOK_PAGES),
                [Step::Close],
            ),
            started_on(PAGED_BACK_BOOK_PAGES),
        ),
        case(
            "left-unread-on-its-last-page-and-turned-past-the-end",
            PAGED_BACK_BOOK_PAGES,
            with(
                left_unread_on_its_last_page(PAGED_BACK_BOOK_PAGES),
                [Step::TurnPastEnd, Step::Close],
            ),
            BookReading::Read,
        ),
        case(
            "one-page-opened-and-closed",
            1,
            vec![Step::Open, Step::Close],
            BookReading::Read,
        ),
        case(
            "one-page-marked-unread-and-opened-again",
            1,
            vec![
                Step::Open,
                Step::Close,
                Step::MarkUnread,
                Step::Open,
                Step::Close,
            ],
            BookReading::Read,
        ),
        case(
            "one-page-left-unread-and-opened-again",
            1,
            with(left_unread_on_its_last_page(1), [Step::Close]),
            started_on(1),
        ),
        case(
            "one-page-left-unread-and-turned-past-the-end",
            1,
            with(
                left_unread_on_its_last_page(1),
                [Step::TurnPastEnd, Step::Close],
            ),
            BookReading::Read,
        ),
        case(
            "two-pages-opened-and-closed",
            2,
            vec![Step::Open, Step::Close],
            BookReading::NotStarted,
        ),
    ]
}

fn cases_reading_through() -> Vec<LastPageCase> {
    let last = LONG_BOOK_PAGES - 1;
    let opened_then =
        |steps: Vec<Step>| with(vec![Step::Open], steps.into_iter().chain([Step::Close]));
    vec![
        case(
            "spreads-ending-on-a-pair",
            5,
            opened_then(vec![Step::Show(1), Step::Show(4)]),
            BookReading::Read,
        ),
        case(
            "spreads-ending-on-a-single-page",
            4,
            opened_then(vec![Step::Show(1), Step::Show(3)]),
            BookReading::Read,
        ),
        case(
            "long-book-second-to-last",
            LONG_BOOK_PAGES,
            opened_then(vec![Step::Show(last - 1)]),
            started_on(last),
        ),
        case(
            "long-book-read-to-the-end",
            LONG_BOOK_PAGES,
            opened_then(shown(1..=last).collect()),
            BookReading::Read,
        ),
        case(
            "long-book-back-from-last",
            LONG_BOOK_PAGES,
            opened_then(vec![Step::Show(last), Step::Show(last - 1)]),
            started_on(last),
        ),
        case(
            "long-strip",
            LONG_BOOK_PAGES,
            opened_then(shown((3..last).step_by(3).chain([last])).collect()),
            BookReading::Read,
        ),
    ]
}

fn last_page_cases_shared_with_the_sample_library() -> Vec<LastPageCase> {
    let mut cases = cases_arriving_without_reading();
    cases.extend(cases_reading_through());
    cases
}

impl Shelf {
    async fn take(&self, step: Step, opened: &mut Option<OpenedBook>) {
        match step {
            Step::Open => {
                *opened = Some(self.restore(0).await);
            }
            Step::PageBackInto => {
                let book = self.open(0).await;
                let last = u32::try_from(book.pages.len() - 1).unwrap();
                self.library
                    .reading_restored(book.id, last, UtcOffset::UTC, ReadingArrival::PagedBackInto)
                    .await
                    .unwrap();
                *opened = Some(book);
            }
            Step::Show(page) => self.show(opened.as_ref().unwrap(), page).await,
            Step::TurnPastEnd => {
                self.library
                    .turned_past_end(opened.as_ref().unwrap().id)
                    .await
                    .unwrap();
            }
            Step::Close => self.close(opened.as_ref().unwrap()).await,
            Step::MarkUnread => {
                self.library
                    .mark_books(vec![self.book(0).await], ReadMark::Unread)
                    .await
                    .unwrap();
            }
            Step::MarkUnreadAsBefore => {
                rusqlite::Connection::open(self.home.path().join(DATABASE_FILE))
                    .unwrap()
                    .execute_batch(MARK_UNREAD_AS_BEFORE)
                    .unwrap();
            }
        }
    }

    fn sessions_recorded(&self) -> Vec<(u32, u32, i64, i64)> {
        let connection = rusqlite::Connection::open(self.home.path().join(DATABASE_FILE)).unwrap();
        let mut listed = connection
            .prepare(
                "SELECT page, first_page, started_at_ms, ended_at_ms FROM reading_session ORDER BY id",
            )
            .unwrap();
        listed
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }
}

#[tokio::test(start_paused = true)]
async fn reads_a_book_once_its_last_page_is_reached_by_reading_and_never_by_opening_it() {
    let cases = last_page_cases_shared_with_the_sample_library();
    let expected: Vec<_> = cases.iter().map(|case| (case.name, case.reading)).collect();
    let mut read = Vec::new();

    for case in cases {
        let shelf = Shelf::with_a_book_of(case.name, case.pages).await;
        let mut opened = None;
        for step in case.steps {
            shelf.take(step, &mut opened).await;
        }
        read.push((case.name, shelf.reading(0).await));
    }

    assert_eq!(read, expected);
}

impl Shelf {
    fn last_register_written(&self) -> u64 {
        rusqlite::Connection::open(self.home.path().join(DATABASE_FILE))
            .unwrap()
            .query_row("SELECT max(seq) FROM sync_register", [], |row| row.get(0))
            .unwrap()
    }
}

#[tokio::test(start_paused = true)]
async fn writes_and_tells_nothing_when_a_read_book_turns_past_its_end_again() {
    let shelf = Shelf::with_two_books("past-end-again").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, LAST_PAGE).await;
    shelf.library.turned_past_end(opened.id).await.unwrap();
    shelf.library.put_away().await.unwrap();
    let mut saved = shelf.library.reading_saved();
    let written = shelf.last_register_written();

    shelf.library.turned_past_end(opened.id).await.unwrap();
    shelf.library.put_away().await.unwrap();

    assert_eq!(
        (shelf.last_register_written(), saved.try_recv()),
        (written, Err(TryRecvError::Empty))
    );
}

#[tokio::test(start_paused = true)]
async fn marks_a_book_read_again_when_it_turns_past_its_end_after_being_marked_unread() {
    let shelf = Shelf::with_two_books("past-end-after-unread").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, LAST_PAGE).await;
    shelf.library.turned_past_end(opened.id).await.unwrap();
    shelf
        .library
        .mark_books(vec![opened.id], ReadMark::Unread)
        .await
        .unwrap();

    shelf.library.turned_past_end(opened.id).await.unwrap();
    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::Read);
}

#[tokio::test(start_paused = true)]
async fn records_no_reading_session_for_a_book_only_paged_back_into() {
    let shelf = Shelf::with_a_book_of("paged-back-sessions", PAGED_BACK_BOOK_PAGES).await;
    let mut opened = None;
    for step in left_on_page_ten() {
        shelf.take(step, &mut opened).await;
    }
    let before = shelf.sessions_recorded();

    for step in [Step::PageBackInto, Step::TurnPastEnd, Step::Close] {
        shelf.take(step, &mut opened).await;
    }

    assert_eq!(shelf.sessions_recorded(), before);
}

#[tokio::test(start_paused = true)]
async fn keeps_a_read_book_read_when_it_closes_again_with_no_page_turned() {
    let shelf = Shelf::with_two_books("reopened-read").await;
    let finished = shelf.restore(0).await;
    shelf.show(&finished, LAST_PAGE).await;
    shelf.close(&finished).await;
    let again = shelf.restore(0).await;

    shelf.close(&again).await;

    assert_eq!(shelf.reading(0).await, BookReading::Read);
}

#[tokio::test(start_paused = true)]
async fn ignores_a_page_shown_in_a_book_closed_before() {
    let shelf = Shelf::with_two_books("closed-before").await;
    let opened = shelf.restore(0).await;
    shelf.close(&opened).await;

    shelf.show(&opened, 3).await;
    shelf.library.put_away().await.unwrap();

    assert_eq!(shelf.reading(0).await, BookReading::NotStarted);
}

#[tokio::test(start_paused = true)]
async fn saves_the_page_reached_in_a_book_when_the_next_one_opens() {
    let shelf = Shelf::with_two_books("next-book").await;
    let first = shelf.restore(0).await;
    shelf.show(&first, 2).await;

    shelf.open(1).await;

    assert_eq!(shelf.reading(0).await, started_on(3));
}

#[tokio::test(start_paused = true)]
async fn saves_the_page_reached_in_a_book_when_the_reader_restores_the_next_one() {
    let shelf = Shelf::with_two_books("next-restored").await;
    let first = shelf.restore(0).await;
    let second = shelf.open(1).await;
    shelf.show(&first, 2).await;

    shelf
        .library
        .reading_restored(
            second.id,
            second.start_page,
            UtcOffset::UTC,
            ReadingArrival::Opened,
        )
        .await
        .unwrap();
    shelf.close(&second).await;

    assert_eq!(shelf.reading(0).await, started_on(3));
}

#[tokio::test(start_paused = true)]
async fn keeps_saving_the_book_restored_when_an_open_begun_before_it_finishes_after_it() {
    let shelf = Shelf::with_two_books("late-open").await;
    let read = shelf.restore(1).await;
    shelf.open(0).await;

    shelf.show(&read, 3).await;
    shelf.close(&read).await;

    assert_eq!(shelf.reading(1).await, started_on(4));
}

#[tokio::test(start_paused = true)]
async fn keeps_a_page_shown_in_one_book_out_of_the_book_read_after_it() {
    let shelf = Shelf::with_two_books("other-book").await;
    let first = shelf.restore(0).await;
    let second = shelf.restore(1).await;

    shelf.show(&first, 3).await;
    shelf.close(&second).await;

    assert_eq!(
        [shelf.reading(0).await, shelf.reading(1).await],
        [BookReading::NotStarted, BookReading::NotStarted]
    );
}

#[tokio::test(start_paused = true)]
async fn opens_a_book_read_before_on_the_page_reading_it_again_reached() {
    let shelf = Shelf::with_two_books("read-again").await;
    let first_reading = shelf.restore(0).await;
    shelf.show(&first_reading, LAST_PAGE).await;
    shelf.close(&first_reading).await;
    let again = shelf.restore(0).await;
    shelf.show(&again, 3).await;
    shelf.close(&again).await;

    let opened = shelf.open(0).await;

    assert_eq!(
        (
            first_reading.start_page,
            again.start_page,
            opened.start_page
        ),
        (0, 0, 3)
    );
}

#[tokio::test(start_paused = true)]
async fn opens_a_book_opened_again_before_its_save_on_the_page_reading_reached() {
    let shelf = Shelf::with_two_books("opened-again-early").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 4).await;

    let again = before_the_save_delay(shelf.router.open_book(
        &shelf.library,
        opened.id,
        Vec::<ProbedFormat>::new(),
    ))
    .await
    .unwrap();

    assert_eq!(again.start_page, 4);
}

#[tokio::test(start_paused = true)]
async fn opens_a_book_left_while_saves_fail_on_the_page_reading_reached() {
    let shelf = Shelf::with_two_books("left-while-saves-fail").await;
    shelf.refuse_saves();
    let first = shelf.restore(0).await;
    shelf.show(&first, 4).await;
    shelf.restore(1).await;

    let again = shelf.open(0).await;

    assert_eq!((again.start_page, again.reading), (4, started_on(5)));
}

#[tokio::test(start_paused = true)]
async fn opens_a_book_opened_again_while_saves_fail_on_the_page_reading_reached() {
    let shelf = Shelf::with_two_books("opened-again-while-saves-fail").await;
    shelf.refuse_saves();
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 4).await;

    let again = shelf.open(0).await;

    assert_eq!((again.start_page, again.reading), (4, started_on(5)));
}

fn warn_that_a_save_failed() {
    tracing::warn!("a save failed");
}

#[test]
fn hears_a_warning_whose_callsite_another_thread_met_first() {
    let log = CapturedLog::default();
    let _capturing = log.capture();
    thread::spawn(warn_that_a_save_failed).join().unwrap();

    warn_that_a_save_failed();

    assert_eq!(log.warnings().len(), 1, "{:#?}", log.warnings());
}

#[tokio::test(start_paused = true)]
async fn warns_once_of_saves_that_keep_failing_however_often_the_library_is_read() {
    let shelf = Shelf::with_two_books("warns-once-while-saves-fail").await;
    let log = CapturedLog::default();
    let _capturing = log.capture();
    shelf.refuse_saves();
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 4).await;

    for _ in 0..2 {
        shelf.library.series_overview(opened.series).await.unwrap();
        shelf.open(1).await;
    }
    sleep(READING_SAVE_DELAY).await;
    let settled = shelf.library.put_away().await;

    assert!(settled.is_err(), "saves still refused");
    assert_eq!(log.warnings().len(), 1, "{:#?}", log.warnings());
}

#[tokio::test(start_paused = true)]
async fn keeps_a_book_marked_unread_while_open_unread_after_the_save_that_comes_late() {
    let shelf = Shelf::with_two_books("marked-unread").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, LAST_PAGE).await;

    shelf
        .library
        .mark_books(vec![opened.id], ReadMark::Unread)
        .await
        .unwrap();
    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::NotStarted);
}

#[tokio::test(start_paused = true)]
async fn keeps_a_book_in_progress_marked_unread_while_open_unread_once_it_closes() {
    let shelf = Shelf::with_two_books("in-progress-marked-unread").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 3).await;

    shelf
        .library
        .mark_books(vec![opened.id], ReadMark::Unread)
        .await
        .unwrap();
    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::NotStarted);
}

#[tokio::test(start_paused = true)]
async fn starts_a_book_marked_unread_again_from_its_first_page_and_undo_brings_its_page_back() {
    let shelf = Shelf::with_two_books("unread-from-the-first-page").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 3).await;
    shelf.close(&opened).await;

    let undo = shelf
        .library
        .mark_books_undoable(vec![opened.id], ReadMark::Unread)
        .await
        .unwrap()
        .unwrap();
    let marked = shelf.open(0).await;
    shelf.close(&marked).await;
    let outcome = shelf.library.undo_library_change(undo).await.unwrap();
    let undone = shelf.open(0).await;

    assert_eq!(
        (marked.start_page, marked.reading),
        (0, BookReading::NotStarted)
    );
    assert_eq!(outcome, omnileaf_engine::LibraryUndoOutcome::Restored);
    assert_eq!((undone.start_page, undone.reading), (3, started_on(4)));
}

#[tokio::test(start_paused = true)]
async fn starts_a_book_marked_unread_again_once_another_of_its_pages_is_read() {
    let shelf = Shelf::with_two_books("unread-then-read-on").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 4).await;
    shelf.close(&opened).await;
    shelf
        .library
        .mark_books(vec![opened.id], ReadMark::Unread)
        .await
        .unwrap();
    let again = shelf.restore(0).await;
    shelf.show(&again, 1).await;

    shelf.close(&again).await;

    assert_eq!(shelf.reading(0).await, started_on(2));
}

#[tokio::test(start_paused = true)]
async fn keeps_a_book_marked_read_while_open_read_after_the_save_that_comes_late() {
    let shelf = Shelf::with_two_books("marked-read").await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 2).await;

    shelf
        .library
        .mark_books(vec![opened.id], ReadMark::Read)
        .await
        .unwrap();
    shelf.close(&opened).await;

    assert_eq!(shelf.reading(0).await, BookReading::Read);
}

async fn caught_up(changes: &mut LibraryChanges) {
    while timeout(LIBRARY_CHANGES_GATHERED_FOR * 2, changes.next())
        .await
        .is_ok()
    {}
}

async fn tells_of_a_change(changes: &mut LibraryChanges) -> bool {
    timeout(LIBRARY_CHANGES_GATHERED_FOR * 4, changes.next())
        .await
        .is_ok_and(|told| told == Some(LibraryChanged))
}

async fn tells_of_no_change(changes: &mut LibraryChanges) -> bool {
    timeout(LIBRARY_CHANGES_GATHERED_FOR * 4, changes.next())
        .await
        .is_err()
}

#[tokio::test(start_paused = true)]
async fn tells_the_library_of_the_first_page_saved_in_a_book() {
    let shelf = Shelf::with_two_books("first-save-told").await;
    let mut changes = shelf.library.changes();
    caught_up(&mut changes).await;
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 2).await;

    shelf.close(&opened).await;

    assert!(tells_of_a_change(&mut changes).await);
}

#[tokio::test(start_paused = true)]
async fn tells_the_library_nothing_of_a_later_page_saved_in_a_started_book() {
    let shelf = Shelf::with_two_books("later-save-untold").await;
    let first = shelf.restore(0).await;
    shelf.show(&first, 2).await;
    shelf.close(&first).await;
    let mut changes = shelf.library.changes();
    caught_up(&mut changes).await;
    let again = shelf.restore(0).await;
    shelf.show(&again, 3).await;

    shelf.close(&again).await;

    assert_eq!(shelf.reading(0).await, started_on(4));
    assert!(tells_of_no_change(&mut changes).await);
}

#[tokio::test(start_paused = true)]
async fn tells_the_library_of_books_marked_read_and_unread() {
    let shelf = Shelf::with_two_books("marks-told").await;
    let book = shelf.book(0).await;
    let mut changes = shelf.library.changes();
    caught_up(&mut changes).await;

    shelf
        .library
        .mark_books(vec![book], ReadMark::Read)
        .await
        .unwrap();
    let told_read = tells_of_a_change(&mut changes).await;
    shelf
        .library
        .mark_books(vec![book], ReadMark::Unread)
        .await
        .unwrap();
    let told_unread = tells_of_a_change(&mut changes).await;

    assert_eq!((told_read, told_unread), (true, true));
}

#[tokio::test(start_paused = true)]
async fn tells_of_the_book_and_series_of_each_page_saved() {
    let shelf = Shelf::with_two_books("saved-told").await;
    let mut saved = shelf.library.reading_saved();
    let first = shelf.restore(0).await;
    shelf.show(&first, 2).await;
    let second = shelf.restore(1).await;
    shelf.show(&second, 3).await;

    shelf.close(&second).await;

    let told = [saved.try_recv(), saved.try_recv(), saved.try_recv()];
    let of = |opened: &OpenedBook| {
        Ok(ReadingSaved {
            book: opened.id,
            series: opened.series,
        })
    };
    assert_eq!(told, [of(&first), of(&second), Err(TryRecvError::Empty)]);
}

#[tokio::test(start_paused = true)]
async fn tells_of_the_series_a_book_is_in_when_its_page_saves_after_a_rescan_moved_it() {
    let shelf = Shelf::with_two_books("saved-moved").await;
    let opened = shelf.restore(0).await;
    let moved_to = shelf.comics.path().join(FOLDER).join(MOVED_TO_SERIES);
    fs::create_dir_all(&moved_to).unwrap();
    fs::rename(
        shelf
            .comics
            .path()
            .join(FOLDER)
            .join(SERIES)
            .join(format!("{FIRST_BOOK}.cbz")),
        moved_to.join(format!("{FIRST_BOOK}.cbz")),
    )
    .unwrap();
    let folder = shelf
        .library
        .folders(None)
        .await
        .unwrap()
        .folders
        .pop()
        .unwrap();
    shelf.library.rescan_folder(folder.id).await.unwrap();
    let mut saved = shelf.library.reading_saved();
    shelf.show(&opened, 2).await;

    shelf.close(&opened).await;

    let told = saved.try_recv().unwrap();
    assert_ne!(told.series, opened.series);
    assert_eq!(
        shelf
            .library
            .series_books(told.series, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books
            .iter()
            .map(|book| book.id)
            .collect::<Vec<_>>(),
        [opened.id]
    );
}

#[tokio::test(start_paused = true)]
async fn tells_of_no_save_when_no_page_was_left_to_save() {
    let shelf = Shelf::with_two_books("saved-untold").await;
    let mut saved = shelf.library.reading_saved();
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 2).await;
    shelf.show(&opened, 0).await;

    shelf.close(&opened).await;
    shelf.library.put_away().await.unwrap();

    assert_eq!(saved.try_recv(), Err(TryRecvError::Empty));
}

#[tokio::test]
async fn portable_backup_restores_progress_marks_labels_and_edits_after_explicit_relink() {
    use omnileaf_engine::LibraryBackup;

    let (source, series, named_series) = shelf_with_a_series_named_in_its_files().await;
    let opened = source.restore(0).await;
    source.show(&opened, 2).await;
    source.close(&opened).await;
    let finished = source.book(1).await;
    source
        .library
        .mark_books(vec![finished], ReadMark::Read)
        .await
        .unwrap();
    source
        .library
        .bookmark_pages(opened.id, vec![1, 3], true)
        .await
        .unwrap();
    let (listing, view) = label_edit_and_arrange(&source.library, series, named_series).await;
    let categories = source.library.categories().await.unwrap();

    let bytes = source
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let backup = LibraryBackup::parse(&bytes).unwrap();
    assert_preview_of_two_read_books(&backup.preview());
    let (_source_home, comics, cache) = source.closed();

    let destination = ScratchFolder::new("backup-destination");
    let fresh = Library::open(destination.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    fresh.restore_backup(backup).await.unwrap();
    let before = fresh.series(LibraryListing::default(), None).await.unwrap();
    assert!(before.series.is_empty());
    assert_eq!(fresh.categories().await.unwrap(), categories);
    assert_eq!(fresh.listing().await.unwrap(), listing);
    assert_eq!(fresh.view().await.unwrap(), view);

    let relinked = ScratchFolder::new("backup-relinked");
    fs::rename(comics.path().join(FOLDER), relinked.path().join(FOLDER)).unwrap();
    fresh
        .add_folder(relinked.path().join(FOLDER))
        .await
        .unwrap();

    let found = fresh.series(LibraryListing::default(), None).await.unwrap();
    assert_eq!(found.series.len(), 2);
    assert!(found.series.iter().any(|found| found.id == series));
    assert!(found.series.iter().any(|found| found.id == named_series));
    for (edited, title) in [(series, "星々の本"), (named_series, "Named again")] {
        let details = fresh.series_details(edited).await.unwrap();
        assert_eq!(details.title.edited.as_deref(), Some(title));
        assert_eq!(details.summary.edited.as_deref(), Some("もう一度読む"));
    }
    let labels = fresh
        .series_labels(vec![series, named_series])
        .await
        .unwrap();
    assert_eq!(labels.categories.len(), 2);
    assert!(
        labels
            .categories
            .iter()
            .all(|category| category.holding == 2)
    );
    assert_eq!(labels.tags.first().unwrap().tag, "Évasion");
    assert_eq!(labels.tags.first().unwrap().holding, 2);
    let reread = router
        .open_book(&fresh, opened.id, Vec::<ProbedFormat>::new())
        .await
        .unwrap();
    assert_eq!(reread.id, opened.id);
    assert_eq!(reread.start_page, 2);
    assert_eq!(reread.bookmarked_pages, Some(vec![1, 3]));
    let completed = router
        .open_book(&fresh, finished, Vec::<ProbedFormat>::new())
        .await
        .unwrap();
    assert_eq!(completed.reading, BookReading::Read);

    fresh
        .reading_restored(
            reread.id,
            reread.start_page,
            UtcOffset::UTC,
            ReadingArrival::Opened,
        )
        .await
        .unwrap();
    let another = LibraryBackup::parse(&bytes).unwrap();
    let refused = fresh.restore_backup(another).await.unwrap_err();
    assert!(refused.is_book_open());
}

#[tokio::test]
async fn a_restore_waits_for_a_backup_being_written_and_then_succeeds() {
    use omnileaf_engine::{LibraryBackup, take_backup_turn, try_take_backup_turn};

    let shelf = Shelf::with_two_books("backup-turn").await;
    let bytes = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let backing_up = take_backup_turn().await;

    let restore = shelf
        .library
        .restore_backup(LibraryBackup::parse(&bytes).unwrap());
    tokio::pin!(restore);
    let waited = tokio::time::timeout(Duration::from_millis(200), &mut restore).await;
    assert!(waited.is_err());
    assert!(try_take_backup_turn().is_none());
    drop(backing_up);

    restore.await.unwrap();
}

#[tokio::test]
async fn a_restore_is_counted_before_it_writes_so_a_backup_can_tell_it_was_overtaken() {
    use omnileaf_engine::{LibraryBackup, restores_begun};

    let shelf = Shelf::with_two_books("backup-restores-counted").await;
    let bytes = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let before = restores_begun();

    shelf
        .library
        .restore_backup(LibraryBackup::parse(&bytes).unwrap())
        .await
        .unwrap();

    assert!(restores_begun() > before);
}

#[tokio::test]
async fn a_book_left_while_it_was_still_opening_does_not_block_a_restore() {
    use omnileaf_engine::LibraryBackup;

    let shelf = Shelf::with_two_books("backup-abandoned-open").await;
    let bytes = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let abandoned = shelf.open(0).await;

    shelf
        .library
        .restore_backup(LibraryBackup::parse(&bytes).unwrap())
        .await
        .unwrap();

    let reopened = shelf.restore(0).await;
    assert_eq!(reopened.id, abandoned.id);
}

#[tokio::test]
async fn a_sealed_backup_opens_only_with_its_password_and_names_each_refusal() {
    use omnileaf_engine::{BackupPassword, BackupRefusal, LibraryBackup, LibraryError};

    let shelf = Shelf::with_two_books("backup-sealed").await;
    let password = |typed: &str| BackupPassword::new(typed.to_owned()).unwrap();
    let refusal = |read: Result<LibraryBackup, LibraryError>| {
        read.err().and_then(|error| error.backup_refusal())
    };
    let sealed = shelf
        .library
        .export_sealed_backup(backup_making(), password("sample password"), Vec::new())
        .await
        .unwrap()
        .out;
    let plain = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let mut damaged = sealed.clone();
    *damaged.last_mut().unwrap() ^= 1;

    assert_eq!(
        refusal(LibraryBackup::parse(&sealed)),
        Some(BackupRefusal::NeedsPassword)
    );
    assert_eq!(
        refusal(LibraryBackup::read_with_password(
            &sealed[..],
            &password("another password")
        )),
        Some(BackupRefusal::WrongPassword)
    );
    assert_eq!(
        refusal(LibraryBackup::read_with_password(
            &damaged[..],
            &password("sample password")
        )),
        Some(BackupRefusal::Damaged)
    );
    let opened =
        LibraryBackup::read_with_password(&sealed[..], &password("sample password")).unwrap();
    assert_eq!(
        opened.preview(),
        LibraryBackup::parse(&plain).unwrap().preview()
    );
    shelf.library.restore_backup(opened).await.unwrap();
}

/// Every row of every table, sorted, but the stamps a restore writes anew and a full-text index's segments, whose layout follows the order rows were written, so two libraries holding the same data compare equal.
fn library_tables(home: &Path) -> Vec<(String, Vec<Vec<rusqlite::types::Value>>)> {
    const STAMPED: [&str; 2] = ["sync_local", "sync_register"];
    const INDEX_SEGMENTS: [&str; 2] = ["_fts_data", "_fts_idx"];
    let connection = rusqlite::Connection::open(home.join(DATABASE_FILE)).unwrap();
    let names: Vec<String> = connection
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    names
        .into_iter()
        .filter(|name| {
            !STAMPED.contains(&name.as_str())
                && !INDEX_SEGMENTS.iter().any(|segment| name.ends_with(segment))
        })
        .map(|name| {
            let mut statement = connection
                .prepare(&format!("SELECT * FROM \"{name}\""))
                .unwrap();
            let columns = statement.column_count();
            let mut rows: Vec<Vec<rusqlite::types::Value>> = statement
                .query_map([], |row| {
                    (0..columns).map(|column| row.get(column)).collect()
                })
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            rows.sort_by_key(|row| format!("{row:?}"));
            (name, rows)
        })
        .collect()
}

async fn read_and_label(shelf: &Shelf) {
    let opened = shelf.restore(0).await;
    shelf.show(&opened, 3).await;
    shelf.close(&opened).await;
    shelf
        .library
        .bookmark_pages(opened.id, vec![2], true)
        .await
        .unwrap();
    shelf
        .library
        .label_series(
            vec![shelf.series().await],
            omnileaf_engine::LabelChanges {
                categories_created: vec!["Later".into()],
                tags_added: vec!["Kept".into()],
                ..omnileaf_engine::LabelChanges::default()
            },
        )
        .await
        .unwrap();
}

#[tokio::test]
async fn a_restore_keeps_a_safety_copy_that_undoes_it_table_by_table() {
    use omnileaf_engine::LibraryBackup;

    let shelf = Shelf::with_two_books("backup-safety-copy").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    let book = shelf.book(0).await;
    shelf
        .library
        .set_bookmark_note(book, 2, "Example".to_owned())
        .await
        .unwrap();
    shelf.library.put_away().await.unwrap();
    let before_restore = library_tables(shelf.home.path());

    let restored = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |copy| async move { Ok::<_, ()>(copy.bytes) },
        )
        .await
        .unwrap();
    assert!(shelf.library.categories().await.unwrap().is_empty());
    assert_ne!(library_tables(shelf.home.path()), before_restore);
    assert!(shelf.library.bookmark_notes(book).await.unwrap().is_empty());

    shelf
        .library
        .restore_backup(LibraryBackup::parse(&restored.kept).unwrap())
        .await
        .unwrap();
    assert_eq!(library_tables(shelf.home.path()), before_restore);
}

#[tokio::test]
async fn a_restore_that_fails_changes_nothing_and_hands_back_its_safety_copy() {
    use omnileaf_engine::{LibraryBackup, RestoreRefused};

    let shelf = Shelf::with_two_books("backup-safety-copy-failed").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();
    let before_restore = library_tables(shelf.home.path());
    rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE))
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER refuse_restore BEFORE DELETE ON reading_session
                BEGIN SELECT RAISE(ABORT, 'restore refused'); END",
        )
        .unwrap();

    let refused = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |copy| async move { Ok::<_, ()>(copy.bytes) },
        )
        .await
        .unwrap_err();

    let RestoreRefused::Failed(_, kept) = refused else {
        panic!("the restore should have failed after keeping its copy");
    };
    assert!(LibraryBackup::parse(&kept).is_ok());
    assert_eq!(library_tables(shelf.home.path()), before_restore);
}

/// Makes every write from now on fail right after its commit, once the library holds what it wrote.
#[expect(
    clippy::panic,
    reason = "the panic is the failure these tests are about"
)]
fn fail_after_each_commit(library: &Library) {
    library.watch_veils(|_| panic!("the write fails once it has committed"));
}

#[tokio::test]
async fn a_restore_that_fails_after_its_commit_is_told_as_restored_with_its_copy_kept() {
    use omnileaf_engine::{LibraryBackup, RestoreId};

    let mark = RestoreId::from_bytes([7; 16]);
    let shelf = Shelf::with_two_books("backup-failed-after-commit").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();

    let restored = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap().marked_as(mark),
            backup_making(),
            |copy| async {
                fail_after_each_commit(&shelf.library);
                Ok::<_, ()>(copy.bytes)
            },
        )
        .await
        .unwrap();

    assert!(LibraryBackup::parse(&restored.kept).is_ok());
    assert_eq!(
        shelf.library.last_marked_restore().await.unwrap(),
        Some(mark)
    );
}

#[tokio::test]
async fn an_undo_that_fails_after_its_commit_is_told_as_undone() {
    use omnileaf_engine::{LibraryBackup, RestoreId};

    let mark = RestoreId::from_bytes([8; 16]);
    let shelf = Shelf::with_two_books("undo-failed-after-commit").await;
    let copy = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();
    fail_after_each_commit(&shelf.library);

    let undone = shelf
        .library
        .restore_backup(LibraryBackup::parse(&copy).unwrap().marked_as(mark))
        .await;

    assert!(undone.is_ok());
    assert_eq!(
        shelf.library.last_marked_restore().await.unwrap(),
        Some(mark)
    );
}

#[tokio::test]
async fn a_safety_copy_that_is_not_kept_leaves_the_library_and_hands_back_the_backup() {
    use omnileaf_engine::{LibraryBackup, RestoreRefused};

    let shelf = Shelf::with_two_books("backup-safety-copy-not-kept").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();
    let before_restore = library_tables(shelf.home.path());

    let refused = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |_copy| async { Err::<(), _>("the folder refused the copy") },
        )
        .await
        .unwrap_err();

    let RestoreRefused::NotKept(_, backup) = refused else {
        panic!("the restore should have stopped at the safety copy");
    };
    assert_eq!(library_tables(shelf.home.path()), before_restore);
    shelf.library.restore_backup(*backup).await.unwrap();
    assert!(shelf.library.categories().await.unwrap().is_empty());
}

#[tokio::test]
async fn a_restore_keeping_a_safety_copy_is_refused_while_a_book_is_open() {
    use omnileaf_engine::{LibraryBackup, RestoreRefused};

    let shelf = Shelf::with_two_books("backup-safety-copy-book-open").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let _reading = shelf.restore(0).await;
    let mut asked_to_keep = false;

    let refused = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |copy| {
                asked_to_keep = true;
                async move { Ok::<_, ()>(copy.bytes) }
            },
        )
        .await
        .unwrap_err();

    assert!(matches!(refused, RestoreRefused::BookOpen(_)));
    assert!(!asked_to_keep);
}

#[tokio::test]
async fn a_restore_preview_tells_no_count_while_18_plus_series_are_left_out() {
    use omnileaf_engine::{AdultTreatment, LibraryBackup};

    let shelf = Shelf::with_two_books("backup-preview-counts").await;
    read_and_label(&shelf).await;
    let bytes = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let backup = LibraryBackup::parse(&bytes).unwrap();
    let told = shelf.library.restore_preview(&backup).await.unwrap();
    assert_eq!(told.holds.map(|holds| holds.categories), Some(1));

    shelf.library.set_screenshot_mode(true);
    assert_eq!(
        shelf.library.restore_preview(&backup).await.unwrap().holds,
        None
    );
    shelf.library.set_screenshot_mode(false);
    let mut adult = shelf.library.adult_content().await.unwrap();
    adult.treatment = AdultTreatment::Hide;
    shelf.library.set_adult_content(adult).await.unwrap();
    assert_eq!(
        shelf.library.restore_preview(&backup).await.unwrap().holds,
        None
    );

    let hiding = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    adult.treatment = AdultTreatment::Show;
    shelf.library.set_adult_content(adult).await.unwrap();
    let preview = shelf
        .library
        .restore_preview(&LibraryBackup::parse(&hiding).unwrap())
        .await
        .unwrap();
    assert_eq!(preview.holds, None);
    assert_eq!(preview.device.as_deref(), Some("Sample Phone"));
}

#[tokio::test]
async fn a_restore_preview_says_whether_this_device_read_since_the_backup_was_made() {
    use omnileaf_engine::LibraryBackup;

    let shelf = Shelf::with_two_books("backup-preview-read-since").await;
    let made_long_ago = omnileaf_engine::BackupMaking {
        made_at_ms: 1,
        ..backup_making()
    };
    let made_later = omnileaf_engine::BackupMaking {
        made_at_ms: 4_000_000_000_000,
        ..backup_making()
    };
    let unread = shelf
        .library
        .export_backup(made_long_ago.clone(), Vec::new())
        .await
        .unwrap()
        .out;
    let backup = LibraryBackup::parse(&unread).unwrap();
    assert!(
        !shelf
            .library
            .restore_preview(&backup)
            .await
            .unwrap()
            .read_since
    );

    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();

    assert!(
        shelf
            .library
            .restore_preview(&backup)
            .await
            .unwrap()
            .read_since
    );
    let after = shelf
        .library
        .export_backup(made_later, Vec::new())
        .await
        .unwrap()
        .out;
    let later = LibraryBackup::parse(&after).unwrap();
    assert!(
        !shelf
            .library
            .restore_preview(&later)
            .await
            .unwrap()
            .read_since
    );
}

#[tokio::test]
async fn names_the_linked_folders_of_a_backup_this_library_does_not_have() {
    use omnileaf_engine::{BackupFolder, BackupFolderKind};

    let shelf = Shelf::with_two_books("backup-folders-to-link").await;
    let folder = |kind, name: &str| BackupFolder {
        kind,
        name: name.into(),
        place: String::new(),
    };
    let named = [
        folder(BackupFolderKind::Linked, FOLDER),
        folder(BackupFolderKind::Linked, "Sample Library 02"),
        folder(BackupFolderKind::Home, "Omnileaf"),
    ];

    let to_link = shelf.library.folders_to_link(&named).await.unwrap();

    assert_eq!(
        to_link,
        [folder(BackupFolderKind::Linked, "Sample Library 02")]
    );
}

#[tokio::test]
async fn linking_one_folder_consumes_only_one_identical_backup_hint() {
    use omnileaf_engine::{BackupFolder, BackupFolderKind};

    let shelf = Shelf::with_two_books("backup-duplicate-folder-hints").await;
    let folder = BackupFolder {
        kind: BackupFolderKind::Linked,
        name: FOLDER.into(),
        place: String::new(),
    };
    let named = [folder.clone(), folder.clone()];

    assert_eq!(
        shelf.library.folders_to_link(&named).await.unwrap(),
        [folder]
    );

    let relink = ScratchFolder::new("backup-duplicate-folder-relink");
    let series = relink.path().join(FOLDER).join(SERIES);
    write_book(&series.join(format!("{FIRST_BOOK}.cbz")), SEED);
    shelf
        .library
        .add_folder(relink.path().join(FOLDER))
        .await
        .unwrap();

    assert!(
        shelf
            .library
            .folders_to_link(&named)
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn a_copy_to_keep_reads_back_whole_with_its_password_or_without_one() {
    use omnileaf_engine::{BackupPassword, LibraryBackup};

    let shelf = Shelf::with_two_books("backup-checked-copy").await;
    read_and_label(&shelf).await;
    let password = || BackupPassword::new("sample password".to_owned()).unwrap();

    let plain = shelf
        .library
        .export_checked_copy(backup_making(), None)
        .await
        .unwrap();
    let sealed = shelf
        .library
        .export_checked_copy(backup_making(), Some(password()))
        .await
        .unwrap();

    assert!(LibraryBackup::parse(&plain).is_ok());
    assert!(LibraryBackup::parse(&sealed).is_err());
    let opened = LibraryBackup::read_with_password(&sealed[..], &password()).unwrap();
    assert_eq!(
        opened.preview(),
        LibraryBackup::parse(&plain).unwrap().preview()
    );
}

#[tokio::test]
async fn a_restore_says_whether_its_safety_copy_left_history_out() {
    use omnileaf_engine::LibraryBackup;

    let shelf = Shelf::with_two_books("backup-safety-copy-history").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;

    let restored = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |copy| async move { Ok::<_, ()>(copy.bytes) },
        )
        .await
        .unwrap();

    assert_eq!(restored.history_left_out, None);
}

#[tokio::test]
#[ignore = "seeds two million sessions to cross the format's own limit, over a minute in debug; run with --ignored"]
async fn a_restore_says_how_much_history_its_safety_copy_left_out() {
    use omnileaf_engine::LibraryBackup;

    const MOST_SESSIONS: u64 = 2_000_000;
    const ADDED: u64 = 2_000_005;

    let shelf = Shelf::with_two_books("backup-safety-copy-history-left-out").await;
    let earlier = shelf
        .library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    read_and_label(&shelf).await;
    shelf.library.put_away().await.unwrap();
    rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE))
        .unwrap()
        .execute(
            "INSERT INTO reading_session
                (book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count, first_page, profile)
            WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ?1)
            SELECT book_id, value, value, 0, page, page_count, first_page, profile
            FROM reading_session, number WHERE id = 1",
            [ADDED],
        )
        .unwrap();

    let restored = shelf
        .library
        .restore_backup_keeping(
            LibraryBackup::parse(&earlier).unwrap(),
            backup_making(),
            |copy| async move { Ok::<_, ()>(copy.bytes) },
        )
        .await
        .unwrap();

    let left_out = restored.history_left_out.unwrap();
    assert_eq!(left_out.sessions, ADDED + 1 - MOST_SESSIONS);
    assert!(left_out.kept_from_ms.is_some());
}

#[tokio::test]
async fn refuses_a_bookmark_edit_queued_while_a_restore_keeps_its_safety_copy() {
    use omnileaf_engine::LibraryBackup;
    use std::{
        future::{Future, poll_fn},
        pin::pin,
        task::Poll,
    };

    let shelf = Shelf::with_two_books("backup-pending-bookmark-edit").await;
    let library = &shelf.library;
    let book = shelf.book(0).await;
    let incoming = library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    library
        .set_bookmark_note(book, 2, "Before".to_owned())
        .await
        .unwrap();
    let mut edit = pin!(library.set_bookmark_note(book, 2, "Queued".to_owned()));

    let waiting = &mut edit;
    let restored = library
        .restore_backup_keeping(
            LibraryBackup::parse(&incoming).unwrap(),
            backup_making(),
            |copy| async move {
                assert!(
                    poll_fn(|cx| Poll::Ready(waiting.as_mut().poll(cx)))
                        .await
                        .is_pending()
                );
                Ok::<_, ()>(copy.bytes)
            },
        )
        .await
        .unwrap();

    assert!(matches!(
        edit.await,
        Err(omnileaf_engine::LibraryError::BookmarkChangeUnavailable)
    ));
    assert!(library.bookmark_note(book, 2).await.unwrap().is_none());
    library
        .restore_backup(LibraryBackup::parse(&restored.kept).unwrap())
        .await
        .unwrap();
    assert_eq!(
        library
            .bookmark_note(book, 2)
            .await
            .unwrap()
            .unwrap()
            .as_str(),
        "Before"
    );
}
