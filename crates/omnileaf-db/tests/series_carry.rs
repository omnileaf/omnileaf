//! Filling in what the series folders joined lack costs a rescan next to nothing when nothing is lacking.
#![expect(
    clippy::unwrap_used,
    reason = "seeding the library is test set-up, so a failure should stop the test"
)]

mod support;

use std::{
    num::NonZeroUsize,
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use omnileaf_db::{
    Database,
    catalog::{
        BookDetails, BookFile, BookIdentities, MovesSoFar, NamedSeries, NewRoot, NewSeries, RootId,
        RootKind, RootLocator, ScannedBook, SeriesFolder, SeriesMoves, SeriesNaming, Sourced,
        ValueSource, add_root, record_identified_books,
    },
    store::{Clock, SeriesEdits, Store, series_edits},
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry, SeriesId};
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget};
use support::{ScratchFolder, library_config};
use tokio::sync::broadcast::error::TryRecvError;

const LINKED: &str = "/media/Comics";
const LINKED_NAME: &str = "Comics";
const SERIES_COUNT: u32 = 2_000;
const RESCANS: usize = 9;
const BUDGET: Duration = Duration::from_millis(100);

struct StoppedClock;

impl Clock for StoppedClock {
    fn now_unix_ms(&self) -> u64 {
        1_790_000_000_000
    }
}

/// Folders of one book each, whose series were edited in every way.
struct Shelf {
    store: Store,
    root: RootId,
    folders: Vec<String>,
    _folder: ScratchFolder,
}

impl Shelf {
    async fn new(name: &str, folders: u32) -> Self {
        let folder = ScratchFolder::new(name);
        let store = Store::new(
            Database::open(&library_config(&folder)).unwrap(),
            StoppedClock,
        );
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from(LINKED)),
            added_at_ms: 0,
        };
        let shelf = Self {
            root: store
                .database()
                .write(move |transaction| add_root(transaction, &root))
                .await
                .unwrap(),
            store,
            folders: (0..folders)
                .map(|number| format!("Sample Series {number:05}"))
                .collect(),
            _folder: folder,
        };
        shelf.file(false).await;
        shelf
    }

    async fn edited(name: &str, folders: u32) -> Self {
        let shelf = Self::new(name, folders).await;
        shelf.edit().await;
        shelf
    }

    /// Folders that joined the series their files name before anything was set on the series they had.
    async fn lacking_everything(name: &str, folders: u32) -> Self {
        let shelf = Self::new(name, folders).await;
        shelf.file(true).await;
        shelf.edit().await;
        shelf
    }

    async fn filled_in(&self) -> usize {
        let named: Vec<_> = self
            .folders
            .iter()
            .map(|folder| named(folder).id())
            .collect();
        self.store
            .database()
            .read(move |connection| {
                let mut filled_in = 0;
                for series in named {
                    if series_edits(connection, series)? == everything() {
                        filled_in += 1;
                    }
                }
                Ok(filled_in)
            })
            .await
            .unwrap()
    }

    async fn file(&self, is_named: bool) -> SeriesMoves {
        let moves = MovesSoFar::default();
        self.filing(&moves, is_named).await.unwrap();
        moves.noted()
    }

    /// Files a book in each folder, which goes on even when nobody waits for it.
    fn filing(
        &self,
        moves: &MovesSoFar,
        is_named: bool,
    ) -> impl Future<Output = Result<(), omnileaf_db::Error>> + use<> {
        let books: Vec<_> = (0..)
            .zip(&self.folders)
            .map(|(seed, folder)| scanned(self.root, folder, seed, is_named))
            .collect();
        self.store.file_books(moves, move |transaction| {
            let filed = record_identified_books(transaction, &books, &BookIdentities::default())?;
            Ok(((), filed.moves))
        })
    }

    async fn edit(&self) {
        let series: Vec<_> = self
            .folders
            .iter()
            .map(|folder| folder_series(folder))
            .collect();
        self.store
            .write(move |writer| {
                let category = writer.create_category("Sample Shelf")?;
                writer.set_category_members(category, &series, true)?;
                series
                    .iter()
                    .try_for_each(|series| writer.edit_series(*series, everything()).map(drop))
            })
            .await
            .unwrap();
    }

    async fn edits_of_the_last(&self, series: impl Fn(&str) -> SeriesId) -> SeriesEdits {
        let series = series(self.folders.last().unwrap());
        self.store
            .database()
            .read(move |connection| series_edits(connection, series))
            .await
            .unwrap()
    }
}

fn everything() -> SeriesEdits {
    SeriesEdits {
        title: Some("Sample Series Renamed".to_owned()),
        summary: Some("A summary written by hand.".to_owned()),
        people: None,
        tags: Some(vec!["storms".to_owned()]),
        is_adult: true,
    }
}

fn folder_series(folder: &str) -> SeriesId {
    SeriesId::folder(LINKED_NAME, &[folder]).unwrap()
}

fn named(folder: &str) -> NamedSeries {
    NamedSeries::new("comic_info", &format!("{folder} Named"), 1).unwrap()
}

