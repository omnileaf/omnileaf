use std::collections::BTreeMap;

use omnileaf_sync_proto::{BookId, BookmarkId, MergeClass, ProfileId, Register, Value};
use rusqlite::{Connection, Transaction};

use crate::{
    Error,
    adult_content::set_adult_content,
    hidden_file_types::hide_file_type,
    history::replace_hidden_history,
    library_listing::set_library_listing,
    library_tabs::set_library_tabs,
    library_view::set_library_view,
    store::{
        BookmarkKey, CoverPicture, Key, LabelKey, LatestKey, MaximumKey, RemovalKey, SeriesEditKey,
        key::{Address, read_inheritance_address},
        local::{LocalReplica, current_profile},
        register, series_cover,
        series_edit::{encode_people_keeping_unread, encode_tags},
        session::{SessionInsertion, replace_sessions},
        writer::book_halves,
    },
};

use super::model::{History, LibraryData, NotedBookmark, Preferences};

pub(super) fn replace_notes(
    connection: &Connection,
    profile: ProfileId,
    notes: &[NotedBookmark],
) -> Result<(), Error> {
    connection.execute(
        "DELETE FROM book_bookmark_note WHERE profile = ?1",
        [profile.as_bytes()],
    )?;
    let mut insert = connection.prepare(
        "INSERT INTO book_bookmark_note (profile, book_id, page, note) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for note in notes {
        insert.execute((
            profile.as_bytes(),
            note.place.book.as_bytes(),
            note.place.page,
            note.note.as_str(),
        ))?;
    }
    Ok(())
}

/// Keeps the pictures of the covers about to be restored, before anything shows them; those no series shows are let go of once it does.
pub(super) fn keep_cover_pictures(
    connection: &Connection,
    pictures: Vec<CoverPicture>,
) -> Result<(), Error> {
    pictures
        .into_iter()
        .try_for_each(|picture| series_cover::keep(connection, &picture))
}

const CLEAR_PREFERENCES: &str = "DELETE FROM library_view;
    DELETE FROM library_listing;
    DELETE FROM adult_content;
    DELETE FROM hidden_file_type;";
const SHARED_READ_MARKS: &str = "SELECT id FROM sync_register
    WHERE profile = ?1 AND entity = 'book' AND field = 'read'";
const PORTABLE_REGISTERS: &str = "SELECT profile, entity, id, field FROM sync_register
    WHERE profile IN (?1, ?2) AND (profile, entity, id, field) > (?3, ?4, ?5, ?6)
    ORDER BY profile, entity, id, field LIMIT ?7";
const CLEARED_AT_ONCE: usize = 10_000;

type RegisterKey = (Vec<u8>, String, Vec<u8>, String);

pub(super) fn clear_registers(connection: &Connection, clears_removals: bool) -> Result<(), Error> {
    let mut after: RegisterKey = (Vec::new(), String::new(), Vec::new(), String::new());
    loop {
        let (remove, read) = portable_addresses(connection, &mut after, clears_removals)?;
        for address in remove {
            register::remove(connection, &address)?;
        }
        if read < CLEARED_AT_ONCE {
            return Ok(());
        }
    }
}

fn portable_addresses(
    connection: &Connection,
    after: &mut RegisterKey,
    clears_removals: bool,
) -> Result<(Vec<Address>, usize), Error> {
    let profile = ProfileId::default_profile();
    let mut statement = connection.prepare_cached(PORTABLE_REGISTERS)?;
    let mut records = statement.query((
        profile.as_bytes(),
        ProfileId::shared().as_bytes(),
        &after.0,
        &after.1,
        &after.2,
        &after.3,
        i64::try_from(CLEARED_AT_ONCE).unwrap_or(i64::MAX),
    ))?;
    let mut remove = Vec::new();
    let mut read = 0;
    while let Some(row) = records.next()? {
        read += 1;
        let scope: [u8; 16] = row.get(0)?;
        let entity: String = row.get(1)?;
        let id: [u8; 16] = row.get(2)?;
        let field: String = row.get(3)?;
        *after = (scope.to_vec(), entity.clone(), id.to_vec(), field.clone());
        if &scope == profile.as_bytes() && entity == "book" && field == "read.inherited" {
            let book = BookId::try_from(id.as_slice()).map_err(|_| Error::BackupDamaged)?;
            remove.push(read_inheritance_address(profile, book));
        } else if let Ok(Some(key)) = Key::stored(&entity, &id, &field)
            && (clears_removals || !matches!(key, Key::Removal(_)))
        {
            let address = key.address(profile);
            if address.profile.as_bytes() == &scope {
                remove.push(address);
            }
        }
    }
    Ok((remove, read))
}

