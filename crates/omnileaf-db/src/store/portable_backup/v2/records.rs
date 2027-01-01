use omnileaf_imaging::{has_bare_cover_form, is_bare_cover};
use omnileaf_sync_proto::{CategoryId, ChosenCover, PictureName, ProfileId, Value};

use crate::{
    adult_content::StoredAdultContent,
    catalog::{SeriesFilter, SeriesListing, SeriesSort},
    library_tabs::{StoredTab, TabPlace},
    library_view::{OnCovers, StoredLibraryView},
    store::{
        BookmarkNote, CoverPicture,
        series_edit::{EditedPerson, SeriesEdits},
    },
};

use super::{
    codes,
    header::{BackupHeader, RecordCounts},
    kind::counted,
    limits::{
        MOST_APP_VERSION_BYTES, MOST_DEVICE_BYTES, MOST_FILE_TYPE_BYTES, MOST_HIDDEN_FILE_TYPES,
        MOST_LISTED_NAMES, MOST_NAME_BYTES, MOST_NOTE_BYTES, MOST_ROLES, MOST_SUMMARY_BYTES,
        MOST_TABS, MOST_TIME_MS, MOST_UTC_OFFSET_MINUTES,
    },
    rules::{is_clean_name, is_clean_text},
    wire::{Body, ID_BYTES, ReadFailure, put_optional_page, put_signed, put_text, put_varint},
};

use super::super::model::{
    Bookmark, Category, CategoryMember, Cover, FolderHint, HiddenBook, NotedBookmark, Preferences,
    Reading, SeriesEdit, Session, Tag, TagMember,
};

const HAS_TITLE: u8 = 1;
const HAS_SUMMARY: u8 = 1 << 1;
const HAS_PEOPLE: u8 = 1 << 2;
const HAS_TAGS: u8 = 1 << 3;
const IS_ADULT: u8 = 1 << 4;
const EDIT_FLAGS: u8 = HAS_TITLE | HAS_SUMMARY | HAS_PEOPLE | HAS_TAGS | IS_ADULT;
const COUNTS_WITHHELD: u8 = 0;
const COUNTS_TOLD: u8 = 1;
const ABSENT: u8 = 0;
const PRESENT: u8 = 1;
const TAB_ALL: u8 = 0;
const TAB_NEW_CHAPTERS: u8 = 1;
const TAB_CATEGORY: u8 = 2;
const VIEW_SWITCHES: usize = 11;

pub(super) fn put_header(out: &mut Vec<u8>, header: &BackupHeader, format: u8) {
    put_text(out, &header.app_version);
    put_varint(out, header.made_at_ms);
    put_signed(out, i64::from(header.utc_offset_minutes));
    put_text(out, &header.device);
    out.extend_from_slice(header.profile.as_bytes());
    out.push(header.level);
    match &header.counts {
        None => out.push(COUNTS_WITHHELD),
        Some(counts) => {
            out.push(COUNTS_TOLD);
            for kind in counted(format) {
                put_varint(out, u64::from(counts.of(kind)));
            }
        }
    }
}

pub(super) fn header(body: &mut Body<'_>, format: u8) -> Result<BackupHeader, ReadFailure> {
    let app_version = body.text(MOST_APP_VERSION_BYTES)?;
    let made_at_ms = body.varint()?;
    let utc_offset_minutes = i16::try_from(body.signed()?).map_err(|_| ReadFailure::Damaged)?;
    let device = body.text(MOST_DEVICE_BYTES)?;
    let profile: ProfileId = body.id()?;
    let level = body.byte()?;
    let counts = match body.byte()? {
        COUNTS_WITHHELD => None,
        COUNTS_TOLD => {
            let mut counts = RecordCounts::default();
            for kind in counted(format) {
                if let Some(count) = counts.of_mut(kind) {
                    *count = body.u32()?;
                }
            }
            Some(counts)
        }
        _ => return Err(ReadFailure::Damaged),
    };
    let is_valid = is_clean_text(&app_version, MOST_APP_VERSION_BYTES)
        && is_clean_text(&device, MOST_DEVICE_BYTES)
        && i64::try_from(made_at_ms).is_ok_and(|at_ms| at_ms <= MOST_TIME_MS)
        && (-MOST_UTC_OFFSET_MINUTES..=MOST_UTC_OFFSET_MINUTES).contains(&utc_offset_minutes);
    if !is_valid {
        return Err(ReadFailure::Damaged);
    }
    Ok(BackupHeader {
        app_version,
        made_at_ms,
        utc_offset_minutes,
        device,
        profile,
        level,
        counts,
    })
}

