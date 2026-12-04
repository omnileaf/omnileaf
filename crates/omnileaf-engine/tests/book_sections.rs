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
    BookNumber, BookSection, LibraryListing, ReadMark, SeriesBook, SeriesBookListing, SeriesId,
};
use scanned::Scanned;
use serde_json::{Value, json};
use support::ScratchFolder;

const SERIES_04: &str = "Sample Series 04";
const SERVED_FIELDS: [&str; 5] = ["title", "kind", "numbers", "volume", "section"];
const SERIES_04_BOOKS: &[&str] = &[
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c001.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c002.5.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v03.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v05-06.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v09.5.cbz",
    "Sample Series 04 (2019)/Sample Series 04 c020-022.cbz",
    "Sample Series 04 (2019)/Specials/Sample Series 04 Extras.cbz",
];

struct Sample {
    scanned: Scanned,
    series: SeriesId,
    _comics: ScratchFolder,
}

impl Sample {
    async fn scan(name: &str, books: &[&str]) -> Self {
        let comics = ScratchFolder::new(name);
        for (book, seed) in books.iter().zip(1..) {
            write_book(&comics.path().join(book), seed);
        }
        let (scanned, _, _) = Scanned::folder(name, comics.path()).await;
        let page = scanned
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let series = page
            .series
            .into_iter()
            .find(|series| series.title == SERIES_04)
            .unwrap()
            .id;
        Self {
            scanned,
            series,
            _comics: comics,
        }
    }

    async fn listed(&self, section: Option<BookSection>) -> Vec<SeriesBook> {
        let listing = SeriesBookListing {
            section,
            ..SeriesBookListing::default()
        };
        self.scanned
            .library
            .series_books(self.series, listing, None)
            .await
            .unwrap()
            .books
    }
}

fn served_numbers(books: &[SeriesBook]) -> Vec<Value> {
    books
        .iter()
        .map(|book| {
            let served = serde_json::to_value(book).unwrap();
            Value::Array(
                SERVED_FIELDS
                    .map(|field| served.get(field).cloned().unwrap())
                    .into(),
            )
        })
        .collect()
}

#[tokio::test]
async fn serves_each_book_with_its_kind_numbers_volume_and_section() {
    let sample = Sample::scan("served-book-numbers", SERIES_04_BOOKS).await;

    let books = sample.listed(None).await;

    assert_eq!(
        served_numbers(&books),
        [
            json!(["Sample Series 04 c001", "chapter", {"first": 1.0, "last": 1.0}, 1.0, "volumes"]),
            json!(["Sample Series 04 c002.5", "chapter", {"first": 2.5, "last": 2.5}, 1.0, "volumes"]),
            json!(["Sample Series 04 v03", "volume", {"first": 3.0, "last": 3.0}, null, "volumes"]),
            json!(["Sample Series 04 v05-06", "volume", {"first": 5.0, "last": 6.0}, null, "volumes"]),
            json!(["Sample Series 04 v09.5", "volume", {"first": 9.5, "last": 9.5}, null, "volumes"]),
            json!(["Sample Series 04 c020-022", "chapter", {"first": 20.0, "last": 22.0}, null, "chapters"]),
            json!(["Sample Series 04 Extras", "special", null, null, "specials"]),
        ]
    );
}

#[tokio::test]
async fn lists_only_the_books_of_the_section_asked_for() {
    let sample = Sample::scan("listed-book-section", SERIES_04_BOOKS).await;

    let chapters = sample.listed(Some(BookSection::Chapters)).await;

    assert_eq!(
        chapters
            .iter()
            .map(|book| (book.title.as_str(), book.position))
            .collect::<Vec<_>>(),
        [("Sample Series 04 c020-022", 6)]
    );
}

#[tokio::test]
async fn sums_up_a_series_by_its_year_sections_and_numbering() {
    let sample = Sample::scan("overview-book-sections", SERIES_04_BOOKS).await;

    let overview = sample
        .scanned
        .library
        .series_overview(sample.series)
        .await
        .unwrap();

    let served = serde_json::to_value(overview).unwrap();
    assert_eq!(
        [
            "year",
            "sections",
            "numbering",
            "missingVolumes",
            "lastVolume"
        ]
        .map(|field| served.get(field).cloned().unwrap()),
        [
            json!(2019),
            json!([
                {"section": "volumes", "bookCount": 5, "readCount": 0},
                {"section": "chapters", "bookCount": 1, "readCount": 0},
                {"section": "specials", "bookCount": 1, "readCount": 0},
            ]),
            json!({
                "volumes": {
                    "ranges": [
                        {"first": 1.0, "last": 1.0},
                        {"first": 3.0, "last": 3.0},
                        {"first": 5.0, "last": 6.0},
                        {"first": 9.5, "last": 9.5},
                    ],
                    "moreRanges": 0,
                },
                "looseChapters": {
                    "ranges": [{"first": 20.0, "last": 22.0}],
                    "moreRanges": 0,
                },
            }),
            json!([
                {"first": 2.0, "last": 2.0},
                {"first": 4.0, "last": 4.0},
                {"first": 7.0, "last": 9.0},
            ]),
            json!(9.5),
        ]
    );
}

