#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests read whole books but never write a book of loose pages or with details"
)]
mod books;
mod support;

use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};

use books::write_book;
use omnileaf_engine::{
    BookId, BookKind, BookReading, BookSessions, Clock, FolderKind, HistoryEntry, HistoryOf,
    HistorySeries, Library, LibraryListing, LocalDay, OpenedBook, ProbedFormat, ReadMark, ReadTo,
    ReadingArrival, ReadingSummary, ReadingWeek, ResourceRouter, SeriesBookListing, UtcOffset,
};
use support::{FixedClock, NOW_UNIX_MS, ScratchFolder};

const SOME_MONDAY: LocalDay = LocalDay(20_717);
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const PAGE_COUNT: u32 = 2;
const MINUTE_MS: u64 = 60_000;
const UTC_MINUS_FIVE: i16 = -300;

#[derive(Clone)]
struct SteppedClock(Arc<AtomicU64>);

impl SteppedClock {
    fn advance(&self, ms: u64) {
        self.0.fetch_add(ms, Ordering::Relaxed);
    }
}

impl Clock for SteppedClock {
    fn now_unix_ms(&self) -> u64 {
        self.0.load(Ordering::Relaxed)
    }
}

struct Shelf {
    library: Library,
    router: ResourceRouter,
    clock: SteppedClock,
    _home: ScratchFolder,
    _comics: ScratchFolder,
    _cache: ScratchFolder,
}

impl Shelf {
    async fn with_two_books(name: &str) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = comics.path().join(FOLDER).join(SERIES);
        write_book(&series.join(format!("{SERIES} v01.cbz")), 61);
        write_book(&series.join(format!("{SERIES} v02.cbz")), 62);
        let home = ScratchFolder::new(&format!("{name}-home"));
        let clock = SteppedClock(Arc::new(AtomicU64::new(NOW_UNIX_MS)));
        let library = Library::open(home.path().to_path_buf(), clock.clone())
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
            clock,
            _home: home,
            _comics: comics,
            _cache: cache,
        }
    }

    async fn book(&self, index: usize) -> BookId {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let series = listed.series.first().unwrap().id;
        let books = self
            .library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap();
        books.books.get(index).unwrap().id
    }

    async fn open(&self, index: usize) -> OpenedBook {
        let book = self.book(index).await;
        self.router
            .open_book(&self.library, book, Vec::<ProbedFormat>::new())
            .await
            .unwrap()
    }

    async fn restore_in(&self, index: usize, offset: UtcOffset) -> OpenedBook {
        let opened = self.open(index).await;
        self.library
            .reading_restored(opened.id, opened.start_page, offset, ReadingArrival::Opened)
            .await
            .unwrap();
        opened
    }

    async fn restore(&self, index: usize) -> OpenedBook {
        self.restore_in(index, UtcOffset::UTC).await
    }

    async fn show_in(&self, opened: &OpenedBook, page: u32, offset: UtcOffset) {
        self.library
            .page_shown(opened.id, page, offset)
            .await
            .unwrap();
    }

    async fn show(&self, opened: &OpenedBook, page: u32) {
        self.show_in(opened, page, UtcOffset::UTC).await;
    }

    async fn close(&self, opened: &OpenedBook) {
        self.library.close_book(opened.id).await.unwrap();
    }

    async fn entries(&self) -> Vec<HistoryEntry> {
        self.library
            .history(None, HistoryOf::Everything)
            .await
            .unwrap()
            .entries
    }
}

async fn empty_library(name: &str) -> (Library, ScratchFolder) {
    let home = ScratchFolder::new(name);
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    (library, home)
}

#[tokio::test]
async fn lists_no_history_before_anything_is_read() {
    let (library, _home) = empty_library("history-empty").await;

    let page = library.history(None, HistoryOf::Everything).await.unwrap();

    assert_eq!((page.entries, page.next), (Vec::new(), None));
}

#[tokio::test]
async fn counts_nothing_read_this_week_before_anything_is_read() {
    let (library, _home) = empty_library("history-no-time").await;

    let week = library
        .reading_week(SOME_MONDAY, SOME_MONDAY)
        .await
        .unwrap();

    assert_eq!(
        week,
        ReadingWeek {
            read_seconds: 0,
            books_opened: 0,
            books_finished: 0,
            days_in_a_row: 0,
        }
    );
}

#[tokio::test]
async fn numbers_a_book_in_history_as_its_series_does() {
    let shelf = Shelf::with_two_books("history-numbered").await;
    let opened = shelf.restore(1).await;
    shelf.clock.advance(MINUTE_MS);

    shelf.close(&opened).await;

    let entries = shelf.entries().await;
    let entry = entries.first().unwrap();
    assert_eq!(entry.kind, Some(BookKind::Volume));
    assert_eq!(entry.numbers, opened.numbers);
    assert!(entry.numbers.is_some());
}

