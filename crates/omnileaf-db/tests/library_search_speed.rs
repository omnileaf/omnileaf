#![expect(
    clippy::unwrap_used,
    reason = "the test builds its own scratch library, so a failed set-up should stop it"
)]

mod library_seed;
mod speed;
mod support;

use std::{mem, num::NonZeroUsize, time::Duration};

use library_seed::{SeriesSeed, seed_library};
use omnileaf_db::{
    Database,
    adult_content::AdultHiding,
    catalog::{
        Cursor, Inclusion, PageRequest, PageSize, SearchText, SeriesFilter, SeriesSearch,
        SpellingAsked, closest_chapter_title, closest_title_words, findable_spelling,
        search_chapters, search_chapters_count, search_count, search_findings, search_page,
    },
};
use omnileaf_sync_proto::norm;
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget};
use rusqlite::Transaction;
use speed::{SERIES_COUNT, add_generated_series};
use support::{ScratchFolder, library_config};

const BOOK_TITLES: [&str; 10] = [
    "Volume 01",
    "Volume 02",
    "Volume 03",
    "Volume 04",
    "Volume 05",
    "Chapter 12",
    "Chapter 120",
    "Special",
    "Side Story 3",
    "Extra",
];
/// Leaves a tenth of the library's books holding the words "Harbor Gate", one in each generated series.
const EVERY_TENTH_BOOK_TITLED_IN_COMIC_INFO: u32 = 10;
const LONG_SERIES_CHAPTER_TITLE: &str = "Tide Bell";
const RARE_CHAPTER_TITLE: &str = "Quartz Kite at Dusk";
const SERIES_HOLDING_THE_RARE_CHAPTER: u32 = 4_321;
const EVERY_HUNDREDTH_FINISHED: u32 = 100;
/// The series left part-way through their third book, so a page of results says where reading stands.
const EVERY_TENTH_BEING_READ: u32 = 10;
const BOOK_BEING_READ: u32 = 3;
const PAGE_LEFT_ON: u32 = 13;
const PAGE_SIZE: u16 = 50;
const SAMPLES: usize = 40;
const BUDGET: Duration = Duration::from_millis(10);
const WHOLE_SPELLING_BUDGET: Duration = Duration::from_millis(20);
const NO_SERIES_TAG: &str = "No Series Tag";

const GENRES: u32 = 50;
const EVERY_TWENTIETH_CREDITED: u32 = 20;
const EVERY_FIVE_HUNDREDTH_BOOKMARKED: u32 = 500;
const LONE_TAG: &str = "Lone Tag";
const SERIES_HOLDING_THE_LONE_TAG: u32 = 7_777;

struct PersonalTag {
    id: [u8; 16],
    name: &'static str,
    held_by_one_series_in: u32,
}

/// Named so the searched words "special" and "volume" find a tenth and a fifth of the library by a personal tag.
const PERSONAL_TAGS: [PersonalTag; 2] = [
    PersonalTag {
        id: [1; 16],
        name: "Special Picks",
        held_by_one_series_in: 10,
    },
    PersonalTag {
        id: [2; 16],
        name: "Volume Club",
        held_by_one_series_in: 5,
    },
];

const LONG_SERIES: &str = "Long Series";
const LONG_TAG: &str = "Long Tag";
const LONG_SERIES_ADDED_AT_MS: i64 = 20_000;
const LONG_SERIES_BOOKS: u32 = 1_500;
const LONG_SERIES_VOLUMES: u32 = 1_000;
const SORTS_AFTER_VOLUMES: &str = "Zeta";

const CHAPTER_TEXTS: [&str; 6] = [
    "volume",
    "chapter",
    "volume 1",
    "chapter 12",
    "special",
    "harbor gate",
];

/// A page of series found by title, each naming many tags and people, so saying what matched reads all of them.
const CROWDED_SERIES: u32 = 50;
const TAGS_PER_CROWDED_SERIES: u32 = 30;
const PEOPLE_PER_CROWDED_SERIES: u32 = 20;
const CROWDED: &str = "crowded";

