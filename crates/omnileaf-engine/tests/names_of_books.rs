//! A book is named and filed after a file it still has, whichever of its files goes.
#![expect(
    clippy::unwrap_used,
    reason = "each test changes the files of its own scratch folders, so a failed set-up should stop the test"
)]

mod books;
mod numbered_shelf;
mod support;
mod tree_of_folder;

use std::{collections::BTreeMap, fs};

use books::{write_book_with, write_page};
use numbered_shelf::{NumberedShelf, SERIES, volume};
use omnileaf_engine::{DetailEdits, FileChanges, RescanOutcome, SeriesId};
use omnileaf_sync_proto::BookId;
use omnileaf_testkit::GENEROUS_WAIT;

const NEW: u64 = 900;
const COPY: &str = "Sample Series 07/v05.cbz";
const COPIED_SERIES: &str = "Sample Series 07";
const EDITED: &str = "Sample Series Renamed";

type Listed = BTreeMap<String, Vec<(String, BookId)>>;

fn listing(shelf: &NumberedShelf, series: &[(&str, &[(&str, u64)])]) -> Listed {
    series
        .iter()
        .map(|(title, books)| {
            let books = books
                .iter()
                .map(|(title, number)| ((*title).to_owned(), shelf.book(*number)))
                .collect();
            ((*title).to_owned(), books)
        })
        .collect()
}

/// A folder of three volumes, and another one linked after it that holds a copy of the first.
async fn shelf_with_a_copy(name: &str) -> NumberedShelf {
    let mut shelf = NumberedShelf::new(name, 3).await;
    shelf.link_another(&[(COPY, 1)]).await;
    shelf.read(1).await;
    assert_eq!(
        shelf.listed(),
        listing(&shelf, &[(SERIES, &[("v01", 1), ("v02", 2), ("v03", 3)])])
    );
    shelf
}

fn listed_after_the_copy(shelf: &NumberedShelf) -> Listed {
    listing(
        shelf,
        &[
            (SERIES, &[("v02", 2), ("v03", 3)]),
            (COPIED_SERIES, &[("v05", 1)]),
        ],
    )
}

fn series_titled(shelf: &NumberedShelf, title: &str) -> SeriesId {
    let id: [u8; 16] = shelf
        .connection()
        .query_row(
            "SELECT id FROM series WHERE file_title = ?1",
            [title],
            |row| row.get(0),
        )
        .unwrap();
    omnileaf_sync_proto::SeriesId::try_from(id.as_slice())
        .unwrap()
        .to_string()
        .try_into()
        .unwrap()
}

#[tokio::test]
async fn names_each_volume_after_the_file_it_moved_to_one_at_a_time() {
    let shelf = NumberedShelf::new("names-shift-by-one", 4).await;
    shelf.read(2).await;
    shelf.remove(1);

    for (file, books) in [
        (1, [("v01", 2), ("v03", 3), ("v04", 4)]),
        (2, [("v01", 2), ("v02", 3), ("v04", 4)]),
        (3, [("v01", 2), ("v02", 3), ("v03", 4)]),
    ] {
        shelf.put(&shelf.path(&volume(file)), u64::from(file) + 1);
        let next = shelf.path(&volume(file + 1));
        shelf.rescan().await;
        if file < 3 {
            shelf.put(&next, u64::from(file) + 2);
        } else {
            fs::remove_file(next).unwrap();
        }
        shelf.rescan().await;

        assert_eq!(shelf.listed(), listing(&shelf, &[(SERIES, &books)]));
    }

    assert_eq!(shelf.files_read_by_a_rescan().await, 0);
    shelf.assert_volumes(&[(1, 2), (2, 3), (3, 4)]);
    shelf.assert_read_only(&[2]);
}

#[tokio::test]
async fn files_a_deleted_volume_where_its_copy_in_another_folder_is() {
    let shelf = shelf_with_a_copy("names-copy-elsewhere").await;
    shelf.remove(1);

    let changes = shelf.rescan().await;

    assert_eq!(shelf.listed(), listed_after_the_copy(&shelf));
    assert_eq!(changes, FileChanges::default());
    shelf.assert_read_only(&[1]);
    for folder in 0..2 {
        assert_eq!(shelf.rescan_of(folder).await, FileChanges::default());
        assert_eq!(shelf.listed(), listed_after_the_copy(&shelf));
    }
}

