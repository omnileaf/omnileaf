use std::{
    collections::{BTreeMap, BTreeSet},
    path::{MAIN_SEPARATOR_STR, Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{CachedStatement, Connection, OptionalExtension, Transaction};

use crate::{
    Error,
    catalog::{
        NamedSeries, NewSeries, RootId,
        earlier_series::{LeftBehind, left_behind},
        folder_groups::group_key,
        native_path,
        series::{SeriesAdder, SeriesKey},
        series_moves::{SeriesMoves, gave_way, has_books},
        series_of_book,
        stored_id::stored_id,
    },
    title_key::TitleCollation,
};

const ADD_FOLDER: &str = "INSERT INTO series_folder
         (root_id, location, series_local_id, group_location, year, group_key)
     SELECT ?1, ?2, local_id, ?4, ?5, ?6 FROM series WHERE id = ?3
     ON CONFLICT (root_id, location) DO UPDATE SET
         series_local_id = excluded.series_local_id,
         group_location = excluded.group_location,
         year = excluded.year,
         group_key = excluded.group_key,
         replacement_pending = 0
     WHERE series_folder.replacement_pending = 1";
const SERIES_OF_FOLDER: &str = "SELECT series.id, EXISTS (
         SELECT 1 FROM book WHERE book.series_local_id = series.local_id
     ) AS holds_books
     FROM series_folder JOIN series ON series.local_id = series_folder.series_local_id
     WHERE series_folder.root_id = ?1 AND series_folder.location = ?2
         AND (series_folder.replacement_pending = 0 OR ?3)";
const JOIN_FOLDERS: &str = "UPDATE series_folder SET series_local_id = joined.local_id
     FROM series AS joined, series AS left_behind
     WHERE joined.id = ?1 AND left_behind.id = ?2
         AND series_folder.series_local_id = left_behind.local_id";
const MOVE_SERIES_BOOKS: &str = "UPDATE book SET series_local_id = joined.local_id
     FROM series AS joined, series AS left_behind
     WHERE joined.id = ?1 AND left_behind.id = ?2 AND book.series_local_id = left_behind.local_id";
const LEFT_SERIES: &str = "SELECT former.id
    FROM book JOIN series AS former ON former.local_id = book.series_local_id
    WHERE book.id = ?1 AND former.id != ?2";
const FOLDERS_OF_SERIES: &str = "SELECT folder.location, folder.root_id
    FROM series_folder AS folder JOIN series ON series.local_id = folder.series_local_id
    WHERE series.id = ?1";
const JOIN_REPLACEMENT_FOLDER: &str = "UPDATE series_folder
    SET series_local_id = (SELECT local_id FROM series WHERE id = ?1)
    WHERE root_id = ?2 AND location = ?3";
const MOVE_REPLACEMENT_FOLDER_BOOKS: &str = "UPDATE book SET series_local_id = joined.local_id
    FROM series AS joined, series AS left_behind
    WHERE joined.id = ?1 AND left_behind.id = ?2 AND book.series_local_id = left_behind.local_id
      AND EXISTS (SELECT 1 FROM book_file AS file WHERE file.book_id = book.id
          AND file.root_id = ?3 AND (file.location = ?4 OR (file.location >= ?5 AND file.location < ?6)))
      AND NOT EXISTS (SELECT 1 FROM book_file AS file WHERE file.book_id = book.id
          AND file.rename_eligible = 1 AND NOT (file.root_id = ?3
              AND (file.location = ?4 OR (file.location >= ?5 AND file.location < ?6))))";

const FORGET_EMPTIED_FOLDER: &str = "DELETE FROM series_folder
     WHERE root_id = ?1 AND location = ?2
         AND replacement_pending = 0
         AND NOT EXISTS (SELECT 1 FROM book_file WHERE root_id = ?1 AND location = ?2)
         AND NOT EXISTS (
             SELECT 1 FROM book_file WHERE root_id = ?1 AND location >= ?3 AND location < ?4
         )
     RETURNING series_local_id";

pub(crate) struct FolderJoins<'t> {
    transaction: &'t Transaction<'t>,
    add: CachedStatement<'t>,
    series_of_folder: CachedStatement<'t>,
    join: CachedStatement<'t>,
    move_books: CachedStatement<'t>,
    pub(crate) moves: SeriesMoves,
}

