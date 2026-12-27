#![expect(
    clippy::unwrap_used,
    reason = "the test builds its own scratch library, so a failed set-up should stop it"
)]

mod support;

use std::{
    num::NonZeroUsize,
    path::{Path, PathBuf},
    time::Duration,
};

use omnileaf_db::{
    Database,
    catalog::{
        BookDetails, BookFile, BookPerson, NewRoot, NewSeries, PersonRole, RootId, RootKind,
        RootLocator, ScannedBook, SeriesFolder, SeriesNaming, Sourced, StandInKind, ValueSource,
        add_root, number_library_stand_ins, number_stand_ins, record_scanned_books, series_titles,
        shown_root_names, stand_in_numbers,
    },
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry};
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget};
use support::{ScratchFolder, library_config};

const SERIES: u32 = 10_000;
const BOOKS_PER_SERIES: u32 = 10;
const SERIES_PER_WRITE: u32 = 500;
const PEOPLE: u32 = 2_000;
const TAGS: u32 = 300;
const SHOWN_NAMES: u32 = 100;
const FILES_ASKED: u32 = 20;
const ADDED_AT_MS: i64 = 1_790_000_000_000;
const LINKED_FOLDER: &str = "Sample Library";
const FIRST_NUMBERING_BUDGET: Duration = Duration::from_millis(200);
const REFRESH_BUDGET: Duration = Duration::from_millis(90);
const REPORT_BUDGET: Duration = Duration::from_millis(70);
const PRUNE_BUDGET: Duration = Duration::from_millis(90);
const SAMPLES: usize = 5;
const FORGET_EVERY_STAND_IN: &str = "DELETE FROM stand_in; DELETE FROM stand_in_last_number;";
const PRUNE_IS_DUE: &str = "UPDATE stand_in_prune SET is_due = 1";

fn series_folder(series: u32) -> String {
    format!("Sample Series {series:05}")
}

fn person(series: u32, at: u32) -> String {
    format!("Author {:04}", (series * 7 + at * 13) % PEOPLE)
}

fn tag(series: u32, at: u32) -> String {
    format!("Tag {:03}", (series * 11 + at * 17) % TAGS)
}

fn scanned(root: RootId, series: u32, book: u32) -> ScannedBook {
    let folder = series_folder(series);
    let new_series = NewSeries::folder(
        SeriesFolder {
            linked_folder: LINKED_FOLDER,
            location: Path::new(&folder),
        },
        SeriesNaming {
            title: Sourced {
                value: folder.clone(),
                source: ValueSource::FolderName,
            },
            year: None,
        },
        ADDED_AT_MS,
    )
    .unwrap();
    ScannedBook {
        series: new_series,
        named_series: None,
        fingerprint: Fingerprint::pmf1([ImageEntry {
            crc32: series * BOOKS_PER_SERIES + book,
            size: 1,
        }])
        .unwrap(),
        title: format!("Volume {book:02}"),
        added_at_ms: ADDED_AT_MS,
        page_count: 24,
        details: Some(BookDetails {
            people: (0..2)
                .map(|at| BookPerson {
                    role: PersonRole::Writer,
                    name: person(series, at),
                })
                .collect(),
            tags: (0..3).map(|at| tag(series, at)).collect(),
            ..BookDetails::default()
        }),
        file: BookFile {
            root,
            location: PathBuf::from(&folder).join(format!("Volume {book:02}.cbz")),
            size_bytes: 1_000,
            modified_at_ms: ADDED_AT_MS,
        },
        numbering: None,
        name_language: None,
    }
}

