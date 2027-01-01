use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Debug,
};

use omnileaf_sync_proto::{ChosenCover, PictureName, ProfileId, SeriesId, Value};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::{
    Error,
    adult_content::adult_content,
    catalog::{RootKind, RootLocator, shown_root_name, stored_root, stored_root_columns},
    hidden_file_types::hidden_file_types,
    library_listing::library_listing,
    library_tabs::library_tabs,
    library_view::library_view,
    store::{
        BookmarkNote, CoverPicture, Key, LabelKey, SeriesEditKey, cover_picture,
        series_carry::taken_off_since, series_edit::series_edits,
    },
};

use super::{
    model::{
        Bookmark, Category, CategoryMember, Cover, FolderHint, FolderKind, HiddenBook, History,
        LibraryData, NotedBookmark, Preferences, Reading, SeriesEdit, Session, Tag, TagMember,
        is_drawn_cover,
    },
    v2::{
        cover_picture_wire_bytes,
        limits::{
            MOST_BOOKMARKS, MOST_CATEGORIES, MOST_COVER_PICTURES, MOST_COVER_PICTURES_BYTES,
            MOST_COVERS, MOST_FOLDERS, MOST_HIDDEN_FROM_HISTORY, MOST_MEMBERS, MOST_NAME_BYTES,
            MOST_READING, MOST_REMOVED_BOOKS, MOST_SERIES_EDITS, MOST_TAGS,
        },
        rules::{cleaned, cleaned_within},
    },
};

const READING: &str = "SELECT book_id, position_page, furthest_page, is_read
    FROM book_state WHERE coalesce(position_page, furthest_page, is_read) IS NOT NULL
    ORDER BY book_id";
const BOOKMARKS: &str = "SELECT book_id, page FROM book_bookmark ORDER BY book_id, page";
const NOTES: &str = "SELECT book_id, page, note FROM book_bookmark_note
    WHERE profile = (SELECT profile FROM sync_local) ORDER BY book_id, page";
const CATEGORIES: &str = "SELECT category_id, name, position FROM category ORDER BY category_id";
const TAGS: &str = "SELECT tag_id, name FROM label_tag ORDER BY tag_id";
const CATEGORY_MEMBERS: &str = "SELECT series_id, membership.category_id
    FROM series_category AS membership JOIN category USING (category_id)
    ORDER BY series_id, membership.category_id";
const TAG_MEMBERS: &str = "SELECT series_id, membership.tag_id
    FROM series_label_tag AS membership JOIN label_tag USING (tag_id)
    ORDER BY series_id, membership.tag_id";
const EDITED_SERIES: &str = "SELECT series_id FROM series_edit ORDER BY series_id";
const COVERS: &str = "SELECT id, value FROM sync_register
    WHERE profile = ?1 AND entity = 'series' AND field = 'cover' ORDER BY id";
const PICTURE_BYTES: &str = "SELECT length(jpeg) FROM series_cover_picture WHERE name = ?1";
const NEWEST_SESSIONS: &str = "SELECT book_id, started_at_ms, ended_at_ms, utc_offset_minutes,
        first_page, page, page_count
    FROM reading_session WHERE profile = ?1 ORDER BY started_at_ms DESC, id DESC LIMIT ?2";
const SESSION_COUNT: &str = "SELECT count(*) FROM reading_session WHERE profile = ?1";
const HIDDEN_FROM_HISTORY: &str =
    "SELECT book_id, hidden_at_ms FROM history_hidden ORDER BY book_id";
const HISTORY_CLEARED: &str = "SELECT cleared_at_ms FROM history_cleared WHERE id = 1";
const REMOVED_BOOKS: &str = "SELECT book_id FROM book_removed ORDER BY book_id";
const FOLDERS: &str = concat!(
    "SELECT ",
    stored_root_columns!(),
    " FROM library_root ORDER BY id"
);

/// The library's data, and what stays out of a backup because its format can't hold it.
pub(super) struct Read {
    pub(super) data: LibraryData,
    pub(super) sessions_left_out: u64,
    pub(super) covers_left_out: u32,
}

