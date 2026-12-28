use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_sync_proto::BookId;
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{RootId, native_path},
};

const EVER_HELD: &str = "SELECT EXISTS (SELECT 1 FROM book_ever_held WHERE book_id = ?1)";
const WAITS_FOR_EVERY_FILE: &str = "SELECT
    (?3 OR NOT EXISTS (SELECT 1 FROM book_ever_held WHERE book_id = ?1))
    AND (
        EXISTS (
            SELECT 1 FROM book_state WHERE book_id = ?2
                AND (position_page IS NOT NULL OR furthest_page IS NOT NULL OR is_read IS NOT NULL)
        )
        OR EXISTS (SELECT 1 FROM book_bookmark WHERE book_id = ?2)
    )";
const SETTLED_FILE_OF_A_NEW_BOOK_S: &str = "SELECT
        file.size_bytes, book.fp_kind = 'dir1' AS is_folder
    FROM book_file AS file JOIN book ON book.id = file.book_id
    WHERE file.root_id = ?1 AND file.location = ?2 AND file.book_id = ?3
        AND (?5 OR NOT EXISTS (SELECT 1 FROM book_ever_held WHERE book_id = ?4))
        AND CASE WHEN book.pages_digest IS NULL
            THEN file.pages_unsettled = 0 AND file.pages_digest_rev IS NOT file.rev
            ELSE file.pages_digest IS book.pages_digest
        END";
const HAS_A_FILE: &str = "SELECT EXISTS (SELECT 1 FROM book_file WHERE book_id = ?1)";

/// A file read as another book than the one its row names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReplacedFile {
    pub root: RootId,
    pub location: PathBuf,
    pub previous: BookId,
    pub book: BookId,
    /// Whether this rescan is the first to find the new book, which another file of it may have had recorded already.
    pub is_first_found_now: bool,
}

/// What a rescan could tell of a book it found but could not read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnreadFile {
    OfSize(u64),
    FileOfUnknownSize,
    FolderOfUnknownSize,
}

/// The books a rescan found but could not read, any of which may be a replaced book moved there.
#[derive(Clone, Debug, Default)]
pub struct UnreadFiles {
    sizes: BTreeSet<u64>,
    has_file_of_unknown_size: bool,
    has_folder_of_unknown_size: bool,
}

/// The size a book had as its row tells, and whether it was a folder of images where that is known.
#[derive(Clone, Copy, Debug)]
struct StoredForm {
    size_bytes: u64,
    is_folder: Option<bool>,
}

impl UnreadFiles {
    pub fn note(&mut self, unread: UnreadFile) {
        match unread {
            UnreadFile::OfSize(size) => {
                self.sizes.insert(size);
            }
            UnreadFile::FileOfUnknownSize => self.has_file_of_unknown_size = true,
            UnreadFile::FolderOfUnknownSize => self.has_folder_of_unknown_size = true,
        }
    }

    fn may_hold(&self, book: StoredForm) -> bool {
        self.sizes.contains(&book.size_bytes)
            || (self.has_file_of_unknown_size && book.is_folder != Some(true))
            || (self.has_folder_of_unknown_size && book.is_folder != Some(false))
    }
}

/// Picks out the books this library has never held.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all, fields(books = books.len()))]
pub fn books_never_held(
    connection: &Connection,
    books: &BTreeSet<BookId>,
) -> Result<BTreeSet<BookId>, Error> {
    books_failing(connection, EVER_HELD, books)
}

/// Picks out the books no file of this library holds now.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all, fields(books = books.len()))]
pub fn books_without_files(
    connection: &Connection,
    books: &BTreeSet<BookId>,
) -> Result<BTreeSet<BookId>, Error> {
    books_failing(connection, HAS_A_FILE, books)
}

fn books_failing(
    connection: &Connection,
    test: &str,
    books: &BTreeSet<BookId>,
) -> Result<BTreeSet<BookId>, Error> {
    let mut passes = connection.prepare_cached(test)?;
    let mut failing = BTreeSet::new();
    for book in books {
        if !passes.query_row([book.as_bytes()], |row| row.get(0))? {
            failing.insert(*book);
        }
    }
    Ok(failing)
}

