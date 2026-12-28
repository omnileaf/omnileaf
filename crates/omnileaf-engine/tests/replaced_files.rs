#![expect(
    clippy::unwrap_used,
    reason = "each test changes the files of its own scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests write archives of their own, so the other kinds of book go unused"
)]
mod books;
mod numbered_shelf;
mod support;
mod tree_of_folder;

use std::{
    collections::BTreeMap,
    fs,
    path::Path,
    time::{Duration, SystemTime},
};

use numbered_shelf::{NumberedShelf, Reading, SERIES, TREE, volume};
use omnileaf_engine::{AndroidTree, FileChanges, RootLocator, TreeUri};
use omnileaf_formats::{fingerprint_book, pages_digest};
use omnileaf_sync_proto::BookId;
use omnileaf_testkit::{Compression, colliding_books};
use support::ScratchFolder;
use tree_of_folder::TreeOfFolder;

const NEW: u64 = 900;
const ONE_MORE_THAN_A_BATCH: u32 = 33;
const DROPS_TRIED: u32 = 20;
const ALIKE: Duration = Duration::from_secs(1_700_000_000);
const ALIKE_BYTES: usize = 60_000;
const LARGER_THAN_A_PAGE_MAY_BE: u64 = (256 << 20) + 1;
const HOLDER: &str = "Sample Series 03/v01.cbz";
const ELSEWHERE: &str = "Sample Series 05/v01.cbz";
const STAYS_ELSEWHERE: &str = "Sample Series 05/v02.cbz";

#[tokio::test]
async fn invariant_a_shift_down_arriving_one_file_at_a_time_gives_no_reading_away() {
    let shelf = NumberedShelf::new("replaced-shift-by-one", 4).await;
    shelf.read(2).await;

    for (file, book) in [(3, 4), (2, 3), (1, 2)] {
        shelf.put(&shelf.path(&volume(file)), book);
        shelf.rescan().await;
        shelf.assert_read_only(&[2]);
    }
    shelf.remove(4);
    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 2), (2, 3), (3, 4)]);
    shelf.assert_read_only(&[2]);
}

#[tokio::test]
async fn invariant_a_cycle_arriving_one_file_at_a_time_gives_no_reading_away() {
    let shelf = NumberedShelf::new("replaced-cycle-by-one", 3).await;
    shelf.read(3).await;

    for (file, book) in [(2, 1), (3, 2), (1, 3)] {
        shelf.put(&shelf.path(&volume(file)), book);
        shelf.rescan().await;
        shelf.assert_read_only(&[3]);
    }

    shelf.assert_volumes(&[(1, 3), (2, 1), (3, 2)]);
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_shift_down_whose_first_file_was_locked_gives_no_reading_away() {
    let shelf = NumberedShelf::new("replaced-first-locked", 3).await;
    shelf.read(1).await;
    shelf.remove(1);
    shelf.rename(&[(2, 1), (3, 2)]);
    let first = shelf.path(&volume(1));
    NumberedShelf::lock(&first);
    shelf.rescan().await;
    shelf.assert_read_only(&[1]);
    NumberedShelf::unlock(&first);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 2), (2, 3)]);
    shelf.assert_read_only(&[1]);
}

#[tokio::test]
async fn invariant_a_shift_down_whose_first_file_was_half_written_gives_no_reading_away() {
    let shelf = NumberedShelf::new("replaced-first-half-written", 3).await;
    shelf.read(1).await;
    let whole = fs::read(shelf.path(&volume(2))).unwrap();
    shelf.remove(1);
    shelf.rename(&[(3, 2)]);
    let first = shelf.path(&volume(1));
    shelf.put_bytes(&first, &whole[..whole.len() / 2]);
    shelf.rescan().await;
    shelf.assert_read_only(&[1]);
    shelf.put_bytes(&first, &whole);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 2), (2, 3)]);
    shelf.assert_read_only(&[1]);
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_volume_put_in_at_the_front_takes_nothing_while_the_one_it_moved_is_locked() {
    let shelf = NumberedShelf::new("replaced-inserted-locked", 2).await;
    shelf.read(1).await;
    shelf.rename(&[(1, 2), (2, 3)]);
    shelf.put(&shelf.path(&volume(1)), NEW);
    let moved = shelf.path(&volume(2));
    NumberedShelf::lock(&moved);
    shelf.rescan().await;
    shelf.assert_read_only(&[1]);
    NumberedShelf::unlock(&moved);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, NEW), (2, 1), (3, 2)]);
    shelf.assert_read_only(&[1]);
}

