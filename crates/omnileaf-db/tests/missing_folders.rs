#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;

use std::path::PathBuf;

use omnileaf_db::{
    Database,
    catalog::{
        BookDetails, BookFile, BookListing, NewRoot, NewSeries, PageRequest, PageSize, RootId,
        RootKind, RootLocator, ScannedBook, SearchText, SeriesFilter, SeriesListing, SeriesOrder,
        SeriesSearch, SeriesSection, SeriesSort, add_root, hidden_series_count, library_root,
        mark_root_available, mark_root_unavailable, missing_root_of_book, missing_root_of_series,
        record_scanned_books, search_chapters, section_series_ids, series_books, series_count,
        series_overview, series_page, show_root_while_missing, up_next,
    },
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry, SeriesId};
use support::{ScratchFolder, library_config};

const ADDED_AT_MS: i64 = 1_780_000_000_000;
const MISSING_SINCE_MS: i64 = 1_790_000_000_000;
const A_TO_Z: SeriesListing = SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title));

struct Shelf {
    database: Database,
    comics: RootId,
    manga: RootId,
    _folder: ScratchFolder,
}

impl Shelf {
    async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let comics = add(&database, "/media/Comics").await;
        let manga = add(&database, "/media/Manga").await;
        let shelf = Self {
            database,
            comics,
            manga,
            _folder: folder,
        };
        shelf.shelve(comics, "Harbour Gate", 1).await;
        shelf.shelve(comics, "Lantern Market", 2).await;
        shelf.shelve(manga, "Lantern Market", 3).await;
        shelf.shelve(manga, "Sea Stories", 4).await;
        shelf
    }

    async fn shelve(&self, root: RootId, series: &str, number: u32) {
        let scanned = ScannedBook {
            series: NewSeries::local(series, ADDED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
            title: format!("Volume {number:02}"),
            added_at_ms: ADDED_AT_MS,
            page_count: 1,
            details: Some(BookDetails::default()),
            file: BookFile {
                root,
                location: format!("{series}/Volume {number:02}.cbz").into(),
                size_bytes: 100,
                modified_at_ms: ADDED_AT_MS,
            },
            numbering: None,
            name_language: None,
        };
        self.database
            .write(move |transaction| record_scanned_books(transaction, &[scanned]))
            .await
            .unwrap();
    }

    async fn go_missing(&self, root: RootId) {
        self.database
            .write(move |transaction| mark_root_unavailable(transaction, root, MISSING_SINCE_MS))
            .await
            .unwrap();
    }

    async fn come_back(&self, root: RootId) {
        self.database
            .write(move |transaction| mark_root_available(transaction, root))
            .await
            .unwrap();
    }

    async fn show_anyway(&self, root: RootId, is_shown: bool) {
        self.database
            .write(move |transaction| show_root_while_missing(transaction, root, is_shown))
            .await
            .unwrap();
    }

    async fn listed(&self) -> Vec<String> {
        let request = first_page();
        let page = self
            .database
            .read(move |connection| series_page(connection, &A_TO_Z, &request))
            .await
            .unwrap();
        page.items.into_iter().map(|series| series.title).collect()
    }

    async fn connections(&self) -> Vec<(String, bool)> {
        let request = first_page();
        let page = self
            .database
            .read(move |connection| series_page(connection, &A_TO_Z, &request))
            .await
            .unwrap();
        page.items
            .into_iter()
            .map(|series| (series.title, series.is_connected))
            .collect()
    }

    async fn ids(&self) -> Vec<SeriesId> {
        let mut ids = self
            .database
            .read(|connection| {
                section_series_ids(connection, &SeriesSection::All, &SeriesFilter::NONE)
            })
            .await
            .unwrap();
        ids.sort_unstable();
        ids
    }

    async fn connected_rows(&self) -> Vec<SeriesId> {
        let mut rows: Vec<SeriesId> = self
            .connections()
            .await
            .into_iter()
            .filter(|(_, is_connected)| *is_connected)
            .map(|(title, _)| series_id(&title))
            .collect();
        rows.sort_unstable();
        rows
    }

    async fn book_connections(&self, series: &str) -> Vec<(String, bool)> {
        let series = series_id(series);
        let request = first_page();
        let page = self
            .database
            .read(move |connection| {
                series_books(connection, series, BookListing::IN_ORDER, &request)
            })
            .await
            .unwrap();
        page.items
            .into_iter()
            .map(|book| (book.title, book.is_connected))
            .collect()
    }

    async fn up_next_connection(&self, series: &str) -> (String, bool) {
        let series = series_id(series);
        let book = self
            .database
            .read(move |connection| up_next(connection, series))
            .await
            .unwrap()
            .unwrap();
        (book.title, book.is_connected)
    }

    async fn chapter_hit_connections(&self, text: &str) -> Vec<(String, bool)> {
        let search = SeriesSearch {
            text: SearchText::parse(text).unwrap().unwrap(),
            filter: SeriesFilter::NONE,
        };
        let request = first_page();
        let page = self
            .database
            .read(move |connection| search_chapters(connection, &search, &request))
            .await
            .unwrap();
        page.items
            .into_iter()
            .map(|hit| (hit.title, hit.is_connected))
            .collect()
    }

    async fn books_not_connected(&self, series: &str) -> u32 {
        let series = series_id(series);
        self.database
            .read(move |connection| series_overview(connection, series))
            .await
            .unwrap()
            .unwrap()
            .books_not_connected
    }

    async fn missing_root_of_series(&self, series: &str) -> Option<RootId> {
        let series = series_id(series);
        self.database
            .read(move |connection| missing_root_of_series(connection, series))
            .await
            .unwrap()
            .map(|root| root.id)
    }

    async fn missing_root_of_first_book(&self, series: &str) -> Option<RootId> {
        let series = series_id(series);
        let request = first_page();
        self.database
            .read(move |connection| {
                let books = series_books(connection, series, BookListing::IN_ORDER, &request)?;
                missing_root_of_book(connection, books.items.first().unwrap().id)
            })
            .await
            .unwrap()
            .map(|root| root.id)
    }

    async fn hidden(&self, root: Option<RootId>) -> u32 {
        self.database
            .read(move |connection| hidden_series_count(connection, root))
            .await
            .unwrap()
    }
}

