use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::BookId;
use rusqlite::{Connection, OptionalExtension, Params, Transaction};

use crate::{
    Error,
    catalog::{
        RootId, folder_joins::locations_inside, native_path, remove_books_without_files,
        root_files::delete_book_files_leaving_no_place,
    },
    store::erase_reading,
};

const FILES_IN_ROOT: &str = "SELECT location FROM book_file WHERE root_id = ?1";
const FILE_AT: &str = "SELECT location FROM book_file WHERE root_id = ?1 AND location = ?2";
const FILES_INSIDE: &str = "SELECT location FROM book_file
    WHERE root_id = ?1 AND location >= ?2 AND location < ?3";
const LOCAL_SERIES_OF_BOOK: &str = "SELECT series_local_id FROM book WHERE id = ?1";
const FORGET_SERIES_WITHOUT_BOOKS: &str = "DELETE FROM series WHERE local_id = ?1
    AND NOT EXISTS (SELECT 1 FROM book WHERE series_local_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM series_folder WHERE series_local_id = ?1)";

/// A folder of the app's own, by its path inside a library folder, which is empty when it holds the whole library folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OwnFolder {
    pub location: PathBuf,
    /// Whether only the app can have put anything there, so what was read of it is not the reader's to keep.
    pub is_private: bool,
}

/// Takes the files listed inside a folder of the app's own out of the library, and each book left without a file with them, giving how many books went.
#[tracing::instrument(skip_all, fields(%root, is_private = own.is_private))]
pub fn forget_own_files(
    transaction: &Transaction<'_>,
    root: RootId,
    own: &OwnFolder,
) -> Result<usize, Error> {
    let locations = files_in(transaction, root, &own.location)?;
    if locations.is_empty() {
        return Ok(0);
    }
    let removed = delete_book_files_leaving_no_place(transaction, root, &locations)?;
    let books: BTreeSet<BookId> = removed.into_iter().map(|file| file.book).collect();
    let mut forgotten = 0_usize;
    for book in books {
        let series = local_series_of(transaction, book)?;
        if remove_books_without_files(transaction, &[book])? == 0 {
            continue;
        }
        forgotten = forgotten.saturating_add(1);
        if own.is_private {
            erase_reading(transaction, book)?;
            if let Some(series) = series {
                transaction.execute(FORGET_SERIES_WITHOUT_BOOKS, [series])?;
            }
        }
    }
    Ok(forgotten)
}

fn files_in(connection: &Connection, root: RootId, folder: &Path) -> Result<Vec<PathBuf>, Error> {
    if folder.as_os_str().is_empty() {
        return locations(connection, FILES_IN_ROOT, [root.0]);
    }
    let (first_inside, past_inside) = locations_inside(folder);
    let mut files = locations(connection, FILE_AT, (root.0, native_path::to_bytes(folder)))?;
    files.extend(locations(
        connection,
        FILES_INSIDE,
        (root.0, first_inside, past_inside),
    )?);
    Ok(files)
}

fn locations(
    connection: &Connection,
    query: &str,
    asked: impl Params,
) -> Result<Vec<PathBuf>, Error> {
    Ok(connection
        .prepare_cached(query)?
        .query_map(asked, |row| native_path::stored_native_path(row, 0))?
        .collect::<Result<_, _>>()?)
}

fn local_series_of(connection: &Connection, book: BookId) -> Result<Option<i64>, Error> {
    Ok(connection
        .prepare_cached(LOCAL_SERIES_OF_BOOK)?
        .query_row([book.as_bytes()], |row| row.get(0))
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn finds_the_files_inside_a_folder_through_the_index_on_their_places() {
        let scratch = ScratchLibrary::new("own-files-plan");

        let plans = [FILE_AT, FILES_INSIDE].map(|query| scratch.query_plan(query));

        assert_eq!(
            plans.map(|plan| plan.join("\n")),
            [
                "SEARCH book_file USING COVERING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?)",
                "SEARCH book_file USING COVERING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location>? AND location<?)",
            ]
        );
    }
}
