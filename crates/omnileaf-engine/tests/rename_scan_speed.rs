#![expect(
    clippy::unwrap_used,
    reason = "the benchmark uses generated files in scratch folders"
)]

mod support;

use std::{
    fs,
    time::{Duration, SystemTime},
};

use omnileaf_engine::{FileChanges, Library, RescanOutcome};
use omnileaf_testkit::{
    GENERATED_LIBRARY_NAME, GeneratedLibrary, Sampling, SpeedTrial, TimingBudget,
    write_generated_library,
};
use support::{FixedClock, ScratchFolder};

const ONE_PAGE_LIBRARY: GeneratedLibrary = GeneratedLibrary {
    series: 100,
    books_per_series: 10,
    pages_per_book: 1,
};
const BOOKS: u32 = ONE_PAGE_LIBRARY.books();
const BUDGET: Duration = Duration::from_secs(3);
const REFRESHED_AT: Duration = Duration::from_secs(1_900_000_000);
const LARGE_SERIES: GeneratedLibrary = GeneratedLibrary {
    series: 1,
    books_per_series: 1_000,
    pages_per_book: 1,
};

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the comparison records each optimised sample"
)]
#[ignore = "compare the optimised rescan against the base in an exclusive timing window"]
async fn rescans_one_renamed_series_among_990_books_whose_metadata_needs_refreshing() {
    let trial = SpeedTrial {
        measured: "moving 10 books while refreshing 990 existing files",
        sampling: Sampling::Once,
        budget: TimingBudget::from_env(BUDGET),
    };
    let outcome = trial
        .run(
            async |pass| {
                let home = ScratchFolder::new(&format!("mixed-rescan-home-{pass}"));
                let comics = ScratchFolder::new(&format!("mixed-rescan-comics-{pass}"));
                let paths = write_generated_library(comics.path(), ONE_PAGE_LIBRARY).unwrap();
                let root = comics.path().join(GENERATED_LIBRARY_NAME);
                let library = Library::open(home.path().to_path_buf(), FixedClock)
                    .await
                    .unwrap();
                let scan = library.add_folder(root.clone()).await.unwrap();
                assert_eq!(scan.books, BOOKS);
                let folder = library
                    .folders(None)
                    .await
                    .unwrap()
                    .folders
                    .last()
                    .unwrap()
                    .id;
                let original = root.join("Sample Series 001");
                let stamp = SystemTime::UNIX_EPOCH + REFRESHED_AT;
                for path in paths {
                    let file = comics.path().join(path);
                    if !file.starts_with(&original) {
                        fs::File::options()
                            .write(true)
                            .open(file)
                            .unwrap()
                            .set_modified(stamp)
                            .unwrap();
                    }
                }
                fs::rename(original, root.join("Sample Series Renamed")).unwrap();
                (library, folder, home, comics)
            },
            async |(library, folder, _, _)| {
                let rescan = library.rescan_folder(*folder).await.unwrap();
                assert_eq!(
                    rescan.outcome,
                    RescanOutcome::Rescanned(FileChanges {
                        moved: u32::from(ONE_PAGE_LIBRARY.books_per_series),
                        updated: BOOKS - u32::from(ONE_PAGE_LIBRARY.books_per_series),
                        ..FileChanges::default()
                    })
                );
            },
        )
        .await;
    eprintln!("{outcome}");
    assert!(outcome.is_within_budget(), "{outcome}");
}

#[derive(Clone, Copy)]
enum RescanMoves {
    Folder,
    Split,
    Files,
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the comparison logs each optimised sample"
)]
#[ignore = "compare the optimised rescans against the base in an exclusive timing window"]
async fn compares_rescanning_a_large_folder_rename_a_split_and_ordinary_file_moves() {
    for (layout, kind, measured) in [
        (
            LARGE_SERIES,
            RescanMoves::Folder,
            "moving one 1,000-book folder",
        ),
        (
            LARGE_SERIES,
            RescanMoves::Split,
            "splitting a 1,000-book folder",
        ),
        (
            ONE_PAGE_LIBRARY,
            RescanMoves::Files,
            "moving one series and renaming 990 files",
        ),
    ] {
        let trial = SpeedTrial {
            measured,
            sampling: Sampling::Once,
            budget: TimingBudget::from_env(BUDGET),
        };
        let outcome = trial
            .run(
                async |pass| {
                    let home = ScratchFolder::new(&format!("moving-rescan-home-{pass}"));
                    let comics = ScratchFolder::new(&format!("moving-rescan-comics-{pass}"));
                    let paths = write_generated_library(comics.path(), layout).unwrap();
                    let root = comics.path().join(GENERATED_LIBRARY_NAME);
                    let library = Library::open(home.path().to_path_buf(), FixedClock)
                        .await
                        .unwrap();
                    let scan = library.add_folder(root.clone()).await.unwrap();
                    assert_eq!(scan.books, BOOKS);
                    let folder = library
                        .folders(None)
                        .await
                        .unwrap()
                        .folders
                        .last()
                        .unwrap()
                        .id;
                    let original = root.join("Sample Series 001");
                    let first_destination = root.join("Sample Series Renamed");
                    match kind {
                        RescanMoves::Folder => fs::rename(original, first_destination).unwrap(),
                        RescanMoves::Split => {
                            let second_destination = root.join("Sample Series Split");
                            fs::create_dir(&first_destination).unwrap();
                            fs::create_dir(&second_destination).unwrap();
                            for (index, path) in paths.into_iter().enumerate() {
                                let destination = if index.is_multiple_of(2) {
                                    &first_destination
                                } else {
                                    &second_destination
                                };
                                let name = path.file_name().unwrap();
                                fs::rename(comics.path().join(&path), destination.join(name))
                                    .unwrap();
                            }
                            fs::remove_dir(original).unwrap();
                        }
                        RescanMoves::Files => {
                            fs::rename(&original, first_destination).unwrap();
                            for path in paths {
                                let file = comics.path().join(path);
                                if !file.starts_with(&original) {
                                    fs::rename(&file, file.with_extension("renamed.cbz")).unwrap();
                                }
                            }
                        }
                    }
                    (library, folder, home, comics)
                },
                async |(library, folder, _, _)| {
                    let rescan = library.rescan_folder(*folder).await.unwrap();
                    assert_eq!(
                        rescan.outcome,
                        RescanOutcome::Rescanned(FileChanges {
                            moved: BOOKS,
                            ..FileChanges::default()
                        })
                    );
                },
            )
            .await;
        eprintln!("{outcome}");
        assert!(outcome.is_within_budget(), "{outcome}");
    }
}
