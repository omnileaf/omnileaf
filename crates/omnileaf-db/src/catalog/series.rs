use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{KeyError, SeriesId, SourceId, norm};
use rusqlite::{CachedStatement, Connection, OptionalExtension, Statement, Transaction};

use crate::{
    Error,
    catalog::{Sourced, ValueSource, folder_joins::FoundIn, native_path},
    title_key::TitleCollation,
};

macro_rules! insert_series {
    ($on_conflict:expr) => {
        concat!(
            "INSERT INTO series (
                id, source_id, natural_key, file_title, file_title_key, added_at_ms, title_source,
                year, year_source, title, title_key
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            $on_conflict
        )
    };
}

macro_rules! trust {
    ($source:expr) => {
        concat!("((", $source, " IS 'files') + (", $source, " IS NOT NULL))")
    };
}

macro_rules! title_is_better {
    () => {
        concat!(
            trust!("excluded.title_source"),
            " > ",
            trust!("series.title_source")
        )
    };
}

const EDITED_TITLE: &str = "SELECT title FROM series_edit WHERE series_id = ?1";
const ADD_SERIES: &str = insert_series!("");
const ADD_OR_RENAME_SERIES: &str = insert_series!(concat!(
    " ON CONFLICT (id) DO UPDATE SET
        file_title = excluded.file_title,
        file_title_key = excluded.file_title_key,
        title = coalesce(
            (SELECT edited.title FROM series_edit AS edited WHERE edited.series_id = series.id),
            excluded.file_title
        ),
        title_key = CASE WHEN EXISTS (
            SELECT 1 FROM series_edit AS edited
            WHERE edited.series_id = series.id AND edited.title IS NOT NULL
        ) THEN series.title_key ELSE excluded.file_title_key END,
        title_source = excluded.title_source
    WHERE ",
    title_is_better!(),
    " ON CONFLICT DO NOTHING"
));
const FOLDER_KEY_SEPARATOR: &str = "/";
const AFTER_FOLDER_KEY_SEPARATOR: &str = "0";
const AFTER_FOLDER_SUFFIX: &str = "\u{1}";
const NAMED_KEY_SEPARATOR: &str = "\n";
const SEPARATOR_WITHIN_A_FOLDER_NAME: &str = "\u{ff0f}";
const FOLDER_KEY_HOLDER: &str = "SELECT id FROM series WHERE source_id = ?1 AND natural_key = ?2";
const FOLDER_ID_TAKEN: &str = "SELECT EXISTS (SELECT 1 FROM series WHERE id = ?1)";
const FOLDER_NATURAL_KEY: &str = "SELECT natural_key FROM series WHERE id = ?1";
const FOLDER_ALIASES_IN_ROOT: &str = "SELECT series_folder.location
    FROM series_folder JOIN series ON series.local_id = series_folder.series_local_id
    WHERE series.id = ?1 AND series_folder.root_id = ?2";
const DISTINCT_FOLDER_SUFFIX: &str = "\0folder ";
const RESERVED_FOLDER_SUFFIX: &str = "\0series ";
const REPLACEMENT_FOLDER_SUFFIX: &str = "\0replacement ";
const RETIRE_FORMER_FOLDER_KEY: &str = "UPDATE series SET natural_key = ?2
    WHERE id = ?1 AND NOT EXISTS (
        SELECT 1 FROM series_folder WHERE series_local_id = series.local_id
    )";
const RESERVE_MISSING_FOLDER_KEY: &str = "UPDATE series SET natural_key = ?2 WHERE id = ?1";
const RETITLE_MOVED_FOLDER: &str = "UPDATE series
    SET natural_key = ?2, file_title = ?3, file_title_key = ?4, title_source = ?5,
        title = ?6, title_key = ?7
    WHERE id = ?1";

#[derive(Clone, Copy, PartialEq, Eq)]
enum FolderAliases {
    Absent,
    Missing,
    Observed,
}

pub(crate) struct SeriesAdder<'t> {
    transaction: &'t Transaction<'t>,
    add: CachedStatement<'t>,
}

#[derive(Clone, Debug)]
pub struct NewSeries {
    id: SeriesId,
    source: SourceId,
    pub(crate) natural_key: String,
    title: String,
    added_at_ms: i64,
    pub(crate) key: SeriesKey,
}

#[derive(Clone, Debug)]
pub(crate) enum SeriesKey {
    Local,
    Folder {
        location: PathBuf,
        title_source: ValueSource,
        year: Option<Sourced<u16>>,
    },
    Named,
}

#[derive(Clone, Debug)]
pub struct NamedSeries(NewSeries);