#[tokio::test]
async fn invariant_a_volume_put_in_at_the_front_takes_nothing_while_the_one_it_moved_is_half_written()
 {
    let shelf = NumberedShelf::new("replaced-inserted-half-written", 2).await;
    shelf.read(1).await;
    let whole = fs::read(shelf.path(&volume(1))).unwrap();
    shelf.rename(&[(2, 3)]);
    let moved = shelf.path(&volume(2));
    shelf.put_bytes(&moved, &whole[..whole.len() / 2]);
    shelf.put(&shelf.path(&volume(1)), NEW);
    shelf.rescan().await;
    shelf.assert_read_only(&[1]);
    shelf.put_bytes(&moved, &whole);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, NEW), (2, 1), (3, 2)]);
    shelf.assert_read_only(&[1]);
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_volume_takes_nothing_from_one_moved_to_a_new_path_that_is_locked() {
    let shelf = NumberedShelf::new("replaced-moved-locked", 2).await;
    shelf.read(1).await;
    shelf.rename(&[(1, 9)]);
    shelf.put(&shelf.path(&volume(1)), NEW);
    let moved = shelf.path(&volume(9));
    NumberedShelf::lock(&moved);
    shelf.rescan().await;
    shelf.assert_read_only(&[1]);
    NumberedShelf::unlock(&moved);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, NEW), (2, 2), (9, 1)]);
    shelf.assert_read_only(&[1]);
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_volume_takes_nothing_from_one_moved_out_of_a_folder_not_listed_then() {
    let shelf = NumberedShelf::new("replaced-unlisted", 3).await;
    shelf.read(2).await;
    let moved = shelf.path("Sample Series 02/v01.cbz");
    fs::create_dir_all(moved.parent().unwrap()).unwrap();
    fs::rename(shelf.path(&volume(2)), &moved).unwrap();
    shelf.put(&shelf.path(&volume(2)), NEW);
    let unlisted = shelf.path(SERIES);
    NumberedShelf::lock(&unlisted);
    shelf.rescan().await;
    shelf.assert_read_only(&[2]);
    NumberedShelf::unlock(&unlisted);

    shelf.rescan().await;

    assert_eq!(shelf.stored(0)[&volume(2)], shelf.book(NEW));
    shelf.assert_read_only(&[2]);
}

#[tokio::test]
async fn invariant_a_volume_takes_nothing_from_one_moved_while_its_own_details_could_not_be_had() {
    let tree = TreeOfFolder::over(ScratchFolder::new("replaced-no-details-comics"), TREE);
    let shelf = NumberedShelf::in_a_tree("replaced-no-details", 3, &tree).await;
    shelf.read(2).await;
    shelf.rename(&[(2, 9)]);
    shelf.put(&shelf.path(&volume(2)), NEW);
    tree.give_no_details_of(Some(Path::new(TREE).join(volume(2))));
    shelf.rescan().await;
    shelf.assert_read_only(&[2]);
    tree.give_no_details_of(None);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 1), (2, NEW), (3, 3), (9, 2)]);
    shelf.assert_read_only(&[2]);
}

#[tokio::test]
async fn invariant_a_lone_new_volume_takes_nothing_while_the_details_of_the_moved_one_fail() {
    let tree = TreeOfFolder::over(ScratchFolder::new("replaced-moved-no-details-comics"), TREE);
    let shelf = NumberedShelf::in_a_tree("replaced-moved-no-details", 3, &tree).await;
    shelf.read(2).await;
    shelf.rename(&[(2, 9)]);
    shelf.put(&shelf.path(&volume(2)), NEW);
    tree.give_no_details_of(Some(Path::new(TREE).join(volume(9))));
    shelf.rescan().await;
    shelf.assert_read_only(&[2]);
    tree.give_no_details_of(None);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 1), (2, NEW), (3, 3), (9, 2)]);
    shelf.assert_read_only(&[2]);
}

#[tokio::test]
async fn invariant_a_book_brought_back_at_another_s_path_takes_nothing_from_it() {
    let shelf = NumberedShelf::new("replaced-brought-back", 2).await;
    shelf.read(1).await;
    let removed = shelf.book(2);
    shelf
        .write(move |writer| writer.remove_books_from_library(&[removed]).map(|_| ()))
        .await;
    shelf.rename(&[(2, 1)]);
    shelf
        .write(move |writer| writer.restore_removed(&[removed]))
        .await;

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, 2)]);
    shelf.assert_read_only(&[1]);
}