/// Found by chapter titles alone, the number typed after some of them looked for in none: in every generated series, in every chapter of the long series, and in one book.
const CHAPTER_TITLE_TEXTS: [&str; 6] = [
    "harbor",
    "harbor gate",
    "harbor gate 77",
    "tide",
    "tide bell 14",
    "quartz kite",
];

const TEXTS: [&str; 24] = [
    "sample",
    "sample series",
    "series 09",
    "series 091",
    "09123",
    "lantern",
    "s",
    "12",
    "zz",
    "writer",
    "writer 091",
    "genre 7",
    "volume",
    "chapter",
    "volume 1",
    "chapter 12",
    "special",
    CROWDED,
    CHAPTER_TITLE_TEXTS[0],
    CHAPTER_TITLE_TEXTS[1],
    CHAPTER_TITLE_TEXTS[2],
    CHAPTER_TITLE_TEXTS[3],
    CHAPTER_TITLE_TEXTS[4],
    CHAPTER_TITLE_TEXTS[5],
];

const LONG_SPELLING_SERIES: &str = "The Long And Winding Chronicles Of The Lantern Keepers";

const LATE_CROWD_SERIES: &str = "Late Crowd";
const LATE_CROWD_TRIGRAMS: [&str; 5] = ["zxc", "xcv", "cvb", "vbn", "bnx"];
const LATE_CROWD_PER_TRIGRAM: u32 = 60;
const LATE_NEAR_TITLE: &str = "zxcvbnm";

const ONE_SERIES_IN_TEN_STAYS_VISIBLE: i64 = 10;
const SERIES_ADDED_BEFORE_THIS_ARE_HIDDEN_MS: i64 = 9_000;

const HIDE_NINE_SERIES_IN_TEN: &str = "UPDATE series SET adult_rated_books = 1, marked_adult = 1
    WHERE added_at_ms % ?1 != 0";
const HIDE_THE_FIRST_NINE_TENTHS: &str = "UPDATE series SET adult_rated_books = 1, marked_adult = 1
    WHERE added_at_ms < ?1";

const TEXTS_AMONG_A_HIDDEN_BLOCK: [&str; 3] = ["volmue", "chaptr 12", "smaple sereis"];

/// Held by nine in ten of the dense library's chapter titles, and by the title of no series.
const DENSE_LITTLE_WORD: &str = "the";
/// Every book of this library carries a title of its own.
const DENSE_TITLE_TEXTS: [&str; 5] = [
    DENSE_LITTLE_WORD,
    "the long",
    "the long tide",
    "lantern",
    "dense",
];
const DENSE_PAGE_FULL_OF_LONG_SERIES: u32 = 8;
const DENSE_LONG_SERIES_BOOKS: usize = 200;
const DENSE_SERIES_BOOKS: usize = 10;
/// Shares no factor with the number of series, so stepping by it adds them all in an order their titles do not follow.
const DENSE_SERIES_STEP: u32 = 3_677;

struct Spelling {
    text: &'static str,
    found_by_series: bool,
    found_by_chapter: bool,
}

const fn found_by_series(text: &'static str) -> Spelling {
    Spelling {
        text,
        found_by_series: true,
        found_by_chapter: false,
    }
}

const fn found_by_chapter(text: &'static str) -> Spelling {
    Spelling {
        text,
        found_by_series: false,
        found_by_chapter: true,
    }
}

const fn found_by_neither(text: &'static str) -> Spelling {
    Spelling {
        text,
        found_by_series: false,
        found_by_chapter: false,
    }
}

const SPELLINGS: [Spelling; 9] = [
    found_by_chapter("volmue"),
    found_by_chapter("chaptr 12"),
    found_by_chapter("harbor gat"),
    found_by_chapter("harbr gate 5"),
    found_by_series("smaple sereis"),
    found_by_series("the long and windng chronicels of the lantern"),
    found_by_chapter("zxcvbnx"),
    found_by_neither("sample xyzzy"),
    found_by_neither("quixotic zebra"),
];

