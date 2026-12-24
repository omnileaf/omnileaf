#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each test changes the files of its own scratch folder, so a failed set-up should stop the test"
)]

mod books;
mod numbered_shelf;
mod support;
mod tree_of_folder;

use std::{collections::BTreeMap, fs, path::Path};

use numbered_shelf::{CutOff, NumberedShelf, Reading, SERIES, TREE, volume};
use omnileaf_formats::{fingerprint_book, pages_digest};
use omnileaf_sync_proto::BookId;
use omnileaf_testkit::{Compression, colliding_books};
use support::ScratchFolder;
use tree_of_folder::TreeOfFolder;

const NEW: u64 = 900;
const ONE_MORE_THAN_A_BATCH: u32 = 33;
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

async fn cut_off_and_rescanned(
    name: &str,
    count: u32,
    read: u64,
    change: impl Fn(&NumberedShelf),
    expected: &[(u32, u64)],
) {
    for is_dropped in [true, false] {
        let shelf = NumberedShelf::new(&format!("{name}-{is_dropped}"), count).await;
        shelf.read(read).await;
        change(&shelf);
        let cut_off = if is_dropped {
            CutOff::Dropped
        } else {
            CutOff::RefusedOver(shelf.book(read))
        };

        shelf.rescan_cut_off(0, cut_off).await;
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

    shelf.rescan_cut_off(0, CutOff::Dropped).await;

    assert_eq!(shelf.files_read_by_a_rescan().await, 9);
    let read = Reading::of(shelf.book(3));
    assert_eq!(
        shelf.readings(),
        BTreeMap::from([(shelf.book(3), read.clone()), (shelf.book(NEW + 3), read)])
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

#[tokio::test]
async fn invariant_a_known_book_put_over_a_file_waiting_to_settle_takes_no_reading() {
    let mut shelf = NumberedShelf::new("replaced-settling", 2).await;
    let twins = colliding_books(Compression::Stored).unwrap();
    let holder = shelf.path("Sample Series 03/v01.cbz");
    shelf.put_bytes(&holder, &twins[0]);
    shelf.rescan().await;
    let shared = BookId::local(&fingerprint_book(&holder).unwrap());
    shelf
        .write(move |writer| writer.set_position(shared, 1))
        .await;
    shelf.link_another(&[(ELSEWHERE, 700)]).await;
    let folder = shelf.folders[0].path.clone();
    let unplugged = folder.with_extension("unplugged");
    fs::rename(&folder, &unplugged).unwrap();
    let waiting = shelf.path_in(1, STAYS_ELSEWHERE);
    shelf.put_bytes(&waiting, &twins[1]);
    shelf.rescan_of(1).await;
    assert_eq!(shelf.stored(1)[STAYS_ELSEWHERE], shared);
    fs::rename(&unplugged, &folder).unwrap();
    shelf.put(&waiting, 2);

    shelf.rescan().await;

    assert_eq!(shelf.stored(1)[STAYS_ELSEWHERE], shelf.book(2));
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
