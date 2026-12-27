use omnileaf_sync_proto::SeriesId;

use super::devices::{ANOTHER_FOLDER, Base, Device, FOLDER, Naming, folder_series, named_series};
use crate::{
    catalog::{SeriesMoves, earlier_series},
    store::portable_backup::taken_of,
};

fn earlier(device: &Device<'_>, series: SeriesId) -> Vec<SeriesId> {
    earlier_series(&device.transaction, series).unwrap()
}

#[test]
fn remembers_a_join_even_when_nothing_was_edited() {
    let base = Base::unedited("earlier-unedited", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);

    device.rescan(&[FOLDER], Naming::Named);

    assert_eq!(earlier(&device, named_series()), [folder_series(FOLDER)]);
    assert_eq!(earlier(&device, folder_series(FOLDER)), []);
}

#[test]
fn remembers_a_join_at_the_end_of_a_rescan_that_removed_the_last_book_left_behind() {
    let base = Base::unedited("earlier-last-removed", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Plain);
    let (left, joined) = (folder_series(FOLDER), folder_series(ANOTHER_FOLDER));
    let mut moves = SeriesMoves::default();
    moves.note_held_books(left, true);
    moves.note(left, joined);

    device.fill_in(&moves);
    assert_eq!(earlier(&device, joined), []);

    device.remove_books_of(left);
    device.fill_in(&moves);
    assert_eq!(earlier(&device, joined), [left]);
}

#[test]
fn remembers_two_folders_in_the_order_they_were_filed() {
    let base = Base::unedited("earlier-two-folders", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Plain);

    device.rescan(&[ANOTHER_FOLDER, FOLDER], Naming::Named);

    assert_eq!(
        earlier(&device, named_series()),
        [folder_series(ANOTHER_FOLDER), folder_series(FOLDER)]
    );
}

#[test]
fn remembers_nothing_for_a_folder_first_seen_with_its_series_named() {
    let base = Base::unedited("earlier-first-seen", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);

    device.rescan(&[ANOTHER_FOLDER], Naming::Named);

    assert_eq!(earlier(&device, named_series()), []);
}

#[test]
fn keeps_what_it_remembers_through_a_restore() {
    let base = Base::unedited("earlier-restored", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    let backup = taken_of(&device.transaction).unwrap();
    device.rescan(&[FOLDER], Naming::Named);

    device.restore(backup);

    assert_eq!(earlier(&device, named_series()), [folder_series(FOLDER)]);
}

#[test]
fn remembers_nothing_for_an_emptied_folder_that_a_series_with_other_books_moves_into() {
    let base = Base::unedited("earlier-emptied-folder", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Named);
    device.empty(FOLDER);

    device.rescan(&[FOLDER], Naming::Named);
    device.rescan(&[FOLDER], Naming::Named);

    assert_eq!(earlier(&device, named_series()), []);
}
