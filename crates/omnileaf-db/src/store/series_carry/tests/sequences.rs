use rusqlite::Connection;

use super::{
    devices::{Base, Device, FOLDER, Naming, Relay, Shown, exchange, folder_series, named_series},
    titles::winning_title,
};
use crate::store::portable_backup::taken_of;

pub(super) const GIVEN_TO_THE_OLD: &str = "Sample Series Given Later";
pub(super) const GIVEN_TO_THE_NEW: &str = "Sample Series Kept";
pub(super) const ROUNDS_UNTIL_SETTLED: usize = 2;

/// What happens on the device numbered.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Event {
    Rescan(usize),
    EditOld(usize),
    EditNew(usize),
    UnmarkNew(usize),
    /// Of a backup made before the files named a series.
    RestoreEarlier(usize),
    RestoreNow(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Syncing {
    AfterEveryEvent,
    OnlyAtTheEnd,
}

const TWO_DEVICES: [Event; 5] = [
    Event::Rescan(0),
    Event::Rescan(1),
    Event::EditOld(1),
    Event::EditNew(0),
    Event::RestoreEarlier(1),
];
const TWO_DEVICES_UNMARKING: [Event; 5] = [
    Event::Rescan(0),
    Event::Rescan(1),
    Event::EditOld(0),
    Event::UnmarkNew(1),
    Event::RestoreNow(0),
];
const THREE_DEVICES: [Event; 6] = [
    Event::Rescan(0),
    Event::Rescan(1),
    Event::Rescan(2),
    Event::EditOld(2),
    Event::EditNew(1),
    Event::RestoreEarlier(0),
];

/// Devices that go through every order of the events, those that begin alike going through that beginning once.
struct Sequences<'c, const DEVICES: usize> {
    devices: [Device<'c>; DEVICES],
    originals: &'c [Connection],
    syncing: Syncing,
    orders_run: usize,
}

fn end_alike_in_every_order<const DEVICES: usize>(name: &str, events: &[Event], syncing: Syncing) {
    let orders = (1..=events.len()).product();
    end_alike_in_every_order_after::<DEVICES>(name, &[], events, syncing, orders);
}

/// Runs the orders that begin with one of the events, so that each beginning can be a test of its own.
fn end_alike_beginning_with<const DEVICES: usize>(
    first: Event,
    name: &str,
    events: &[Event],
    syncing: Syncing,
) {
    let orders = (1..events.len()).product();
    end_alike_in_every_order_after::<DEVICES>(name, &[first], events, syncing, orders);
}

fn end_alike_in_every_order_after<const DEVICES: usize>(
    name: &str,
    beginning: &[Event],
    events: &[Event],
    syncing: Syncing,
    orders: usize,
) {
    let base = Base::new(name, DEVICES);
    let originals = base.open_originals();
    let copies = base.open("copy");
    let mut sequences = Sequences::<DEVICES> {
        devices: Device::all(&copies),
        originals: &originals,
        syncing,
        orders_run: 0,
    };
    sequences.follow(&base.relay(), beginning, &mut Vec::new(), events);
    assert_eq!(sequences.orders_run, orders);
}

impl<const DEVICES: usize> Sequences<'_, DEVICES> {
    fn follow(
        &mut self,
        relay: &Relay,
        beginning: &[Event],
        so_far: &mut Vec<Event>,
        left: &[Event],
    ) {
        if left.is_empty() {
            self.settle_alike(relay.clone(), so_far);
            self.orders_run += 1;
            return;
        }
        for (index, event) in left.iter().enumerate() {
            if beginning
                .get(so_far.len())
                .is_some_and(|first| first != event)
            {
                continue;
            }
            let mut relay = relay.clone();
            let mut still_left = left.to_vec();
            still_left.remove(index);
            for device in &self.devices {
                device.keep_a_way_back();
                device.set_time(so_far.len());
            }
            self.happen(*event);
            if self.syncing == Syncing::AfterEveryEvent {
                exchange(&self.devices, &mut relay);
            }
            so_far.push(*event);
            self.follow(&relay, beginning, so_far, &still_left);
            so_far.pop();
            self.devices.iter().for_each(Device::go_back);
        }
    }

    fn happen(&self, event: Event) {
        match event {
            Event::Rescan(device) => self.devices[device].rescan(&[FOLDER], Naming::Named),
            Event::EditOld(device) => {
                self.devices[device].title(folder_series(FOLDER), Some(GIVEN_TO_THE_OLD));
            }
            Event::EditNew(device) => {
                self.devices[device].title(named_series(), Some(GIVEN_TO_THE_NEW));
            }
            Event::UnmarkNew(device) => {
                self.devices[device].mark(named_series(), true);
                self.devices[device].mark(named_series(), false);
            }
            Event::RestoreEarlier(device) => {
                self.devices[device].restore(taken_of(&self.originals[device]).unwrap());
            }
            Event::RestoreNow(device) => {
                let backup = taken_of(&self.devices[device].transaction).unwrap();
                self.devices[device].restore(backup);
            }
        }
    }

    /// Syncs and rescans until nothing more is to be told, after which every device has to hold the same and all that was set on the old series, under the title the rules decide on.
    fn settle_alike(&self, mut relay: Relay, order: &[Event]) {
        let syncing = self.syncing;
        self.devices.iter().for_each(Device::keep_a_way_back);
        for _ in 0..ROUNDS_UNTIL_SETTLED {
            exchange(&self.devices, &mut relay);
            self.devices.iter().for_each(Device::rescan_unchanged);
        }
        exchange(&self.devices, &mut relay);

        let settled = self.devices.each_ref().map(Device::next_seq);
        self.devices.iter().for_each(Device::rescan_unchanged);
        let first = &self.devices[0];
        let shown = first.shown(named_series());
        let is_unmarked = order
            .iter()
            .any(|event| matches!(event, Event::UnmarkNew(_)));
        let expected = Shown {
            title: Some(winning_title(DEVICES, order, syncing).to_owned()),
            is_marked: shown.is_marked || !is_unmarked,
            cover: shown.cover,
            ..Shown::everything()
        };
        assert_eq!(shown, expected, "{order:?} {syncing:?}");
        for device in &self.devices {
            assert_eq!(device.shown(named_series()), shown, "{order:?} {syncing:?}");
            assert_eq!(device.stored(), first.stored(), "{order:?} {syncing:?}");
            assert!(device.holds_only_chosen_pictures(), "{order:?} {syncing:?}");
        }
        let after = self.devices.each_ref().map(Device::next_seq);
        assert_eq!(after, settled, "{order:?} {syncing:?}");
        self.devices.iter().for_each(Device::go_back);
    }
}

