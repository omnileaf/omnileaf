mod carried_series;
mod labels;
mod marks;
mod removals;
mod series_covers;
mod series_edits;
mod undo;

use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{BookId, BookmarkId, MergeClass, Register, SeriesId, Value};
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{book_bookmarks, series_of_book},
    store::{
        Changed,
        bookmark_notes::{BookmarkNote, clear_note, is_bookmarked, note_at, put_note},
        key::{BookmarkKey, Key, LatestKey, MaximumKey},
        local::LocalReplica,
        projector,
        reading_state::reading_state,
        register,
        session::{self, Continuity, SessionPlace},
    },
};

pub use labels::CategoryRename;
pub use removals::RemovedFromLibrary;
pub use undo::{LibraryUndo, RestoredChange};

macro_rules! is_started {
    () => {
        "(book_state.is_read IS 1 OR book_state.position_page IS NOT NULL
            OR (book_state.furthest_page IS NOT NULL AND book_state.is_read IS NOT 0))"
    };
}

const STAGE_OF_BOOK: &str = concat!(
    "SELECT book_state.is_read IS 1, ",
    is_started!(),
    " IS 1
    FROM book LEFT JOIN book_state ON book_state.book_id = book.id WHERE book.id = ?1"
);

const PAGE_COUNT_OF_BOOK: &str = "SELECT page_count FROM book WHERE id = ?1";

type ReadingStage = (bool, bool);

pub struct Writer<'t> {
    connection: &'t Connection,
    local: LocalReplica,
    now_unix_ms: u64,
    changed: BTreeSet<Key>,
    /// Each written book of the catalog as it stood before the job wrote anything, which the series counts follow.
    stages_before: BTreeMap<BookId, ReadingStage>,
    has_failed: bool,
    captured: Option<BTreeMap<Key, undo::WrittenField>>,
}

impl<'t> Writer<'t> {
    pub(crate) fn begin(connection: &'t Connection, now_unix_ms: u64) -> Result<Self, Error> {
        Ok(Self {
            connection,
            local: LocalReplica::read(connection)?,
            now_unix_ms,
            changed: BTreeSet::new(),
            stages_before: BTreeMap::new(),
            has_failed: false,
            captured: None,
        })
    }

    #[tracing::instrument(skip_all, fields(%book, page))]
    pub fn set_position(&mut self, book: BookId, page: u32) -> Result<(), Error> {
        self.set(LatestKey::BookPosition(book), &Value::Unsigned(page.into()))
    }

    #[tracing::instrument(skip_all, fields(%book, is_read))]
    pub fn set_read(&mut self, book: BookId, is_read: bool) -> Result<(), Error> {
        self.set(LatestKey::BookRead(book), &Value::Bool(is_read))
    }

    #[tracing::instrument(skip_all, fields(%book, page, is_bookmarked))]
    pub fn set_bookmark(
        &mut self,
        book: BookId,
        page: u32,
        is_bookmarked: bool,
    ) -> Result<(), Error> {
        let bookmark = BookmarkId::of(book, page);
        let (high, low) = book_halves(book);
        self.write_bookmark(BookmarkKey::BookHigh(bookmark), &Value::Unsigned(high))?;
        self.write_bookmark(BookmarkKey::BookLow(bookmark), &Value::Unsigned(low))?;
        self.write_bookmark(BookmarkKey::Page(bookmark), &Value::Unsigned(page.into()))?;
        self.write_bookmark(BookmarkKey::Deleted(bookmark), &Value::Bool(!is_bookmarked))?;
        if !is_bookmarked {
            self.guarded(|writer| {
                clear_note(writer.connection, writer.local.profile(), book, page)
            })?;
        }
        Ok(())
    }

    #[tracing::instrument(skip_all, fields(%book, page))]
    pub fn set_bookmark_note(&mut self, book: BookId, page: u32, text: &str) -> Result<(), Error> {
        self.guarded(|writer| {
            let Some(note) = BookmarkNote::from_edit(text)? else {
                return clear_note(writer.connection, writer.local.profile(), book, page);
            };
            if page >= crate::store::portable_backup::BOOKMARK_NOTE_PAGE_LIMIT {
                return Err(Error::BookmarkNotePageOutOfRange);
            }
            if !is_bookmarked(writer.connection, book, page)? {
                writer.set_bookmark(book, page, true)?;
            }
            put_note(
                writer.connection,
                writer.local.profile(),
                (book, page),
                &note,
            )
        })
    }

    pub fn bookmarked_pages(&self, book: BookId) -> Result<Vec<u32>, Error> {
        book_bookmarks(self.connection, book)
    }

    #[tracing::instrument(skip_all, fields(?key))]
    pub fn clear(&mut self, key: LatestKey) -> Result<(), Error> {
        self.set(key, &Value::Null)
    }

    #[tracing::instrument(skip_all, fields(%book, page))]
    pub fn raise_furthest(&mut self, book: BookId, page: u32) -> Result<(), Error> {
        let furthest = MaximumKey::BookFurthest(book);
        let class = MergeClass::Maximum { rank: page };
        self.write(furthest.into(), class, &Value::Unsigned(page.into()))
    }