#[tokio::test]
async fn lists_a_book_read_from_the_page_restored_until_it_closes() {
    let shelf = Shelf::with_two_books("history-read").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(3 * MINUTE_MS / 2);

    shelf.close(&opened).await;

    let entries = shelf.entries().await;
    let entry = entries.first().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entry.book, opened.id);
    assert_eq!(entry.book_title, "Sample Series 01 v01");
    assert_eq!(entry.series_title, SERIES);
    assert_eq!(entry.started_at_ms, i64::try_from(NOW_UNIX_MS).unwrap());
    assert_eq!(entry.read_seconds, 90);
    assert_eq!(
        entry.read_to,
        ReadTo::Page {
            page: 1,
            page_count: PAGE_COUNT
        }
    );
    assert_eq!(entry.day.read_seconds, 90);
}

#[tokio::test]
async fn lists_a_book_read_with_its_series_and_place_in_it() {
    let shelf = Shelf::with_two_books("history-place").await;
    let opened = shelf.restore(1).await;

    shelf.close(&opened).await;

    let entry = shelf.entries().await.into_iter().next().unwrap();
    assert_eq!((entry.series, entry.position), (opened.series, 2));
}

#[tokio::test]
async fn lists_nothing_for_a_book_opened_but_never_restored() {
    let shelf = Shelf::with_two_books("history-not-restored").await;
    let opened = shelf.open(0).await;

    shelf.close(&opened).await;

    assert_eq!(shelf.entries().await, []);
}

#[tokio::test]
async fn lists_a_book_read_to_its_end_as_read() {
    let shelf = Shelf::with_two_books("history-finished").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.show(&opened, PAGE_COUNT - 1).await;

    shelf.close(&opened).await;

    let entry = shelf.entries().await.into_iter().next().unwrap();
    assert_eq!(
        (entry.read_to, entry.reading, entry.read_seconds),
        (ReadTo::End, BookReading::Read, 60)
    );
}

#[tokio::test]
async fn keeps_the_local_time_the_book_was_read_at() {
    let shelf = Shelf::with_two_books("history-zone").await;
    let utc_minus_five = UtcOffset::try_from(UTC_MINUS_FIVE).unwrap();

    let opened = shelf.restore_in(0, utc_minus_five).await;
    shelf.close(&opened).await;

    let entry = shelf.entries().await.into_iter().next().unwrap();
    assert_eq!(entry.utc_offset_minutes, utc_minus_five);
    assert_eq!(entry.day.day, SOME_MONDAY);
}

#[tokio::test]
async fn carries_on_the_entry_of_a_book_opened_again_within_two_minutes() {
    let shelf = Shelf::with_two_books("history-reopened").await;
    let first = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.close(&first).await;
    shelf.clock.advance(MINUTE_MS);

    let again = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.close(&again).await;

    let entries = shelf.entries().await;
    assert_eq!(
        entries
            .iter()
            .map(|entry| entry.read_seconds)
            .collect::<Vec<_>>(),
        [180]
    );
}

#[tokio::test]
async fn lists_each_book_read_the_latest_first() {
    let shelf = Shelf::with_two_books("history-two-books").await;
    let first = shelf.restore(0).await;
    shelf.close(&first).await;
    shelf.clock.advance(MINUTE_MS);

    let second = shelf.restore(1).await;
    shelf.close(&second).await;

    let books: Vec<BookId> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.book)
        .collect();
    assert_eq!(books, [second.id, first.id]);
}

#[tokio::test]
async fn counts_the_time_books_and_days_read_this_week() {
    let shelf = Shelf::with_two_books("history-since").await;
    let finished = shelf.restore(0).await;
    shelf.clock.advance(2 * MINUTE_MS);
    shelf.show(&finished, PAGE_COUNT - 1).await;
    shelf.close(&finished).await;
    let started = shelf.restore(1).await;
    shelf.close(&started).await;

    let week = shelf
        .library
        .reading_week(SOME_MONDAY, SOME_MONDAY)
        .await
        .unwrap();

    assert_eq!(
        week,
        ReadingWeek {
            read_seconds: 120,
            books_opened: 2,
            books_finished: 1,
            days_in_a_row: 1,
        }
    );
}

#[tokio::test]
async fn counts_the_time_spent_reading_a_book_with_the_reading_not_yet_saved() {
    let shelf = Shelf::with_two_books("history-book-time").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(2 * MINUTE_MS);
    shelf.show(&opened, PAGE_COUNT - 1).await;
    let other = shelf.book(1).await;

    let spent = [
        shelf.library.book_read_time(opened.id).await.unwrap(),
        shelf.library.book_read_time(other).await.unwrap(),
    ];

    assert_eq!(spent, [120, 0]);
}