pub(crate) struct FoundIn<'a> {
    pub(crate) root: RootId,
    pub(crate) series: &'a NewSeries,
    pub(crate) named_series: Option<&'a NamedSeries>,
    pub(crate) observed: Option<&'a BTreeSet<PathBuf>>,
    pub(crate) restoring: bool,
    pub(crate) scope_named_joins: bool,
}

impl<'t> FolderJoins<'t> {
    pub(crate) fn new(transaction: &'t Transaction<'_>) -> Result<Self, Error> {
        Ok(Self {
            transaction,
            add: transaction.prepare_cached(ADD_FOLDER)?,
            series_of_folder: transaction.prepare_cached(SERIES_OF_FOLDER)?,
            join: transaction.prepare_cached(JOIN_FOLDERS)?,
            move_books: transaction.prepare_cached(MOVE_SERIES_BOOKS)?,
            moves: SeriesMoves::default(),
        })
    }

    pub(crate) fn series_to_file_in(
        &mut self,
        found: &FoundIn<'_>,
        series: &mut SeriesAdder<'_>,
        collation: &TitleCollation,
    ) -> Result<SeriesId, Error> {
        let own = found.series.id();
        let (location, year) = match &found.series.key {
            SeriesKey::Folder { location, year, .. } => (location, year.map(|year| year.value)),
            SeriesKey::Local | SeriesKey::Named => {
                series.add_or_rename(found.series, collation)?;
                return Ok(own);
            }
        };
        let (filed_in, can_join, is_new) = if let Some((id, holds_books)) =
            self.series_at_during_replacement(found.root, location, found.restoring)?
        {
            self.note_found(id, holds_books)?;
            if id == own {
                series.add_or_rename(found.series, collation)?;
            }
            (
                id,
                found.named_series.is_some() && series.can_join_named(id, found.series)?,
                false,
            )
        } else {
            if let Some(named) = found
                .named_series
                .filter(|named| found.scope_named_joins || named.is_replacement())
            {
                self.come_to(own)?;
                self.come_to(named.id())?;
                series.add_or_rename(named.as_series(), collation)?;
                self.add_at(found.root, location, named.id(), year, collation)?;
                if gave_way(self.transaction, own)? {
                    self.moves.note(own, named.id());
                    if !series.folder_id_taken(own)? {
                        self.moves.note_first_seen(own);
                    }
                }
                return Ok(named.id());
            }
            let (id, is_new) = series.add_folder(found, collation)?;
            if is_new {
                self.moves.note_empty(id, LeftBehind::default());
            } else {
                self.come_to(id)?;
            }
            self.add_at(found.root, location, id, year, collation)?;
            (id, true, is_new)
        };
        Ok(match found.named_series {
            Some(named) if can_join => {
                self.come_to(named.id())?;
                series.add_or_rename(named.as_series(), collation)?;
                let has_moved = if found.scope_named_joins || named.is_replacement() {
                    self.join_replacement_folder(found.root, location, filed_in, named.id())? > 0
                        || !has_books(self.transaction, filed_in)?
                } else {
                    self.join
                        .execute((named.id().as_bytes(), filed_in.as_bytes()))?;
                    self.move_books
                        .execute((named.id().as_bytes(), filed_in.as_bytes()))?;
                    true
                };
                if has_moved {
                    self.moves.note(filed_in, named.id());
                    if is_new {
                        self.moves.note_first_seen(filed_in);
                    }
                }
                named.id()
            }
            Some(_) | None => filed_in,
        })
    }

    /// Notes whether a series holds a book, which an ordinary scan learns from statements it runs anyway.
    fn come_to(&mut self, series: SeriesId) -> Result<(), Error> {
        if !self.moves.has_come_to(series) {
            self.note_found(series, has_books(self.transaction, series)?)?;
        }
        Ok(())
    }

    fn note_found(&mut self, series: SeriesId, holds_books: bool) -> Result<(), Error> {
        if holds_books {
            self.moves.note_with_books(series);
        } else if !self.moves.has_come_to(series) {
            self.moves
                .note_empty(series, left_behind(self.transaction, series)?);
        }
        Ok(())
    }

    fn join_replacement_folder(
        &self,
        root: RootId,
        location: &Path,
        from: SeriesId,
        to: SeriesId,
    ) -> Result<usize, Error> {
        let (first, past) = locations_inside(location);
        let location = native_path::to_bytes(location);
        self.transaction
            .prepare_cached(JOIN_REPLACEMENT_FOLDER)?
            .execute((to.as_bytes(), root.0, &location))?;
        Ok(self
            .transaction
            .prepare_cached(MOVE_REPLACEMENT_FOLDER_BOOKS)?
            .execute((
                to.as_bytes(),
                from.as_bytes(),
                root.0,
                location,
                first,
                past,
            ))?)
    }

