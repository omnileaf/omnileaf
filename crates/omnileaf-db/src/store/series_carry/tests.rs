mod devices;
mod earlier;
mod sequences;
mod titles;

use omnileaf_sync_proto::ProfileId;

use super::{copies_still_lacking, series_still_lacking};
use crate::{
    catalog::{HAS_BOOKS, SeriesMoves},
    store::portable_backup::taken_of,
};
use devices::{
    ANOTHER_FOLDER, ANOTHER_PROFILE, Base, Device, FOLDER, GIVEN, Naming, Relay, Shown, TAG,
    exchange, folder_series, named_series, named_series_of_a_replaced_root, statements_of,
};

const LATER: &str = "Sample Series Renamed Again";

fn joined(name: &str) -> (Base, Vec<rusqlite::Connection>) {
    let base = Base::new(name, 1);
    let connections = base.open("one");
    (base, connections)
}

#[test]
fn writes_a_copy_at_the_time_of_the_edit_as_the_next_change_of_this_device() {
    let base = Base::new("carry-stamp", 2);
    let connections = base.open("one");
    let [editor, scanner] = Device::all(&connections);
    let edited = editor.register_of("meta.title", folder_series(FOLDER));
    let next_seq = scanner.next_seq();

    scanner.rescan(&[FOLDER], Naming::Named);

    let copied = scanner.register_of("meta.title", named_series());
    assert_eq!(copied.value, edited.value);
    assert_eq!(copied.stamp.hlc, edited.stamp.hlc);
    assert_eq!(edited.stamp.node, editor.node());
    assert_eq!(copied.stamp.node, scanner.node());
    assert!(scanner.own_numbers().iter().any(|seq| *seq >= next_seq));
}

#[test]
fn takes_everything_along_once_the_last_book_went_over_in_a_later_batch() {
    let (_base, connections) = joined("carry-batches");
    let [device] = Device::all(&connections);

    device.rescan_in_batches(&[FOLDER], Naming::Named, 1);

    assert_eq!(device.shown(named_series()), Shown::everything());
    assert_eq!(
        device.cover_in_lists(named_series()),
        Shown::everything().cover
    );
    assert!(device.holds_only_chosen_pictures());
}

#[test]
fn takes_along_what_a_later_version_added_to_a_chosen_cover() {
    let (_base, connections) = joined("carry-cover-added-to");
    let [device] = Device::all(&connections);
    let added_to = device.add_later_items_to_cover(folder_series(FOLDER));

    device.rescan(&[FOLDER], Naming::Named);

    assert_eq!(device.register_of("cover", named_series()).value, added_to);
    assert_eq!(
        device.cover_in_lists(named_series()),
        Shown::everything().cover
    );
}

#[test]
fn ends_with_the_later_of_two_series_edits_on_devices_that_filed_them_in_either_order() {
    let base = Base::new("carry-latest", 2);
    let connections = base.open("one");
    let devices: [Device<'_>; 2] = Device::all(&connections);
    let mut relay = Relay::default();
    for device in &devices {
        device.rescan(&[ANOTHER_FOLDER], Naming::Plain);
    }
    devices[0].title(folder_series(ANOTHER_FOLDER), Some(LATER));
    exchange(&devices, &mut relay);

    devices[0].rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Named);
    devices[1].rescan(&[ANOTHER_FOLDER, FOLDER], Naming::Named);
    exchange(&devices, &mut relay);

    let titles = devices.map(|device| device.shown(named_series()).title);
    assert_eq!(titles, [Some(LATER.to_owned()), Some(LATER.to_owned())]);
}

#[test]
fn keeps_what_one_profile_set_from_every_other() {
    let (_base, connections) = joined("carry-profiles");
    let [device] = Device::all(&connections);
    let another: ProfileId = ANOTHER_PROFILE.parse().unwrap();
    device.switch_profile(another);
    device.label(folder_series(FOLDER), "Another Shelf", "another tag");
    device.switch_profile(ProfileId::default_profile());

    device.rescan(&[FOLDER], Naming::Named);

    let first = device.shown(named_series());
    device.switch_profile(another);
    let second = device.shown(named_series());
    assert_eq!(first, Shown::everything());
    assert_eq!(
        second,
        Shown {
            categories: vec!["Another Shelf".to_owned()],
            tags: vec!["another tag".to_owned()],
            ..Shown::everything()
        }
    );
}

