use std::collections::BTreeSet;

use omnileaf_sync_proto::{BookId, ProfileId};
use rusqlite::Connection;

use crate::{
    Error,
    catalog::stored_id::stored_optional_id,
    store::{projector, register, session},
};

const NO_PROFILE: &[u8] = &[];
const NEXT_PROFILES: [&str; 3] = [
    "SELECT min(profile) AS profile FROM sync_register WHERE profile > ?1",
    "SELECT min(profile) AS profile FROM reading_session WHERE profile > ?1",
    "SELECT min(profile) AS profile FROM book_bookmark_note WHERE profile > ?1",
];
const ERASE_NOTES: &str = "DELETE FROM book_bookmark_note WHERE profile = ?1 AND book_id = ?2";
const UNHIDE_IN_HISTORY: &str = "DELETE FROM history_hidden WHERE book_id = ?1";

/// Erases every trace of reading `book` in every profile, for something the app listed as a book that never was one and that is out of the library already.
#[tracing::instrument(skip_all, fields(%book))]
pub(crate) fn erase_reading(connection: &Connection, book: BookId) -> Result<(), Error> {
    for profile in profiles_read_in(connection)? {
        register::erase_book(connection, profile, book)?;
        session::erase_book(connection, profile, book)?;
        connection.execute(ERASE_NOTES, (profile.as_bytes(), book.as_bytes()))?;
    }
    projector::erase_book(connection, book)?;
    connection.execute(UNHIDE_IN_HISTORY, [book.as_bytes()])?;
    Ok(())
}

/// Steps from one profile to the next through the keys, since every one of them starts with the profile.
fn profiles_read_in(connection: &Connection) -> Result<BTreeSet<ProfileId>, Error> {
    let mut profiles = BTreeSet::new();
    for next in NEXT_PROFILES {
        let mut step = connection.prepare_cached(next)?;
        let mut after = |last: Option<ProfileId>| {
            let last = last.as_ref().map_or(NO_PROFILE, |last| last.as_bytes());
            step.query_row([last], |row| stored_optional_id(row, "profile"))
        };
        let mut found = after(None)?;
        while let Some(profile) = found {
            profiles.insert(profile);
            found = after(Some(profile))?;
        }
    }
    Ok(profiles)
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};

    use super::*;
    use crate::{
        Database,
        scratch::ScratchLibrary,
        store::{Clock, Continuity, SessionPlace, Store},
    };

    struct StoppedClock;

    impl Clock for StoppedClock {
        fn now_unix_ms(&self) -> u64 {
            0
        }
    }

    fn book(number: u32) -> BookId {
        let page = ImageEntry {
            crc32: number,
            size: 1,
        };
        BookId::local(&Fingerprint::pmf1([page]).unwrap())
    }

    fn books_projected(connection: &Connection) -> Result<Vec<BookId>, Error> {
        Ok(connection
            .prepare(
                "SELECT book_id FROM book_state UNION ALL SELECT book_id FROM book_bookmark
                 UNION ALL SELECT book_id FROM book_removed",
            )?
            .query_map([], |row| {
                crate::catalog::stored_id::stored_id(row, "book_id")
            })?
            .collect::<Result<_, _>>()?)
    }

    #[test]
    fn erases_without_reading_through_what_was_read_of_every_other_book() {
        let scratch = ScratchLibrary::new("erased-reading-plan");

        let scans: Vec<String> = [
            register::ERASE_BOOK,
            register::ERASE_BOOKMARKS_OF_BOOK,
            session::ERASE_BOOK,
            ERASE_NOTES,
            UNHIDE_IN_HISTORY,
        ]
        .into_iter()
        .chain(projector::ERASE_BOOK)
        .chain(NEXT_PROFILES)
        .flat_map(|statement| scratch.query_plan(statement))
        .filter(|step| step.starts_with("SCAN"))
        .collect();

        assert_eq!(scans, Vec::<String>::new());
    }

    #[tokio::test]
    async fn leaves_nothing_of_an_erased_book_for_a_rebuild_to_bring_back() {
        let scratch = ScratchLibrary::new("erased-reading-rebuild");
        let store = Store::new(Database::open(&scratch.config).unwrap(), StoppedClock);
        let (erased, kept) = (book(1), book(2));
        store
            .write(move |writer| {
                for book in [erased, kept] {
                    let place = SessionPlace {
                        book,
                        page: 0,
                        page_count: 2,
                        utc_offset_minutes: 0,
                    };
                    writer.record_reading(&place, Continuity::AfterBreak)?;
                    writer.set_position(book, 1)?;
                    writer.raise_furthest(book, 1)?;
                    writer.set_read(book, true)?;
                    writer.set_bookmark(book, 0, true)?;
                }
                Ok(())
            })
            .await
            .unwrap();

        let (before, after) = store
            .database()
            .write(move |transaction| {
                erase_reading(transaction, erased)?;
                let before = books_projected(transaction)?;
                projector::rebuild(transaction)?;
                Ok((before, books_projected(transaction)?))
            })
            .await
            .unwrap();

        assert_eq!((before, after), (vec![kept, kept], vec![kept, kept]));
    }
}