#[tokio::test]
async fn invariant_a_book_moved_between_linked_folders_takes_nothing_whichever_is_rescanned_first()
{
    for order in [[0, 1], [1, 0]] {
        let mut shelf = NumberedShelf::new("replaced-across-folders", 2).await;
        shelf
            .link_another(&[(ELSEWHERE, 700), (STAYS_ELSEWHERE, 701)])
            .await;
        shelf.read(1).await;
        fs::copy(shelf.path_in(1, ELSEWHERE), shelf.path(&volume(1))).unwrap();
        shelf.touch(&shelf.path(&volume(1)));
        fs::remove_file(shelf.path_in(1, ELSEWHERE)).unwrap();

        for folder in order {
            shelf.rescan_of(folder).await;
            shelf.assert_read_only(&[1]);
        }

        shelf.assert_volumes(&[(1, 700), (2, 2)]);
    }
}

async fn read_and_changed(
    name: &str,
    count: u32,
    read: u64,
    change: impl Fn(&NumberedShelf),
) -> NumberedShelf {
    let shelf = NumberedShelf::new(name, count).await;
    shelf.read(read).await;
    change(&shelf);
    shelf
}

/// Drops the rescan of a changed shelf after its first batch, on a new shelf each time the rescan ends before it can be dropped, as it may on a busy machine.
async fn changed_and_dropped(
    name: &str,
    count: u32,
    read: u64,
    change: impl Fn(&NumberedShelf),
) -> NumberedShelf {
    let mut tried = 0;
    loop {
        assert!(
            tried < DROPS_TRIED,
            "every rescan ended before it was dropped"
        );
        let shelf = read_and_changed(&format!("{name}-{tried}"), count, read, &change).await;
        if shelf.is_dropped_once_files_are_read(0, 1).await {
            return shelf;
        }
        tried += 1;
    }
}

async fn cut_off_and_rescanned(
    name: &str,
    count: u32,
    read: u64,
    change: impl Fn(&NumberedShelf),
    expected: &[(u32, u64)],
) {
    for is_dropped in [true, false] {
        let shelf = if is_dropped {
            changed_and_dropped(name, count, read, &change).await
        } else {
            let shelf = read_and_changed(name, count, read, &change).await;
            assert!(
                shelf
                    .rescan_refused_over(0, shelf.book(read))
                    .await
                    .is_err()
            );
            shelf
        };

        shelf.assert_read_only(&[read]);
        for _ in 0..2 {
            shelf.rescan().await;
            shelf.assert_volumes(expected);
            shelf.assert_read_only(&[read]);
        }
    }
}

#[tokio::test]
async fn invariant_a_new_book_at_a_moved_book_s_path_takes_nothing_after_a_rescan_cut_off() {
    let last = ONE_MORE_THAN_A_BATCH;
    let mut expected: Vec<_> = (1..last).map(|file| (file, u64::from(file))).collect();
    expected.extend([(0, u64::from(last)), (last, NEW)]);
    cut_off_and_rescanned(
        "replaced-cut-insert",
        last,
        u64::from(last),
        |shelf| {
            shelf.rename(&[(last, 0)]);
            shelf.put(&shelf.path(&volume(last)), NEW);
            for file in 1..last - 1 {
                shelf.touch(&shelf.path(&volume(file)));
            }
        },
        &expected,
    )
    .await;
}

#[tokio::test]
async fn invariant_a_swap_gives_no_reading_away_after_a_rescan_cut_off() {
    let last = ONE_MORE_THAN_A_BATCH;
    let mut expected: Vec<_> = (2..last).map(|file| (file, u64::from(file))).collect();
    expected.extend([(1, u64::from(last)), (last, 1)]);
    cut_off_and_rescanned(
        "replaced-cut-swap",
        last,
        u64::from(last),
        |shelf| {
            shelf.rename(&[(1, last), (last, 1)]);
            for file in 2..last {
                shelf.touch(&shelf.path(&volume(file)));
            }
        },
        &expected,
    )
    .await;
}

#[tokio::test]
async fn invariant_a_new_last_volume_after_a_shift_down_takes_nothing_after_a_rescan_cut_off() {
    let last = ONE_MORE_THAN_A_BATCH;
    let mut expected: Vec<_> = (1..last).map(|file| (file, u64::from(file) + 1)).collect();
    expected.push((last, NEW));
    cut_off_and_rescanned(
        "replaced-cut-down",
        last,
        u64::from(last),
        |shelf| {
            shelf.remove(1);
            shelf.rename(&(2..=last).map(|from| (from, from - 1)).collect::<Vec<_>>());
            shelf.put(&shelf.path(&volume(last)), NEW);
        },
        &expected,
    )
    .await;
}