    /// The series a book leaves for the one its file names because the folder it was filed in is gone, as when a folder is renamed and tagged at once.
    pub(crate) fn left_with_its_folder(
        &self,
        found: &FoundIn<'_>,
        book: BookId,
        filed_in: SeriesId,
    ) -> Result<Option<SeriesId>, Error> {
        let Some(observed) = found.observed else {
            return Ok(None);
        };
        if found
            .named_series
            .is_none_or(|named| named.id() != filed_in)
        {
            return Ok(None);
        }
        let left = self
            .transaction
            .prepare_cached(LEFT_SERIES)?
            .query_row((book.as_bytes(), filed_in.as_bytes()), |row| {
                stored_id(row, "id")
            })
            .optional()?;
        Ok(match left {
            Some(left) if self.are_folders_gone(left, found.root, observed)? => Some(left),
            Some(_) | None => None,
        })
    }

    fn are_folders_gone(
        &self,
        series: SeriesId,
        root: RootId,
        observed: &BTreeSet<PathBuf>,
    ) -> Result<bool, Error> {
        let mut statement = self.transaction.prepare_cached(FOLDERS_OF_SERIES)?;
        let mut folders = statement.query([series.as_bytes()])?;
        let mut are_gone = false;
        while let Some(folder) = folders.next()? {
            let is_gone = folder.get::<_, i64>("root_id")? == root.0
                && !observed.contains(&native_path::stored_native_path(folder, 0)?);
            if !is_gone {
                return Ok(false);
            }
            are_gone = true;
        }
        Ok(are_gone)
    }

    /// Notes that a book left a series, unless a copy elsewhere kept it there.
    pub(crate) fn note_left(
        &mut self,
        left: SeriesId,
        book: BookId,
        filed_in: SeriesId,
    ) -> Result<(), Error> {
        if series_of_book(self.transaction, book)? == Some(filed_in) {
            self.moves.note_with_books(left);
            self.moves.note(left, filed_in);
        }
        Ok(())
    }

    pub(crate) fn series_at(
        &mut self,
        root: RootId,
        location: &Path,
    ) -> Result<Option<SeriesId>, Error> {
        let found = self.series_at_during_replacement(root, location, false)?;
        Ok(found.map(|(series, _)| series))
    }

    fn series_at_during_replacement(
        &mut self,
        root: RootId,
        location: &Path,
        restoring: bool,
    ) -> Result<Option<(SeriesId, bool)>, Error> {
        Ok(self
            .series_of_folder
            .query_row(
                (root.0, native_path::to_bytes(location), restoring),
                |row| Ok((stored_id(row, "id")?, row.get("holds_books")?)),
            )
            .optional()?)
    }

    pub(crate) fn add_at(
        &mut self,
        root: RootId,
        location: &Path,
        series: SeriesId,
        year: Option<u16>,
        collation: &TitleCollation,
    ) -> Result<(), Error> {
        let group = location.parent().unwrap_or_else(|| Path::new(""));
        self.add.execute((
            root.0,
            native_path::to_bytes(location),
            series.as_bytes(),
            native_path::to_bytes(group),
            year,
            group_key(collation, group),
        ))?;
        Ok(())
    }
}

/// Forgets each folder of the files removed that holds no other, and tells which series they were filed in.
pub(crate) fn forget_emptied_folders(
    connection: &Connection,
    root: RootId,
    removed: &[PathBuf],
) -> Result<BTreeSet<i64>, Error> {
    let folders: BTreeSet<&Path> = removed.iter().flat_map(|file| file.ancestors()).collect();
    let mut forget = connection.prepare(FORGET_EMPTIED_FOLDER)?;
    let mut series = BTreeSet::new();
    for folder in folders {
        let (first_inside, past_inside) = locations_inside(folder);
        let forgotten: Option<i64> = forget
            .query_row(
                (
                    root.0,
                    native_path::to_bytes(folder),
                    first_inside,
                    past_inside,
                ),
                |row| row.get(0),
            )
            .optional()?;
        series.extend(forgotten);
    }
    Ok(series)
}

#[derive(Default)]
pub struct ReplacementFolderAliases {
    pub pending: BTreeMap<PathBuf, SeriesId>,
    pub verified: BTreeSet<PathBuf>,
}