#[tokio::test]
async fn sums_up_a_finished_book_with_the_reading_not_yet_saved() {
    let shelf = Shelf::with_two_books("history-reading-summary").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(2 * MINUTE_MS);
    shelf.show(&opened, PAGE_COUNT - 1).await;
    let other = shelf.book(1).await;

    let summaries = [
        shelf.library.reading_summary(opened.id).await.unwrap(),
        shelf.library.reading_summary(other).await.unwrap(),
    ];

    assert_eq!(
        summaries,
        [
            Some(ReadingSummary {
                read_seconds: 120,
                page_count: PAGE_COUNT,
                seconds_per_page: Some(60),
            }),
            None
        ]
    );
}

#[tokio::test]
async fn counts_the_time_read_between_two_days_in_books_no_longer_in_the_library_too() {
    let shelf = Shelf::with_two_books("history-between").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(2 * MINUTE_MS);
    shelf.close(&opened).await;
    let folders = shelf.library.folders(None).await.unwrap().folders;
    let linked = folders
        .iter()
        .find(|folder| folder.kind == FolderKind::Linked)
        .unwrap();
    shelf.library.remove_folder(linked.id).await.unwrap();
    let day_before = LocalDay(SOME_MONDAY.0 - 1);

    let read_seconds = [
        shelf
            .library
            .reading_time_between(day_before, SOME_MONDAY)
            .await
            .unwrap(),
        shelf
            .library
            .reading_time_between(day_before, day_before)
            .await
            .unwrap(),
    ];

    assert_eq!((shelf.entries().await.len(), read_seconds), (0, [120, 0]));
}

#[tokio::test]
async fn lists_one_entry_for_a_page_read_for_longer_than_two_minutes() {
    let shelf = Shelf::with_two_books("history-long-page").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(3 * MINUTE_MS);
    shelf.show(&opened, 1).await;

    shelf.close(&opened).await;

    let read: Vec<u32> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.read_seconds)
        .collect();
    assert_eq!(read, [180]);
}

#[tokio::test]
async fn lists_one_entry_for_a_long_page_while_its_series_and_marks_are_read() {
    let shelf = Shelf::with_two_books("history-long-page-series-read").await;
    let opened = shelf.restore(0).await;
    shelf.library.series_overview(opened.series).await.unwrap();
    let other = shelf.book(1).await;
    shelf
        .library
        .mark_books(vec![other], ReadMark::Read)
        .await
        .unwrap();
    shelf.clock.advance(3 * MINUTE_MS);
    shelf.show(&opened, 1).await;

    shelf.close(&opened).await;

    let read: Vec<u32> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.read_seconds)
        .collect();
    assert_eq!(read, [180]);
}

#[tokio::test]
async fn counts_the_time_on_the_last_page_until_the_book_closes() {
    let shelf = Shelf::with_two_books("history-long-last-page").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(3 * MINUTE_MS);

    shelf.close(&opened).await;

    let read: Vec<u32> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.read_seconds)
        .collect();
    assert_eq!(read, [180]);
}

#[tokio::test]
async fn counts_no_time_the_app_spent_put_away() {
    let shelf = Shelf::with_two_books("history-put-away").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.library.put_away().await.unwrap();
    shelf.clock.advance(3 * MINUTE_MS);

    shelf.close(&opened).await;

    let read: Vec<u32> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.read_seconds)
        .collect();
    assert_eq!(read, [60]);
}

#[tokio::test]
async fn lists_a_new_entry_for_reading_on_long_after_the_app_was_put_away() {
    let shelf = Shelf::with_two_books("history-back-from-away").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.library.put_away().await.unwrap();
    shelf.clock.advance(3 * MINUTE_MS);
    shelf.show(&opened, 1).await;
    shelf.library.put_away().await.unwrap();
    shelf.clock.advance(MINUTE_MS);

    shelf.close(&opened).await;

    let read: Vec<u32> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.read_seconds)
        .collect();
    assert_eq!(read, [60, 60]);
}

#[tokio::test]
async fn keeps_the_local_time_reading_on_after_a_break_starts_at_once_the_device_changes_zone() {
    let shelf = Shelf::with_two_books("history-zone-after-break").await;
    let utc_minus_five = UtcOffset::try_from(UTC_MINUS_FIVE).unwrap();
    let opened = shelf.restore(0).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.library.put_away().await.unwrap();
    shelf.clock.advance(3 * MINUTE_MS);

    shelf.show_in(&opened, 1, utc_minus_five).await;
    shelf.close(&opened).await;

    let offsets: Vec<UtcOffset> = shelf
        .entries()
        .await
        .iter()
        .map(|entry| entry.utc_offset_minutes)
        .collect();
    assert_eq!(offsets, [utc_minus_five, UtcOffset::UTC]);
}

