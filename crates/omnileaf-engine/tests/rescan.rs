#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each test rescans its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

mod books;
mod details;
#[cfg(feature = "rar")]
mod rar_books;
mod scanned;
mod support;
mod volume_recounts;

use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use books::{write_book, write_book_with, write_page};
use details::stored_details;
use omnileaf_db::{
    Config, Database,
    catalog::{
        BookListing, DETAILS_READER_VERSION, SeriesListing, SeriesOrder, SeriesSort,
        book_bookmarks, library_roots, root_files, series_books, series_page,
    },
    rusqlite::{Connection, types::Value},
    store::{ReadingState, Store, Writer, bookmark_notes, reading_state},
};
use omnileaf_engine::{
    FileChanges, FolderRescan, Library, LibraryFolder, RescanOutcome, ScanCount, ScanStep, ScanTask,
};
#[cfg(not(feature = "rar"))]
use omnileaf_engine::{FileType, SkippedType};
use omnileaf_formats::{fingerprint_book, pages_digest};
use omnileaf_sync_proto::{BookId, SeriesId, norm};
#[cfg(feature = "rar")]
use omnileaf_testkit::RarFormat;
use omnileaf_testkit::{Compression, colliding_books};
#[cfg(feature = "rar")]
use rar_books::write_rar_book;
use scanned::{Scanned, owned, whole_page};
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
const SERIES_03: &str = "Sample Series 03";
const CHANGED_AT: Duration = Duration::from_secs(1_800_000_001);
const DATABASE_FILE: &str = "library.sqlite";
const PAST_THE_LAST_PAGE: u32 = 2;
const FILES_PAST_A_BATCH: u32 = 40;
const COMIC_INFO: &str = "<ComicInfo><Summary>A sample summary.</Summary></ComicInfo>";
const UNKNOWN_RAR_SIGNATURE: &[u8] = b"Rar!\x1a\x07\x02\x00";

struct Rescanned {
    scanned: Scanned,
    comics: ScratchFolder,
}

impl Rescanned {
    async fn new(name: &str) -> Self {
        let comics = ScratchFolder::new(name);
        write_book(&comics.path().join(SERIES_01).join("v01.cbz"), 1);
        write_book(&comics.path().join(SERIES_01).join("v02.cbz"), 2);
        write_book(&comics.path().join(SERIES_02).join("v01.cbz"), 3);
        let (scanned, _, _) = Scanned::folder(name, comics.path()).await;
        Self { scanned, comics }
    }

    fn path(&self, location: &str) -> PathBuf {
        self.comics.path().join(location)
    }

    async fn rescan(&self) -> (FolderRescan, Vec<ScanCount>) {
        let mut told = self.scanned.library.folder_scans().subscribe();
        let rescan = self
            .scanned
            .library
            .rescan_folder(self.scanned.id)
            .await
            .unwrap();
        let counted = std::iter::from_fn(|| told.try_recv().ok())
            .filter_map(|state| match state.task {
                ScanTask::Rescanning {
                    step: ScanStep::Running { count },
                    ..
                } => Some(count),
                ScanTask::Rescanning { .. }
                | ScanTask::Adding { .. }
                | ScanTask::Importing { .. } => None,
            })
            .collect();
        (rescan, counted)
    }

    async fn changes(&self) -> RescanOutcome {
        self.rescan().await.0.outcome
    }

    async fn book_count(&self) -> u32 {
        self.scanned
            .library
            .folder_book_count(self.scanned.id)
            .await
            .unwrap()
    }

    fn book_ids_in(&self, title: &str) -> Vec<BookId> {
        let connection = self.scanned.connection();
        let series = series_page(
            &connection,
            &SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title)),
            &whole_page(),
        )
        .unwrap()
        .items
        .into_iter()
        .find(|series| series.title == title)
        .unwrap();
        series_books(&connection, series.id, BookListing::IN_ORDER, &whole_page())
            .unwrap()
            .items
            .into_iter()
            .map(|book| book.id)
            .collect()
    }

    async fn set_position(&self, book: BookId, page: u32) {
        self.write(move |writer| writer.set_position(book, page))
            .await;
    }

    async fn write(
        &self,
        job: impl FnOnce(&mut Writer<'_>) -> Result<(), omnileaf_db::Error> + Send + 'static,
    ) {
        let home = self.scanned.home.path();
        let config = Config {
            path: home.join(DATABASE_FILE),
            backup_dir: home.join("backups"),
            mmap_size_bytes: 0,
        };
        Store::new(Database::open(&config).unwrap(), FixedClock)
            .write(job)
            .await
            .unwrap();
    }

    fn position_of(&self, book: BookId) -> Option<u32> {
        reading_state(&self.scanned.connection(), book)
            .unwrap()
            .and_then(|state: ReadingState| state.position_page)
    }

    fn writer(&self) -> Connection {
        Connection::open(self.scanned.home.path().join(DATABASE_FILE)).unwrap()
    }

    fn data_version(connection: &Connection) -> i64 {
        connection
            .pragma_query_value(None, "data_version", |row| row.get(0))
            .unwrap()
    }

    async fn folder(&self) -> LibraryFolder {
        folder_listed(&self.scanned.library, &self.scanned)
            .await
            .unwrap()
    }
}

async fn folder_listed(library: &Library, scanned: &Scanned) -> Option<LibraryFolder> {
    library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.id == scanned.id)
}

fn mark_changed(path: &Path) {
    fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH + CHANGED_AT)
        .unwrap();
}

fn rescanned(changes: FileChanges) -> RescanOutcome {
    RescanOutcome::Rescanned(changes)
}