/// Reads the library's data with its newest `most_sessions` sessions, all but the pictures of its covers.
pub(super) fn read(
    connection: &Connection,
    profile: ProfileId,
    most_sessions: usize,
    budget: u64,
) -> Result<Read, Error> {
    let (history, sessions_left_out) = read_history(connection, profile, most_sessions)?;
    let taken_off = taken_off_since(connection, profile)?;
    let (covers, covers_left_out) = read_covers(connection, &taken_off)?;
    let data = LibraryData {
        reading: rows(connection, READING, MOST_READING, |row| {
            let position: Option<u32> = row.get(1)?;
            let furthest: Option<u32> = row.get(2)?;
            Ok(Reading {
                book: id(row, 0)?,
                position,
                furthest: furthest.map(|furthest| position.map_or(furthest, |at| at.max(furthest))),
                read: row.get(3)?,
            })
        })?,
        bookmarks: rows(connection, BOOKMARKS, MOST_BOOKMARKS, |row| {
            Ok(Bookmark {
                book: id(row, 0)?,
                page: row.get(1)?,
            })
        })?,
        notes: read_notes(connection, budget)?,
        categories: rows(connection, CATEGORIES, MOST_CATEGORIES, |row| {
            Ok(Category {
                id: id(row, 0)?,
                name: cleaned(&row.get::<_, String>(1)?),
                order: row.get(2)?,
            })
        })?,
        tags: rows(connection, TAGS, MOST_TAGS, |row| {
            Ok(Tag {
                id: id(row, 0)?,
                name: cleaned(&row.get::<_, String>(1)?),
            })
        })?,
        category_members: read_category_members(connection, &taken_off)?,
        tag_members: read_tag_members(connection, &taken_off)?,
        series_edits: read_series_edits(connection, &taken_off)?,
        covers,
        cover_pictures: Vec::new(),
        preferences: Preferences {
            view: library_view(connection)?,
            listing: library_listing(connection)?,
            adult_content: adult_content(connection)?,
            tabs: library_tabs(connection)?,
            hidden_file_types: hidden_file_types(connection)?,
        },
        history: Some(history),
        removed: Some(rows(
            connection,
            REMOVED_BOOKS,
            MOST_REMOVED_BOOKS,
            |row| id(row, 0),
        )?),
        folders: read_folders(connection)?,
    };
    Ok(Read {
        data,
        sessions_left_out,
        covers_left_out,
    })
}

fn read_history(
    connection: &Connection,
    profile: ProfileId,
    most_sessions: usize,
) -> Result<(History, u64), Error> {
    let mut statement = connection.prepare(NEWEST_SESSIONS)?;
    let one_more = i64::try_from(most_sessions.saturating_add(1)).unwrap_or(i64::MAX);
    let mut found = statement.query(params![profile.as_bytes(), one_more])?;
    let mut sessions = Vec::new();
    while let Some(row) = found.next()? {
        sessions.push(Session {
            book: id(row, 0)?,
            started_at_ms: row.get(1)?,
            ended_at_ms: row.get(2)?,
            utc_offset_minutes: row.get(3)?,
            first_page: row.get(4)?,
            page: row.get(5)?,
            page_count: row.get(6)?,
        });
    }
    sessions.reverse();
    let mut history = History {
        sessions,
        hidden: rows(
            connection,
            HIDDEN_FROM_HISTORY,
            MOST_HIDDEN_FROM_HISTORY,
            |row| {
                Ok(HiddenBook {
                    book: id(row, 0)?,
                    hidden_at_ms: row.get(1)?,
                })
            },
        )?,
        cleared_at_ms: connection
            .query_row(HISTORY_CLEARED, [], |row| row.get(0))
            .optional()?,
    };
    if history.sessions.len() <= most_sessions {
        return Ok((history, 0));
    }
    history.leave_out_oldest(history.sessions.len() - most_sessions);
    let all: u64 = connection.query_row(SESSION_COUNT, [profile.as_bytes()], |row| row.get(0))?;
    Ok((
        history,
        all.saturating_sub(u64::try_from(most_sessions).unwrap_or(u64::MAX)),
    ))
}

