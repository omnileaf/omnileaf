#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests write books with ComicInfo, so the other kinds of book go unused"
)]
mod books;
mod support;

use std::path::Path;

use books::write_book_with;
use omnileaf_engine::{
    AdultContent, AdultTreatment, CreditRole, FoundDetail, FoundSeries, Library, LibraryListing,
    LibrarySearch, SeriesMatch,
};
use support::{FixedClock, ScratchFolder};

const WRITTEN_AND_TAGGED: &str = "<ComicInfo>
    <Writer>Author Harbour</Writer>
    <Penciller>Author Harbour</Penciller>
    <Tags>Sea, Harbour Towns</Tags>
</ComicInfo>";
const TAGGED: &str = "<ComicInfo><Tags>Harbour Towns</Tags></ComicInfo>";
const RATED_18: &str = "<ComicInfo>
    <Writer>Author Harbour</Writer>
    <Tags>Harbour Towns</Tags>
    <AgeRating>R18+</AgeRating>
</ComicInfo>";
const PLAIN: &str = "<ComicInfo></ComicInfo>";

struct Scanned {
    library: Library,
    _comics: ScratchFolder,
    _home: ScratchFolder,
}

impl Scanned {
    async fn with(name: &str, books: &[(&str, &str)]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        for (seed, (book, comic_info)) in (1..).zip(books) {
            write_book_with(&comics.path().join(book), seed, Some(comic_info));
        }
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        Self {
            library,
            _comics: comics,
            _home: home,
        }
    }

    async fn found(&self, text: &str) -> Vec<FoundSeries> {
        let search = LibrarySearch {
            text: text.to_owned(),
            filter: LibraryListing::default().filter,
        };
        self.library
            .search(search, None, FoundDetail::Reasons)
            .await
            .unwrap()
            .series
    }

    async fn matched(&self, text: &str) -> Vec<(String, Vec<SeriesMatch>)> {
        self.found(text)
            .await
            .into_iter()
            .map(|found| (found.series.title, found.matched))
            .collect()
    }
}

fn book(series: &str, file: &str) -> String {
    Path::new(series).join(file).to_string_lossy().into_owned()
}

fn tag(name: &str) -> SeriesMatch {
    SeriesMatch::Tag {
        name: name.to_owned(),
    }
}

fn writer(name: &str) -> SeriesMatch {
    SeriesMatch::Person {
        name: name.to_owned(),
        role: Some(CreditRole::Writer),
    }
}

fn named(title: &str, matched: Vec<SeriesMatch>) -> (String, Vec<SeriesMatch>) {
    (title.to_owned(), matched)
}

#[tokio::test]
async fn names_the_fields_the_words_matched_in_each_series_found() {
    let first = book("Sample Series 01", "v01.cbz");
    let second = book("Harbour Lights", "v01.cbz");
    let third = book("Sample Series 03", "v01.cbz");
    let scanned = Scanned::with(
        "search-matched-fields",
        &[
            (&first, WRITTEN_AND_TAGGED),
            (&second, TAGGED),
            (&third, PLAIN),
        ],
    )
    .await;

    let found = [
        scanned.matched("sea").await,
        scanned.matched("author harbour").await,
        scanned.matched("harbour").await,
        scanned.matched("sample").await,
        scanned.matched("").await,
    ];

    assert_eq!(
        found,
        [
            vec![named("Sample Series 01", vec![tag("Sea")])],
            vec![named("Sample Series 01", vec![writer("Author Harbour")])],
            vec![
                named(
                    "Harbour Lights",
                    vec![SeriesMatch::Title, tag("Harbour Towns")]
                ),
                named(
                    "Sample Series 01",
                    vec![tag("Harbour Towns"), writer("Author Harbour")]
                ),
            ],
            vec![
                named("Sample Series 01", vec![SeriesMatch::Title]),
                named("Sample Series 03", vec![SeriesMatch::Title]),
            ],
            vec![
                named("Harbour Lights", Vec::new()),
                named("Sample Series 01", Vec::new()),
                named("Sample Series 03", Vec::new()),
            ],
        ]
    );
}

