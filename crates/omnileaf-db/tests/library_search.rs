#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod library_seed;
mod support;

use library_seed::{SeriesSeed, fingerprint, seed_library};
use omnileaf_db::{
    Database,
    adult_content::AdultHiding,
    catalog::{
        Cursor, Inclusion, MatchedField, PageRequest, PageSize, PersonRole, SearchText,
        SeriesFilter, SeriesFindings, SeriesSearch, closest_title_words, in_one_read, search_count,
        search_findings, search_page,
    },
    store::{Clock, SeriesEdits, Store},
};
use omnileaf_sync_proto::{BookId, SeriesId};
use support::{ScratchFolder, library_config};

const VOLUME_ONE: &str = "Volume 01";
const NO_BOOKS: &[&str] = &[];
const WHOLE_LIBRARY: u16 = 50;

const SHELF: [SeriesSeed<'static>; 7] = [
    SeriesSeed::named("Market Lanterns"),
    SeriesSeed::named("Harbour Gate"),
    SeriesSeed::named("Lantern Market"),
    SeriesSeed::named("Écho du Port"),
    SeriesSeed::named("100% Sample"),
    SeriesSeed::named("Sample_Series"),
    SeriesSeed {
        book_titles: NO_BOOKS,
        ..SeriesSeed::named("Lantern Market Annex")
    },
];

struct StoppedClock;

impl Clock for StoppedClock {
    fn now_unix_ms(&self) -> u64 {
        0
    }
}

struct Library {
    store: Store,
    folder: ScratchFolder,
}

