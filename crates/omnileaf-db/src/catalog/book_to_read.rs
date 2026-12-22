use std::path::PathBuf;

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{Connection, OptionalExtension, Row};

use crate::{
    Error,
    catalog::{
        BookFileId, BookReading, Numbering, RootId, native_path,
        numbering::stored_numbering,
        root::{RootLocator, stored_locator},
        series_books::stored_reading,
        stored_id::stored_id,
    },
};

const BOOK_TO_READ: &str =
    "SELECT library_root.locator_kind, library_root.location, library_root.bookmark,
        library_root.tree_name, library_root.tree_place, book_file.location, book.title, series.id AS series_id, series.local_id AS series_number, series.title AS series_title,
        book_file.id AS file_id, book_file.rev, book_file.size_bytes, book_file.modified_at_ms,
        NOT book_file.rename_eligible AS needs_verification,
        book_state.is_read, book_state.is_started, book_state.position_page, book.page_count,
        book.kind, book.first_number, book.last_number, book.number_source,
        book.volume_number, book.volume_source,
        CASE WHEN library_root.kind = 'linked' AND NOT EXISTS (
            SELECT 1 FROM book AS sibling
            JOIN book_state AS progress ON progress.book_id = sibling.id
            WHERE sibling.series_local_id = series.local_id
                AND (progress.is_started = 1 OR progress.is_read = 1)
        ) THEN library_root.id END AS new_series_folder
    FROM book
    JOIN series ON series.local_id = book.series_local_id
    JOIN book_file ON book_file.id = (
        SELECT coalesce(min(candidate.id) FILTER (WHERE candidate.rename_eligible = 1),
            min(candidate.id) FILTER (WHERE root.was_replaced = 0))
        FROM book_file AS candidate
        JOIN library_root AS root ON root.id = candidate.root_id
        WHERE candidate.book_id = ?1
            AND (candidate.rename_eligible < ?3
                OR (candidate.rename_eligible = ?3 AND candidate.id > ?2))
            AND (candidate.rename_eligible = 1 OR root.was_replaced = 0)
    )
    JOIN library_root ON library_root.id = book_file.root_id
    LEFT JOIN book_state ON book_state.book_id = book.id
    WHERE book.id = ?1";
const ROOT_LOCATOR_KIND_COLUMN: usize = 0;
const FILE_LOCATION_COLUMN: usize = 5;

#[derive(Clone, Copy)]
pub struct BookCopyCursor {
    file: BookFileId,
    verified: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BookToRead {
    pub id: BookId,
    pub title: String,
    pub series: SeriesId,
    /// Zero for a file opened from outside the library, whose series has no row; a stored series counts from 1.
    pub series_number: u32,
    pub series_title: String,
    /// The book's first file, which its pages are read from.
    pub file: BookFileId,
    pub rev: u32,
    pub file_stamp: Option<(u64, i64)>,
    pub needs_verification: bool,
    pub root: RootLocator,
    pub new_series_folder: Option<RootId>,
    pub location: PathBuf,
    pub reading: BookReading,
    pub page_count: Option<u32>,
    /// Absent for a book found before the library read numbers from names, until it is scanned again.
    pub numbering: Option<Numbering>,
}

impl BookToRead {
    #[must_use]
    pub fn copy_cursor(&self) -> BookCopyCursor {
        BookCopyCursor {
            file: self.file,
            verified: !self.needs_verification,
        }
    }
}

/// None for a book missing from the catalog or left with no file to read.
#[tracing::instrument(skip_all, fields(%book))]
pub fn book_to_read(connection: &Connection, book: BookId) -> Result<Option<BookToRead>, Error> {
    book_copy_after(connection, book, None)
}

pub fn book_copy_after(
    connection: &Connection,
    book: BookId,
    after: Option<BookCopyCursor>,
) -> Result<Option<BookToRead>, Error> {
    let after = after.unwrap_or(BookCopyCursor {
        file: BookFileId::UNSTORED,
        verified: true,
    });
    Ok(connection
        .prepare(BOOK_TO_READ)?
        .query_row((book.as_bytes(), after.file.0, after.verified), |row| {
            stored_book(book, row)
        })
        .optional()?)
}

fn stored_book(book: BookId, row: &Row<'_>) -> rusqlite::Result<BookToRead> {
    Ok(BookToRead {
        id: book,
        title: row.get("title")?,
        series: stored_id(row, "series_id")?,
        series_number: row.get("series_number")?,
        series_title: row.get("series_title")?,
        file: BookFileId(row.get("file_id")?),
        rev: row.get("rev")?,
        file_stamp: Some((row.get("size_bytes")?, row.get("modified_at_ms")?)),
        needs_verification: row.get("needs_verification")?,
        root: stored_locator(row, ROOT_LOCATOR_KIND_COLUMN)?,
        new_series_folder: row.get::<_, Option<i64>>("new_series_folder")?.map(RootId),
        location: native_path::stored_native_path(row, FILE_LOCATION_COLUMN)?,
        reading: stored_reading(row)?,
        page_count: row.get("page_count")?,
        numbering: stored_numbering(row)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn finds_a_book_its_series_its_first_file_and_its_reading_by_their_keys() {
        let scratch = ScratchLibrary::new("book-to-read-plan");

        let plan = scratch.query_plan(BOOK_TO_READ);

        assert_eq!(
            plan,
            [
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book_file USING INTEGER PRIMARY KEY (rowid=?)",
                "SCALAR SUBQUERY 2",
                "SEARCH candidate USING INDEX book_file_by_book (book_id=?)",
                "SEARCH root USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH library_root USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book_state USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 1",
                "SEARCH sibling USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SEARCH progress USING PRIMARY KEY (book_id=?)",
            ]
        );
    }
}