pub(super) fn put_reading(out: &mut Vec<u8>, reading: &Reading) {
    out.extend_from_slice(reading.book.as_bytes());
    put_optional_page(out, reading.position);
    put_optional_page(out, reading.furthest);
    out.push(match reading.read {
        None => 0,
        Some(false) => 1,
        Some(true) => 2,
    });
}

pub(super) fn reading(body: &mut Body<'_>) -> Result<Reading, ReadFailure> {
    Ok(Reading {
        book: body.book()?,
        position: body.optional_page()?,
        furthest: body.optional_page()?,
        read: match body.byte()? {
            0 => None,
            1 => Some(false),
            2 => Some(true),
            _ => return Err(ReadFailure::Damaged),
        },
    })
}

pub(super) fn put_bookmark(out: &mut Vec<u8>, bookmark: &Bookmark) {
    out.extend_from_slice(bookmark.book.as_bytes());
    put_varint(out, u64::from(bookmark.page));
}

pub(super) fn bookmark(body: &mut Body<'_>) -> Result<Bookmark, ReadFailure> {
    Ok(Bookmark {
        book: body.book()?,
        page: body.u32()?,
    })
}

pub(super) fn put_note(out: &mut Vec<u8>, note: &NotedBookmark) {
    put_bookmark(out, &note.place);
    put_text(out, note.note.as_str());
}

pub(super) fn note(body: &mut Body<'_>) -> Result<NotedBookmark, ReadFailure> {
    let place = bookmark(body)?;
    let text = body.text(MOST_NOTE_BYTES)?;
    Ok(NotedBookmark {
        place,
        note: BookmarkNote::from_stored(text),
    })
}

/// Writes a session's start as the difference from the start before it, which keeps sorted history small.
pub(super) fn put_session(out: &mut Vec<u8>, session: &Session, previous_start: i64) {
    out.extend_from_slice(session.book.as_bytes());
    put_signed(out, session.started_at_ms.saturating_sub(previous_start));
    put_varint(
        out,
        session
            .ended_at_ms
            .saturating_sub(session.started_at_ms)
            .unsigned_abs(),
    );
    put_signed(out, i64::from(session.utc_offset_minutes));
    put_optional_page(out, session.first_page);
    put_varint(out, u64::from(session.page));
    put_varint(out, u64::from(session.page_count));
}

pub(super) fn session(body: &mut Body<'_>, previous_start: i64) -> Result<Session, ReadFailure> {
    let book = body.book()?;
    let started_at_ms = previous_start
        .checked_add(body.signed()?)
        .ok_or(ReadFailure::Damaged)?;
    let ended_at_ms = i64::try_from(body.varint()?)
        .ok()
        .and_then(|lasted| started_at_ms.checked_add(lasted))
        .ok_or(ReadFailure::Damaged)?;
    Ok(Session {
        book,
        started_at_ms,
        ended_at_ms,
        utc_offset_minutes: i16::try_from(body.signed()?).map_err(|_| ReadFailure::Damaged)?,
        first_page: body.optional_page()?,
        page: body.u32()?,
        page_count: body.u32()?,
    })
}

pub(super) fn put_hidden(out: &mut Vec<u8>, hidden: &HiddenBook) {
    out.extend_from_slice(hidden.book.as_bytes());
    put_signed(out, hidden.hidden_at_ms);
}

pub(super) fn hidden(body: &mut Body<'_>) -> Result<HiddenBook, ReadFailure> {
    Ok(HiddenBook {
        book: body.book()?,
        hidden_at_ms: body.signed()?,
    })
}

pub(super) fn put_cleared(out: &mut Vec<u8>, cleared_at_ms: i64) {
    put_signed(out, cleared_at_ms);
}

pub(super) fn cleared(body: &mut Body<'_>) -> Result<i64, ReadFailure> {
    body.signed()
}

pub(super) fn put_category(out: &mut Vec<u8>, category: &Category) {
    out.extend_from_slice(category.id.as_bytes());
    put_varint(out, category.order);
    put_text(out, &category.name);
}

pub(super) fn category(body: &mut Body<'_>) -> Result<Category, ReadFailure> {
    Ok(Category {
        id: body.id()?,
        order: body.varint()?,
        name: name(body)?,
    })
}