impl Library {
    async fn with(name: &str, series: &[SeriesSeed<'_>]) -> Self {
        let folder = ScratchFolder::new(name);
        let store = Store::new(
            Database::open(&library_config(&folder)).unwrap(),
            StoppedClock,
        );
        seed_library(store.database(), series).await;
        Self { store, folder }
    }

    async fn finding(&self, text: &str) -> Vec<String> {
        self.pages(&search(text, SeriesFilter::NONE), WHOLE_LIBRARY)
            .await
            .concat()
    }

    async fn pages(&self, search: &SeriesSearch, size: u16) -> Vec<Vec<String>> {
        let mut pages = Vec::new();
        let mut after: Option<Cursor> = None;
        loop {
            let request = PageRequest {
                after,
                size: PageSize::try_from(size).unwrap(),
            };
            let search = search.clone();
            let page = self
                .store
                .database()
                .read(move |connection| search_page(connection, &search, &request))
                .await
                .unwrap();
            pages.push(page.items.into_iter().map(|series| series.title).collect());
            let Some(next) = page.next else {
                return pages;
            };
            after = Some(next.to_string().parse().unwrap());
        }
    }

    async fn findings(&self, text: &str) -> Vec<(String, SeriesFindings)> {
        let search = search(text, SeriesFilter::NONE);
        let request = PageRequest {
            after: None,
            size: PageSize::try_from(WHOLE_LIBRARY).unwrap(),
        };
        self.store
            .database()
            .read(move |connection| {
                let page = search_page(connection, &search, &request)?;
                let findings = search_findings(connection, Some(&search.text), &page.items)?;
                Ok(page
                    .items
                    .into_iter()
                    .map(|series| series.title)
                    .zip(findings)
                    .collect())
            })
            .await
            .unwrap()
    }

    async fn matched(&self, text: &str) -> Vec<(String, Vec<MatchedField>)> {
        self.findings(text)
            .await
            .into_iter()
            .map(|(title, findings)| (title, findings.matched))
            .collect()
    }

    async fn count(&self, search: SeriesSearch) -> u32 {
        self.store
            .database()
            .read(move |connection| search_count(connection, &search))
            .await
            .unwrap()
    }

    async fn run(&self, sql: &'static str, params: Vec<String>) {
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(sql, rusqlite::params_from_iter(params))?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn credit(&self, series: &str, role: &'static str, name: &str) {
        self.run(
            "INSERT OR IGNORE INTO book_details (book_id)
            SELECT book.id FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.title = ?1",
            vec![series.to_owned()],
        )
        .await;
        if role == "tag" {
            self.run(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', ?2 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.title = ?1",
                vec![series.to_owned(), name.to_owned()],
            )
            .await;
        } else {
            self.run(
                "INSERT INTO book_person (book_id, role, name)
                SELECT book.id, ?3, ?2 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.title = ?1",
                vec![series.to_owned(), name.to_owned(), role.to_owned()],
            )
            .await;
        }
    }

    /// Gives the book of that file name the title its file's own details name.
    async fn title_chapter(&self, series: &str, book: &str, title: &str) {
        self.run(
            "INSERT INTO book_details (book_id, title)
            SELECT book.id, ?3 FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.title = ?1 AND book.title = ?2
            ON CONFLICT (book_id) DO UPDATE SET title = excluded.title",
            vec![series.to_owned(), book.to_owned(), title.to_owned()],
        )
        .await;
    }

    async fn set_file_tags(&self, series: SeriesId, tags: Option<Vec<String>>) {
        self.store
            .write(move |writer| {
                writer.edit_series(
                    series,
                    SeriesEdits {
                        tags,
                        ..SeriesEdits::default()
                    },
                )
            })
            .await
            .unwrap();
    }

    async fn mark_read(&self, series: &'static str) {
        let book = BookId::local(&fingerprint(series, VOLUME_ONE));
        self.store
            .write(move |writer| writer.set_read(book, true))
            .await
            .unwrap();
    }
}

fn search(text: &str, filter: SeriesFilter) -> SeriesSearch {
    SeriesSearch {
        text: SearchText::parse(text).unwrap().unwrap(),
        filter,
    }
}

const fn finished(inclusion: Inclusion) -> SeriesFilter {
    SeriesFilter::NONE.with_finished(inclusion)
}

#[tokio::test]
async fn finds_the_series_holding_every_word_in_title_order() {
    let library = Library::with("every-word", &SHELF).await;

    let found = library.finding("market lantern").await;

    assert_eq!(found, ["Lantern Market", "Market Lanterns"]);
}

#[tokio::test]
async fn finds_a_word_whatever_its_letter_case() {
    let library = Library::with("letter-case", &SHELF).await;

    let found = [
        library.finding("HARBOUR").await,
        library.finding("écho").await,
    ];

    assert_eq!(found, [["Harbour Gate"], ["Écho du Port"]]);
}

#[tokio::test]
async fn finds_a_few_characters_anywhere_in_a_title() {
    let library = Library::with("few-characters", &SHELF).await;

    let found = library.finding("GA").await;

    assert_eq!(found, ["Harbour Gate"]);
}

#[tokio::test]
async fn finds_a_few_characters_whatever_their_letter_case_beyond_ascii() {
    let library = Library::with("few-characters-letter-case", &SHELF).await;

    let found = [library.finding("éc").await, library.finding("ÉC").await];

    assert_eq!(found, [["Écho du Port"], ["Écho du Port"]]);
}

const FOLDED_SHELF: [SeriesSeed<'static>; 3] = [
    SeriesSeed::named("ΟΔΟΣ"),
    SeriesSeed::named("Straße"),
    SeriesSeed::named("Cafe\u{301} Noir"),
];

#[tokio::test]
async fn finds_a_few_characters_by_their_full_case_folding_and_composed_form() {
    let library = Library::with("few-characters-folded", &FOLDED_SHELF).await;

    let found = [
        library.finding("ος").await,
        library.finding("SS").await,
        library.finding("\u{e9}").await,
    ];

    assert_eq!(found, [["ΟΔΟΣ"], ["Straße"], ["Cafe\u{301} Noir"]]);
}

#[tokio::test]
async fn finds_wildcard_characters_only_where_a_title_holds_them() {
    let library = Library::with("wildcards", &SHELF).await;

    let found = [
        library.finding("%").await,
        library.finding("_").await,
        library.finding("0% s").await,
    ];

    assert_eq!(
        found,
        [
            vec!["100% Sample"],
            vec!["Sample_Series"],
            vec!["100% Sample"]
        ]
    );
}

#[tokio::test]
async fn finds_nothing_in_a_series_without_books() {
    let library = Library::with("no-books", &SHELF).await;

    let found = library.finding("annex").await;

    assert!(found.is_empty());
}

#[tokio::test]
async fn finds_only_the_series_the_filter_lets_through() {
    let library = Library::with("filtered", &SHELF).await;
    library.mark_read("Lantern Market").await;

    let found = [
        library
            .pages(&search("lantern", finished(Inclusion::Only)), WHOLE_LIBRARY)
            .await
            .concat(),
        library
            .pages(&search("lantern", finished(Inclusion::Hide)), WHOLE_LIBRARY)
            .await
            .concat(),
    ];

    assert_eq!(found, [["Lantern Market"], ["Market Lanterns"]]);
}

#[tokio::test]
async fn pages_through_what_a_search_finds_in_title_order() {
    let library = Library::with("search-pages", &SHELF).await;

    let pages = [
        library.pages(&search("a", SeriesFilter::NONE), 2).await,
        library.pages(&search("ar", SeriesFilter::NONE), 1).await,
    ];

    assert_eq!(
        pages,
        [
            vec![
                vec!["100% Sample", "Harbour Gate"],
                vec!["Lantern Market", "Market Lanterns"],
                vec!["Sample_Series"],
            ],
            vec![
                vec!["Harbour Gate"],
                vec!["Lantern Market"],
                vec!["Market Lanterns"],
            ],
        ]
    );
}

#[tokio::test]
async fn counts_what_a_search_finds_through_its_filter() {
    let library = Library::with("search-count", &SHELF).await;
    library.mark_read("Lantern Market").await;

    let counts = [
        library.count(search("lantern", SeriesFilter::NONE)).await,
        library
            .count(search("lantern", finished(Inclusion::Hide)))
            .await,
        library.count(search("ar", SeriesFilter::NONE)).await,
        library.count(search("ar", finished(Inclusion::Only))).await,
    ];

    assert_eq!(counts, [2, 1, 3, 1]);
}

#[tokio::test]
async fn finds_the_series_whose_books_name_a_person_or_a_tag_holding_every_word() {
    let library = Library::with("people-and-tags", &SHELF).await;
    library
        .credit("Harbour Gate", "writer", "Aiko Tanaka")
        .await;
    library.credit("Market Lanterns", "tag", "slow burn").await;
    library.credit("Écho du Port", "tag", "Aiko fans").await;

    let found = [
        library.finding("tanaka").await,
        library.finding("aiko tan").await,
        library.finding("aiko").await,
        library.finding("SLOW burn").await,
        library.finding("tanaka burn").await,
    ];

    assert_eq!(
        found,
        [
            vec!["Harbour Gate"],
            vec!["Harbour Gate"],
            vec!["Écho du Port", "Harbour Gate"],
            vec!["Market Lanterns"],
            Vec::<&str>::new(),
        ]
    );
}

#[tokio::test]
async fn finds_a_series_once_whatever_many_ways_its_title_people_and_tags_match() {
    let library = Library::with("people-once", &SHELF).await;
    library
        .credit("Harbour Gate", "writer", "Harbour Master")
        .await;
    library.credit("Harbour Gate", "tag", "harbour tales").await;
    library
        .credit("Lantern Market", "writer", "Harbour Master")
        .await;

    let found = library.finding("harbour").await;
    let counted = library.count(search("harbour", SeriesFilter::NONE)).await;

    assert_eq!(found, ["Harbour Gate", "Lantern Market"]);
    assert_eq!(counted, 2);
}

#[tokio::test]
async fn stops_finding_a_series_by_a_person_or_tag_its_books_no_longer_name() {
    let library = Library::with("people-gone", &SHELF).await;
    library
        .credit("Harbour Gate", "writer", "Aiko Tanaka")
        .await;
    library
        .credit("Lantern Market", "writer", "Aiko Tanaka")
        .await;
    library.credit("Harbour Gate", "tag", "slow burn").await;
    library
        .run(
            "DELETE FROM book_person WHERE book_id IN (SELECT book.id FROM book
                JOIN series ON series.local_id = book.series_local_id WHERE series.title = ?1)",
            vec!["Harbour Gate".to_owned()],
        )
        .await;
    library
        .run(
            "DELETE FROM book_tag WHERE name = ?1",
            vec!["slow burn".to_owned()],
        )
        .await;

    let found = [
        library.finding("tanaka").await,
        library.finding("slow burn").await,
    ];

    assert_eq!(found, [vec!["Lantern Market"], Vec::<&str>::new()]);
}

async fn closest(library: &Library, text: &str) -> Option<String> {
    let text = text.to_owned();
    library
        .store
        .database()
        .read(move |connection| closest_title_words(connection, &text, AdultHiding::default()))
        .await
        .unwrap()
}

#[tokio::test]
async fn suggests_the_word_of_a_title_closest_to_a_misspelt_one() {
    let library = Library::with("closest-title-word", &SHELF).await;

    assert_eq!(
        closest(&library, "harbuor").await.as_deref(),
        Some("harbour")
    );
}

#[tokio::test]
async fn suggests_the_words_of_a_title_closest_to_a_few_misspelt_ones_in_their_order() {
    let library = Library::with("closest-title-words", &SHELF).await;

    assert_eq!(
        closest(&library, "lantren markt").await.as_deref(),
        Some("lantern market")
    );
}

#[tokio::test]
async fn suggests_nothing_for_a_search_close_to_no_title() {
    let library = Library::with("closest-title-none", &SHELF).await;

    assert_eq!(closest(&library, "quixotic").await, None);
}

#[tokio::test]
async fn suggests_no_series_without_books() {
    let library = Library::with("closest-title-bookless", &SHELF).await;

    assert_eq!(closest(&library, "lantren market anex").await, None);
}

#[tokio::test]
async fn finds_a_series_when_a_removed_file_tag_returns_as_a_personal_tag() {
    let library = Library::with("personal-tag-search", &SHELF).await;
    library
        .credit("Écho du Port", "tag", "starlit lanterns")
        .await;
    let series = SeriesId::local("Écho du Port").unwrap();
    library.set_file_tags(series, Some(Vec::new())).await;
    assert!(library.finding("starlit lant").await.is_empty());

    library
        .store
        .write(move |writer| {
            let tag = writer.create_tag("starlit lanterns")?;
            writer.set_tag_members(tag, &[series], true)
        })
        .await
        .unwrap();

    let search = search(
        "starlit lant",
        SeriesFilter::NONE.with_tags(vec!["STARLIT LANTERNS".to_owned()]),
    );
    let pages = library.pages(&search, WHOLE_LIBRARY).await;
    let count = library.count(search).await;

    assert_eq!((pages, count), (vec![vec!["Écho du Port".to_owned()]], 1));
}

#[tokio::test]
async fn keeps_searching_file_and_personal_tags_when_their_names_start_and_stop_matching() {
    let library = Library::with("rename-shared-tag-search", &SHELF).await;
    library
        .credit("Écho du Port", "tag", "starlit lanterns")
        .await;
    let personal = SeriesId::local("Market Lanterns").unwrap();
    let tag = library
        .store
        .write(move |writer| {
            let tag = writer.create_tag("starlit window")?;
            writer.set_tag_members(tag, &[personal], true)?;
            Ok(tag)
        })
        .await
        .unwrap();
    let tag = library
        .store
        .write(move |writer| writer.rename_tag(tag, "starlit lanterns"))
        .await
        .unwrap();
    assert_eq!(
        library.finding("starlit lant").await,
        ["Écho du Port", "Market Lanterns"]
    );

    let file_series = SeriesId::local("Écho du Port").unwrap();
    library.set_file_tags(file_series, Some(Vec::new())).await;
    assert_eq!(library.finding("starlit lant").await, ["Market Lanterns"]);
    library.set_file_tags(file_series, None).await;

    let renamed = library
        .store
        .write(move |writer| writer.rename_tag(tag, "starlit window"))
        .await
        .unwrap();
    assert_eq!(library.finding("starlit lant").await, ["Écho du Port"]);
    assert_eq!(library.finding("starlit wind").await, ["Market Lanterns"]);

    library
        .store
        .write(move |writer| writer.delete_tag(renamed))
        .await
        .unwrap();

    assert_eq!(library.finding("starlit lant").await, ["Écho du Port"]);
    assert!(library.finding("starlit wind").await.is_empty());
}

fn tag(name: &str) -> MatchedField {
    MatchedField::Tag {
        name: name.to_owned(),
    }
}

fn person(name: &str, role: Option<PersonRole>) -> MatchedField {
    MatchedField::Person {
        name: name.to_owned(),
        role,
    }
}

fn named(title: &str, matched: Vec<MatchedField>) -> (String, Vec<MatchedField>) {
    (title.to_owned(), matched)
}

#[tokio::test]
async fn says_each_series_was_found_by_its_title() {
    let library = Library::with("matched-title", &SHELF).await;

    assert_eq!(
        library.matched("lantern").await,
        [
            named("Lantern Market", vec![MatchedField::Title]),
            named("Market Lanterns", vec![MatchedField::Title]),
        ]
    );
}

#[tokio::test]
async fn says_a_few_characters_matched_a_title() {
    let library = Library::with("matched-characters", &SHELF).await;

    assert_eq!(
        library.matched("du").await,
        [named("Écho du Port", vec![MatchedField::Title])]
    );
}

#[tokio::test]
async fn names_the_tag_that_matched() {
    let library = Library::with("matched-tag", &SHELF).await;
    library.credit("Market Lanterns", "tag", "slow burn").await;
    library.credit("Market Lanterns", "tag", "Seaside").await;

    assert_eq!(
        library.matched("slow burn").await,
        [named("Market Lanterns", vec![tag("slow burn")])]
    );
}

#[tokio::test]
async fn names_the_personal_tag_that_matched() {
    let library = Library::with("matched-personal-tag", &SHELF).await;
    let series = SeriesId::local("Écho du Port").unwrap();
    library
        .store
        .write(move |writer| {
            let tag = writer.create_tag("starlit lanterns")?;
            writer.set_tag_members(tag, &[series], true)
        })
        .await
        .unwrap();

    assert_eq!(
        library.matched("starlit").await,
        [named("Écho du Port", vec![tag("starlit lanterns")])]
    );
}

#[tokio::test]
async fn names_the_person_that_matched_with_their_role() {
    let library = Library::with("matched-person", &SHELF).await;
    library
        .credit("Harbour Gate", "penciller", "Aiko Tanaka")
        .await;
    library
        .credit("Harbour Gate", "writer", "Aiko Tanaka")
        .await;
    library
        .credit("Lantern Market", "translator", "Aiko Mori")
        .await;

    assert_eq!(
        library.matched("aiko").await,
        [
            named(
                "Harbour Gate",
                vec![person("Aiko Tanaka", Some(PersonRole::Writer))]
            ),
            named(
                "Lantern Market",
                vec![person("Aiko Mori", Some(PersonRole::Translator))]
            ),
        ]
    );
}

#[tokio::test]
async fn names_the_first_two_fields_that_matched_title_then_tags_then_people() {
    let library = Library::with("matched-two", &SHELF).await;
    library
        .credit("Harbour Gate", "writer", "Harbour Master")
        .await;
    library.credit("Harbour Gate", "tag", "harbour tales").await;
    library
        .credit("Lantern Market", "writer", "Harbour Master")
        .await;
    library
        .credit("Lantern Market", "tag", "harbour towns")
        .await;
    library
        .credit("Lantern Market", "tag", "harbour tales")
        .await;

    assert_eq!(
        library.matched("harbour").await,
        [
            named(
                "Harbour Gate",
                vec![MatchedField::Title, tag("harbour tales")]
            ),
            named(
                "Lantern Market",
                vec![tag("harbour tales"), tag("harbour towns")]
            ),
        ]
    );
}

#[tokio::test]
async fn names_a_tag_before_a_person_when_both_matched() {
    let library = Library::with("matched-tag-and-person", &SHELF).await;
    library
        .credit("Lantern Market", "writer", "Harbour Master")
        .await;
    library
        .credit("Lantern Market", "tag", "harbour tales")
        .await;

    assert_eq!(
        library.matched("harbour").await,
        [
            named("Harbour Gate", vec![MatchedField::Title]),
            named(
                "Lantern Market",
                vec![
                    tag("harbour tales"),
                    person("Harbour Master", Some(PersonRole::Writer))
                ]
            ),
        ]
    );
}

/// A book's title, its place in the series and the page counted from 0.
type Place = (String, u32, u32);

const READ_SHELF: [SeriesSeed<'static>; 3] = [
    SeriesSeed {
        book_titles: &["Volume 01", "Volume 02", "Volume 03"],
        ..SeriesSeed::named("Harbour Lights")
    },
    SeriesSeed {
        book_titles: &["Volume 01", "Volume 02"],
        ..SeriesSeed::named("Harbour Tides")
    },
    SeriesSeed::named("Harbour Ends"),
];

#[tokio::test]
async fn says_where_reading_stands_in_a_series_being_read() {
    let library = Library::with("reading-place", &READ_SHELF).await;
    let started = BookId::local(&fingerprint("Harbour Lights", "Volume 03"));
    let first = BookId::local(&fingerprint("Harbour Lights", "Volume 01"));
    let ended = BookId::local(&fingerprint("Harbour Ends", VOLUME_ONE));
    library
        .store
        .write(move |writer| {
            writer.set_read(first, true)?;
            writer.set_position(started, 13)?;
            writer.set_position(ended, 4)?;
            writer.set_read(ended, true)
        })
        .await
        .unwrap();

    let places: Vec<(String, Option<Place>)> = library
        .findings("harbour")
        .await
        .into_iter()
        .map(|(title, findings)| {
            let place = findings
                .place
                .map(|place| (place.title, place.position, place.position_page));
            (title, place)
        })
        .collect();

    assert_eq!(
        places,
        [
            ("Harbour Ends".to_owned(), None),
            (
                "Harbour Lights".to_owned(),
                Some(("Volume 03".to_owned(), 3, 13))
            ),
            ("Harbour Tides".to_owned(), None),
        ]
    );
}

#[tokio::test]
async fn says_where_reading_stood_when_the_page_was_read_though_it_moves_on_meanwhile() {
    let library = Library::with("reading-place-one-read", &READ_SHELF).await;
    let read = BookId::local(&fingerprint("Harbour Lights", "Volume 03"));
    library
        .store
        .write(move |writer| writer.set_position(read, 13))
        .await
        .unwrap();
    let path = library.folder.path().join("library.sqlite");
    let search = search("harbour lights", SeriesFilter::NONE);
    let request = PageRequest {
        after: None,
        size: PageSize::try_from(WHOLE_LIBRARY).unwrap(),
    };

    let pages = library
        .store
        .database()
        .read(move |connection| {
            in_one_read(connection, |connection| {
                let page = search_page(connection, &search, &request)?;
                rusqlite::Connection::open(&path)?.execute(
                    "UPDATE book_state SET position_page = 40 WHERE book_id = ?1",
                    [read.as_bytes().as_slice()],
                )?;
                search_findings(connection, Some(&search.text), &page.items)
            })
        })
        .await
        .unwrap();

    let places: Vec<Option<u32>> = pages
        .into_iter()
        .map(|findings| findings.place.map(|place| place.position_page))
        .collect();
    assert_eq!(places, [Some(13)]);
}

#[tokio::test]
async fn never_names_a_tag_or_person_holding_only_some_of_the_phrases() {
    let library = Library::with("matched-some-phrases", &READ_SHELF).await;
    library
        .credit("Harbour Lights", "tag", "harbour towns")
        .await;
    library
        .credit("Harbour Lights", "writer", "Lights Keeper")
        .await;

    assert_eq!(
        library.matched("harbour lights").await,
        [named("Harbour Lights", vec![MatchedField::Title])]
    );
}

#[tokio::test]
async fn names_a_tag_matched_across_letter_case_beyond_ascii() {
    let library = Library::with("matched-folded-case", &SHELF).await;
    library
        .credit("Market Lanterns", "tag", "Rue des ÉCLAIRS")
        .await;

    assert_eq!(
        library.matched("éclairs").await,
        [named("Market Lanterns", vec![tag("Rue des ÉCLAIRS")])]
    );
}

/// Enough matching titles for many pages, each series read at most once across them.
const MANY_HARBOUR_TITLES: u32 = 1_100;

#[tokio::test]
async fn pages_through_a_thousand_matching_titles_in_title_order_and_counts_them() {
    let titles: Vec<String> = (1..=MANY_HARBOUR_TITLES)
        .map(|number| format!("Harbour {number:04}"))
        .collect();
    let mut shelf: Vec<SeriesSeed<'_>> = titles
        .iter()
        .map(|title| SeriesSeed::named(title))
        .collect();
    shelf.extend(SHELF);
    let library = Library::with("many-matching-titles", &shelf).await;
    library
        .credit("Lantern Market", "tag", "harbour towns")
        .await;
    library.mark_read("Harbour 0002").await;
    library.mark_read("Lantern Market").await;
    let mut expected: Vec<String> = titles.clone();
    expected.push("Harbour Gate".to_owned());
    expected.sort();
    expected.push("Lantern Market".to_owned());

    let found = library
        .pages(&search("harbour", SeriesFilter::NONE), 50)
        .await;
    let counted = library.count(search("harbour", SeriesFilter::NONE)).await;
    let found_finished = library
        .pages(&search("harbour", finished(Inclusion::Only)), 50)
        .await
        .concat();
    let finished_count = library
        .count(search("harbour", finished(Inclusion::Only)))
        .await;

    assert!(found.iter().all(|page| page.len() <= 50));
    assert_eq!(found.concat(), expected);
    assert_eq!(counted, u32::try_from(expected.len()).unwrap());
    assert_eq!(found_finished, ["Harbour 0002", "Lantern Market"]);
    assert_eq!(finished_count, 2);
}

#[tokio::test]
async fn searches_twice_in_a_row_on_a_connection_opened_the_plain_way() {
    let library = Library::with("plain-connection", &SHELF).await;
    let connection =
        rusqlite::Connection::open(library.folder.path().join("library.sqlite")).unwrap();
    let search = search("market", SeriesFilter::NONE);
    let request = || PageRequest {
        after: None,
        size: PageSize::try_from(WHOLE_LIBRARY).unwrap(),
    };
    let titles = |request| -> Vec<String> {
        search_page(&connection, &search, &request)
            .unwrap()
            .items
            .into_iter()
            .map(|series| series.title)
            .collect()
    };

    let found = [titles(request()), titles(request())];

    assert_eq!(
        found,
        [
            ["Lantern Market", "Market Lanterns"],
            ["Lantern Market", "Market Lanterns"]
        ]
        .map(|titles| titles.map(str::to_owned).to_vec())
    );
}

#[tokio::test]
async fn counts_the_hidden_and_adult_series_matched_by_a_name_as_the_listing_shows_them() {
    let library = Library::with("named-hidden-adult", &SHELF).await;
    library.credit("Harbour Gate", "tag", "Lighthouse").await;
    library
        .credit("Écho du Port", "writer", "Ada Lighthouse")
        .await;
    library
        .credit("100% Sample", "tag", "lighthouse keepers")
        .await;
    library
        .credit("Sample_Series", "writer", "Lighthouse Press")
        .await;
    library
        .run(
            "UPDATE series SET adult_rated_books = 1, marked_adult = 1 WHERE title = ?1",
            vec!["Harbour Gate".to_owned()],
        )
        .await;
    library
        .run(
            "UPDATE series SET adult_rated_books = 1 WHERE title = ?1",
            vec!["Écho du Port".to_owned()],
        )
        .await;
    library
        .run(
            "UPDATE series SET is_out_of_reach = 1 WHERE title IN (?1, ?2)",
            vec!["100% Sample".to_owned(), "Sample_Series".to_owned()],
        )
        .await;
    let filters = [
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_adult(Inclusion::Hide, true),
        SeriesFilter::NONE.with_adult(Inclusion::Hide, false),
        SeriesFilter::NONE.with_adult(Inclusion::Only, true),
        SeriesFilter::NONE.with_adult(Inclusion::Only, false),
    ];

    let mut listed = Vec::new();
    for filter in filters {
        let titles = library
            .pages(&search("lighthouse", filter.clone()), WHOLE_LIBRARY)
            .await
            .concat();
        let counted = library.count(search("lighthouse", filter)).await;
        listed.push((titles, counted));
    }

    let expected: [&[&str]; 5] = [
        &["Écho du Port", "Harbour Gate"],
        &[],
        &["Écho du Port"],
        &["Écho du Port", "Harbour Gate"],
        &["Harbour Gate"],
    ];
    assert_eq!(
        listed,
        expected.map(|titles| (
            titles.iter().map(|title| (*title).to_owned()).collect(),
            u32::try_from(titles.len()).unwrap()
        ))
    );
}

fn chapter_title(title: &str) -> MatchedField {
    MatchedField::ChapterTitle {
        title: title.to_owned(),
    }
}

const CHAPTERED_SHELF: [SeriesSeed<'static>; 3] = [
    SeriesSeed {
        book_titles: &["Chapter 1", "Chapter 2", "Chapter 10", "Harbour Extra"],
        ..SeriesSeed::named("Sample Series 01")
    },
    SeriesSeed {
        book_titles: &["Chapter 1", "Chapter 2"],
        ..SeriesSeed::named("The Harbour Letters")
    },
    SeriesSeed::named("Sample Series 02"),
];

#[tokio::test]
async fn finds_a_series_by_the_title_of_one_of_its_chapters() {
    let library = Library::with("chapter-title", &CHAPTERED_SHELF).await;
    library
        .title_chapter("Sample Series 01", "Chapter 2", "Lantern Gate at Night")
        .await;

    let found = library.matched("lantern night").await;

    assert_eq!(
        found,
        [named(
            "Sample Series 01",
            vec![chapter_title("Lantern Gate at Night")]
        )]
    );
    assert_eq!(
        library
            .count(search("lantern night", SeriesFilter::NONE))
            .await,
        1
    );
}

#[tokio::test]
async fn finds_no_series_by_words_spread_over_two_of_its_chapters() {
    let library = Library::with("chapter-titles-apart", &CHAPTERED_SHELF).await;
    library
        .title_chapter("Sample Series 01", "Chapter 1", "Lantern Gate")
        .await;
    library
        .title_chapter("Sample Series 01", "Chapter 2", "The Long Tide")
        .await;

    assert_eq!(library.finding("lantern tide").await, Vec::<String>::new());
}

#[tokio::test]
async fn finds_no_series_by_the_file_names_or_the_numbers_of_its_chapters() {
    let library = Library::with("chapter-title-numbers", &CHAPTERED_SHELF).await;
    for (series, title) in [
        ("Sample Series 01", "Chapter 12: The Long Tide"),
        ("The Harbour Letters", "Vol. 1 Chapter 12"),
    ] {
        library.title_chapter(series, "Chapter 1", title).await;
    }

    let mut found = Vec::new();
    for text in ["chapter", "vol", "chapter 12", "extra", "long tide"] {
        found.push(library.finding(text).await);
    }

    assert_eq!(
        found,
        [vec![], vec![], vec![], vec![], vec!["Sample Series 01"]]
    );
}

#[tokio::test]
async fn searches_chapter_titles_for_little_words_only_beside_another_word() {
    let library = Library::with("chapter-title-little-words", &CHAPTERED_SHELF).await;
    library
        .title_chapter("Sample Series 01", "Chapter 1", "The War of the Tides")
        .await;

    let the = named("The Harbour Letters", vec![MatchedField::Title]);
    let war = named(
        "Sample Series 01",
        vec![chapter_title("The War of the Tides")],
    );
    for (text, found) in [
        ("the", vec![the.clone()]),
        ("THE", vec![the]),
        ("of the", vec![]),
        ("the, der und", vec![]),
        ("the war", vec![war.clone()]),
        ("war", vec![war]),
    ] {
        assert_eq!(library.matched(text).await, found, "{text}");
        assert_eq!(
            library.count(search(text, SeriesFilter::NONE)).await,
            u32::try_from(found.len()).unwrap(),
            "{text}"
        );
    }
}

#[tokio::test]
async fn looks_for_the_words_typed_beside_a_chapter_s_number_in_chapter_titles_alone() {
    let library = Library::with("chapter-title-typed-number", &CHAPTERED_SHELF).await;
    library
        .title_chapter("Sample Series 01", "Chapter 1", "Chapter 12: The Long Tide")
        .await;
    library
        .title_chapter("Sample Series 02", VOLUME_ONE, "The Long Tide")
        .await;

    let both = vec![
        named(
            "Sample Series 01",
            vec![chapter_title("Chapter 12: The Long Tide")],
        ),
        named("Sample Series 02", vec![chapter_title("The Long Tide")]),
    ];
    for (text, found) in [
        ("chapter 12: the long tide", both.clone()),
        ("Long Tide, Part 2", both),
        ("chapter 12", vec![]),
        ("chapter 12: the", vec![]),
        (
            "series 01",
            vec![named("Sample Series 01", vec![MatchedField::Title])],
        ),
    ] {
        assert_eq!(library.matched(text).await, found, "{text}");
        assert_eq!(
            library.count(search(text, SeriesFilter::NONE)).await,
            u32::try_from(found.len()).unwrap(),
            "{text}"
        );
    }
}

/// More matches than make a word common, all in one series that sorts after the others.
const TITLE_MOST_CHAPTERS_ALIKE: &str = "WITH RECURSIVE counted(number) AS (
        SELECT 1 UNION ALL SELECT number + 1 FROM counted WHERE number < 1000
    )
    INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
    SELECT CAST(printf('%016d', counted.number) AS BLOB), series.local_id,
        'Sample File', CAST(printf('%08d', counted.number) AS BLOB), 0
    FROM counted CROSS JOIN series WHERE series.title = ?1";