#[tokio::test]
async fn files_a_deleted_volume_with_its_copy_though_both_have_the_same_name() {
    let mut shelf = NumberedShelf::new("names-same-name", 2).await;
    let copy = format!("{COPIED_SERIES}/v01.cbz");
    shelf.link_another(&[(&copy, 1)]).await;
    shelf.remove(1);

    shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        listing(
            &shelf,
            &[(SERIES, &[("v02", 2)]), (COPIED_SERIES, &[("v01", 1)])]
        )
    );
}

#[tokio::test]
async fn files_a_replaced_volume_where_its_copy_in_another_folder_is() {
    let shelf = shelf_with_a_copy("names-copy-replaced").await;
    shelf.put(&shelf.path(&volume(1)), NEW);

    shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        listing(
            &shelf,
            &[
                (SERIES, &[("v01", NEW), ("v02", 2), ("v03", 3)]),
                (COPIED_SERIES, &[("v05", 1)]),
            ]
        )
    );
    shelf.assert_read_only(&[1]);
}

#[tokio::test]
async fn tells_open_screens_of_a_book_that_only_took_another_name() {
    let shelf = shelf_with_a_copy("names-told").await;
    shelf.remove(1);
    let mut changes = shelf.library.changes();

    shelf.rescan().await;

    let told = tokio::time::timeout(GENEROUS_WAIT, changes.next()).await;
    assert!(told.unwrap().is_some());
}

#[tokio::test]
async fn keeps_the_title_a_person_gave_a_series_a_volume_leaves() {
    let shelf = shelf_with_a_copy("names-edited").await;
    let edited = series_titled(&shelf, SERIES);
    shelf
        .library
        .edit_series_details(
            edited,
            DetailEdits {
                title: Some(EDITED.to_owned()),
                people: None,
                tags: None,
                summary: None,
                is_marked_adult: false,
            },
        )
        .await
        .unwrap();
    shelf.remove(1);

    shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        listing(
            &shelf,
            &[
                (EDITED, &[("v02", 2), ("v03", 3)]),
                (COPIED_SERIES, &[("v05", 1)]),
            ]
        )
    );
}

#[tokio::test]
async fn names_a_book_with_two_files_left_after_the_first_of_them() {
    let shelf = {
        let mut shelf = NumberedShelf::new("names-two-left", 2).await;
        shelf
            .link_another(&[
                ("Sample Series 09/v09.cbz", 1),
                ("Sample Series 08/v08.cbz", 1),
                ("Sample Series 08/v07.cbz", 1),
            ])
            .await;
        shelf.link_another(&[("Sample Series 05/v05.cbz", 1)]).await;
        shelf
    };
    let found_last = shelf.path_in(1, "Sample Series 06/v06.cbz");
    fs::create_dir_all(found_last.parent().unwrap()).unwrap();
    shelf.put(&found_last, 1);
    shelf.rescan_of(1).await;
    shelf.remove(1);

    shelf.rescan().await;

    let expected = listing(
        &shelf,
        &[(SERIES, &[("v02", 2)]), ("Sample Series 06", &[("v06", 1)])],
    );
    assert_eq!(shelf.listed(), expected);
    for folder in [2, 1, 0] {
        shelf.rescan_of(folder).await;
        assert_eq!(shelf.listed(), expected);
    }
}

#[tokio::test]
async fn names_a_book_after_its_copy_in_a_folder_that_is_unplugged() {
    let shelf = shelf_with_a_copy("names-copy-unplugged").await;
    let unplugged = shelf.folders[1].path.with_extension("unplugged");
    fs::rename(&shelf.folders[1].path, &unplugged).unwrap();
    let missing = shelf
        .library
        .rescan_folder(shelf.folders[1].id)
        .await
        .unwrap();
    assert_eq!(missing.outcome, RescanOutcome::Unreachable);
    shelf.remove(1);

    shelf.rescan().await;
    assert_eq!(shelf.not_named_after_a_file(), []);
    fs::rename(&unplugged, &shelf.folders[1].path).unwrap();
    shelf.rescan_of(1).await;

    assert_eq!(shelf.listed(), listed_after_the_copy(&shelf));
}