#[tokio::test]
async fn invariant_a_shift_up_over_a_deleted_volume_gives_no_reading_away_after_a_rescan_cut_off() {
    let last = ONE_MORE_THAN_A_BATCH + 1;
    let expected: Vec<_> = (2..=last).map(|file| (file, u64::from(file) - 1)).collect();
    cut_off_and_rescanned(
        "replaced-cut-up",
        last,
        u64::from(last),
        |shelf| {
            shelf.remove(last);
            shelf.rename(&(1..last).map(|from| (from, from + 1)).collect::<Vec<_>>());
        },
        &expected,
    )
    .await;
}

#[tokio::test]
async fn invariant_a_new_book_put_at_two_paths_takes_nothing_after_a_rescan_cut_off_between_them() {
    let last = ONE_MORE_THAN_A_BATCH;
    let mut expected: Vec<_> = (1..last).map(|file| (file, u64::from(file))).collect();
    expected.extend([(0, NEW), (last, NEW)]);
    cut_off_and_rescanned(
        "replaced-cut-two-paths",
        last,
        u64::from(last),
        |shelf| {
            for file in 1..last {
                shelf.touch(&shelf.path(&volume(file)));
            }
            shelf.put(&shelf.path(&volume(0)), NEW);
            shelf.put(&shelf.path(&volume(last)), NEW);
        },
        &expected,
    )
    .await;
}

#[tokio::test]
async fn invariant_a_page_turned_as_a_batch_is_recorded_stays_with_a_book_found_in_the_next_one() {
    let last = ONE_MORE_THAN_A_BATCH;
    let shelf = NumberedShelf::new("replaced-page-turned", last).await;
    shelf.rename(&[(1, last + 1)]);
    shelf.put(&shelf.path(&volume(1)), NEW);
    for file in 2..=last {
        shelf.touch(&shelf.path(&volume(file)));
    }
    shelf.turn_a_page_once_its_file_is_replaced(shelf.book(1), shelf.book(NEW));

    shelf.rescan().await;

    assert_eq!(
        shelf.readings().into_keys().collect::<Vec<_>>(),
        [shelf.book(1)]
    );
}

#[tokio::test]
async fn a_rescan_of_replaced_files_cut_off_goes_on_with_the_rest_and_hands_reading_over() {
    let last = ONE_MORE_THAN_A_BATCH + 7;
    let shelf = NumberedShelf::new("replaced-goes-on", last).await;
    shelf.read(3).await;
    for file in 1..=last {
        shelf.put(&shelf.path(&volume(file)), NEW + u64::from(file));
    }

    assert!(
        shelf
            .rescan_refused_over(0, shelf.book(u64::from(last)))
            .await
            .is_err()
    );

    assert_eq!(shelf.files_read_by_a_rescan().await, 9);
    let read = Reading::of(shelf.book(3));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(3), read.clone()), (shelf.book(NEW + 3), read)])
    );
}

#[tokio::test]
async fn hands_reading_over_at_each_replacement_of_a_file_whose_copy_was_once_seen() {
    let shelf = NumberedShelf::new("replaced-copy-once-seen", 2).await;
    shelf.read(1).await;
    let copy = shelf.path(ELSEWHERE);
    shelf.put(&copy, 1);
    shelf.rescan().await;
    fs::remove_file(&copy).unwrap();
    shelf.rescan().await;

    for replacement in [NEW, NEW + 1] {
        shelf.put(&shelf.path(&volume(1)), replacement);
        shelf.rescan().await;

        assert_eq!(
            shelf.readings().get(&shelf.book(replacement)),
            Some(&Reading::of(shelf.book(1))),
            "replacement {replacement}"
        );
    }
}

#[tokio::test]
async fn hands_reading_over_to_a_new_book_arriving_at_another_path_too() {
    let last = ONE_MORE_THAN_A_BATCH;
    for (copy, replaced, fills_a_batch) in [
        ("Sample Series 00/v01.cbz", last, true),
        ("Sample Series 00/v01.cbz", 1, false),
        (ELSEWHERE, 1, false),
        (ELSEWHERE, 1, true),
    ] {
        let shelf = NumberedShelf::new("replaced-at-two-paths", last).await;
        shelf.read(u64::from(replaced)).await;
        if fills_a_batch {
            for file in 1..=last {
                shelf.touch(&shelf.path(&volume(file)));
            }
        }
        shelf.put(&shelf.path(&volume(replaced)), NEW);
        shelf.put(&shelf.path(copy), NEW);

        shelf.rescan().await;

        let old = shelf.book(u64::from(replaced));
        assert_eq!(
            shelf.readings(),
            BTreeMap::from([(old, Reading::of(old)), (shelf.book(NEW), Reading::of(old))]),
            "copied to {copy}, filling a batch: {fills_a_batch}"
        );
    }
}