fn scanned(root: RootId, folder: &str, seed: u32, is_named: bool) -> ScannedBook {
    let naming = SeriesNaming {
        title: Sourced {
            value: folder.to_owned(),
            source: ValueSource::FolderName,
        },
        year: None,
    };
    let place = SeriesFolder {
        linked_folder: LINKED_NAME,
        location: Path::new(folder),
    };
    ScannedBook {
        series: NewSeries::folder(place, naming, 1).unwrap(),
        named_series: is_named.then(|| named(folder)),
        fingerprint: Fingerprint::pmf1([ImageEntry {
            crc32: seed,
            size: 1,
        }])
        .unwrap(),
        title: "v01".to_owned(),
        added_at_ms: 1,
        page_count: 1,
        details: Some(BookDetails::default()),
        numbering: None,
        name_language: None,
        file: BookFile {
            root,
            location: Path::new(folder).join("v01.cbz"),
            size_bytes: 100,
            modified_at_ms: 0,
        },
    }
}

#[tokio::test]
async fn writes_nothing_and_wakes_nobody_when_nothing_is_lacking() {
    let shelf = Shelf::edited("carry-nothing-lacking", 3).await;
    let moves = shelf.file(true).await;
    let joined = shelf.edits_of_the_last(|folder| named(folder).id()).await;
    assert_eq!(joined, everything());
    let commits = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&commits);
    shelf.store.database().watch_commits(move |_| {
        counted.fetch_add(1, Ordering::Relaxed);
        ControlFlow::Continue(())
    });
    let mut changes = shelf.store.subscribe();

    shelf.store.fill_in_joined_series(moves).await.unwrap();

    assert_eq!(commits.load(Ordering::Relaxed), 0);
    assert_eq!(changes.try_recv(), Err(TryRecvError::Empty));
}

#[tokio::test]
async fn notes_where_books_went_though_nobody_waits_for_the_write_any_more() {
    let shelf = Shelf::edited("carry-nobody-waits", 1).await;
    let moves = MovesSoFar::default();

    drop(shelf.filing(&moves, true));
    shelf.store.database().settle_volume_counts().await.unwrap();

    let waited_for = Shelf::edited("carry-somebody-waits", 1).await;
    assert_ne!(moves.noted(), SeriesMoves::default());
    assert_eq!(moves.noted(), waited_for.file(true).await);
}

#[tokio::test]
async fn notes_nothing_of_a_write_the_catalog_did_not_take_in() {
    let shelf = Shelf::edited("carry-not-taken-in", 1).await;
    let moves = MovesSoFar::default();
    shelf
        .store
        .database()
        .write(|transaction| {
            Ok(transaction.execute_batch(
                "CREATE TRIGGER takes_in_no_edit BEFORE INSERT ON sync_register
                 BEGIN SELECT RAISE(ABORT, 'no room is left'); END",
            )?)
        })
        .await
        .unwrap();

    let filed = shelf.filing(&moves, true).await;

    assert!(filed.is_err());
    assert_eq!(moves.noted(), SeriesMoves::default());
}

#[tokio::test]
async fn fills_in_many_series_some_at_a_time() {
    let shelf = Shelf::lacking_everything("carry-in-batches", 201).await;
    let commits = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&commits);
    shelf.store.database().watch_commits(move |_| {
        counted.fetch_add(1, Ordering::Relaxed);
        ControlFlow::Continue(())
    });

    shelf
        .store
        .fill_in_joined_series(SeriesMoves::default())
        .await
        .unwrap();

    assert_eq!(shelf.filled_in().await, 201);
    assert_eq!(commits.load(Ordering::Relaxed), 3);
}

#[tokio::test]
async fn goes_on_with_what_a_stopped_fill_in_left() {
    let shelf = Shelf::lacking_everything("carry-stopped", 201).await;
    let mut changes = shelf.store.subscribe();
    tokio::select! {
        biased;
        _ = changes.recv() => {}
        _ = shelf.store.fill_in_joined_series(SeriesMoves::default()) => {
            unreachable!("it writes some at a time, so the first of them is heard of before the last")
        }
    }
    let filled_in = shelf.filled_in().await;
    assert!((1..201).contains(&filled_in), "{filled_in}");

    shelf
        .store
        .fill_in_joined_series(SeriesMoves::default())
        .await
        .unwrap();

    assert_eq!(shelf.filled_in().await, 201);
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn finds_nothing_lacking_over_2_000_joined_series_within_100_ms() {
    let trial = SpeedTrial {
        measured: "looking for what 2,000 joined series lack",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(RESCANS).unwrap(),
            statistic: Statistic::Median,
        },
        budget: TimingBudget::from_env(BUDGET),
    };
    let shelf = Shelf::edited("carry-speed", SERIES_COUNT).await;
    shelf.file(true).await;
    let joined = shelf.edits_of_the_last(|folder| named(folder).id()).await;
    assert_eq!(joined, everything());

    let outcome = trial
        .run(
            async |_| SeriesMoves::default(),
            async |rescanned| {
                shelf
                    .store
                    .fill_in_joined_series(rescanned.clone())
                    .await
                    .unwrap();
            },
        )
        .await;

    eprintln!("{outcome}");
    assert!(outcome.is_within_budget(), "{outcome}");
}