/// Every series the library keeps with a book, listed or hidden while its folder is missing.
fn kept_series(scanned: &Scanned) -> Vec<(String, u32)> {
    scanned
        .connection()
        .prepare("SELECT title, book_count FROM series WHERE book_count > 0 ORDER BY title")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[tokio::test]
async fn finds_nothing_changed_when_no_file_did() {
    let folder = Rescanned::new("rescan-unchanged").await;

    let (rescan, progress) = folder.rescan().await;

    assert_eq!(rescan.outcome, rescanned(FileChanges::default()));
    assert_eq!(rescan.name, folder.folder().await.name);
    assert_eq!(
        progress.first(),
        Some(&ScanCount::Finding { found: Some(0) })
    );
    assert_eq!(
        progress[progress.len() - 2..],
        [
            ScanCount::Finding { found: Some(3) },
            ScanCount::Reading {
                scanned: Some(0),
                total: Some(0)
            }
        ]
    );
}

#[tokio::test]
async fn writes_nothing_when_no_file_changed() {
    let folder = Rescanned::new("rescan-writes-nothing").await;
    let watching = folder.scanned.connection();
    let before = Rescanned::data_version(&watching);

    folder.rescan().await;

    assert_eq!(Rescanned::data_version(&watching), before);
}

#[tokio::test]
async fn reads_the_details_of_unchanged_books_kept_before_details_were() {
    let comics = ScratchFolder::new("rescan-details-kept-before");
    write_book_with(
        &comics.path().join(SERIES_01).join("v01.cbz"),
        1,
        Some(COMIC_INFO),
    );
    let (scanned, _, _) = Scanned::folder("rescan-details-kept-before", comics.path()).await;
    let folder = Rescanned { scanned, comics };
    folder
        .writer()
        .execute("DELETE FROM book_details", [])
        .unwrap();

    let changes = folder.changes().await;

    assert_eq!(changes, rescanned(FileChanges::default()));
    let details = stored_details(&folder.scanned.connection());
    assert_eq!(
        details.iter().map(|row| row[4].clone()).collect::<Vec<_>>(),
        [Value::Text("A sample summary.".to_owned())]
    );
}

impl Rescanned {
    fn mark_details_read_by_an_older_reader(&self, series_titles: &str) {
        self.writer()
            .execute(
                "UPDATE book_details SET reader_version = 0 WHERE book_id IN (
                    SELECT book.id FROM book
                    JOIN series ON series.local_id = book.series_local_id
                    WHERE series.title GLOB ?1)",
                [series_titles],
            )
            .unwrap();
    }

    fn reader_versions(&self) -> Vec<u32> {
        self.scanned
            .connection()
            .prepare(
                "SELECT reader_version FROM book_details JOIN book_file USING (book_id)
                 ORDER BY location",
            )
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    async fn books_read(&self) -> ScanCount {
        self.rescan().await.1.last().copied().unwrap()
    }
}

const fn reading(books: u32) -> ScanCount {
    ScanCount::Reading {
        scanned: Some(books),
        total: Some(books),
    }
}

#[tokio::test]
async fn reads_each_book_an_older_reader_read_once_and_then_none_again() {
    let folder = Rescanned::new("rescan-older-reader").await;
    folder.mark_details_read_by_an_older_reader("*");

    let (rescan, progress) = folder.rescan().await;

    assert_eq!(rescan.outcome, rescanned(FileChanges::default()));
    assert_eq!(progress.last().copied(), Some(reading(3)));
    assert_eq!(folder.reader_versions(), [DETAILS_READER_VERSION; 3]);
    assert_eq!(folder.books_read().await, reading(0));
}

#[tokio::test]
async fn reads_only_the_books_an_older_reader_read_in_a_partly_read_library() {
    let folder = Rescanned::new("rescan-older-reader-partly").await;
    folder.mark_details_read_by_an_older_reader(SERIES_01);

    let read = folder.books_read().await;

    assert_eq!(read, reading(2));
    assert_eq!(folder.reader_versions(), [DETAILS_READER_VERSION; 3]);
}

#[cfg(unix)]
#[tokio::test]
async fn keeps_an_older_reader_s_details_of_a_book_it_cannot_open_and_reads_them_later() {
    use std::os::unix::fs::PermissionsExt;
    let folder = Rescanned::new("rescan-older-reader-locked").await;
    folder.mark_details_read_by_an_older_reader("*");
    let locked = folder.path("Sample Series 01/v02.cbz");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();

    let first = folder.changes().await;
    let kept = folder.reader_versions();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o644)).unwrap();
    let later = folder.books_read().await;

    assert_eq!(
        first,
        rescanned(FileChanges {
            unreadable_books: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(kept, [DETAILS_READER_VERSION, 0, DETAILS_READER_VERSION]);
    assert_eq!(later, reading(1));
    assert_eq!(folder.reader_versions(), [DETAILS_READER_VERSION; 3]);
}

#[tokio::test]
async fn numbers_again_the_unchanged_books_whose_details_were_dropped() {
    let comics = ScratchFolder::new("rescan-numbers-again");
    write_book_with(
        &comics.path().join(SERIES_01).join("v02.cbz"),
        1,
        Some("<ComicInfo><Volume>2011</Volume></ComicInfo>"),
    );
    let (scanned, _, _) = Scanned::folder("rescan-numbers-again", comics.path()).await;
    let folder = Rescanned { scanned, comics };
    folder
        .writer()
        .execute_batch(
            "UPDATE book SET first_number = 2011000, last_number = 2011000, number_source = 'files';
            DELETE FROM book_details;",
        )
        .unwrap();

    folder.changes().await;

    let numbering: String = folder
        .scanned
        .connection()
        .query_row(
            "SELECT concat_ws(' ', kind, first_number, last_number, number_source) FROM book",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(numbering, "volume 2000 2000 file_name");
}

#[tokio::test]
async fn finds_nothing_changed_in_an_unchanged_folder_of_images() {
    let comics = ScratchFolder::new("rescan-images");
    comics.write("Sample Series 01/notes.txt", b"");
    write_page(&comics.path().join(SERIES_01).join("Ch 01"), 1);
    let (scanned, _, _) = Scanned::folder("rescan-images", comics.path()).await;

    let rescan = scanned.library.rescan_folder(scanned.id).await.unwrap();

    assert_eq!(rescan.outcome, rescanned(FileChanges::default()));
}

#[tokio::test]
async fn adds_a_book_whose_file_appeared() {
    let folder = Rescanned::new("rescan-added").await;
    write_book(&folder.path("Sample Series 03/v01.cbz"), 4);

    let (rescan, progress) = folder.rescan().await;

    assert_eq!(
        rescan.outcome,
        rescanned(FileChanges {
            added: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(
        folder.scanned.series(),
        owned(&[(SERIES_01, 2), (SERIES_02, 1), (SERIES_03, 1)])
    );
    assert_eq!(
        progress.last(),
        Some(&ScanCount::Reading {
            scanned: Some(1),
            total: Some(1)
        })
    );
}

#[tokio::test]
async fn updates_a_book_whose_file_changed_but_still_holds_the_same_pages() {
    let folder = Rescanned::new("rescan-modified").await;
    let before = folder.book_ids_in(SERIES_01);
    let edited = folder.path("Sample Series 01/v01.cbz");
    write_book_with(
        &edited,
        1,
        Some("<ComicInfo><Title>Sample Story</Title></ComicInfo>"),
    );
    mark_changed(&edited);

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            updated: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.book_ids_in(SERIES_01), before);
}

#[tokio::test]
async fn follows_a_renamed_file_and_keeps_its_book() {
    let folder = Rescanned::new("rescan-renamed").await;
    let before = folder.book_ids_in(SERIES_01);
    let renamed = *before.first().unwrap();
    folder.set_position(renamed, 5).await;
    fs::rename(
        folder.path("Sample Series 01/v01.cbz"),
        folder.path("Sample Series 01/v01 (fixed).cbz"),
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            moved: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.scanned.books_in(SERIES_01), ["v01", "v02"]);
    assert_eq!(folder.book_ids_in(SERIES_01), before);
    assert_eq!(folder.position_of(renamed), Some(5));
}

#[tokio::test]
async fn files_a_book_moved_to_another_series_folder_in_that_series() {
    let folder = Rescanned::new("rescan-moved").await;
    let moved = *folder.book_ids_in(SERIES_01).last().unwrap();
    fs::rename(
        folder.path("Sample Series 01/v02.cbz"),
        folder.path("Sample Series 02/v02.cbz"),
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            moved: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(
        folder.scanned.series(),
        owned(&[(SERIES_01, 1), (SERIES_02, 2)])
    );
    assert!(folder.book_ids_in(SERIES_02).contains(&moved));
}

#[tokio::test]
async fn files_the_books_of_a_renamed_series_folder_in_the_renamed_series() {
    let folder = Rescanned::new("rescan-renamed-series-folder").await;
    fs::rename(
        folder.path(SERIES_02),
        folder.path("Sample Series 02 Renamed"),
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            moved: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(
        folder.scanned.series(),
        owned(&[(SERIES_01, 2), ("Sample Series 02 Renamed", 1)])
    );
}

#[tokio::test]
async fn files_each_book_of_a_library_kept_by_series_name_by_its_folder_once_read_again() {
    let folder = Rescanned::new("rescan-series-kept-by-name").await;
    let writer = folder.writer();
    for title in [SERIES_01, SERIES_02] {
        writer
            .execute(
                "UPDATE series SET id = ?1, natural_key = ?2, title_source = NULL WHERE title = ?3",
                (
                    SeriesId::local(title).unwrap().as_bytes(),
                    norm(title),
                    title,
                ),
            )
            .unwrap();
    }
    writer.execute("DELETE FROM book_details", []).unwrap();
    writer.execute("DELETE FROM series_folder", []).unwrap();

    folder.changes().await;

    let kept: Vec<(bool, u32)> = folder
        .scanned
        .connection()
        .prepare("SELECT instr(natural_key, '/') > 0, book_count FROM series ORDER BY local_id")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(kept, [(false, 0), (false, 0), (true, 2), (true, 1)]);
    assert_eq!(
        folder.scanned.series(),
        owned(&[(SERIES_01, 2), (SERIES_02, 1)])
    );
}

#[tokio::test]
async fn adds_no_book_for_a_copy_while_the_original_stays() {
    let folder = Rescanned::new("rescan-copied").await;
    fs::copy(
        folder.path("Sample Series 01/v01.cbz"),
        folder.path("Sample Series 01/v01 copy.cbz"),
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(outcome, rescanned(FileChanges::default()));
    assert_eq!(folder.scanned.books_in(SERIES_01), ["v01", "v02"]);
}

#[tokio::test]
async fn adds_no_book_for_a_copy_of_one_in_another_folder() {
    let folder = Rescanned::new("rescan-copied-from-another").await;
    let other = ScratchFolder::new("rescan-copied-to-another");
    write_book(&other.path().join(SERIES_03).join("v01.cbz"), 4);
    let library = &folder.scanned.library;
    let other_id = library
        .add_folder(other.path().to_path_buf())
        .await
        .unwrap()
        .folder
        .unwrap();
    write_book(&other.path().join(SERIES_03).join("v02.cbz"), 1);

    let rescan = library.rescan_folder(other_id).await.unwrap();

    assert_eq!(rescan.outcome, rescanned(FileChanges::default()));
}

#[tokio::test]
async fn adds_one_book_for_two_new_files_that_are_copies() {
    let folder = Rescanned::new("rescan-added-twice").await;
    write_book(&folder.path("Sample Series 03/v01.cbz"), 4);
    write_book(&folder.path("Sample Series 03/v02.cbz"), 4);
    write_book(&folder.path("Sample Series 03/v03.cbz"), 5);
    let before = folder.book_count().await;

    let outcome = folder.changes().await;

    assert_eq!(folder.book_count().await - before, 2);
    assert_eq!(
        outcome,
        rescanned(FileChanges {
            added: Some(2),
            ..FileChanges::default()
        })
    );
}

#[tokio::test]
async fn adds_one_book_for_copies_read_in_different_batches() {
    let folder = Rescanned::new("rescan-added-in-batches").await;
    for number in 1..=FILES_PAST_A_BATCH {
        write_book(
            &folder.path(&format!("Sample Series 03/v{number:02}.cbz")),
            4,
        );
    }

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            added: Some(1),
            ..FileChanges::default()
        })
    );
}

#[tokio::test]
async fn removes_no_book_when_a_copy_of_one_is_deleted() {
    let folder = Rescanned::new("rescan-copy-deleted").await;
    let copy = folder.path("Sample Series 01/v01 copy.cbz");
    fs::copy(folder.path("Sample Series 01/v01.cbz"), &copy).unwrap();
    folder.rescan().await;
    fs::remove_file(&copy).unwrap();

    let outcome = folder.changes().await;

    assert_eq!(outcome, rescanned(FileChanges::default()));
    assert_eq!(folder.scanned.books_in(SERIES_01), ["v01", "v02"]);
}

#[tokio::test]
async fn swaps_the_book_of_a_file_replaced_by_other_content() {
    let folder = Rescanned::new("rescan-replaced").await;
    let before = folder.book_ids_in(SERIES_01);
    let replaced = folder.path("Sample Series 01/v01.cbz");
    write_book(&replaced, 9);
    mark_changed(&replaced);

    let outcome = folder.changes().await;

    let after = folder.book_ids_in(SERIES_01);
    assert_eq!(
        outcome,
        rescanned(FileChanges {
            updated: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.scanned.books_in(SERIES_01), ["v01", "v02"]);
    assert!(!after.contains(before.first().unwrap()));
    assert_eq!(after.get(1), before.get(1));
}

#[tokio::test]
async fn carries_the_reading_state_of_a_replaced_file_to_the_book_now_there() {
    let folder = Rescanned::new("rescan-replaced-state").await;
    let before = folder.book_ids_in(SERIES_01);
    folder.set_position(*before.first().unwrap(), 6).await;
    let replaced = folder.path("Sample Series 01/v01.cbz");
    write_book(&replaced, 9);
    mark_changed(&replaced);

    folder.rescan().await;

    let now_there = *folder.book_ids_in(SERIES_01).first().unwrap();
    assert!(!before.contains(&now_there));
    assert_eq!(folder.position_of(now_there), Some(6));
}

#[tokio::test]
async fn carries_the_bookmarks_of_a_replaced_file_for_the_pages_the_new_one_has() {
    let folder = Rescanned::new("rescan-replaced-bookmarks").await;
    let before = *folder.book_ids_in(SERIES_01).first().unwrap();
    folder
        .write(move |writer| {
            writer.set_bookmark(before, 0, true)?;
            writer.set_bookmark_note(before, 1, "A sample note")?;
            writer.set_bookmark(before, PAST_THE_LAST_PAGE, true)
        })
        .await;
    let replaced = folder.path("Sample Series 01/v01.cbz");
    write_book(&replaced, 9);
    mark_changed(&replaced);

    folder.rescan().await;

    let now_there = *folder.book_ids_in(SERIES_01).first().unwrap();
    assert_ne!(before, now_there);
    let connection = folder.scanned.connection();
    assert_eq!(book_bookmarks(&connection, now_there).unwrap(), [0, 1]);
    let notes = bookmark_notes(&connection, now_there).unwrap();
    assert_eq!(
        notes
            .iter()
            .map(|(page, note)| (*page, note.as_str()))
            .collect::<Vec<_>>(),
        [(1, "A sample note")]
    );
}

#[tokio::test]
async fn keeps_its_own_reading_state_for_a_known_book_renamed_over_another() {
    let folder = Rescanned::new("rescan-renamed-over").await;
    let before = folder.book_ids_in(SERIES_01);
    let (overwritten, renamed) = (*before.first().unwrap(), *before.last().unwrap());
    folder.set_position(overwritten, 6).await;
    folder.set_position(renamed, 11).await;
    let kept = folder.path("Sample Series 01/v01.cbz");
    fs::rename(folder.path("Sample Series 01/v02.cbz"), &kept).unwrap();
    mark_changed(&kept);

    folder.rescan().await;

    assert_eq!(folder.book_ids_in(SERIES_01), [renamed]);
    assert_eq!(folder.position_of(renamed), Some(11));
}

#[tokio::test]
async fn gives_a_renumbered_book_no_progress_or_bookmark_of_the_one_before_it() {
    let folder = Rescanned::new("rescan-renumbered").await;
    write_book(&folder.path("Sample Series 01/v03.cbz"), 4);
    write_book(&folder.path("Sample Series 01/v04.cbz"), 5);
    folder.rescan().await;
    let before = folder.book_ids_in(SERIES_01);
    let first = *before.first().unwrap();
    folder
        .write(move |writer| {
            writer.set_position(first, 1)?;
            writer.set_bookmark_note(first, 1, "A sample note")
        })
        .await;
    for (from, to) in [("v02", "v01"), ("v03", "v02"), ("v04", "v03")] {
        let renumbered = folder.path(&format!("Sample Series 01/{to}.cbz"));
        fs::rename(
            folder.path(&format!("Sample Series 01/{from}.cbz")),
            &renumbered,
        )
        .unwrap();
        mark_changed(&renumbered);
    }

    folder.rescan().await;

    let after = folder.book_ids_in(SERIES_01);
    assert_eq!(after, before[1..]);
    let connection = folder.scanned.connection();
    for book in after {
        assert_eq!(folder.position_of(book), None);
        assert!(book_bookmarks(&connection, book).unwrap().is_empty());
    }
}

const LONGER_THAN_A_BATCH: u32 = 40;

fn volume(number: u32) -> String {
    format!("v{number:02}")
}

/// A series of volumes with a noted bookmark and progress in some of them, whose files are then renamed.
struct Volumes {
    folder: Rescanned,
    books: Vec<BookId>,
}

impl Volumes {
    async fn new(name: &str, count: u32, read: &[u32]) -> Self {
        let folder = Rescanned::new(name).await;
        for number in 3..=count {
            write_book(
                &folder.path(&format!("Sample Series 01/{}.cbz", volume(number))),
                u64::from(number) + 100,
            );
        }
        folder.rescan().await;
        let volumes = Self {
            books: folder.book_ids_in(SERIES_01),
            folder,
        };
        assert_eq!(volumes.books.len(), usize::try_from(count).unwrap());
        for &number in read {
            let book = volumes.book(number);
            volumes
                .folder
                .write(move |writer| {
                    writer.set_position(book, 1)?;
                    writer.set_bookmark_note(book, 1, "A sample note")
                })
                .await;
        }
        volumes
    }

    fn book(&self, number: u32) -> BookId {
        self.books[usize::try_from(number).unwrap() - 1]
    }

    fn file(&self, number: u32) -> PathBuf {
        self.folder
            .path(&format!("Sample Series 01/{}.cbz", volume(number)))
    }

    /// Renames every file at once, so that a name may be both left and taken.
    fn rename(&self, renames: &[(u32, u32)]) {
        let aside = |from: u32| self.file(from).with_extension("aside");
        for &(from, _) in renames {
            fs::rename(self.file(from), aside(from)).unwrap();
        }
        for &(from, to) in renames {
            fs::rename(aside(from), self.file(to)).unwrap();
            mark_changed(&self.file(to));
        }
    }

    fn write_new(&self, number: u32) -> BookId {
        write_book(&self.file(number), 900);
        mark_changed(&self.file(number));
        BookId::local(&fingerprint_book(&self.file(number)).unwrap())
    }

    /// Rescans twice, since a second look must find nothing left to change.
    async fn hold_after_each_of_two_rescans(&self, expected: &[(u32, BookId)], read: &[BookId]) {
        for _ in 0..2 {
            self.folder.rescan().await;
            self.assert_holds(expected, read);
        }
        assert_eq!(
            self.folder.changes().await,
            rescanned(FileChanges::default())
        );
    }

    #[cfg(unix)]
    fn marked_contents(&self) -> Vec<(BookId, Vec<u8>)> {
        self.folder
            .scanned
            .connection()
            .prepare("SELECT id, pages_digest FROM book WHERE pages_digest IS NOT NULL")
            .unwrap()
            .query_map([], |row| Ok((row.get::<_, Vec<u8>>(0)?, row.get(1)?)))
            .unwrap()
            .map(|row| {
                let (book, content) = row.unwrap();
                (BookId::try_from(book.as_slice()).unwrap(), content)
            })
            .collect()
    }

    fn files_and_books(&self) -> Vec<(PathBuf, BookId)> {
        let connection = self.folder.scanned.connection();
        let roots = library_roots(&connection, &whole_page()).unwrap().items;
        let mut files: Vec<(PathBuf, BookId)> = roots
            .into_iter()
            .flat_map(|root| root_files(&connection, root.id).unwrap())
            .map(|file| (file.location, file.book))
            .filter(|(location, _)| !location.starts_with(SERIES_02))
            .collect();
        files.sort();
        files
    }

    fn assert_holds(&self, expected: &[(u32, BookId)], read: &[BookId]) {
        let connection = self.folder.scanned.connection();
        let placed: Vec<(String, BookId)> = self
            .folder
            .scanned
            .books_in(SERIES_01)
            .into_iter()
            .zip(self.folder.book_ids_in(SERIES_01))
            .collect();
        let expected: Vec<(String, BookId)> = expected
            .iter()
            .map(|(number, book)| (volume(*number), *book))
            .collect();
        assert_eq!(placed, expected);
        for (title, book) in placed {
            let state = (
                self.folder.position_of(book),
                book_bookmarks(&connection, book).unwrap(),
            );
            let kept = if read.contains(&book) {
                (Some(1), vec![1])
            } else {
                (None, Vec::new())
            };
            assert_eq!(state, kept, "{title}");
        }
    }
}

#[tokio::test]
async fn invariant_a_two_file_swap_keeps_each_book_s_id_and_reading() {
    let volumes = Volumes::new("rescan-swap", 2, &[1]).await;
    volumes.rename(&[(1, 2), (2, 1)]);

    volumes
        .hold_after_each_of_two_rescans(
            &[(1, volumes.book(2)), (2, volumes.book(1))],
            &[volumes.book(1)],
        )
        .await;
}

#[tokio::test]
async fn invariant_a_three_file_cycle_keeps_each_book_s_id_and_reading() {
    let volumes = Volumes::new("rescan-cycle", 3, &[1]).await;
    volumes.rename(&[(1, 2), (2, 3), (3, 1)]);

    volumes
        .hold_after_each_of_two_rescans(
            &[
                (1, volumes.book(3)),
                (2, volumes.book(1)),
                (3, volumes.book(2)),
            ],
            &[volumes.book(1)],
        )
        .await;
}

#[tokio::test]
async fn invariant_a_swap_across_batches_keeps_each_book_s_id_and_reading() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-swap-batches", last, &[last]).await;
    volumes.rename(
        &(1..=last)
            .map(|from| (from, last + 1 - from))
            .collect::<Vec<_>>(),
    );
    let expected: Vec<_> = (1..=last)
        .map(|number| (number, volumes.book(last + 1 - number)))
        .collect();

    volumes
        .hold_after_each_of_two_rescans(&expected, &[volumes.book(last)])
        .await;
}

#[tokio::test]
async fn invariant_an_upward_shift_keeps_each_book_s_id_and_reading() {
    let volumes = Volumes::new("rescan-upward", 4, &[1]).await;
    volumes.rename(&[(1, 2), (2, 3), (3, 4), (4, 5)]);
    let expected: Vec<_> = (2..=5)
        .map(|number| (number, volumes.book(number - 1)))
        .collect();

    volumes
        .hold_after_each_of_two_rescans(&expected, &[volumes.book(1)])
        .await;
}

#[tokio::test]
async fn invariant_a_downward_shift_longer_than_a_batch_keeps_each_book_s_id_and_reading() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-downward-batches", last, &[1, 20, 33]).await;
    volumes.rename(&(2..=last).map(|from| (from, from - 1)).collect::<Vec<_>>());
    let expected: Vec<_> = (1..last)
        .map(|number| (number, volumes.book(number + 1)))
        .collect();

    volumes
        .hold_after_each_of_two_rescans(&expected, &[volumes.book(20), volumes.book(33)])
        .await;
}

#[tokio::test]
async fn invariant_an_upward_shift_longer_than_a_batch_keeps_each_book_s_id_and_reading() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-upward-batches", last, &[1, 20, 32, 33]).await;
    volumes.rename(&(1..=last).map(|from| (from, from + 1)).collect::<Vec<_>>());
    let expected: Vec<_> = (2..=last + 1)
        .map(|number| (number, volumes.book(number - 1)))
        .collect();

    volumes
        .hold_after_each_of_two_rescans(
            &expected,
            &[1, 20, 32, 33].map(|number| volumes.book(number)),
        )
        .await;
}

#[tokio::test]
async fn invariant_a_new_book_put_where_a_book_moved_on_from_takes_nothing_from_it() {
    let volumes = Volumes::new("rescan-inserted", 3, &[1]).await;
    volumes.rename(&[(1, 2), (2, 3), (3, 4)]);
    let inserted = volumes.write_new(1);

    volumes
        .hold_after_each_of_two_rescans(
            &[
                (1, inserted),
                (2, volumes.book(1)),
                (3, volumes.book(2)),
                (4, volumes.book(3)),
            ],
            &[volumes.book(1)],
        )
        .await;
}

#[tokio::test]
async fn invariant_a_new_book_takes_nothing_from_a_book_found_again_in_a_later_batch() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-inserted-batches", last, &[32]).await;
    volumes.rename(&(1..=last).map(|from| (from, from + 1)).collect::<Vec<_>>());
    fs::remove_file(volumes.file(2)).unwrap();
    volumes.rename(&[(33, 50)]);
    let inserted = volumes.write_new(32);
    let mut expected: Vec<_> = (3..=last + 1)
        .filter(|number| *number != 33)
        .map(|number| (number, volumes.book(number - 1)))
        .collect();
    expected[29].1 = inserted;
    expected.push((50, volumes.book(32)));

    volumes
        .hold_after_each_of_two_rescans(&expected, &[volumes.book(32)])
        .await;
}

#[tokio::test]
async fn invariant_a_book_waiting_for_a_later_batch_marks_nothing_for_the_one_it_replaces() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-waiting-collision", last, &[1]).await;
    let [shared, sharing] = colliding_books(Compression::Stored).unwrap();
    let holder = volumes.folder.path("Sample Series 03/v01.cbz");
    fs::create_dir_all(holder.parent().unwrap()).unwrap();
    fs::write(&holder, shared).unwrap();
    volumes.folder.rescan().await;
    for number in 2..=last {
        mark_changed(&volumes.file(number));
    }
    volumes.rename(&[(1, last + 1)]);
    fs::write(volumes.file(1), sharing).unwrap();
    mark_changed(&volumes.file(1));
    let sharing = BookId::split(
        &fingerprint_book(&volumes.file(1)).unwrap(),
        &pages_digest(&volumes.file(1)).unwrap(),
    )
    .unwrap();
    let mut expected = vec![(1, sharing)];
    expected.extend((2..=last).map(|number| (number, volumes.book(number))));
    expected.push((last + 1, volumes.book(1)));

    volumes
        .hold_after_each_of_two_rescans(&expected, &[volumes.book(1)])
        .await;
}

#[tokio::test]
async fn invariant_a_replaced_book_among_more_than_a_batch_still_hands_its_reading_over() {
    let last = LONGER_THAN_A_BATCH;
    let volumes = Volumes::new("rescan-replaced-batches", last, &[1]).await;
    for number in 2..=last {
        mark_changed(&volumes.file(number));
    }
    let new = volumes.write_new(1);
    let mut expected: Vec<_> = (1..=last)
        .map(|number| (number, volumes.book(number)))
        .collect();
    expected[0].1 = new;

    volumes
        .hold_after_each_of_two_rescans(&expected, &[new])
        .await;
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_renumbered_file_read_only_by_a_later_rescan_takes_nothing_and_marks_no_other_book()
 {
    use std::os::unix::fs::PermissionsExt;
    let volumes = Volumes::new("rescan-renumbered-locked", 3, &[2]).await;
    let (second, third) = (volumes.book(2), volumes.book(3));
    fs::remove_file(volumes.file(1)).unwrap();
    volumes.rename(&[(2, 1), (3, 2)]);
    fs::set_permissions(volumes.file(2), fs::Permissions::from_mode(0o000)).unwrap();

    let second_s_content = pages_digest(&volumes.file(1)).unwrap().as_bytes().to_vec();

    volumes.folder.rescan().await;
    let at = |number: u32| PathBuf::from(SERIES_01).join(format!("{}.cbz", volume(number)));
    assert_eq!(
        volumes.files_and_books(),
        [(at(1), second), (at(2), second)]
    );
    volumes.assert_holds(&[(2, second)], &[second]);
    assert_eq!(
        volumes.marked_contents(),
        [(second, second_s_content.clone())]
    );
    fs::set_permissions(volumes.file(2), fs::Permissions::from_mode(0o644)).unwrap();

    volumes
        .hold_after_each_of_two_rescans(&[(1, second), (2, third)], &[second])
        .await;
    assert_eq!(volumes.files_and_books(), [(at(1), second), (at(2), third)]);
    assert_eq!(volumes.marked_contents(), [(second, second_s_content)]);
}

#[tokio::test]
async fn invariant_a_renumbered_book_with_a_copy_in_another_folder_keeps_its_id() {
    let volumes = Volumes::new("rescan-copy-elsewhere", 4, &[1]).await;
    let elsewhere = ScratchFolder::new("rescan-copy-elsewhere-second");
    let copies = elsewhere.path().join("Sample Series 05");
    fs::create_dir_all(&copies).unwrap();
    for number in 1..=4 {
        fs::copy(
            volumes.file(number),
            copies.join(format!("{}.cbz", volume(number))),
        )
        .unwrap();
    }
    volumes
        .folder
        .scanned
        .library
        .add_folder(elsewhere.path().to_path_buf())
        .await
        .unwrap();
    volumes.rename(&[(2, 1), (3, 2), (4, 3)]);

    volumes.folder.rescan().await;

    let listed = volumes.files_and_books();
    let expected: Vec<(PathBuf, BookId)> = [(1, 2), (2, 3), (3, 4)]
        .map(|(file, book)| {
            (
                PathBuf::from(SERIES_01).join(format!("{}.cbz", volume(file))),
                volumes.book(book),
            )
        })
        .into_iter()
        .chain((1..=4).map(|number| {
            (
                PathBuf::from("Sample Series 05").join(format!("{}.cbz", volume(number))),
                volumes.book(number),
            )
        }))
        .collect();
    assert_eq!(listed, expected);
    let started: Vec<BookId> = volumes
        .books
        .iter()
        .copied()
        .filter(|book| volumes.folder.position_of(*book).is_some())
        .collect();
    assert_eq!(started, [volumes.book(1)]);
}

#[tokio::test]
async fn invariant_a_book_moved_in_from_another_folder_takes_nothing_from_the_one_it_replaces() {
    let volumes = Volumes::new("rescan-moved-across", 2, &[1]).await;
    let elsewhere = ScratchFolder::new("rescan-moved-across-second");
    let moved = elsewhere.path().join("Sample Series 05").join("v01.cbz");
    write_book(&moved, 700);
    let book = BookId::local(&fingerprint_book(&moved).unwrap());
    volumes
        .folder
        .scanned
        .library
        .add_folder(elsewhere.path().to_path_buf())
        .await
        .unwrap();
    fs::copy(&moved, volumes.file(1)).unwrap();
    fs::remove_file(&moved).unwrap();
    mark_changed(&volumes.file(1));

    volumes.folder.rescan().await;

    assert_eq!(volumes.folder.position_of(book), None);
    assert!(
        book_bookmarks(&volumes.folder.scanned.connection(), book)
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn removes_a_book_whose_file_is_gone_and_a_series_left_without_books() {
    let folder = Rescanned::new("rescan-deleted").await;
    fs::remove_file(folder.path("Sample Series 02/v01.cbz")).unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            removed: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.scanned.series(), owned(&[(SERIES_01, 2)]));
}

#[tokio::test]
async fn brings_a_book_back_under_its_old_id_when_its_file_returns() {
    let folder = Rescanned::new("rescan-returned").await;
    let before = folder.book_ids_in(SERIES_02);
    let returning_book = *before.first().unwrap();
    folder.set_position(returning_book, 8).await;
    let returning = folder.path("Sample Series 02/v01.cbz");
    fs::remove_file(&returning).unwrap();
    folder.rescan().await;
    write_book(&returning, 3);

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            added: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.book_ids_in(SERIES_02), before);
    assert_eq!(folder.position_of(returning_book), Some(8));
}

#[tokio::test]
async fn keeps_a_book_whose_file_can_no_longer_be_read() {
    let folder = Rescanned::new("rescan-damaged").await;
    let damaged = folder.path("Sample Series 01/v02.cbz");
    fs::write(&damaged, b"not a comic").unwrap();
    mark_changed(&damaged);

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            unreadable_books: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.scanned.books_in(SERIES_01), ["v01", "v02"]);
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn counts_a_new_cbr_and_rar_as_books() {
    let folder = Rescanned::new("rescan-rar").await;
    write_rar_book(
        &folder.path("Sample Series 01/v03.cbr"),
        13,
        RarFormat::RAR5,
    );
    write_rar_book(
        &folder.path("Sample Series 01/v04.rar"),
        14,
        RarFormat::RAR4,
    );

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            added: Some(2),
            ..FileChanges::default()
        })
    );
    assert_eq!(
        folder.scanned.books_in(SERIES_01),
        ["v01", "v02", "v03", "v04"]
    );
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn counts_a_new_cbr_of_a_rar_version_it_cannot_open_as_unreadable() {
    let folder = Rescanned::new("rescan-rar-unknown-version").await;
    fs::write(
        folder.path("Sample Series 01/v03.cbr"),
        UNKNOWN_RAR_SIGNATURE,
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            unreadable_books: Some(1),
            ..FileChanges::default()
        })
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn counts_a_new_book_it_cannot_open_yet_apart_from_damaged_ones() {
    let folder = Rescanned::new("rescan-not-yet").await;
    fs::write(
        folder.path("Sample Series 01/v03.cbr"),
        b"Rar!\x1a\x07\x02\x00",
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            unsupported_books: Some(1),
            ..FileChanges::default()
        })
    );
}

