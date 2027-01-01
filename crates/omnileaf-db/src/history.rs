use std::{collections::BTreeMap, ops::RangeInclusive};

use omnileaf_sync_proto::{BookId, ProfileId, SeriesId};
use rusqlite::{Connection, OptionalExtension, Row, Statement, ToSql, Transaction};

use crate::{
    Error,
    adult_content::{AdultHiding, in_hidden_adult_series},
    catalog::{
        BookReading, Numbering, Page, PageRequest, SeriesCover, cover::stored_series_cover,
        cursor::Position, numbering::stored_numbering, series_books::stored_reading,
        stored_id::stored_id,
    },
    letter_case::fold_case,
    store::current_profile,
};

macro_rules! sessions_newest_first {
    ($from:literal, $condition:expr) => {
        concat!(
            "SELECT reading_session.id AS session_id, reading_session.book_id,
                reading_session.started_at_ms, reading_session.ended_at_ms,
                reading_session.utc_offset_minutes, reading_session.local_day,
                reading_session.page, reading_session.page_count,
                book.title AS book_title, book.kind, book.first_number, book.last_number,
                book.number_source, book.volume_number, book.volume_source,
                series.id AS series_id, series.local_id AS series_number,
                series.title AS series_title,
                (SELECT count(*) FROM book AS earlier
                    WHERE earlier.series_local_id = book.series_local_id
                        AND (earlier.reading_order_key, earlier.id)
                            < (book.reading_order_key, book.id))
                    + 1 AS position,
                cover.book_id AS cover_book, cover.id AS cover_file, cover.rev AS cover_rev,
                series.chosen_cover,
                book_state.is_read, book_state.is_started, book_state.position_page ",
            $from,
            " LEFT JOIN book_file AS cover
                ON cover.id = (SELECT min(id) FROM book_file WHERE book_file.book_id = book.id)
            LEFT JOIN book_state ON book_state.book_id = book.id ",
            "WHERE NOT ",
            in_hidden_adult_series!("series"),
            " AND reading_session.profile = :profile ",
            $condition,
            " ORDER BY reading_session.started_at_ms DESC, reading_session.id DESC LIMIT :limit"
        )
    };
}

macro_rules! from_sessions {
    ($condition:expr) => {
        sessions_newest_first!(
            "FROM reading_session
            CROSS JOIN book ON book.id = reading_session.book_id
            JOIN series ON series.local_id = book.series_local_id",
            $condition
        )
    };
}

macro_rules! from_series {
    ($condition:literal) => {
        sessions_newest_first!(
            "FROM series
            CROSS JOIN book ON book.series_local_id = series.local_id
            CROSS JOIN reading_session ON reading_session.book_id = book.id",
            $condition
        )
    };
}

const FIRST_SESSIONS: &str = from_sessions!("");
const SESSIONS_BEFORE: &str = from_sessions!(
    "AND (reading_session.started_at_ms, reading_session.id) < (:after_started_at_ms, :after_id)"
);
const FIRST_SESSIONS_OF_SERIES: &str = from_series!("AND series.id = :series");
const SESSIONS_OF_SERIES_BEFORE: &str = from_series!(
    "AND series.id = :series
        AND (reading_session.started_at_ms, reading_session.id) < (:after_started_at_ms, :after_id)"
);
const FIRST_SESSIONS_OF_BOOK: &str = from_sessions!("AND reading_session.book_id = :book");
const SESSIONS_OF_BOOK_BEFORE: &str = from_sessions!(
    "AND reading_session.book_id = :book
        AND (reading_session.started_at_ms, reading_session.id) < (:after_started_at_ms, :after_id)"
);
const FIRST_UNFINISHED: &str = from_sessions!(
    "AND book_state.is_started IS 1 AND book_state.is_read IS NOT 1
        AND NOT EXISTS (SELECT 1 FROM reading_session AS later
            WHERE later.book_id = reading_session.book_id AND later.profile = reading_session.profile
                AND later.started_at_ms > reading_session.started_at_ms)"
);
const UNFINISHED_BEFORE: &str = from_sessions!(
    "AND book_state.is_started IS 1 AND book_state.is_read IS NOT 1
        AND NOT EXISTS (SELECT 1 FROM reading_session AS later
            WHERE later.book_id = reading_session.book_id AND later.profile = reading_session.profile
                AND later.started_at_ms > reading_session.started_at_ms)
        AND (reading_session.started_at_ms, reading_session.id) < (:after_started_at_ms, :after_id)"
);
/// Writes a number of thousandths without trailing zeros, as the interface does.
macro_rules! shown_number {
    ($thousandths:literal) => {
        concat!(
            "replace(rtrim(rtrim(printf('%d.%03d', ",
            $thousandths,
            " / 1000, ",
            $thousandths,
            " % 1000), '0'), '.'), '.', :decimal_mark)"
        )
    };
}

