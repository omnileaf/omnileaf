use std::collections::BTreeSet;

use omnileaf_sync_proto::{BookId, Value};
use rusqlite::Connection;

use crate::{Error, store::writer::book_halves};

const NEXT_PROFILES: [&str; 3] = [
    "SELECT min(profile) FROM sync_register WHERE profile > ?1",
    "SELECT min(profile) FROM reading_session WHERE profile > ?1",
    "SELECT min(profile) FROM book_bookmark_note WHERE profile > ?1",
];
const ERASE_BOOKMARKS: &str = "DELETE FROM sync_register
    WHERE profile = ?1 AND entity = 'bookmark' AND id IN (
        SELECT high.id FROM sync_register AS high
        JOIN sync_register AS low
            ON low.profile = high.profile AND low.entity = high.entity AND low.id = high.id
        WHERE high.profile = ?1 AND high.entity = 'bookmark' AND high.field = 'book_hi'
            AND high.value = ?2 AND low.field = 'book_lo' AND low.value = ?3
    )";
const ERASE_IN_PROFILE: [&str; 3] = [
    "DELETE FROM sync_register WHERE profile = ?1 AND entity = 'book' AND id = ?2",
    "DELETE FROM reading_session WHERE profile = ?1 AND book_id = ?2",
    "DELETE FROM book_bookmark_note WHERE profile = ?1 AND book_id = ?2",
];
const ERASE_OF_BOOK: [&str; 4] = [
    "DELETE FROM history_hidden WHERE book_id = ?1",
    "DELETE FROM book_state WHERE book_id = ?1",
    "DELETE FROM book_bookmark WHERE book_id = ?1",
    "DELETE FROM book_removed WHERE book_id = ?1",
];

/// Erases every trace of reading `book` in every profile, for something the app listed as a book that never was one.
#[tracing::instrument(skip_all, fields(%book))]
pub(crate) fn erase_reading(connection: &Connection, book: BookId) -> Result<(), Error> {
    let (high, low) = book_halves(book);
    let halves = [high, low].map(|half| Value::Unsigned(half).to_cbor());
    for profile in profiles_read_in(connection)? {
        connection.execute(ERASE_BOOKMARKS, (&profile, &halves[0], &halves[1]))?;
        for erase in ERASE_IN_PROFILE {
            connection.execute(erase, (&profile, book.as_bytes()))?;
        }
    }
    for erase in ERASE_OF_BOOK {
        connection.execute(erase, [book.as_bytes()])?;
    }
    Ok(())
}

/// Steps from one profile to the next through the keys, since every one of them starts with the profile.
fn profiles_read_in(connection: &Connection) -> Result<BTreeSet<Vec<u8>>, Error> {
    let mut profiles = BTreeSet::new();
    for next in NEXT_PROFILES {
        let mut step = connection.prepare_cached(next)?;
        let mut last = Vec::new();
        while let Some(profile) = step.query_row([&last], |row| row.get::<_, Option<Vec<u8>>>(0))? {
            last.clone_from(&profile);
            profiles.insert(profile);
        }
    }
    Ok(profiles)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn erases_without_reading_through_what_was_read_of_every_other_book() {
        let scratch = ScratchLibrary::new("erased-reading-plan");

        let scans: Vec<String> = ERASE_OF_BOOK
            .into_iter()
            .chain(ERASE_IN_PROFILE)
            .chain(NEXT_PROFILES)
            .chain([ERASE_BOOKMARKS])
            .flat_map(|erase| scratch.query_plan(erase))
            .filter(|step| step.starts_with("SCAN"))
            .collect();

        assert_eq!(scans, Vec::<String>::new());
    }
}
