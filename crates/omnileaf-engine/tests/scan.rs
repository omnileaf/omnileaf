#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated library in a scratch folder, so a failed set-up should stop the test"
)]

mod books;
mod details;
#[cfg(feature = "rar")]
mod rar_books;
mod scanned;
mod support;
#[expect(
    dead_code,
    reason = "these tests read only the counts of the scans they start"
)]
mod told_scans;
mod volume_recounts;

use std::fs;
#[cfg(not(feature = "rar"))]
use std::path::Path;

use books::{write_book, write_book_with, write_page};
use details::stored_details;
use omnileaf_db::rusqlite::types::Value;
use omnileaf_engine::{
    FileChanges, FolderBeingAdded, FolderScan, FolderScanState, Library, LibraryError,
    LibraryListing, RescanOutcome, ScanCount, ScanTask,
};
#[cfg(not(feature = "rar"))]
use omnileaf_engine::{FileType, SkippedType};
use omnileaf_sync_proto::SourceId;
#[cfg(feature = "rar")]
use omnileaf_testkit::RarFormat;
use omnileaf_testkit::{
    ArchiveEntry, Packing, PageShape, SAMPLE_LIBRARY, SAMPLE_LIBRARY_NAME, cb7, page_png,
    write_sample_library,
};
#[cfg(feature = "rar")]
use rar_books::write_rar_book;
use scanned::{Scanned, owned};
use support::{FixedClock, ScratchFolder};
use told_scans::running_counts;

const FULL_COMIC_INFO: &str = "<ComicInfo>
    <Series>Sample Series 01</Series>
    <Number>1</Number>
    <Title>Sample Story</Title>
    <Volume>2</Volume>
    <Summary>A sample summary.</Summary>
    <Writer>Sample Author</Writer>
    <Penciller>Sample Artist, Second Artist</Penciller>
    <Inker>Sample Artist</Inker>
    <Colorist>Sample Colourist</Colorist>
    <Letterer>Sample Letterer</Letterer>
    <CoverArtist>Sample Cover Artist</CoverArtist>
    <Editor>Sample Editor</Editor>
    <Publisher>Sample Publisher</Publisher>
    <Genre>Mystery, Adventure</Genre>
    <Tags>harbour</Tags>
    <Format>Digital</Format>
    <LanguageISO>en</LanguageISO>
    <Manga>YesAndRightToLeft</Manga>
    <AgeRating>Adults Only 18+</AgeRating>
    <Year>2019</Year>
</ComicInfo>";

fn stored_names(scanned: &Scanned, sql: &str) -> Vec<(String, String)> {
    scanned
        .connection()
        .prepare(sql)
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

fn owned_pairs(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
    pairs
        .iter()
        .map(|(code, name)| ((*code).to_owned(), (*name).to_owned()))
        .collect()
}

const UNKNOWN_RAR_SIGNATURE: &[u8] = b"Rar!\x1a\x07\x02\x00";
#[cfg(not(feature = "rar"))]
const LOCATIONS_LISTED_PER_TYPE: usize = 20;

fn sample_library(name: &str) -> ScratchFolder {
    let folder = ScratchFolder::new(name);
    write_sample_library(folder.path()).unwrap();
    folder
}

const SERIES_04_FOLDER: &str = "Sample Author/Sample Series 04 (2019)";
const SERIES_04_ARCHIVES: &[&str] = &[
    "Volume 01/Sample Series 04 c001.cbz",
    "Volume 01/Sample Series 04 c002.5 [GroupName].cbz",
    "Volume 01/Sample Series 04 v02 c005.cbz",
    "Volume 01/Sample Series 04 v01 003.cbz",
    "Volume 01/Sample Series 04 v01.cbz",
    "Sample Series 04 Vol. 07/Sample Series 04 c030.cbz",
    "Volume 08 [GroupName]/Sample Series 04 c040.cbz",
    "Sample Series 04 v03 c017.cbz",
    "Sample Series 04 v04-06.cbz",
    "Sample Series 04 c020-022.cbz",
    "Sample Series 04 015.cbz",
    "Sample Series 04 Art Book.cbz",
    "Specials/Sample Series 04 Extras.cbz",
    "Specials/Sample Series 04 Omake 02.cbz",
    "Specials/Sample Series 04 v01 c002.cbz",
];
const SERIES_04_IMAGE_FOLDERS: &[&str] = &["v02/003", "v02/Extra Pages"];
const STORED_NUMBERING: &str = "SELECT title, concat_ws(' ', kind, first_number, last_number,
    number_source, volume_number, volume_source) FROM book ORDER BY title";

