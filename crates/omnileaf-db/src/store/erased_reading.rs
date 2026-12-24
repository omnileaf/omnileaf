use omnileaf_sync_proto::{BookId, Value};
use rusqlite::Connection;

use crate::{Error, store::writer::book_halves};

const ERASE_BOOKMARKS: &str = "DELETE FROM sync_register WHERE entity = 'bookmark' AND id IN (
    SELECT high.id FROM sync_register AS high
    JOIN sync_register AS low
        ON low.profile = high.profile AND low.entity = high.entity AND low.id = high.id
    WHERE high.entity = 'bookmark' AND high.field = 'book_hi' AND high.value = ?1
        AND low.field = 'book_lo' AND low.value = ?2
)";
const ERASE_OF_BOOK: [&str; 7] = [
    "DELETE FROM sync_register WHERE entity = 'book' AND id = ?1",
    "DELETE FROM reading_session WHERE book_id = ?1",
    "DELETE FROM history_hidden WHERE book_id = ?1",
    "DELETE FROM book_state WHERE book_id = ?1",
    "DELETE FROM book_bookmark WHERE book_id = ?1",
    "DELETE FROM book_bookmark_note WHERE book_id = ?1",
    "DELETE FROM book_removed WHERE book_id = ?1",
];

/// Erases every trace of reading `book` in every profile, for something the app listed as a book that never was one.
#[tracing::instrument(skip_all, fields(%book))]
pub(crate) fn erase_reading(connection: &Connection, book: BookId) -> Result<(), Error> {
    let (high, low) = book_halves(book);
    connection.execute(
        ERASE_BOOKMARKS,
        (
            Value::Unsigned(high).to_cbor(),
            Value::Unsigned(low).to_cbor(),
        ),
    )?;
    for erase in ERASE_OF_BOOK {
        connection.execute(erase, [book.as_bytes()])?;
    }
    Ok(())
}
