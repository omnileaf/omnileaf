#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

#[expect(dead_code, reason = "these tests write whole books, never loose pages")]
mod books;
mod support;
#[expect(
    dead_code,
    reason = "these tests read the counts told, never how scans ended"
)]
mod told_scans;
mod tree_of_folder;

use std::{
    fs,
    future::{Future, poll_fn},
    path::Path,
    sync::Arc,
    task::Poll,
};

use books::{write_book, write_book_with};
use omnileaf_engine::{
    AdultContent, AdultTreatment, BackupMaking, DropMode, DropOutcome, FileChanges, FolderId,
    FolderScan, FolderScanState, FoundLibrary, HomeChoice, ImportStep, Library, LibraryBackup,
    RescanOutcome, ResultKept, RootLocator, ScanCount, ScanStep, ScanTask, found_library_in,
};
use omnileaf_formats::Storage;
use support::{FixedClock, ScratchFolder};
use told_scans::{running_counts, told_states};
use tree_of_folder::TreeOfFolder;

const PLAIN: &str = "Sample Series 01";
const RATED: &str = "Sample Forbidden Tale";
const RATED_18: &str = "<ComicInfo><AgeRating>R18+</AgeRating></ComicInfo>";
const IMPORTED: &str = "Sample Imports";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum View {
    Show,
    Blur,
    ScreenshotMode,
    Hide,
    HideIgnoringRatings,
}

const LEFT_OUT_AND_SHOWN: [View; 3] = [View::Show, View::ScreenshotMode, View::Hide];

const VIEWS: [View; 5] = [
    View::Show,
    View::Blur,
    View::ScreenshotMode,
    View::Hide,
    View::HideIgnoringRatings,
];

const fn adult_content(treatment: AdultTreatment, counts_age_ratings: bool) -> AdultContent {
    AdultContent {
        treatment,
        counts_age_ratings,
    }
}

impl View {
    const fn counts(self) -> bool {
        matches!(self, Self::Show | Self::Blur)
    }

    async fn turn_on(self, library: &Library) {
        let content = match self {
            Self::Show | Self::ScreenshotMode => AdultContent::default(),
            Self::Blur => adult_content(AdultTreatment::Blur, true),
            Self::Hide => adult_content(AdultTreatment::Hide, true),
            Self::HideIgnoringRatings => adult_content(AdultTreatment::Hide, false),
        };
        library.set_adult_content(content).await.unwrap();
        library.set_screenshot_mode(self == Self::ScreenshotMode);
    }
}

fn write_comics(folder: &Path) {
    write_book(&folder.join(PLAIN).join("v01.cbz"), 1);
    write_book(&folder.join(PLAIN).join("v02.cbz"), 2);
    write_book_with(&folder.join(RATED).join("v01.cbz"), 3, Some(RATED_18));
    fs::write(folder.join(PLAIN).join("v03.cbz"), b"not a comic").unwrap();
}

async fn library_in(name: &str) -> (Library, ScratchFolder) {
    let home = ScratchFolder::new(&format!("{name}-home"));
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    (library, home)
}

fn nonzero(count: Option<u32>) -> Option<u32> {
    count.filter(|count| *count > 0)
}

fn numbers_of_scan(scan: &FolderScan) -> Vec<u32> {
    [
        scan.series,
        scan.books,
        scan.unreadable_books,
        scan.unsupported_books,
        scan.unreadable_folders,
    ]
    .into_iter()
    .filter_map(nonzero)
    .collect()
}

fn numbers_of_changes(changes: &FileChanges) -> Vec<u32> {
    [
        changes.added,
        changes.updated,
        changes.moved,
        changes.removed,
        changes.unreadable_books,
        changes.unsupported_books,
        changes.unreadable_folders,
    ]
    .into_iter()
    .filter_map(nonzero)
    .collect()
}

/// Every count above zero that a state tells, which no state may tell while 18+ series are left out.
fn numbers_told(states: &[FolderScanState]) -> Vec<u32> {
    let mut numbers: Vec<u32> = running_counts(states)
        .into_iter()
        .flat_map(|count| match count {
            ScanCount::Finding { found } => vec![found],
            ScanCount::Reading { scanned, total } => vec![scanned, total],
        })
        .filter_map(nonzero)
        .collect();
    for state in states {
        match &state.task {
            ScanTask::Adding {
                step: ScanStep::Finished { result },
                ..
            }
            | ScanTask::Importing {
                step: ImportStep::Finished { result },
                ..
            } => numbers.extend(numbers_of_scan(result)),
            ScanTask::Rescanning {
                step: ScanStep::Finished { result },
                ..
            } => {
                if let RescanOutcome::Rescanned(changes) = &result.outcome {
                    numbers.extend(numbers_of_changes(changes));
                }
            }
            ScanTask::Adding { .. } | ScanTask::Importing { .. } | ScanTask::Rescanning { .. } => {}
        }
    }
    numbers
}