fn series_laid_out_in_folders(name: &str) -> ScratchFolder {
    let comics = ScratchFolder::new(name);
    let series = comics.path().join(SERIES_04_FOLDER);
    for (book, seed) in SERIES_04_ARCHIVES.iter().zip(1..) {
        write_book(&series.join(book), seed);
    }
    for (book, seed) in SERIES_04_IMAGE_FOLDERS.iter().zip(20..) {
        write_page(&series.join(book), seed);
    }
    let series_05 = comics.path().join("Sample Author/Sample Series 05 Vol 2");
    write_book(&series_05.join("c001.cbz"), 30);
    write_book(&series_05.join("specials/Sample Bonus.cbz"), 33);
    write_book(&comics.path().join("Sample One-Shot [GroupName].cbz"), 31);
    write_book(&comics.path().join("Sample Series 06 003.cbz"), 32);
    comics
}

fn series_sources(scanned: &Scanned) -> Vec<Value> {
    scanned
        .connection()
        .prepare("SELECT source_id FROM series ORDER BY local_id")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[tokio::test]
async fn scans_each_series_folder_into_a_series_of_its_books() {
    let comics = sample_library("scan-sample");

    let (scanned, scan, _) =
        Scanned::folder("scan-sample", &comics.path().join(SAMPLE_LIBRARY_NAME)).await;

    assert_eq!(
        scanned.series(),
        owned(&[
            ("Sample Series 01", 3),
            ("Sample Series 02", 2),
            ("Sample Series 03", 2)
        ])
    );
    assert_eq!(
        scan,
        FolderScan {
            folder: Some(scanned.id),
            name: SAMPLE_LIBRARY_NAME.to_owned(),
            series: Some(3),
            books: Some(7),
            unreadable_books: Some(0),
            unsupported_books: Some(0),
            unreadable_folders: Some(0),
            skipped_types: Vec::new(),
        }
    );
}

#[tokio::test]
async fn files_every_series_found_under_the_local_library_source() {
    let comics = sample_library("scan-local-source");

    let (scanned, _, _) = Scanned::folder(
        "scan-local-source",
        &comics.path().join(SAMPLE_LIBRARY_NAME),
    )
    .await;

    let local = Value::Blob(SourceId::local().as_bytes().to_vec());
    assert_eq!(series_sources(&scanned), vec![local; SAMPLE_LIBRARY.len()]);
}

#[tokio::test]
async fn counts_the_books_a_folder_holds() {
    let comics = sample_library("scan-folder-count");

    let (scanned, _, _) = Scanned::folder(
        "scan-folder-count",
        &comics.path().join(SAMPLE_LIBRARY_NAME),
    )
    .await;

    assert_eq!(
        scanned.library.folder_book_count(scanned.id).await.unwrap(),
        7
    );
}

#[tokio::test]
async fn counts_a_book_held_twice_in_a_folder_once() {
    let comics = ScratchFolder::new("scan-folder-copies");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    write_book(&comics.path().join("Copies/v01.cbz"), 1);

    let (scanned, _, _) = Scanned::folder("scan-folder-copies", comics.path()).await;

    assert_eq!(
        scanned.library.folder_book_count(scanned.id).await.unwrap(),
        1
    );
}

#[tokio::test]
async fn names_the_folder_it_adds_before_finding_its_books() {
    let comics = sample_library("scan-adding");
    let folder = comics.path().join(SAMPLE_LIBRARY_NAME);

    let (_, _, told) = Scanned::folder("scan-adding", &folder).await;

    let named = told.iter().find_map(being_added).unwrap();
    assert_eq!(
        named,
        &FolderBeingAdded {
            name: SAMPLE_LIBRARY_NAME.to_owned(),
            location: folder.display().to_string(),
        }
    );
    assert_eq!(
        counts_once_named(&told).first(),
        Some(&ScanCount::Finding { found: Some(0) })
    );
}

#[tokio::test]
async fn reports_finding_the_books_then_reading_each_one_found() {
    let comics = sample_library("scan-progress");

    let (_, _, told) =
        Scanned::folder("scan-progress", &comics.path().join(SAMPLE_LIBRARY_NAME)).await;

    let counts = counts_once_named(&told);
    let reading = &counts[finding_steps(&counts).len()..];
    assert_eq!(
        reading.first(),
        Some(&ScanCount::Reading {
            scanned: Some(0),
            total: Some(7)
        })
    );
    assert_eq!(
        reading.last(),
        Some(&ScanCount::Reading {
            scanned: Some(7),
            total: Some(7)
        })
    );
    assert!(reading.is_sorted_by_key(|step| match step {
        ScanCount::Reading { scanned, .. } => Some(*scanned),
        ScanCount::Finding { .. } => None,
    }));
}

#[tokio::test]
async fn counts_the_books_found_so_far_until_all_are_found() {
    let comics = sample_library("scan-found-so-far");

    let (_, _, told) = Scanned::folder(
        "scan-found-so-far",
        &comics.path().join(SAMPLE_LIBRARY_NAME),
    )
    .await;

    let found = finding_steps(&counts_once_named(&told));
    assert!(found.windows(2).all(|pair| pair[0] < pair[1]));
    assert_eq!(found.last(), Some(&7));
}

fn being_added(state: &FolderScanState) -> Option<&FolderBeingAdded> {
    match &state.task {
        ScanTask::Adding { being_added, .. } => being_added.as_ref(),
        ScanTask::Rescanning { .. } | ScanTask::Importing { .. } => None,
    }
}

fn counts_once_named(told: &[FolderScanState]) -> Vec<ScanCount> {
    running_counts(
        told.iter()
            .skip_while(|state| being_added(state).is_none())
            .skip(1),
    )
}

fn finding_steps(counts: &[ScanCount]) -> Vec<u32> {
    counts
        .iter()
        .map_while(|count| match count {
            ScanCount::Finding { found } => *found,
            ScanCount::Reading { .. } => None,
        })
        .collect()
}

#[tokio::test]
async fn makes_a_book_at_the_top_of_the_folder_its_own_series() {
    let comics = ScratchFolder::new("scan-one-shots");
    write_book(&comics.path().join("Sample One-Shot.cbz"), 1);
    write_page(&comics.path().join("Sample Chapter"), 2);

    let (scanned, _, _) = Scanned::folder("scan-one-shots", comics.path()).await;

    assert_eq!(
        scanned.series(),
        owned(&[("Sample Chapter", 1), ("Sample One-Shot", 1)])
    );
}

#[tokio::test]
async fn names_each_series_and_book_without_their_tags_or_the_series_year() {
    let comics = ScratchFolder::new("scan-tags");
    write_book(
        &comics
            .path()
            .join("Sample Series 04 (2019) [GroupName]/Sample Series 04 v01 [EN] (Digital).cbz"),
        1,
    );
    write_page(
        &comics.path().join("[GroupName] Sample One-Shot (Digital)"),
        2,
    );

    let (scanned, _, _) = Scanned::folder("scan-tags", comics.path()).await;

    assert_eq!(
        scanned.series(),
        owned(&[("Sample One-Shot", 1), ("Sample Series 04", 1)])
    );
    assert_eq!(
        scanned.books_in("Sample Series 04"),
        ["Sample Series 04 v01"]
    );
    assert_eq!(scanned.books_in("Sample One-Shot"), ["Sample One-Shot"]);
}

#[tokio::test]
async fn files_the_books_in_volume_and_specials_folders_in_the_series_holding_them() {
    let comics = series_laid_out_in_folders("scan-series-folders");

    let (scanned, _, _) = Scanned::folder("scan-series-folders", comics.path()).await;

    assert_eq!(
        scanned.series(),
        owned(&[
            ("Sample One-Shot", 1),
            ("Sample Series 04", 17),
            ("Sample Series 05 Vol 2", 2),
            ("Sample Series 06 003", 1)
        ])
    );
}

#[tokio::test]
async fn keeps_same_name_series_folders_under_two_writers_apart() {
    let comics = ScratchFolder::new("scan-same-name-folders");
    write_book(&comics.path().join("Author A/Sample Series 02/v01.cbz"), 1);
    write_book(&comics.path().join("Author B/Sample Series 02/v01.cbz"), 2);

    let (scanned, scan, _) = Scanned::folder("scan-same-name-folders", comics.path()).await;

    assert_eq!(
        scanned.series(),
        owned(&[("Sample Series 02", 1), ("Sample Series 02", 1)])
    );
    assert_eq!(scan.series, Some(2));
}

#[tokio::test]
async fn keeps_the_same_series_folder_in_two_linked_folders_apart() {
    let first = ScratchFolder::new("scan-first-linked-folder");
    let second = ScratchFolder::new("scan-second-linked-folder");
    write_book(&first.path().join("Sample Series 02/v01.cbz"), 1);
    write_book(&second.path().join("Sample Series 02/v01.cbz"), 2);
    let (scanned, _, _) = Scanned::folder("scan-two-linked-folders", first.path()).await;

    scanned
        .library
        .add_folder(second.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(
        scanned.series(),
        owned(&[("Sample Series 02", 1), ("Sample Series 02", 1)])
    );
}

#[tokio::test]
async fn files_the_same_series_folder_in_two_linked_folders_of_one_name_in_one_series() {
    let places = ["scan-first-of-one-name", "scan-second-of-one-name"].map(ScratchFolder::new);
    let [first, second] = places.each_ref().map(|place| place.path().join("Comics"));
    write_book(&first.join("Sample Series 02/v01.cbz"), 1);
    write_book(&second.join("Sample Series 02/v01.cbz"), 2);
    let (scanned, _, _) = Scanned::folder("scan-two-folders-of-one-name", &first).await;

    scanned.library.add_folder(second).await.unwrap();

    let listed = scanned
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series;
    let ids: Vec<String> = listed.iter().map(|series| series.id.to_string()).collect();
    assert_eq!(ids, ["a628e688-6224-87e6-8325-ec35e2974987"]);
    assert_eq!(scanned.series(), owned(&[("Sample Series 02", 2)]));
}

#[tokio::test]
async fn keeps_the_year_and_title_of_each_series_and_where_each_came_from() {
    let comics = ScratchFolder::new("scan-series-sources");
    write_book(&comics.path().join("Sample Series 04 (2019)/v01.cbz"), 1);
    write_book(&comics.path().join("Sample One-Shot.cbz"), 2);

    let (scanned, _, _) = Scanned::folder("scan-series-sources", comics.path()).await;

    let named: Vec<Vec<Value>> = scanned
        .connection()
        .prepare("SELECT title, year, year_source, title_source FROM series ORDER BY title")
        .unwrap()
        .query_map([], |row| (0..4).map(|column| row.get(column)).collect())
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    let text = |value: &str| Value::Text(value.to_owned());
    assert_eq!(
        named,
        [
            vec![
                text("Sample One-Shot"),
                Value::Null,
                Value::Null,
                text("file_name")
            ],
            vec![
                text("Sample Series 04"),
                Value::Integer(2019),
                text("folder_name"),
                text("folder_name")
            ],
        ]
    );
}

#[tokio::test]
async fn makes_a_specials_or_volume_folder_in_the_folder_added_a_series_of_its_own() {
    let comics = ScratchFolder::new("scan-top-specials");
    write_book(
        &comics.path().join("Specials/Sample Series 04 Extras.cbz"),
        1,
    );
    write_book(&comics.path().join("Volume 01/c001.cbz"), 2);

    let (scanned, _, _) = Scanned::folder("scan-top-specials", comics.path()).await;

    assert_eq!(
        scanned.series(),
        owned(&[("Specials", 1), ("Volume 01", 1)])
    );
}

#[tokio::test]
async fn makes_a_folder_of_images_added_on_its_own_a_series_named_after_it() {
    let comics = ScratchFolder::new("scan-linked-images");
    let linked = comics.path().join("Sample One-Shot v01 [GroupName]");
    write_page(&linked, 1);

    let (scanned, _, _) = Scanned::folder("scan-linked-images", &linked).await;

    assert_eq!(scanned.series(), owned(&[("Sample One-Shot v01", 1)]));
    assert_eq!(
        stored_names(&scanned, STORED_NUMBERING),
        owned_pairs(&[("Sample One-Shot v01", "volume 1000 1000 file_name")])
    );
}

#[tokio::test]
async fn files_a_folder_of_images_added_on_its_own_with_no_number_as_an_unnumbered_chapter() {
    let comics = ScratchFolder::new("scan-linked-unnumbered-images");
    let linked = comics.path().join("Sample One-Shot [GroupName]");
    write_page(&linked, 1);

    let (scanned, _, _) = Scanned::folder("scan-linked-unnumbered-images", &linked).await;

    assert_eq!(
        stored_names(&scanned, STORED_NUMBERING),
        owned_pairs(&[("Sample One-Shot", "chapter")])
    );
}

#[tokio::test]
async fn orders_a_series_books_by_the_numbers_their_names_and_folders_give() {
    let comics = series_laid_out_in_folders("scan-reading-order");

    let (scanned, _, _) = Scanned::folder("scan-reading-order", comics.path()).await;

    assert_eq!(
        scanned.books_in("Sample Series 04"),
        [
            "Sample Series 04 c001",
            "Sample Series 04 c002.5",
            "Sample Series 04 v01 003",
            "Sample Series 04 v01",
            "003",
            "Sample Series 04 v02 c005",
            "Extra Pages",
            "Sample Series 04 v03 c017",
            "Sample Series 04 v04-06",
            "Sample Series 04 c030",
            "Sample Series 04 c040",
            "Sample Series 04 015",
            "Sample Series 04 c020-022",
            "Sample Series 04 Omake 02",
            "Sample Series 04 v01 c002",
            "Sample Series 04 Art Book",
            "Sample Series 04 Extras",
        ]
    );
}

#[tokio::test]
async fn stores_the_kind_and_numbers_each_book_is_filed_with_and_where_they_were_read() {
    let comics = series_laid_out_in_folders("scan-numbering");

    let (scanned, _, _) = Scanned::folder("scan-numbering", comics.path()).await;

    assert_eq!(
        stored_names(&scanned, STORED_NUMBERING),
        owned_pairs(&[
            ("003", "chapter 3000 3000 file_name 2000 folder_name"),
            ("Extra Pages", "chapter 2000 folder_name"),
            ("Sample Bonus", "special"),
            ("Sample One-Shot", "chapter"),
            ("Sample Series 04 015", "chapter 15000 15000 file_name"),
            ("Sample Series 04 Art Book", "special"),
            ("Sample Series 04 Extras", "special"),
            ("Sample Series 04 Omake 02", "special 2000 2000 file_name"),
            (
                "Sample Series 04 c001",
                "chapter 1000 1000 file_name 1000 folder_name"
            ),
            (
                "Sample Series 04 c002.5",
                "chapter 2500 2500 file_name 1000 folder_name"
            ),
            ("Sample Series 04 c020-022", "chapter 20000 22000 file_name"),
            (
                "Sample Series 04 c030",
                "chapter 30000 30000 file_name 7000 folder_name"
            ),
            (
                "Sample Series 04 c040",
                "chapter 40000 40000 file_name 8000 folder_name"
            ),
            ("Sample Series 04 v01", "chapter 1000 file_name"),
            (
                "Sample Series 04 v01 003",
                "chapter 3000 3000 file_name 1000 file_name"
            ),
            ("Sample Series 04 v01 c002", "special 2000 2000 file_name"),
            (
                "Sample Series 04 v02 c005",
                "chapter 5000 5000 file_name 2000 file_name"
            ),
            (
                "Sample Series 04 v03 c017",
                "chapter 17000 17000 file_name 3000 file_name"
            ),
            ("Sample Series 04 v04-06", "volume 4000 6000 file_name"),
            ("Sample Series 06 003", "chapter"),
            ("c001", "chapter 1000 1000 file_name"),
        ])
    );
}

#[tokio::test]
async fn leaves_out_macos_resource_folders_and_hidden_files() {
    let comics = ScratchFolder::new("scan-clutter");
    for (path, seed) in [
        ("Sample Series 01/v01.cbz", 1),
        ("Sample Series 01/.v02.cbz", 2),
        (".Sample Hidden/v01.cbz", 3),
        ("__MACOSX/Sample Series 01/v01.cbz", 4),
    ] {
        write_book(&comics.path().join(path), seed);
    }

    let (scanned, scan, _) = Scanned::folder("scan-clutter", comics.path()).await;

    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 1)]));
    assert_eq!(scan.books, Some(1));
}