#[tokio::test]
async fn hands_reading_over_beside_a_folder_of_images_that_cannot_be_opened() {
    let shelf = NumberedShelf::new("replaced-beside-big-folder", 2).await;
    shelf.read(1).await;
    let page = shelf.path("Sample Series 05/Volume 01/001.png");
    fs::create_dir_all(page.parent().unwrap()).unwrap();
    fs::File::create(&page)
        .unwrap()
        .set_len(LARGER_THAN_A_PAGE_MAY_BE)
        .unwrap();
    shelf.put(&shelf.path(&volume(1)), NEW);

    let changes = shelf.rescan().await;

    assert_eq!(changes.unreadable_books, Some(1));
    let read = Reading::of(shelf.book(1));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(1), read.clone()), (shelf.book(NEW), read)])
    );
}

#[tokio::test]
async fn hands_reading_over_beside_an_empty_file() {
    let shelf = NumberedShelf::new("replaced-beside-empty", 2).await;
    shelf.read(1).await;
    shelf.put_bytes(&shelf.path(&volume(3)), &[]);
    shelf.put(&shelf.path(&volume(1)), NEW);

    let changes = shelf.rescan().await;

    assert_eq!(changes.unreadable_books, Some(1));
    let read = Reading::of(shelf.book(1));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(1), read.clone()), (shelf.book(NEW), read)])
    );
}

#[tokio::test]
async fn hands_reading_over_beside_a_half_written_file_whose_book_was_found_nowhere_else() {
    let shelf = NumberedShelf::new("replaced-beside-half-written", 2).await;
    shelf.read(1).await;
    let other = shelf.path(&volume(2));
    let whole = fs::read(&other).unwrap();
    shelf.put_bytes(&other, &whole[..whole.len() / 2]);
    shelf.put(&shelf.path(&volume(1)), NEW);

    shelf.rescan().await;

    let read = Reading::of(shelf.book(1));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(1), read.clone()), (shelf.book(NEW), read)])
    );
}

#[cfg(unix)]
#[tokio::test]
async fn invariant_a_locked_book_keeps_its_id_while_another_of_its_fingerprint_arrives() {
    let shelf = NumberedShelf::new("replaced-locked-twin", 1).await;
    let twins = colliding_books(Compression::Stored).unwrap();
    let (first, second) = ("Sample Series 03/v01.cbz", "Sample Series 04/v01.cbz");
    let holder = shelf.path(first);
    shelf.put_bytes(&holder, &twins[0]);
    shelf.rescan().await;
    let shared = BookId::local(&fingerprint_book(&holder).unwrap());
    shelf
        .write(move |writer| writer.set_position(shared, 1))
        .await;
    shelf.touch(&holder);
    NumberedShelf::lock(&holder);
    shelf.put_bytes(&shelf.path(second), &twins[1]);
    let split = BookId::split(
        &fingerprint_book(&shelf.path(second)).unwrap(),
        &pages_digest(&shelf.path(second)).unwrap(),
    )
    .unwrap();
    shelf.rescan().await;
    NumberedShelf::unlock(&holder);

    for _ in 0..2 {
        shelf.rescan().await;

        let stored = shelf.stored(0);
        assert_eq!((stored[first], stored[second]), (shared, split));
        assert_eq!(shelf.readings().into_keys().collect::<Vec<_>>(), [shared]);
    }
}

/// A read book in one folder and, in another, a file filed provisionally as that book because the first could not be reached.
async fn shelf_with_a_file_waiting_to_settle(name: &str) -> (NumberedShelf, BookId) {
    let mut shelf = NumberedShelf::new(name, 2).await;
    let twins = colliding_books(Compression::Stored).unwrap();
    let holder = shelf.path(HOLDER);
    shelf.put_bytes(&holder, &twins[0]);
    shelf.rescan().await;
    let shared = BookId::local(&fingerprint_book(&holder).unwrap());
    shelf
        .write(move |writer| writer.set_position(shared, 1))
        .await;
    shelf.link_another(&[(ELSEWHERE, 700)]).await;
    let folder = shelf.folders.first().unwrap().path.clone();
    let unplugged = folder.with_extension("unplugged");
    fs::rename(&folder, &unplugged).unwrap();
    shelf.put_bytes(&shelf.path_in(1, STAYS_ELSEWHERE), &twins[1]);
    shelf.rescan_of(1).await;
    assert_eq!(shelf.stored(1).get(STAYS_ELSEWHERE), Some(&shared));
    fs::rename(&unplugged, &folder).unwrap();
    (shelf, shared)
}

