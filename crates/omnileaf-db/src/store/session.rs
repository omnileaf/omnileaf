use omnileaf_sync_proto::{BookId, ProfileId};
use rusqlite::{Connection, OptionalExtension};

use crate::{Error, catalog::stored_id::stored_id, store::local::current_profile};

const RESUME_GAP_MS: i64 = 120_000;

/// The session written last, which a clock set back can leave starting before an earlier one.
const LATEST_SESSION: &str = "SELECT id, book_id, ended_at_ms FROM reading_session
    WHERE profile = ?1
    ORDER BY id DESC
    LIMIT 1";
const CARRY_ON: &str = "UPDATE reading_session
    SET ended_at_ms = max(ended_at_ms, ?2), page = ?3, page_count = ?4
    WHERE id = ?1";
const STOP: &str = "UPDATE reading_session SET ended_at_ms = max(ended_at_ms, ?2) WHERE id = ?1";
const START: &str = "INSERT INTO reading_session
    (profile, book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count, first_page)
    VALUES (?1, ?2, ?3, ?3, ?4, ?5, ?6, ?5)";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SessionPlace {
    pub book: BookId,
    pub page: u32,
    pub page_count: u32,
    /// How far the device's clock was ahead of UTC, so the session keeps the local time it was read at.
    pub utc_offset_minutes: i16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Continuity {
    /// The book has stayed open in an app in use, so the session carries on however long a page was shown.
    Unbroken,
    /// The book was opened again or the app put away, so the session carries on only within two minutes.
    AfterBreak,
}

struct LatestSession {
    id: i64,
    book: BookId,
    ended_at_ms: i64,
}

impl LatestSession {
    fn goes_on_with(&self, book: BookId, at_ms: i64, continuity: Continuity) -> bool {
        self.book == book
            && match continuity {
                Continuity::Unbroken => true,
                Continuity::AfterBreak => at_ms.saturating_sub(self.ended_at_ms) <= RESUME_GAP_MS,
            }
    }
}

pub(crate) fn record_reading(
    connection: &Connection,
    at_ms: i64,
    place: &SessionPlace,
    continuity: Continuity,
) -> Result<(), Error> {
    let profile = current_profile(connection)?;
    match latest_session(connection, profile)?
        .filter(|latest| latest.goes_on_with(place.book, at_ms, continuity))
    {
        Some(latest) => {
            connection.execute(CARRY_ON, (latest.id, at_ms, place.page, place.page_count))?
        }
        None => connection.execute(
            START,
            (
                profile.as_bytes(),
                place.book.as_bytes(),
                at_ms,
                place.utc_offset_minutes,
                place.page,
                place.page_count,
            ),
        )?,
    };
    Ok(())
}

pub(crate) fn record_reading_stopped(
    connection: &Connection,
    at_ms: i64,
    book: BookId,
    continuity: Continuity,
) -> Result<(), Error> {
    let profile = current_profile(connection)?;
    if let Some(latest) = latest_session(connection, profile)?
        .filter(|latest| latest.goes_on_with(book, at_ms, continuity))
    {
        connection.execute(STOP, (latest.id, at_ms))?;
    }
    Ok(())
}

fn latest_session(
    connection: &Connection,
    profile: ProfileId,
) -> Result<Option<LatestSession>, Error> {
    Ok(connection
        .prepare(LATEST_SESSION)?
        .query_row([profile.as_bytes()], |row| {
            Ok(LatestSession {
                id: row.get("id")?,
                book: stored_id(row, "book_id")?,
                ended_at_ms: row.get("ended_at_ms")?,
            })
        })
        .optional()?)
}
const REMOVE_SESSIONS: &str = "DELETE FROM reading_session WHERE profile = ?1";
pub(crate) const ERASE_BOOK: &str =
    "DELETE FROM reading_session WHERE profile = ?1 AND book_id = ?2";