pub(super) fn put_tag(out: &mut Vec<u8>, tag: &Tag) {
    out.extend_from_slice(tag.id.as_bytes());
    put_text(out, &tag.name);
}

pub(super) fn tag(body: &mut Body<'_>) -> Result<Tag, ReadFailure> {
    Ok(Tag {
        id: body.id()?,
        name: name(body)?,
    })
}

pub(super) fn put_category_member(out: &mut Vec<u8>, member: &CategoryMember) {
    out.extend_from_slice(member.series.as_bytes());
    out.extend_from_slice(member.category.as_bytes());
}

pub(super) fn category_member(body: &mut Body<'_>) -> Result<CategoryMember, ReadFailure> {
    Ok(CategoryMember {
        series: body.id()?,
        category: body.id()?,
    })
}

pub(super) fn put_tag_member(out: &mut Vec<u8>, member: &TagMember) {
    out.extend_from_slice(member.series.as_bytes());
    out.extend_from_slice(member.tag.as_bytes());
}

pub(super) fn tag_member(body: &mut Body<'_>) -> Result<TagMember, ReadFailure> {
    Ok(TagMember {
        series: body.id()?,
        tag: body.id()?,
    })
}

pub(super) fn put_series_edit(out: &mut Vec<u8>, edit: &SeriesEdit) {
    let edits = &edit.edits;
    out.extend_from_slice(edit.series.as_bytes());
    let mut flags = 0;
    for (has, flag) in [
        (edits.title.is_some(), HAS_TITLE),
        (edits.summary.is_some(), HAS_SUMMARY),
        (edits.people.is_some(), HAS_PEOPLE),
        (edits.tags.is_some(), HAS_TAGS),
        (edits.is_adult, IS_ADULT),
    ] {
        if has {
            flags |= flag;
        }
    }
    out.push(flags);
    if let Some(title) = &edits.title {
        put_text(out, title);
    }
    if let Some(summary) = &edits.summary {
        put_text(out, summary);
    }
    if let Some(people) = &edits.people {
        put_varint(out, people.len() as u64);
        for person in people {
            put_text(out, &person.name);
            put_varint(out, person.roles.len() as u64);
            out.extend(person.roles.iter().map(|&role| codes::role::byte(role)));
        }
    }
    if let Some(tags) = &edits.tags {
        put_varint(out, tags.len() as u64);
        for tag in tags {
            put_text(out, tag);
        }
    }
}

pub(super) fn series_edit(
    body: &mut Body<'_>,
    names_left: &mut usize,
) -> Result<SeriesEdit, ReadFailure> {
    let series = body.id()?;
    let flags = body.byte()?;
    if flags & !EDIT_FLAGS != 0 {
        return Err(ReadFailure::Damaged);
    }
    let has = |flag: u8| flags & flag != 0;
    let title = has(HAS_TITLE).then(|| name(body)).transpose()?;
    let summary = has(HAS_SUMMARY)
        .then(|| body.text(MOST_SUMMARY_BYTES))
        .transpose()?;
    let people = has(HAS_PEOPLE)
        .then(|| people(body, names_left))
        .transpose()?;
    let tags = has(HAS_TAGS)
        .then(|| {
            let count = body.count(MOST_LISTED_NAMES)?;
            (0..count).map(|_| listed_name(body, names_left)).collect()
        })
        .transpose()?;
    Ok(SeriesEdit {
        series,
        edits: SeriesEdits {
            title,
            summary,
            people,
            tags,
            is_adult: has(IS_ADULT),
        },
    })
}

fn people(body: &mut Body<'_>, names_left: &mut usize) -> Result<Vec<EditedPerson>, ReadFailure> {
    let count = body.count(MOST_LISTED_NAMES)?;
    (0..count)
        .map(|_| {
            let name = listed_name(body, names_left)?;
            let roles = body.count(MOST_ROLES)?;
            let roles = (0..roles)
                .map(|_| codes::role::of(body.byte()?).ok_or(ReadFailure::Damaged))
                .collect::<Result<_, _>>()?;
            Ok(EditedPerson { name, roles })
        })
        .collect()
}

/// Reads a name as format 2 holds it, refusing an empty or unclean one before keeping it.
fn name(body: &mut Body<'_>) -> Result<String, ReadFailure> {
    let name = body.text(MOST_NAME_BYTES)?;
    if is_clean_name(&name) {
        Ok(name)
    } else {
        Err(ReadFailure::Damaged)
    }
}