    /// Copies the page, furthest page and read mark, with the bookmarks and their notes, to a book with no reading of its own.
    #[tracing::instrument(skip_all, fields(%from, %to))]
    pub fn carry_reading_state(&mut self, from: BookId, to: BookId) -> Result<(), Error> {
        if reading_state(self.connection, to)?.is_some() {
            return Ok(());
        }
        self.carry_bookmarks(from, to)?;
        let Some(state) = reading_state(self.connection, from)? else {
            return Ok(());
        };
        if let Some(page) = state.position_page {
            self.set_position(to, page)?;
        }
        if let Some(page) = state.furthest_page {
            self.raise_furthest(to, page)?;
        }
        if let Some(is_read) = state.is_read {
            self.set_read(to, is_read)?;
        }
        Ok(())
    }

    /// Copies the bookmarks and their notes for the pages `to` has, but none deleted there, unless it has bookmarks of its own.
    fn carry_bookmarks(&mut self, from: BookId, to: BookId) -> Result<(), Error> {
        if !self.bookmarked_pages(to)?.is_empty() {
            return Ok(());
        }
        let page_count = page_count_of(self.connection, to)?;
        let profile = self.local.profile();
        for page in self.bookmarked_pages(from)? {
            if page_count.is_some_and(|count| page >= count) || self.deleted_bookmark(to, page)? {
                continue;
            }
            self.set_bookmark(to, page, true)?;
            self.guarded(|writer| {
                note_at(writer.connection, profile, from, page)?.map_or(Ok(()), |note| {
                    put_note(writer.connection, profile, (to, page), &note)
                })
            })?;
        }
        Ok(())
    }

    fn deleted_bookmark(&self, book: BookId, page: u32) -> Result<bool, Error> {
        let deleted = BookmarkKey::Deleted(BookmarkId::of(book, page));
        Ok(matches!(
            self.value_before(deleted.into())?,
            undo::PriorValue::Written(Value::Bool(true))
        ))
    }

    pub fn is_read(&self, book: BookId) -> Result<bool, Error> {
        Ok(reading_state(self.connection, book)?.and_then(|state| state.is_read) == Some(true))
    }

    pub fn series_of(&self, book: BookId) -> Result<Option<SeriesId>, Error> {
        series_of_book(self.connection, book)
    }

    /// Records reading at `place` now, carrying on the latest session when it is of the same book and `continuity` allows, or else starting one.
    #[tracing::instrument(skip_all, fields(book = %place.book, page = place.page, ?continuity))]
    pub fn record_reading(
        &mut self,
        place: &SessionPlace,
        continuity: Continuity,
    ) -> Result<(), Error> {
        let at_ms = self.now_ms();
        self.guarded(|writer| session::record_reading(writer.connection, at_ms, place, continuity))
    }

    /// Ends the latest session now when it is of `book` and `continuity` allows, so time away from a book never counts as reading it.
    #[tracing::instrument(skip_all, fields(%book, ?continuity))]
    pub fn record_reading_stopped(
        &mut self,
        book: BookId,
        continuity: Continuity,
    ) -> Result<(), Error> {
        let at_ms = self.now_ms();
        self.guarded(|writer| {
            session::record_reading_stopped(writer.connection, at_ms, book, continuity)
        })
    }

    fn now_ms(&self) -> i64 {
        i64::try_from(self.now_unix_ms).unwrap_or(i64::MAX)
    }

    fn write_bookmark(&mut self, key: BookmarkKey, value: &Value) -> Result<(), Error> {
        self.write(key.into(), MergeClass::LastWriterWins, value)
    }

    fn set(&mut self, key: LatestKey, value: &Value) -> Result<(), Error> {
        self.write(key.into(), MergeClass::LastWriterWins, value)
    }

    fn write(&mut self, key: Key, class: MergeClass, value: &Value) -> Result<(), Error> {
        self.guarded(|writer| writer.merge(key, class, value))
    }

    /// Fails every later write and the commit once one write fails, so no job can keep half of one.
    fn guarded<T>(
        &mut self,
        write: impl FnOnce(&mut Self) -> Result<T, Error>,
    ) -> Result<T, Error> {
        if self.has_failed {
            return Err(Error::FailedWriteIgnored);
        }
        let written = write(self);
        self.has_failed = written.is_err();
        written
    }

    fn merge(&mut self, key: Key, class: MergeClass, value: &Value) -> Result<(), Error> {
        let before = self.captured_before(key)?;
        if matches!(&before, Some(undo::PriorValue::Written(written)) if written == value) {
            return Ok(());
        }
        self.merge_over(before, key, class, value)
    }

    /// Writes the value under a new stamp even where it is held already, which a captured write leaves out.
    fn renew(&mut self, key: LatestKey, value: &Value) -> Result<(), Error> {
        self.guarded(|writer| {
            let before = writer.captured_before(key.into())?;
            writer.merge_over(before, key.into(), MergeClass::LastWriterWins, value)
        })
    }

