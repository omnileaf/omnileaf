#![expect(
    clippy::unwrap_used,
    reason = "the test builds its own scratch library, so a failed set-up should stop it"
)]

mod library_seed;
mod speed;
mod support;

use std::{num::NonZeroUsize, path::PathBuf, time::Duration};

use omnileaf_db::{
    Database,
    catalog::{
        Cursor, Inclusion, NewRoot, PageRequest, PageSize, RootId, RootKind, RootLocator,
        SeriesFilter, SeriesFormat, SeriesListing, SeriesOrder, SeriesSection, SeriesSort,
        add_root, category_series_count, category_series_page, categoryless_series_count,
        categoryless_series_page, hidden_series_count, library_roots, mark_root_unavailable,
        missing_roots, section_series_ids, section_series_page, series_count, series_page,
        series_place, show_root_while_missing,
    },
};
use omnileaf_sync_proto::{CategoryId, SeriesId};
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget};
use rusqlite::Transaction;
use speed::add_generated_series;
use support::{ScratchFolder, library_config};

const BOOK_TITLES: [&str; 10] = [
    "Volume 01",
    "Volume 02",
    "Volume 03",
    "Volume 04",
    "Volume 05",
    "Volume 06",
    "Volume 07",
    "Volume 08",
    "Volume 09",
    "Volume 10",
];
const EVERY_HUNDREDTH_FINISHED: u32 = 100;
const EVERY_TENTH_STARTED: u32 = 10;
const EVERY_HUNDREDTH_FORGOTTEN: u32 = 100;
const FORGOTTEN_REMAINDER: u32 = 1;
const READ_LONG_AGO_MS: i64 = 1_000;
const READ_LATELY_MS: i64 = 2_000;
const SESSION_PAGE_COUNT: u32 = 24;
const EVERY_HUNDREDTH_COPIED: u32 = 100;
const COPIED_REMAINDER: u32 = 2;
const COPIES_FOLDER: &str = "/media/Copies";
const SHELF_FOLDER: &str = "/media/Shelf";
const EVERY_HUNDREDTH_IN_A_RARE_LANGUAGE: u32 = 100;
const RARE_LANGUAGE_REMAINDER: u32 = 3;
const RARE_LANGUAGE: &str = "ja";
const EVERY_HUNDREDTH_MANGA: u32 = 100;
const MANGA_REMAINDER: u32 = 6;
const EVERY_HUNDREDTH_BOOKMARKED: u32 = 100;
const BOOKMARKED_REMAINDER: u32 = 8;
const EVERY_HUNDREDTH_TAGGED_RARE: u32 = 100;
const RARE_TAG_REMAINDER: u32 = 5;
const RARE_TAG: &str = "storms";
const EVERY_FIFTH_TAGGED_COMMON: u32 = 5;
const COMMON_TAG: &str = "harbour";
const EVERY_HUNDREDTH_RATED_ADULT: u32 = 100;
const RATED_ADULT_REMAINDER: u32 = 4;
const EVERY_HUNDREDTH_IN_A_RARE_CATEGORY: u32 = 100;
const EVERY_TENTH_IN_A_COMMON_CATEGORY: u32 = 10;
const RARE_CATEGORY: &str = "Rare shelf";
const COMMON_CATEGORY: &str = "Common shelf";
const LONG_BOOK_PAGES: u32 = 200;
const EVERY_HUNDREDTH_QUICK: u32 = 100;
const QUICK_REMAINDER: u32 = 7;
const QUICK_BOOK_PAGES: u32 = 5;
const EVERY_TENTH_BRIEF: u32 = 10;
const BRIEF_REMAINDER: u32 = 7;
const BRIEF_BOOK_PAGES: u32 = 10;
const QUICK_PAGES_LEFT: u32 = 60;
const BRIEF_PAGES_LEFT: u32 = 120;
const PAGE_SIZE: u16 = 100;
const MISSING_SINCE_MS: i64 = 1_790_000_000_000;
const SAMPLES: usize = 40;
const BUDGET: Duration = Duration::from_millis(2);
const CROWDED_BUDGET: Duration = Duration::from_millis(4);
const PLACE_BUDGET: Duration = Duration::from_millis(10);
const WHOLE_LIBRARY_BUDGET: Duration = Duration::from_millis(100);
const MISSING_FOLDER_COUNT_BUDGET: Duration = Duration::from_micros(500);
/// A tag on a tenth or a fifth of the library is too common to sort only its series and too rare to stop soon in walking past the rest, so its page is the slowest a tag filter reads.
const EVERY_TENTH_TAGGED_CROWDED: u32 = 10;
const CROWDED_TAG: &str = "lantern";