#[tokio::test]
async fn counts_the_volumes_and_those_whose_every_book_is_read() {
    let sample = Sample::scan("overview-volumes-read", SERIES_04_BOOKS).await;
    let library = &sample.scanned.library;
    let read = sample
        .listed(None)
        .await
        .into_iter()
        .filter(|book| {
            ["Sample Series 04 c001", "Sample Series 04 v03"].contains(&book.title.as_str())
        })
        .map(|book| book.id)
        .collect();
    library.mark_books(read, ReadMark::Read).await.unwrap();

    let overview = library.series_overview(sample.series).await.unwrap();

    let served = serde_json::to_value(overview).unwrap();
    assert_eq!(
        served.get("volumesRead").cloned().unwrap(),
        json!({"volumes": 5, "read": 1})
    );
}

#[tokio::test]
async fn names_the_series_own_folder_inside_its_linked_folder() {
    let sample = Sample::scan("overview-folder-path", SERIES_04_BOOKS).await;

    let overview = sample
        .scanned
        .library
        .series_overview(sample.series)
        .await
        .unwrap();

    let served = serde_json::to_value(overview).unwrap();
    assert_eq!(
        served.get("folderPath").cloned().unwrap(),
        json!(["Sample Series 04 (2019)"])
    );
}

fn volume(number: f64) -> BookNumber {
    BookNumber::try_from(number).unwrap()
}

#[tokio::test]
async fn lists_only_the_chapters_filed_in_a_volume_with_their_place_in_the_series() {
    let sample = Sample::scan("listed-volume-chapters", SERIES_04_BOOKS).await;
    let listing = SeriesBookListing {
        volume: Some(volume(1.0)),
        ..SeriesBookListing::default()
    };

    let chapters = sample
        .scanned
        .library
        .series_books(sample.series, listing, None)
        .await
        .unwrap()
        .books;

    assert_eq!(
        chapters
            .iter()
            .map(|book| (book.title.as_str(), book.position))
            .collect::<Vec<_>>(),
        [("Sample Series 04 c001", 1), ("Sample Series 04 c002.5", 2)]
    );
}

#[tokio::test]
async fn sums_up_a_volume_by_its_chapters_cover_and_folder() {
    let sample = Sample::scan("volume-overview-served", SERIES_04_BOOKS).await;

    let found = sample
        .scanned
        .library
        .series_volume(sample.series, volume(1.0))
        .await
        .unwrap()
        .unwrap();

    let served = serde_json::to_value(found).unwrap();
    assert_eq!(
        ["volume", "folder", "bookCount", "readCount"]
            .map(|field| served.get(field).cloned().unwrap()),
        [json!(1.0), json!("Volume 01"), json!(2), json!(0)]
    );
    assert!(served.get("cover").is_some_and(|cover| !cover.is_null()));
}

#[tokio::test]
async fn serves_a_volumes_page_count_and_the_chapter_up_next_inside_it() {
    let sample = Sample::scan("volume-pages-and-up-next", SERIES_04_BOOKS).await;
    let library = &sample.scanned.library;
    let first_chapter = sample
        .listed(None)
        .await
        .into_iter()
        .find(|book| book.title == "Sample Series 04 c001")
        .unwrap()
        .id;
    library
        .mark_books(vec![first_chapter], ReadMark::Read)
        .await
        .unwrap();

    let found = library
        .series_volume(sample.series, volume(1.0))
        .await
        .unwrap()
        .unwrap();

    let served = serde_json::to_value(found).unwrap();
    assert_eq!(
        (
            served.get("pageCount").cloned(),
            served.pointer("/upNext/title").cloned()
        ),
        (Some(json!(4)), Some(json!("Sample Series 04 c002.5")))
    );
}

#[tokio::test]
async fn names_no_folder_for_a_volume_whose_chapters_take_it_from_their_file_names() {
    let sample = Sample::scan(
        "volume-from-file-names",
        &["Sample Series 04 (2019)/Sample Series 04 v02 c005.cbz"],
    )
    .await;

    let found = sample
        .scanned
        .library
        .series_volume(sample.series, volume(2.0))
        .await
        .unwrap()
        .unwrap();

    assert_eq!((found.book_count, found.folder), (1, None));
}

