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

/// Leaves the series only hidden folders hold unread, since every listing already leaves them out.
const NOT_CONNECTED_THOUGH_SHOWN: &str = "SELECT gathered_ids(id)
    FROM series INDEXED BY series_shown_while_missing WHERE is_shown_while_missing";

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
    use std::cell::RefCell;

    use omnileaf_sync_proto::SourceId;
    use proptest::{collection::vec, prelude::*, test_runner::TestRunner};
    use rusqlite::Transaction;

    use super::*;
    use crate::{
        Database,
        catalog::{
            root::{RootId, remove_root},
            section_series_ids::section_series_ids,
            series_listing::SeriesFilter,
            series_place::SeriesSection,
        },
        scratch::ScratchLibrary,
        sql_functions::add_sql_functions,
    };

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
    fn reads_the_series_shown_while_not_connected_from_an_index_of_nothing_else() {
        let scratch = ScratchLibrary::new("connection-shown-plan");

        let plan = scratch.query_plan(NOT_CONNECTED_THOUGH_SHOWN);

        assert_eq!(
            plan,
            ["SCAN series USING COVERING INDEX series_shown_while_missing"]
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

    const SERIES: u8 = 3;
    const BOOKS: u8 = 6;
    const FOLDERS: u8 = 3;

    #[derive(Clone, Debug, PartialEq)]
    enum Change {
        AddBook {
            book: u8,
            series: u8,
        },
        MoveBook {
            book: u8,
            series: u8,
        },
        RemoveBook(u8),
        AddFile {
            book: u8,
            folder: u8,
        },
        MoveFileToFolder {
            file: u8,
            folder: u8,
        },
        MoveFileToBook {
            file: u8,
            book: u8,
        },
        RemoveFile(u8),
        SetFolder {
            folder: u8,
            missing: bool,
            shown: bool,
        },
        RemoveFolder(u8),
        RemoveFolderAndItsBooks(u8),
        JoinSeries {
            from: u8,
            to: u8,
        },
        RemoveSeries(u8),
    }

    fn any_change() -> impl Strategy<Value = Change> {
        let (series, book, folder) = (1..=SERIES, 1..=BOOKS, 1..=FOLDERS);
        prop_oneof![
            4 => (book.clone(), series.clone())
                .prop_map(|(book, series)| Change::AddBook { book, series }),
            3 => (book.clone(), series.clone())
                .prop_map(|(book, series)| Change::MoveBook { book, series }),
            1 => book.clone().prop_map(Change::RemoveBook),
            8 => (book.clone(), folder.clone())
                .prop_map(|(book, folder)| Change::AddFile { book, folder }),
            3 => (any::<u8>(), folder.clone())
                .prop_map(|(file, folder)| Change::MoveFileToFolder { file, folder }),
            5 => (any::<u8>(), book).prop_map(|(file, book)| Change::MoveFileToBook { file, book }),
            4 => any::<u8>().prop_map(Change::RemoveFile),
            8 => (folder.clone(), any::<bool>(), any::<bool>())
                .prop_map(|(folder, missing, shown)| Change::SetFolder { folder, missing, shown }),
            2 => folder.clone().prop_map(Change::RemoveFolder),
            1 => folder.prop_map(Change::RemoveFolderAndItsBooks),
            3 => (series.clone(), series.clone())
                .prop_map(|(from, to)| Change::JoinSeries { from, to }),
            1 => series.prop_map(Change::RemoveSeries),
        ]
    }

    fn add_series_and_folders(connection: &Connection) {
        for series in 1..=SERIES {
            connection
                .execute(
                    "INSERT OR IGNORE INTO series
                        (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                    VALUES (?1, ?2, ?3, ?1, 'Sample', x'', 0)",
                    (series, id_numbered(series), SourceId::local().as_bytes()),
                )
                .unwrap();
        }
        for folder in 1..=FOLDERS {
            connection
                .execute(
                    "INSERT OR IGNORE INTO library_root
                        (id, kind, locator_kind, location, added_at_ms)
                    VALUES (?1, 'linked', 'path', ?2, 0)",
                    (folder, [folder]),
                )
                .unwrap();
        }
    }

    fn id_numbered(number: u8) -> [u8; 16] {
        (0x8000_8000_0000_0000_0000_u128 | u128::from(number)).to_be_bytes()
    }

    fn file_picked(connection: &Connection, pick: u8) -> Option<i64> {
        connection
            .prepare_cached(
                "SELECT id FROM book_file ORDER BY id
                LIMIT 1 OFFSET ?1 % max(1, (SELECT count(*) FROM book_file))",
            )
            .unwrap()
            .query_row([pick], |row| row.get(0))
            .optional()
            .unwrap()
    }

    fn apply(connection: &Transaction<'_>, change: &Change) {
        add_series_and_folders(connection);
        match *change {
            Change::AddBook { book, series } => connection.execute(
                "INSERT OR IGNORE INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                VALUES (?1, ?2, 'Volume 01', x'', ?3)",
                (id_numbered(book), series, book % 3),
            ),
            Change::MoveBook { book, series } => connection.execute(
                "UPDATE book SET series_local_id = ?2 WHERE id = ?1",
                (id_numbered(book), series),
            ),
            Change::RemoveBook(book) => {
                connection.execute("DELETE FROM book WHERE id = ?1", [id_numbered(book)])
            }
            Change::AddFile { book, folder } => connection.execute(
                "INSERT OR IGNORE INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                SELECT id, ?2, id, 1, 0 FROM book WHERE id = ?1",
                (id_numbered(book), folder),
            ),
            Change::MoveFileToFolder { file, folder } => connection.execute(
                "UPDATE OR IGNORE book_file SET root_id = ?2 WHERE id = ?1",
                (file_picked(connection, file), folder),
            ),
            Change::MoveFileToBook { file, book } => connection.execute(
                "UPDATE book_file SET book_id = ?2
                WHERE id = ?1 AND EXISTS (SELECT 1 FROM book WHERE id = ?2)",
                (file_picked(connection, file), id_numbered(book)),
            ),
            Change::RemoveFile(file) => connection.execute(
                "DELETE FROM book_file WHERE id = ?1",
                [file_picked(connection, file)],
            ),
            Change::SetFolder { folder, missing, shown } => connection.execute(
                "UPDATE library_root SET unavailable_since_ms = ?2, shows_while_missing = ?3
                WHERE id = ?1",
                (folder, missing.then_some(1), shown),
            ),
            Change::RemoveFolder(folder) => {
                connection.execute("DELETE FROM library_root WHERE id = ?1", [folder])
            }
            Change::RemoveFolderAndItsBooks(folder) => {
                remove_root(connection, RootId(folder.into())).unwrap();
                return;
            }
            Change::JoinSeries { from, to } => connection.execute(
                "UPDATE book SET series_local_id = ?2 WHERE series_local_id = ?1",
                (from, to),
            ),
            Change::RemoveSeries(series) => {
                connection.execute("DELETE FROM series WHERE local_id = ?1", [series])
            }
        }
        .unwrap();
    }

    /// Each series with whether it is out of reach and whether it is shown while missing.
    type Marks = Vec<(u8, bool, bool)>;

    fn marks(connection: &Connection, sql: &str) -> Marks {
        connection
            .prepare_cached(sql)
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    const READ_FROM_EVERY_FILE: &str = "SELECT series.local_id,
            count(book_file.id) > 0 AND count(unavailable_since_ms) = count(book_file.id)
                AND NOT max(shows_while_missing),
            count(book_file.id) > 0 AND count(unavailable_since_ms) = count(book_file.id)
                AND max(shows_while_missing)
        FROM series
        LEFT JOIN book ON book.series_local_id = series.local_id
        LEFT JOIN book_file ON book_file.book_id = book.id
        LEFT JOIN library_root ON library_root.id = book_file.root_id
        GROUP BY series.local_id";

    const CONNECTED_FROM_EVERY_FILE: &str = "SELECT series.id FROM series
        JOIN book ON book.series_local_id = series.local_id
        LEFT JOIN book_file ON book_file.book_id = book.id
        LEFT JOIN library_root ON library_root.id = book_file.root_id
        GROUP BY series.local_id
        HAVING count(book_file.id) = 0 OR count(unavailable_since_ms) < count(book_file.id)
        ORDER BY series.id";

    fn connected_series(connection: &Connection) -> Vec<[u8; 16]> {
        connection
            .prepare_cached(CONNECTED_FROM_EVERY_FILE)
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn marks_the_series_shown_while_missing_as_reading_every_file_does_after_any_changes() {
        let scratch = ScratchLibrary::new("connection-marks");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        let connection = RefCell::new(connection);

        let outcome = TestRunner::new(ProptestConfig::with_cases(256)).run(
            &vec(any_change(), 1..40),
            |changes| {
                let mut connection = connection.borrow_mut();
                let undone = connection.transaction().unwrap();
                for book in 1..=BOOKS {
                    let (series, folder) = (book % SERIES + 1, book % FOLDERS + 1);
                    apply(&undone, &Change::AddBook { book, series });
                    apply(&undone, &Change::AddFile { book, folder });
                }
                for change in &changes {
                    apply(&undone, change);
                    prop_assert_eq!(
                        marks(
                            &undone,
                            "SELECT local_id, is_out_of_reach, is_shown_while_missing
                            FROM series ORDER BY local_id"
                        ),
                        marks(&undone, READ_FROM_EVERY_FILE),
                        "after {:?}",
                        change
                    );
                    let mut listed: Vec<[u8; 16]> =
                        section_series_ids(&undone, &SeriesSection::All, &SeriesFilter::NONE)
                            .unwrap()
                            .iter()
                            .map(|id| *id.as_bytes())
                            .collect();
                    listed.sort_unstable();
                    prop_assert_eq!(listed, connected_series(&undone), "after {:?}", change);
                }
                Ok(())
            },
        );

        assert_eq!(outcome, Ok(()));
    }
}