pub fn replacement_folder_aliases(
    connection: &Connection,
    root: RootId,
) -> Result<ReplacementFolderAliases, Error> {
    let mut statement = connection.prepare_cached(
        "SELECT folder.location, folder.replacement_pending, series.id
         FROM series_folder AS folder JOIN series ON series.local_id = folder.series_local_id
         WHERE folder.root_id = ?1",
    )?;
    let mut rows = statement.query([root.0])?;
    let mut aliases = ReplacementFolderAliases::default();
    while let Some(row) = rows.next()? {
        let location = native_path::stored_native_path(row, 0)?;
        if row.get::<_, bool>(1)? {
            aliases.pending.insert(location, stored_id(row, "id")?);
        } else {
            aliases.verified.insert(location);
        }
    }
    Ok(aliases)
}

pub fn resolve_replacement_folders(
    transaction: &Transaction<'_>,
    root: RootId,
    verified: &[PathBuf],
    retired: &[PathBuf],
    files: &[PathBuf],
) -> Result<(), Error> {
    let mut verify = transaction.prepare_cached(
        "UPDATE series_folder SET replacement_pending = 0
         WHERE root_id = ?1 AND location = ?2 AND replacement_pending = 1",
    )?;
    let mut retire = transaction.prepare_cached(
        "DELETE FROM series_folder WHERE root_id = ?1 AND location = ?2 AND replacement_pending = 1",
    )?;
    for path in verified {
        verify.execute((root.0, native_path::to_bytes(path)))?;
    }
    for path in retired {
        retire.execute((root.0, native_path::to_bytes(path)))?;
    }
    let mut trust = transaction.prepare_cached(
        "UPDATE book_file SET rename_eligible = 1, rev = rev + 1
         WHERE root_id = ?1 AND location = ?2 AND rename_eligible = 0",
    )?;
    for path in files {
        trust.execute((root.0, native_path::to_bytes(path)))?;
    }
    Ok(())
}

pub(crate) fn locations_inside(folder: &Path) -> (Vec<u8>, Vec<u8>) {
    let mut first_inside = native_path::to_bytes(folder);
    first_inside.extend(native_path::to_bytes(Path::new(MAIN_SEPARATOR_STR)));
    let mut past_inside = first_inside.clone();
    if let Some(last) = past_inside.last_mut() {
        *last = last.saturating_add(1);
    }
    (first_inside, past_inside)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn adds_a_folder_finding_its_series_by_id() {
        let scratch = ScratchLibrary::new("add-series-folder-plan");

        let plan = scratch.query_plan(ADD_FOLDER);

        assert_eq!(
            plan,
            ["SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)"]
        );
    }

    #[test]
    fn forgets_an_emptied_folder_through_the_file_location_index() {
        let scratch = ScratchLibrary::new("forget-series-folder-plan");

        let plan = scratch.query_plan(FORGET_EMPTIED_FOLDER);

        assert_eq!(
            plan,
            [
                "SEARCH series_folder USING INDEX sqlite_autoindex_series_folder_1 (root_id=? AND location=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH book_file USING COVERING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?)",
                "SCALAR SUBQUERY 2",
                "SEARCH book_file USING COVERING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location>? AND location<?)",
            ]
        );
    }

    #[test]
    fn finds_the_series_of_a_folder_by_their_keys() {
        let scratch = ScratchLibrary::new("series-of-folder-plan");

        let plan = scratch.query_plan(SERIES_OF_FOLDER);

        assert_eq!(
            plan,
            [
                "SEARCH series_folder USING INDEX sqlite_autoindex_series_folder_1 (root_id=? AND location=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "CORRELATED SCALAR SUBQUERY 1",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
            ]
        );
    }

    #[test]
    fn joins_the_folders_of_a_series_through_their_series_index() {
        let scratch = ScratchLibrary::new("join-series-folders-plan");

        let plan = scratch.query_plan(JOIN_FOLDERS);

        assert_eq!(
            plan,
            [
                "SEARCH joined USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH left_behind USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH series_folder USING COVERING INDEX series_folder_by_series (series_local_id=?)",
            ]
        );
    }

    #[test]
    fn moves_the_books_of_a_series_through_its_book_index() {
        let scratch = ScratchLibrary::new("move-series-books-plan");

        let plan = scratch.query_plan(MOVE_SERIES_BOOKS);

        assert_eq!(
            plan,
            [
                "SEARCH joined USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH left_behind USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
            ]
        );
    }
}