pub(super) fn read_folders(connection: &Connection) -> Result<Vec<FolderHint>, Error> {
    rows(connection, FOLDERS, MOST_FOLDERS, |row| {
        let root = stored_root(row)?;
        Ok(FolderHint {
            kind: match root.kind {
                RootKind::Home => FolderKind::Home,
                RootKind::Linked => FolderKind::Linked,
            },
            name: cleaned_within(&shown_root_name(&root.locator), MOST_NAME_BYTES),
            place: cleaned_within(&folder_place(&root.locator), MOST_NAME_BYTES),
        })
    })
}

/// Where a folder was: an Android folder's place, and nothing for a path, whose folders could name the person.
fn folder_place(locator: &RootLocator) -> String {
    match locator {
        RootLocator::AndroidTree(tree) => tree.place().to_owned(),
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => String::new(),
    }
}

fn read_category_members(
    connection: &Connection,
    taken_off: &BTreeSet<Key>,
) -> Result<Vec<CategoryMember>, Error> {
    let mut members = rows(connection, CATEGORY_MEMBERS, MOST_MEMBERS, |row| {
        Ok(CategoryMember {
            series: id(row, 0)?,
            category: id(row, 1)?,
        })
    })?;
    members.retain(|member| {
        !taken_off.contains(&Key::Label(LabelKey::SeriesCategory {
            series: member.series,
            category: member.category,
        }))
    });
    Ok(members)
}

fn read_tag_members(
    connection: &Connection,
    taken_off: &BTreeSet<Key>,
) -> Result<Vec<TagMember>, Error> {
    let mut members = rows(connection, TAG_MEMBERS, MOST_MEMBERS, |row| {
        Ok(TagMember {
            series: id(row, 0)?,
            tag: id(row, 1)?,
        })
    })?;
    members.retain(|member| {
        !taken_off.contains(&Key::Label(LabelKey::SeriesTag {
            series: member.series,
            tag: member.tag,
        }))
    });
    Ok(members)
}

fn read_series_edits(
    connection: &Connection,
    taken_off: &BTreeSet<Key>,
) -> Result<Vec<SeriesEdit>, Error> {
    let is_kept = |key: SeriesEditKey| !taken_off.contains(&Key::SeriesEdit(key));
    let mut edits = Vec::new();
    for series in rows(connection, EDITED_SERIES, MOST_SERIES_EDITS, |row| {
        id::<SeriesId>(row, 0)
    })? {
        let mut found = series_edits(connection, series)?.normalized();
        found.title = found
            .title
            .filter(|_| is_kept(SeriesEditKey::Title(series)));
        found.summary = found
            .summary
            .filter(|_| is_kept(SeriesEditKey::Summary(series)));
        found.people = found
            .people
            .filter(|_| is_kept(SeriesEditKey::People(series)));
        found.tags = found.tags.filter(|_| is_kept(SeriesEditKey::Tags(series)));
        found.is_adult &= is_kept(SeriesEditKey::Adult(series));
        if !found.is_empty() {
            edits.push(SeriesEdit {
                series,
                edits: found,
            });
        }
    }
    Ok(edits)
}

/// Every cover chosen, also one whose picture is not here yet, and none of a series back to its own, with how many series hold a value no backup can.
fn read_covers(
    connection: &Connection,
    taken_off: &BTreeSet<Key>,
) -> Result<(Vec<Cover>, u32), Error> {
    let mut statement = connection.prepare(COVERS)?;
    let mut found = statement.query([ProfileId::shared().as_bytes()])?;
    let mut covers = Vec::new();
    let mut left_out = 0_u32;
    while let Some(row) = found.next()? {
        let series: SeriesId = id(row, 0)?;
        let value = Value::from_cbor(&row.get::<_, Vec<u8>>(1)?).ok();
        if value == Some(Value::Null)
            || taken_off.contains(&Key::SeriesEdit(SeriesEditKey::Cover(series)))
        {
            continue;
        }
        let Some(cover) = value.and_then(|value| Cover::new(series, &value)) else {
            left_out = left_out.saturating_add(1);
            continue;
        };
        if covers.len() == MOST_COVERS {
            return Err(Error::PortableBackupTooLarge);
        }
        covers.push(cover);
    }
    Ok((covers, left_out))
}

