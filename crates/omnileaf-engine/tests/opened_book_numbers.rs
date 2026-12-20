#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests write plain archives, so the other kinds of book go unused"
)]
mod books;
#[expect(
    dead_code,
    reason = "these tests read what the library serves, never the stored rows"
)]
mod scanned;
mod support;

use books::write_book;
use omnileaf_engine::{
    BookId, LibraryListing, OpenedBook, ResourceRouter, SeriesBookListing, SeriesNeighbour,
};
use scanned::Scanned;
use serde_json::{Value, json};
use support::ScratchFolder;

const SERIES: &str = "Sample Series 04";
const BOOKS: &[&str] = &[
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c001.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c002.5.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v03.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v05-06.cbz",
    "Sample Series 04 (2019)/Sample Series 04 c020-022.cbz",
    "Sample Series 04 (2019)/Specials/Sample Series 04 Extras.cbz",
];
const NO_UNDECODABLE: Vec<omnileaf_engine::ProbedFormat> = Vec::new();

struct Shelf {
    scanned: Scanned,
    router: ResourceRouter,
    books: Vec<(String, BookId)>,
    page_counts: Vec<(String, Option<u32>)>,
    _comics: ScratchFolder,
    _cache: ScratchFolder,
}

impl Shelf {
    async fn scan(name: &str) -> Self {
        let comics = ScratchFolder::new(name);
        for (book, seed) in BOOKS.iter().zip(1..) {
            write_book(&comics.path().join(book), seed);
        }
        let (scanned, _, _) = Scanned::folder(name, comics.path()).await;
        let series = scanned
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .into_iter()
            .find(|series| series.title == SERIES)
            .unwrap()
            .id;
        let listed = scanned
            .library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books;
        let page_counts = listed
            .iter()
            .map(|book| (book.title.clone(), book.page_count))
            .collect();
        let books = listed
            .into_iter()
            .map(|book| (book.title, book.id))
            .collect();
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let router = ResourceRouter::open(cache.path()).unwrap();
        Self {
            scanned,
            router,
            books,
            page_counts,
            _comics: comics,
            _cache: cache,
        }
    }

    async fn open(&self, title: &str) -> OpenedBook {
        let (_, id) = self.books.iter().find(|(name, _)| name == title).unwrap();
        self.router
            .open_book(&self.scanned.library, *id, NO_UNDECODABLE)
            .await
            .unwrap()
    }

    fn page_count(&self, title: &str) -> Option<u32> {
        self.page_counts
            .iter()
            .find(|(name, _)| name == title)
            .unwrap()
            .1
    }
}

fn numbered(book: &impl serde::Serialize) -> Value {
    let served = serde_json::to_value(book).unwrap();
    json!([
        served.get("kind").cloned().unwrap_or(Value::Null),
        served.get("numbers").cloned().unwrap_or(Value::Null)
    ])
}

fn neighbour(neighbour: Option<&SeriesNeighbour>) -> Value {
    neighbour.map_or(Value::Null, numbered)
}

fn around(opened: &OpenedBook) -> [Value; 3] {
    [
        neighbour(opened.previous.as_ref()),
        numbered(opened),
        neighbour(opened.next.as_ref()),
    ]
}

#[tokio::test]
async fn names_a_volume_and_the_chapter_and_volume_beside_it() {
    let shelf = Shelf::scan("opened-volume-numbers").await;

    let opened = shelf.open("Sample Series 04 v03").await;

    assert_eq!(
        around(&opened),
        [
            json!(["chapter", {"first": 2.5, "last": 2.5}]),
            json!(["volume", {"first": 3.0, "last": 3.0}]),
            json!(["volume", {"first": 5.0, "last": 6.0}]),
        ]
    );
}

#[tokio::test]
async fn names_a_chapter_and_has_no_book_before_the_first() {
    let shelf = Shelf::scan("opened-chapter-numbers").await;

    let opened = shelf.open("Sample Series 04 c001").await;

    assert_eq!(
        around(&opened),
        [
            Value::Null,
            json!(["chapter", {"first": 1.0, "last": 1.0}]),
            json!(["chapter", {"first": 2.5, "last": 2.5}]),
        ]
    );
}

#[tokio::test]
async fn names_a_special_with_no_number_and_has_no_book_after_the_last() {
    let shelf = Shelf::scan("opened-special-numbers").await;

    let opened = shelf.open("Sample Series 04 Extras").await;

    assert_eq!(
        around(&opened),
        [
            json!(["chapter", {"first": 20.0, "last": 22.0}]),
            json!(["special", null]),
            Value::Null,
        ]
    );
}

#[tokio::test]
async fn names_a_range_of_chapters_before_a_special_with_no_number() {
    let shelf = Shelf::scan("opened-range-numbers").await;

    let opened = shelf.open("Sample Series 04 c020-022").await;

    assert_eq!(
        around(&opened),
        [
            json!(["volume", {"first": 5.0, "last": 6.0}]),
            json!(["chapter", {"first": 20.0, "last": 22.0}]),
            json!(["special", null]),
        ]
    );
}

#[tokio::test]
async fn names_nothing_for_books_found_before_the_library_read_numbers() {
    let shelf = Shelf::scan("opened-unplaced-numbers").await;
    omnileaf_db::rusqlite::Connection::open(shelf.scanned.home.path().join("library.sqlite"))
        .unwrap()
        .execute(
            "UPDATE book SET kind = NULL, first_number = NULL, last_number = NULL,
                number_source = NULL, volume_number = NULL, volume_source = NULL",
            [],
        )
        .unwrap();

    let opened = shelf.open("Sample Series 04 v03").await;

    assert_eq!(
        around(&opened),
        [
            json!([null, null]),
            json!([null, null]),
            json!([null, null])
        ]
    );
}

#[tokio::test]
async fn counts_the_pages_of_the_books_beside_one_before_they_open() {
    let shelf = Shelf::scan("opened-neighbour-page-counts").await;
    let counted = [
        shelf.page_count("Sample Series 04 c002.5"),
        shelf.page_count("Sample Series 04 v05-06"),
    ];

    let opened = shelf.open("Sample Series 04 v03").await;

    assert!(counted.iter().all(Option::is_some));
    assert_eq!(
        [
            opened.previous.unwrap().page_count,
            opened.next.unwrap().page_count
        ],
        counted
    );
}