macro_rules! name_by_number {
    () => {
        concat!(
            "replace(replace(CASE
                WHEN book.first_number IS NULL THEN NULL
                WHEN book.kind = 'volume'
                    THEN iif(book.first_number = book.last_number, :volume, :volumes)
                WHEN book.kind = 'chapter'
                    THEN iif(book.first_number = book.last_number, :chapter, :chapters)
            END, '{first}', ",
            shown_number!("book.first_number"),
            "), '{last}', ",
            shown_number!("book.last_number"),
            ")"
        )
    };
}

macro_rules! of_books_matching {
    () => {
        concat!(
            "AND NOT EXISTS (SELECT 1 FROM reading_session AS later
            WHERE later.book_id = reading_session.book_id AND later.profile = reading_session.profile
                AND later.started_at_ms > reading_session.started_at_ms)
        AND reading_session.started_at_ms
            > coalesce((SELECT cleared_at_ms FROM history_cleared WHERE id = 1), -1)
        AND reading_session.started_at_ms > coalesce((SELECT hidden_at_ms FROM history_hidden
            WHERE history_hidden.book_id = reading_session.book_id), -1)
        AND (:matching = ''
            OR instr(fold_case(series.title), :matching) > 0
            OR instr(fold_case(book.title), :matching) > 0
            OR instr(",
            name_by_number!(),
            ", :matching_name) > 0)"
        )
    };
}

const FIRST_BOOKS: &str = from_sessions!(of_books_matching!());
const BOOKS_BEFORE: &str = from_sessions!(concat!(
    of_books_matching!(),
    " AND (reading_session.started_at_ms, reading_session.id) < (:after_started_at_ms, :after_id)"
));
const HIDDEN_AT: &str = "SELECT hidden_at_ms FROM history_hidden WHERE book_id = ?1";
const HIDE: &str = "INSERT INTO history_hidden (book_id, hidden_at_ms) VALUES (?1, ?2)
    ON CONFLICT (book_id) DO UPDATE SET hidden_at_ms = excluded.hidden_at_ms";
const SHOW: &str = "DELETE FROM history_hidden WHERE book_id = ?1";
const CLEARED_AT: &str = "SELECT cleared_at_ms FROM history_cleared WHERE id = 1";
const CLEAR: &str = "INSERT INTO history_cleared (id, cleared_at_ms) VALUES (1, ?1)
    ON CONFLICT (id) DO UPDATE SET cleared_at_ms = excluded.cleared_at_ms";
const UNCLEAR: &str = "DELETE FROM history_cleared WHERE id = 1";
macro_rules! of_shown_series {
    () => {
        concat!(
            "(NOT :leaves_out_adult OR EXISTS (SELECT 1 FROM book
                JOIN series ON series.local_id = book.series_local_id
                WHERE book.id = reading_session.book_id AND NOT ",
            in_hidden_adult_series!("series"),
            "))"
        )
    };
}

const READING_TIME_BY_DAY: &str = concat!(
    "SELECT local_day, sum(ended_at_ms - started_at_ms) AS read_ms
    FROM reading_session
    WHERE local_day BETWEEN :first_day AND :last_day AND reading_session.profile = :profile AND ",
    of_shown_series!(),
    " GROUP BY local_day"
);
const READING_SINCE: &str = concat!(
    "SELECT coalesce(sum(ended_at_ms - started_at_ms), 0) AS read_ms,
        count(DISTINCT book_id) AS books_opened,
        count(DISTINCT CASE WHEN page + 1 >= page_count THEN book_id END) AS books_finished
    FROM reading_session
    WHERE local_day >= :first_day AND reading_session.profile = :profile AND ",
    of_shown_series!()
);
const BOOK_SESSIONS: &str = concat!(
    "SELECT count(*) AS sessions,
        coalesce(sum(ended_at_ms - started_at_ms), 0) AS read_ms,
        min(local_day) AS first_day, max(local_day) AS last_day
    FROM reading_session
    WHERE book_id = :book AND reading_session.profile = :profile AND ",
    of_shown_series!()
);
const SERIES_READ: &str = concat!(
    "SELECT series.id, series.title
    FROM series
    WHERE series.book_count > 0
        AND NOT ",
    in_hidden_adult_series!("series"),
    " AND EXISTS (SELECT 1 FROM book
            CROSS JOIN reading_session ON reading_session.book_id = book.id
            WHERE book.series_local_id = series.local_id
                AND reading_session.profile = :profile)
    ORDER BY series.title_key, series.id"
);
const DAYS_READ_UP_TO: &str = concat!(
    "SELECT DISTINCT local_day
    FROM reading_session
    WHERE local_day <= :today AND reading_session.profile = :profile AND ",
    of_shown_series!(),
    " ORDER BY local_day DESC"
);
const BOOK_READING_TIME: &str = concat!(
    "SELECT coalesce(sum(ended_at_ms - started_at_ms), 0)
    FROM reading_session
    WHERE book_id = :book AND reading_session.profile = :profile AND ",
    of_shown_series!()
);
const READING_SUMMARY: &str = concat!(
    "SELECT coalesce(sum(ended_at_ms - started_at_ms), 0) AS read_ms,
        max(page) + 1 AS pages_reached,
        (SELECT latest.page_count FROM reading_session AS latest
            WHERE latest.book_id = :book AND latest.profile = :profile
            ORDER BY latest.started_at_ms DESC, latest.ended_at_ms DESC
            LIMIT 1) AS page_count
    FROM reading_session
    WHERE book_id = :book AND reading_session.profile = :profile AND ",
    of_shown_series!()
);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HistoryEntry {
    pub book: BookId,
    pub book_title: String,
    /// Absent for a book found before the library read numbers from names, until it is scanned again.
    pub numbering: Option<Numbering>,
    pub series: SeriesId,
    pub series_number: u32,
    pub series_title: String,
    /// Counting from 1 in the series' order.
    pub position: u32,
    /// The cover chosen for the series, or else the book's own, absent while it has no file.
    pub cover: Option<SeriesCover>,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub utc_offset_minutes: i16,
    /// Days since 1970-01-01 in the local time the session started at.
    pub local_day: i64,
    /// The page the session ended on, counting from 0.
    pub page: u32,
    pub page_count: u32,
    pub reading: BookReading,
}

