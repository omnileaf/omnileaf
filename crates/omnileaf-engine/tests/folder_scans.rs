#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

#[expect(dead_code, reason = "these tests write whole books, never loose pages")]
mod books;
#[expect(
    dead_code,
    reason = "these tests read the library through its own interface, never its database"
)]
mod scanned;
mod support;
#[expect(
    dead_code,
    reason = "these tests read only how the scans ended, never their counts"
)]
mod told_scans;

use books::write_book;
use omnileaf_engine::{Library, ResultKept, ScanFailure, ScanTask, StartedBy};
use omnileaf_testkit::CapturedLog;
use scanned::Scanned;
use support::{FixedClock, ScratchFolder};
use told_scans::{Ended, scans_ended};

const SERIES_01: &str = "Sample Series 01";

fn comics(name: &str) -> ScratchFolder {
    let comics = ScratchFolder::new(name);
    write_book(&comics.path().join(SERIES_01).join("v01.cbz"), 1);
    comics
}

async fn empty_library(name: &str) -> (Library, ScratchFolder) {
    let home = ScratchFolder::new(&format!("{name}-home"));
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    (library, home)
}

#[tokio::test]
async fn tells_of_a_folder_being_added_until_it_is_read_and_keeps_nothing() {
    let (library, _home) = empty_library("scans-add").await;
    let comics = comics("scans-add-comics");
    let mut told = library.folder_scans().subscribe();

    library
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(scans_ended(&mut told), [Ended::Added]);
    assert_eq!(library.folder_scans().current(), []);
}

#[tokio::test]
async fn keeps_how_an_add_ended_when_its_starter_asked() {
    let (library, _home) = empty_library("scans-add-kept").await;
    let comics = comics("scans-add-kept-comics");
    let mut told = library.folder_scans().subscribe();

    let ended = library
        .add_folder_followed(comics.path().to_path_buf(), ResultKept::UntilForgotten)
        .await;

    assert_eq!(scans_ended(&mut told), [Ended::Added]);
    let kept: Vec<_> = library
        .folder_scans()
        .current()
        .iter()
        .map(|state| state.scan)
        .collect();
    assert_eq!((kept, ended.failure), (vec![ended.scan], None));
}

#[tokio::test]
async fn tells_of_an_add_that_failed() {
    let (library, home) = empty_library("scans-add-failed").await;
    let mut told = library.folder_scans().subscribe();

    let ended = library
        .add_folder_followed(home.path().join("nowhere"), ResultKept::UntilForgotten)
        .await;

    let failure = ended.failure.unwrap();
    assert_eq!(scans_ended(&mut told), [Ended::Failed(failure)]);
    assert_ne!(failure, ScanFailure::Internal);
}

#[tokio::test]
async fn tells_of_a_folder_being_rescanned_until_it_is_read_and_keeps_nothing() {
    let comics = comics("scans-rescan");
    let (scanned, _, _) = Scanned::folder("scans-rescan", comics.path()).await;
    let mut told = scanned.library.folder_scans().subscribe();

    scanned.library.rescan_folder(scanned.id).await.unwrap();

    assert_eq!(scans_ended(&mut told), [Ended::Rescanned(scanned.id)]);
    assert_eq!(scanned.library.folder_scans().current(), []);
}

#[tokio::test]
async fn keeps_how_a_rescan_ended_when_its_starter_asked() {
    let comics = comics("scans-rescan-kept");
    let (scanned, _, _) = Scanned::folder("scans-rescan-kept", comics.path()).await;
    let mut told = scanned.library.folder_scans().subscribe();

    let scan = scanned
        .library
        .rescan_folder_followed(scanned.id, ResultKept::UntilForgotten)
        .await
        .scan;

    assert_eq!(scans_ended(&mut told), [Ended::Rescanned(scanned.id)]);
    assert_eq!(scanned.library.folder_scans().current()[0].scan, scan);

    scanned.library.folder_scans().forget(&[scan]);

    assert_eq!(scanned.library.folder_scans().current(), []);
}

#[tokio::test]
async fn tells_of_each_folder_rescanned_when_every_folder_is() {
    let comics = comics("scans-rescan-all");
    let (scanned, _, _) = Scanned::folder("scans-rescan-all", comics.path()).await;
    let mut told = scanned.library.folder_scans().subscribe();

    let rescans = scanned.library.rescan_folders().await.unwrap();

    let ended: Vec<Ended> = rescans
        .iter()
        .map(|rescan| Ended::Rescanned(rescan.id))
        .collect();
    assert_eq!(scans_ended(&mut told), ended);
    assert_eq!(scanned.library.folder_scans().current(), []);
}

#[tokio::test]
async fn tells_of_a_rescan_of_a_folder_no_longer_in_the_library() {
    let comics = comics("scans-rescan-gone");
    let (scanned, _, _) = Scanned::folder("scans-rescan-gone", comics.path()).await;
    scanned.library.remove_folder(scanned.id).await.unwrap();
    let mut told = scanned.library.folder_scans().subscribe();

    let ended = scanned
        .library
        .rescan_folder_followed(scanned.id, ResultKept::UntilForgotten)
        .await;

    assert_eq!(
        (scans_ended(&mut told), ended.failure),
        (
            vec![Ended::Failed(ScanFailure::FolderNotFound)],
            Some(ScanFailure::FolderNotFound)
        )
    );
}

#[tokio::test]
async fn logs_why_a_scan_failed() {
    let (library, home) = empty_library("scans-failure-logged").await;
    let log = CapturedLog::default();
    let _capturing = log.capture();

    library
        .add_folder_followed(home.path().join("nowhere"), ResultKept::UntilForgotten)
        .await;

    let warnings = log.warnings();
    assert!(
        warnings
            .iter()
            .any(|line| line.contains("a folder's scan failed") && line.contains("nowhere")),
        "{warnings:#?}"
    );
}

#[tokio::test]
async fn tells_whether_a_page_or_the_app_itself_started_an_add() {
    let (library, _home) = empty_library("scans-started-by").await;
    let picked = comics("scans-started-by-picked");
    let dropped = comics("scans-started-by-dropped");
    let mut told = library.folder_scans().subscribe();

    library
        .add_folder_followed(picked.path().to_path_buf(), ResultKept::Never)
        .await;
    library
        .add_folder(dropped.path().to_path_buf())
        .await
        .unwrap();

    let mut starters: Vec<StartedBy> = std::iter::from_fn(|| told.try_recv().ok())
        .filter_map(|state| match state.task {
            ScanTask::Adding { started_by, .. } => Some(started_by),
            ScanTask::Rescanning { .. } | ScanTask::Importing { .. } => None,
        })
        .collect();
    starters.dedup();
    assert_eq!(starters, [StartedBy::Page, StartedBy::App]);
}
