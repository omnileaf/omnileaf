#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in scratch folders, so a failed set-up should stop the test"
)]

#[expect(dead_code, reason = "these tests write archives, never loose pages")]
mod books;
mod stepped_clock;
#[expect(dead_code, reason = "these tests move a clock of their own")]
mod support;

use std::time::Duration;

use books::write_book;
use omnileaf_engine::{
    BookNumber, BookReading, FolderId, FolderKind, Library, LibraryListing, ReadMark,
    ReadingArrival, ResourceRouter, SeriesBook, SeriesBookListing, SeriesId, UtcOffset,
};
use stepped_clock::SteppedClock;
use support::ScratchFolder;

const BASELINE_CHAPTER: &str = "Sample Series 01/Volume 01/Sample Series 01 c001.cbz";
const DISCOVERED_CHAPTER: &str = "Sample Series 01/Volume 01/Sample Series 01 c002.cbz";
const SEVEN_DAYS: Duration = Duration::from_hours(7 * 24);
const ONE_MILLISECOND: Duration = Duration::from_millis(1);

struct Chapters {
    library: Library,
    series: SeriesId,
    folder: FolderId,
    clock: SteppedClock,
    home: ScratchFolder,
    comics: ScratchFolder,
}

impl Chapters {
    async fn import(name: &str) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        write_book(&comics.path().join(BASELINE_CHAPTER), 1);
        let clock = SteppedClock::new();
        let library = Library::open(home.path().to_path_buf(), clock.clone())
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        let series = library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .first()
            .unwrap()
            .id;
        let folder = library
            .folders(None)
            .await
            .unwrap()
            .folders
            .into_iter()
            .find(|folder| folder.kind == FolderKind::Linked)
            .unwrap()
            .id;

        Self {
            library,
            series,
            folder,
            clock,
            home,
            comics,
        }
    }

    async fn discover(name: &str) -> Self {
        let sample = Self::import(name).await;
        sample.clock.advance(Duration::from_hours(1));
        write_book(&sample.comics.path().join(DISCOVERED_CHAPTER), 2);
        sample.library.rescan_folder(sample.folder).await.unwrap();
        sample
    }

    async fn restart(mut self) -> Self {
        drop(self.library);
        self.library = Library::open(self.home.path().to_path_buf(), self.clock.clone())
            .await
            .unwrap();
        self
    }

    async fn books(&self) -> Vec<SeriesBook> {
        self.library
            .series_books(self.series, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books
    }
}

#[tokio::test]
async fn marks_a_chapter_in_the_first_import_as_new() {
    let sample = Chapters::import("first-import-chapter").await;

    let listed = sample.books().await;

    assert!(listed.first().unwrap().is_new);
}

#[tokio::test]
async fn marks_a_chapter_that_a_rescan_discovers_as_new() {
    let sample = Chapters::discover("list-new-chapter").await;

    let listed = sample.books().await;
    let chapter = listed.last().unwrap();

    assert_eq!(chapter.title, "Sample Series 01 c002");
    assert!(chapter.is_new);
}

#[tokio::test]
async fn expires_a_chapter_after_seven_days_in_the_list_and_both_up_next_projections() {
    let sample = Chapters::discover("new-chapter-expiry").await;
    let books = sample.books().await;
    let first = books.first().unwrap().id;
    let discovered = books.last().unwrap().id;
    sample
        .library
        .mark_books(vec![first], ReadMark::Read)
        .await
        .unwrap();
    sample
        .clock
        .advance(SEVEN_DAYS.checked_sub(ONE_MILLISECOND).unwrap());
    let sample = sample.restart().await;

    for is_new in [true, false, false] {
        let listed = sample.books().await;
        let series = sample.library.series_overview(sample.series).await.unwrap();
        let volume = sample
            .library
            .series_volume(sample.series, BookNumber::try_from(1.0).unwrap())
            .await
            .unwrap()
            .unwrap();

        assert!(!listed.first().unwrap().is_new);
        for book in [
            listed.last().unwrap(),
            series.up_next.as_ref().unwrap(),
            volume.up_next.as_ref().unwrap(),
        ] {
            assert_eq!((book.id, book.is_new), (discovered, is_new));
        }
        sample.clock.advance(ONE_MILLISECOND);
    }
}

#[tokio::test]
async fn keeps_the_badge_and_discovery_time_after_reading_rescanning_and_restarting() {
    let sample = Chapters::discover("keep-chapter-discovery").await;
    let before = sample.books().await;
    let discovered = before.last().unwrap();
    let cache = ScratchFolder::new("keep-chapter-discovery-reader");
    let router = ResourceRouter::open(cache.path()).unwrap();
    sample.clock.advance(ONE_MILLISECOND);

    sample.library.series_overview(sample.series).await.unwrap();
    let opened = router
        .open_book(&sample.library, discovered.id, Vec::new())
        .await
        .unwrap();
    sample
        .library
        .reading_restored(
            opened.id,
            opened.start_page,
            UtcOffset::UTC,
            ReadingArrival::Opened,
        )
        .await
        .unwrap();
    sample.library.close_book(opened.id).await.unwrap();
    sample
        .library
        .mark_books(vec![opened.id], ReadMark::Read)
        .await
        .unwrap();

    let listed = sample.books().await;
    let read = listed.last().unwrap();
    assert_eq!(read.reading, BookReading::Read);

    sample.library.rescan_folder(sample.folder).await.unwrap();
    let sample = sample.restart().await;
    sample.library.rescan_folder(sample.folder).await.unwrap();

    let reopened = sample.books().await;
    assert_eq!(reopened.last(), Some(read));
    assert_eq!(read.added_at_ms, discovered.added_at_ms);
    assert!(read.is_new);
}