#[derive(Clone, Copy, Debug)]
pub struct SeriesFolder<'a> {
    pub linked_folder: &'a str,
    pub location: &'a Path,
}

#[derive(Clone, Debug)]
pub struct SeriesNaming {
    pub title: Sourced<String>,
    pub year: Option<Sourced<u16>>,
}

impl NewSeries {
    pub fn use_replacement_id(&mut self, id: SeriesId) {
        self.id = id;
        self.natural_key = format!("{}{REPLACEMENT_FOLDER_SUFFIX}{id}", self.natural_key);
    }

    pub fn local(folder_name: &str, added_at_ms: i64) -> Result<Self, KeyError> {
        Ok(Self {
            id: SeriesId::local(folder_name)?,
            source: SourceId::local(),
            natural_key: norm(folder_name),
            title: folder_name.to_owned(),
            added_at_ms,
            key: SeriesKey::Local,
        })
    }

    pub fn folder(
        folder: SeriesFolder<'_>,
        naming: SeriesNaming,
        added_at_ms: i64,
    ) -> Result<Self, KeyError> {
        let location: Vec<_> = folder.location.iter().map(OsStr::to_string_lossy).collect();
        Ok(Self {
            id: SeriesId::folder(folder.linked_folder, &location)?,
            source: SourceId::local(),
            natural_key: folder_key(folder.linked_folder, &location),
            title: naming.title.value,
            added_at_ms,
            key: SeriesKey::Folder {
                location: folder.location.to_path_buf(),
                title_source: naming.title.source,
                year: naming.year,
            },
        })
    }

    #[must_use]
    pub const fn id(&self) -> SeriesId {
        self.id
    }

    const fn title_source(&self) -> Option<ValueSource> {
        match self.key {
            SeriesKey::Local => None,
            SeriesKey::Folder { title_source, .. } => Some(title_source),
            SeriesKey::Named => Some(ValueSource::Files),
        }
    }

    pub(crate) const fn year(&self) -> Option<Sourced<u16>> {
        match self.key {
            SeriesKey::Folder { year, .. } => year,
            SeriesKey::Local | SeriesKey::Named => None,
        }
    }
}

impl NamedSeries {
    pub fn use_replacement_id(&mut self, id: SeriesId) {
        self.0.use_replacement_id(id);
    }

    pub(crate) fn is_replacement(&self) -> bool {
        self.0.natural_key.contains(REPLACEMENT_FOLDER_SUFFIX)
    }

    pub fn new(format_family: &str, title: &str, added_at_ms: i64) -> Result<Self, KeyError> {
        Ok(Self(NewSeries {
            id: SeriesId::named(format_family, title)?,
            source: SourceId::local(),
            natural_key: format!(
                "{}{NAMED_KEY_SEPARATOR}{}",
                norm(format_family),
                norm(title)
            ),
            title: title.to_owned(),
            added_at_ms,
            key: SeriesKey::Named,
        }))
    }

    #[must_use]
    pub const fn id(&self) -> SeriesId {
        self.0.id
    }

    pub(crate) const fn as_series(&self) -> &NewSeries {
        &self.0
    }
}

#[tracing::instrument(skip_all, fields(series = %series.id))]
pub fn add_series(transaction: &Transaction<'_>, series: &NewSeries) -> Result<(), Error> {
    let collation = TitleCollation::stored(transaction)?;
    let mut add = transaction.prepare_cached(ADD_SERIES)?;
    insert(transaction, &mut add, series, &collation)
}

impl<'t> SeriesAdder<'t> {
    pub(crate) fn new(transaction: &'t Transaction<'_>) -> Result<Self, Error> {
        Ok(Self {
            transaction,
            add: transaction.prepare_cached(ADD_OR_RENAME_SERIES)?,
        })
    }

    pub(crate) fn add_or_rename(
        &mut self,
        series: &NewSeries,
        collation: &TitleCollation,
    ) -> Result<(), Error> {
        insert(self.transaction, &mut self.add, series, collation)
    }