async fn library_of_100_000_books(name: &str) -> (Database, ScratchFolder) {
    let folder = ScratchFolder::new(name);
    let database = Database::open(&library_config(&folder)).unwrap();
    let root = database
        .write(|transaction| {
            add_root(
                transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path(PathBuf::from("/media").join(LINKED_FOLDER)),
                    added_at_ms: ADDED_AT_MS,
                },
            )
        })
        .await
        .unwrap();
    for first in (0..SERIES).step_by(SERIES_PER_WRITE as usize) {
        let books: Vec<ScannedBook> = (first..first + SERIES_PER_WRITE)
            .flat_map(|series| (0..BOOKS_PER_SERIES).map(move |book| scanned(root, series, book)))
            .collect();
        database
            .write(move |transaction| record_scanned_books(transaction, &books))
            .await
            .unwrap();
    }
    (database, folder)
}

fn shown_names() -> Vec<String> {
    (0..SHOWN_NAMES).map(|at| person(at, 0)).collect()
}

fn trial(measured: &'static str, budget: Duration) -> SpeedTrial {
    SpeedTrial {
        measured,
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(SAMPLES).unwrap(),
            statistic: Statistic::Median,
        },
        budget: TimingBudget::from_env(budget),
    }
}

async fn forget_every_stand_in(database: &Database) {
    database
        .write(|transaction| Ok(transaction.execute_batch(FORGET_EVERY_STAND_IN)?))
        .await
        .unwrap();
}

async fn number_the_library(database: &Database) {
    database
        .write(|transaction| {
            number_library_stand_ins(transaction, &StandInKind::HELD_BY_THE_LIBRARY)
        })
        .await
        .unwrap();
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn numbers_screenshot_mode_s_stand_ins_for_100_000_books_within_budget() {
    let (database, _folder) = library_of_100_000_books("stand-ins-speed").await;

    let first = trial(
        "numbering every name of 100,000 books for the first time",
        FIRST_NUMBERING_BUDGET,
    )
    .run_isolated(
        async |_| (),
        async |()| forget_every_stand_in(&database).await,
        async |(), ()| number_the_library(&database).await,
    )
    .await;
    eprintln!("{first}");

    number_the_library(&database).await;
    let refresh = trial(
        "bringing the numbers up to date after a change and giving 100 of them",
        REFRESH_BUDGET,
    )
    .run(
        async |_| (),
        async |()| {
            database
                .write(|transaction| {
                    number_library_stand_ins(transaction, &StandInKind::HELD_BY_THE_LIBRARY)?;
                    stand_in_numbers(transaction, StandInKind::Person, &shown_names())
                })
                .await
                .unwrap();
        },
    )
    .await;
    eprintln!("{refresh}");

    let report = trial(
        "the stand-ins of a report's log lines for 10,000 series",
        REPORT_BUDGET,
    )
    .run(
        async |_| (),
        async |()| {
            database
                .write(|transaction| {
                    number_library_stand_ins(
                        transaction,
                        &[StandInKind::Series, StandInKind::Folder],
                    )?;
                    let ids: Vec<String> = series_titles(transaction)?
                        .iter()
                        .map(|series| series.id.to_string())
                        .collect();
                    stand_in_numbers(transaction, StandInKind::Series, &ids)?;
                    let roots = shown_root_names(transaction)?;
                    stand_in_numbers(transaction, StandInKind::Folder, &roots)
                })
                .await
                .unwrap();
        },
    )
    .await;
    eprintln!("{report}");

    let files: Vec<String> = (0..FILES_ASKED)
        .map(|series| format!("Volume {:02}.cbz", series % BOOKS_PER_SERIES))
        .collect();
    database
        .write(move |transaction| number_stand_ins(transaction, StandInKind::File, &files))
        .await
        .unwrap();
    let prune = trial(
        "forgetting what left the library, with files and folders numbered",
        PRUNE_BUDGET,
    )
    .run(
        async |_| (),
        async |()| {
            database
                .write(|transaction| Ok(transaction.execute(PRUNE_IS_DUE, [])?))
                .await
                .unwrap();
        },
    )
    .await;
    eprintln!("{prune}");

    for outcome in [&first, &refresh, &report, &prune] {
        assert!(outcome.is_within_budget(), "{outcome}");
    }
}
