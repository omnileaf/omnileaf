use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_sync_proto::BookId;
use rusqlite::{Connection, OptionalExtension, Row, named_params};

use crate::{
    Error,
    adult_content::{AdultHiding, in_hidden_adult_series},
    catalog::{
        DETAILS_READER_VERSION, RootId,
        emptied_series_place::{RemovedFile, remember_emptied_places},
        folder_joins::forget_emptied_folders,
        native_path,
        stored_id::stored_id,
    },
};

const FILES_IN_ROOT: &str = "SELECT book_file.book_id, location, size_bytes, modified_at_ms,
        book_details.book_id IS NOT NULL AND book_details.reader_version >= ?2 AS has_details,
        book_file.rename_eligible
    FROM book_file
    LEFT JOIN book_details ON book_details.book_id = book_file.book_id
    WHERE root_id = ?1";
const BOOKS_IN_ROOT: &str = "SELECT count(DISTINCT book_id) FROM book_file WHERE root_id = ?1";
const VISIBLE_BOOKS_IN_ROOT: &str = concat!(
    "SELECT count(DISTINCT book_file.book_id) FROM book_file
    JOIN book ON book.id = book_file.book_id
    JOIN series ON series.local_id = book.series_local_id
    WHERE book_file.root_id = :root AND NOT ",
    in_hidden_adult_series!("series"),
);
const BOOKS_WITH_FILES: &str = "SELECT DISTINCT book_id FROM book_file";
const REMOVE_FILE: &str = "DELETE FROM book_file
    WHERE root_id = ?1 AND location = ?2
    RETURNING book_id";
const LOCATION_COLUMN: usize = 1;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredFile {
    pub book: BookId,
    pub location: PathBuf,
    pub size_bytes: u64,
    pub modified_at_ms: i64,
    pub has_details: bool,
    pub rename_eligible: bool,
}

#[tracing::instrument(skip_all, fields(%root))]
pub fn root_files(connection: &Connection, root: RootId) -> Result<Vec<StoredFile>, Error> {
    Ok(connection
        .prepare(FILES_IN_ROOT)?
        .query_map((root.0, DETAILS_READER_VERSION), stored_file)?
        .collect::<Result<_, _>>()?)
}

/// Lists every book the library holds, whichever folder holds it.
#[tracing::instrument(skip_all)]
pub fn books_with_files(connection: &Connection) -> Result<BTreeSet<BookId>, Error> {
    Ok(connection
        .prepare(BOOKS_WITH_FILES)?
        .query_map([], |row| stored_id(row, "book_id"))?
        .collect::<Result<_, _>>()?)
}

pub fn root_book_count(connection: &Connection, root: RootId) -> Result<u32, Error> {
    Ok(connection
        .prepare(BOOKS_IN_ROOT)?
        .query_row([root.0], |row| row.get(0))?)
}

pub fn visible_root_book_count(
    connection: &Connection,
    root: RootId,
    hiding: AdultHiding,
) -> Result<u32, Error> {
    if !hiding.leaves_out_adult {
        return root_book_count(connection, root);
    }
    Ok(connection.prepare(VISIBLE_BOOKS_IN_ROOT)?.query_row(
        named_params! {
            ":root": root.0,
            ":leaves_out_adult": hiding.leaves_out_adult,
            ":counts_age_ratings": hiding.counts_age_ratings,
        },
        |row| row.get(0),
    )?)
}

#[tracing::instrument(skip_all, fields(%root, files = locations.len()))]
pub fn remove_book_files(
    connection: &Connection,
    root: RootId,
    locations: &[PathBuf],
) -> Result<Vec<BookId>, Error> {
    let removed = delete_book_files_leaving_no_place(connection, root, locations)?;
    remember_emptied_places(connection, root, &removed)?;
    Ok(removed.into_iter().map(|file| file.book).collect())
}

pub(crate) fn delete_book_files_leaving_no_place<'a>(
    connection: &Connection,
    root: RootId,
    locations: &'a [PathBuf],
) -> Result<Vec<RemovedFile<'a>>, Error> {
    let mut remove = connection.prepare(REMOVE_FILE)?;
    let mut removed = Vec::with_capacity(locations.len());
    for location in locations {
        let book: Option<BookId> = remove
            .query_row((root.0, native_path::to_bytes(location)), |row| {
                stored_id(row, "book_id")
            })
            .optional()?;
        removed.extend(book.map(|book| RemovedFile { book, location }));
    }
    forget_emptied_folders(connection, root, locations)?;
    Ok(removed)
}

fn stored_file(row: &Row<'_>) -> rusqlite::Result<StoredFile> {
    let location = native_path::stored_native_path(row, LOCATION_COLUMN)?;
    Ok(StoredFile {
        book: stored_id(row, "book_id")?,
        location,
        size_bytes: row.get("size_bytes")?,
        modified_at_ms: row.get("modified_at_ms")?,
        has_details: row.get("has_details")?,
        rename_eligible: row.get("rename_eligible")?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn lists_a_root_s_files_and_their_books_details_through_their_keys() {
        let scratch = ScratchLibrary::new("root-files-plan");

        let plan = scratch.query_plan(FILES_IN_ROOT);

        assert_eq!(
            plan,
            [
                "SEARCH book_file USING INDEX sqlite_autoindex_book_file_1 (root_id=?)",
                "SEARCH book_details USING PRIMARY KEY (book_id=?) LEFT-JOIN"
            ]
        );
    }

    #[test]
    fn lists_the_books_with_files_from_the_book_index_alone() {
        let scratch = ScratchLibrary::new("books-with-files-plan");

        let plan = scratch.query_plan(BOOKS_WITH_FILES);

        assert_eq!(
            plan,
            ["SCAN book_file USING COVERING INDEX book_file_by_book"]
        );
    }

    #[test]
    fn counts_a_root_s_books_through_its_location_index() {
        let scratch = ScratchLibrary::new("root-book-count-plan");

        let plan = scratch.query_plan(BOOKS_IN_ROOT);

        assert_eq!(
            plan,
            [
                "USE TEMP B-TREE FOR count(DISTINCT)",
                "SEARCH book_file USING INDEX sqlite_autoindex_book_file_1 (root_id=?)"
            ]
        );
    }

    #[test]
    fn counts_visible_books_through_the_folder_location_index() {
        let scratch = ScratchLibrary::new("visible-root-book-count-plan");

        let plan = scratch.query_plan(VISIBLE_BOOKS_IN_ROOT);

        assert!(
            plan.iter()
                .any(|step| step.starts_with("SEARCH book_file ") && step.ends_with("(root_id=?)")),
            "{plan:?}"
        );
    }

    #[test]
    fn finds_a_file_to_remove_by_its_root_and_location() {
        let scratch = ScratchLibrary::new("remove-root-file-plan");

        let plan = scratch.query_plan(REMOVE_FILE);

        assert_eq!(
            plan,
            [
                "SEARCH book_file USING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?)",
                "SEARCH book_pages USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }
}
