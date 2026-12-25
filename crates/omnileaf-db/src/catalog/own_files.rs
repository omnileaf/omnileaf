use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SourceId};
use rusqlite::{Connection, OptionalExtension, Params, Transaction};

use crate::{
    Error,
    catalog::{
        LibraryRoot, RootId, folder_joins::locations_inside, native_path,
        remove_books_without_files, root_files::delete_book_files_leaving_no_place,
        root_names::shown_root_name, series::folder_series_keys, stored_id::stored_id,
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
const SERIES_LEFT_WITHOUT_A_FOLDER: &str = "SELECT local_id FROM series
    WHERE source_id = ?1 AND natural_key >= ?2 AND natural_key < ?3
        AND NOT EXISTS (SELECT 1 FROM series_folder WHERE series_local_id = local_id)";
const BOOKS_OF_LOCAL_SERIES: &str = "SELECT id FROM book WHERE series_local_id = ?1";
const FILES_OF_BOOK: &str =
    "SELECT root_id, location FROM book_file WHERE book_id = ?1 ORDER BY id";
const SERIES_AT: &str =
    "SELECT series_local_id FROM series_folder WHERE root_id = ?1 AND location = ?2";
const REFILE_BOOK: &str = "UPDATE book SET series_local_id = ?2 WHERE id = ?1";
const READ_BOOK_AGAIN: &str = "UPDATE book_details SET reader_version = 0 WHERE book_id = ?1";

/// Takes the files listed inside `folder`, where only the app can have put anything, out of the library with each book left without a file and all that was read of it, giving how many books went; an empty `folder` stands for the whole library folder.
#[tracing::instrument(skip_all, fields(root = %root.id))]
pub fn forget_own_files(
    transaction: &Transaction<'_>,
    root: &LibraryRoot,
    folder: &Path,
) -> Result<usize, Error> {
    let locations = files_in(transaction, root.id, folder)?;
    let removed = delete_book_files_leaving_no_place(transaction, root.id, &locations)?;
    let books: BTreeSet<BookId> = removed.files.into_iter().map(|file| file.book).collect();
    let mut forgotten = 0_usize;
    for book in books {
        let series = local_series_of(transaction, book)?;
        if remove_books_without_files(transaction, &[book])? == 0 {
            continue;
        }
        forgotten = forgotten.saturating_add(1);
        erase_reading(transaction, book)?;
        if let Some(series) = series {
            transaction.execute(FORGET_SERIES_WITHOUT_BOOKS, [series])?;
        }
    }
    refile_books_kept(transaction, &shown_root_name(&root.locator), folder)?;
    Ok(forgotten)
}

/// Files each book still in a series named for `folder`, which another copy of it keeps in the library, where that copy is, and has the next rescan read its title there.
fn refile_books_kept(
    transaction: &Transaction<'_>,
    root_name: &str,
    folder: &Path,
) -> Result<(), Error> {
    for series in series_left_in(transaction, root_name, folder)? {
        let books = transaction
            .prepare_cached(BOOKS_OF_LOCAL_SERIES)?
            .query_map([series], |row| stored_id::<BookId>(row, "id"))?
            .collect::<Result<Vec<_>, _>>()?;
        for book in books {
            if let Some(series) = series_of_its_files(transaction, book)? {
                transaction.execute(REFILE_BOOK, (book.as_bytes(), series))?;
            }
            transaction.execute(READ_BOOK_AGAIN, [book.as_bytes()])?;
        }
        transaction.execute(FORGET_SERIES_WITHOUT_BOOKS, [series])?;
    }
    Ok(())
}

fn series_left_in(
    connection: &Connection,
    root_name: &str,
    folder: &Path,
) -> Result<Vec<i64>, Error> {
    let mut statement = connection.prepare_cached(SERIES_LEFT_WITHOUT_A_FOLDER)?;
    let mut series = Vec::new();
    for (first, past) in folder_series_keys(root_name, folder) {
        let found = statement.query_map((SourceId::local().as_bytes(), first, past), |row| {
            row.get(0)
        })?;
        for local_id in found {
            series.push(local_id?);
        }
    }
    Ok(series)
}

fn series_of_its_files(connection: &Connection, book: BookId) -> Result<Option<i64>, Error> {
    let files = connection
        .prepare_cached(FILES_OF_BOOK)?
        .query_map([book.as_bytes()], |row| {
            Ok((row.get(0)?, native_path::stored_native_path(row, 1)?))
        })?
        .collect::<Result<Vec<(i64, PathBuf)>, _>>()?;
    let mut series_at = connection.prepare_cached(SERIES_AT)?;
    for (root, location) in &files {
        for folder in location.ancestors() {
            let series = series_at
                .query_row((root, native_path::to_bytes(folder)), |row| row.get(0))
                .optional()?;
            if series.is_some() {
                return Ok(series);
            }
        }
    }
    Ok(None)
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
    fn finds_what_is_inside_a_folder_and_where_its_books_go_through_their_indexes() {
        let scratch = ScratchLibrary::new("own-files-plan");

        let scans: Vec<String> = [
            FILE_AT,
            FILES_INSIDE,
            SERIES_LEFT_WITHOUT_A_FOLDER,
            BOOKS_OF_LOCAL_SERIES,
            FILES_OF_BOOK,
            SERIES_AT,
        ]
        .into_iter()
        .flat_map(|query| scratch.query_plan(query))
        .filter(|step| step.starts_with("SCAN"))
        .collect();

        assert_eq!(scans, Vec::<String>::new());
    }
}
