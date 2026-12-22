use std::fmt;

use omnileaf_sync_proto::{BookId, ProfileId};
use rusqlite::{Connection, OptionalExtension};

use crate::Error;

const MAX_NOTE_CHARACTERS: usize = 500;

#[derive(Clone, PartialEq, Eq)]
pub struct BookmarkNote(String);

impl BookmarkNote {
    pub(crate) fn from_edit(text: &str) -> Result<Option<Self>, Error> {
        if text.contains('\0') {
            return Err(Error::BookmarkNoteContainsNul);
        }
        let text = text.trim();
        if text.chars().nth(MAX_NOTE_CHARACTERS).is_some() {
            return Err(Error::BookmarkNoteTooLong);
        }
        Ok((!text.is_empty()).then(|| Self(text.to_owned())))
    }

    pub(super) const fn from_stored(text: String) -> Self {
        Self(text)
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for BookmarkNote {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("BookmarkNote(..)")
    }
}

#[tracing::instrument(skip_all, fields(%book))]
pub fn bookmark_notes(
    connection: &Connection,
    book: BookId,
) -> Result<Vec<(u32, BookmarkNote)>, Error> {
    let mut statement = connection.prepare(
        "SELECT note.page, note.note FROM book_bookmark_note AS note
         JOIN book_bookmark AS bookmark USING (book_id, page)
         WHERE note.profile = (SELECT profile FROM sync_local) AND note.book_id = ?1
         ORDER BY note.page",
    )?;
    let notes = statement
        .query_map([book.as_bytes()], |row| {
            Ok((row.get(0)?, BookmarkNote(row.get(1)?)))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(notes)
}

#[tracing::instrument(skip_all, fields(%book, page))]
pub fn bookmark_note(
    connection: &Connection,
    book: BookId,
    page: u32,
) -> Result<Option<BookmarkNote>, Error> {
    Ok(connection
        .query_row(
            "SELECT note.note FROM book_bookmark_note AS note
             JOIN book_bookmark AS bookmark USING (book_id, page)
             WHERE note.profile = (SELECT profile FROM sync_local)
               AND note.book_id = ?1 AND note.page = ?2",
            (book.as_bytes(), page),
            |row| Ok(BookmarkNote(row.get(0)?)),
        )
        .optional()?)
}

pub(super) fn is_bookmarked(
    connection: &Connection,
    book: BookId,
    page: u32,
) -> Result<bool, Error> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM book_bookmark WHERE book_id = ?1 AND page = ?2)",
        (book.as_bytes(), page),
        |row| row.get(0),
    )?)
}

pub(super) fn note_at(
    connection: &Connection,
    profile: ProfileId,
    book: BookId,
    page: u32,
) -> Result<Option<BookmarkNote>, Error> {
    Ok(connection
        .query_row(
            "SELECT note FROM book_bookmark_note WHERE profile = ?1 AND book_id = ?2 AND page = ?3",
            (profile.as_bytes(), book.as_bytes(), page),
            |row| Ok(BookmarkNote(row.get(0)?)),
        )
        .optional()?)
}

pub(super) fn put_note(
    connection: &Connection,
    profile: ProfileId,
    place: (BookId, u32),
    note: &BookmarkNote,
) -> Result<(), Error> {
    let (book, page) = place;
    connection.execute(
        "INSERT INTO book_bookmark_note (profile, book_id, page, note) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (profile, book_id, page) DO UPDATE SET note = excluded.note",
        (profile.as_bytes(), book.as_bytes(), page, note.as_str()),
    )?;
    Ok(())
}

pub(super) fn clear_note(
    connection: &Connection,
    profile: ProfileId,
    book: BookId,
    page: u32,
) -> Result<(), Error> {
    connection.execute(
        "DELETE FROM book_bookmark_note WHERE profile = ?1 AND book_id = ?2 AND page = ?3",
        (profile.as_bytes(), book.as_bytes(), page),
    )?;
    Ok(())
}