#[tokio::test]
async fn invariant_a_known_book_put_over_a_file_waiting_to_settle_takes_no_reading() {
    let (shelf, shared) = shelf_with_a_file_waiting_to_settle("replaced-settling").await;
    shelf.put(&shelf.path_in(1, STAYS_ELSEWHERE), 2);

    shelf.rescan().await;

    assert_eq!(shelf.stored(1)[STAYS_ELSEWHERE], shelf.book(2));
    assert_eq!(shelf.readings().into_keys().collect::<Vec<_>>(), [shared]);
}

#[tokio::test]
async fn invariant_a_new_book_put_over_a_file_waiting_to_settle_takes_no_reading() {
    let (shelf, shared) = shelf_with_a_file_waiting_to_settle("replaced-settling-new").await;
    fs::remove_file(shelf.path(HOLDER)).unwrap();
    shelf.put(&shelf.path_in(1, STAYS_ELSEWHERE), NEW);

    shelf.rescan().await;

    assert_eq!(shelf.stored(1)[STAYS_ELSEWHERE], shelf.book(NEW));
    assert_eq!(shelf.readings().into_keys().collect::<Vec<_>>(), [shared]);
}

#[tokio::test]
async fn invariant_two_books_of_one_fingerprint_arriving_as_the_first_s_file_is_replaced_stay_two()
{
    let shelf = NumberedShelf::new("replaced-arriving-twins", 1).await;
    let twins = colliding_books(Compression::Stored).unwrap();
    let [first, second, third] =
        [1, 2, 3].map(|number| format!("Sample Series 03/v{number:02}.cbz"));
    shelf.put_bytes(&shelf.path(&first), &twins[0]);
    shelf.rescan().await;
    let shared = BookId::local(&fingerprint_book(&shelf.path(&first)).unwrap());
    shelf.put(&shelf.path(&first), NEW);
    shelf.put_bytes(&shelf.path(&second), &twins[0]);
    shelf.put_bytes(&shelf.path(&third), &twins[1]);
    let split = BookId::split(
        &fingerprint_book(&shelf.path(&third)).unwrap(),
        &pages_digest(&shelf.path(&third)).unwrap(),
    )
    .unwrap();

    for _ in 0..2 {
        shelf.rescan().await;

        let stored = shelf.stored(0);
        assert_eq!(
            [&first, &second, &third].map(|location| stored[location]),
            [shelf.book(NEW), shared, split]
        );
    }
}

fn series(shelf: &NumberedShelf, books: &[(&str, u64)]) -> Vec<(String, BookId)> {
    books
        .iter()
        .map(|(title, number)| ((*title).to_owned(), shelf.book(*number)))
        .collect()
}

#[tokio::test]
async fn keeps_a_series_whose_copies_are_renumbered_in_another_folder() {
    for copied_as in ["Sample Series 05", SERIES] {
        let copies = [1, 2, 3, 4].map(|number| format!("{copied_as}/v{number:02}.cbz"));
        let mut shelf = NumberedShelf::new("filed-second-folder", 4).await;
        let books: Vec<(&str, u64)> = copies.iter().map(String::as_str).zip(1..).collect();
        shelf.link_another(&books).await;
        let before = shelf.listed();
        fs::remove_file(shelf.path_in(1, &copies[0])).unwrap();
        for number in 1..4 {
            let to = shelf.path_in(1, &copies[number - 1]);
            fs::rename(shelf.path_in(1, &copies[number]), &to).unwrap();
            shelf.touch(&to);
        }

        shelf.rescan_of(1).await;

        assert_eq!(shelf.listed(), before, "copied as {copied_as}");
    }
}