/// Which sessions a page of history lists.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HistoryOf {
    Everything,
    Series(SeriesId),
    Book(BookId),
    /// The latest session of each book started and not marked read.
    Unfinished,
    /// The latest session of each book read since History was cleared or the book removed from it, whose series title, book title or name by number holds `matching` when it isn't empty.
    Books {
        matching: String,
        names: NumberedNames,
    },
}

/// How a book is named by its numbers in the reader's language, `{first}` and `{last}` standing for them, with every name empty while books go by their titles alone.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NumberedNames {
    pub volume: String,
    pub volumes: String,
    pub chapter: String,
    pub chapters: String,
    pub decimal_mark: String,
    pub group_mark: String,
}

/// What a search of History looks for, folded as the titles and names it looks in are.
struct BooksMatching<'a> {
    in_title: String,
    in_name: String,
    names: [String; 4],
    decimal_mark: &'a str,
}

impl<'a> BooksMatching<'a> {
    fn of(matching: &str, names: &'a NumberedNames) -> Self {
        Self {
            in_title: fold_case(matching),
            in_name: fold_case(&without_group_marks(matching, &names.group_mark)),
            names: [
                &names.volume,
                &names.volumes,
                &names.chapter,
                &names.chapters,
            ]
            .map(|name| fold_case(name)),
            decimal_mark: &names.decimal_mark,
        }
    }