async fn linked_folder(library: &Library) -> FolderId {
    library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.kind == omnileaf_engine::FolderKind::Linked)
        .unwrap()
        .id
}

#[tokio::test]
async fn tells_how_many_books_a_scan_added_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in VIEWS {
        let (library, _home) = library_in(&format!("uncounted-add-{view:?}")).await;
        let comics = ScratchFolder::new(&format!("uncounted-add-{view:?}-comics"));
        write_comics(comics.path());
        view.turn_on(&library).await;
        let mut told = library.folder_scans().subscribe();

        let scan = library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();

        let told = numbers_told(&told_states(&mut told));
        seen.push((
            view,
            scan.series,
            scan.books,
            scan.unreadable_books,
            view.counts() != told.is_empty(),
        ));
    }

    assert_eq!(
        seen,
        [
            (View::Show, Some(2), Some(3), Some(1), true),
            (View::Blur, Some(2), Some(3), Some(1), true),
            (View::ScreenshotMode, None, None, None, true),
            (View::Hide, None, None, None, true),
            (View::HideIgnoringRatings, None, None, None, true),
        ]
    );
}

#[tokio::test]
async fn tells_what_a_rescan_changed_counted_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in VIEWS {
        let (library, _home) = library_in(&format!("uncounted-rescan-{view:?}")).await;
        let comics = ScratchFolder::new(&format!("uncounted-rescan-{view:?}-comics"));
        write_comics(comics.path());
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        let folder = linked_folder(&library).await;
        write_book_with(
            &comics.path().join(RATED).join("v02.cbz"),
            4,
            Some(RATED_18),
        );
        fs::remove_file(comics.path().join(PLAIN).join("v02.cbz")).unwrap();
        fs::write(comics.path().join(RATED).join("v01.cbz"), b"damaged since").unwrap();
        view.turn_on(&library).await;
        let mut told = library.folder_scans().subscribe();

        let rescan = library.rescan_folder(folder).await.unwrap();
        let every = library.rescan_folders().await.unwrap();

        let told = numbers_told(&told_states(&mut told));
        seen.push((
            view,
            rescan.outcome,
            every
                .into_iter()
                .filter(|rescan| rescan.id == folder)
                .map(|rescan| rescan.outcome)
                .collect::<Vec<_>>(),
            view.counts() != told.is_empty(),
        ));
    }

    let changed = |added, removed, unreadable_books| {
        RescanOutcome::Rescanned(FileChanges {
            added,
            removed,
            unreadable_books,
            ..FileChanges::default()
        })
    };
    let counted = || {
        (
            changed(Some(1), Some(1), Some(2)),
            vec![changed(Some(0), Some(0), Some(2))],
        )
    };
    let uncounted = || {
        (
            changed(None, None, None),
            vec![changed(Some(0), Some(0), None)],
        )
    };
    let seen: Vec<_> = seen
        .into_iter()
        .map(|(view, rescan, every, told)| (view, (rescan, every), told))
        .collect();
    assert_eq!(
        seen,
        [
            (View::Show, counted(), true),
            (View::Blur, counted(), true),
            (View::ScreenshotMode, uncounted(), true),
            (View::Hide, uncounted(), true),
            (View::HideIgnoringRatings, uncounted(), true),
        ]
    );
}

fn kept_books(library: &Library) -> Vec<(u32, Option<u32>)> {
    library
        .folder_scans()
        .current()
        .into_iter()
        .filter_map(|state| match state.task {
            ScanTask::Adding {
                step: ScanStep::Finished { result },
                ..
            } => Some((state.revision, result.books)),
            ScanTask::Adding { .. } | ScanTask::Importing { .. } | ScanTask::Rescanning { .. } => {
                None
            }
        })
        .collect()
}