const RESTORE_SESSION: &str = "INSERT INTO reading_session
    (profile, book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count, first_page)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)";
const MARKS_SERIES_READ: &str = "reading_session_marks_series_read_after_insert";
const TRIGGER_SQL: &str = "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = ?1";
/// Sets every series' last read time from the sessions left, since removing sessions lowers it and no trigger does.
const SERIES_READ_AFTER_RESTORE: &str = "UPDATE series SET last_read_at_ms = wanted.last_read_at_ms
    FROM (SELECT series.local_id, coalesce(newest.ended_at_ms, 0) AS last_read_at_ms
        FROM series LEFT JOIN (SELECT book.series_local_id AS local_id,
                max(reading_session.ended_at_ms) AS ended_at_ms
            FROM reading_session CROSS JOIN book ON book.id = reading_session.book_id
            GROUP BY book.series_local_id) AS newest
            ON newest.local_id = series.local_id) AS wanted
    WHERE series.local_id = wanted.local_id
        AND series.last_read_at_ms != wanted.last_read_at_ms";

/// A reading session as a backup holds it, written back as it was.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct PastSession {
    pub(crate) book: BookId,
    pub(crate) started_at_ms: i64,
    pub(crate) ended_at_ms: i64,
    pub(crate) utc_offset_minutes: i16,
    pub(crate) first_page: Option<u32>,
    pub(crate) page: u32,
    pub(crate) page_count: u32,
}

/// Removes every session of `book`, which has to be out of the library already, since no series' last read time is lowered for it.
pub(crate) fn erase_book(
    connection: &Connection,
    profile: ProfileId,
    book: BookId,
) -> Result<(), Error> {
    connection.execute(ERASE_BOOK, (profile.as_bytes(), book.as_bytes()))?;
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SessionInsertion {
    /// Sets each series' last read time once after every session is in, instead of a trigger per session.
    Bulk,
    #[cfg(test)]
    OneByOne,
}

pub(crate) fn replace_sessions(
    connection: &Connection,
    profile: ProfileId,
    sessions: &[PastSession],
    insertion: SessionInsertion,
) -> Result<(), Error> {
    connection.execute(REMOVE_SESSIONS, [profile.as_bytes()])?;
    match insertion {
        SessionInsertion::Bulk => {
            let trigger: String =
                connection.query_row(TRIGGER_SQL, [MARKS_SERIES_READ], |row| row.get(0))?;
            connection.execute_batch(&format!("DROP TRIGGER {MARKS_SERIES_READ}"))?;
            insert_sessions(connection, profile, sessions)?;
            connection.execute(SERIES_READ_AFTER_RESTORE, [])?;
            #[cfg(test)]
            refuse_if_a_test_asks(connection)?;
            connection.execute_batch(&trigger)?;
        }
        #[cfg(test)]
        SessionInsertion::OneByOne => {
            insert_sessions(connection, profile, sessions)?;
            connection.execute(SERIES_READ_AFTER_RESTORE, [])?;
        }
    }
    Ok(())
}

/// Fails the restore just before the trigger goes back when a test has made the table that asks for it.
#[cfg(test)]
fn refuse_if_a_test_asks(connection: &Connection) -> Result<(), Error> {
    let is_asked: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM sqlite_schema WHERE name = 'refuse_restore_before_the_trigger')",
        [],
        |row| row.get(0),
    )?;
    if is_asked {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ABORT),
            Some("test write failure".to_owned()),
        )
        .into());
    }
    Ok(())
}