const DETAIL_EVERY_BOOK: &str = "INSERT INTO book_details (book_id, title)
    SELECT book.id, 'Harbour Tide ' || hex(book.reading_order_key) FROM book
    JOIN series ON series.local_id = book.series_local_id WHERE series.title = ?1
        AND book.title = 'Sample File'";

#[tokio::test]
async fn names_the_first_matching_chapter_of_each_series_for_a_word_most_chapters_hold() {
    let numbered: Vec<String> = (1..=30).map(|number| format!("File {number:02}")).collect();
    let numbered: Vec<&str> = numbered.iter().map(String::as_str).collect();
    let shelf = ["Early", "Late", "Named", "Numbered", "Zeta"].map(|name| SeriesSeed {
        book_titles: &numbered,
        ..SeriesSeed::named(name)
    });
    let library = Library::with("chapter-title-common", &shelf).await;
    for (series, book, title) in [
        ("Early", "File 01", "Salt and Rope"),
        ("Early", "File 03", "Chapter 3: Harbour Gate"),
        ("Early", "File 04", "Harbour Keeper"),
        ("Late", "File 29", "Harbour Lantern"),
        ("Late", "File 28", "Part 28: Harbour Quay"),
        ("Named", "File 02", "File_02"),
        ("Numbered", "File 01", "Chapter 1"),
    ] {
        library.title_chapter(series, book, title).await;
    }
    for sql in [TITLE_MOST_CHAPTERS_ALIKE, DETAIL_EVERY_BOOK] {
        library.run(sql, vec!["Zeta".to_owned()]).await;
    }

    let found = [
        library.matched("harbour").await,
        library.matched("tide").await,
    ];

    let zeta = || named("Zeta", vec![chapter_title("Harbour Tide 3030303030303031")]);
    assert_eq!(
        found,
        [
            vec![
                named("Early", vec![chapter_title("Chapter 3: Harbour Gate")]),
                named("Late", vec![chapter_title("Part 28: Harbour Quay")]),
                zeta(),
            ],
            vec![zeta()],
        ]
    );
}