fn first_page() -> PageRequest {
    PageRequest {
        after: None,
        size: PageSize::try_from(50).unwrap(),
    }
}

fn series_id(title: &str) -> SeriesId {
    NewSeries::local(title, ADDED_AT_MS).unwrap().id()
}

async fn add(database: &Database, path: &str) -> RootId {
    let root = NewRoot {
        kind: RootKind::Linked,
        locator: RootLocator::Path(PathBuf::from(path)),
        added_at_ms: ADDED_AT_MS,
    };
    database
        .write(move |transaction| add_root(transaction, &root))
        .await
        .unwrap()
}

#[tokio::test]
async fn hides_each_series_whose_every_book_is_in_a_missing_folder() {
    let shelf = Shelf::open("missing-hides").await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(shelf.listed().await, ["Lantern Market", "Sea Stories"]);
    let counted = shelf
        .database
        .read(|connection| series_count(connection, &A_TO_Z.filter))
        .await
        .unwrap();
    assert_eq!(counted, 2);
}

#[tokio::test]
async fn counts_the_series_a_missing_folder_hides_and_every_one_hidden() {
    let shelf = Shelf::open("missing-counts").await;

    shelf.go_missing(shelf.comics).await;
    shelf.go_missing(shelf.manga).await;

    assert_eq!(
        [
            shelf.hidden(Some(shelf.comics)).await,
            shelf.hidden(Some(shelf.manga)).await,
            shelf.hidden(None).await,
        ],
        [2, 2, 3]
    );
}

