use std::fmt::Debug;

use omnileaf_sync_proto::{ProfileId, SeriesId};
use rusqlite::{Connection, Row};

use crate::{
    Error, adult_content::adult_content, hidden_file_types::hidden_file_types,
    library_listing::library_listing, library_tabs::library_tabs, library_view::library_view,
    limits::cleaned_name, store::series_edit::series_edits,
};

use super::{
    framing::MAX_LIBRARY_BACKUP_BYTES,
    model::{
        Bookmark, Category, CategoryMember, LibraryData, MAX_RECORDS, Preferences, Reading,
        SeriesEdit, Tag, TagMember,
    },
};

const READING: &str = "SELECT book_id, position_page, furthest_page, is_read
    FROM book_state WHERE coalesce(position_page, furthest_page, is_read) IS NOT NULL
    ORDER BY book_id";
const BOOKMARKS: &str = "SELECT book_id, page FROM book_bookmark ORDER BY book_id, page";
const CATEGORIES: &str = "SELECT category_id, name, position FROM category ORDER BY category_id";
const TAGS: &str = "SELECT tag_id, name FROM label_tag ORDER BY tag_id";
const CATEGORY_MEMBERS: &str = "SELECT series_id, membership.category_id
    FROM series_category AS membership JOIN category USING (category_id)
    ORDER BY series_id, membership.category_id";
const TAG_MEMBERS: &str = "SELECT series_id, membership.tag_id
    FROM series_label_tag AS membership JOIN label_tag USING (tag_id)
    ORDER BY series_id, membership.tag_id";
const EDITED_SERIES: &str = "SELECT series_id FROM series_edit ORDER BY series_id";
const TEXT_BYTES: &str =
    "SELECT coalesce((SELECT sum(length(CAST(name AS BLOB))) FROM category), 0)
    + coalesce((SELECT sum(length(CAST(name AS BLOB))) FROM label_tag), 0)
    + coalesce((SELECT sum(length(CAST(tab AS BLOB))) FROM library_tab), 0)
    + coalesce((SELECT sum(length(CAST(file_type AS BLOB))) FROM hidden_file_type), 0)
    + coalesce((SELECT sum(length(value)) FROM sync_register
        WHERE profile = ?1 AND entity = 'series' AND field GLOB 'meta.*'), 0)";

pub(super) fn read(connection: &Connection) -> Result<LibraryData, Error> {
    check_text_size(connection)?;
    Ok(LibraryData {
        reading: rows(connection, READING, |row| {
            let position: Option<u32> = row.get(1)?;
            let furthest: Option<u32> = row.get(2)?;
            Ok(Reading {
                book: id(row, 0)?,
                position,
                furthest: furthest.map(|furthest| position.map_or(furthest, |at| at.max(furthest))),
                read: row.get(3)?,
            })
        })?,
        bookmarks: rows(connection, BOOKMARKS, |row| {
            Ok(Bookmark {
                book: id(row, 0)?,
                page: row.get(1)?,
            })
        })?,
        categories: rows(connection, CATEGORIES, |row| {
            Ok(Category {
                id: id(row, 0)?,
                name: cleaned_name(&row.get::<_, String>(1)?),
                order: row.get(2)?,
            })
        })?,
        tags: rows(connection, TAGS, |row| {
            Ok(Tag {
                id: id(row, 0)?,
                name: cleaned_name(&row.get::<_, String>(1)?),
            })
        })?,
        category_members: rows(connection, CATEGORY_MEMBERS, |row| {
            Ok(CategoryMember {
                series: id(row, 0)?,
                category: id(row, 1)?,
            })
        })?,
        tag_members: rows(connection, TAG_MEMBERS, |row| {
            Ok(TagMember {
                series: id(row, 0)?,
                tag: id(row, 1)?,
            })
        })?,
        series_edits: read_series_edits(connection)?,
        preferences: Preferences {
            view: library_view(connection)?,
            listing: library_listing(connection)?,
            adult_content: adult_content(connection)?,
            tabs: library_tabs(connection)?,
            hidden_file_types: hidden_file_types(connection)?,
        },
    })
}

fn read_series_edits(connection: &Connection) -> Result<Vec<SeriesEdit>, Error> {
    let mut edits = Vec::new();
    for series in rows(connection, EDITED_SERIES, |row| id::<SeriesId>(row, 0))? {
        let found = series_edits(connection, series)?.normalized();
        if !found.is_empty() {
            edits.push(SeriesEdit {
                series,
                edits: found,
            });
        }
    }
    Ok(edits)
}

fn check_text_size(connection: &Connection) -> Result<(), Error> {
    let bytes: u64 = connection.query_row(TEXT_BYTES, [ProfileId::shared().as_bytes()], |row| {
        row.get(0)
    })?;
    if usize::try_from(bytes).map_or(true, |bytes| bytes > MAX_LIBRARY_BACKUP_BYTES) {
        return Err(Error::PortableBackupTooLarge);
    }
    Ok(())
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

fn rows<T>(
    connection: &Connection,
    sql: &str,
    read: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>, Error> {
    let mut statement = connection.prepare(sql)?;
    let mut result = Vec::new();
    for entry in statement.query_map([], read)? {
        if result.len() == MAX_RECORDS {
            return Err(Error::PortableBackupTooLarge);
        }
        result.push(entry?);
    }
    Ok(result)
}