#[tokio::test]
async fn takes_the_count_from_a_kept_scan_once_18_plus_series_are_left_out_and_gives_it_back() {
    let (library, _home) = library_in("uncounted-kept").await;
    let comics = ScratchFolder::new("uncounted-kept-comics");
    write_comics(comics.path());
    library
        .add_folder_followed(comics.path().to_path_buf(), ResultKept::UntilForgotten)
        .await;
    let [(before, Some(3))] = kept_books(&library)[..] else {
        panic!("expected one kept scan that added three books");
    };
    let mut told = library.folder_scans().subscribe();

    View::ScreenshotMode.turn_on(&library).await;
    let in_screenshot_mode = kept_books(&library);
    View::Hide.turn_on(&library).await;
    let while_hidden = kept_books(&library);
    View::Show.turn_on(&library).await;
    let shown_again = kept_books(&library);

    let told: Vec<_> = told_states(&mut told)
        .into_iter()
        .map(|state| state.revision)
        .collect();
    assert_eq!(
        (in_screenshot_mode, while_hidden, shown_again),
        (
            vec![(before + 1, None)],
            vec![(before + 1, None)],
            vec![(before + 2, Some(3))],
        )
    );
    assert_eq!(told, [before + 1, before + 2]);
}

#[tokio::test]
async fn uses_the_restored_adult_setting_for_kept_scan_counts_after_restore_and_undo() {
    let (library, _home) = library_in("uncounted-restored").await;
    let comics = ScratchFolder::new("uncounted-restored-comics");
    write_comics(comics.path());
    library
        .add_folder_followed(comics.path().to_path_buf(), ResultKept::UntilForgotten)
        .await;
    let making = backup_making();
    View::Hide.turn_on(&library).await;
    let hidden = library
        .export_backup(making.clone(), Vec::new())
        .await
        .unwrap()
        .out;
    View::Show.turn_on(&library).await;
    let [(before, Some(3))] = kept_books(&library)[..] else {
        panic!("expected one kept scan that added three books");
    };
    let mut replaced = library.folder_scans().subscribe_replaced();

    let restored = library
        .restore_backup_keeping(
            LibraryBackup::parse(&hidden).unwrap(),
            making,
            |copy| async move { Ok::<_, ()>(copy.bytes) },
        )
        .await
        .unwrap();
    let restored_counts = kept_books(&library);
    library
        .restore_backup(LibraryBackup::parse(&restored.kept).unwrap())
        .await
        .unwrap();

    assert_eq!(restored_counts, [(before + 1, None)]);
    assert_eq!(kept_books(&library), [(before + 2, Some(3))]);
    assert_eq!(std::iter::from_fn(|| replaced.try_recv().ok()).count(), 2);
}

fn backup_making() -> BackupMaking {
    BackupMaking {
        app_version: "0.1.0".into(),
        device: "Sample Phone".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: 0,
        tells_counts: false,
    }
}

#[tokio::test]
async fn keeps_scan_counts_hidden_when_an_earlier_show_write_resumes_after_hide_is_restored() {
    let (library, home) = library_in("uncounted-restore-order").await;
    let comics = ScratchFolder::new("uncounted-restore-order-comics");
    write_comics(comics.path());
    library
        .add_folder_followed(comics.path().to_path_buf(), ResultKept::UntilForgotten)
        .await;
    View::Hide.turn_on(&library).await;
    let hidden = library
        .export_backup(backup_making(), Vec::new())
        .await
        .unwrap()
        .out;
    let mut connection = rusqlite::Connection::open(home.path().join("library.sqlite")).unwrap();
    let held = connection
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .unwrap();
    let show = library.set_adult_content(AdultContent::default());
    tokio::pin!(show);

    poll_fn(|cx| {
        assert!(show.as_mut().poll(cx).is_pending());
        Poll::Ready(())
    })
    .await;
    held.rollback().unwrap();
    library
        .restore_backup(LibraryBackup::parse(&hidden).unwrap())
        .await
        .unwrap();
    show.await.unwrap();

    assert_eq!(
        library.adult_content().await.unwrap().treatment,
        AdultTreatment::Hide
    );
    assert_eq!(
        kept_books(&library)
            .into_iter()
            .map(|(_, books)| books)
            .collect::<Vec<_>>(),
        [None]
    );
}