#[tokio::test]
async fn lists_the_sessions_of_one_book_alone() {
    let shelf = Shelf::with_two_books("history-of-book").await;
    let first = shelf.restore(0).await;
    shelf.close(&first).await;
    shelf.clock.advance(5 * MINUTE_MS);
    let second = shelf.restore(1).await;
    shelf.close(&second).await;

    let page = shelf
        .library
        .history(None, HistoryOf::Book { book: first.id })
        .await
        .unwrap();

    let books: Vec<BookId> = page.entries.iter().map(|entry| entry.book).collect();
    assert_eq!(books, [first.id]);
}

#[tokio::test]
async fn adds_up_the_sessions_of_a_book_read_and_none_of_one_not() {
    let shelf = Shelf::with_two_books("history-book-sessions").await;
    let opened = shelf.restore(0).await;
    shelf.clock.advance(2 * MINUTE_MS);
    shelf.close(&opened).await;
    let unread = shelf.book(1).await;

    let summed = [
        shelf.library.book_sessions(opened.id).await.unwrap(),
        shelf.library.book_sessions(unread).await.unwrap(),
    ];

    assert_eq!(
        summed,
        [
            Some(BookSessions {
                sessions: 1,
                read_seconds: 120,
                first_day: SOME_MONDAY,
                last_day: SOME_MONDAY,
            }),
            None
        ]
    );
}

#[tokio::test]
async fn names_the_series_with_any_reading() {
    let shelf = Shelf::with_two_books("history-series").await;
    let opened = shelf.restore(0).await;
    shelf.close(&opened).await;

    let series = shelf.library.history_series().await.unwrap();

    assert_eq!(
        series,
        [HistorySeries {
            id: opened.series,
            title: SERIES.to_owned(),
        }]
    );
}

#[tokio::test]
async fn lists_the_books_started_and_not_finished_for_continuing_until_marked_unread() {
    let shelf = Shelf::with_two_books("history-unfinished").await;
    let finished = shelf.restore(0).await;
    shelf.show(&finished, PAGE_COUNT - 1).await;
    shelf.close(&finished).await;
    shelf.clock.advance(5 * MINUTE_MS);
    let started = shelf.restore(1).await;
    shelf.clock.advance(MINUTE_MS);
    shelf.show(&started, PAGE_COUNT - 1).await;
    shelf.library.put_away().await.unwrap();
    shelf.show(&started, 0).await;
    shelf.close(&started).await;

    assert_eq!(books_to_continue(&shelf).await, [started.id]);

    shelf
        .library
        .mark_books(vec![started.id], ReadMark::Unread)
        .await
        .unwrap();

    assert_eq!(books_to_continue(&shelf).await, []);
}

async fn books_to_continue(shelf: &Shelf) -> Vec<BookId> {
    let page = shelf
        .library
        .history(None, HistoryOf::Unfinished)
        .await
        .unwrap();

    page.entries.iter().map(|entry| entry.book).collect()
}

async fn books_read(shelf: &Shelf) -> Vec<BookId> {
    let of = HistoryOf::Books {
        matching: String::new(),
        names: None,
    };
    shelf
        .library
        .history(None, of)
        .await
        .unwrap()
        .entries
        .iter()
        .map(|entry| entry.book)
        .collect()
}

async fn read_both_books(shelf: &Shelf) -> (BookId, BookId) {
    let first = shelf.restore(0).await;
    shelf.close(&first).await;
    shelf.clock.advance(MINUTE_MS);
    let second = shelf.restore(1).await;
    shelf.close(&second).await;
    shelf.clock.advance(MINUTE_MS);
    (shelf.book(0).await, shelf.book(1).await)
}

#[tokio::test]
async fn removes_a_book_from_history_and_puts_it_back_on_undo() {
    let shelf = Shelf::with_two_books("history-remove").await;
    let (first, second) = read_both_books(&shelf).await;

    let mark = shelf.library.remove_from_history(first).await.unwrap();
    let removed = books_read(&shelf).await;
    shelf.library.restore_to_history(first, mark).await.unwrap();

    assert_eq!(
        (removed, books_read(&shelf).await),
        (vec![second], vec![second, first])
    );
}

#[tokio::test]
async fn clears_history_and_puts_it_back_on_undo() {
    let shelf = Shelf::with_two_books("history-clear").await;
    let (first, second) = read_both_books(&shelf).await;

    let mark = shelf.library.clear_history().await.unwrap();
    let cleared = books_read(&shelf).await;
    shelf.library.restore_history(mark).await.unwrap();

    assert_eq!(
        (cleared, books_read(&shelf).await),
        (Vec::new(), vec![second, first])
    );
}
