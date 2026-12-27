use super::{
    devices::GIVEN,
    sequences::{Event, GIVEN_TO_THE_NEW, GIVEN_TO_THE_OLD, ROUNDS_UNTIL_SETTLED, Syncing},
};

/// A title and when it was given, the later of two winning everywhere.
type Given = Option<(usize, &'static str)>;

#[derive(Clone, Copy, Default)]
struct Titles {
    old: Given,
    new: Given,
    has_joined: bool,
}

impl Titles {
    fn fill_in(&mut self) {
        if self.has_joined && self.new.is_none() {
            self.new = self.old;
        }
    }

    fn take_later(&mut self, other: Self) {
        self.old = self.old.max(other.old);
        self.new = self.new.max(other.new);
    }
}

fn exchange(devices: &mut [Titles], relay: &mut Titles) {
    for device in devices.iter() {
        relay.take_later(*device);
    }
    for device in devices {
        device.take_later(*relay);
    }
}

/// The title every device has to show in the end, told from the rules alone: a copy keeps the time of its edit, fills in only what was never set, and the latest edit wins.
pub(super) fn winning_title(devices: usize, order: &[Event], syncing: Syncing) -> &'static str {
    let mut relay = Titles {
        old: Some((0, GIVEN)),
        ..Titles::default()
    };
    let mut devices = vec![relay; devices];
    for (event, time) in order.iter().zip(1..) {
        match *event {
            Event::Rescan(device) => {
                devices[device].has_joined = true;
                devices[device].fill_in();
            }
            Event::EditOld(device) => devices[device].old = Some((time, GIVEN_TO_THE_OLD)),
            Event::EditNew(device) => devices[device].new = Some((time, GIVEN_TO_THE_NEW)),
            Event::UnmarkNew(_) => {}
            Event::RestoreEarlier(device) => {
                devices[device].old = Some((time, GIVEN));
                devices[device].new = None;
                devices[device].fill_in();
            }
            Event::RestoreNow(device) => {
                let restored = |given: Given| given.map(|(_, title)| (time, title));
                devices[device].old = restored(devices[device].old);
                devices[device].new = restored(devices[device].new);
                devices[device].fill_in();
            }
        }
        if syncing == Syncing::AfterEveryEvent {
            exchange(&mut devices, &mut relay);
        }
    }
    for _ in 0..ROUNDS_UNTIL_SETTLED {
        exchange(&mut devices, &mut relay);
        devices.iter_mut().for_each(Titles::fill_in);
    }
    exchange(&mut devices, &mut relay);
    devices[0].new.unwrap().1
}