fn place(body: &mut Body<'_>) -> Result<String, ReadFailure> {
    let place = body.text(MOST_NAME_BYTES)?;
    if is_clean_text(&place, MOST_NAME_BYTES) {
        Ok(place)
    } else {
        Err(ReadFailure::Damaged)
    }
}

/// Reads a person or tag of a series edit, counting it against the names one file may list.
fn listed_name(body: &mut Body<'_>, names_left: &mut usize) -> Result<String, ReadFailure> {
    *names_left = names_left.checked_sub(1).ok_or(ReadFailure::Damaged)?;
    name(body)
}

pub(super) fn put_cover(out: &mut Vec<u8>, cover: &Cover) {
    out.extend_from_slice(cover.series.as_bytes());
    out.extend_from_slice(&cover.value.to_cbor());
}

pub(super) fn cover(body: &mut Body<'_>) -> Result<Cover, ReadFailure> {
    let series = body.id()?;
    let written = body.rest();
    Value::from_cbor(written)
        .ok()
        .filter(|value| ChosenCover::is_cover(value) && value.to_cbor() == written)
        .map(|value| Cover { series, value })
        .ok_or(ReadFailure::Damaged)
}

pub(super) fn put_cover_picture(out: &mut Vec<u8>, picture: &CoverPicture) {
    out.extend_from_slice(picture.name().as_bytes());
    out.extend_from_slice(picture.jpeg());
}

/// Takes only the picture its name tells, which a restore also decodes once, so it keeps only covers the app could have drawn.
pub(super) fn cover_picture(
    body: &mut Body<'_>,
    decodes: bool,
) -> Result<CoverPicture, ReadFailure> {
    let name: PictureName = body.id()?;
    let jpeg = body.rest();
    let is_cover = if decodes {
        is_bare_cover(jpeg)
    } else {
        has_bare_cover_form(jpeg)
    };
    CoverPicture::new(jpeg.to_vec())
        .ok()
        .filter(|picture| is_cover && picture.name() == name)
        .ok_or(ReadFailure::Damaged)
}

pub(super) fn put_removed(out: &mut Vec<u8>, book: omnileaf_sync_proto::BookId) {
    out.extend_from_slice(book.as_bytes());
}

pub(super) fn removed(body: &mut Body<'_>) -> Result<omnileaf_sync_proto::BookId, ReadFailure> {
    body.book()
}

pub(super) fn put_folder(out: &mut Vec<u8>, folder: &FolderHint) {
    out.push(codes::folder::byte(folder.kind));
    put_text(out, &folder.name);
    put_text(out, &folder.place);
}

pub(super) fn folder(body: &mut Body<'_>) -> Result<FolderHint, ReadFailure> {
    Ok(FolderHint {
        kind: codes::folder::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
        name: name(body)?,
        place: place(body)?,
    })
}

pub(super) fn put_preferences(out: &mut Vec<u8>, preferences: &Preferences) {
    match &preferences.view {
        None => out.push(ABSENT),
        Some(view) => {
            out.push(PRESENT);
            out.push(codes::display::byte(view.display));
            out.push(codes::grouping::byte(view.group_by));
            out.extend([
                view.phone_covers_per_row,
                view.tablet_covers_per_row,
                view.desktop_covers_per_row,
            ]);
            put_varint(out, switches(view));
        }
    }
    match &preferences.listing {
        None => out.push(ABSENT),
        Some(listing) => {
            out.push(PRESENT);
            out.push(codes::order::byte(listing.sort.order));
            out.push(codes::direction::byte(listing.sort.direction));
            out.push(codes::inclusion::byte(listing.filter.unread));
            out.push(codes::inclusion::byte(listing.filter.started));
            out.push(codes::inclusion::byte(listing.filter.finished));
        }
    }
    match &preferences.adult_content {
        None => out.push(ABSENT),
        Some(content) => {
            out.push(PRESENT);
            out.push(codes::treatment::byte(content.treatment));
            out.push(u8::from(content.counts_age_ratings));
        }
    }
    put_varint(out, preferences.tabs.len() as u64);
    for place in &preferences.tabs {
        match &place.tab {
            StoredTab::All => out.push(TAB_ALL),
            StoredTab::NewChapters => out.push(TAB_NEW_CHAPTERS),
            StoredTab::Category(id) => {
                out.push(TAB_CATEGORY);
                let id = id
                    .parse::<CategoryId>()
                    .map_or([0; ID_BYTES], |id| *id.as_bytes());
                out.extend_from_slice(&id);
            }
        }
        out.push(u8::from(place.is_hidden));
    }
    put_varint(out, preferences.hidden_file_types.len() as u64);
    for file_type in &preferences.hidden_file_types {
        put_text(out, file_type);
    }
}