#[tokio::test]
async fn keeps_a_touched_book_in_its_series_when_a_copy_is_added_elsewhere() {
    let shelf = NumberedShelf::new("filed-touched-copied", 2).await;
    let before = shelf.listed();
    shelf.touch(&shelf.path(&volume(1)));
    let copy = shelf.path("Sample Series 09/v07.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 1);

    let changes = shelf.rescan().await;

    assert_eq!(shelf.listed(), before);
    assert_eq!(
        changes,
        FileChanges {
            updated: Some(1),
            ..FileChanges::default()
        }
    );
}

#[cfg(unix)]
#[tokio::test]
async fn keeps_a_touched_book_in_its_series_when_it_was_locked_as_a_copy_was_added() {
    let shelf = NumberedShelf::new("filed-locked-copied", 2).await;
    let before = shelf.listed();
    let touched = shelf.path(&volume(1));
    shelf.touch(&touched);
    NumberedShelf::lock(&touched);
    let copy = shelf.path("Sample Series 09/v07.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 1);

    shelf.rescan().await;
    assert_eq!(shelf.listed(), before);
    NumberedShelf::unlock(&touched);
    shelf.rescan().await;

    assert_eq!(shelf.listed(), before);
}

#[tokio::test]
async fn keeps_the_first_series_when_both_copies_of_it_are_renumbered() {
    let shelf = NumberedShelf::new("filed-both-renumbered", 3).await;
    for number in 1..=3 {
        let copy = shelf.path(&format!("Sample Series 08/v{number:02}.cbz"));
        fs::create_dir_all(copy.parent().unwrap()).unwrap();
        shelf.put(&copy, number);
    }
    shelf.rescan().await;
    for series in [SERIES, "Sample Series 08"] {
        let path = |number: u32| shelf.path(&format!("{series}/v{number:02}.cbz"));
        fs::remove_file(path(1)).unwrap();
        for number in 2..=3 {
            fs::rename(path(number), path(number - 1)).unwrap();
            shelf.touch(&path(number - 1));
        }
    }

    shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        BTreeMap::from([(SERIES.to_owned(), series(&shelf, &[("v01", 2), ("v02", 3)]))])
    );
}

#[tokio::test]
async fn files_a_book_renumbered_and_copied_at_once_where_it_was_renumbered() {
    let shelf = NumberedShelf::new("filed-renumbered-copied", 3).await;
    shelf.remove(1);
    shelf.rename(&[(2, 1), (3, 2)]);
    let copy = shelf.path("Sample Series 09/v07.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 2);

    let changes = shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        BTreeMap::from([(SERIES.to_owned(), series(&shelf, &[("v01", 2), ("v02", 3)]))])
    );
    assert_eq!(
        changes,
        FileChanges {
            updated: Some(2),
            ..FileChanges::default()
        }
    );
}

/// Puts a book in as a file of one size and time whichever it is, so that only a newer details reader looks into it again.
fn put_alike(shelf: &NumberedShelf, file: u32, number: u64) {
    let path = shelf.path(&volume(file));
    shelf.put(&path, number);
    let padded = with_comment(fs::read(&path).unwrap(), ALIKE_BYTES);
    fs::write(&path, padded).unwrap();
    fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH + ALIKE)
        .unwrap();
}

/// The archive made as long as asked by the comment a ZIP may end in, whose length its last two bytes tell.
fn with_comment(mut archive: Vec<u8>, length: usize) -> Vec<u8> {
    let comment = length - archive.len();
    archive.truncate(archive.len() - 2);
    archive.extend(u16::try_from(comment).unwrap().to_le_bytes());
    archive.resize(length, b' ');
    archive
}

fn forget_the_details_read(shelf: &NumberedShelf) {
    shelf
        .connection()
        .execute("UPDATE book_details SET reader_version = 0", [])
        .unwrap();
}

#[tokio::test]
async fn invariant_alike_files_swapped_before_a_newer_details_reader_keep_their_reading_and_names()
{
    let shelf = NumberedShelf::new("replaced-alike-swapped", 2).await;
    put_alike(&shelf, 1, 1);
    put_alike(&shelf, 2, 2);
    shelf.rescan().await;
    shelf.read(1).await;
    let [first, second] = [1, 2].map(|number| shelf.path(&volume(number)));
    let aside = first.with_extension("aside");
    fs::rename(&first, &aside).unwrap();
    fs::rename(&second, &first).unwrap();
    fs::rename(&aside, &second).unwrap();
    forget_the_details_read(&shelf);

    for _ in 0..2 {
        shelf.rescan().await;

        shelf.assert_volumes(&[(1, 2), (2, 1)]);
        shelf.assert_read_only(&[1]);
        assert_eq!(
            shelf.listed(),
            BTreeMap::from([(SERIES.to_owned(), series(&shelf, &[("v01", 2), ("v02", 1)]))])
        );
    }
}

#[tokio::test]
async fn hands_reading_over_to_a_new_book_of_the_same_size_and_time_a_newer_details_reader_finds() {
    let shelf = NumberedShelf::new("replaced-alike-new", 2).await;
    put_alike(&shelf, 1, 1);
    shelf.rescan().await;
    shelf.read(1).await;
    put_alike(&shelf, 1, NEW);
    forget_the_details_read(&shelf);

    shelf.rescan().await;

    shelf.assert_volumes(&[(1, NEW), (2, 2)]);
    let read = Reading::of(shelf.book(1));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(1), read.clone()), (shelf.book(NEW), read)])
    );
}

#[tokio::test]
async fn counts_the_one_file_at_a_new_number_as_moved_when_a_series_is_renumbered() {
    let shelf = NumberedShelf::new("replaced-counts", 3).await;
    shelf.rename(&[(1, 2), (2, 3), (3, 4)]);

    let changes = shelf.rescan().await;

    assert_eq!(
        changes,
        FileChanges {
            moved: Some(1),
            updated: Some(2),
            ..FileChanges::default()
        }
    );
}

