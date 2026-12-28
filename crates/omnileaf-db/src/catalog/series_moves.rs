use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsStr,
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use omnileaf_sync_proto::SeriesId;
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{
        Joined, RootId, earlier_series::LeftBehind, every_root, native_path,
        series::is_key_of_a_moved_folder, shown_root_name, stored_id::stored_id,
    },
};

pub(crate) const HAS_BOOKS: &str = "SELECT EXISTS (
    SELECT 1 FROM series JOIN book ON book.series_local_id = series.local_id WHERE series.id = ?1
)";
const FILES_OF_SERIES: &str = "SELECT file.location, file.root_id, file.book_id
    FROM series JOIN book ON book.series_local_id = series.local_id
        JOIN book_file AS file ON file.book_id = book.id
    WHERE series.id = ?1";
const NATURAL_KEY: &str = "SELECT natural_key FROM series WHERE id = ?1";
const FOLDERS_OF_NAMED_SERIES: &str = "SELECT folder.root_id, folder.location, series.id
    FROM series_folder AS folder JOIN series ON series.local_id = folder.series_local_id
    WHERE folder.replacement_pending = 0 AND instr(series.natural_key, char(10)) > 0";
const FILE_LOCATION_COLUMN: usize = 0;
const ROOT_COLUMN: usize = 0;
const LOCATION_COLUMN: usize = 1;

/// Which series the app filed the books of each series in, which a person moving files is no part of.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SeriesMoves {
    destinations: BTreeMap<SeriesId, BTreeSet<SeriesId>>,
    found: BTreeMap<SeriesId, Found>,
    first_seen: BTreeSet<SeriesId>,
}

/// How a scan found a series when it first came to it, which nothing the scan files later changes.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Found {
    WithBooks,
    Empty(LeftBehind),
}

type MovesByFolder = Arc<Mutex<BTreeMap<Option<RootId>, SeriesMoves>>>;

/// Where the books of each series went in the scans of each folder since one last came to its end, since what was set on a series goes along only once all its books left it.
#[derive(Debug, Default)]
pub struct UnfinishedMoves(MovesByFolder);

/// Where the books of each series went in a scan so far, which each write adds to itself once the catalog took it in, so that nothing is missing when nobody waits for the write any more.
#[derive(Clone, Debug, Default)]
pub struct MovesSoFar {
    folders: MovesByFolder,
    folder: Option<RootId>,
}

/// The folders whose files name another series than the folder does, by the series each would have by its own name and the one its books are filed in.
pub(crate) type JoinedFolders = BTreeMap<(SeriesId, SeriesId), Vec<(RootId, PathBuf)>>;

impl SeriesMoves {
    /// Notes that books of one series are filed in another, or that a folder's own series gave way to it.
    pub(crate) fn note(&mut self, from: SeriesId, to: SeriesId) {
        if from != to {
            self.destinations.entry(from).or_default().insert(to);
        }
    }

    /// Notes that a series held a book when the scan came to it, unless the scan had come to it before.
    pub(crate) fn note_with_books(&mut self, series: SeriesId) {
        self.found.entry(series).or_insert(Found::WithBooks);
    }

    /// Notes that a series held no book when the scan came to it, unless the scan had come to it before.
    pub(crate) fn note_empty(&mut self, series: SeriesId, left: LeftBehind) {
        self.found.entry(series).or_insert(Found::Empty(left));
    }

    /// Notes that the library had no series by this id before the scan that moved its books on, so that nobody can have set anything on it.
    pub(crate) fn note_first_seen(&mut self, series: SeriesId) {
        self.first_seen.insert(series);
    }

    pub(crate) fn is_first_seen(&self, series: SeriesId) -> bool {
        self.first_seen.contains(&series)
    }

    /// Whether no book went from one series to another.
    pub(crate) fn is_empty(&self) -> bool {
        self.destinations.is_empty()
    }

    pub(crate) fn has_come_to(&self, series: SeriesId) -> bool {
        self.found.contains_key(&series)
    }

    pub(crate) fn held_books(&self, series: SeriesId) -> bool {
        self.found.get(&series) == Some(&Found::WithBooks)
    }

    /// Whether what was set on a series goes along to another, which it does not from a series that was empty into one with books of its own or one that refused it.
    pub(crate) fn takes_along(&self, from: SeriesId, to: SeriesId) -> bool {
        self.held_books(from)
            || (!self.held_books(to) && self.joined_before(from, to) != Some(Joined::Refused))
    }

    /// What a series whose books are filed in another now is to that one, none for an empty series kept apart only for now, whose own books may be back with its folder.
    pub(crate) fn joined(&self, from: SeriesId, to: SeriesId) -> Option<Joined> {
        if self.takes_along(from, to) {
            return Some(Joined::TookOver);
        }
        self.joined_before(from, to).or_else(|| {
            self.left_behind(from)
                .is_some_and(|left| left.was_emptied_while_linked)
                .then_some(Joined::Refused)
        })
    }

    fn joined_before(&self, from: SeriesId, to: SeriesId) -> Option<Joined> {
        self.left_behind(from)?.joined.get(&to).copied()
    }