#[tokio::test]
async fn names_the_first_matching_chapter_in_reading_order_after_the_other_reasons() {
    let library = Library::with("chapter-title-order", &CHAPTERED_SHELF).await;
    for (series, book, title) in [
        ("Sample Series 01", "Chapter 10", "Harbour in the Rain"),
        ("Sample Series 01", "Chapter 2", "Harbour Gate at Night"),
        ("The Harbour Letters", "Chapter 1", "Harbour Post"),
        ("Sample Series 02", VOLUME_ONE, "Harbour Lights"),
    ] {
        library.title_chapter(series, book, title).await;
    }
    library
        .credit("Sample Series 02", "tag", "harbour towns")
        .await;
    library
        .credit("Sample Series 02", "writer", "Harbour Master")
        .await;

    assert_eq!(
        library.matched("harbour").await,
        [
            named(
                "Sample Series 01",
                vec![chapter_title("Harbour Gate at Night")]
            ),
            named(
                "Sample Series 02",
                vec![
                    tag("harbour towns"),
                    person("Harbour Master", Some(PersonRole::Writer))
                ]
            ),
            named(
                "The Harbour Letters",
                vec![MatchedField::Title, chapter_title("Harbour Post")]
            ),
        ]
    );
}

#[tokio::test]
async fn counts_a_series_once_when_its_title_and_two_of_its_chapters_match() {
    let library = Library::with("chapter-title-count", &CHAPTERED_SHELF).await;
    for (series, book) in [
        ("The Harbour Letters", "Chapter 1"),
        ("The Harbour Letters", "Chapter 2"),
        ("Sample Series 01", "Chapter 1"),
    ] {
        library.title_chapter(series, book, "Harbour Lights").await;
    }

    let counted = library.count(search("harbour", SeriesFilter::NONE)).await;

    assert_eq!(counted, 2);
}