#[tokio::test]
async fn never_names_a_tag_or_person_of_a_hidden_series() {
    let shown = book("Sample Series 01", "v01.cbz");
    let hidden = book("Sample Series 02", "v01.cbz");
    let scanned = Scanned::with(
        "search-matched-hidden",
        &[(&shown, TAGGED), (&hidden, RATED_18)],
    )
    .await;
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            counts_age_ratings: true,
        })
        .await
        .unwrap();

    let found = [
        scanned.matched("harbour").await,
        scanned.matched("author harbour").await,
    ];

    assert_eq!(
        found,
        [
            vec![named("Sample Series 01", vec![tag("Harbour Towns")])],
            Vec::new(),
        ]
    );
}

#[tokio::test]
async fn gives_no_reading_place_for_a_series_not_started() {
    let first = book("Sample Series 01", "v01.cbz");
    let scanned = Scanned::with("search-no-place", &[(&first, TAGGED)]).await;

    let places: Vec<_> = scanned
        .found("harbour")
        .await
        .into_iter()
        .map(|found| found.place)
        .collect();

    assert_eq!(places, [None]);
}

#[tokio::test]
async fn names_the_volume_a_found_chapter_is_read_inside() {
    let in_volume = Path::new("Sample Series 04")
        .join("Volume 03")
        .join("Chapter 012 - The Harbour Gate at Night.cbz")
        .to_string_lossy()
        .into_owned();
    let alone = book(
        "Sample Series 02",
        "Chapter 004 - Salt and Harbour Lights.cbz",
    );
    let scanned = Scanned::with(
        "search-chapter-volume",
        &[(&in_volume, PLAIN), (&alone, PLAIN)],
    )
    .await;
    let search = LibrarySearch {
        text: "harbour".to_owned(),
        filter: LibraryListing::default().filter,
    };

    let mut hits: Vec<(String, serde_json::Value)> = scanned
        .library
        .search_chapters(search, None)
        .await
        .unwrap()
        .hits
        .into_iter()
        .map(|hit| (hit.series_title, serde_json::to_value(hit.volume).unwrap()))
        .collect();
    hits.sort_by(|one, other| other.0.cmp(&one.0));

    assert_eq!(
        hits,
        [
            ("Sample Series 04".to_owned(), serde_json::json!(3.0)),
            ("Sample Series 02".to_owned(), serde_json::Value::Null),
        ]
    );
}

#[tokio::test]
async fn names_no_field_or_place_for_a_search_asking_for_titles_alone() {
    let first = book("Sample Series 01", "v01.cbz");
    let scanned = Scanned::with("search-titles-alone", &[(&first, WRITTEN_AND_TAGGED)]).await;
    let search = LibrarySearch {
        text: "sea".to_owned(),
        filter: LibraryListing::default().filter,
    };

    let found: Vec<_> = scanned
        .library
        .search(search, None, FoundDetail::TitlesOnly)
        .await
        .unwrap()
        .series
        .into_iter()
        .map(|found| (found.series.title, found.matched, found.place))
        .collect();

    assert_eq!(found, [("Sample Series 01".to_owned(), Vec::new(), None)]);
}

#[tokio::test]
async fn leaves_a_series_only_its_chapter_s_title_names_out_of_a_search_asking_for_titles_alone() {
    let by_chapter = book("Sample Series 01", "v01.cbz");
    let by_tag = book("Sample Series 02", "v01.cbz");
    let by_title = book("West Harbour Lights", "v01.cbz");
    let scanned = Scanned::with(
        "search-titles-alone-chapter",
        &[
            (
                &by_chapter,
                "<ComicInfo><Title>Harbour Gate at Night</Title></ComicInfo>",
            ),
            (&by_tag, TAGGED),
            (&by_title, PLAIN),
        ],
    )
    .await;

    let mut found = Vec::new();
    for detail in [FoundDetail::Reasons, FoundDetail::TitlesOnly] {
        let page = scanned
            .library
            .search(
                LibrarySearch {
                    text: "harbour".to_owned(),
                    filter: LibraryListing::default().filter,
                },
                None,
                detail,
            )
            .await
            .unwrap();
        found.push(
            page.series
                .into_iter()
                .map(|found| found.series.title)
                .collect::<Vec<_>>(),
        );
    }

    assert_eq!(
        found,
        [
            vec![
                "Sample Series 01",
                "Sample Series 02",
                "West Harbour Lights"
            ],
            vec!["Sample Series 02", "West Harbour Lights"],
        ]
    );
}
