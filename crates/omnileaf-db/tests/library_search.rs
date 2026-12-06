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
        Cursor, Inclusion, PageRequest, PageSize, SearchText, SeriesFilter, SeriesSearch,
        closest_title_words, search_count, search_page,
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
    _folder: ScratchFolder,
}

impl Library {
    async fn with(name: &str, series: &[SeriesSeed<'_>]) -> Self {
        let folder = ScratchFolder::new(name);
        let store = Store::new(
            Database::open(&library_config(&folder)).unwrap(),
            StoppedClock,
        );
        seed_library(store.database(), series).await;
        Self {
            store,
            _folder: folder,
        }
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
        let sql = if role == "tag" {
            "INSERT INTO book_tag (book_id, kind, name)
            SELECT book.id, 'tag', ?2 FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.title = ?1"
        } else {
            "INSERT INTO book_person (book_id, role, name)
            SELECT book.id, 'writer', ?2 FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.title = ?1"
        };
        self.run(sql, vec![series.to_owned(), name.to_owned()])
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