    fn params(&self) -> [(&'static str, &dyn ToSql); 7] {
        let [volume, volumes, chapter, chapters] = &self.names;
        [
            (":matching", &self.in_title),
            (":matching_name", &self.in_name),
            (":volume", volume),
            (":volumes", volumes),
            (":chapter", chapter),
            (":chapters", chapters),
            (":decimal_mark", &self.decimal_mark),
        ]
    }
}

fn without_group_marks(text: &str, mark: &str) -> String {
    let mut parts = text.split(mark).peekable();
    let mut joined = String::with_capacity(text.len());
    while let Some(part) = parts.next() {
        joined.push_str(part);
        let is_in_a_number = part.ends_with(|last: char| last.is_ascii_digit())
            && parts
                .peek()
                .is_some_and(|next| next.starts_with(|first: char| first.is_ascii_digit()));
        if parts.peek().is_some() && !is_in_a_number {
            joined.push_str(mark);
        }
    }
    joined
}

/// Lists the sessions of books still in the library, the latest started first.
#[tracing::instrument(skip_all, fields(?of, size = ?request.size))]
pub fn history_page(
    connection: &Connection,
    of: &HistoryOf,
    request: &PageRequest,
    hiding: AdultHiding,
) -> Result<Page<HistoryEntry>, Error> {
    let limit = request.size.rows_to_fetch();
    let after = match request.after.as_ref().map(|cursor| &cursor.0) {
        None => None,
        Some(Position::Session { started_at_ms, id }) => Some((*started_at_ms, *id)),
        Some(
            Position::Title { .. }
            | Position::Added { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::LastRead { .. }
            | Position::LastUpdated { .. }
            | Position::UnreadCount { .. }
            | Position::TimeLeft { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => return Err(Error::CursorForAnotherList),
    };
    let books;
    let (first, before, filter) = match of {
        HistoryOf::Everything => (FIRST_SESSIONS, SESSIONS_BEFORE, Vec::new()),
        HistoryOf::Books { matching, names } => {
            books = BooksMatching::of(matching, names);
            (FIRST_BOOKS, BOOKS_BEFORE, books.params().to_vec())
        }
        HistoryOf::Unfinished => (FIRST_UNFINISHED, UNFINISHED_BEFORE, Vec::new()),
        HistoryOf::Series(series) => (
            FIRST_SESSIONS_OF_SERIES,
            SESSIONS_OF_SERIES_BEFORE,
            vec![(":series", series.as_bytes() as &dyn ToSql)],
        ),
        HistoryOf::Book(book) => (
            FIRST_SESSIONS_OF_BOOK,
            SESSIONS_OF_BOOK_BEFORE,
            vec![(":book", book.as_bytes() as &dyn ToSql)],
        ),
    };
    let (profile, hiding_params) = profile_and_hiding(connection, &hiding)?;
    let mut params: Vec<(&str, &dyn ToSql)> = vec![
        (":limit", &limit),
        (":profile", profile.as_bytes() as &dyn ToSql),
    ];
    params.extend(hiding_params);
    params.extend(filter);
    let sql = match &after {
        None => first,
        Some((started_at_ms, id)) => {
            params.extend([
                (":after_started_at_ms", started_at_ms as &dyn ToSql),
                (":after_id", id),
            ]);
            before
        }
    };
    let rows = read(connection.prepare(sql)?, &params)?;
    Ok(Page::of(rows, request.size))
}

fn profile_and_hiding<'a>(
    connection: &Connection,
    hiding: &'a AdultHiding,
) -> Result<(ProfileId, HidingParams<'a>), Error> {
    Ok((current_profile(connection)?, hiding.params()))
}

type HidingParams<'a> = [(&'static str, &'a dyn ToSql); 2];

/// Hides a book's sessions so far from History, returning the mark it was hidden behind before, for Undo.
pub fn hide_book_from_history(
    transaction: &Transaction<'_>,
    book: BookId,
    at_ms: i64,
) -> Result<Option<i64>, Error> {
    let before = transaction
        .prepare(HIDDEN_AT)?
        .query_row([book.as_bytes()], |row| row.get(0))
        .optional()?;
    transaction
        .prepare(HIDE)?
        .execute((book.as_bytes(), at_ms))?;
    Ok(before)
}

pub fn restore_book_to_history(
    transaction: &Transaction<'_>,
    book: BookId,
    mark: Option<i64>,
) -> Result<(), Error> {
    match mark {
        Some(at_ms) => transaction
            .prepare(HIDE)?
            .execute((book.as_bytes(), at_ms))?,
        None => transaction.prepare(SHOW)?.execute([book.as_bytes()])?,
    };
    Ok(())
}

/// Hides every session so far from History, returning the mark it was cleared at before, for Undo.
pub fn clear_history(transaction: &Transaction<'_>, at_ms: i64) -> Result<Option<i64>, Error> {
    let before = transaction
        .prepare(CLEARED_AT)?
        .query_row([], |row| row.get(0))
        .optional()?;
    transaction.prepare(CLEAR)?.execute([at_ms])?;
    Ok(before)
}

pub fn restore_history(transaction: &Transaction<'_>, mark: Option<i64>) -> Result<(), Error> {
    match mark {
        Some(at_ms) => transaction.prepare(CLEAR)?.execute([at_ms])?,
        None => transaction.prepare(UNCLEAR)?.execute([])?,
    };
    Ok(())
}

/// Milliseconds read on each local day in `days` that has any reading, whether or not its books are still in the library.
pub fn reading_time_by_day(
    connection: &Connection,
    days: RangeInclusive<i64>,
    hiding: AdultHiding,
) -> Result<BTreeMap<i64, i64>, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    let mut statement = connection.prepare(READING_TIME_BY_DAY)?;
    let rows = statement.query_map(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":first_day", days.start() as &dyn ToSql),
            (":last_day", days.end()),
            leaves_out,
            counts,
        ][..],
        |row| Ok((row.get("local_day")?, row.get("read_ms")?)),
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// What was read from the start of a local day on, whether or not its books are still in the library.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ReadingSince {
    pub read_ms: i64,
    pub books_opened: u32,
    /// Books a session reached the last page of.
    pub books_finished: u32,
}

pub fn reading_since(
    connection: &Connection,
    first_day: i64,
    hiding: AdultHiding,
) -> Result<ReadingSince, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    Ok(connection.prepare(READING_SINCE)?.query_row(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":first_day", &first_day as &dyn ToSql),
            leaves_out,
            counts,
        ][..],
        |row| {
            Ok(ReadingSince {
                read_ms: row.get("read_ms")?,
                books_opened: row.get("books_opened")?,
                books_finished: row.get("books_finished")?,
            })
        },
    )?)
}