const SPELLINGS_AMONG_HIDDEN_SERIES: [Spelling; 5] = [
    found_by_chapter("volmue"),
    found_by_chapter("chaptr 12"),
    found_by_series("smaple sereis"),
    found_by_neither("sample xyzzy"),
    found_by_neither("quixotic zebra"),
];

const HIDING_ADULT: AdultHiding = AdultHiding {
    leaves_out_adult: true,
    counts_age_ratings: true,
};

#[derive(Clone, Copy, Debug)]
enum Arm {
    Series,
    Chapter,
}

/// No filter, and one that lets through a hundredth of the library, so a search reads furthest to fill a page.
const FILTERS: [SeriesFilter; 2] = [
    SeriesFilter::NONE,
    SeriesFilter::NONE.with_finished(Inclusion::Only),
];

fn chapter_filters() -> Vec<SeriesFilter> {
    vec![
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_finished(Inclusion::Only),
        SeriesFilter::NONE.with_adult(Inclusion::Hide, true),
        SeriesFilter::NONE.with_tags(vec!["Genre 7".to_owned()]),
        SeriesFilter::NONE.with_bookmarked(Inclusion::Only),
        SeriesFilter::NONE.with_tags(vec![LONE_TAG.to_owned()]),
        SeriesFilter::NONE.with_tags(vec![LONG_TAG.to_owned()]),
        SeriesFilter::NONE
            .with_tags(vec![LONG_TAG.to_owned()])
            .with_adult(Inclusion::Hide, true),
    ]
}

#[derive(Clone, Copy)]
enum Target {
    Series,
    Chapters,
}

impl Target {
    const ALL: [Self; 2] = [Self::Series, Self::Chapters];

    const fn name(self) -> &'static str {
        match self {
            Self::Series => "series",
            Self::Chapters => "chapters",
        }
    }

    fn texts(self) -> &'static [&'static str] {
        match self {
            Self::Series => &TEXTS,
            Self::Chapters => &CHAPTER_TEXTS,
        }
    }

    fn filters(self) -> Vec<SeriesFilter> {
        match self {
            Self::Series => FILTERS.to_vec(),
            Self::Chapters => chapter_filters(),
        }
    }
}

