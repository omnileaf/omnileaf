use std::{fmt, path::PathBuf, str::FromStr};

use omnileaf_sync_proto::{BookId, PictureName};
use rusqlite::{Connection, OptionalExtension, Row};

use crate::{
    Error,
    catalog::{
        native_path,
        root::{RootId, RootLocator, stored_locator},
        stored_id::stored_id,
    },
    store::series_cover::stored_picture_name,
};

const FILE_OF_COVER: &str =
    "SELECT library_root.locator_kind, library_root.location, library_root.bookmark,
        library_root.tree_name, library_root.tree_place, book_file.location, book_file.rename_eligible
    FROM book_file JOIN library_root ON library_root.id = book_file.root_id
    WHERE book_file.id = ?1 AND book_file.book_id = ?2 AND book_file.rev = ?3";
const ROOT_LOCATOR_KIND_COLUMN: usize = 0;
const FILE_LOCATION_COLUMN: usize = 5;

/// Joins `series` to its cover's file as `cover`: the first file of its first book in title order that has one.
macro_rules! join_series_cover {
    () => {
        "LEFT JOIN book_file AS cover ON cover.id = series.cover_file_id"
    };
}

pub(crate) use join_series_cover;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct BookFileId(pub(crate) i64);

pub fn book_file_root(connection: &Connection, file: BookFileId) -> Result<Option<RootId>, Error> {
    let root = connection
        .prepare_cached("SELECT root_id FROM book_file WHERE id = ?1")?
        .query_row([file.0], |row| row.get(0))
        .optional()?;
    Ok(root.map(RootId))
}

impl BookFileId {
    /// Stands for a file the catalog doesn't keep, since its rows count from 1.
    pub const UNSTORED: Self = Self(0);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Cover {
    pub book: BookId,
    pub file: BookFileId,
    pub rev: u32,
}

/// What a series is shown by: the picture chosen for it, or else the cover of its own files.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SeriesCover {
    Chosen(PictureName),
    Of(Cover),
}

pub struct CoverLocation {
    pub root: RootLocator,
    pub path: PathBuf,
    pub verified: bool,
}

#[tracing::instrument(skip_all, fields(book = %cover.book, file = %cover.file, rev = cover.rev))]
pub fn cover_file(
    connection: &Connection,
    cover: &Cover,
) -> Result<Option<(RootLocator, PathBuf)>, Error> {
    Ok(cover_location(connection, cover)?
        .filter(|location| location.verified)
        .map(|location| (location.root, location.path)))
}

pub fn cover_location(
    connection: &Connection,
    cover: &Cover,
) -> Result<Option<CoverLocation>, Error> {
    Ok(connection
        .prepare(FILE_OF_COVER)?
        .query_row((cover.file.0, cover.book.as_bytes(), cover.rev), |row| {
            Ok(CoverLocation {
                root: stored_locator(row, ROOT_LOCATOR_KIND_COLUMN)?,
                path: native_path::stored_native_path(row, FILE_LOCATION_COLUMN)?,
                verified: row.get("rename_eligible")?,
            })
        })
        .optional()?)
}

pub(crate) fn stored_cover(row: &Row<'_>) -> rusqlite::Result<Option<Cover>> {
    let Some(file) = row.get::<_, Option<i64>>("cover_file")? else {
        return Ok(None);
    };
    Ok(Some(Cover {
        book: stored_id(row, "cover_book")?,
        file: BookFileId(file),
        rev: row.get("cover_rev")?,
    }))
}

pub(crate) fn stored_series_cover(row: &Row<'_>) -> rusqlite::Result<Option<SeriesCover>> {
    match stored_picture_name(row, "chosen_cover")? {
        Some(picture) => Ok(Some(SeriesCover::Chosen(picture))),
        None => Ok(stored_cover(row)?.map(SeriesCover::Of)),
    }
}

impl fmt::Display for BookFileId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl FromStr for BookFileId {
    type Err = Error;

    fn from_str(text: &str) -> Result<Self, Error> {
        text.parse()
            .map(Self)
            .map_err(|_| Error::MalformedBookFileId)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn finds_a_cover_s_file_and_its_folder_by_their_keys() {
        let scratch = ScratchLibrary::new("cover-file-plan");

        let plan = scratch.query_plan(FILE_OF_COVER);

        assert_eq!(
            plan,
            [
                "SEARCH book_file USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }
}