    /// The series of a folder, and whether the library had none by that id until now.
    pub(crate) fn add_folder(
        &mut self,
        found: &FoundIn<'_>,
        collation: &TitleCollation,
    ) -> Result<(SeriesId, bool), Error> {
        let series = found.series;
        let key_holder = self.folder_key_holder(series)?;
        let can_use_default = match key_holder {
            None => !self.folder_id_taken(series.id)?,
            Some(id) if id == series.id => {
                if self.folder_aliases(id, found)? == FolderAliases::Missing {
                    self.detach_missing_folder_key(id)?;
                    false
                } else {
                    true
                }
            }
            Some(_) => false,
        };
        if can_use_default {
            self.add_or_rename(series, collation)?;
            return Ok((series.id, key_holder.is_none()));
        }
        let mut distinct = series.clone();
        let base = series.id.to_string();
        let mut attempt = 0_u64;
        loop {
            let discriminator = format!("{DISTINCT_FOLDER_SUFFIX}{attempt}");
            distinct.id = SeriesId::folder(&base, &[&discriminator])?;
            distinct.natural_key = format!("{}{discriminator}", series.natural_key);
            let key_holder = self.folder_key_holder(&distinct)?;
            let can_use = match key_holder {
                None => !self.folder_id_taken(distinct.id)?,
                Some(id) if id == distinct.id => {
                    self.folder_aliases(id, found)? == FolderAliases::Observed
                }
                Some(_) => false,
            };
            if can_use {
                self.add_or_rename(&distinct, collation)?;
                return Ok((distinct.id, key_holder.is_none()));
            }
            attempt = attempt.saturating_add(1);
        }
    }

    fn folder_aliases(&self, id: SeriesId, found: &FoundIn<'_>) -> Result<FolderAliases, Error> {
        let mut statement = self.transaction.prepare_cached(FOLDER_ALIASES_IN_ROOT)?;
        let mut aliases = statement.query((id.as_bytes(), found.root.0))?;
        let mut presence = FolderAliases::Absent;
        while let Some(alias) = aliases.next()? {
            let listed = match found.observed {
                Some(observed) => observed.contains(&native_path::stored_native_path(alias, 0)?),
                None => true,
            };
            if listed {
                return Ok(FolderAliases::Observed);
            }
            presence = FolderAliases::Missing;
        }
        Ok(presence)
    }

    pub(crate) fn retitle_moved_folder(
        &self,
        kept: SeriesId,
        destination: &NewSeries,
        collation: &TitleCollation,
    ) -> Result<(), Error> {
        if let Some(former) = self
            .folder_key_holder(destination)?
            .filter(|id| *id != kept)
        {
            self.reserve_folder_id(former, &destination.natural_key)?;
        }
        let key = reserved_folder_key(&destination.natural_key, kept);
        let shown_title = edited_title(self.transaction, kept)?;
        let shown_title = shown_title.as_deref().unwrap_or(&destination.title);
        self.transaction
            .prepare_cached(RETITLE_MOVED_FOLDER)?
            .execute((
                kept.as_bytes(),
                key,
                &destination.title,
                collation.key(&destination.title),
                destination.title_source().map(ValueSource::as_stored),
                shown_title,
                collation.key(shown_title),
            ))?;
        Ok(())
    }

    pub(crate) fn can_join_named(&self, id: SeriesId, series: &NewSeries) -> Result<bool, Error> {
        let key: String = self
            .transaction
            .prepare_cached(FOLDER_NATURAL_KEY)?
            .query_row([id.as_bytes()], |row| row.get(0))?;
        Ok(key == series.natural_key
            || key.strip_prefix(&series.natural_key).is_some_and(|suffix| {
                suffix.starts_with(DISTINCT_FOLDER_SUFFIX)
                    || suffix.starts_with(REPLACEMENT_FOLDER_SUFFIX)
            }))
    }

    pub(crate) fn detach_missing_folder_key(&self, id: SeriesId) -> Result<(), Error> {
        let key: String = self
            .transaction
            .prepare_cached(FOLDER_NATURAL_KEY)?
            .query_row([id.as_bytes()], |row| row.get(0))?;
        if !key.contains(RESERVED_FOLDER_SUFFIX) && !key.contains(DISTINCT_FOLDER_SUFFIX) {
            self.transaction
                .prepare_cached(RESERVE_MISSING_FOLDER_KEY)?
                .execute((id.as_bytes(), reserved_folder_key(&key, id)))?;
        }
        Ok(())
    }

    fn reserve_folder_id(&self, id: SeriesId, key: &str) -> Result<(), Error> {
        self.transaction
            .prepare_cached(RETIRE_FORMER_FOLDER_KEY)?
            .execute((id.as_bytes(), reserved_folder_key(key, id)))?;
        Ok(())
    }

    pub(crate) fn folder_id_taken(&self, id: SeriesId) -> Result<bool, Error> {
        Ok(self
            .transaction
            .prepare_cached(FOLDER_ID_TAKEN)?
            .query_row([id.as_bytes()], |row| row.get(0))?)
    }

    fn folder_key_holder(&self, series: &NewSeries) -> Result<Option<SeriesId>, Error> {
        use crate::catalog::stored_id::stored_id;

        Ok(self
            .transaction
            .prepare_cached(FOLDER_KEY_HOLDER)?
            .query_row((series.source.as_bytes(), &series.natural_key), |row| {
                stored_id(row, "id")
            })
            .optional()?)
    }
}