#[tokio::test]
async fn counts_the_books_it_cannot_read_and_carries_on() {
    let comics = ScratchFolder::new("scan-damaged");
    comics.write("Sample Series 01/v02.cbz", b"");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);

    let (scanned, scan, _) = Scanned::folder("scan-damaged", comics.path()).await;

    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 1)]));
    assert_eq!((scan.books, scan.unreadable_books), (Some(1), Some(1)));
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn counts_the_rar_books_it_cannot_open_yet_apart_from_damaged_ones() {
    let comics = ScratchFolder::new("scan-not-yet");
    comics.write("Sample Series 01/v02.cbz", b"");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    fs::write(
        comics.path().join("Sample Series 01/v03.cbr"),
        b"Rar!\x1a\x07\x02\x00",
    )
    .unwrap();

    let (_, scan, _) = Scanned::folder("scan-not-yet", comics.path()).await;

    assert_eq!(
        (scan.books, scan.unreadable_books, scan.unsupported_books),
        (Some(1), Some(1), Some(1))
    );
}

#[cfg(not(feature = "rar"))]
fn cbr_type() -> FileType {
    FileType::try_from("cbr".to_owned()).unwrap()
}

#[cfg(not(feature = "rar"))]
fn location_in_series(name: &str) -> String {
    Path::new("Sample Series 01")
        .join(name)
        .display()
        .to_string()
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn scans_a_cbr_and_a_rar_as_books_of_their_series() {
    let comics = ScratchFolder::new("scan-rar");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    write_rar_book(
        &comics.path().join("Sample Series 01/v02.cbr"),
        2,
        RarFormat::RAR5,
    );
    write_rar_book(
        &comics.path().join("Sample Series 01/v03.rar"),
        3,
        RarFormat::RAR4,
    );

    let (scanned, scan, _) = Scanned::folder("scan-rar", comics.path()).await;

    assert_eq!(
        (
            scan.books,
            scan.unreadable_books,
            scan.unsupported_books,
            scan.skipped_types
        ),
        (Some(3), Some(0), Some(0), Vec::new())
    );
    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 3)]));
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn counts_a_cbr_of_a_rar_version_it_cannot_open_as_unreadable() {
    let comics = ScratchFolder::new("scan-rar-unknown-version");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    comics.write("Sample Series 01/v02.cbr", UNKNOWN_RAR_SIGNATURE);

    let (_, scan, _) = Scanned::folder("scan-rar-unknown-version", comics.path()).await;

    assert_eq!(
        (
            scan.books,
            scan.unreadable_books,
            scan.unsupported_books,
            scan.skipped_types
        ),
        (Some(1), Some(1), Some(0), Vec::new())
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn lists_a_file_it_skips_for_a_type_the_app_does_not_read() {
    let comics = ScratchFolder::new("scan-skipped");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    comics.write("Sample Series 01/v02.cbr", UNKNOWN_RAR_SIGNATURE);

    let (_, scan, _) = Scanned::folder("scan-skipped", comics.path()).await;

    assert_eq!(
        scan.skipped_types,
        [SkippedType {
            file_type: cbr_type(),
            files: Some(1),
            first_locations: vec![location_in_series("v02.cbr")],
        }]
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn lists_a_plain_rar_file_among_the_files_it_skips() {
    let comics = ScratchFolder::new("scan-skipped-rar");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    comics.write("Sample Series 01/v02.rar", UNKNOWN_RAR_SIGNATURE);

    let (_, scan, _) = Scanned::folder("scan-skipped-rar", comics.path()).await;

    assert_eq!(
        (scan.unsupported_books, scan.skipped_types),
        (
            Some(1),
            vec![SkippedType {
                file_type: FileType::try_from("rar".to_owned()).unwrap(),
                files: Some(1),
                first_locations: vec![location_in_series("v02.rar")],
            }]
        )
    );
}

#[tokio::test]
async fn takes_no_backup_kept_among_the_books_for_a_book_or_a_file_it_skips() {
    let comics = ScratchFolder::new("scan-backups");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    for folder in ["", "Backups/", "Sample Series 01/"] {
        for name in [
            "omnileaf-2026-01-01-0900.omnileaf-backup",
            "omnileaf-before-restore-2026-01-01-0900.omnileaf-backup",
            "omnileaf-2026-01-02-0900.omnileaf-backup.partial",
        ] {
            comics.write(&format!("{folder}{name}"), b"OMNILEAF-BACKUP\0\x02");
        }
    }

    let (scanned, scan, _) = Scanned::folder("scan-backups", comics.path()).await;

    assert_eq!(
        (
            scan.books,
            scan.unreadable_books,
            scan.unsupported_books,
            scan.skipped_types
        ),
        (Some(1), Some(0), Some(0), Vec::new())
    );
    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 1)]));
}