enum Read {
    FirstPage,
    PageAfter(Cursor),
    Count,
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn searches_10_000_series_within_10_ms_at_p95() {
    let trial = SpeedTrial {
        measured: "a search of 10,000 series",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(BUDGET),
    };
    let folder = ScratchFolder::new("search-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    add_crowded_series(&database).await;
    assert_personal_tags_found(&database).await;

    let mut over_budget = Vec::new();
    for target in Target::ALL {
        for text in target.texts() {
            for filter in target.filters() {
                let search = SeriesSearch {
                    text: SearchText::parse(text).unwrap().unwrap(),
                    filter: filter.clone(),
                };
                let outcome = trial
                    .run(
                        async |_| Read::FirstPage,
                        async |next| {
                            *next =
                                read(&database, target, &search, mem::replace(next, Read::Count))
                                    .await;
                        },
                    )
                    .await;
                let line = format!(
                    "{} of {text:?} through {filter:?}: {outcome}",
                    target.name()
                );
                eprintln!("{line}");
                if !outcome.is_within_budget() {
                    over_budget.push(line);
                }
            }
        }
    }

    for hiding in [AdultHiding::default(), HIDING_ADULT] {
        assert_spellings(&database, &SPELLINGS, hiding).await;
    }
    over_budget.extend(
        time_spellings(
            &database,
            &SPELLINGS.map(|spelling| spelling.text),
            &[AdultHiding::default(), HIDING_ADULT],
        )
        .await,
    );
    over_budget.extend(time_whether_any_is_found(&database, &CHAPTER_TITLE_TEXTS).await);
    over_budget.extend(time_whole_spellings(&database).await);
    over_budget.extend(time_spellings_among_hidden_series().await);
    over_budget.extend(time_spellings_behind_a_hidden_block().await);

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn searches_100_000_chapter_titles_most_of_which_share_a_word_within_10_ms_at_p95() {
    let (database, _folder) = dense_library("search-speed-dense-titles", "The").await;
    assert_no_series_listed(&database, DENSE_LITTLE_WORD).await;

    let mut over_budget = time_dense_titles(&database, &DENSE_TITLE_TEXTS).await;
    over_budget.extend(time_whether_any_is_found(&database, &DENSE_TITLE_TEXTS).await);

    assert_eq!(over_budget, Vec::<String>::new());
}

async fn assert_no_series_listed(database: &Database, text: &str) {
    let search = SeriesSearch {
        text: SearchText::parse(text).unwrap().unwrap(),
        filter: SeriesFilter::NONE,
    };
    let (listed, counted) = database
        .read(move |connection| {
            let request = PageRequest {
                after: None,
                size: PageSize::try_from(PAGE_SIZE).unwrap(),
            };
            let page = search_page(connection, &search, &request)?;
            Ok((page.items.len(), search_count(connection, &search)?))
        })
        .await
        .unwrap();
    assert_eq!(
        (listed, counted),
        (0, 0),
        "{text:?} lists no series for its chapters"
    );
}

/// Times the first page, the page after it and the count each on its own, since only the page reads why each series is listed.
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
async fn time_dense_titles(database: &Database, texts: &[&'static str]) -> Vec<String> {
    let trial = SpeedTrial {
        measured: "a search of 100,000 chapter titles most of which share a word",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(BUDGET),
    };
    let mut over_budget = Vec::new();
    for text in texts {
        for filter in FILTERS {
            let search = SeriesSearch {
                text: SearchText::parse(text).unwrap().unwrap(),
                filter,
            };
            let first = page(database, Target::Series, search.clone(), None).await;
            let reads = [
                ("first page", Some(None)),
                ("page after it", first.map(Some)),
                ("count", None),
            ];
            for (name, after) in reads {
                let outcome = trial
                    .run(
                        async |_| (),
                        async |()| match after.clone() {
                            Some(after) => {
                                page(database, Target::Series, search.clone(), after).await;
                            }
                            None => count(database, Target::Series, search.clone()).await,
                        },
                    )
                    .await;
                let line = format!("{name} of {text:?} through {:?}: {outcome}", search.filter);
                eprintln!("{line}");
                if !outcome.is_within_budget() {
                    over_budget.push(line);
                }
            }
        }
    }
    over_budget
}

async fn assert_personal_tags_found(database: &Database) {
    for (word, tag) in ["special", "volume"].into_iter().zip(&PERSONAL_TAGS) {
        let search = SeriesSearch {
            text: SearchText::parse(word).unwrap().unwrap(),
            filter: SeriesFilter::NONE,
        };
        let tag_id = tag.id;
        let (found, carrying) = database
            .read(move |connection| {
                let carrying: u32 = connection.query_row(
                    "SELECT count(*) FROM series_label_tag WHERE tag_id = ?1",
                    [tag_id],
                    |row| row.get(0),
                )?;
                Ok((search_count(connection, &search)?, carrying))
            })
            .await
            .unwrap();
        assert_eq!(
            found, carrying,
            "{word:?} finds the series tagged {:?}",
            tag.name
        );
    }
}

fn long_series_title(number: u32) -> String {
    if number <= LONG_SERIES_VOLUMES {
        format!("Volume {number:04}")
    } else {
        format!("{SORTS_AFTER_VOLUMES} Harbor Gate {number:04}")
    }
}

async fn add_long_series(database: &Database) {
    let titles: Vec<String> = (1..=LONG_SERIES_BOOKS).map(long_series_title).collect();
    let titles: Vec<&str> = titles.iter().map(String::as_str).collect();
    seed_library(
        database,
        &[SeriesSeed {
            added_at_ms: LONG_SERIES_ADDED_AT_MS,
            book_titles: &titles,
            ..SeriesSeed::named(LONG_SERIES)
        }],
    )
    .await;
}

#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
async fn time_spellings(
    database: &Database,
    texts: &[&'static str],
    hidings: &[AdultHiding],
) -> Vec<String> {
    let trial = SpeedTrial {
        measured: "a spelling suggestion over 100,000 books",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(BUDGET),
    };
    let mut over_budget = Vec::new();
    for &hiding in hidings {
        for &text in texts {
            for arm in [Arm::Series, Arm::Chapter] {
                let outcome = trial
                    .run(
                        async |_| (),
                        async |()| {
                            suggest(database, arm, text, hiding).await;
                        },
                    )
                    .await;
                let case = format!("spelling {text:?} by {arm:?} while {hiding:?}");
                eprintln!("{case}: {outcome}");
                if !outcome.is_within_budget() {
                    over_budget.push(format!("{case}: {outcome}"));
                }
            }
        }
    }
    over_budget
}

/// Filters a suggestion is checked through: none, a hundredth of the library, and one no series passes, so every candidate is read and searched for.
fn whole_spelling_filters() -> [SeriesFilter; 3] {
    [
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_finished(Inclusion::Only),
        SeriesFilter::NONE.with_tags(vec![NO_SERIES_TAG.to_owned()]),
    ]
}

/// Asking for a spelling of text that finds something ends once it is known to, so its time is that of asking whether any series is found.
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
async fn time_whether_any_is_found(database: &Database, texts: &[&'static str]) -> Vec<String> {
    let trial = SpeedTrial {
        measured: "whether a search of 100,000 books finds any series",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(BUDGET),
    };
    let mut over_budget = Vec::new();
    for &text in texts {
        let outcome = trial
            .run(
                async |_| (),
                async |()| {
                    assert!(!suggest_whole(database, text, SeriesFilter::NONE).await);
                },
            )
            .await;
        let case = format!("whether any series is found by {text:?}");
        eprintln!("{case}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{case}: {outcome}"));
        }
    }
    over_budget
}

#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
async fn time_whole_spellings(database: &Database) -> Vec<String> {
    let trial = SpeedTrial {
        measured: "a whole spelling suggestion over 100,000 books",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(WHOLE_SPELLING_BUDGET),
    };
    let mut over_budget = Vec::new();
    for filter in whole_spelling_filters() {
        for spelling in &SPELLINGS {
            let text = spelling.text;
            let outcome = trial
                .run(
                    async |_| (),
                    async |()| {
                        suggest_whole(database, text, filter.clone()).await;
                    },
                )
                .await;
            let case = format!("whole spelling {text:?} through {filter:?}");
            eprintln!("{case}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{case}: {outcome}"));
            }
        }
    }
    over_budget
}

async fn suggest_whole(database: &Database, text: &'static str, filter: SeriesFilter) -> bool {
    database
        .read(move |connection| {
            let asked = SpellingAsked {
                text,
                filter: &filter,
                every_series: &SeriesFilter::NONE,
                lists_chapters: true,
                hiding: AdultHiding::default(),
            };
            Ok(findable_spelling(connection, &asked)?.is_some())
        })
        .await
        .unwrap()
}

async fn assert_spellings(database: &Database, spellings: &[Spelling], hiding: AdultHiding) {
    for spelling in spellings {
        let found = [
            suggest(database, Arm::Series, spelling.text, hiding).await,
            suggest(database, Arm::Chapter, spelling.text, hiding).await,
        ];
        assert_eq!(
            found,
            [spelling.found_by_series, spelling.found_by_chapter],
            "{:?} while {hiding:?} found a spelling in the series and the chapter titles",
            spelling.text
        );
    }
}

async fn suggest(database: &Database, arm: Arm, text: &'static str, hiding: AdultHiding) -> bool {
    database
        .read(move |connection| match arm {
            Arm::Series => Ok(closest_title_words(connection, text, hiding)?.is_some()),
            Arm::Chapter => Ok(closest_chapter_title(connection, text, hiding)?.is_some()),
        })
        .await
        .unwrap()
}

async fn library_hiding_series(
    name: &str,
    hide: &'static str,
    bound: i64,
) -> (Database, ScratchFolder) {
    let folder = ScratchFolder::new(name);
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_series(&database, &BOOK_TITLES).await;
    database
        .write(move |transaction| {
            transaction.execute(hide, [bound])?;
            Ok(())
        })
        .await
        .unwrap();
    (database, folder)
}

async fn time_spellings_among_hidden_series() -> Vec<String> {
    let (database, _folder) = library_hiding_series(
        "search-speed-hidden-series",
        HIDE_NINE_SERIES_IN_TEN,
        ONE_SERIES_IN_TEN_STAYS_VISIBLE,
    )
    .await;
    assert_spellings(&database, &SPELLINGS_AMONG_HIDDEN_SERIES, HIDING_ADULT).await;
    let texts = SPELLINGS_AMONG_HIDDEN_SERIES.map(|spelling| spelling.text);
    time_spellings(&database, &texts, &[HIDING_ADULT]).await
}

async fn time_spellings_behind_a_hidden_block() -> Vec<String> {
    let (database, _folder) = library_hiding_series(
        "search-speed-hidden-block",
        HIDE_THE_FIRST_NINE_TENTHS,
        SERIES_ADDED_BEFORE_THIS_ARE_HIDDEN_MS,
    )
    .await;
    time_spellings(&database, &TEXTS_AMONG_A_HIDDEN_BLOCK, &[HIDING_ADULT]).await
}

async fn add_late_crowd(database: &Database) {
    let mut titles: Vec<String> = LATE_CROWD_TRIGRAMS
        .iter()
        .flat_map(|trigram| {
            (1..=LATE_CROWD_PER_TRIGRAM).map(move |number| format!("{trigram} Zone {number:02}"))
        })
        .collect();
    titles.push(LATE_NEAR_TITLE.to_owned());
    let titles: Vec<&str> = titles.iter().map(String::as_str).collect();
    seed_library(
        database,
        &[SeriesSeed {
            book_titles: &titles,
            ..SeriesSeed::named(LATE_CROWD_SERIES)
        }],
    )
    .await;
}

const DENSE_ADJECTIVES: [&str; 5] = ["Long", "Quiet", "Salt", "Last", "Pale"];
const DENSE_NOUNS: [&str; 7] = ["Tide", "Lantern", "Gate", "Keeper", "Bell", "Quay", "Rope"];
const EVERY_TENTH_TITLE_WITHOUT_THE_WORD: usize = 10;

/// The titles of the library's chapters in turn: a number, then words of their own, nine in ten of them with the dense word.
fn dense_chapter_titles(dense_word: &str) -> impl Iterator<Item = String> {
    let words = DENSE_ADJECTIVES
        .iter()
        .cycle()
        .zip(DENSE_NOUNS.iter().cycle());
    words.enumerate().map(move |(number, (adjective, noun))| {
        if number.is_multiple_of(EVERY_TENTH_TITLE_WITHOUT_THE_WORD) {
            format!("Chapter {number}: {adjective} {noun}")
        } else {
            format!("Chapter {number}: {dense_word} {adjective} {noun}")
        }
    })
}

async fn dense_library(name: &str, dense_word: &'static str) -> (Database, ScratchFolder) {
    let folder = ScratchFolder::new(name);
    let database = Database::open(&library_config(&folder)).unwrap();
    let files: Vec<String> = (1..=DENSE_LONG_SERIES_BOOKS)
        .map(|number| format!("Sample File {number:04}"))
        .collect();
    let files: Vec<&str> = files.iter().map(String::as_str).collect();
    let names: Vec<(u32, String)> = (0..SERIES_COUNT)
        .map(|added| added * DENSE_SERIES_STEP % SERIES_COUNT)
        .map(|number| (number, format!("Dense Series {number:05}")))
        .collect();
    let series: Vec<SeriesSeed<'_>> = names
        .iter()
        .map(|(number, name)| SeriesSeed {
            book_titles: if *number < DENSE_PAGE_FULL_OF_LONG_SERIES {
                &files
            } else {
                files.split_at(DENSE_SERIES_BOOKS).0
            },
            ..SeriesSeed::named(name)
        })
        .collect();
    seed_library(&database, &series).await;
    database
        .write(move |transaction| {
            let books = transaction
                .prepare("SELECT id FROM book ORDER BY series_local_id, reading_order_key")?
                .query_map([], |row| row.get(0))?
                .collect::<Result<Vec<Vec<u8>>, _>>()?;
            let mut title =
                transaction.prepare("INSERT INTO book_details (book_id, title) VALUES (?1, ?2)")?;
            for (book, chapter) in books.iter().zip(dense_chapter_titles(dense_word)) {
                title.execute((book, chapter))?;
            }
            Ok(())
        })
        .await
        .unwrap();
    (database, folder)
}

async fn add_crowded_series(database: &Database) {
    let names: Vec<String> = (1..=CROWDED_SERIES)
        .map(|number| format!("Crowded Shelf {number:02}"))
        .collect();
    let series: Vec<SeriesSeed<'_>> = names.iter().map(|name| SeriesSeed::named(name)).collect();
    seed_library(database, &series).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT OR IGNORE INTO book_details (book_id)
                SELECT book.id FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.title LIKE 'Crowded Shelf %'",
                [],
            )?;
            transaction.execute(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', 'Shelf Tag ' || series.local_id || '-' || tag.value
                FROM book JOIN series ON series.local_id = book.series_local_id
                CROSS JOIN (WITH RECURSIVE counted(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM counted WHERE value < ?1) SELECT value FROM counted) AS tag
                WHERE series.title LIKE 'Crowded Shelf %'",
                [TAGS_PER_CROWDED_SERIES],
            )?;
            transaction.execute(
                "INSERT INTO book_person (book_id, role, name)
                SELECT book.id, CASE WHEN person.value % 2 = 0 THEN 'writer' ELSE 'penciller' END,
                    'Shelf Person ' || series.local_id || '-' || person.value
                FROM book JOIN series ON series.local_id = book.series_local_id
                CROSS JOIN (WITH RECURSIVE counted(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM counted WHERE value < ?1) SELECT value FROM counted) AS person
                WHERE series.title LIKE 'Crowded Shelf %'",
                [PEOPLE_PER_CROWDED_SERIES],
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

fn title_every_chapter_of_the_long_series(
    transaction: &Transaction<'_>,
) -> rusqlite::Result<usize> {
    transaction.execute(
        "UPDATE book_details SET title = ?1 || ' ' || ranked.position
        FROM (
            SELECT book.id, row_number() OVER (ORDER BY book.reading_order_key) AS position
            FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.added_at_ms = ?2
        ) AS ranked
        WHERE book_details.book_id = ranked.id",
        (LONG_SERIES_CHAPTER_TITLE, LONG_SERIES_ADDED_AT_MS),
    )
}

fn title_the_rare_chapter(transaction: &Transaction<'_>) -> rusqlite::Result<usize> {
    transaction.execute(
        "UPDATE book_details SET title = ?1 WHERE book_id = (
            SELECT book.id FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.added_at_ms = ?2 ORDER BY book.reading_order_key DESC LIMIT 1
        )",
        (RARE_CHAPTER_TITLE, SERIES_HOLDING_THE_RARE_CHAPTER),
    )
}

async fn add_generated_library(database: &Database) {
    add_long_series(database).await;
    seed_library(database, &[SeriesSeed::named(LONG_SPELLING_SERIES)]).await;
    add_generated_series(database, &BOOK_TITLES).await;
    add_late_crowd(database).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0",
                [EVERY_HUNDREDTH_FINISHED],
            )?;
            transaction.execute(
                "INSERT INTO book_state (book_id, position_page)
                SELECT ranked.id, ?3 FROM (
                    SELECT book.id, series.added_at_ms,
                        row_number() OVER (
                            PARTITION BY book.series_local_id ORDER BY book.reading_order_key
                        ) AS position
                    FROM book JOIN series ON series.local_id = book.series_local_id
                ) AS ranked
                WHERE ranked.position = ?2 AND ranked.added_at_ms % ?1 = 0
                    AND ranked.added_at_ms % ?4 != 0",
                [
                    EVERY_TENTH_BEING_READ,
                    BOOK_BEING_READ,
                    PAGE_LEFT_ON,
                    EVERY_HUNDREDTH_FINISHED,
                ],
            )?;
            transaction.execute(
                "INSERT INTO book_details (book_id, title)
                SELECT ranked.id,
                    CASE WHEN ranked.position = 1 + ranked.added_at_ms % ?1
                        THEN 'Harbor Gate ' || ranked.added_at_ms END
                FROM (
                    SELECT book.id, series.added_at_ms,
                        row_number() OVER (
                            PARTITION BY book.series_local_id ORDER BY book.reading_order_key
                        ) AS position
                    FROM book JOIN series ON series.local_id = book.series_local_id
                ) AS ranked",
                [EVERY_TENTH_BOOK_TITLED_IN_COMIC_INFO],
            )?;
            title_every_chapter_of_the_long_series(transaction)?;
            title_the_rare_chapter(transaction)?;
            transaction.execute(
                "INSERT INTO book_person (book_id, role, name)
                SELECT book.id, 'writer', 'Writer ' || series.added_at_ms
                FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0",
                [EVERY_TWENTIETH_CREDITED],
            )?;
            transaction.execute(
                "INSERT INTO book_bookmark (book_id, page)
                SELECT book.id, 1
                FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0",
                [EVERY_FIVE_HUNDREDTH_BOOKMARKED],
            )?;
            transaction.execute(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', 'Genre ' || (series.added_at_ms % ?1)
                FROM book JOIN series ON series.local_id = book.series_local_id",
                [GENRES],
            )?;
            transaction.execute(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', ?1
                FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms = ?2",
                (LONE_TAG, SERIES_HOLDING_THE_LONE_TAG),
            )?;
            transaction.execute(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', ?1
                FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms = ?2",
                (LONG_TAG, LONG_SERIES_ADDED_AT_MS),
            )?;
            for tag in &PERSONAL_TAGS {
                transaction.execute(
                    "INSERT INTO label_tag (tag_id, name, norm_name) VALUES (?1, ?2, ?3)",
                    (tag.id, tag.name, norm(tag.name)),
                )?;
                transaction.execute(
                    "INSERT INTO series_label_tag (series_id, tag_id)
                    SELECT series.id, ?1 FROM series WHERE series.added_at_ms % ?2 = 0",
                    (tag.id, tag.held_by_one_series_in),
                )?;
            }
            Ok(())
        })
        .await
        .unwrap();
}