#[tokio::test]
async fn leaves_out_earlier_bulk_rescan_counts_when_a_later_folder_is_scanned_under_hide() {
    let (library, _home) = library_in("uncounted-bulk").await;
    let comics = ScratchFolder::new("uncounted-bulk-first");
    write_comics(comics.path());
    let second = ScratchFolder::new("uncounted-bulk-second");
    let second_book = second.path().join(IMPORTED).join(PLAIN).join("v01.cbz");
    write_book(&second_book, 4);
    let tree = TreeOfFolder::over(second, IMPORTED);
    let place = tree.locator();
    let open_tree = tree.clone();
    let library = Arc::new(library.reading_trees_with(Arc::new(move |_| {
        Arc::clone(&open_tree) as Arc<dyn Storage>
    })));
    library
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();
    let first = linked_folder(&library).await;
    library.add_folder(place).await.unwrap();
    write_book(&comics.path().join(PLAIN).join("v04.cbz"), 5);
    write_book(&second_book.with_file_name("v02.cbz"), 6);
    let mut held = tree.hold_the_next_open();

    let scanning = library.clone();
    let mut rescans = tokio::spawn(async move { scanning.rescan_folders().await });
    held.reached(&mut rescans).await;
    View::Hide.turn_on(&library).await;
    held.release();
    let rescans = rescans.await.unwrap().unwrap();

    let first = rescans.iter().find(|scan| scan.id == first).unwrap();
    let RescanOutcome::Rescanned(changes) = &first.outcome else {
        panic!("expected a rescan of the first folder");
    };
    assert_eq!(changes.added, None);
}

#[tokio::test]
async fn tells_how_many_files_a_drop_copied_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in VIEWS {
        let (library, _home) = library_in(&format!("uncounted-drop-{view:?}")).await;
        let outside = ScratchFolder::new(&format!("uncounted-drop-{view:?}-outside"));
        let file = outside.path().join(RATED).join("v01.cbz");
        write_book_with(&file, 1, Some(RATED_18));
        view.turn_on(&library).await;

        let outcome = library
            .drop_files(vec![file], DropMode::Copy)
            .await
            .unwrap();

        seen.push((view, outcome));
    }

    let copied = |files| DropOutcome::Copied { files };
    assert_eq!(
        seen,
        [
            (View::Show, copied(Some(1))),
            (View::Blur, copied(Some(1))),
            (View::ScreenshotMode, copied(None)),
            (View::Hide, copied(None)),
            (View::HideIgnoringRatings, copied(None)),
        ]
    );
}

#[tokio::test]
async fn counts_a_found_library_only_while_it_and_this_one_show_18_plus_series() {
    let mut seen = Vec::new();
    for view in VIEWS {
        let found_home = ScratchFolder::new(&format!("uncounted-found-{view:?}"));
        let comics = ScratchFolder::new(&format!("uncounted-found-{view:?}-comics"));
        write_comics(comics.path());
        let found = Library::open(found_home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        found.add_folder(comics.path().to_path_buf()).await.unwrap();
        view.turn_on(&found).await;
        drop(found);
        tokio::task::yield_now().await;
        let (current, _home) = library_in(&format!("uncounted-found-{view:?}-current")).await;

        let as_found = found_library_in(found_home.path()).await.unwrap().unwrap();
        let shown_here = current.home_choice_told(HomeChoice::Found { library: as_found });
        view.turn_on(&current).await;
        let left_out_here = current.home_choice_told(HomeChoice::Found { library: as_found });

        let counts = |choice: HomeChoice| match choice {
            HomeChoice::Found {
                library: FoundLibrary { series, books, .. },
            } => (series, books),
            HomeChoice::Current
            | HomeChoice::FoundFromANewerVersion
            | HomeChoice::OverlapsHome
            | HomeChoice::Empty => panic!("expected the library found"),
        };
        seen.push((
            view,
            (as_found.series, as_found.books),
            counts(shown_here),
            counts(left_out_here),
        ));
    }

    let counted = (Some(2), Some(3));
    assert_eq!(
        seen,
        [
            (View::Show, counted, counted, counted),
            (View::Blur, counted, counted, counted),
            (View::ScreenshotMode, counted, counted, (None, None)),
            (View::Hide, (None, None), (None, None), (None, None)),
            (
                View::HideIgnoringRatings,
                (None, None),
                (None, None),
                (None, None)
            ),
        ]
    );
}

type ScanCounts = (Option<u32>, Option<u32>, Option<u32>);

fn scan_counts(scan: &FolderScan) -> ScanCounts {
    (scan.series, scan.books, scan.unreadable_books)
}

const COUNTED_SCAN: ScanCounts = (Some(2), Some(3), Some(1));
const UNCOUNTED_SCAN: ScanCounts = (None, None, None);

fn expected_scans(views: &[View]) -> Vec<(View, ScanCounts)> {
    views
        .iter()
        .map(|view| {
            (
                *view,
                if view.counts() {
                    COUNTED_SCAN
                } else {
                    UNCOUNTED_SCAN
                },
            )
        })
        .collect()
}

#[tokio::test]
async fn tells_how_many_books_an_android_import_added_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in LEFT_OUT_AND_SHOWN {
        let scratch = ScratchFolder::new(&format!("uncounted-import-{view:?}"));
        write_comics(&scratch.path().join(IMPORTED));
        let tree = TreeOfFolder::over(scratch, IMPORTED);
        let RootLocator::AndroidTree(picked) = tree.locator() else {
            panic!("expected a tree");
        };
        let storage = ScratchFolder::new(&format!("uncounted-import-{view:?}-home"));
        let library = Library::open(storage.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |_| {
                let files: Arc<dyn Storage> = tree.clone();
                files
            }));
        view.turn_on(&library).await;

        let job = library.queue_android_import(picked).await.unwrap();
        let id = job.id();
        library.run_android_import(job).await.unwrap();

        let result = library
            .folder_scans()
            .current()
            .into_iter()
            .find_map(|state| match state.task {
                ScanTask::Importing {
                    step: ImportStep::Finished { result },
                    ..
                } if state.scan == id => Some(result),
                ScanTask::Adding { .. }
                | ScanTask::Importing { .. }
                | ScanTask::Rescanning { .. } => None,
            })
            .unwrap();
        seen.push((view, scan_counts(&result)));
    }

    assert_eq!(seen, expected_scans(&LEFT_OUT_AND_SHOWN));
}