#[tokio::test]
async fn counts_a_file_of_a_type_it_reads_holding_an_archive_it_cannot_as_unreadable() {
    let comics = ScratchFolder::new("scan-skipped-cbz");
    comics.write("Sample Series 01/v01.cbz", UNKNOWN_RAR_SIGNATURE);
    comics.write("Sample Series 01/v02.cb7", UNKNOWN_RAR_SIGNATURE);

    let (_, scan, _) = Scanned::folder("scan-skipped-cbz", comics.path()).await;

    assert_eq!(
        (
            scan.unreadable_books,
            scan.unsupported_books,
            scan.skipped_types
        ),
        (Some(2), Some(0), Vec::new())
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn counts_as_unsupported_exactly_the_files_it_lists_as_skipped() {
    let comics = ScratchFolder::new("scan-skipped-all-listed");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    for name in ["v02.cbr", "v03.rar", "v04.cbz", "v05.cb7"] {
        comics.write(&format!("Sample Series 01/{name}"), UNKNOWN_RAR_SIGNATURE);
    }
    comics.write("Sample Series 01/v06.cbr", b"");

    let (_, scan, _) = Scanned::folder("scan-skipped-all-listed", comics.path()).await;

    let listed: Option<u32> = scan.skipped_types.iter().map(|skipped| skipped.files).sum();
    assert_eq!(scan.unsupported_books, listed);
}

#[tokio::test]
async fn counts_a_damaged_cbr_as_unreadable_without_listing_it() {
    let comics = ScratchFolder::new("scan-skipped-damaged");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    comics.write("Sample Series 01/v02.cbr", b"");

    let (_, scan, _) = Scanned::folder("scan-skipped-damaged", comics.path()).await;

    assert_eq!(
        (
            scan.unreadable_books,
            scan.unsupported_books,
            scan.skipped_types
        ),
        (Some(1), Some(0), Vec::new())
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn lists_only_the_first_files_of_a_type_it_skips_with_how_many_it_skipped() {
    let comics = ScratchFolder::new("scan-skipped-many");
    let names: Vec<String> = (1..=25).map(|volume| format!("v{volume:02}.cbr")).collect();
    for name in &names {
        comics.write(&format!("Sample Series 01/{name}"), UNKNOWN_RAR_SIGNATURE);
    }

    let (_, scan, _) = Scanned::folder("scan-skipped-many", comics.path()).await;

    assert_eq!(
        scan.skipped_types,
        [SkippedType {
            file_type: cbr_type(),
            files: Some(25),
            first_locations: names[..LOCATIONS_LISTED_PER_TYPE]
                .iter()
                .map(|name| location_in_series(name))
                .collect(),
        }]
    );
}

#[tokio::test]
async fn scans_a_cb7_as_a_book_of_its_series() {
    let comics = ScratchFolder::new("scan-cb7");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    let pages = [ArchiveEntry {
        name: "001.png".to_owned(),
        bytes: page_png(2, 0, PageShape::Portrait).unwrap(),
    }];
    comics.write(
        "Sample Series 01/v02.cb7",
        &cb7(&pages, Packing::Solid).unwrap(),
    );

    let (scanned, scan, _) = Scanned::folder("scan-cb7", comics.path()).await;

    assert_eq!(scanned.books_in("Sample Series 01"), ["v01", "v02"]);
    assert_eq!((scan.books, scan.unreadable_books), (Some(2), Some(0)));
}

#[tokio::test]
async fn titles_and_orders_books_by_file_name_whatever_their_comic_info_titles() {
    let comics = ScratchFolder::new("scan-titles");
    for (name, seed, story) in [
        ("v01", 1, "Sample Zebra Story"),
        ("v02", 2, "Sample Apple Story"),
    ] {
        write_book_with(
            &comics.path().join(format!("Sample Series 01/{name}.cbz")),
            seed,
            Some(&format!("<ComicInfo><Title>{story}</Title></ComicInfo>")),
        );
    }

    let (scanned, _, _) = Scanned::folder("scan-titles", comics.path()).await;

    assert_eq!(scanned.books_in("Sample Series 01"), ["v01", "v02"]);
}

#[tokio::test]
async fn keeps_the_details_each_book_s_comic_info_gives() {
    let comics = ScratchFolder::new("scan-details");
    write_book_with(
        &comics.path().join("Sample Series 01/v01.cbz"),
        1,
        Some(FULL_COMIC_INFO),
    );

    let (scanned, _, _) = Scanned::folder("scan-details", comics.path()).await;

    let text = |value: &str| Value::Text(value.to_owned());
    assert_eq!(
        stored_details(&scanned.connection()),
        [vec![
            text("Sample Series 01"),
            text("1"),
            text("Sample Story"),
            Value::Integer(2),
            text("A sample summary."),
            text("Sample Publisher"),
            text("Digital"),
            text("en"),
            text("right_to_left"),
            text("adults_only_18"),
            Value::Integer(2019),
        ]]
    );
}

#[tokio::test]
async fn keeps_the_people_and_tags_each_book_s_comic_info_names() {
    let comics = ScratchFolder::new("scan-people-and-tags");
    write_book_with(
        &comics.path().join("Sample Series 01/v01.cbz"),
        1,
        Some(FULL_COMIC_INFO),
    );

    let (scanned, _, _) = Scanned::folder("scan-people-and-tags", comics.path()).await;

    assert_eq!(
        stored_names(
            &scanned,
            "SELECT role, name FROM book_person ORDER BY role, name"
        ),
        owned_pairs(&[
            ("colourist", "Sample Colourist"),
            ("cover_artist", "Sample Cover Artist"),
            ("editor", "Sample Editor"),
            ("inker", "Sample Artist"),
            ("letterer", "Sample Letterer"),
            ("penciller", "Sample Artist"),
            ("penciller", "Second Artist"),
            ("writer", "Sample Author"),
        ])
    );
    assert_eq!(
        stored_names(
            &scanned,
            "SELECT kind, name FROM book_tag ORDER BY kind, name"
        ),
        owned_pairs(&[
            ("genre", "Adventure"),
            ("genre", "Mystery"),
            ("tag", "harbour")
        ])
    );
}

#[tokio::test]
async fn scans_a_book_whose_comic_info_cannot_be_read_with_no_details() {
    let comics = ScratchFolder::new("scan-broken-details");
    write_book_with(
        &comics.path().join("Sample Series 01/v01.cbz"),
        1,
        Some("<ComicInfo><Series>Sample Series 01</Title></ComicInfo>"),
    );

    let (scanned, scan, _) = Scanned::folder("scan-broken-details", comics.path()).await;

    assert_eq!((scan.books, scan.unreadable_books), (Some(1), Some(0)));
    assert_eq!(
        stored_details(&scanned.connection()),
        [vec![Value::Null; 11]]
    );
}

#[tokio::test]
async fn titles_a_folder_of_images_by_its_whole_name_dots_included() {
    let comics = ScratchFolder::new("scan-dotted-chapters");
    for (chapter, seed) in [("Ch 10.5", 1), ("Ch 10.6", 2)] {
        write_page(&comics.path().join("Sample Series 01").join(chapter), seed);
    }

    let (scanned, _, _) = Scanned::folder("scan-dotted-chapters", comics.path()).await;

    assert_eq!(scanned.books_in("Sample Series 01"), ["Ch 10.5", "Ch 10.6"]);
}

#[tokio::test]
async fn leaves_out_a_cover_image_beside_the_books_of_a_series() {
    let comics = ScratchFolder::new("scan-series-cover");
    let series = comics.path().join("Sample Series 01");
    write_book(&series.join("v01.cbz"), 1);
    fs::write(
        series.join("cover.jpg"),
        page_png(2, 0, PageShape::Portrait).unwrap(),
    )
    .unwrap();

    let (scanned, scan, _) = Scanned::folder("scan-series-cover", comics.path()).await;

    assert_eq!(scanned.books_in("Sample Series 01"), ["v01"]);
    assert_eq!(scan.books, Some(1));
}

#[tokio::test]
async fn counts_the_catalog_books_and_series_when_files_are_copies() {
    let comics = ScratchFolder::new("scan-duplicate-book");
    for series in ["Sample Series 01", "Sample Series 02"] {
        write_book(&comics.path().join(series).join("v01.cbz"), 1);
    }

    let (scanned, scan, _) = Scanned::folder("scan-duplicate-book", comics.path()).await;

    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 1)]));
    assert_eq!(scan.series, Some(1));
    assert_eq!(scan.books, Some(1));
}