#[test]
fn marks_a_series_again_when_books_that_were_hidden_move_in_once_for_every_move() {
    let (_base, connections) = joined("carry-marks-again");
    let [device] = Device::all(&connections);
    device.mark(named_series(), true);
    device.mark(named_series(), false);

    device.rescan(&[FOLDER], Naming::Named);

    assert!(device.shown(named_series()).is_marked);
    device.mark(named_series(), false);
    device.rescan(&[FOLDER], Naming::Named);
    device.restore(taken_of(&device.transaction).unwrap());
    device.rescan(&[FOLDER], Naming::Named);
    assert!(!device.shown(named_series()).is_marked);
}

#[test]
fn leaves_a_series_unmarked_when_its_folder_is_only_linked_again() {
    let (_base, connections) = joined("carry-linked-again");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER], Naming::Named);
    device.mark(named_series(), false);
    device.unlink();

    device.link();
    device.rescan(&[FOLDER], Naming::FirstPlain);

    assert!(!device.shown(named_series()).is_marked);
}

#[test]
fn fills_in_an_edit_that_arrives_after_the_books_went_over() {
    let base = Base::unedited("carry-arrives-later", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));
    assert_eq!(device.shown(named_series()), Shown::default());

    device.rescan(&[FOLDER], Naming::Named);

    assert_eq!(device.shown(named_series()), Shown::everything());
}

#[test]
fn brings_nothing_back_that_was_taken_off_after_it_was_filled_in() {
    let base = Base::unedited("carry-taken-off", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));
    device.rescan(&[FOLDER], Naming::Named);
    device.take_everything_off(named_series());
    assert_eq!(device.shown(named_series()), Shown::default());
    let next_seq = device.next_seq();

    device.rescan(&[FOLDER], Naming::Named);
    assert_eq!(device.next_seq(), next_seq);
    device.restore(taken_of(&device.transaction).unwrap());
    device.rescan(&[FOLDER], Naming::Named);

    assert_eq!(device.shown(named_series()), Shown::default());
    assert_eq!(device.shown(folder_series(FOLDER)), Shown::default());
}

#[test]
fn fills_in_what_a_backup_from_before_the_books_went_over_sets() {
    let (_base, connections) = joined("carry-restored");
    let [device] = Device::all(&connections);
    let backup = taken_of(&device.transaction).unwrap();
    device.rescan(&[FOLDER], Naming::Named);
    device.title(named_series(), Some(LATER));

    device.restore(backup);

    assert_eq!(device.shown(named_series()), Shown::everything());
    assert_eq!(device.shown(named_series()).title.as_deref(), Some(GIVEN));
}

#[test]
fn finds_nothing_lacking_once_everything_went_along() {
    let (_base, connections) = joined("carry-complete");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER], Naming::Named);

    let lacking = series_still_lacking(&device.transaction, &SeriesMoves::default()).unwrap();

    assert_eq!(lacking.len(), 0);
}

