use std::{
    collections::BTreeSet,
    path::{MAIN_SEPARATOR_STR, Path, PathBuf},
};

use omnileaf_sync_proto::SeriesId;
use rusqlite::{Connection, OptionalExtension, Statement, Transaction};

use crate::{
    Error,
    catalog::{
        NamedSeries, NewSeries, RootId,
        folder_groups::group_key,
        native_path,
        series::{SeriesAdder, SeriesKey},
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
const SERIES_OF_FOLDER: &str = "SELECT series.id
     FROM series_folder JOIN series ON series.local_id = series_folder.series_local_id
     WHERE series_folder.root_id = ?1 AND series_folder.location = ?2
         AND series_folder.replacement_pending = 0";
const JOIN_FOLDERS: &str = "UPDATE series_folder SET series_local_id = joined.local_id
     FROM series AS joined, series AS left_behind
     WHERE joined.id = ?1 AND left_behind.id = ?2
         AND series_folder.series_local_id = left_behind.local_id";
const MOVE_SERIES_BOOKS: &str = "UPDATE book SET series_local_id = joined.local_id
     FROM series AS joined, series AS left_behind
     WHERE joined.id = ?1 AND left_behind.id = ?2 AND book.series_local_id = left_behind.local_id";

const FORGET_EMPTIED_FOLDER: &str = "DELETE FROM series_folder
     WHERE root_id = ?1 AND location = ?2
         AND NOT EXISTS (SELECT 1 FROM book_file WHERE root_id = ?1 AND location = ?2)
         AND NOT EXISTS (
             SELECT 1 FROM book_file WHERE root_id = ?1 AND location >= ?3 AND location < ?4
         )";

pub(crate) struct FolderJoins<'t> {
    add: Statement<'t>,
    series_of_folder: Statement<'t>,
    join: Statement<'t>,
    move_books: Statement<'t>,
}

pub(crate) struct FoundIn<'a> {
    pub(crate) root: RootId,
    pub(crate) series: &'a NewSeries,
    pub(crate) named_series: Option<&'a NamedSeries>,
    pub(crate) observed: Option<&'a BTreeSet<PathBuf>>,
}

impl<'t> FolderJoins<'t> {
    pub(crate) fn new(transaction: &'t Transaction<'_>) -> Result<Self, Error> {
        Ok(Self {
            add: transaction.prepare(ADD_FOLDER)?,
            series_of_folder: transaction.prepare(SERIES_OF_FOLDER)?,
            join: transaction.prepare(JOIN_FOLDERS)?,
            move_books: transaction.prepare(MOVE_SERIES_BOOKS)?,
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
        let (filed_in, can_join) = if let Some(id) = self.series_at(found.root, location)? {
            if id == own {
                series.add_or_rename(found.series, collation)?;
            }
            (
                id,
                found.named_series.is_some() && series.can_join_named(id, found.series)?,
            )
        } else {
            let id = series.add_folder(found, collation)?;
            self.add_at(found.root, location, id, year, collation)?;
            (id, true)
        };
        Ok(match found.named_series {
            Some(named) if can_join => {
                series.add_or_rename(named.as_series(), collation)?;
                self.join
                    .execute((named.id().as_bytes(), filed_in.as_bytes()))?;
                self.move_books
                    .execute((named.id().as_bytes(), filed_in.as_bytes()))?;
                named.id()
            }
            Some(_) | None => filed_in,
        })
    }

    pub(crate) fn series_at(
        &mut self,
        root: RootId,
        location: &Path,
    ) -> Result<Option<SeriesId>, Error> {
        Ok(self
            .series_of_folder
            .query_row((root.0, native_path::to_bytes(location)), |row| {
                stored_id(row, "id")
            })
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

pub(crate) fn forget_emptied_folders(
    connection: &Connection,
    root: RootId,
    removed: &[PathBuf],
) -> Result<(), Error> {
    let folders: BTreeSet<&Path> = removed.iter().flat_map(|file| file.ancestors()).collect();
    let mut forget = connection.prepare(FORGET_EMPTIED_FOLDER)?;
    for folder in folders {
        let (first_inside, past_inside) = locations_inside(folder);
        forget.execute((
            root.0,
            native_path::to_bytes(folder),
            first_inside,
            past_inside,
        ))?;
    }
    Ok(())
}

#[derive(Default)]
pub struct ReplacementFolderAliases {
    pub pending: BTreeSet<PathBuf>,
    pub verified: BTreeSet<PathBuf>,
}

pub fn replacement_folder_aliases(
    connection: &Connection,
    root: RootId,
) -> Result<ReplacementFolderAliases, Error> {
    let mut statement = connection.prepare_cached(
        "SELECT location, replacement_pending FROM series_folder WHERE root_id = ?1",
    )?;
    let mut rows = statement.query([root.0])?;
    let mut aliases = ReplacementFolderAliases::default();
    while let Some(row) = rows.next()? {
        let location = native_path::stored_native_path(row, 0)?;
        if row.get::<_, bool>(1)? {
            aliases.pending.insert(location);
        } else {
            aliases.verified.insert(location);
        }
    }
    Ok(aliases)
}

pub(crate) fn verify_replacement_folders(
    transaction: &Transaction<'_>,
    folders: &[(RootId, PathBuf)],
) -> Result<(), Error> {
    if folders.is_empty() {
        return Ok(());
    }
    let mut statement = transaction.prepare_cached(
        "UPDATE series_folder SET replacement_pending = 0
         WHERE root_id = ?1 AND location = ?2 AND replacement_pending = 1",
    )?;
    for (root, location) in folders {
        statement.execute((root.0, native_path::to_bytes(location)))?;
    }
    Ok(())
}

fn locations_inside(folder: &Path) -> (Vec<u8>, Vec<u8>) {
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