pub(super) fn preferences(body: &mut Body<'_>) -> Result<Preferences, ReadFailure> {
    let view = present(body)?.then(|| view(body)).transpose()?;
    let listing = present(body)?
        .then(|| {
            Ok::<_, ReadFailure>(SeriesListing {
                sort: SeriesSort {
                    order: codes::order::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                    direction: codes::direction::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                },
                filter: SeriesFilter {
                    unread: codes::inclusion::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                    started: codes::inclusion::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                    finished: codes::inclusion::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                    ..SeriesFilter::NONE
                },
            })
        })
        .transpose()?;
    let adult_content = present(body)?
        .then(|| {
            Ok::<_, ReadFailure>(StoredAdultContent {
                treatment: codes::treatment::of(body.byte()?).ok_or(ReadFailure::Damaged)?,
                counts_age_ratings: flag(body.byte()?)?,
            })
        })
        .transpose()?;
    let tabs = body.count(MOST_TABS)?;
    let tabs = (0..tabs)
        .map(|_| {
            let tab = match body.byte()? {
                TAB_ALL => StoredTab::All,
                TAB_NEW_CHAPTERS => StoredTab::NewChapters,
                TAB_CATEGORY => StoredTab::Category(body.id::<CategoryId>()?.to_string()),
                _ => return Err(ReadFailure::Damaged),
            };
            Ok(TabPlace {
                tab,
                is_hidden: flag(body.byte()?)?,
            })
        })
        .collect::<Result<_, _>>()?;
    let hidden_file_types = body.count(MOST_HIDDEN_FILE_TYPES)?;
    let hidden_file_types = (0..hidden_file_types)
        .map(|_| body.text(MOST_FILE_TYPE_BYTES))
        .collect::<Result<_, _>>()?;
    Ok(Preferences {
        view,
        listing,
        adult_content,
        tabs,
        hidden_file_types,
    })
}

fn view(body: &mut Body<'_>) -> Result<StoredLibraryView, ReadFailure> {
    let display = codes::display::of(body.byte()?).ok_or(ReadFailure::Damaged)?;
    let group_by = codes::grouping::of(body.byte()?).ok_or(ReadFailure::Damaged)?;
    let phone_covers_per_row = body.byte()?;
    let tablet_covers_per_row = body.byte()?;
    let desktop_covers_per_row = body.byte()?;
    let switches = body.varint()?;
    if switches >> VIEW_SWITCHES != 0 {
        return Err(ReadFailure::Damaged);
    }
    let on = |bit: usize| switches & (1 << bit) != 0;
    Ok(StoredLibraryView {
        display,
        group_by,
        shows_category_tabs: on(0),
        phone_covers_per_row,
        tablet_covers_per_row,
        desktop_covers_per_row,
        fits_covers_to_width: on(1),
        stacks_series_covers: on(2),
        shows_item_counts: on(3),
        shows_continue_row: on(4),
        on_covers: OnCovers {
            shows_unread_count: on(5),
            shows_volume_and_chapter_counts: on(6),
            shows_downloaded: on(7),
            shows_language: on(8),
            shows_reading_progress: on(9),
            shows_continue_button: on(10),
        },
    })
}

fn switches(view: &StoredLibraryView) -> u64 {
    let covers = &view.on_covers;
    [
        view.shows_category_tabs,
        view.fits_covers_to_width,
        view.stacks_series_covers,
        view.shows_item_counts,
        view.shows_continue_row,
        covers.shows_unread_count,
        covers.shows_volume_and_chapter_counts,
        covers.shows_downloaded,
        covers.shows_language,
        covers.shows_reading_progress,
        covers.shows_continue_button,
    ]
    .into_iter()
    .enumerate()
    .filter(|&(_, is_on)| is_on)
    .fold(0, |switches, (bit, _)| switches | (1 << bit))
}

fn present(body: &mut Body<'_>) -> Result<bool, ReadFailure> {
    flag(body.byte()?)
}

fn flag(byte: u8) -> Result<bool, ReadFailure> {
    match byte {
        0 => Ok(false),
        1 => Ok(true),
        _ => Err(ReadFailure::Damaged),
    }
}