#[test]
fn keeps_a_tag_off_on_every_device_when_it_is_renamed_onto_another() {
    let base = Base::new("carry-tag-renamed", 2);
    let connections = base.open("one");
    let devices: [Device<'_>; 2] = Device::all(&connections);
    let mut relay = base.relay();
    for device in &devices {
        device.rescan(&[FOLDER], Naming::Named);
    }
    devices[0].take_everything_off(named_series());
    devices[0].label(folder_series(ANOTHER_FOLDER), "Another Shelf", "my other");

    devices[0].rename_tag(TAG, "my other");
    exchange(&devices, &mut relay);

    for device in &devices {
        device.rescan_unchanged();
        assert_eq!(device.shown(folder_series(FOLDER)).tags, ["my other"]);
        assert_eq!(device.shown(named_series()), Shown::default());
    }
}

#[test]
fn keeps_a_tag_another_device_gave_after_its_equal_was_taken_off_here() {
    let base = Base::new("carry-tag-added-meanwhile", 2);
    let connections = base.open("one");
    let devices: [Device<'_>; 2] = Device::all(&connections);
    let mut relay = base.relay();
    devices[0].rescan(&[FOLDER], Naming::Named);
    devices[0].set_time(0);
    devices[0].take_everything_off(named_series());
    devices[1].set_time(1);
    devices[1].label(named_series(), "Another Shelf", "my other");
    devices[0].set_time(2);
    devices[0].label(folder_series(ANOTHER_FOLDER), "Another Shelf", "my other");

    devices[0].rename_tag(TAG, "my other");
    exchange(&devices, &mut relay);

    for device in &devices {
        assert_eq!(device.shown(named_series()).tags, ["my other"]);
    }
}

/// The tags each device shows on the joined series, which got a second tag on one device before the first was taken off it on the other and renamed onto the second.
fn tags_once_a_tag_given_earlier_is_renamed_onto(
    name: &str,
    rename: impl FnOnce(&Device<'_>),
) -> Vec<Vec<String>> {
    let base = Base::new(name, 2);
    let connections = base.open("one");
    let devices: [Device<'_>; 2] = Device::all(&connections);
    let mut relay = base.relay();
    for device in &devices {
        device.rescan(&[FOLDER], Naming::Named);
    }
    devices[0].label(folder_series(ANOTHER_FOLDER), "Another Shelf", "my other");
    exchange(&devices, &mut relay);
    devices[1].set_time(0);
    devices[1].label(named_series(), "Another Shelf", "my other");
    devices[0].set_time(1);
    devices[0].take_everything_off(named_series());

    rename(&devices[0]);
    exchange(&devices, &mut relay);

    devices
        .iter()
        .map(|device| device.shown(named_series()).tags)
        .collect()
}

#[test]
fn keeps_a_tag_another_device_gave_before_its_equal_was_taken_off_here() {
    let tags = tags_once_a_tag_given_earlier_is_renamed_onto("carry-tag-added-before", |device| {
        device.rename_tag(TAG, "my other");
    });

    assert_eq!(tags, [["my other"], ["my other"]]);
}

#[test]
fn keeps_a_tag_another_device_gave_when_the_rename_onto_it_is_undone() {
    let tags = tags_once_a_tag_given_earlier_is_renamed_onto("carry-tag-undone", |device| {
        device.rename_tag_and_undo(TAG, "my other");
    });

    assert_eq!(tags, [["my other"], ["my other"]]);
}

#[test]
fn leaves_an_edit_behind_when_its_series_got_its_books_back_before_it_was_filled_in() {
    let base = Base::unedited("carry-books-back", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));
    let lacking = series_still_lacking(&device.transaction, &SeriesMoves::default()).unwrap();
    let copied = || copies_still_lacking(&device.transaction, &lacking).unwrap();
    assert!(!copied().is_empty());

    device.unlink();
    device.link();
    device.rescan(&[FOLDER], Naming::Plain);

    assert!(copied().is_empty());
}

#[test]
fn fills_in_an_edit_that_arrives_beside_books_of_another_folder() {
    let base = Base::unedited("carry-arrives-beside-others", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));

    device.rescan_unchanged();

    assert_eq!(device.shown(named_series()), Shown::everything());
}

#[test]
fn leaves_an_edit_behind_beside_books_of_another_folder_when_nothing_tells_how_they_joined() {
    let base = Base::unedited("carry-joined-before-the-record", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));
    device.forget_how_series_joined();

    device.rescan_unchanged();

    assert_eq!(device.shown(named_series()), Shown::default());
}

#[test]
fn leaves_an_edit_behind_that_arrives_once_its_emptied_folder_was_refused() {
    let base = Base::unedited("carry-arrives-refused", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Named);
    device.delete_folder(FOLDER);
    device.rescan(&[FOLDER], Naming::Named);
    device.delete_folder(ANOTHER_FOLDER);
    device.edit_everything(folder_series(FOLDER));

    device.rescan_unchanged();

    assert_eq!(device.shown(named_series()), Shown::default());
}

#[test]
fn fills_in_what_a_backup_from_before_two_folders_were_joined_sets() {
    let (_base, connections) = joined("carry-restored-two-folders");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Plain);
    let backup = taken_of(&device.transaction).unwrap();
    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Named);

    device.restore(backup);

    assert_eq!(device.shown(named_series()), Shown::everything());
}