/// Local days read on in a row up to `today`, or up to yesterday while today has no reading yet.
pub fn days_in_a_row(
    connection: &Connection,
    today: i64,
    hiding: AdultHiding,
) -> Result<u32, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    let mut statement = connection.prepare(DAYS_READ_UP_TO)?;
    let days = statement.query_map(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":today", &today as &dyn ToSql),
            leaves_out,
            counts,
        ][..],
        |row| row.get::<_, i64>("local_day"),
    )?;
    let mut streak = 0;
    let mut next_day = today;
    for day in days {
        let day = day?;
        let carries_on = day == next_day || (streak == 0 && day == today - 1);
        if !carries_on {
            break;
        }
        streak += 1;
        next_day = day - 1;
    }
    Ok(streak)
}

/// Milliseconds spent reading `book` over all its sessions.
pub fn book_reading_time(
    connection: &Connection,
    book: BookId,
    hiding: AdultHiding,
) -> Result<i64, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    Ok(connection.prepare(BOOK_READING_TIME)?.query_row(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":book", &book.as_bytes() as &dyn ToSql),
            leaves_out,
            counts,
        ][..],
        |row| row.get(0),
    )?)
}

/// A book's reading added up for the summary at its end: the time spent, how many pages it was read to and its length when last read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReadingSummary {
    pub read_ms: i64,
    pub pages_reached: u32,
    pub page_count: u32,
}

/// Adds up `book`'s reading for the summary at its end, giving none for a book never read.
pub fn reading_summary(
    connection: &Connection,
    book: BookId,
    hiding: AdultHiding,
) -> Result<Option<ReadingSummary>, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    Ok(connection.prepare(READING_SUMMARY)?.query_row(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":book", &book.as_bytes() as &dyn ToSql),
            leaves_out,
            counts,
        ][..],
        |row| {
            let pages_reached: Option<u32> = row.get("pages_reached")?;
            let page_count: Option<u32> = row.get("page_count")?;
            let read_ms = row.get("read_ms")?;
            Ok(pages_reached
                .zip(page_count)
                .map(|(pages_reached, page_count)| ReadingSummary {
                    read_ms,
                    pages_reached,
                    page_count,
                }))
        },
    )?)
}