    fn captured_before(&self, key: Key) -> Result<Option<undo::PriorValue>, Error> {
        self.captured
            .is_some()
            .then(|| self.value_before(key))
            .transpose()
    }

    fn merge_over(
        &mut self,
        before: Option<undo::PriorValue>,
        key: Key,
        class: MergeClass,
        value: &Value,
    ) -> Result<(), Error> {
        let register = Register {
            class,
            stamp: self.local.stamp(self.now_unix_ms)?,
            value: value.to_cbor(),
        };
        let seq = self.local.next_seq();
        if let Some(book) = key.book() {
            self.note_stage_before(book)?;
        }
        if register::upsert(
            self.connection,
            &key.address(self.local.profile()),
            &register,
            seq,
        )? {
            projector::project(self.connection, key, value)?;
            self.local.advance_seq_saturating();
            self.changed.insert(key);
            if let (Some(fields), Some(before)) = (&mut self.captured, before) {
                match fields.entry(key) {
                    std::collections::btree_map::Entry::Occupied(mut stored) => {
                        stored.get_mut().after = register;
                    }
                    std::collections::btree_map::Entry::Vacant(entry) => {
                        entry.insert(undo::WrittenField {
                            before,
                            after: register,
                        });
                    }
                }
            }
        }
        Ok(())
    }

    fn note_stage_before(&mut self, book: BookId) -> Result<(), Error> {
        if self.stages_before.contains_key(&book) {
            return Ok(());
        }
        if let Some(stage) = stage_of(self.connection, book)? {
            self.stages_before.insert(book, stage);
        }
        Ok(())
    }

    fn is_recounted(&self) -> Result<bool, Error> {
        for (book, before) in &self.stages_before {
            if stage_of(self.connection, *book)? != Some(*before) {
                return Ok(true);
            }
        }
        Ok(false)
    }

    pub(crate) fn finish(self) -> Result<Changed, Error> {
        if self.has_failed {
            return Err(Error::FailedWriteIgnored);
        }
        self.local.save(self.connection)?;
        Ok(Changed::Registers {
            recounted: self.is_recounted()?,
            keys: self.changed,
        })
    }
}

fn stage_of(connection: &Connection, book: BookId) -> Result<Option<ReadingStage>, Error> {
    Ok(connection
        .prepare_cached(STAGE_OF_BOOK)?
        .query_row([book.as_bytes()], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?)
}

fn page_count_of(connection: &Connection, book: BookId) -> Result<Option<u32>, Error> {
    Ok(connection
        .prepare(PAGE_COUNT_OF_BOOK)?
        .query_row([book.as_bytes()], |row| row.get(0))
        .optional()?
        .flatten())
}

pub(crate) fn book_halves(book: BookId) -> (u64, u64) {
    let bytes = book.as_bytes();
    let half = |range: std::ops::Range<usize>| {
        let mut half = [0; 8];
        half.copy_from_slice(bytes.get(range).unwrap_or(&[0; 8]));
        u64::from_be_bytes(half)
    };
    (half(0..8), half(8..16))
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};

    use super::*;
    use crate::{
        Database,
        scratch::ScratchLibrary,
        store::{Clock, Store},
    };

    struct StoppedClock;

    impl Clock for StoppedClock {
        fn now_unix_ms(&self) -> u64 {
            0
        }
    }

    fn book(number: u32) -> BookId {
        BookId::local(
            &Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
        )
    }

    #[tokio::test]
    async fn takes_a_book_as_started_just_as_the_schema_s_started_column_does() {
        let scratch = ScratchLibrary::new("writer-started");
        let store = Store::new(Database::open(&scratch.config).unwrap(), StoppedClock);
        let mut states = Vec::new();
        for is_read in [None, Some(false), Some(true)] {
            for position_page in [None, Some(0), Some(3)] {
                for furthest_page in [None, Some(0), Some(3)] {
                    states.push((is_read, position_page, furthest_page));
                }
            }
        }
        store
            .write(move |writer| {
                for (number, (is_read, position_page, furthest_page)) in (1..).zip(states) {
                    if let Some(is_read) = is_read {
                        writer.set_read(book(number), is_read)?;
                    }
                    if let Some(page) = position_page {
                        writer.set_position(book(number), page)?;
                    }
                    if let Some(page) = furthest_page {
                        writer.raise_furthest(book(number), page)?;
                    }
                }
                Ok(())
            })
            .await
            .unwrap();

        let (rows, disagreeing): (u32, u32) = store
            .database()
            .read(|connection| {
                Ok(connection.query_row(
                    concat!(
                        "SELECT count(*), count(*) FILTER (WHERE (book_state.is_started IS 1) IS NOT (",
                        is_started!(),
                        " IS 1)) FROM book_state"
                    ),
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?)
            })
            .await
            .unwrap();

        assert_eq!((rows, disagreeing), (26, 0));
    }
}