#[tokio::test]
async fn shows_the_series_of_a_missing_folder_once_asked() {
    let shelf = Shelf::open("missing-shown").await;
    shelf.go_missing(shelf.comics).await;

    shelf.show_anyway(shelf.comics, true).await;

    assert_eq!(
        (shelf.listed().await, shelf.hidden(None).await),
        (
            vec![
                "Harbour Gate".to_owned(),
                "Lantern Market".to_owned(),
                "Sea Stories".to_owned()
            ],
            0
        )
    );
    let root = shelf
        .database
        .read({
            let comics = shelf.comics;
            move |connection| library_root(connection, comics)
        })
        .await
        .unwrap();
    assert!(root.shows_while_missing);
}

#[tokio::test]
async fn hides_them_again_when_the_folder_comes_back_and_goes_missing_once_more() {
    let shelf = Shelf::open("missing-again").await;
    shelf.go_missing(shelf.comics).await;
    shelf.show_anyway(shelf.comics, true).await;

    shelf.come_back(shelf.comics).await;
    let back = shelf.listed().await;
    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        (back.len(), shelf.listed().await),
        (
            3,
            vec!["Lantern Market".to_owned(), "Sea Stories".to_owned()]
        )
    );
}

fn ids_of<const N: usize>(titles: [&str; N]) -> [SeriesId; N] {
    let mut ids = titles.map(series_id);
    ids.sort_unstable();
    ids
}

#[tokio::test]
async fn leaves_out_the_ids_of_series_not_connected_whether_hidden_or_shown() {
    let shelf = Shelf::open("missing-ids").await;
    let while_there = shelf.ids().await;

    shelf.go_missing(shelf.comics).await;
    let while_hidden = shelf.ids().await;
    shelf.show_anyway(shelf.comics, true).await;
    let while_shown = shelf.ids().await;

    assert_eq!(
        while_there,
        ids_of(["Harbour Gate", "Lantern Market", "Sea Stories"])
    );
    assert_eq!(while_hidden, ids_of(["Lantern Market", "Sea Stories"]));
    assert_eq!(while_shown, ids_of(["Lantern Market", "Sea Stories"]));
}

#[tokio::test]
async fn gives_the_ids_of_the_connected_rows_whichever_folders_are_missing_or_shown() {
    let shelf = Shelf::open("missing-ids-rows").await;
    let mut read = vec![(shelf.ids().await, shelf.connected_rows().await)];

    shelf.go_missing(shelf.comics).await;
    read.push((shelf.ids().await, shelf.connected_rows().await));
    shelf.show_anyway(shelf.comics, true).await;
    read.push((shelf.ids().await, shelf.connected_rows().await));
    shelf.go_missing(shelf.manga).await;
    read.push((shelf.ids().await, shelf.connected_rows().await));
    shelf.show_anyway(shelf.manga, true).await;
    read.push((shelf.ids().await, shelf.connected_rows().await));

    for (ids, rows) in &read {
        assert_eq!(ids, rows);
    }
    let counts: Vec<usize> = read.iter().map(|(ids, _)| ids.len()).collect();
    assert_eq!(counts, [3, 2, 2, 0, 0]);
}

#[tokio::test]
async fn keeps_the_id_of_a_series_whose_book_has_a_file_still_there() {
    let shelf = Shelf::open("missing-ids-two-folders").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;
    shelf.go_missing(shelf.comics).await;

    shelf.show_anyway(shelf.comics, true).await;

    assert_eq!(
        shelf.ids().await,
        ids_of(["Harbour Gate", "Lantern Market", "Sea Stories"])
    );
}

fn connection(title: &str, is_connected: bool) -> (String, bool) {
    (title.to_owned(), is_connected)
}

#[tokio::test]
async fn lists_every_series_as_connected_while_every_folder_is_there() {
    let shelf = Shelf::open("connected-all").await;

    assert_eq!(
        shelf.connections().await,
        [
            connection("Harbour Gate", true),
            connection("Lantern Market", true),
            connection("Sea Stories", true),
        ]
    );
}