#[tokio::test]
async fn keeps_the_name_a_book_took_from_a_folder_that_is_unplugged() {
    let shelf = shelf_with_a_copy("names-first-unplugged").await;
    let unplugged = shelf.folders[0].path.with_extension("unplugged");
    fs::rename(&shelf.folders[0].path, &unplugged).unwrap();
    let missing = shelf
        .library
        .rescan_folder(shelf.folders[0].id)
        .await
        .unwrap();
    assert_eq!(missing.outcome, RescanOutcome::Unreachable);

    shelf.rescan_of(1).await;
    fs::rename(&unplugged, &shelf.folders[0].path).unwrap();
    shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        listing(&shelf, &[(SERIES, &[("v01", 1), ("v02", 2), ("v03", 3)])])
    );
}

#[tokio::test]
async fn keeps_the_name_a_book_took_from_a_folder_chosen_again_but_not_looked_into() {
    let shelf = shelf_with_a_copy("names-chosen-again").await;
    shelf
        .connection()
        .execute_batch(
            "UPDATE book_file SET rename_eligible = 0
                 WHERE root_id = (SELECT min(root_id) FROM book_file);
             UPDATE series_folder SET replacement_pending = 1
                 WHERE root_id = (SELECT min(root_id) FROM book_file);",
        )
        .unwrap();

    shelf.rescan_of(1).await;

    assert_eq!(
        shelf.listed(),
        listing(&shelf, &[(SERIES, &[("v01", 1), ("v02", 2), ("v03", 3)])])
    );
}

#[tokio::test]
async fn names_a_book_at_the_next_rescan_when_the_first_ended_before_it_did() {
    for (name, folder) in [
        ("names-interrupted", 0),
        ("names-interrupted-other-folder", 1),
    ] {
        let shelf = shelf_with_a_copy(name).await;
        shelf.remove(1);
        shelf.refuse_to_rename();
        let first = shelf.library.rescan_folder(shelf.folders[0].id).await;
        assert!(first.is_err());
        shelf.allow_to_rename();

        shelf.rescan_of(folder).await;

        assert_eq!(shelf.listed(), listed_after_the_copy(&shelf));
        shelf.assert_read_only(&[1]);
    }
}

#[tokio::test]
async fn shows_where_a_series_was_once_each_of_its_volumes_is_filed_with_its_copy() {
    let mut shelf = NumberedShelf::new("names-emptied", 1).await;
    shelf.link_another(&[(COPY, 1)]).await;
    let emptied = series_titled(&shelf, SERIES);
    fs::create_dir_all(shelf.path("Sample Series 02")).unwrap();
    shelf.put(&shelf.path("Sample Series 02/v01.cbz"), 2);
    shelf.remove(1);

    shelf.rescan().await;

    assert_eq!(
        shelf.library.series_folder(emptied).await.unwrap(),
        Some(shelf.folders[0].id)
    );
    assert_eq!(
        shelf.listed().get(COPIED_SERIES),
        Some(&vec![("v05".to_owned(), shelf.book(1))])
    );
}