#[tokio::test]
async fn tells_what_a_folder_found_again_changed_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in LEFT_OUT_AND_SHOWN {
        let (library, _home) = library_in(&format!("uncounted-relocate-{view:?}")).await;
        let comics = ScratchFolder::new(&format!("uncounted-relocate-{view:?}-comics"));
        let before = comics.path().join("Before");
        let after = comics.path().join("After");
        write_comics(&before);
        library.add_folder(before.clone()).await.unwrap();
        let folder = linked_folder(&library).await;
        fs::rename(&before, &after).unwrap();
        write_book_with(&after.join(RATED).join("v02.cbz"), 4, Some(RATED_18));
        view.turn_on(&library).await;

        let relocated = library.relocate_folder(folder, after).await.unwrap();

        let RescanOutcome::Rescanned(changes) = relocated.outcome else {
            panic!("expected the folder read again");
        };
        seen.push((view, (changes.added, changes.unreadable_books)));
    }

    assert_eq!(
        seen,
        [
            (View::Show, (Some(1), Some(1))),
            (View::ScreenshotMode, (None, None)),
            (View::Hide, (None, None)),
        ]
    );
}

#[tokio::test]
async fn tells_how_many_books_a_dropped_folder_added_only_while_18_plus_series_are_shown() {
    let mut seen = Vec::new();
    for view in LEFT_OUT_AND_SHOWN {
        let (library, _home) = library_in(&format!("uncounted-drop-add-{view:?}")).await;
        let comics = ScratchFolder::new(&format!("uncounted-drop-add-{view:?}-comics"));
        write_comics(comics.path());
        view.turn_on(&library).await;

        let outcome = library
            .drop_files(vec![comics.path().to_path_buf()], DropMode::Add)
            .await
            .unwrap();

        let DropOutcome::Added { folders } = outcome else {
            panic!("expected the folder added");
        };
        seen.push((view, folders.iter().map(scan_counts).collect::<Vec<_>>()));
    }

    let expected: Vec<_> = expected_scans(&LEFT_OUT_AND_SHOWN)
        .into_iter()
        .map(|(view, counts)| (view, vec![counts]))
        .collect();
    assert_eq!(seen, expected);
}

#[tokio::test]
async fn replaces_every_scan_told_each_time_18_plus_series_start_or_stop_being_left_out() {
    let (library, _home) = library_in("uncounted-replaced").await;
    let mut replaced = library.folder_scans().subscribe_replaced();

    View::ScreenshotMode.turn_on(&library).await;
    View::Hide.turn_on(&library).await;
    View::HideIgnoringRatings.turn_on(&library).await;
    View::Blur.turn_on(&library).await;
    View::Show.turn_on(&library).await;

    let replacements = std::iter::from_fn(|| replaced.try_recv().ok()).count();
    assert_eq!(replacements, 2);
}