    fn left_behind(&self, series: SeriesId) -> Option<&LeftBehind> {
        match self.found.get(&series)? {
            Found::Empty(left) => Some(left),
            Found::WithBooks => None,
        }
    }

    pub fn extend(&mut self, later: Self) {
        for (from, to) in later.destinations {
            self.destinations.entry(from).or_default().extend(to);
        }
        for (series, found) in later.found {
            self.found.entry(series).or_insert(found);
        }
        self.first_seen.extend(later.first_seen);
    }

    fn forget_series_of(&mut self, other: &Self) {
        for series in other.found.keys() {
            self.found.remove(series);
            self.destinations.remove(series);
        }
    }

    pub(crate) fn pairs(&self) -> impl Iterator<Item = (SeriesId, SeriesId)> + '_ {
        self.destinations
            .iter()
            .flat_map(|(from, to)| to.iter().map(|to| (*from, *to)))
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

impl UnfinishedMoves {
    /// What a scan of the folder goes on from and adds to.
    #[must_use]
    pub fn of(&self, folder: RootId) -> MovesSoFar {
        MovesSoFar {
            folders: Arc::clone(&self.0),
            folder: Some(folder),
        }
    }

    pub fn forget(&self, folder: RootId) {
        lock(&self.0).remove(&Some(folder));
    }
}

impl MovesSoFar {
    #[must_use]
    pub fn noted(&self) -> SeriesMoves {
        lock(&self.folders)
            .get(&self.folder)
            .cloned()
            .unwrap_or_default()
    }

    /// Adds what a write moved, and leaves the series it came to out of what the scans of other folders noted, as those may hold other books now.
    pub(crate) fn add(&self, moved: &SeriesMoves) {
        let mut folders = lock(&self.folders);
        for (folder, moves) in folders.iter_mut() {
            if *folder != self.folder {
                moves.forget_series_of(moved);
            }
        }
        folders
            .entry(self.folder)
            .or_default()
            .extend(moved.clone());
    }
}

fn lock(folders: &MovesByFolder) -> MutexGuard<'_, BTreeMap<Option<RootId>, SeriesMoves>> {
    folders.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn has_books(connection: &Connection, series: SeriesId) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(HAS_BOOKS)?
        .query_row([series.as_bytes()], |row| row.get(0))?)
}

/// Whether a series holds a book that has no file in any of the folders.
pub(crate) fn has_books_outside(
    connection: &Connection,
    series: SeriesId,
    folders: &[(RootId, PathBuf)],
) -> Result<bool, Error> {
    let mut statement = connection.prepare_cached(FILES_OF_SERIES)?;
    let mut files = statement.query([series.as_bytes()])?;
    let mut inside = BTreeSet::new();
    let mut outside = BTreeSet::new();
    while let Some(file) = files.next()? {
        let root = RootId(file.get("root_id")?);
        let location = native_path::stored_native_path(file, FILE_LOCATION_COLUMN)?;
        let is_inside = folders
            .iter()
            .any(|(of, folder)| *of == root && location.starts_with(folder));
        let books = if is_inside { &mut inside } else { &mut outside };
        books.insert(file.get::<_, Vec<u8>>("book_id")?);
    }
    Ok(!outside.is_subset(&inside))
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
) -> Result<JoinedFolders, Error> {
    let mut joined = JoinedFolders::new();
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
        let root = RootId(folder.get(ROOT_COLUMN)?);
        let Some(root_name) = root_names.get(&root) else {
            continue;
        };
        let location = native_path::stored_native_path(folder, LOCATION_COLUMN)?;
        let parts: Vec<_> = location.iter().map(OsStr::to_string_lossy).collect();
        let own = SeriesId::folder(root_name, &parts)?;
        if asked.contains(&own) && gave_way(connection, own)? {
            joined
                .entry((own, stored_id(folder, "id")?))
                .or_default()
                .push((root, location));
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
        earlier.note(series(1), series(2));
        let mut later = SeriesMoves::default();
        later.note(series(1), series(3));
        later.note(series(4), series(4));

        earlier.extend(later);

        assert_eq!(
            earlier.pairs().collect::<BTreeSet<_>>(),
            BTreeSet::from([(series(1), series(2)), (series(1), series(3))])
        );
    }

    #[test]
    fn takes_nothing_along_from_a_series_that_was_empty_into_one_that_was_not() {
        let mut moves = SeriesMoves::default();
        moves.note_empty(series(1), LeftBehind::default());
        moves.note_with_books(series(2));
        moves.note_empty(series(3), LeftBehind::default());
        let mut later = SeriesMoves::default();
        later.note_with_books(series(1));
        later.note_with_books(series(3));

        moves.extend(later);

        assert!(!moves.takes_along(series(1), series(2)));
        assert!(moves.takes_along(series(1), series(3)));
        assert!(moves.takes_along(series(2), series(1)));
        assert!(moves.takes_along(series(2), series(3)));
    }

    #[test]
    fn looks_for_the_books_of_a_series_through_its_book_index() {
        let scratch = ScratchLibrary::new("series-has-books-plan");

        let plans = [HAS_BOOKS, FILES_OF_SERIES].map(|sql| scratch.query_plan(sql));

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
