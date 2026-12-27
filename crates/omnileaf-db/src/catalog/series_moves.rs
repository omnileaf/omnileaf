use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsStr,
};

use omnileaf_sync_proto::SeriesId;
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{
        RootId, every_root, native_path, series::is_key_of_a_moved_folder, shown_root_name,
        stored_id::stored_id,
    },
};

const HAS_BOOKS: &str = "SELECT EXISTS (
    SELECT 1 FROM series JOIN book ON book.series_local_id = series.local_id WHERE series.id = ?1
)";
const HAS_BOOKS_FROM_BEFORE: &str = "SELECT EXISTS (
    SELECT 1 FROM series JOIN book ON book.series_local_id = series.local_id
    WHERE series.id = ?1 AND book.added_at_ms < ?2
)";
const NATURAL_KEY: &str = "SELECT natural_key FROM series WHERE id = ?1";
const FOLDERS_OF_NAMED_SERIES: &str = "SELECT folder.root_id, folder.location, series.id
    FROM series_folder AS folder JOIN series ON series.local_id = folder.series_local_id
    WHERE folder.replacement_pending = 0 AND instr(series.natural_key, char(10)) > 0";
const ROOT_COLUMN: usize = 0;
const LOCATION_COLUMN: usize = 1;

/// Which series the app filed the books of each series in, which a person moving files is no part of.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SeriesMoves {
    destinations: BTreeMap<SeriesId, BTreeSet<SeriesId>>,
    with_books_from_before: BTreeSet<(SeriesId, SeriesId)>,
}

impl SeriesMoves {
    /// Notes that books of one series are filed in another, or that a folder's own series gave way to it, and whether any of the books was in the library before this scan.
    pub(crate) fn note(&mut self, from: SeriesId, to: SeriesId, has_books_from_before: bool) {
        if from == to {
            return;
        }
        self.destinations.entry(from).or_default().insert(to);
        if has_books_from_before {
            self.with_books_from_before.insert((from, to));
        }
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.destinations.is_empty()
    }

    pub fn extend(&mut self, other: Self) {
        for (from, to) in other.destinations {
            self.destinations.entry(from).or_default().extend(to);
        }
        self.with_books_from_before
            .extend(other.with_books_from_before);
    }

    pub(crate) fn pairs(&self) -> impl Iterator<Item = (SeriesId, SeriesId)> + '_ {
        self.destinations
            .iter()
            .flat_map(|(from, to)| to.iter().map(|to| (*from, *to)))
    }

    pub(crate) fn has_books_from_before(&self, from: SeriesId, to: SeriesId) -> bool {
        self.with_books_from_before.contains(&(from, to))
    }

    /// Whether every book that left `from` went to `to` and none is left behind.
    pub(crate) fn is_whole(
        &self,
        connection: &Connection,
        from: SeriesId,
        to: SeriesId,
    ) -> Result<bool, Error> {
        let is_only_destination = self
            .destinations
            .get(&from)
            .is_some_and(|all| all.len() == 1 && all.contains(&to));
        Ok(is_only_destination && !has_books(connection, from)?)
    }
}

pub(crate) fn has_books(connection: &Connection, series: SeriesId) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(HAS_BOOKS)?
        .query_row([series.as_bytes()], |row| row.get(0))?)
}

/// Whether the series holds a book the library had before a scan that began at `scanned_at_ms`.
pub(crate) fn has_books_from_before(
    connection: &Connection,
    series: SeriesId,
    scanned_at_ms: i64,
) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(HAS_BOOKS_FROM_BEFORE)?
        .query_row((series.as_bytes(), scanned_at_ms), |row| row.get(0))?)
}

/// Whether a series named after its folder stands for no other folder now, so that what was set on it belongs to whatever that folder's books are filed in.
pub(crate) fn gave_way(connection: &Connection, series: SeriesId) -> Result<bool, Error> {
    if has_books(connection, series)? {
        return Ok(false);
    }
    let key: Option<String> = connection
        .prepare_cached(NATURAL_KEY)?
        .query_row([series.as_bytes()], |row| row.get(0))
        .optional()?;
    Ok(!key.is_some_and(|key| is_key_of_a_moved_folder(&key)))
}

/// Each of the series asked about that a folder would have by its own name, with the series its files name and its books are filed in instead.
#[tracing::instrument(skip_all, fields(series = asked.len()))]
pub(crate) fn series_joined_instead_of(
    connection: &Connection,
    asked: &BTreeSet<SeriesId>,
) -> Result<BTreeSet<(SeriesId, SeriesId)>, Error> {
    let mut joined = BTreeSet::new();
    if asked.is_empty() {
        return Ok(joined);
    }
    let root_names: BTreeMap<RootId, String> = every_root(connection)?
        .into_iter()
        .map(|root| (root.id, shown_root_name(&root.locator)))
        .collect();
    let mut statement = connection.prepare_cached(FOLDERS_OF_NAMED_SERIES)?;
    let mut folders = statement.query([])?;
    while let Some(folder) = folders.next()? {
        let Some(root_name) = root_names.get(&RootId(folder.get(ROOT_COLUMN)?)) else {
            continue;
        };
        let location = native_path::stored_native_path(folder, LOCATION_COLUMN)?;
        let parts: Vec<_> = location.iter().map(OsStr::to_string_lossy).collect();
        let own = SeriesId::folder(root_name, &parts)?;
        if asked.contains(&own) && gave_way(connection, own)? {
            joined.insert((own, stored_id(folder, "id")?));
        }
    }
    Ok(joined)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    fn series(number: u8) -> SeriesId {
        SeriesId::local(&format!("Sample Series {number:02}")).unwrap()
    }

    #[test]
    fn keeps_every_destination_of_a_series_over_a_whole_rescan() {
        let mut earlier = SeriesMoves::default();
        earlier.note(series(1), series(2), true);
        let mut later = SeriesMoves::default();
        later.note(series(1), series(3), false);
        later.note(series(4), series(4), true);

        earlier.extend(later);

        assert_eq!(
            earlier.pairs().collect::<BTreeSet<_>>(),
            BTreeSet::from([(series(1), series(2)), (series(1), series(3))])
        );
        assert!(earlier.has_books_from_before(series(1), series(2)));
        assert!(!earlier.has_books_from_before(series(1), series(3)));
    }

    #[test]
    fn looks_for_the_books_of_a_series_through_its_book_index() {
        let scratch = ScratchLibrary::new("series-has-books-plan");

        let plans = [HAS_BOOKS, HAS_BOOKS_FROM_BEFORE].map(|sql| scratch.query_plan(sql));

        for plan in plans {
            assert!(
                plan.iter().any(
                    |step| step.starts_with("SEARCH book ") && step.contains("series_local_id")
                ),
                "{plan:?}"
            );
        }
    }
}