/// Whether the key is that of a series kept through a rename of its folder, which leaves its id behind for the folder's old name.
pub(crate) fn is_key_of_a_moved_folder(key: &str) -> bool {
    key.contains(RESERVED_FOLDER_SUFFIX)
}

fn reserved_folder_key(key: &str, id: SeriesId) -> String {
    format!("{key}{RESERVED_FOLDER_SUFFIX}{id}")
}

fn insert(
    connection: &Connection,
    statement: &mut Statement<'_>,
    series: &NewSeries,
    collation: &TitleCollation,
) -> Result<(), Error> {
    let edited_title = edited_title(connection, series.id)?;
    let shown_title = edited_title.as_deref().unwrap_or(&series.title);
    statement.execute((
        series.id.as_bytes(),
        series.source.as_bytes(),
        &series.natural_key,
        &series.title,
        collation.key(&series.title),
        series.added_at_ms,
        series.title_source().map(ValueSource::as_stored),
        series.year().map(|year| year.value),
        series.year().map(|year| year.source.as_stored()),
        shown_title,
        collation.key(shown_title),
    ))?;
    Ok(())
}

fn edited_title(connection: &Connection, series: SeriesId) -> Result<Option<String>, Error> {
    Ok(connection
        .prepare_cached(EDITED_TITLE)?
        .query_row([series.as_bytes()], |row| row.get(0))
        .optional()?
        .flatten())
}

fn folder_key<P: AsRef<str>>(linked_folder: &str, location: &[P]) -> String {
    let location: Vec<_> = location
        .iter()
        .map(|folder| folder_key_part(folder.as_ref()))
        .collect();
    format!(
        "{}{FOLDER_KEY_SEPARATOR}{}",
        folder_key_part(linked_folder),
        location.join(FOLDER_KEY_SEPARATOR)
    )
}

/// The spans of keys, each up to but not including its end, that every series filed in `folder` or inside it has.
pub(crate) fn folder_series_keys(linked_folder: &str, folder: &Path) -> Vec<(String, String)> {
    let location: Vec<_> = folder.iter().map(OsStr::to_string_lossy).collect();
    let key = folder_key(linked_folder, &location);
    let inside = |folder: &str| {
        (
            format!("{folder}{FOLDER_KEY_SEPARATOR}"),
            format!("{folder}{AFTER_FOLDER_KEY_SEPARATOR}"),
        )
    };
    match key.strip_suffix(FOLDER_KEY_SEPARATOR) {
        Some(whole_folder) => vec![inside(whole_folder)],
        None => vec![
            (key.clone(), format!("{key}{AFTER_FOLDER_SUFFIX}")),
            inside(&key),
        ],
    }
}

fn folder_key_part(folder: &str) -> String {
    norm(folder).replace(FOLDER_KEY_SEPARATOR, SEPARATOR_WITHIN_A_FOLDER_NAME)
}

#[cfg(test)]
mod tests {
    use crate::scratch::ScratchLibrary;

    #[test]
    fn dates_a_series_through_the_indexes_of_its_books_and_folders() {
        let scratch = ScratchLibrary::new("date-series-plan");

        let plan = scratch
            .query_plan("SELECT year, year_source FROM series_year WHERE series_local_id = ?1");

        let books_in_series = [
            "CORRELATED SCALAR SUBQUERY 4",
            "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
            "SEARCH book_details USING PRIMARY KEY (book_id=?)",
        ];
        let folders_of_series = [
            "CORRELATED SCALAR SUBQUERY 5",
            "SEARCH series_folder USING INDEX series_folder_by_series (series_local_id=?)",
        ];
        assert_eq!(
            plan,
            [
                ["SEARCH series USING INTEGER PRIMARY KEY (rowid=?)"].as_slice(),
                &books_in_series,
                &folders_of_series,
                &books_in_series,
                &folders_of_series,
            ]
            .concat()
        );
    }

    #[test]
    fn names_a_series_through_the_reading_order_index_of_its_books() {
        let scratch = ScratchLibrary::new("name-series-plan");

        let plan = scratch.query_plan(
            "SELECT language, language_source FROM series_language WHERE series_local_id = ?1",
        );

        assert_eq!(
            plan,
            [
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book USING PRIMARY KEY (id=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 3",
                "SEARCH named USING INDEX book_by_series (series_local_id=?)",
                "SEARCH named_details USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "SEARCH book_details USING PRIMARY KEY (book_id=?) LEFT-JOIN",
            ]
        );
    }
}