fn insert_sessions(
    connection: &Connection,
    profile: ProfileId,
    sessions: &[PastSession],
) -> Result<(), Error> {
    let mut insert = connection.prepare(RESTORE_SESSION)?;
    for session in sessions {
        insert.execute((
            profile.as_bytes(),
            session.book.as_bytes(),
            session.started_at_ms,
            session.ended_at_ms,
            session.utc_offset_minutes,
            session.page,
            session.page_count,
            session.first_page,
        ))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry, ProfileId};
    use proptest::{prelude::*, test_runner::TestRunner};

    use super::*;
    use crate::{Database, scratch::ScratchLibrary, store::local::switch_profile};

    const DAY_MS: i64 = 86_400_000;
    const MINUTE_MS: i64 = 60_000;
    const FURTHEST_OFFSET_MINUTES: i16 = 18 * 60;
    const YEAR_10000_MS: i64 = 253_402_300_800_000;
    const ANOTHER_PROFILE: &str = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d";

    #[test]
    fn keeps_two_profiles_sessions_of_the_same_book_apart() {
        let scratch = ScratchLibrary::new("session-profiles");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        let place = SessionPlace {
            book: BookId::local(&Fingerprint::pmf1([ImageEntry { crc32: 1, size: 1 }]).unwrap()),
            page: 0,
            page_count: 2,
            utc_offset_minutes: 0,
        };

        record_reading(&connection, MINUTE_MS, &place, Continuity::AfterBreak).unwrap();
        switch_profile(&connection, ANOTHER_PROFILE.parse().unwrap()).unwrap();
        record_reading(&connection, 2 * MINUTE_MS, &place, Continuity::AfterBreak).unwrap();

        let sessions: Vec<(Vec<u8>, i64)> = connection
            .prepare("SELECT profile, started_at_ms FROM reading_session ORDER BY started_at_ms")
            .unwrap()
            .query_map([], |row| {
                Ok((row.get::<_, Vec<u8>>(0)?, row.get::<_, i64>(1)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let another = ANOTHER_PROFILE.parse::<ProfileId>().unwrap();
        assert_eq!(
            sessions,
            [
                (ProfileId::default_profile().as_bytes().to_vec(), MINUTE_MS),
                (another.as_bytes().to_vec(), 2 * MINUTE_MS),
            ]
        );
    }

    #[test]
    fn days_every_session_by_the_local_date_it_started_on() {
        let scratch = ScratchLibrary::new("session-local-day");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        let place = |utc_offset_minutes| SessionPlace {
            book: BookId::local(&Fingerprint::pmf1([ImageEntry { crc32: 1, size: 1 }]).unwrap()),
            page: 0,
            page_count: 1,
            utc_offset_minutes,
        };
        let moments = (
            0..YEAR_10000_MS,
            -FURTHEST_OFFSET_MINUTES..=FURTHEST_OFFSET_MINUTES,
        );

        let outcome = TestRunner::default().run(&moments, |(at_ms, offset)| {
            connection
                .execute("DELETE FROM reading_session", [])
                .unwrap();
            record_reading(&connection, at_ms, &place(offset), Continuity::AfterBreak).unwrap();
            let day: i64 = connection
                .query_row("SELECT local_day FROM reading_session", [], |row| {
                    row.get(0)
                })
                .unwrap();
            let local_ms = at_ms + i64::from(offset) * MINUTE_MS;
            prop_assert_eq!(day, local_ms.div_euclid(DAY_MS));
            Ok(())
        });

        outcome.unwrap();
    }

    #[test]
    fn finds_the_latest_session_from_the_profile_id_index_with_no_sort() {
        let scratch = ScratchLibrary::new("latest-session-plan");

        let plan = scratch.query_plan(LATEST_SESSION);

        assert_eq!(
            plan,
            ["SEARCH reading_session USING INDEX reading_session_by_profile_id (profile=?)"]
        );
    }

    #[test]
    fn goes_on_with_a_session_by_its_key() {
        let scratch = ScratchLibrary::new("carry-on-plan");

        let plans = [CARRY_ON, STOP].map(|sql| scratch.query_plan(sql));

        let by_key = ["SEARCH reading_session USING INTEGER PRIMARY KEY (rowid=?)"];
        assert_eq!(plans, [by_key, by_key]);
    }
}
