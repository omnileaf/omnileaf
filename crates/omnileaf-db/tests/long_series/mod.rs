use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use omnileaf_db::{
    Database, Error,
    catalog::{
        BookDetails, BookFile, NewRoot, NewSeries, RootId, RootKind, RootLocator, ScannedBook,
        SeriesFolder, SeriesNaming, Sourced, ValueSource, add_root, record_scanned_books,
        remove_root,
    },
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry};
use omnileaf_testkit::{Pass, Sampling, SpeedTrial, TimingBudget};
use rusqlite::Transaction;

use crate::support::{ScratchFolder, library_config};

pub(crate) const BOOKS: u32 = 5_000;
pub(crate) const ADDED_AT_MS: i64 = 1_780_000_000_000;
pub(crate) const LONG_FOLDER: &str = "Long";
const BOOKS_PER_WRITE: usize = 250;

pub(crate) struct Library {
    pub(crate) database: Database,
    pub(crate) root: RootId,
    _folder: ScratchFolder,
}

impl Library {
    pub(crate) async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let root = add_folder(&database, "/media/Long").await;
        Self {
            database,
            root,
            _folder: folder,
        }
    }

    pub(crate) async fn write(
        &self,
        change: impl FnOnce(&Transaction<'_>) -> Result<(), Error> + Send + 'static,
    ) {
        self.database.write(change).await.unwrap();
    }

    pub(crate) async fn record(&self, books: &[ScannedBook]) {
        for chunk in books.chunks(BOOKS_PER_WRITE) {
            let chunk = chunk.to_vec();
            self.write(move |transaction| record_scanned_books(transaction, &chunk).map(drop))
                .await;
        }
    }

    pub(crate) async fn remove_folder(&self) {
        let root = self.root;
        self.write(move |transaction| remove_root(transaction, root))
            .await;
    }

    pub(crate) fn book(&self, folder: &str, number: u32) -> ScannedBook {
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
            details: Some(BookDetails {
                title: Some(format!("Chapter {number}: The Harbour Lantern")),
                ..BookDetails::default()
            }),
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
}

pub(crate) async fn add_folder(database: &Database, path: &str) -> RootId {
    let folder = NewRoot {
        kind: RootKind::Linked,
        locator: RootLocator::Path(PathBuf::from(path)),
        added_at_ms: ADDED_AT_MS,
    };
    database
        .write(move |transaction| add_root(transaction, &folder))
        .await
        .unwrap()
}

#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured time so each platform's margin under the budget shows on every run"
)]
pub(crate) async fn assert_fastest_pass_within<P>(
    budget: Duration,
    measured: &'static str,
    set_up_pass: impl AsyncFnMut(Pass) -> P,
    sample: impl AsyncFnMut(&mut P),
) {
    let trial = SpeedTrial {
        measured,
        sampling: Sampling::Once,
        budget: TimingBudget::from_env(budget),
    };
    let outcome = trial.run(set_up_pass, sample).await;
    eprintln!("{outcome}");
    assert!(outcome.is_within_budget(), "{outcome}");
}