async fn read(database: &Database, target: Target, search: &SeriesSearch, step: Read) -> Read {
    let search = search.clone();
    match step {
        Read::FirstPage => page(database, target, search, None)
            .await
            .map_or(Read::Count, Read::PageAfter),
        Read::PageAfter(after) => {
            page(database, target, search, Some(after)).await;
            Read::Count
        }
        Read::Count => {
            count(database, target, search).await;
            Read::FirstPage
        }
    }
}

async fn page(
    database: &Database,
    target: Target,
    search: SeriesSearch,
    after: Option<Cursor>,
) -> Option<Cursor> {
    let request = PageRequest {
        after,
        size: PageSize::try_from(PAGE_SIZE).unwrap(),
    };
    database
        .read(move |connection| match target {
            Target::Series => {
                let page = search_page(connection, &search, &request)?;
                search_findings(connection, Some(&search.text), &page.items)?;
                Ok(page.next)
            }
            Target::Chapters => {
                search_chapters(connection, &search, &request).map(|page| page.next)
            }
        })
        .await
        .unwrap()
}

async fn count(database: &Database, target: Target, search: SeriesSearch) {
    database
        .read(move |connection| match target {
            Target::Series => search_count(connection, &search).map(drop),
            Target::Chapters => search_chapters_count(connection, &search).map(drop),
        })
        .await
        .unwrap();
}