/// The number, volume and language each book of a title is listed under.
fn numbers_of(
    shelf: &NumberedShelf,
    title: &str,
) -> Vec<(Option<u32>, Option<u32>, Option<String>)> {
    shelf
        .connection()
        .prepare(
            "SELECT first_number, volume_number, name_language FROM book
             WHERE title = ?1 ORDER BY reading_order_key",
        )
        .unwrap()
        .query_map([title], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[tokio::test]
async fn numbers_a_chapter_by_the_volume_folder_its_copy_is_in() {
    let mut shelf = NumberedShelf::new("names-volume-folders", 1).await;
    shelf
        .link_another(&[
            ("Sample Series 06/Volume 1/c005.cbz", 5),
            ("Sample Series 06/Volume 2/c005.cbz", 5),
        ])
        .await;
    assert_eq!(
        numbers_of(&shelf, "c005"),
        [(Some(5_000), Some(1_000), None)]
    );
    fs::remove_file(shelf.path_in(1, "Sample Series 06/Volume 1/c005.cbz")).unwrap();

    shelf.rescan_of(1).await;

    assert_eq!(
        numbers_of(&shelf, "c005"),
        [(Some(5_000), Some(2_000), None)]
    );
}

#[tokio::test]
async fn drops_the_language_only_a_deleted_file_named() {
    let mut shelf = NumberedShelf::new("names-language", 1).await;
    shelf
        .link_another(&[
            ("Sample Series 06/v01 [fr].cbz", 5),
            ("Sample Series 06/v01.cbz", 5),
        ])
        .await;
    let french = Some("fr".to_owned());
    assert_eq!(numbers_of(&shelf, "v01").len(), 2);
    assert!(numbers_of(&shelf, "v01").contains(&(Some(1_000), None, french)));
    fs::remove_file(shelf.path_in(1, "Sample Series 06/v01 [fr].cbz")).unwrap();

    shelf.rescan_of(1).await;

    assert_eq!(
        numbers_of(&shelf, "v01"),
        [(Some(1_000), None, None), (Some(1_000), None, None)]
    );
}

#[tokio::test]
async fn keeps_the_number_and_series_written_in_a_book_that_moves_to_its_copy() {
    const COMIC_INFO: &str =
        "<ComicInfo><Series>Sample Series Inside</Series><Number>7</Number></ComicInfo>";
    let mut shelf = NumberedShelf::new("names-embedded", 1).await;
    shelf.link_another(&[]).await;
    let [first, copy] = [
        (0, "Sample Series 02/c01.cbz"),
        (1, "Sample Series 03/c02.cbz"),
    ]
    .map(|(folder, location)| shelf.path_in(folder, location));
    for path in [&first, &copy] {
        write_book_with(path, 5, Some(COMIC_INFO));
    }
    shelf.rescan().await;
    shelf.rescan_of(1).await;
    fs::remove_file(first).unwrap();

    shelf.rescan().await;

    assert_eq!(numbers_of(&shelf, "c02"), [(Some(7_000), None, None)]);
    assert_eq!(
        shelf.listed().get("Sample Series Inside"),
        Some(&vec![("c02".to_owned(), shelf.book(5))])
    );
}

#[tokio::test]
async fn invariant_an_unchanged_rescan_names_no_book_again() {
    const INSIDE: &str = "<ComicInfo><Series>Sample Series Inside</Series><Number>7</Number>\
        <Volume>3</Volume><Title>Sample Chapter</Title><LanguageISO>ja</LanguageISO></ComicInfo>";
    let mut shelf = NumberedShelf::new("names-unchanged", 2).await;
    shelf
        .link_another(&[
            ("Sample One-Shot (2019) [fr].cbz", 20),
            (
                "Sample Series 04 (2011)/Volume 2/Sample Series 04 c010.5.cbz",
                21,
            ),
            ("Sample Series 04 (2011)/Specials/Sample Extra 01.cbz", 22),
            (
                "Sample Series 04 (2011)/[Group] Sample Series 04 v01-03 [pt-br].cbz",
                23,
            ),
            ("Sample Series 04 (2011)/v01.cbz", 23),
            ("Sample Group/Sample Series 05/001.cbz", 24),
            (&volume(1), 1),
            (&volume(9), 2),
        ])
        .await;
    for (location, number) in [
        ("Sample Series 06/c01.cbz", 30),
        ("Sample Series 07/c02.cbz", 30),
        ("Sample Series 07/Sample Text.cbz", 31),
    ] {
        write_book_with(&shelf.path_in(1, location), number, Some(INSIDE));
    }
    write_page(&shelf.path_in(1, "Sample Series 08/v02"), 32);
    shelf.link_another(&[]).await;
    write_page(&shelf.folders.last().unwrap().path, 33);
    for folder in 0..3 {
        shelf.rescan_of(folder).await;
    }
    let folder_name = shelf.folders.last().unwrap().path.file_name().unwrap();
    let listed = shelf.listed();
    let book = listed.get(folder_name.to_str().unwrap()).unwrap();
    assert_eq!(book.first().unwrap().0, folder_name.to_str().unwrap());
    shelf.refuse_to_rename();

    for folder in 0..3 {
        assert_eq!(shelf.rescan_of(folder).await, FileChanges::default());
    }
}
