use std::collections::HashSet;

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{
        gathered_ids::series_ids_in,
        root::{LibraryRoot, stored_root, stored_root_columns},
        series_page::SeriesSummary,
    },
};

const SOME_FOLDER_IS_MISSING: &str =
    "SELECT EXISTS (SELECT 1 FROM library_root WHERE unavailable_since_ms IS NOT NULL)";

macro_rules! is_every_file_in_a_missing_folder {
    () => {
        "count(*) > 0 AND count(library_root.unavailable_since_ms) = count(*)"
    };
}

macro_rules! join_file_folder {
    () => {
        " JOIN library_root ON library_root.id = book_file.root_id"
    };
}

macro_rules! is_book_not_connected {
    ($book:literal) => {
        concat!(
            "SELECT ",
            is_every_file_in_a_missing_folder!(),
            " FROM book_file",
            join_file_folder!(),
            " WHERE book_file.book_id = ",
            $book
        )
    };
}

const IS_NOT_CONNECTED: &str = concat!(
    "SELECT ",
    is_every_file_in_a_missing_folder!(),
    " FROM series
    JOIN book ON book.series_local_id = series.local_id
    JOIN book_file ON book_file.book_id = book.id",
    join_file_folder!(),
    " WHERE series.id = ?1"
);

/// Starts from the missing folders shown anyway, since every listing already leaves out a series only hidden folders hold, and stops at the first file still there.
const NOT_CONNECTED_THOUGH_SHOWN: &str = "SELECT gathered_ids(series.id) FROM series
    WHERE series.local_id IN (
        SELECT book.series_local_id FROM library_root
        CROSS JOIN book_file ON book_file.root_id = library_root.id
        CROSS JOIN book ON book.id = book_file.book_id
        WHERE library_root.unavailable_since_ms IS NOT NULL
            AND library_root.shows_while_missing
    )
    AND NOT EXISTS (
        SELECT 1 FROM book
        JOIN book_file ON book_file.book_id = book.id
        JOIN library_root ON library_root.id = book_file.root_id
        WHERE book.series_local_id = series.local_id
            AND library_root.unavailable_since_ms IS NULL
    )";

const IS_BOOK_NOT_CONNECTED: &str = is_book_not_connected!("?1");

const MISSING_ROOT_OF_SERIES: &str = concat!(
    "SELECT ",
    stored_root_columns!(),
    " FROM library_root WHERE id = (
        SELECT book_file.root_id FROM book
        JOIN book_file ON book_file.book_id = book.id
        WHERE book.series_local_id = (SELECT local_id FROM series WHERE id = ?1)
            AND (",
    is_book_not_connected!("book.id"),
    ")
        GROUP BY book_file.root_id
        ORDER BY count(*) DESC, book_file.root_id
        LIMIT 1
    )"
);

const MISSING_ROOT_OF_BOOK: &str = concat!(
    "SELECT ",
    stored_root_columns!(),
    " FROM library_root WHERE id = (SELECT CASE WHEN ",
    is_every_file_in_a_missing_folder!(),
    " THEN min(book_file.root_id) END FROM book_file",
    join_file_folder!(),
    " WHERE book_file.book_id = ?1)"
);

const BOOKS_NOT_CONNECTED: &str = concat!(
    "SELECT count(*) FROM book
    WHERE book.series_local_id = (SELECT local_id FROM series WHERE id = ?1)
        AND (",
    is_book_not_connected!("book.id"),
    ")"
);

fn is_some_folder_missing(connection: &Connection) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(SOME_FOLDER_IS_MISSING)?
        .query_row([], |row| row.get(0))?)
}

/// Marks the listed series whose every book file sits in a missing folder, which only a folder shown anyway lets into a listing.
pub(crate) fn note_connections<'a>(
    connection: &Connection,
    series: impl Iterator<Item = &'a mut SeriesSummary>,
) -> Result<(), Error> {
    if !is_some_folder_missing(connection)? {
        return Ok(());
    }
    let mut statement = connection.prepare_cached(IS_NOT_CONNECTED)?;
    for summary in series {
        let is_not_connected: bool =
            statement.query_row([summary.id.as_bytes()], |row| row.get(0))?;
        summary.is_connected = !is_not_connected;
    }
    Ok(())
}