#[tokio::test]
async fn lists_the_series_of_a_missing_folder_shown_anyway_as_not_connected() {
    let shelf = Shelf::open("connected-shown").await;
    shelf.go_missing(shelf.comics).await;

    shelf.show_anyway(shelf.comics, true).await;

    assert_eq!(
        shelf.connections().await,
        [
            connection("Harbour Gate", false),
            connection("Lantern Market", true),
            connection("Sea Stories", true),
        ]
    );
}

#[tokio::test]
async fn lists_a_series_split_across_two_missing_folders_as_not_connected() {
    let shelf = Shelf::open("connected-both-missing").await;
    shelf.go_missing(shelf.comics).await;
    shelf.go_missing(shelf.manga).await;

    shelf.show_anyway(shelf.comics, true).await;
    shelf.show_anyway(shelf.manga, true).await;

    assert_eq!(
        shelf.connections().await,
        [
            connection("Harbour Gate", false),
            connection("Lantern Market", false),
            connection("Sea Stories", false),
        ]
    );
}

#[tokio::test]
async fn lists_a_series_as_connected_again_when_its_folder_comes_back() {
    let shelf = Shelf::open("connected-back").await;
    shelf.go_missing(shelf.comics).await;
    shelf.show_anyway(shelf.comics, true).await;

    shelf.come_back(shelf.comics).await;

    assert_eq!(
        shelf.connections().await,
        [
            connection("Harbour Gate", true),
            connection("Lantern Market", true),
            connection("Sea Stories", true),
        ]
    );
}

#[tokio::test]
async fn leaves_the_series_of_a_hidden_missing_folder_out_of_the_listing() {
    let shelf = Shelf::open("connected-hidden").await;
    shelf.go_missing(shelf.comics).await;
    shelf.show_anyway(shelf.comics, true).await;

    shelf.show_anyway(shelf.comics, false).await;

    assert_eq!(
        shelf.connections().await,
        [
            connection("Lantern Market", true),
            connection("Sea Stories", true),
        ]
    );
}

#[tokio::test]
async fn lists_every_book_as_connected_while_every_folder_is_there() {
    let shelf = Shelf::open("book-connected-all").await;

    assert_eq!(
        shelf.book_connections("Lantern Market").await,
        [connection("Volume 02", true), connection("Volume 03", true)]
    );
}

#[tokio::test]
async fn marks_a_book_whose_every_file_is_in_a_missing_folder() {
    let shelf = Shelf::open("book-in-missing-folder").await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.book_connections("Lantern Market").await,
        [
            connection("Volume 02", false),
            connection("Volume 03", true)
        ]
    );
}

#[tokio::test]
async fn keeps_a_book_connected_while_another_of_its_files_is_in_a_folder_still_there() {
    let shelf = Shelf::open("book-in-two-folders").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.book_connections("Harbour Gate").await,
        [connection("Volume 01", true)]
    );
}

#[tokio::test]
async fn marks_the_book_up_next_whose_every_file_is_in_a_missing_folder() {
    let shelf = Shelf::open("book-up-next-in-missing-folder").await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.up_next_connection("Harbour Gate").await,
        connection("Volume 01", false)
    );
}

#[tokio::test]
async fn counts_no_book_not_connected_while_every_folder_is_there() {
    let shelf = Shelf::open("books-not-connected-none").await;

    assert_eq!(shelf.books_not_connected("Lantern Market").await, 0);
}

#[tokio::test]
async fn counts_the_books_of_each_series_whose_every_file_is_in_a_missing_folder() {
    let shelf = Shelf::open("books-not-connected-counted").await;
    shelf.shelve(shelf.comics, "Lantern Market", 5).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        [
            shelf.books_not_connected("Harbour Gate").await,
            shelf.books_not_connected("Lantern Market").await,
            shelf.books_not_connected("Sea Stories").await,
        ],
        [1, 2, 0]
    );
}

#[tokio::test]
async fn leaves_a_book_with_a_file_still_there_out_of_the_books_not_connected() {
    let shelf = Shelf::open("books-not-connected-two-folders").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(shelf.books_not_connected("Harbour Gate").await, 0);
}

