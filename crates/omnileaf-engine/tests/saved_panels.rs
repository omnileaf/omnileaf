#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod books;
mod numbered_shelf;
mod support;
mod tree_of_folder;

use std::{fs, path::Path};

use books::write_page;
use numbered_shelf::{NumberedShelf, Reading};
use omnileaf_engine::{FileChanges, RescanOutcome, SavedPanel};
use omnileaf_formats::fingerprint_book;
use omnileaf_sync_proto::BookId;
use omnileaf_testkit::{PageShape, page_png};
use tree_of_folder::TreeOfFolder;

const PANEL: &str = "Sample Series 01 Volume 1 p1.png";
const OTHER_PANEL: &str = "Sample Series 01 Volume 1 p2 – ひと コマ.png";

fn put_image(shelf: &NumberedShelf, place: &str, seed: u64) -> u64 {
    let path = shelf.path(place);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let image = page_png(seed, 0, PageShape::Portrait).unwrap();
    fs::write(path, &image).unwrap();
    u64::try_from(image.len()).unwrap()
}

/// Puts a picture there and records it, as the app does once it has saved one.
async fn save_panel(shelf: &NumberedShelf, place: &str, seed: u64) {
    let size_bytes = put_image(shelf, place, seed);
    let name = Path::new(place).file_name().unwrap().to_str().unwrap();
    shelf
        .library
        .note_saved_panel(SavedPanel {
            place: shelf.path(place).to_str().unwrap().to_owned(),
            name: name.to_owned(),
            size_bytes,
        })
        .await
        .unwrap();
}

fn added(changes: &FileChanges) -> Option<u32> {
    changes.added
}

#[tokio::test]
async fn panels_saved_in_the_library_folder_are_no_book() {
    let shelf = NumberedShelf::new("saved-panels-root", 1).await;
    save_panel(&shelf, PANEL, 1).await;
    assert_eq!(added(&shelf.rescan().await), Some(0));

    save_panel(&shelf, OTHER_PANEL, 2).await;

    assert_eq!(added(&shelf.rescan().await), Some(0));
}

#[tokio::test]
async fn a_folder_of_saved_panels_is_no_book() {
    let shelf = NumberedShelf::new("saved-panels-folder", 1).await;
    save_panel(&shelf, &format!("My panels/{PANEL}"), 1).await;
    save_panel(&shelf, &format!("My panels/{OTHER_PANEL}"), 2).await;

    assert_eq!(added(&shelf.rescan().await), Some(0));
}

#[tokio::test]
async fn a_panel_saved_through_a_tree_of_android_s_is_no_book() {
    let tree = TreeOfFolder::new("saved-panels-tree");
    let shelf = NumberedShelf::in_a_tree("saved-panels-tree", 1, &tree).await;
    save_panel(&shelf, PANEL, 1).await;
    save_panel(&shelf, &format!("My panels/{OTHER_PANEL}"), 2).await;

    assert_eq!(added(&shelf.rescan().await), Some(0));
}

#[tokio::test]
async fn one_image_no_one_saved_keeps_the_folder_a_book() {
    let shelf = NumberedShelf::new("saved-panels-mixed", 1).await;
    save_panel(&shelf, &format!("Images/{PANEL}"), 1).await;
    write_page(&shelf.path("Images"), 2);

    assert_eq!(added(&shelf.rescan().await), Some(1));
}

#[tokio::test]
async fn a_book_of_one_page_beside_its_chapters_stays_a_book() {
    let shelf = NumberedShelf::new("saved-panels-one-page", 1).await;
    save_panel(&shelf, PANEL, 1).await;
    write_page(&shelf.path("Images"), 2);
    write_page(&shelf.path("Images/Ch 01"), 3);

    assert_eq!(added(&shelf.rescan().await), Some(2));
}

#[tokio::test]
async fn an_image_of_a_saved_panel_s_name_but_another_size_is_a_book() {
    let shelf = NumberedShelf::new("saved-panels-another-size", 1).await;
    save_panel(&shelf, &format!("My panels/{PANEL}"), 1).await;
    let path = shelf.path(&format!("Images/{PANEL}"));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut image = page_png(1, 0, PageShape::Portrait).unwrap();
    image.push(0);
    fs::write(path, image).unwrap();

    assert_eq!(added(&shelf.rescan().await), Some(1));
}