#[tokio::test]
async fn keeps_a_book_s_name_when_its_copy_is_replaced_and_another_added() {
    let shelf = NumberedShelf::new("filed-copy-replaced", 2).await;
    let copy = shelf.path("Sample Series 03/v05.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 1);
    shelf.rescan().await;
    let mut expected = shelf.listed();
    shelf.put(&copy, NEW);
    let added = shelf.path("Sample Series 02/v09.cbz");
    fs::create_dir_all(added.parent().unwrap()).unwrap();
    shelf.put(&added, 1);

    let changes = shelf.rescan().await;

    expected.insert(
        "Sample Series 03".to_owned(),
        series(&shelf, &[("v05", NEW)]),
    );
    assert_eq!(shelf.listed(), expected);
    assert_eq!(
        changes,
        FileChanges {
            updated: Some(1),
            ..FileChanges::default()
        }
    );
}

#[cfg(unix)]
#[tokio::test]
async fn adds_no_book_for_a_copy_while_the_folder_of_the_first_cannot_be_listed() {
    let shelf = NumberedShelf::new("filed-copy-unlisted", 2).await;
    let copy = shelf.path("Sample Series 03/v05.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 1);
    shelf.rescan().await;
    shelf.put(&copy, NEW);
    let added = shelf.path("Sample Series 02/v09.cbz");
    fs::create_dir_all(added.parent().unwrap()).unwrap();
    shelf.put(&added, 1);
    let unlisted = shelf.path(SERIES);
    NumberedShelf::lock(&unlisted);

    let changes = shelf.rescan().await;
    NumberedShelf::unlock(&unlisted);

    assert_eq!(
        changes,
        FileChanges {
            updated: Some(1),
            unreadable_folders: Some(1),
            ..FileChanges::default()
        }
    );
    assert_eq!(
        shelf.listed()[SERIES],
        series(&shelf, &[("v01", 1), ("v02", 2)])
    );
}

#[tokio::test]
async fn files_a_book_where_it_was_renamed_while_a_copy_of_it_is_touched() {
    let shelf = NumberedShelf::new("filed-renamed-copy-touched", 2).await;
    let copy = shelf.path("Sample Series 00/v05.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    shelf.put(&copy, 1);
    shelf.rescan().await;
    shelf.rename(&[(1, 7)]);
    shelf.touch(&copy);

    let changes = shelf.rescan().await;

    assert_eq!(
        shelf.listed(),
        BTreeMap::from([(SERIES.to_owned(), series(&shelf, &[("v02", 2), ("v07", 1)]))])
    );
    assert_eq!(
        changes,
        FileChanges {
            moved: Some(1),
            updated: Some(1),
            ..FileChanges::default()
        }
    );
}

#[tokio::test]
async fn invariant_a_refused_look_at_a_folder_chosen_again_gives_no_reading_away() {
    let name = "replaced-chosen-again-refused";
    let tree = TreeOfFolder::over(ScratchFolder::new(&format!("{name}-comics")), TREE);
    let shelf = NumberedShelf::in_a_tree(name, 2, &tree).await;
    shelf.read(1).await;
    shelf.put(&shelf.path(&volume(1)), NEW);
    tree.refuse_details_once(Path::new(TREE).join(volume(1)));
    let elsewhere = TreeUri::parse("content://documents.test/tree/elsewhere".to_owned()).unwrap();
    let elsewhere = AndroidTree::new(elsewhere, TREE.to_owned(), String::new()).unwrap();

    let chosen = RootLocator::AndroidTree(elsewhere);
    let rescan = shelf.library.relocate_folder(shelf.folders[0].id, chosen);
    rescan.await.unwrap();

    assert!(tree.has_refused_details());
    shelf.assert_read_only(&[1]);
}

#[tokio::test]
async fn reads_a_folder_added_again_as_a_rescan_of_it() {
    let shelf = NumberedShelf::new("added-again", 3).await;
    shelf.read(2).await;
    shelf.put(&shelf.path(&volume(2)), NEW);

    let folder = shelf.folders[0].path.clone();
    let added = shelf.library.add_folder(folder).await.unwrap();

    assert_eq!((added.series, added.books), (Some(1), Some(3)));
    assert_eq!(
        shelf.listed(),
        BTreeMap::from([(
            SERIES.to_owned(),
            series(&shelf, &[("v01", 1), ("v02", NEW), ("v03", 3)])
        )])
    );
    assert_eq!(
        shelf.readings()[&shelf.book(NEW)],
        Reading::of(shelf.book(2))
    );
}