#[tokio::test]
async fn finds_every_chapter_connected_while_every_folder_is_there() {
    let shelf = Shelf::open("chapter-hits-connected-all").await;

    assert_eq!(
        shelf.chapter_hit_connections("volume").await,
        [
            connection("Volume 01", true),
            connection("Volume 02", true),
            connection("Volume 03", true),
            connection("Volume 04", true),
        ]
    );
}

#[tokio::test]
async fn marks_a_chapter_found_whose_book_is_only_in_a_missing_folder() {
    let shelf = Shelf::open("chapter-hits-in-missing-folder").await;
    shelf.go_missing(shelf.comics).await;

    shelf.show_anyway(shelf.comics, true).await;

    assert_eq!(
        shelf.chapter_hit_connections("volume").await,
        [
            connection("Volume 01", false),
            connection("Volume 02", false),
            connection("Volume 03", true),
            connection("Volume 04", true),
        ]
    );
}

#[tokio::test]
async fn keeps_a_chapter_found_connected_while_another_of_its_files_is_in_a_folder_still_there() {
    let shelf = Shelf::open("chapter-hits-in-two-folders").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.chapter_hit_connections("volume 01").await,
        [connection("Volume 01", true)]
    );
}

#[tokio::test]
async fn finds_no_missing_folder_for_a_series_while_every_folder_is_there() {
    let shelf = Shelf::open("missing-root-of-series-none").await;

    assert_eq!(shelf.missing_root_of_series("Lantern Market").await, None);
}

#[tokio::test]
async fn finds_no_missing_folder_for_a_series_in_a_folder_still_there() {
    let shelf = Shelf::open("missing-root-of-series-connected").await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(shelf.missing_root_of_series("Sea Stories").await, None);
}

#[tokio::test]
async fn finds_the_missing_folder_holding_the_most_books_of_a_series() {
    let shelf = Shelf::open("missing-root-of-series-most").await;
    shelf.shelve(shelf.manga, "Lantern Market", 5).await;
    shelf.go_missing(shelf.comics).await;

    shelf.go_missing(shelf.manga).await;

    assert_eq!(
        shelf.missing_root_of_series("Lantern Market").await,
        Some(shelf.manga)
    );
}

#[tokio::test]
async fn finds_the_first_folder_added_when_two_missing_folders_hold_as_many_books_of_a_series() {
    let shelf = Shelf::open("missing-root-of-series-tie").await;
    shelf.go_missing(shelf.manga).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.missing_root_of_series("Lantern Market").await,
        Some(shelf.comics)
    );
}

#[tokio::test]
async fn finds_the_missing_folder_of_the_books_away_from_a_series_partly_there() {
    let shelf = Shelf::open("missing-root-of-series-partly").await;
    shelf.shelve(shelf.manga, "Lantern Market", 5).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.missing_root_of_series("Lantern Market").await,
        Some(shelf.comics)
    );
}

#[tokio::test]
async fn finds_no_missing_folder_for_a_series_whose_book_has_a_file_still_there() {
    let shelf = Shelf::open("missing-root-of-series-two-folders").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(shelf.missing_root_of_series("Harbour Gate").await, None);
}

#[tokio::test]
async fn finds_no_missing_folder_for_a_book_with_a_file_still_there() {
    let shelf = Shelf::open("missing-root-of-book-connected").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(shelf.missing_root_of_first_book("Harbour Gate").await, None);
}

#[tokio::test]
async fn finds_the_first_missing_folder_added_holding_a_book() {
    let shelf = Shelf::open("missing-root-of-book-first").await;
    shelf.shelve(shelf.manga, "Harbour Gate", 1).await;
    shelf.go_missing(shelf.manga).await;

    shelf.go_missing(shelf.comics).await;

    assert_eq!(
        shelf.missing_root_of_first_book("Harbour Gate").await,
        Some(shelf.comics)
    );
}