#[test]
fn backs_up_what_an_emptied_folder_had_when_it_never_went_along() {
    let base = Base::unedited("carry-backed-up-apart", 1);
    let connections = base.open("one");
    let [device] = Device::all(&connections);
    device.rescan(&[ANOTHER_FOLDER], Naming::Named);
    device.delete_folder(FOLDER);
    device.rescan(&[FOLDER], Naming::Named);
    device.edit_everything(folder_series(FOLDER));
    device.title(named_series(), Some(LATER));
    device.title(named_series(), None);

    device.restore(taken_of(&device.transaction).unwrap());

    assert_eq!(device.shown(folder_series(FOLDER)), Shown::everything());
}

#[test]
fn leaves_out_of_a_backup_what_was_taken_off_a_series_that_holds_books_of_another_folder_too() {
    let (_base, connections) = joined("carry-backed-up-beside-others");
    let [device] = Device::all(&connections);
    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Named);
    device.title(named_series(), None);
    device.use_original_cover(named_series());

    device.restore(taken_of(&device.transaction).unwrap());

    assert_eq!(
        device.shown(named_series()),
        Shown {
            title: None,
            cover: None,
            ..Shown::everything()
        }
    );
}

#[test]
fn takes_along_what_every_folder_first_seen_in_a_replaced_root_had() {
    let (_base, connections) = joined("carry-replaced-root");
    let [device] = Device::all(&connections);
    device.title(folder_series(FOLDER), None);
    device.rescan(&[ANOTHER_FOLDER], Naming::Plain);
    device.title(folder_series(ANOTHER_FOLDER), Some(LATER));
    device.unlink();
    device.link();

    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::NamedInAReplacedRoot);

    assert_eq!(
        device.shown(named_series_of_a_replaced_root()),
        Shown {
            title: Some(LATER.to_owned()),
            ..Shown::everything()
        }
    );
}

#[test]
fn takes_nothing_along_from_a_replaced_root_while_the_books_stay_with_their_copies() {
    let (_base, connections) = joined("carry-copies-stay");
    let [device] = Device::all(&connections);
    device.link_another();
    device.rescan_another(&[FOLDER], Naming::Plain);

    device.rescan(&[FOLDER], Naming::NamedInAReplacedRoot);

    assert_eq!(
        device.shown(named_series_of_a_replaced_root()),
        Shown::default()
    );
    assert_eq!(device.shown(folder_series(FOLDER)), Shown::everything());
}

#[test]
fn takes_nothing_along_from_a_renamed_folder_while_the_books_stay_with_their_copies() {
    let (_base, connections) = joined("carry-renamed-copies-stay");
    let [device] = Device::all(&connections);
    device.link_another();
    device.copy_to_another(FOLDER, ANOTHER_FOLDER);

    device.rescan_renamed_and_named(FOLDER, "Sample Series 05");

    assert_eq!(device.shown(named_series()), Shown::default());
}

#[test]
fn takes_everything_along_from_a_folder_renamed_and_named_at_once() {
    let (_base, connections) = joined("carry-renamed-and-named");
    let [device] = Device::all(&connections);

    device.rescan_renamed_and_named(FOLDER, "Sample Series 05");

    assert_eq!(device.shown(named_series()), Shown::everything());
}

#[test]
fn asks_nothing_more_of_folders_whose_files_name_no_series() {
    let base = Base::unedited("carry-ordinary-scan", 1);
    let mut connections = base.open("one");
    let statements = statements_of(&mut connections[0]);
    let [device] = Device::all(&connections);

    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Plain);

    let run: Vec<_> = statements.try_iter().collect();
    assert!(!run.is_empty());
    assert!(!run.iter().any(|statement| statement == HAS_BOOKS));
}

#[test]
fn asks_an_ordinary_scan_nothing_of_how_series_joined() {
    let base = Base::unedited("carry-ordinary-scan-joins", 1);
    let mut connections = base.open("one");
    let statements = statements_of(&mut connections[0]);
    let [device] = Device::all(&connections);

    device.rescan(&[FOLDER, ANOTHER_FOLDER], Naming::Plain);

    let run: Vec<_> = statements.try_iter().collect();
    assert!(!run.is_empty());
    assert!(!run.iter().any(|statement| {
        statement.contains("series_earlier") || statement.contains("FROM series_emptied_place")
    }));
}