#[tokio::test]
async fn finds_no_volume_where_no_chapter_is_filed_in_one() {
    let sample = Sample::scan("volume-absent", SERIES_04_BOOKS).await;

    let found = [volume(3.0), volume(42.0)]
        .map(|number| sample.scanned.library.series_volume(sample.series, number));
    let mut none = Vec::new();
    for lookup in found {
        none.push(lookup.await.unwrap().is_none());
    }

    assert_eq!(none, [true, true]);
}

#[tokio::test]
async fn serves_each_volume_of_chapters_with_its_chapters_read_and_started() {
    let sample = Sample::scan("chapter-volume-counts", SERIES_04_BOOKS).await;
    let library = &sample.scanned.library;
    let first_chapter = sample
        .listed(None)
        .await
        .into_iter()
        .find(|book| book.title == "Sample Series 04 c001")
        .unwrap()
        .id;
    library
        .mark_books(vec![first_chapter], ReadMark::Read)
        .await
        .unwrap();

    let counted = library.series_chapter_volumes(sample.series).await.unwrap();

    assert_eq!(
        serde_json::to_value(counted).unwrap(),
        json!([{"volume": 1.0, "bookCount": 2, "readCount": 1, "startedCount": 1}])
    );
}

#[test]
fn reads_a_book_number_from_its_decimal_value_and_refuses_one_that_cannot_be_held() {
    let numbers: Vec<Option<BookNumber>> = [12.5, 0.0, -1.0, f64::NAN, 5_000_000.0]
        .map(|number| BookNumber::try_from(number).ok())
        .into();

    assert_eq!(
        numbers.iter().map(Option::is_some).collect::<Vec<_>>(),
        [true, true, false, false, false]
    );
}

const FILED_IN_ONE_VOLUME: &[&str] =
    &["Sample Series 04 (2019)/Volume 02/Sample Series 04 c001.cbz"];
const FILED_ACROSS_TWO_VOLUMES: &[&str] = &[
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c001.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c002.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c003.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c004.cbz",
    "Sample Series 04 (2019)/Volume 01/Sample Series 04 c005.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c006.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c007.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c008.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c009.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c010.cbz",
];
const VOLUME_A_FILED_CHAPTER_AND_A_LOOSE_ONE: &[&str] = &[
    "Sample Series 04 (2019)/Sample Series 04 v01.cbz",
    "Sample Series 04 (2019)/Volume 02/Sample Series 04 c003.cbz",
    "Sample Series 04 (2019)/Sample Series 04 c010.cbz",
];
const A_RANGE_BESIDE_SINGLES: &[&str] = &[
    "Sample Series 04 (2019)/Sample Series 04 v01-03.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v04.cbz",
    "Sample Series 04 (2019)/Sample Series 04 v06.cbz",
];

fn count_in(served: &Value, field: &str) -> u64 {
    served.get(field).and_then(Value::as_u64).unwrap()
}

fn books_in_section(overview: &Value, section: &str) -> u64 {
    overview["sections"]
        .as_array()
        .unwrap()
        .iter()
        .find(|counted| counted["section"] == section)
        .map_or(0, |counted| count_in(counted, "bookCount"))
}

#[tokio::test]
async fn counts_a_series_by_volumes_and_chapters_in_the_library_as_its_page_does() {
    let cases: [(&str, &[&str], u64, u64); 5] = [
        ("one chapter filed in a volume", FILED_IN_ONE_VOLUME, 1, 0),
        (
            "ten chapters across two volumes",
            FILED_ACROSS_TWO_VOLUMES,
            2,
            0,
        ),
        (
            "a volume, a filed chapter and a loose one",
            VOLUME_A_FILED_CHAPTER_AND_A_LOOSE_ONE,
            2,
            1,
        ),
        (
            "a range beside single volumes",
            A_RANGE_BESIDE_SINGLES,
            5,
            0,
        ),
        ("volumes, chapters and a special", SERIES_04_BOOKS, 5, 1),
    ];
    for (name, books, volumes, chapters) in cases {
        let sample =
            Sample::scan(&format!("library-counts-{}", name.replace(' ', "-")), books).await;
        let library = &sample.scanned.library;
        let listed = library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .into_iter()
            .find(|series| series.id == sample.series)
            .unwrap();
        let listed = serde_json::to_value(listed).unwrap();
        let page =
            serde_json::to_value(library.series_overview(sample.series).await.unwrap()).unwrap();

        assert_eq!(
            (
                name,
                (
                    count_in(&listed, "volumeCount"),
                    count_in(&listed, "chapterCount")
                ),
                (
                    page["volumesRead"]["volumes"].as_u64().unwrap_or(0),
                    books_in_section(&page, "chapters")
                )
            ),
            (name, (volumes, chapters), (volumes, chapters))
        );
    }
}