/// Leaves out of the ids a section lists those of the series shown while not connected.
pub(crate) fn keep_connected(
    connection: &Connection,
    mut listed: Vec<SeriesId>,
) -> Result<Vec<SeriesId>, Error> {
    let not_connected: HashSet<SeriesId> = connection
        .prepare_cached(NOT_CONNECTED_THOUGH_SHOWN)?
        .query_row([], |row| series_ids_in(row.get_ref(0)?.as_blob()?))?
        .into_iter()
        .collect();
    if !not_connected.is_empty() {
        listed.retain(|id| !not_connected.contains(id));
    }
    Ok(listed)
}

pub(crate) fn note_book_connections<'a>(
    connection: &Connection,
    books: impl Iterator<Item = (BookId, &'a mut bool)>,
) -> Result<(), Error> {
    if !is_some_folder_missing(connection)? {
        return Ok(());
    }
    let mut statement = connection.prepare_cached(IS_BOOK_NOT_CONNECTED)?;
    for (book, is_connected) in books {
        let is_not_connected: bool = statement.query_row([book.as_bytes()], |row| row.get(0))?;
        *is_connected = !is_not_connected;
    }
    Ok(())
}

pub(crate) fn books_not_connected(connection: &Connection, series: SeriesId) -> Result<u32, Error> {
    if !is_some_folder_missing(connection)? {
        return Ok(0);
    }
    Ok(connection
        .prepare_cached(BOOKS_NOT_CONNECTED)?
        .query_row([series.as_bytes()], |row| row.get(0))?)
}

pub fn missing_root_of_series(
    connection: &Connection,
    series: SeriesId,
) -> Result<Option<LibraryRoot>, Error> {
    if !is_some_folder_missing(connection)? {
        return Ok(None);
    }
    Ok(connection
        .prepare_cached(MISSING_ROOT_OF_SERIES)?
        .query_row([series.as_bytes()], stored_root)
        .optional()?)
}

pub fn missing_root_of_book(
    connection: &Connection,
    book: BookId,
) -> Result<Option<LibraryRoot>, Error> {
    if !is_some_folder_missing(connection)? {
        return Ok(None);
    }
    Ok(connection
        .prepare_cached(MISSING_ROOT_OF_BOOK)?
        .query_row([book.as_bytes()], stored_root)
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn looks_for_a_missing_folder_in_the_few_folders_there_are() {
        let scratch = ScratchLibrary::new("connection-missing-plan");

        let plan = scratch.query_plan(SOME_FOLDER_IS_MISSING);

        assert_eq!(
            plan,
            [
                "SCAN CONSTANT ROW",
                "SCALAR SUBQUERY 1",
                "SCAN library_root"
            ]
        );
    }

    #[test]
    fn walks_one_series_to_its_files_through_indexes() {
        let scratch = ScratchLibrary::new("connection-series-plan");

        let plan = scratch.query_plan(IS_NOT_CONNECTED);

        assert_eq!(
            plan,
            [
                "SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }

    #[test]
    fn finds_the_series_shown_while_not_connected_from_the_files_of_the_missing_folders() {
        let scratch = ScratchLibrary::new("connection-shown-plan");

        let plan = scratch.query_plan(NOT_CONNECTED_THOUGH_SHOWN);

        assert_eq!(
            plan,
            [
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "LIST SUBQUERY 1",
                "SCAN library_root",
                "SEARCH book_file USING INDEX sqlite_autoindex_book_file_1 (root_id=?)",
                "SEARCH book USING PRIMARY KEY (id=?)",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }

    #[test]
    fn walks_one_book_to_its_files_through_indexes() {
        let scratch = ScratchLibrary::new("connection-book-plan");

        let plan = scratch.query_plan(IS_BOOK_NOT_CONNECTED);

        assert_eq!(
            plan,
            [
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }

    #[test]
    fn counts_the_books_not_connected_of_one_series_through_indexes() {
        let scratch = ScratchLibrary::new("connection-series-books-plan");

        let plan = scratch.query_plan(BOOKS_NOT_CONNECTED);

        assert_eq!(
            plan,
            [
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }

    #[test]
    fn finds_the_missing_folder_of_one_series_through_indexes() {
        let scratch = ScratchLibrary::new("connection-series-root-plan");

        let plan = scratch.query_plan(MISSING_ROOT_OF_SERIES);

        assert_eq!(
            plan,
            [
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
                "SCALAR SUBQUERY 3",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "USE TEMP B-TREE FOR GROUP BY",
                "USE TEMP B-TREE FOR ORDER BY",
            ]
        );
    }

    #[test]
    fn finds_the_missing_folder_of_one_book_through_indexes() {
        let scratch = ScratchLibrary::new("connection-book-root-plan");

        let plan = scratch.query_plan(MISSING_ROOT_OF_BOOK);

        assert_eq!(
            plan,
            [
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }
}
