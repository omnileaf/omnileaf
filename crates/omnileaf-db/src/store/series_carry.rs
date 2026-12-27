use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{Hlc, ProfileId, SeriesId, Stamp};
use rusqlite::Connection;

use crate::{
    Error,
    catalog::{SeriesMoves, series_joined_instead_of},
    store::{
        key::{Key, SeriesEditKey},
        register::{self, SeriesFields, StoredRegister},
    },
};

/// What was set on one series, to be written on another its books are filed in.
pub(crate) struct SeriesCopy {
    pub(crate) profile: ProfileId,
    pub(crate) key: Key,
    pub(crate) value: Vec<u8>,
    pub(crate) time: CopyTime,
}

/// When a copy counts as written, the latest deciding between two.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum CopyTime {
    /// The time of the edit copied, so that a later edit of either series still wins on every device.
    OfTheEdit(Hlc),
    /// Now, for books that bring their 18+ mark into a series the mark was taken off.
    Now,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Taken {
    Everything,
    OnlyTheMark,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum OwnMark {
    /// Kept as the person left it, as nothing is moving in.
    Kept,
    /// Given way to a later mark that comes with the books.
    MayBeOlder,
    /// Marked again, since the books that move in were hidden until now.
    MarkedAgain,
}

struct Gathered<'c> {
    connection: &'c Connection,
    profiles: Vec<ProfileId>,
    copies: BTreeMap<(ProfileId, Key), (Stamp, SeriesCopy)>,
}

/// What the books filed just now take along: everything once all of them went to one series, otherwise the 18+ mark alone.
#[tracing::instrument(skip_all)]
pub(crate) fn copies_with_books(
    connection: &Connection,
    moved_now: &SeriesMoves,
    whole_rescan: &SeriesMoves,
) -> Result<Vec<SeriesCopy>, Error> {
    let mut gathered = Gathered::new(connection)?;
    for (from, to) in moved_now.pairs() {
        let taken = if whole_rescan.is_whole(connection, from, to)? {
            Taken::Everything
        } else {
            Taken::OnlyTheMark
        };
        let own_mark = if moved_now.has_books_from_before(from, to) {
            OwnMark::MarkedAgain
        } else {
            OwnMark::MayBeOlder
        };
        gathered.add((from, to), taken, own_mark)?;
    }
    Ok(gathered.finish())
}

/// What the series that took the place of others still lacks of what was set on those, such as an edit that reached this device after the books went over.
#[tracing::instrument(skip_all)]
pub(crate) fn copies_still_lacking(
    connection: &Connection,
    rescanned: &SeriesMoves,
) -> Result<Vec<SeriesCopy>, Error> {
    let left = register::series_set_but_without_books(connection)?;
    if left.is_empty() {
        return Ok(Vec::new());
    }
    let mut pairs = series_joined_instead_of(connection, &left)?;
    for (from, to) in rescanned.pairs() {
        if left.contains(&from) && rescanned.is_whole(connection, from, to)? {
            pairs.insert((from, to));
        }
    }
    let mut gathered = Gathered::new(connection)?;
    for pair in pairs_lacking_something(connection, &gathered.profiles, &pairs)? {
        gathered.add(pair, Taken::Everything, OwnMark::Kept)?;
    }
    Ok(gathered.finish())
}

fn pairs_lacking_something(
    connection: &Connection,
    profiles: &[ProfileId],
    pairs: &BTreeSet<(SeriesId, SeriesId)>,
) -> Result<BTreeSet<(SeriesId, SeriesId)>, Error> {
    let nothing = SeriesFields::default();
    let asked = pairs.iter().flat_map(|&(from, to)| [from, to]).collect();
    let mut lacking = BTreeSet::new();
    for &profile in profiles {
        let fields = register::fields_of(connection, profile, &asked)?;
        lacking.extend(pairs.iter().filter(|(from, to)| {
            let set = fields.get(from).unwrap_or(&nothing);
            !fields.get(to).unwrap_or(&nothing).has_all_set_on(set)
        }));
    }
    Ok(lacking)
}

/// The registers of joined series whose value was since taken off the series they joined, which a backup, holding only what is set, would otherwise bring back.
#[tracing::instrument(skip_all)]
pub(crate) fn taken_off_since(
    connection: &Connection,
    profile: ProfileId,
) -> Result<BTreeSet<Key>, Error> {
    let left = register::series_set_but_without_books(connection)?;
    let mut taken_off = BTreeSet::new();
    for (from, to) in series_joined_instead_of(connection, &left)? {
        for scope in [profile, ProfileId::shared()] {
            for (key, _) in settings_of(connection, scope, from)? {
                let Some(joined) = key.of_series(to) else {
                    continue;
                };
                if register::read(connection, &joined.address(scope))?
                    .is_some_and(|kept| !kept.sets_something())
                {
                    taken_off.insert(key);
                }
            }
        }
    }
    Ok(taken_off)
}

impl<'c> Gathered<'c> {
    fn new(connection: &'c Connection) -> Result<Self, Error> {
        Ok(Self {
            connection,
            profiles: register::profiles(connection)?,
            copies: BTreeMap::new(),
        })
    }

    fn add(
        &mut self,
        (from, to): (SeriesId, SeriesId),
        taken: Taken,
        own_mark: OwnMark,
    ) -> Result<(), Error> {
        for &profile in &self.profiles {
            for (key, set) in settings_of(self.connection, profile, from)? {
                let is_mark = matches!(key, Key::SeriesEdit(SeriesEditKey::Adult(_)));
                let Some(key) = key.of_series(to) else {
                    continue;
                };
                if taken == Taken::OnlyTheMark && !is_mark {
                    continue;
                }
                let own_mark = if is_mark { own_mark } else { OwnMark::Kept };
                let own = register::read(self.connection, &key.address(profile))?;
                let Some(time) = time_of_copy(&set, own.as_ref(), own_mark) else {
                    continue;
                };
                let copy = SeriesCopy {
                    profile,
                    key,
                    value: set.value,
                    time,
                };
                match self.copies.entry((profile, key)) {
                    std::collections::btree_map::Entry::Vacant(first) => {
                        first.insert((set.stamp, copy));
                    }
                    std::collections::btree_map::Entry::Occupied(mut other) => {
                        let (stamp, latest) = other.get();
                        if (copy.time, set.stamp, &copy.value)
                            > (latest.time, *stamp, &latest.value)
                        {
                            other.insert((set.stamp, copy));
                        }
                    }
                }
            }
        }
        Ok(())
    }

    fn finish(self) -> Vec<SeriesCopy> {
        self.copies.into_values().map(|(_, copy)| copy).collect()
    }
}

fn time_of_copy(
    set: &StoredRegister,
    own: Option<&StoredRegister>,
    own_mark: OwnMark,
) -> Option<CopyTime> {
    let of_the_edit = CopyTime::OfTheEdit(set.stamp.hlc);
    let Some(own) = own else {
        return Some(of_the_edit);
    };
    if own_mark == OwnMark::Kept || own.sets_something() {
        return None;
    }
    if set.stamp.hlc > own.stamp.hlc {
        return Some(of_the_edit);
    }
    (own_mark == OwnMark::MarkedAgain).then_some(CopyTime::Now)
}

fn settings_of(
    connection: &Connection,
    profile: ProfileId,
    series: SeriesId,
) -> Result<Vec<(Key, StoredRegister)>, Error> {
    let mut settings = register::of_series(connection, profile, series)?;
    settings.retain(|(key, set)| set.sets_something() && key.address(profile).profile == profile);
    Ok(settings)
}

#[cfg(test)]
mod tests;