#[tokio::test]
async fn counts_the_same_pages_once_across_batches_and_keeps_every_file() {
    let comics = ScratchFolder::new("scan-duplicate-pages");
    let series = comics.path().join("Sample Series 01");
    for index in 0..40 {
        let seed = if index == 39 { 2 } else { 1 };
        let metadata = format!("<ComicInfo><Title>Sample {index}</Title></ComicInfo>");
        write_book_with(
            &series.join(format!("book-{index:02}.cbz")),
            seed,
            Some(&metadata),
        );
    }

    let (scanned, scan, _) = Scanned::folder("scan-duplicate-pages", comics.path()).await;

    assert_eq!(scan.books, Some(2));
    assert_eq!(
        scanned.library.folder_book_count(scanned.id).await.unwrap(),
        2
    );
    assert_eq!(scanned.series(), owned(&[("Sample Series 01", 2)]));
    let files: u32 = scanned
        .connection()
        .query_row("SELECT count(*) FROM book_file", [], |row| row.get(0))
        .unwrap();
    assert_eq!(files, 40);
}

#[tokio::test]
async fn keeps_one_book_per_file_when_a_folder_is_scanned_again() {
    let comics = sample_library("scan-twice");
    let (scanned, _, _) =
        Scanned::folder("scan-twice", &comics.path().join(SAMPLE_LIBRARY_NAME)).await;

    let again = scanned.library.rescan_folder(scanned.id).await.unwrap();

    assert_eq!(
        again.outcome,
        RescanOutcome::Rescanned(FileChanges::default())
    );
    assert_eq!(
        scanned.series(),
        owned(&[
            ("Sample Series 01", 3),
            ("Sample Series 02", 2),
            ("Sample Series 03", 2)
        ])
    );
}