/// A book's reading sessions added up, its first and last days counted from 1970-01-01 in the local time each began at.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BookSessions {
    pub sessions: u32,
    pub read_ms: i64,
    pub first_day: i64,
    pub last_day: i64,
}

/// Adds up `book`'s sessions, giving none for a book never read.
pub fn book_sessions(
    connection: &Connection,
    book: BookId,
    hiding: AdultHiding,
) -> Result<Option<BookSessions>, Error> {
    let (profile, [leaves_out, counts]) = profile_and_hiding(connection, &hiding)?;
    Ok(connection.prepare(BOOK_SESSIONS)?.query_row(
        &[
            (":profile", profile.as_bytes() as &dyn ToSql),
            (":book", &book.as_bytes() as &dyn ToSql),
            leaves_out,
            counts,
        ][..],
        |row| {
            let first_day: Option<i64> = row.get("first_day")?;
            let last_day: Option<i64> = row.get("last_day")?;
            let (sessions, read_ms) = (row.get("sessions")?, row.get("read_ms")?);
            Ok(first_day
                .zip(last_day)
                .map(|(first_day, last_day)| BookSessions {
                    sessions,
                    read_ms,
                    first_day,
                    last_day,
                }))
        },
    )?)
}

/// The series in the library with any reading, in title order.
pub fn series_read(
    connection: &Connection,
    hiding: AdultHiding,
) -> Result<Vec<(SeriesId, String)>, Error> {
    let (profile, hiding_params) = profile_and_hiding(connection, &hiding)?;
    let mut statement = connection.prepare(SERIES_READ)?;
    let mut params: Vec<(&str, &dyn ToSql)> = vec![(":profile", profile.as_bytes() as &dyn ToSql)];
    params.extend(hiding_params);
    let rows = statement.query_map(&params[..], |row| {
        Ok((stored_id(row, "id")?, row.get("title")?))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn read(
    mut statement: Statement<'_>,
    params: &[(&str, &dyn ToSql)],
) -> Result<Vec<(HistoryEntry, Position)>, Error> {
    let rows = statement.query_map(params, |row| {
        let entry = stored_entry(row)?;
        let position = Position::Session {
            started_at_ms: entry.started_at_ms,
            id: row.get("session_id")?,
        };
        Ok((entry, position))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn stored_entry(row: &Row<'_>) -> rusqlite::Result<HistoryEntry> {
    Ok(HistoryEntry {
        book: stored_id(row, "book_id")?,
        book_title: row.get("book_title")?,
        numbering: stored_numbering(row)?,
        series: stored_id(row, "series_id")?,
        series_number: row.get("series_number")?,
        series_title: row.get("series_title")?,
        position: row.get("position")?,
        cover: stored_series_cover(row)?,
        started_at_ms: row.get("started_at_ms")?,
        ended_at_ms: row.get("ended_at_ms")?,
        utc_offset_minutes: row.get("utc_offset_minutes")?,
        local_day: row.get("local_day")?,
        page: row.get("page")?,
        page_count: row.get("page_count")?,
        reading: stored_reading(row)?,
    })
}
const FORGET_HIDDEN: &str = "DELETE FROM history_hidden";

pub(crate) fn replace_hidden_history(
    connection: &Connection,
    hidden: &[(BookId, i64)],
    cleared_at_ms: Option<i64>,
) -> Result<(), Error> {
    connection.execute(FORGET_HIDDEN, [])?;
    connection.execute(UNCLEAR, [])?;
    let mut hide = connection.prepare(HIDE)?;
    for (book, hidden_at_ms) in hidden {
        hide.execute((book.as_bytes(), hidden_at_ms))?;
    }
    if let Some(cleared_at_ms) = cleared_at_ms {
        connection.execute(CLEAR, [cleared_at_ms])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    const SESSION_DETAILS: [&str; 6] = [
        "SEARCH cover USING INTEGER PRIMARY KEY (rowid=?) LEFT-JOIN",
        "CORRELATED SCALAR SUBQUERY 2",
        "SEARCH book_file USING COVERING INDEX book_file_by_book (book_id=?)",
        "SEARCH book_state USING PRIMARY KEY (book_id=?) LEFT-JOIN",
        "CORRELATED SCALAR SUBQUERY 1",
        "SEARCH earlier USING COVERING INDEX book_by_series (series_local_id=? AND (reading_order_key,id)<(?,?))",
    ];

    fn with_shown_series_check(walk: &[&str], check: usize) -> Vec<String> {
        let subquery = format!("CORRELATED SCALAR SUBQUERY {check}");
        [
            walk,
            &[
                &subquery,
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
            ],
        ]
        .concat()
        .into_iter()
        .map(str::to_owned)
        .collect()
    }

    fn plan_of(walk: &[&str], sort: &[&str]) -> Vec<String> {
        [walk, &SESSION_DETAILS, sort]
            .concat()
            .into_iter()
            .map(str::to_owned)
            .collect()
    }

    fn sessions_plan(walk: &str) -> Vec<String> {
        plan_of(
            &[
                walk,
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
            ],
            &[],
        )
    }

    #[test]
    fn starts_history_at_the_end_of_the_profile_start_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-sessions-plan");

        let plan = scratch.query_plan(FIRST_SESSIONS);

        assert_eq!(
            plan,
            sessions_plan(
                "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=?)"
            )
        );
    }

    #[test]
    fn walks_history_back_through_the_profile_start_index_without_sorting() {
        let scratch = ScratchLibrary::new("sessions-before-plan");

        let plan = scratch.query_plan(SESSIONS_BEFORE);

        assert_eq!(
            plan,
            sessions_plan(
                "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=? AND started_at_ms<?)"
            )
        );
    }

    #[test]
    fn lists_a_series_sessions_from_its_books_alone() {
        let scratch = ScratchLibrary::new("series-sessions-plan");

        let plans = [FIRST_SESSIONS_OF_SERIES, SESSIONS_OF_SERIES_BEFORE]
            .map(|sql| scratch.query_plan(sql));

        let walk = |sessions: &str| {
            plan_of(
                &[
                    "SEARCH series USING INDEX sqlite_autoindex_series_1 (id=?)",
                    "SEARCH book USING INDEX book_by_series_and_added (series_local_id=?)",
                    sessions,
                ],
                &["USE TEMP B-TREE FOR ORDER BY"],
            )
        };
        assert_eq!(
            plans,
            [
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_book (profile=? AND book_id=?)"
                ),
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_book (profile=? AND book_id=? AND started_at_ms<?)"
                ),
            ]
        );
    }

    #[test]
    fn walks_back_through_the_start_index_since_history_was_cleared_without_sorting() {
        let scratch = ScratchLibrary::new("books-read-plan");

        let plans = [FIRST_BOOKS, BOOKS_BEFORE].map(|sql| scratch.query_plan(sql));

        let walks = plans.each_ref().map(|plan| plan.first().cloned());
        let sorts = plans
            .each_ref()
            .map(|plan| plan.iter().any(|step| step.starts_with("USE TEMP B-TREE")));
        assert_eq!(
            (walks, sorts),
            (
                [
                    Some(
                        "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=? AND started_at_ms>?)"
                            .to_owned()
                    ),
                    Some(
                        "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=? AND started_at_ms>? AND started_at_ms<?)"
                            .to_owned()
                    ),
                ],
                [false, false]
            )
        );
    }

    #[test]
    fn walks_back_through_the_start_index_for_the_books_to_continue() {
        let scratch = ScratchLibrary::new("unfinished-plan");

        let plans = [FIRST_UNFINISHED, UNFINISHED_BEFORE].map(|sql| scratch.query_plan(sql));

        let walk = |sessions: &str| {
            plan_of(
                &[
                    sessions,
                    "CORRELATED SCALAR SUBQUERY 3",
                    "SEARCH later USING COVERING INDEX reading_session_by_profile_book (profile=? AND book_id=? AND started_at_ms>?)",
                    "SEARCH book USING PRIMARY KEY (id=?)",
                    "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                ],
                &[],
            )
        };
        assert_eq!(
            plans,
            [
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=?)"
                ),
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=? AND started_at_ms<?)"
                ),
            ]
        );
    }

    #[test]
    fn lists_a_book_s_sessions_from_the_book_index() {
        let scratch = ScratchLibrary::new("book-sessions-plan");

        let plans =
            [FIRST_SESSIONS_OF_BOOK, SESSIONS_OF_BOOK_BEFORE].map(|sql| scratch.query_plan(sql));

        let walk = |sessions: &str| {
            plan_of(
                &[
                    sessions,
                    "SEARCH book USING PRIMARY KEY (id=?)",
                    "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                ],
                &[],
            )
        };
        assert_eq!(
            plans,
            [
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=?)"
                ),
                walk(
                    "SEARCH reading_session USING INDEX reading_session_by_profile_start (profile=? AND started_at_ms<?)"
                ),
            ]
        );
    }

    #[test]
    fn adds_up_reading_by_day_from_the_day_index_alone() {
        let scratch = ScratchLibrary::new("reading-by-day-plan");

        let plan = scratch.query_plan(READING_TIME_BY_DAY);

        assert_eq!(
            plan,
            with_shown_series_check(
                &[
                    "SEARCH reading_session USING INDEX reading_session_by_profile_day (profile=? AND local_day>? AND local_day<?)"
                ],
                1
            )
        );
    }

    #[test]
    fn reads_the_days_since_from_the_day_index_counting_each_book_once() {
        let scratch = ScratchLibrary::new("reading-since-plan");

        let plan = scratch.query_plan(READING_SINCE);

        assert_eq!(
            plan,
            with_shown_series_check(
                &[
                    "USE TEMP B-TREE FOR count(DISTINCT)",
                    "USE TEMP B-TREE FOR count(DISTINCT)",
                    "SEARCH reading_session USING INDEX reading_session_by_profile_day (profile=? AND local_day>?)",
                ],
                1
            )
        );
    }

    #[test]
    fn walks_back_through_the_days_read_on_from_the_day_index_without_sorting() {
        let scratch = ScratchLibrary::new("days-read-plan");

        let plan = scratch.query_plan(DAYS_READ_UP_TO);

        assert_eq!(
            plan,
            with_shown_series_check(
                &[
                    "SEARCH reading_session USING INDEX reading_session_by_profile_day (profile=? AND local_day<?)"
                ],
                1
            )
        );
    }

    #[test]
    fn adds_up_a_book_s_sessions_from_the_book_index() {
        let scratch = ScratchLibrary::new("book-sessions-sum-plan");

        let plan = scratch.query_plan(BOOK_SESSIONS);

        assert_eq!(
            plan,
            with_shown_series_check(
                &[
                    "SEARCH reading_session USING INDEX reading_session_by_profile_book (profile=? AND book_id=?)"
                ],
                1
            )
        );
    }

    #[test]
    fn looks_for_each_series_reading_through_the_book_and_session_indexes() {
        let scratch = ScratchLibrary::new("series-read-plan");

        let plan = scratch.query_plan(SERIES_READ);

        assert_eq!(
            plan,
            [
                "SCAN series",
                "CORRELATED SCALAR SUBQUERY 1",
                "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                "SEARCH reading_session USING COVERING INDEX reading_session_by_profile_book (profile=? AND book_id=?)",
                "USE TEMP B-TREE FOR ORDER BY",
            ]
        );
    }

    #[test]
    fn sums_up_a_book_s_reading_from_the_book_index_alone() {
        let scratch = ScratchLibrary::new("reading-summary-plan");

        let plan = scratch.query_plan(READING_SUMMARY);

        assert_eq!(
            plan,
            [
                "SEARCH reading_session USING INDEX reading_session_by_profile_book (profile=? AND book_id=?)",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH latest USING INDEX reading_session_by_profile_book (profile=? AND book_id=?)",
            ]
        );
    }

    #[test]
    fn adds_up_a_book_s_reading_from_the_book_index_alone() {
        let scratch = ScratchLibrary::new("book-reading-time-plan");

        let plan = scratch.query_plan(BOOK_READING_TIME);

        assert_eq!(
            plan,
            with_shown_series_check(
                &[
                    "SEARCH reading_session USING COVERING INDEX reading_session_by_profile_book (profile=? AND book_id=?)"
                ],
                1
            )
        );
    }
}