#[tokio::test]
async fn counts_a_new_file_of_a_type_it_reads_holding_an_archive_it_cannot_as_unreadable() {
    let folder = Rescanned::new("rescan-cbz-holding-rar").await;
    fs::write(
        folder.path("Sample Series 01/v03.cbz"),
        UNKNOWN_RAR_SIGNATURE,
    )
    .unwrap();

    let outcome = folder.changes().await;

    assert_eq!(
        outcome,
        rescanned(FileChanges {
            unreadable_books: Some(1),
            ..FileChanges::default()
        })
    );
}

#[cfg(not(feature = "rar"))]
fn skipped_cbr_in_series_01(name: &str) -> SkippedType {
    SkippedType {
        file_type: FileType::try_from("cbr".to_owned()).unwrap(),
        files: Some(1),
        first_locations: vec![Path::new(SERIES_01).join(name).display().to_string()],
    }
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn lists_a_new_file_it_skips_for_a_type_the_app_does_not_read() {
    let folder = Rescanned::new("rescan-skipped").await;
    fs::write(
        folder.path("Sample Series 01/v03.cbr"),
        UNKNOWN_RAR_SIGNATURE,
    )
    .unwrap();

    let (rescan, _) = folder.rescan().await;

    assert_eq!(rescan.skipped_types, [skipped_cbr_in_series_01("v03.cbr")]);
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn lists_a_file_it_skips_for_its_type_again_on_every_rescan() {
    let comics = ScratchFolder::new("rescan-skipped-again");
    write_book(&comics.path().join(SERIES_01).join("v01.cbz"), 1);
    comics.write(&format!("{SERIES_01}/v02.cbr"), UNKNOWN_RAR_SIGNATURE);
    let (scanned, _, _) = Scanned::folder("rescan-skipped-again", comics.path()).await;
    let library = &scanned.library;
    library.rescan_folder(scanned.id).await.unwrap();

    let again = library.rescan_folder(scanned.id).await.unwrap();

    assert_eq!(again.skipped_types, [skipped_cbr_in_series_01("v02.cbr")]);
}

#[tokio::test]
async fn keeps_every_book_of_a_folder_it_cannot_reach_hidden_and_marks_it_unavailable() {
    let folder = Rescanned::new("rescan-unreachable").await;
    let unplugged = folder.comics.path().with_extension("unplugged");
    fs::rename(folder.comics.path(), &unplugged).unwrap();

    let outcome = folder.changes().await;

    fs::rename(&unplugged, folder.comics.path()).unwrap();
    assert_eq!(outcome, RescanOutcome::Unreachable);
    assert_eq!(
        (kept_series(&folder.scanned), folder.scanned.series()),
        (owned(&[(SERIES_01, 2), (SERIES_02, 1)]), Vec::new())
    );
    assert!(!folder.folder().await.is_available);
}

#[tokio::test]
async fn keeps_every_book_of_a_folder_found_empty_hidden_and_marks_it_unavailable() {
    let folder = Rescanned::new("rescan-found-empty").await;
    for series in [SERIES_01, SERIES_02] {
        fs::remove_dir_all(folder.path(series)).unwrap();
    }

    let outcome = folder.changes().await;

    assert_eq!(outcome, RescanOutcome::FoundEmpty);
    assert_eq!(
        (kept_series(&folder.scanned), folder.scanned.series()),
        (owned(&[(SERIES_01, 2), (SERIES_02, 1)]), Vec::new())
    );
    assert!(!folder.folder().await.is_available);
}

#[tokio::test]
async fn removes_the_last_book_gone_from_the_home_folder_since_the_library_lives_there() {
    let folder = Rescanned::new("rescan-home-emptied").await;
    let library = &folder.scanned.library;
    let home = library
        .folders(None)
        .await
        .unwrap()
        .folders
        .first()
        .unwrap()
        .clone();
    let kept_at_home = folder.scanned.home.path().join("v01.cbz");
    write_book(&kept_at_home, 7);
    library.rescan_folder(home.id).await.unwrap();
    fs::remove_file(&kept_at_home).unwrap();

    let rescan = library.rescan_folder(home.id).await.unwrap();

    assert_eq!(
        rescan.outcome,
        rescanned(FileChanges {
            removed: Some(1),
            ..FileChanges::default()
        })
    );
    assert!(
        library
            .folders(None)
            .await
            .unwrap()
            .folders
            .first()
            .unwrap()
            .is_available
    );
}

#[tokio::test]
async fn reads_a_folder_holding_only_files_that_are_not_books_as_found_empty() {
    let folder = Rescanned::new("rescan-only-notes").await;
    for series in [SERIES_01, SERIES_02] {
        fs::remove_dir_all(folder.path(series)).unwrap();
    }
    fs::write(folder.path("notes.txt"), b"").unwrap();

    let outcome = folder.changes().await;

    assert_eq!(outcome, RescanOutcome::FoundEmpty);
}

#[tokio::test]
async fn marks_a_folder_available_again_once_a_rescan_reaches_it() {
    let folder = Rescanned::new("rescan-reachable-again").await;
    let unplugged = folder.comics.path().with_extension("unplugged");
    fs::rename(folder.comics.path(), &unplugged).unwrap();
    folder.rescan().await;
    fs::rename(&unplugged, folder.comics.path()).unwrap();

    let outcome = folder.changes().await;

    assert_eq!(outcome, rescanned(FileChanges::default()));
    assert!(folder.folder().await.is_available);
}

#[tokio::test]
async fn marks_a_folder_available_again_once_it_is_added_again() {
    let folder = Rescanned::new("rescan-added-again").await;
    let unplugged = folder.comics.path().with_extension("unplugged");
    fs::rename(folder.comics.path(), &unplugged).unwrap();
    folder.rescan().await;
    fs::rename(&unplugged, folder.comics.path()).unwrap();

    folder
        .scanned
        .library
        .add_folder(folder.comics.path().to_path_buf())
        .await
        .unwrap();

    assert!(folder.folder().await.is_available);
}

#[tokio::test]
async fn finds_nothing_changed_in_a_folder_that_never_held_books() {
    let comics = ScratchFolder::new("rescan-never-held-books");
    let (scanned, _, _) = Scanned::folder("rescan-never-held-books", comics.path()).await;

    let rescan = scanned.library.rescan_folder(scanned.id).await.unwrap();

    assert_eq!(rescan.outcome, rescanned(FileChanges::default()));
    assert!(
        folder_listed(&scanned.library, &scanned)
            .await
            .unwrap()
            .is_available
    );
}

#[cfg(unix)]
#[tokio::test]
async fn keeps_the_books_under_a_subfolder_it_cannot_read() {
    use std::os::unix::fs::PermissionsExt;
    let folder = Rescanned::new("rescan-locked").await;
    let locked = folder.path(SERIES_02);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();

    let outcome = folder.changes().await;

    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(
        outcome,
        rescanned(FileChanges {
            unreadable_folders: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(
        folder.scanned.series(),
        owned(&[(SERIES_01, 2), (SERIES_02, 1)])
    );
}

#[cfg(unix)]
#[tokio::test]
async fn rescans_rather_than_finds_empty_a_folder_left_with_only_a_subfolder_it_cannot_read() {
    use std::os::unix::fs::PermissionsExt;
    let folder = Rescanned::new("rescan-only-locked").await;
    fs::remove_dir_all(folder.path(SERIES_01)).unwrap();
    let locked = folder.path(SERIES_02);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();

    let outcome = folder.changes().await;

    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(
        outcome,
        rescanned(FileChanges {
            removed: Some(2),
            unreadable_folders: Some(1),
            ..FileChanges::default()
        })
    );
    assert_eq!(folder.scanned.series(), owned(&[(SERIES_02, 1)]));
}

#[tokio::test]
async fn rescans_the_home_folder_and_every_linked_folder_in_the_order_they_were_added() {
    let folder = Rescanned::new("rescan-every-folder").await;
    fs::remove_file(folder.path("Sample Series 02/v01.cbz")).unwrap();
    let listed: Vec<_> = folder
        .scanned
        .library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .map(|folder| folder.id)
        .collect();

    let rescans = folder.scanned.library.rescan_folders().await.unwrap();

    assert_eq!(
        rescans.iter().map(|rescan| rescan.id).collect::<Vec<_>>(),
        listed
    );
    assert_eq!(
        rescans.last().map(|rescan| rescan.outcome.clone()),
        Some(rescanned(FileChanges {
            removed: Some(1),
            ..FileChanges::default()
        }))
    );
}

#[tokio::test]
async fn rescans_the_folders_after_one_removed_while_the_rescan_runs() {
    const HOME_BOOKS: u64 = 40;
    let folder = Rescanned::new("rescan-removed-meanwhile").await;
    let library = &folder.scanned.library;
    let later = ScratchFolder::new("rescan-removed-meanwhile-later");
    write_book(&later.path().join(SERIES_03).join("v01.cbz"), 4);
    write_book(&later.path().join(SERIES_03).join("v02.cbz"), 5);
    library
        .add_folder(later.path().to_path_buf())
        .await
        .unwrap();
    let later_id = library
        .folders(None)
        .await
        .unwrap()
        .folders
        .last()
        .unwrap()
        .id;
    fs::remove_file(later.path().join(SERIES_03).join("v02.cbz")).unwrap();
    for number in 1..=HOME_BOOKS {
        let one_shot = folder.scanned.home.path().join(format!("v{number:02}.cbz"));
        write_book(&one_shot, 10 + number);
    }
    let series_before = folder.scanned.series().len();

    let (rescans, removed) = tokio::join!(library.rescan_folders(), async {
        while folder.scanned.series().len() == series_before {
            tokio::task::yield_now().await;
        }
        library.remove_folder(folder.scanned.id).await
    });

    removed.unwrap();
    let later_rescan = rescans
        .unwrap()
        .into_iter()
        .find(|rescan| rescan.id == later_id)
        .map(|rescan| rescan.outcome);
    assert_eq!(
        later_rescan,
        Some(rescanned(FileChanges {
            removed: Some(1),
            ..FileChanges::default()
        }))
    );
}

#[test]
fn tells_the_interface_what_a_rescan_found_by_kind() {
    let outcomes = [
        rescanned(FileChanges {
            added: Some(1),
            updated: Some(2),
            moved: Some(3),
            removed: Some(4),
            unreadable_books: Some(5),
            unsupported_books: Some(7),
            unreadable_folders: Some(6),
        }),
        RescanOutcome::Unreachable,
        RescanOutcome::FoundEmpty,
    ];

    let sent = outcomes.map(|outcome| serde_json::to_value(outcome).unwrap());

    assert_eq!(
        sent,
        [
            serde_json::json!({
                "kind": "rescanned",
                "added": 1,
                "updated": 2,
                "moved": 3,
                "removed": 4,
                "unreadableBooks": 5,
                "unsupportedBooks": 7,
                "unreadableFolders": 6,
            }),
            serde_json::json!({ "kind": "unreachable" }),
            serde_json::json!({ "kind": "foundEmpty" }),
        ]
    );
}

#[tokio::test]
async fn counts_the_volumes_of_a_series_that_gained_many_books_once_the_rescan_has_finished() {
    let folder = Rescanned::new("rescan-volume-recounts").await;
    volume_recounts::watch(folder.scanned.home.path());
    for number in 101_u32..=260 {
        write_book(
            &folder.path(SERIES_01).join(format!("v{number:03}.cbz")),
            u64::from(number),
        );
    }

    folder.rescan().await;

    assert_eq!(volume_recounts::seen(folder.scanned.home.path()), [162]);
}