#[tokio::test]
async fn refuses_to_scan_a_folder_missing_from_the_library() {
    let comics = sample_library("scan-removed");
    let (scanned, _, _) =
        Scanned::folder("scan-removed", &comics.path().join(SAMPLE_LIBRARY_NAME)).await;
    scanned.library.remove_folder(scanned.id).await.unwrap();

    let outcome = scanned.library.rescan_folder(scanned.id).await;

    assert!(matches!(outcome, Err(LibraryError::FolderNotFound { id }) if id == scanned.id));
}

#[cfg(unix)]
#[tokio::test]
async fn does_not_follow_symbolic_links() {
    let target = ScratchFolder::new("scan-link-target");
    write_book(&target.path().join("Sample Series 01/v01.cbz"), 1);
    let comics = ScratchFolder::new("scan-with-link");
    std::os::unix::fs::symlink(target.path(), comics.path().join("Linked")).unwrap();

    let (_, scan, _) = Scanned::folder("scan-with-link", comics.path()).await;

    assert_eq!(scan.books, Some(0));
}

#[cfg(unix)]
#[tokio::test]
async fn counts_the_folders_it_cannot_read_and_carries_on() {
    use std::os::unix::fs::PermissionsExt;
    let comics = ScratchFolder::new("scan-locked");
    write_book(&comics.path().join("Sample Series 01/v01.cbz"), 1);
    let locked = comics.path().join("Sample Series 02");
    write_book(&locked.join("v01.cbz"), 2);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();

    let (_, scan, _) = Scanned::folder("scan-locked", comics.path()).await;

    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!((scan.books, scan.unreadable_folders), (Some(1), Some(1)));
}

#[tokio::test]
async fn counts_the_volumes_of_a_series_read_in_many_batches_once_the_scan_has_finished() {
    let comics = ScratchFolder::new("scan-volume-recounts");
    for number in 1..=160 {
        write_book(
            &comics
                .path()
                .join("Sample Series 01")
                .join(format!("v{number:03}.cbz")),
            number,
        );
    }
    let home = ScratchFolder::new("scan-volume-recounts-home");
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    volume_recounts::watch(home.path());

    library
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(volume_recounts::seen(home.path()), [160]);
}