#[test]
fn sequence_of_two_devices_ends_alike_in_every_order_synced_each_time() {
    end_alike_in_every_order::<2>("carry-two-each", &TWO_DEVICES, Syncing::AfterEveryEvent);
}

#[test]
fn sequence_of_two_devices_ends_alike_in_every_order_synced_at_the_end() {
    end_alike_in_every_order::<2>("carry-two-end", &TWO_DEVICES, Syncing::OnlyAtTheEnd);
}

#[test]
fn sequence_with_a_mark_taken_off_ends_alike_in_every_order_synced_each_time() {
    end_alike_in_every_order::<2>(
        "carry-unmark-each",
        &TWO_DEVICES_UNMARKING,
        Syncing::AfterEveryEvent,
    );
}

#[test]
fn sequence_with_a_mark_taken_off_ends_alike_in_every_order_synced_at_the_end() {
    end_alike_in_every_order::<2>(
        "carry-unmark-end",
        &TWO_DEVICES_UNMARKING,
        Syncing::OnlyAtTheEnd,
    );
}

/// One test for each first event, since together they would take too long.
macro_rules! sequences_of_three_devices {
    ($($beginning:ident: $first:expr;)*) => {
        $(
            mod $beginning {
                use super::*;

                #[test]
                fn sequence_of_three_devices_ends_alike_synced_each_time() {
                    let name = concat!("carry-three-each-", stringify!($beginning));
                    end_alike_beginning_with::<3>(
                        $first,
                        name,
                        &THREE_DEVICES,
                        Syncing::AfterEveryEvent,
                    );
                }

                #[test]
                fn sequence_of_three_devices_ends_alike_synced_at_the_end() {
                    let name = concat!("carry-three-end-", stringify!($beginning));
                    end_alike_beginning_with::<3>(
                        $first,
                        name,
                        &THREE_DEVICES,
                        Syncing::OnlyAtTheEnd,
                    );
                }
            }
        )*

        #[test]
        fn sequences_of_three_devices_begin_with_every_event() {
            assert_eq!([$($first),*], THREE_DEVICES);
        }
    };
}

sequences_of_three_devices! {
    beginning_with_a_rescan_on_the_restored_device: Event::Rescan(0);
    beginning_with_a_rescan_where_the_new_series_is_edited: Event::Rescan(1);
    beginning_with_a_rescan_where_the_old_series_is_edited: Event::Rescan(2);
    beginning_with_an_edit_of_the_old_series: Event::EditOld(2);
    beginning_with_an_edit_of_the_new_series: Event::EditNew(1);
    beginning_with_a_restore: Event::RestoreEarlier(0);
}
