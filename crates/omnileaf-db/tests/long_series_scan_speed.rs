#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;

use std::{
    path::{Path, PathBuf},
    time::Instant,
};

use omnileaf_db::{
    Database, Error,
    catalog::{
        BookDetails, BookFile, NamedSeries, NewRoot, NewSeries, RootId, RootKind, RootLocator,
        ScannedBook, SeriesFolder, SeriesNaming, Sourced, ValueSource, add_root,
        mark_root_unavailable, record_scanned_books, remove_root, show_root_while_missing,
    },
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry};
use rusqlite::Transaction;
use support::{ScratchFolder, library_config};

const BOOKS: u32 = 5_000;
const BOOKS_PER_WRITE: usize = 250;
const BOOKS_FOUND_LATER: u32 = 1_000;
const ADDED_AT_MS: i64 = 1_780_000_000_000;
const BUDGET_MS: u128 = 3_000;
const MISSING_BUDGET_MS: u128 = 2_000;
const LONG_FOLDER: &str = "Long";
const SIDE_FOLDER: &str = "Side";

struct Library {
    database: Database,
    root: RootId,
    _folder: ScratchFolder,
}

impl Library {
    async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from("/media/Long")),
            added_at_ms: ADDED_AT_MS,
        };
        let root = database
            .write(move |transaction| add_root(transaction, &root))
            .await
            .unwrap();
        Self {
            database,
            root,
            _folder: folder,
        }
    }

    async fn write(
        &self,
        change: impl FnOnce(&Transaction<'_>) -> Result<(), Error> + Send + 'static,
    ) {
        self.database.write(change).await.unwrap();
    }

    async fn record(&self, books: Vec<ScannedBook>) {
        for chunk in books.chunks(BOOKS_PER_WRITE) {
            let chunk = chunk.to_vec();
            self.write(move |transaction| record_scanned_books(transaction, &chunk).map(drop))
                .await;
        }
    }

    async fn remove_folder(&self) {
        let root = self.root;
        self.write(move |transaction| remove_root(transaction, root))
            .await;
    }

    async fn lose_folder(&self, is_shown: bool) {
        let root = self.root;
        self.write(move |transaction| {
            mark_root_unavailable(transaction, root, ADDED_AT_MS)?;
            show_root_while_missing(transaction, root, is_shown)
        })
        .await;
    }

    fn book(&self, folder: &str, number: u32) -> ScannedBook {
        let title = Sourced {
            value: "Long Series".to_owned(),
            source: ValueSource::FolderName,
        };
        ScannedBook {
            series: NewSeries::folder(
                SeriesFolder {
                    linked_folder: "Library",
                    location: Path::new(folder),
                },
                SeriesNaming { title, year: None },
                ADDED_AT_MS,
            )
            .unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
            title: format!("Chapter {number}"),
            added_at_ms: ADDED_AT_MS,
            page_count: 1,
            details: BookDetails {
                title: Some(format!("Chapter {number}: The Harbour Lantern")),
                ..BookDetails::default()
            },
            file: BookFile {
                root: self.root,
                location: format!("{folder}/Chapter {number}.cbz").into(),
                size_bytes: 100,
                modified_at_ms: ADDED_AT_MS,
            },
            numbering: None,
            name_language: None,
        }
    }

    fn book_naming_its_series(&self, folder: &str, number: u32) -> ScannedBook {
        ScannedBook {
            named_series: Some(
                NamedSeries::new("comics", "Sample Series 01", ADDED_AT_MS).unwrap(),
            ),
            ..self.book(folder, number)
        }
    }
}

fn assert_within(budget_ms: u128, started: Instant, change: &str) {
    let took = started.elapsed().as_millis();
    assert!(took < budget_ms, "{change}: took {took} ms");
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn records_and_removes_a_series_of_5_000_books_within_3_s() {
    let library = Library::open("long-series-scan-speed").await;
    let books = (1..=BOOKS)
        .map(|number| ScannedBook {
            series: NewSeries::local("Long Series", ADDED_AT_MS).unwrap(),
            ..library.book(LONG_FOLDER, number)
        })
        .collect();
    let started = Instant::now();

    library.record(books).await;
    library.remove_folder().await;

    assert_within(BUDGET_MS, started, "recording and removing");
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn removes_a_missing_folder_of_a_series_of_5_000_books_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-removal-speed").await;
        let books = (1..=BOOKS).map(|number| library.book(LONG_FOLDER, number));
        library.record(books.collect()).await;
        library.lose_folder(is_shown).await;
        let started = Instant::now();

        library.remove_folder().await;

        assert_within(
            MISSING_BUDGET_MS,
            started,
            &format!("removing, shown {is_shown}"),
        );
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn records_1_000_more_books_in_a_missing_series_of_5_000_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-scan-speed").await;
        let books = (1..=BOOKS).map(|number| library.book(LONG_FOLDER, number));
        library.record(books.collect()).await;
        library.lose_folder(is_shown).await;
        let found_later = (1..=BOOKS_FOUND_LATER)
            .map(|number| library.book(LONG_FOLDER, BOOKS + number))
            .collect();
        let started = Instant::now();

        library.record(found_later).await;

        assert_within(
            MISSING_BUDGET_MS,
            started,
            &format!("recording more, shown {is_shown}"),
        );
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn joins_two_missing_series_of_2_500_books_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-join-speed").await;
        let half = BOOKS / 2;
        let named = (1..=half).map(|number| library.book_naming_its_series(LONG_FOLDER, number));
        library.record(named.collect()).await;
        let unnamed = (1..=half).map(|number| library.book(SIDE_FOLDER, half + number));
        library.record(unnamed.collect()).await;
        library.lose_folder(is_shown).await;
        let naming = library.book_naming_its_series(SIDE_FOLDER, BOOKS + 1);
        let started = Instant::now();

        library.record(vec![naming]).await;

        assert_within(
            MISSING_BUDGET_MS,
            started,
            &format!("joining, shown {is_shown}"),
        );
    }
}