const SORTS: [SeriesSort; 4] = [
    SeriesSort::ascending(SeriesOrder::Title),
    SeriesSort::descending(SeriesOrder::Title),
    SeriesSort::ascending(SeriesOrder::DateAdded),
    SeriesSort::descending(SeriesOrder::DateAdded),
];

const EVERY_SORT: [SeriesSort; 12] = [
    SeriesSort::ascending(SeriesOrder::Title),
    SeriesSort::descending(SeriesOrder::Title),
    SeriesSort::ascending(SeriesOrder::DateAdded),
    SeriesSort::descending(SeriesOrder::DateAdded),
    SeriesSort::ascending(SeriesOrder::LastRead),
    SeriesSort::descending(SeriesOrder::LastRead),
    SeriesSort::ascending(SeriesOrder::LastUpdated),
    SeriesSort::descending(SeriesOrder::LastUpdated),
    SeriesSort::ascending(SeriesOrder::UnreadCount),
    SeriesSort::descending(SeriesOrder::UnreadCount),
    SeriesSort::ascending(SeriesOrder::TimeLeft),
    SeriesSort::descending(SeriesOrder::TimeLeft),
];

fn crowded_tags() -> [SeriesFilter; 2] {
    [CROWDED_TAG, COMMON_TAG].map(|tag| SeriesFilter::NONE.with_tags(vec![tag.to_owned()]))
}

/// No filter, and each condition alone either way, which takes in the filters matching a hundredth of the library and so reading furthest for a page.
fn filters() -> [SeriesFilter; 18] {
    [
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_unread(Inclusion::Only),
        SeriesFilter::NONE.with_unread(Inclusion::Hide),
        SeriesFilter::NONE.with_started(Inclusion::Only),
        SeriesFilter::NONE.with_started(Inclusion::Hide),
        SeriesFilter::NONE.with_finished(Inclusion::Only),
        SeriesFilter::NONE.with_finished(Inclusion::Hide),
        SeriesFilter::NONE.with_last_read_before_ms(Some(READ_LATELY_MS)),
        SeriesFilter::NONE.with_duplicates(Inclusion::Only),
        SeriesFilter::NONE.with_languages(vec![RARE_LANGUAGE.to_owned()]),
        SeriesFilter::NONE.with_adult(Inclusion::Only, true),
        SeriesFilter::NONE.with_adult(Inclusion::Hide, true),
        SeriesFilter::NONE.with_tags(vec![RARE_TAG.to_owned()]),
        SeriesFilter::NONE.with_formats(vec![SeriesFormat::Manga]),
        SeriesFilter::NONE.with_formats(vec![SeriesFormat::Comic]),
        SeriesFilter::NONE.with_bookmarked(Inclusion::Only),
        SeriesFilter::NONE.with_bookmarked(Inclusion::Hide),
        SeriesFilter::NONE.with_pages_left_at_most(Some(QUICK_PAGES_LEFT)),
    ]
}

fn brief_reads() -> [SeriesFilter; 1] {
    [SeriesFilter::NONE.with_pages_left_at_most(Some(BRIEF_PAGES_LEFT))]
}