/// Reads the pictures of the covers that fit in `room`, the picked ones before those drawn from a page, which can be drawn again, and tells how many series go without theirs.
pub(super) fn read_cover_pictures(
    connection: &Connection,
    data: &mut LibraryData,
    mut room: u64,
) -> Result<u32, Error> {
    let mut series_of: BTreeMap<PictureName, (bool, u32)> = BTreeMap::new();
    for cover in &data.covers {
        if let Some(chosen) = cover.chosen() {
            let (is_from_page, series) = series_of.entry(chosen.picture()).or_insert((true, 0));
            *is_from_page &= matches!(chosen, ChosenCover::Page { .. });
            *series += 1;
        }
    }
    let mut wanted: Vec<_> = series_of.into_iter().collect();
    wanted.sort_by_key(|&(name, (is_from_page, _))| (is_from_page, name));
    let mut bytes_left = MOST_COVER_PICTURES_BYTES;
    let mut left_out = 0_u32;
    let mut size_of = connection.prepare(PICTURE_BYTES)?;
    for (name, (_, series)) in wanted {
        let Some(bytes) = size_of
            .query_row([name.as_bytes()], |row| row.get::<_, u64>(0))
            .optional()?
        else {
            continue;
        };
        let taken = cover_picture_wire_bytes(bytes);
        let has_room =
            bytes <= bytes_left && taken <= room && data.cover_pictures.len() < MOST_COVER_PICTURES;
        let picture = if has_room {
            cover_picture(connection, name)?
                .and_then(|jpeg| CoverPicture::named(name, jpeg).ok())
                .filter(is_drawn_cover)
        } else {
            None
        };
        if let Some(picture) = picture {
            bytes_left -= bytes;
            room -= taken;
            data.cover_pictures.push(picture);
        } else {
            left_out = left_out.saturating_add(series);
        }
    }
    data.cover_pictures.sort_by_key(CoverPicture::name);
    Ok(left_out)
}

fn id<T>(row: &Row<'_>, column: usize) -> rusqlite::Result<T>
where
    T: for<'a> TryFrom<&'a [u8]>,
    for<'a> <T as TryFrom<&'a [u8]>>::Error: Debug,
{
    let bytes: Vec<u8> = row.get(column)?;
    T::try_from(bytes.as_slice()).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            column,
            rusqlite::types::Type::Blob,
            format!("{error:?}").into(),
        )
    })
}

fn read_notes(connection: &Connection, mut budget: u64) -> Result<Vec<NotedBookmark>, Error> {
    let mut statement = connection.prepare(NOTES)?;
    let mut rows = statement.query([])?;
    let mut notes = Vec::new();
    while let Some(row) = rows.next()? {
        if notes.len() == MOST_BOOKMARKS {
            return Err(Error::PortableBackupTooLarge);
        }
        let page = row.get(1)?;
        let text = row
            .get_ref(2)?
            .as_str()
            .map_err(|_| Error::PortableBackupUnwritable)?;
        budget = budget
            .checked_sub(super::v2::note_wire_bytes(page, text.len()))
            .ok_or(Error::PortableBackupTooLarge)?;
        notes.push(NotedBookmark {
            place: Bookmark {
                book: id(row, 0)?,
                page,
            },
            note: BookmarkNote::from_stored(text.to_owned()),
        });
    }
    Ok(notes)
}

fn rows<T>(
    connection: &Connection,
    sql: &str,
    most: usize,
    read: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>, Error> {
    let mut statement = connection.prepare(sql)?;
    let mut result = Vec::new();
    for entry in statement.query_map([], read)? {
        if result.len() == most {
            return Err(Error::PortableBackupTooLarge);
        }
        result.push(entry?);
    }
    Ok(result)
}
