use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
};

use omnileaf_sync_proto::{Hlc, ProfileId, SeriesId, Stamp};
use rusqlite::Connection;

use crate::{
    Error,
    catalog::{
        Joined, RootId, SeriesMoves, has_books, has_books_outside, remembered_join,
        series_joined_instead_of, takes_along,
    },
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
    if moved_now.is_empty() {
        return Ok(Vec::new());
    }
    let mut gathered = Gathered::new(connection)?;
    for (from, to) in moved_now.pairs() {
        if !takes_along(connection, whole_rescan, (from, to))? {
            continue;
        }
        let taken = if whole_rescan.is_whole(connection, from, to)? {
            Taken::Everything
        } else {
            Taken::OnlyTheMark
        };
        let own_mark = if whole_rescan.held_books(from) {
            OwnMark::MarkedAgain
        } else {
            OwnMark::MayBeOlder
        };
        gathered.add((from, to), taken, own_mark)?;
    }
    Ok(gathered.finish())
}

/// The series that still lack something set on others whose place they took, each with those others.
pub(crate) type StillLacking = BTreeMap<SeriesId, BTreeSet<SeriesId>>;

/// Which series still lack something that was set on those whose place they took, such as an edit that reached this device after the books went over.
#[tracing::instrument(skip_all)]
pub(crate) fn series_still_lacking(
    connection: &Connection,
    rescanned: &SeriesMoves,
) -> Result<StillLacking, Error> {
    let left = register::series_set_but_without_books(connection)?;
    let mut still_lacking = StillLacking::new();
    if left.is_empty() {
        return Ok(still_lacking);
    }
    let joined = series_joined_instead_of(connection, &left)?;
    let mut went_along = BTreeSet::new();
    for (from, to) in rescanned.pairs() {
        if left.contains(&from)
            && takes_along(connection, rescanned, (from, to))?
            && rescanned.is_whole(connection, from, to)?
        {
            went_along.insert((from, to));
        }
    }
    let pairs = joined.keys().chain(&went_along).copied().collect();
    for (from, to) in pairs_lacking_something(connection, &pairs)? {
        let folders = joined.get(&(from, to)).map_or(&[][..], Vec::as_slice);
        if went_along.contains(&(from, to)) || took_over(connection, (from, to), folders)? {
            still_lacking.entry(to).or_default().insert(from);
        }
    }
    Ok(still_lacking)
}

/// What some of the series found lacking something are still to be given.
#[tracing::instrument(skip_all, fields(series = lacking.len()))]
pub(crate) fn copies_still_lacking(
    connection: &Connection,
    lacking: &StillLacking,
) -> Result<Vec<SeriesCopy>, Error> {
    let mut gathered = Gathered::new(connection)?;
    for (&to, left) in lacking {
        for &from in left {
            if !has_books(connection, from)? {
                gathered.add((from, to), Taken::Everything, OwnMark::Kept)?;
            }
        }
    }
    Ok(gathered.finish())
}

/// Whether the second series took over from the first, whose folders these are, by what the scan that joined them decided or, for a join older than that record, by holding no other books.
fn took_over(
    connection: &Connection,
    (from, to): (SeriesId, SeriesId),
    folders: &[(RootId, PathBuf)],
) -> Result<bool, Error> {
    Ok(match remembered_join(connection, (from, to))? {
        Some(joined) => joined == Joined::TookOver,
        None => !has_books_outside(connection, to, folders)?,
    })
}

fn pairs_lacking_something(
    connection: &Connection,
    pairs: &BTreeSet<(SeriesId, SeriesId)>,
) -> Result<BTreeSet<(SeriesId, SeriesId)>, Error> {
    let nothing = SeriesFields::default();
    let asked = pairs.iter().flat_map(|&(from, to)| [from, to]).collect();
    let mut lacking = BTreeSet::new();
    for profile in register::profiles(connection)? {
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
    for ((from, to), folders) in series_joined_instead_of(connection, &left)? {
        let mut taken_off_joined = Vec::new();
        for scope in [profile, ProfileId::shared()] {
            for (key, _) in settings_of(connection, scope, from)? {
                let Some(joined) = key.of_series(to) else {
                    continue;
                };
                if register::read(connection, &joined.address(scope))?
                    .is_some_and(|kept| !kept.sets_something())
                {
                    taken_off_joined.push(key);
                }
            }
        }
        if !taken_off_joined.is_empty() && took_over(connection, (from, to), &folders)? {
            taken_off.extend(taken_off_joined);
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