#[tokio::test]
async fn stores_the_copies_folder_as_the_app_stores_a_folder() {
    let folder = ScratchFolder::new("copies-folder-stored");
    let database = Database::open(&library_config(&folder)).unwrap();

    let roots = database
        .write(|transaction| {
            store_first_books_twice(transaction, EVERY_HUNDREDTH_COPIED, COPIED_REMAINDER)?;
            library_roots(
                transaction,
                &PageRequest {
                    after: None,
                    size: PageSize::try_from(PAGE_SIZE).unwrap(),
                },
            )
        })
        .await
        .unwrap();

    assert_eq!(
        roots
            .items
            .into_iter()
            .map(|root| root.locator)
            .collect::<Vec<_>>(),
        [RootLocator::Path(PathBuf::from(COPIES_FOLDER))]
    );
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_sorted_and_filtered_page_of_10_000_series_within_2_ms_at_p95() {
    let trial = trial_of("a sorted and filtered page of 100 from 10,000 series");
    let started_trial =
        trial_of("a sorted page of 100 of the series already started from 10,000 series");
    let folder = ScratchFolder::new("filtered-page-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for sort in SORTS {
        for filter in filters() {
            let listing = SeriesListing { sort, filter };
            let measuring = if listing.filter.started == Inclusion::Only {
                &started_trial
            } else {
                &trial
            };
            let outcome = measuring
                .run(
                    async |_| None,
                    async |after| {
                        *after = read_page(&database, listing.clone(), after.take()).await;
                    },
                )
                .await;
            eprintln!("{listing:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{listing:?}: {outcome}"));
            }
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn places_the_last_series_in_each_order_among_10_000_through_each_filter_within_10_ms_at_p95()
{
    let trial = trial_within("the place of the last of 10,000 series", PLACE_BUDGET);
    let folder = ScratchFolder::new("series-place-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for sort in EVERY_SORT {
        let last = last_series(&database, sort).await;
        for filter in filters() {
            let listing = SeriesListing { sort, filter };
            let outcome = trial
                .run(
                    async |_| (),
                    async |()| place(&database, listing.clone(), last).await,
                )
                .await;
            eprintln!("{listing:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{listing:?}: {outcome}"));
            }
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_sorted_page_of_10_000_series_in_a_missing_folder_within_2_ms_at_p95() {
    let trial = trial_of("a sorted page of 100 from 10,000 series in a missing folder");
    let folder = ScratchFolder::new("missing-folder-page-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    database
        .write(|transaction| {
            transaction.execute(
                "UPDATE library_root SET unavailable_since_ms = ?1, shows_while_missing = 1",
                [MISSING_SINCE_MS],
            )?;
            Ok(())
        })
        .await
        .unwrap();

    let mut over_budget = Vec::new();
    for sort in SORTS {
        let listing = SeriesListing {
            sort,
            filter: SeriesFilter::NONE,
        };
        let outcome = trial
            .run(
                async |_| None,
                async |after| {
                    *after = read_page(&database, listing.clone(), after.take()).await;
                },
            )
            .await;
        eprintln!("{listing:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{listing:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_the_ids_of_10_000_series_beside_a_missing_folder_within_2_ms_at_p95() {
    let trial = trial_of("the ids of 10,000 series beside a missing folder");
    let folder = ScratchFolder::new("missing-folder-ids-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    store_every_book(&database).await;
    let copies = lose_copies_folder(&database).await;

    let mut over_budget = Vec::new();
    for shows_while_missing in [false, true] {
        database
            .write(move |transaction| {
                show_root_while_missing(transaction, copies, shows_while_missing)
            })
            .await
            .unwrap();
        let outcome = trial
            .run(
                async |_| (),
                async |()| read_ids(&database, SeriesSection::All, SeriesFilter::NONE).await,
            )
            .await;
        eprintln!("shown while missing {shows_while_missing}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!(
                "shown while missing {shows_while_missing}: {outcome}"
            ));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

/// Puts every book in one folder, since the generated library gives only its copied books a file and a series with no file is never in a missing folder.
async fn store_every_book(database: &Database) {
    database
        .write(|transaction| {
            add_root(
                transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path(PathBuf::from(SHELF_FOLDER)),
                    added_at_ms: 0,
                },
            )?;
            transaction.execute(
                "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                SELECT book.id, (SELECT max(id) FROM library_root),
                    CAST(series.title || '/' || book.title AS BLOB), 1, 0
                FROM book JOIN series ON series.local_id = book.series_local_id",
                [],
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

async fn lose_copies_folder(database: &Database) -> RootId {
    database
        .write(|transaction| {
            let lost = library_roots(
                transaction,
                &PageRequest {
                    after: None,
                    size: PageSize::try_from(PAGE_SIZE).unwrap(),
                },
            )?
            .items
            .into_iter()
            .find(|root| root.locator == RootLocator::Path(PathBuf::from(COPIES_FOLDER)))
            .unwrap()
            .id;
            mark_root_unavailable(transaction, lost, MISSING_SINCE_MS)?;
            Ok(lost)
        })
        .await
        .unwrap()
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_a_tag_on_a_tenth_or_a_fifth_of_10_000_series_within_4_ms_at_p95()
 {
    let trial = trial_within(
        "a page of 100 or a count of the series carrying a tag on a tenth or a fifth of 10,000 series",
        CROWDED_BUDGET,
    );
    let folder = ScratchFolder::new("mid-band-tag-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for sort in SORTS {
        for filter in crowded_tags() {
            let listing = SeriesListing { sort, filter };
            let outcome = trial
                .run(
                    async |_| None,
                    async |after| {
                        *after = read_page(&database, listing.clone(), after.take()).await;
                    },
                )
                .await;
            eprintln!("{listing:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{listing:?}: {outcome}"));
            }
        }
    }
    for filter in crowded_tags() {
        let outcome = trial
            .run(
                async |_| (),
                async |()| count(&database, filter.clone()).await,
            )
            .await;
        eprintln!("{filter:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{filter:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_the_series_with_few_pages_left_on_a_tenth_of_10_000_series_within_2_ms_at_p95()
 {
    let trial =
        trial_of("a page of 100 or a count of a tenth of 10,000 series with few pages left");
    let folder = ScratchFolder::new("mid-band-pages-left-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for sort in SORTS {
        for filter in brief_reads() {
            let listing = SeriesListing { sort, filter };
            let outcome = trial
                .run(
                    async |_| None,
                    async |after| {
                        *after = read_page(&database, listing.clone(), after.take()).await;
                    },
                )
                .await;
            eprintln!("{listing:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{listing:?}: {outcome}"));
            }
        }
    }
    for filter in brief_reads() {
        let outcome = trial
            .run(
                async |_| (),
                async |()| count(&database, filter.clone()).await,
            )
            .await;
        eprintln!("{filter:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{filter:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn counts_the_series_a_missing_folder_of_10_000_hides_within_500_us_at_p95() {
    let trial = trial_within(
        "a count of the series hidden by a missing folder of 10,000 series",
        MISSING_FOLDER_COUNT_BUDGET,
    );
    let folder = ScratchFolder::new("missing-folder-count-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    database
        .write(|transaction| {
            transaction.execute(
                "UPDATE library_root SET unavailable_since_ms = ?1",
                [MISSING_SINCE_MS],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    let roots = database.read(missing_roots).await.unwrap();

    let mut over_budget = Vec::new();
    for root in roots {
        let outcome = trial
            .run(
                async |_| (),
                async |()| {
                    let hidden = database
                        .read(move |connection| hidden_series_count(connection, Some(root.id)))
                        .await
                        .unwrap();
                    assert!(hidden > 0);
                },
            )
            .await;
        eprintln!("{:?}: {outcome}", root.id);
        if !outcome.is_within_budget() {
            over_budget.push(format!("{:?}: {outcome}", root.id));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn counts_the_filtered_series_of_10_000_within_2_ms_at_p95() {
    let trial = trial_of("a filtered count of 10,000 series");
    let folder = ScratchFolder::new("filtered-count-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for filter in filters() {
        let outcome = trial
            .run(
                async |_| (),
                async |()| count(&database, filter.clone()).await,
            )
            .await;
        eprintln!("{filter:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{filter:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_a_category_of_a_hundredth_or_a_tenth_of_10_000_series_within_4_ms_at_p95()
 {
    let trial = trial_within(
        "a page of 100 or a count of the series in a category of a hundredth or a tenth of 10,000 series",
        CROWDED_BUDGET,
    );
    let folder = ScratchFolder::new("category-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    add_generated_categories(&database).await;

    let mut over_budget = Vec::new();
    for category in
        [RARE_CATEGORY, COMMON_CATEGORY].map(|name| CategoryId::from_name(name).unwrap())
    {
        for sort in SORTS {
            for filter in [
                SeriesFilter::NONE,
                SeriesFilter::NONE.with_unread(Inclusion::Only),
            ] {
                let listing = SeriesListing { sort, filter };
                let outcome = trial
                    .run(
                        async |_| None,
                        async |after| {
                            *after = read_category_page(
                                &database,
                                category,
                                listing.clone(),
                                after.take(),
                            )
                            .await;
                        },
                    )
                    .await;
                eprintln!("{category} {listing:?}: {outcome}");
                if !outcome.is_within_budget() {
                    over_budget.push(format!("{category} {listing:?}: {outcome}"));
                }
            }
        }
        let filter = SeriesFilter::NONE.with_unread(Inclusion::Only);
        let outcome = trial
            .run(
                async |_| (),
                async |()| count_category(&database, category, filter.clone()).await,
            )
            .await;
        eprintln!("{category} count: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{category} count: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_the_ids_of_the_filtered_series_of_10_000_within_2_ms_at_p95() {
    let trial = trial_of("the ids of the filtered series of 10,000");
    let folder = ScratchFolder::new("filtered-ids-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for filter in filters() {
        let outcome = trial
            .run(
                async |_| (),
                async |()| read_ids(&database, SeriesSection::All, filter.clone()).await,
            )
            .await;
        eprintln!("{filter:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{filter:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_the_ids_of_a_category_of_a_hundredth_or_a_tenth_of_10_000_series_within_4_ms_at_p95()
{
    let trial = trial_within(
        "the ids of the series in a category of a hundredth or a tenth of 10,000 series",
        CROWDED_BUDGET,
    );
    let folder = ScratchFolder::new("category-ids-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;
    add_generated_categories(&database).await;

    let mut over_budget = Vec::new();
    for category in
        [RARE_CATEGORY, COMMON_CATEGORY].map(|name| CategoryId::from_name(name).unwrap())
    {
        for filter in [
            SeriesFilter::NONE,
            SeriesFilter::NONE.with_unread(Inclusion::Only),
        ] {
            let outcome = trial
                .run(
                    async |_| (),
                    async |()| {
                        read_ids(&database, SeriesSection::Category(category), filter.clone())
                            .await;
                    },
                )
                .await;
            eprintln!("{category} {filter:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{category} {filter:?}: {outcome}"));
            }
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

async fn read_ids(database: &Database, section: SeriesSection, filter: SeriesFilter) {
    database
        .read(move |connection| section_series_ids(connection, &section, &filter))
        .await
        .unwrap();
}

const SHELF: &str = "Shelf";
const CATEGORISED_SHARES: [Categorised; 3] = [
    Categorised::EveryTenth,
    Categorised::AllButEverySixth,
    Categorised::AllButEveryHundredth,
];

#[derive(Clone, Copy, Debug)]
enum Categorised {
    EveryTenth,
    AllButEverySixth,
    AllButEveryHundredth,
}

impl Categorised {
    const fn condition(self) -> &'static str {
        match self {
            Self::EveryTenth => "added_at_ms % 10 = 0",
            Self::AllButEverySixth => "added_at_ms % 6 != 0",
            Self::AllButEveryHundredth => "added_at_ms % 100 != 0",
        }
    }
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_the_series_in_no_category_with_a_tenth_five_sixths_or_all_but_a_hundredth_of_10_000_in_one_within_4_ms_at_p95()
 {
    let trial = trial_within(
        "a page of 100 or a count of the series in no category, with a tenth, five sixths or all but a hundredth of 10,000 series in one",
        CROWDED_BUDGET,
    );

    let mut over_budget = Vec::new();
    for categorised in CATEGORISED_SHARES {
        let folder = ScratchFolder::new(&format!("categoryless-speed-{categorised:?}"));
        let database = Database::open(&library_config(&folder)).unwrap();
        add_generated_library(&database).await;
        put_in_a_category(&database, categorised).await;
        for sort in SORTS {
            for filter in [
                SeriesFilter::NONE,
                SeriesFilter::NONE.with_unread(Inclusion::Only),
            ] {
                let listing = SeriesListing { sort, filter };
                let outcome = trial
                    .run(
                        async |_| None,
                        async |after| {
                            *after =
                                read_categoryless_page(&database, listing.clone(), after.take())
                                    .await;
                        },
                    )
                    .await;
                eprintln!("{categorised:?} {listing:?}: {outcome}");
                if !outcome.is_within_budget() {
                    over_budget.push(format!("{categorised:?} {listing:?}: {outcome}"));
                }
            }
        }
        let filter = SeriesFilter::NONE.with_unread(Inclusion::Only);
        let outcome = trial
            .run(
                async |_| (),
                async |()| count_categoryless(&database, filter.clone()).await,
            )
            .await;
        eprintln!("{categorised:?} count: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{categorised:?} count: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

async fn put_in_a_category(database: &Database, categorised: Categorised) {
    let shelf = CategoryId::from_name(SHELF).unwrap();
    database
        .write(move |transaction| {
            transaction.execute(
                "INSERT INTO category (category_id, name, position) VALUES (?1, ?2, 0)",
                (shelf.as_bytes(), SHELF),
            )?;
            transaction.execute(
                &format!(
                    "INSERT INTO series_category (series_id, category_id)
                    SELECT id, ?1 FROM series WHERE {}",
                    categorised.condition()
                ),
                [shelf.as_bytes()],
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

async fn read_categoryless_page(
    database: &Database,
    listing: SeriesListing,
    after: Option<Cursor>,
) -> Option<Cursor> {
    let request = PageRequest {
        after,
        size: PageSize::try_from(PAGE_SIZE).unwrap(),
    };
    database
        .read(move |connection| categoryless_series_page(connection, &listing, &request))
        .await
        .unwrap()
        .next
}

async fn count_categoryless(database: &Database, filter: SeriesFilter) {
    database
        .read(move |connection| categoryless_series_count(connection, &filter))
        .await
        .unwrap();
}

async fn add_generated_categories(database: &Database) {
    database
        .write(|transaction| {
            for (name, every) in [
                (RARE_CATEGORY, EVERY_HUNDREDTH_IN_A_RARE_CATEGORY),
                (COMMON_CATEGORY, EVERY_TENTH_IN_A_COMMON_CATEGORY),
            ] {
                transaction.execute(
                    "INSERT INTO series_category (series_id, category_id)
                    SELECT id, ?1 FROM series WHERE added_at_ms % ?2 = 0",
                    (CategoryId::from_name(name).unwrap().as_bytes(), every),
                )?;
            }
            Ok(())
        })
        .await
        .unwrap();
}

async fn read_category_page(
    database: &Database,
    category: CategoryId,
    listing: SeriesListing,
    after: Option<Cursor>,
) -> Option<Cursor> {
    let request = PageRequest {
        after,
        size: PageSize::try_from(PAGE_SIZE).unwrap(),
    };
    database
        .read(move |connection| category_series_page(connection, category, &listing, &request))
        .await
        .unwrap()
        .next
}

async fn count_category(database: &Database, category: CategoryId, filter: SeriesFilter) {
    database
        .read(move |connection| category_series_count(connection, category, &filter))
        .await
        .unwrap();
}

/// Forgotten and stored-twice series that are too many to sort on their own, all finished, beside thousands of unstarted series that hold none of them.
const CROWDED_SMART_FILTERS: [SeriesFilter; 2] = [
    SeriesFilter::NONE.with_last_read_before_ms(Some(READ_LATELY_MS)),
    SeriesFilter::NONE.with_duplicates(Inclusion::Only),
];
const EVERY_TENTH_FINISHED: u32 = 10;
const EVERY_TWENTIETH: u32 = 20;
const EVERY_TWENTIETH_REMAINDER: u32 = 0;
const UNSTARTED_QUICK_REMAINDER: u32 = 7;

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_of_500_smart_matches_among_9_000_unstarted_series_within_2_ms_at_p95() {
    let trial =
        trial_of("a page of 100 of 500 finished smart matches beside 9,000 unstarted series");
    let folder = ScratchFolder::new("crowded-smart-filter-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_library_with_finished_smart_matches(&database).await;

    let mut over_budget = Vec::new();
    for sort in SORTS {
        for filter in CROWDED_SMART_FILTERS {
            let listing = SeriesListing { sort, filter };
            let outcome = trial
                .run(
                    async |_| None,
                    async |after| {
                        *after = read_page(&database, listing.clone(), after.take()).await;
                    },
                )
                .await;
            eprintln!("{listing:?}: {outcome}");
            if !outcome.is_within_budget() {
                over_budget.push(format!("{listing:?}: {outcome}"));
            }
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

const QUICK_READS: SeriesFilter =
    SeriesFilter::NONE.with_pages_left_at_most(Some(QUICK_PAGES_LEFT));

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_500_quick_reads_in_progress_among_9_000_long_unstarted_series_within_2_ms_at_p95()
 {
    let trial = trial_of(
        "a page of 100 or a count of 500 partly read quick reads beside 9,000 long unstarted series",
    );
    let folder = ScratchFolder::new("crowded-quick-reads-in-progress-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_library_with_quick_reads_in_progress(&database).await;

    assert_within_budget(&trial, &database, QUICK_READS).await;
}

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_each_page_and_count_of_500_quick_reads_among_9_000_long_unstarted_series_within_2_ms_at_p95()
 {
    let trial = trial_of(
        "a page of 100 or a count of 500 unstarted quick reads beside 8,500 long unstarted series",
    );
    let folder = ScratchFolder::new("crowded-unstarted-quick-reads-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_library_with_unstarted_quick_reads(&database).await;

    assert_within_budget(&trial, &database, QUICK_READS).await;
}

#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
async fn assert_within_budget(trial: &SpeedTrial, database: &Database, filter: SeriesFilter) {
    let mut over_budget = Vec::new();
    for sort in SORTS {
        let listing = SeriesListing {
            sort,
            filter: filter.clone(),
        };
        let outcome = trial
            .run(
                async |_| None,
                async |after| {
                    *after = read_page(database, listing.clone(), after.take()).await;
                },
            )
            .await;
        eprintln!("{listing:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{listing:?}: {outcome}"));
        }
    }
    let outcome = trial
        .run(
            async |_| (),
            async |()| count(database, filter.clone()).await,
        )
        .await;
    eprintln!("{filter:?}: {outcome}");
    if !outcome.is_within_budget() {
        over_budget.push(format!("{filter:?}: {outcome}"));
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

async fn add_library_with_quick_reads_in_progress(database: &Database) {
    add_generated_series(database, &BOOK_TITLES).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0 AND book.title = ?2",
                (EVERY_TENTH_STARTED, BOOK_TITLES[0]),
            )?;
            count_pages(transaction, EVERY_TWENTIETH, EVERY_TWENTIETH_REMAINDER)?;
            Ok(())
        })
        .await
        .unwrap();
}

async fn add_library_with_unstarted_quick_reads(database: &Database) {
    add_generated_series(database, &BOOK_TITLES).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0",
                [EVERY_TENTH_FINISHED],
            )?;
            count_pages(transaction, EVERY_TWENTIETH, UNSTARTED_QUICK_REMAINDER)?;
            Ok(())
        })
        .await
        .unwrap();
}

fn count_pages(
    transaction: &Transaction<'_>,
    every_quick: u32,
    quick_remainder: u32,
) -> rusqlite::Result<()> {
    transaction.execute(
        "UPDATE book SET page_count = CASE
            WHEN series.added_at_ms % ?1 = ?2 THEN ?3 ELSE ?4 END
        FROM series WHERE series.local_id = book.series_local_id",
        (
            every_quick,
            quick_remainder,
            QUICK_BOOK_PAGES,
            LONG_BOOK_PAGES,
        ),
    )?;
    Ok(())
}

/// Finishes every tenth series, and of those reads every other one long ago and stores its first book twice.
async fn add_library_with_finished_smart_matches(database: &Database) {
    add_generated_series(database, &BOOK_TITLES).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0",
                [EVERY_TENTH_FINISHED],
            )?;
            transaction.execute(
                "INSERT INTO reading_session (
                    book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count
                )
                SELECT book.id, ?2, ?2, 0, 0, ?3
                FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0 AND book.title = ?4",
                (
                    EVERY_TENTH_FINISHED,
                    READ_LONG_AGO_MS,
                    SESSION_PAGE_COUNT,
                    BOOK_TITLES[0],
                ),
            )?;
            transaction.execute(
                "UPDATE reading_session SET ended_at_ms = ?1, started_at_ms = ?1
                WHERE book_id IN (
                    SELECT book.id FROM book JOIN series ON series.local_id = book.series_local_id
                    WHERE series.added_at_ms % ?2 != ?3
                )",
                (READ_LATELY_MS, EVERY_TWENTIETH, EVERY_TWENTIETH_REMAINDER),
            )?;
            store_first_books_twice(transaction, EVERY_TWENTIETH, EVERY_TWENTIETH_REMAINDER)?;
            Ok(())
        })
        .await
        .unwrap();
}

fn trial_of(measured: &'static str) -> SpeedTrial {
    trial_within(measured, BUDGET)
}

fn trial_within(measured: &'static str, budget: Duration) -> SpeedTrial {
    SpeedTrial {
        measured,
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(budget),
    }
}

async fn add_generated_library(database: &Database) {
    add_generated_series(database, &BOOK_TITLES).await;
    database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = 0
                    OR (series.added_at_ms % ?2 = 0 AND book.title = ?3)",
                (
                    EVERY_HUNDREDTH_FINISHED,
                    EVERY_TENTH_STARTED,
                    BOOK_TITLES[0],
                ),
            )?;
            transaction.execute(
                "INSERT INTO reading_session (
                    book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count
                )
                SELECT book.id, ended_at_ms, ended_at_ms, 0, 0, ?1
                FROM (
                    SELECT book.id, CASE WHEN series.added_at_ms % ?2 = ?3 THEN ?4 ELSE ?5 END
                        AS ended_at_ms
                    FROM book JOIN series ON series.local_id = book.series_local_id
                    WHERE book.title = ?6
                ) AS book",
                (
                    SESSION_PAGE_COUNT,
                    EVERY_HUNDREDTH_FORGOTTEN,
                    FORGOTTEN_REMAINDER,
                    READ_LONG_AGO_MS,
                    READ_LATELY_MS,
                    BOOK_TITLES[0],
                ),
            )?;
            store_first_books_twice(transaction, EVERY_HUNDREDTH_COPIED, COPIED_REMAINDER)?;
            transaction.execute(
                "UPDATE series SET language = ?3, language_source = 'files'
                WHERE added_at_ms % ?1 = ?2",
                (
                    EVERY_HUNDREDTH_IN_A_RARE_LANGUAGE,
                    RARE_LANGUAGE_REMAINDER,
                    RARE_LANGUAGE,
                ),
            )?;
            transaction.execute(
                "UPDATE series SET adult_rated_books = 1 WHERE added_at_ms % ?1 = ?2",
                (EVERY_HUNDREDTH_RATED_ADULT, RATED_ADULT_REMAINDER),
            )?;
            transaction.execute(
                "INSERT INTO book_details (book_id, is_manga)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = ?2 AND book.title = ?3
                ON CONFLICT (book_id) DO UPDATE SET is_manga = 1",
                (EVERY_HUNDREDTH_MANGA, MANGA_REMAINDER, BOOK_TITLES[0]),
            )?;
            transaction.execute(
                "INSERT INTO book_bookmark (book_id, page)
                SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
                WHERE series.added_at_ms % ?1 = ?2 AND book.title = ?3",
                (
                    EVERY_HUNDREDTH_BOOKMARKED,
                    BOOKMARKED_REMAINDER,
                    BOOK_TITLES[0],
                ),
            )?;
            tag_first_books(
                transaction,
                RARE_TAG,
                (EVERY_HUNDREDTH_TAGGED_RARE, RARE_TAG_REMAINDER),
            )?;
            tag_first_books(transaction, COMMON_TAG, (EVERY_FIFTH_TAGGED_COMMON, 0))?;
            tag_first_books(transaction, CROWDED_TAG, (EVERY_TENTH_TAGGED_CROWDED, 1))?;
            transaction.execute(
                "UPDATE book SET page_count = CASE
                    WHEN series.added_at_ms % ?1 = ?2 THEN ?3
                    WHEN series.added_at_ms % ?4 = ?5 THEN ?6
                    ELSE ?7 END
                FROM series WHERE series.local_id = book.series_local_id",
                (
                    EVERY_HUNDREDTH_QUICK,
                    QUICK_REMAINDER,
                    QUICK_BOOK_PAGES,
                    EVERY_TENTH_BRIEF,
                    BRIEF_REMAINDER,
                    BRIEF_BOOK_PAGES,
                    LONG_BOOK_PAGES,
                ),
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

fn tag_first_books(
    transaction: &Transaction<'_>,
    tag: &str,
    (every, remainder): (u32, u32),
) -> rusqlite::Result<()> {
    transaction.execute(
        "INSERT OR IGNORE INTO book_details (book_id)
        SELECT book.id FROM book JOIN series ON series.local_id = book.series_local_id
        WHERE series.added_at_ms % ?1 = ?2 AND book.title = ?3",
        (every, remainder, BOOK_TITLES[0]),
    )?;
    transaction.execute(
        "INSERT INTO book_tag (book_id, kind, name)
        SELECT book.id, 'tag', ?4 FROM book JOIN series ON series.local_id = book.series_local_id
        WHERE series.added_at_ms % ?1 = ?2 AND book.title = ?3",
        (every, remainder, BOOK_TITLES[0], tag),
    )?;
    Ok(())
}

fn store_first_books_twice(
    transaction: &Transaction<'_>,
    every: u32,
    remainder: u32,
) -> Result<(), omnileaf_db::Error> {
    add_root(
        transaction,
        &NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from(COPIES_FOLDER)),
            added_at_ms: 0,
        },
    )?;
    transaction.execute(
        "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
        SELECT book.id, library_root.id, CAST(series.title || copy.name AS BLOB), 1, 0
        FROM book
        JOIN series ON series.local_id = book.series_local_id
        CROSS JOIN library_root
        CROSS JOIN (SELECT '/a.cbz' AS name UNION ALL SELECT '/b.cbz') AS copy
        WHERE series.added_at_ms % ?1 = ?2 AND book.title = ?3",
        (every, remainder, BOOK_TITLES[0]),
    )?;
    Ok(())
}

async fn read_page(
    database: &Database,
    listing: SeriesListing,
    after: Option<Cursor>,
) -> Option<Cursor> {
    let request = PageRequest {
        after,
        size: PageSize::try_from(PAGE_SIZE).unwrap(),
    };
    database
        .read(move |connection| series_page(connection, &listing, &request))
        .await
        .unwrap()
        .next
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn reads_10_000_series_in_one_page_within_100_ms_at_p95() {
    let trial = trial_within("one page of 10,000 series", WHOLE_LIBRARY_BUDGET);
    let folder = ScratchFolder::new("whole-library-speed");
    let database = Database::open(&library_config(&folder)).unwrap();
    add_generated_library(&database).await;

    let mut over_budget = Vec::new();
    for sort in SORTS {
        let outcome = trial
            .run(
                async |_| (),
                async |()| {
                    last_series(&database, sort).await;
                },
            )
            .await;
        eprintln!("{sort:?}: {outcome}");
        if !outcome.is_within_budget() {
            over_budget.push(format!("{sort:?}: {outcome}"));
        }
    }

    assert_eq!(over_budget, Vec::<String>::new());
}

async fn last_series(database: &Database, sort: SeriesSort) -> SeriesId {
    database
        .read(move |connection| {
            section_series_page(
                connection,
                &SeriesSection::All,
                &SeriesListing::unfiltered(sort),
                &PageRequest {
                    after: None,
                    size: PageSize::through(speed::SERIES_COUNT),
                },
            )
        })
        .await
        .unwrap()
        .items
        .last()
        .unwrap()
        .id
}

async fn place(database: &Database, listing: SeriesListing, series: SeriesId) {
    database
        .read(move |connection| series_place(connection, &SeriesSection::All, &listing, series))
        .await
        .unwrap();
}

async fn count(database: &Database, filter: SeriesFilter) {
    database
        .read(move |connection| series_count(connection, &filter))
        .await
        .unwrap();
}