pub(super) fn write_registers(
    transaction: &Transaction<'_>,
    data: &LibraryData,
    now: u64,
) -> Result<(), Error> {
    let mut local = LocalReplica::read(transaction)?;
    let mut set = |key: Key, class: MergeClass, value: Value| {
        let address = key.address(local.profile());
        let saved = Register {
            class,
            stamp: local.stamp(now)?,
            value: value.to_cbor(),
        };
        register::upsert(transaction, &address, &saved, local.next_seq())?;
        local.advance_seq_saturating();
        Ok::<_, Error>(())
    };
    write_reading(transaction, data, &mut set)?;
    let mut set = |key: Key, value: Value| set(key, MergeClass::LastWriterWins, value);
    for category in &data.categories {
        set(
            LabelKey::CategoryName(category.id).into(),
            Value::Text(category.name.clone()),
        )?;
        set(
            LabelKey::CategoryOrder(category.id).into(),
            Value::Unsigned(category.order),
        )?;
    }
    for tag in &data.tags {
        set(
            LabelKey::TagName(tag.id).into(),
            Value::Text(tag.name.clone()),
        )?;
    }
    for member in &data.category_members {
        let key = LabelKey::SeriesCategory {
            series: member.series,
            category: member.category,
        };
        set(key.into(), Value::Bool(true))?;
    }
    for member in &data.tag_members {
        let key = LabelKey::SeriesTag {
            series: member.series,
            tag: member.tag,
        };
        set(key.into(), Value::Bool(true))?;
    }
    for edit in &data.series_edits {
        let (series, edits) = (edit.series, &edit.edits);
        if let Some(title) = &edits.title {
            set(
                SeriesEditKey::Title(series).into(),
                Value::Text(title.clone()),
            )?;
        }
        if let Some(summary) = &edits.summary {
            set(
                SeriesEditKey::Summary(series).into(),
                Value::Text(summary.clone()),
            )?;
        }
        if let Some(people) = &edits.people {
            set(
                SeriesEditKey::People(series).into(),
                Value::Text(encode_people_keeping_unread(people, "")),
            )?;
        }
        if let Some(tags) = &edits.tags {
            set(
                SeriesEditKey::Tags(series).into(),
                Value::Text(encode_tags(tags)),
            )?;
        }
        if edits.is_adult {
            set(SeriesEditKey::Adult(series).into(), Value::Bool(true))?;
        }
    }
    for cover in &data.covers {
        set(
            SeriesEditKey::Cover(cover.series).into(),
            cover.value.clone(),
        )?;
    }
    for &book in data.removed.iter().flatten() {
        set(RemovalKey::Removed(book).into(), Value::Bool(true))?;
    }
    local.save(transaction)
}

fn write_reading(
    transaction: &Transaction<'_>,
    data: &LibraryData,
    set: &mut impl FnMut(Key, MergeClass, Value) -> Result<(), Error>,
) -> Result<(), Error> {
    let latest = MergeClass::LastWriterWins;
    let mut marks: BTreeMap<[u8; 16], Option<bool>> = transaction
        .prepare(SHARED_READ_MARKS)?
        .query_map([ProfileId::shared().as_bytes()], |row| {
            Ok((row.get(0)?, None))
        })?
        .collect::<Result<_, _>>()?;
    for reading in &data.reading {
        if let Some(page) = reading.position {
            set(
                LatestKey::BookPosition(reading.book).into(),
                latest,
                Value::Unsigned(page.into()),
            )?;
        }
        if let Some(page) = reading.furthest {
            set(
                MaximumKey::BookFurthest(reading.book).into(),
                MergeClass::Maximum { rank: page },
                Value::Unsigned(page.into()),
            )?;
        }
        if reading.read.is_some() {
            marks.insert(*reading.book.as_bytes(), reading.read);
        }
    }
    for (book, mark) in marks {
        let book = BookId::try_from(book.as_slice()).map_err(|_| Error::BackupDamaged)?;
        let key = LatestKey::BookRead(book).into();
        set(key, latest, mark.map_or(Value::Null, Value::Bool))?;
    }
    for bookmark in &data.bookmarks {
        let id = BookmarkId::of(bookmark.book, bookmark.page);
        let (high, low) = book_halves(bookmark.book);
        for (key, value) in [
            (BookmarkKey::BookHigh(id), Value::Unsigned(high)),
            (BookmarkKey::BookLow(id), Value::Unsigned(low)),
            (BookmarkKey::Page(id), Value::Unsigned(bookmark.page.into())),
            (BookmarkKey::Deleted(id), Value::Bool(false)),
        ] {
            set(key.into(), latest, value)?;
        }
    }
    Ok(())
}

pub(super) fn write_preferences(
    transaction: &Transaction<'_>,
    preferences: &Preferences,
) -> Result<(), Error> {
    transaction.execute_batch(CLEAR_PREFERENCES)?;
    if let Some(view) = &preferences.view {
        set_library_view(transaction, view)?;
    }
    if let Some(listing) = &preferences.listing {
        set_library_listing(transaction, listing)?;
    }
    if let Some(content) = &preferences.adult_content {
        set_adult_content(transaction, content)?;
    }
    for file_type in &preferences.hidden_file_types {
        hide_file_type(transaction, file_type)?;
    }
    set_library_tabs(transaction, &preferences.tabs)
}

pub(super) fn replace_history(
    transaction: &Transaction<'_>,
    history: &History,
    insertion: SessionInsertion,
) -> Result<(), Error> {
    let profile = current_profile(transaction)?;
    replace_sessions(transaction, profile, &history.sessions, insertion)?;
    let hidden: Vec<_> = history
        .hidden
        .iter()
        .map(|hidden| (hidden.book, hidden.hidden_at_ms))
        .collect();
    replace_hidden_history(transaction, &hidden, history.cleared_at_ms)
}