#[tokio::test]
async fn finds_a_series_by_a_chapter_title_only_where_the_filter_lets_it_through() {
    let library = Library::with("chapter-title-filters", &CHAPTERED_SHELF).await;
    for series in ["Sample Series 01", "The Harbour Letters"] {
        library
            .title_chapter(series, "Chapter 1", "Lantern Gate")
            .await;
    }
    library
        .title_chapter("Sample Series 02", VOLUME_ONE, "Lantern Gate")
        .await;
    library.mark_read("Sample Series 02").await;
    library
        .run(
            "UPDATE series SET adult_rated_books = 1, marked_adult = 1 WHERE title = ?1",
            vec!["Sample Series 01".to_owned()],
        )
        .await;
    library
        .run(
            "UPDATE series SET is_out_of_reach = 1 WHERE title = ?1",
            vec!["The Harbour Letters".to_owned()],
        )
        .await;

    let mut listed = Vec::new();
    for filter in [
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_adult(Inclusion::Hide, true),
        finished(Inclusion::Hide),
    ] {
        let titles = library
            .pages(&search("lantern", filter.clone()), WHOLE_LIBRARY)
            .await
            .concat();
        listed.push((titles, library.count(search("lantern", filter)).await));
    }

    assert_eq!(
        listed,
        [
            (
                vec!["Sample Series 01".to_owned(), "Sample Series 02".to_owned()],
                2
            ),
            (vec!["Sample Series 02".to_owned()], 1),
            (vec!["Sample Series 01".to_owned()], 1),
        ]
    );
}