#[tokio::test]
async fn a_panel_saved_over_another_is_no_book() {
    let shelf = NumberedShelf::new("saved-panels-replaced", 1).await;
    save_panel(&shelf, PANEL, 1).await;
    assert_eq!(added(&shelf.rescan().await), Some(0));

    save_panel(&shelf, PANEL, 2).await;

    assert_eq!(added(&shelf.rescan().await), Some(0));
}

#[tokio::test]
async fn a_book_the_panels_had_made_goes_at_the_next_scan_and_its_reading_is_kept() {
    let shelf = NumberedShelf::new("saved-panels-false-book", 1).await;
    put_image(&shelf, PANEL, 1);
    assert_eq!(added(&shelf.rescan().await), Some(1));
    let folder = shelf.path(PANEL).parent().unwrap().to_owned();
    let false_book = BookId::local(&fingerprint_book(&folder).unwrap());
    shelf
        .write(move |writer| {
            writer.set_position(false_book, 0)?;
            writer.raise_furthest(false_book, 0)
        })
        .await;

    save_panel(&shelf, PANEL, 1).await;

    assert_eq!(shelf.rescan().await.removed, Some(1));
    let kept = Reading {
        page: Some(0),
        furthest: Some(0),
        is_read: None,
        notes: Vec::new(),
    };
    assert_eq!(shelf.readings().get(&false_book), Some(&kept));
    fs::remove_file(shelf.path(PANEL)).unwrap();
    assert_eq!(shelf.rescan().await.removed, Some(0));
}

/// Leaves one image in its series folder as the only book, which is what a panel saved into an empty library folder made.
async fn shelf_of_one_image(name: &str) -> NumberedShelf {
    let shelf = NumberedShelf::new(name, 1).await;
    put_image(&shelf, PANEL, 1);
    shelf.rescan().await;
    let image = shelf.path(PANEL);
    for entry in fs::read_dir(image.parent().unwrap()).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            fs::remove_dir_all(path).unwrap();
        } else if path != image {
            fs::remove_file(path).unwrap();
        }
    }
    assert_eq!(shelf.rescan().await.removed, Some(1));
    shelf
}

#[tokio::test]
async fn the_only_book_goes_when_it_was_a_saved_panel_and_its_folder_does_not_look_empty() {
    let shelf = shelf_of_one_image("saved-panels-only-book").await;

    save_panel(&shelf, PANEL, 1).await;

    let rescans = shelf.library.rescan_folders().await.unwrap();
    let removed: Vec<_> = rescans
        .iter()
        .filter_map(|folder| match &folder.outcome {
            RescanOutcome::Rescanned(changes) => changes.removed,
            _ => None,
        })
        .filter(|removed| *removed > 0)
        .collect();
    assert_eq!(removed, [1]);
    assert!(
        !rescans
            .iter()
            .any(|folder| matches!(folder.outcome, RescanOutcome::FoundEmpty))
    );
}

#[tokio::test]
async fn a_folder_emptied_of_its_only_book_still_looks_empty() {
    let shelf = shelf_of_one_image("saved-panels-emptied").await;

    fs::remove_file(shelf.path(PANEL)).unwrap();

    let rescans = shelf.library.rescan_folders().await.unwrap();
    assert!(
        rescans
            .iter()
            .any(|folder| matches!(folder.outcome, RescanOutcome::FoundEmpty))
    );
}

#[tokio::test]
async fn a_panel_saved_into_a_book_of_images_leaves_it_a_book_with_its_place() {
    let shelf = NumberedShelf::new("saved-panels-in-a-book", 1).await;
    for page in 1..=3 {
        put_image(&shelf, &format!("Images/{page:03}.png"), page);
    }
    shelf.rescan().await;
    let book = || BookId::local(&fingerprint_book(&shelf.path("Images")).unwrap());
    let before = book();
    shelf
        .write(move |writer| writer.set_position(before, 2))
        .await;

    save_panel(&shelf, &format!("Images/{PANEL}"), 9).await;
    let changes = shelf.rescan().await;

    assert_eq!((changes.added, changes.updated), (Some(0), Some(1)));
    assert_eq!(shelf.readings()[&book()].page, Some(2));
}