/// Tells which new books must wait until every file is read, because the book each replaces was read and may still turn up.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all, fields(files = replaced.len()))]
pub fn replacements_to_hold_back(
    connection: &Connection,
    replaced: &[ReplacedFile],
) -> Result<BTreeSet<PathBuf>, Error> {
    let mut waits = connection.prepare_cached(WAITS_FOR_EVERY_FILE)?;
    let mut held_back = BTreeSet::new();
    for file in replaced {
        if waits.query_row(
            (
                file.book.as_bytes(),
                file.previous.as_bytes(),
                file.is_first_found_now,
            ),
            |row| row.get(0),
        )? {
            held_back.insert(file.location.clone());
        }
    }
    Ok(held_back)
}

/// Lists the replaced files that may hand reading over, as the catalog stands before their new books are recorded: the new book was never held before this rescan, the row was settled as the book it names, and no unread file could be that book.
pub(crate) fn hand_overs_before_recording<'a>(
    connection: &Connection,
    replaced: &'a [ReplacedFile],
    unread: &UnreadFiles,
) -> Result<Vec<&'a ReplacedFile>, Error> {
    let mut settled = connection.prepare_cached(SETTLED_FILE_OF_A_NEW_BOOK_S)?;
    let mut hand_overs = Vec::new();
    for file in replaced {
        let form = settled
            .query_row(
                (
                    file.root.0,
                    native_path::to_bytes(&file.location),
                    file.previous.as_bytes(),
                    file.book.as_bytes(),
                    file.is_first_found_now,
                ),
                |row| {
                    Ok(StoredForm {
                        size_bytes: row.get("size_bytes")?,
                        is_folder: row.get("is_folder")?,
                    })
                },
            )
            .optional()?;
        if form.is_some_and(|form| !unread.may_hold(form)) {
            hand_overs.push(file);
        }
    }
    Ok(hand_overs)
}

/// Whether any linked folder still holds a file of the book.
pub(crate) fn has_a_file(connection: &Connection, book: BookId) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(HAS_A_FILE)?
        .query_row([book.as_bytes()], |row| row.get(0))?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn takes_an_unread_book_of_its_size_or_of_its_form_and_no_known_size_for_a_replaced_one_moved()
    {
        const FORMS: [(u64, Option<bool>); 4] = [
            (7, Some(false)),
            (8, Some(false)),
            (8, Some(true)),
            (8, None),
        ];
        for (unread, held) in [
            (None, [false; 4]),
            (Some(UnreadFile::OfSize(7)), [true, false, false, false]),
            (
                Some(UnreadFile::FileOfUnknownSize),
                [true, true, false, true],
            ),
            (
                Some(UnreadFile::FolderOfUnknownSize),
                [false, false, true, true],
            ),
        ] {
            let mut files = UnreadFiles::default();
            if let Some(unread) = unread {
                files.note(unread);
            }

            let may_hold = FORMS.map(|(size_bytes, is_folder)| {
                files.may_hold(StoredForm {
                    size_bytes,
                    is_folder,
                })
            });

            assert_eq!(may_hold, held, "{unread:?}");
        }
    }

    #[test]
    fn asks_what_a_replaced_book_leaves_through_the_keys_of_both_books() {
        let scratch = ScratchLibrary::new("waits-for-every-file-plan");

        let plan = scratch.query_plan(WAITS_FOR_EVERY_FILE);

        assert_eq!(
            plan,
            [
                "SCAN CONSTANT ROW",
                "SCALAR SUBQUERY 1",
                "SEARCH book_ever_held USING PRIMARY KEY (book_id=?)",
                "SCALAR SUBQUERY 2",
                "SEARCH book_state USING PRIMARY KEY (book_id=?)",
                "SCALAR SUBQUERY 3",
                "SEARCH book_bookmark USING PRIMARY KEY (book_id=?)"
            ]
        );
    }

    #[test]
    fn finds_a_settled_file_through_its_place_and_the_keys_of_both_books() {
        let scratch = ScratchLibrary::new("settled-file-plan");

        let plan = scratch.query_plan(SETTLED_FILE_OF_A_NEW_BOOK_S);

        assert_eq!(
            plan,
            [
                "SEARCH file USING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH book_ever_held USING PRIMARY KEY (book_id=?)",
                "SEARCH book USING PRIMARY KEY (id=?)"
            ]
        );
    }

    #[test]
    fn looks_for_a_file_of_a_book_through_their_book_index() {
        let scratch = ScratchLibrary::new("book-has-a-file-plan");

        let plan = scratch.query_plan(HAS_A_FILE);

        assert_eq!(
            plan,
            [
                "SCAN CONSTANT ROW",
                "SCALAR SUBQUERY 1",
                "SEARCH book_file USING COVERING INDEX book_file_by_book (book_id=?)"
            ]
        );
    }
}
