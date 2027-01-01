use std::collections::{BTreeMap, BTreeSet};

use omnileaf_imaging::{has_bare_cover_form, is_bare_cover};
use omnileaf_sync_proto::{
    BookId, CategoryId, ChosenCover, PictureName, SeriesId, TagId, Value, norm,
};

use crate::{
    Error,
    adult_content::StoredAdultContent,
    catalog::SeriesListing,
    library_tabs::{StoredTab, TabPlace},
    library_view::StoredLibraryView,
    store::{BookmarkNote, CoverPicture, EditedPerson, SeriesEdits},
};

pub(super) use crate::store::session::PastSession as Session;

use super::{
    BackupCounts,
    v2::{
        RecordCounts,
        limits::{
            DESKTOP_COVERS_PER_ROW, MOST_BOOKMARKS, MOST_CATEGORIES, MOST_CATEGORY_ORDER,
            MOST_COVER_PICTURES, MOST_COVER_PICTURES_BYTES, MOST_COVER_VALUE_BYTES, MOST_COVERS,
            MOST_FOLDERS, MOST_HIDDEN_FILE_TYPES, MOST_HIDDEN_FROM_HISTORY, MOST_LISTED_NAMES,
            MOST_MEMBERS, MOST_NAME_BYTES, MOST_NAMES_IN_EDITS, MOST_NOTE_CHARACTERS, MOST_PAGES,
            MOST_READING, MOST_REMOVED_BOOKS, MOST_SERIES_EDITS, MOST_SESSION_MS, MOST_SESSIONS,
            MOST_SUMMARY_BYTES, MOST_TAGS, MOST_TIME_MS, MOST_UTC_OFFSET_MINUTES,
            PHONE_COVERS_PER_ROW, TABLET_COVERS_PER_ROW,
        },
        rules::{cleaned_within, is_clean_name, is_clean_text, is_file_type, is_valid_edit},
    },
};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct LibraryData {
    pub(super) reading: Vec<Reading>,
    pub(super) bookmarks: Vec<Bookmark>,
    pub(super) notes: Vec<NotedBookmark>,
    pub(super) categories: Vec<Category>,
    pub(super) tags: Vec<Tag>,
    pub(super) category_members: Vec<CategoryMember>,
    pub(super) tag_members: Vec<TagMember>,
    pub(super) series_edits: Vec<SeriesEdit>,
    pub(super) covers: Vec<Cover>,
    /// The pictures of chosen covers the library holds and the file has room for.
    pub(super) cover_pictures: Vec<CoverPicture>,
    pub(super) preferences: Preferences,
    /// Reading history, which a version 1 file never held and so leaves as it is.
    pub(super) history: Option<History>,
    /// Books taken out of the library, which a version 1 file never held and so leaves as they are.
    pub(super) removed: Option<Vec<BookId>>,
    pub(super) folders: Vec<FolderHint>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct History {
    pub(super) sessions: Vec<Session>,
    pub(super) hidden: Vec<HiddenBook>,
    pub(super) cleared_at_ms: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct HiddenBook {
    pub(super) book: BookId,
    pub(super) hidden_at_ms: i64,
}

/// A library folder as a backup names it, by its name and where it was, never by its full path or grant.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FolderHint {
    pub kind: FolderKind,
    pub name: String,
    pub place: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FolderKind {
    Home,
    Linked,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Reading {
    pub(super) book: BookId,
    pub(super) position: Option<u32>,
    pub(super) furthest: Option<u32>,
    pub(super) read: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Bookmark {
    pub(super) book: BookId,
    pub(super) page: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct NotedBookmark {
    pub(super) place: Bookmark,
    pub(super) note: BookmarkNote,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Category {
    pub(super) id: CategoryId,
    pub(super) name: String,
    pub(super) order: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Tag {
    pub(super) id: TagId,
    pub(super) name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct CategoryMember {
    pub(super) series: SeriesId,
    pub(super) category: CategoryId,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct TagMember {
    pub(super) series: SeriesId,
    pub(super) tag: TagId,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct SeriesEdit {
    pub(super) series: SeriesId,
    pub(super) edits: SeriesEdits,
}

/// The cover chosen for a series, kept as its register holds it, so one only a later version reads travels too.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Cover {
    pub(super) series: SeriesId,
    /// The CBOR of the value, which takes far less memory than a list of many small items.
    written: Vec<u8>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Preferences {
    pub(super) view: Option<StoredLibraryView>,
    pub(super) listing: Option<SeriesListing>,
    pub(super) adult_content: Option<StoredAdultContent>,
    pub(super) tabs: Vec<TabPlace>,
    pub(super) hidden_file_types: Vec<String>,
}

fn valid_note_text(text: &str) -> bool {
    !text.is_empty()
        && text.trim() == text
        && !text.contains('\0')
        && text.chars().nth(MOST_NOTE_CHARACTERS).is_none()
}

impl LibraryData {
    pub(super) fn counts(&self) -> BackupCounts {
        BackupCounts {
            books: count(self.reading.len()),
            bookmarks: count(self.bookmarks.len()),
            categories: count(self.categories.len()),
            tags: count(self.tags.len()),
        }
    }

    pub(super) fn holds_anything(&self) -> bool {
        let history = self.history.as_ref().is_some_and(|history| {
            !history.sessions.is_empty()
                || !history.hidden.is_empty()
                || history.cleared_at_ms.is_some()
        });
        !(self.reading.is_empty()
            && self.bookmarks.is_empty()
            && self.categories.is_empty()
            && self.tags.is_empty()
            && self.series_edits.is_empty()
            && self.covers.is_empty()
            && self.removed.as_ref().is_none_or(Vec::is_empty)
            && self
                .folders
                .iter()
                .all(|folder| folder.kind == FolderKind::Home))
            || history
    }

    /// Turns what an older build or a changed rule left in the library into what format 2 holds, so writing a backup never fails on it.
    pub(super) fn make_writable(&mut self) {
        give_unique_names(
            self.categories
                .iter_mut()
                .map(|category| &mut category.name),
        );
        give_unique_names(self.tags.iter_mut().map(|tag| &mut tag.name));
        for edit in &mut self.series_edits {
            edit.edits = writable_edits(std::mem::take(&mut edit.edits));
        }
        self.series_edits.retain(|edit| !edit.edits.is_empty());
        for folder in &mut self.folders {
            folder.name = writable_name(&folder.name);
            folder.place = cleaned_within(&folder.place, MOST_NAME_BYTES);
        }
        let categories: BTreeSet<String> = self
            .categories
            .iter()
            .map(|category| category.id.to_string())
            .collect();
        let mut tabs = BTreeSet::new();
        self.preferences.tabs.retain(|place| {
            let is_known = match &place.tab {
                StoredTab::All | StoredTab::NewChapters => true,
                StoredTab::Category(id) => categories.contains(id),
            };
            let (kind, id) = tab_key(&place.tab);
            is_known && tabs.insert((kind, id.to_owned()))
        });
        let mut file_types = BTreeSet::new();
        self.preferences
            .hidden_file_types
            .retain(|file_type| is_file_type(file_type) && file_types.insert(file_type.clone()));
        self.bring_numbers_within_limits();
        if let Some(view) = &mut self.preferences.view {
            view.phone_covers_per_row = within(view.phone_covers_per_row, &PHONE_COVERS_PER_ROW);
            view.tablet_covers_per_row = within(view.tablet_covers_per_row, &TABLET_COVERS_PER_ROW);
            view.desktop_covers_per_row =
                within(view.desktop_covers_per_row, &DESKTOP_COVERS_PER_ROW);
        }
    }

    fn names_in_edits(&self) -> usize {
        self.series_edits
            .iter()
            .map(|edit| {
                edit.edits.people.as_ref().map_or(0, Vec::len)
                    + edit.edits.tags.as_ref().map_or(0, Vec::len)
            })
            .sum()
    }

    /// Brings pages, times and orders an older build or another device stored into format 2's ranges, keeping their order.
    fn bring_numbers_within_limits(&mut self) {
        let last_page = MOST_PAGES - 1;
        for reading in &mut self.reading {
            reading.position = reading.position.map(|page| page.min(last_page));
            reading.furthest = reading.furthest.map(|page| page.min(last_page));
        }
        self.bookmarks.retain(|bookmark| bookmark.page < MOST_PAGES);
        if let Some(history) = &mut self.history {
            for session in &mut history.sessions {
                session.page_count = session.page_count.clamp(1, MOST_PAGES);
                session.page = session.page.min(session.page_count - 1);
                session.first_page = session.first_page.map(|page| page.min(last_page));
                session.started_at_ms = session.started_at_ms.clamp(0, MOST_TIME_MS);
                session.ended_at_ms = session.ended_at_ms.clamp(
                    session.started_at_ms,
                    session
                        .started_at_ms
                        .saturating_add(MOST_SESSION_MS)
                        .min(MOST_TIME_MS),
                );
            }
            for hidden in &mut history.hidden {
                hidden.hidden_at_ms = hidden.hidden_at_ms.clamp(0, MOST_TIME_MS);
            }
            history.cleared_at_ms = history
                .cleared_at_ms
                .map(|cleared| cleared.clamp(0, MOST_TIME_MS));
        }
        if self
            .categories
            .iter()
            .any(|category| category.order > MOST_CATEGORY_ORDER)
        {
            let mut in_order: Vec<_> = self.categories.iter_mut().collect();
            in_order.sort_by_key(|category| (category.order, category.id));
            for (category, order) in in_order
                .into_iter()
                .zip((1..).map(|step: u64| step * 1_000))
            {
                category.order = order;
            }
        }
    }

    pub(super) fn record_counts(&self) -> RecordCounts {
        let history = self.history.as_ref();
        RecordCounts {
            reading: count(self.reading.len()),
            bookmarks: count(self.bookmarks.len()),
            sessions: count(history.map_or(0, |history| history.sessions.len())),
            hidden_from_history: count(history.map_or(0, |history| history.hidden.len())),
            history_cleared: u32::from(
                history.is_some_and(|history| history.cleared_at_ms.is_some()),
            ),
            categories: count(self.categories.len()),
            tags: count(self.tags.len()),
            category_members: count(self.category_members.len()),
            tag_members: count(self.tag_members.len()),
            series_edits: count(self.series_edits.len()),
            covers: count(self.covers.len()),
            cover_pictures: count(self.cover_pictures.len()),
            removed_books: count(self.removed.as_ref().map_or(0, Vec::len)),
            folders: count(self.folders.len()),
        }
    }

    pub(super) fn newest_history_at_ms(&self) -> Option<i64> {
        self.history
            .iter()
            .flat_map(|history| &history.sessions)
            .map(|session| session.ended_at_ms)
            .max()
    }

    pub(super) fn validate(&self) -> Result<(), Error> {
        let history = self.history.as_ref();
        let within_limits = [
            (self.reading.len(), MOST_READING),
            (self.bookmarks.len(), MOST_BOOKMARKS),
            (
                history.map_or(0, |history| history.sessions.len()),
                MOST_SESSIONS,
            ),
            (
                history.map_or(0, |history| history.hidden.len()),
                MOST_HIDDEN_FROM_HISTORY,
            ),
            (self.categories.len(), MOST_CATEGORIES),
            (self.tags.len(), MOST_TAGS),
            (self.category_members.len(), MOST_MEMBERS),
            (self.tag_members.len(), MOST_MEMBERS),
            (self.series_edits.len(), MOST_SERIES_EDITS),
            (self.covers.len(), MOST_COVERS),
            (self.cover_pictures.len(), MOST_COVER_PICTURES),
            (
                self.removed.as_ref().map_or(0, Vec::len),
                MOST_REMOVED_BOOKS,
            ),
            (self.folders.len(), MOST_FOLDERS),
            (self.names_in_edits(), MOST_NAMES_IN_EDITS),
            (
                self.preferences.hidden_file_types.len(),
                MOST_HIDDEN_FILE_TYPES,
            ),
        ]
        .into_iter()
        .all(|(held, most)| held <= most);
        if !within_limits {
            return Err(Error::PortableBackupTooLarge);
        }
        let categories = unique(self.categories.iter().map(|category| category.id))?;
        let tags = unique(self.tags.iter().map(|tag| tag.id))?;
        unique(self.reading.iter().map(|reading| reading.book))?;
        self.validate_notes(&unique(
            self.bookmarks
                .iter()
                .map(|bookmark| (bookmark.book, bookmark.page)),
        )?)?;
        unique(
            self.category_members
                .iter()
                .map(|member| (member.series, member.category)),
        )?;
        unique(
            self.tag_members
                .iter()
                .map(|member| (member.series, member.tag)),
        )?;
        unique(self.series_edits.iter().map(|edit| edit.series))?;
        self.validate_covers()?;
        unique(self.removed.iter().flatten())?;
        if let Some(history) = history {
            history.validate()?;
        }
        if !self.folders.iter().all(FolderHint::is_valid) {
            return Err(Error::BackupDamaged);
        }
        let is_valid = self
            .categories
            .iter()
            .all(|category| is_clean_name(&category.name) && category.order <= MOST_CATEGORY_ORDER)
            && self.tags.iter().all(|tag| is_clean_name(&tag.name))
            && self
                .category_members
                .iter()
                .all(|member| categories.contains(&member.category))
            && self
                .tag_members
                .iter()
                .all(|member| tags.contains(&member.tag))
            && self
                .bookmarks
                .iter()
                .all(|bookmark| bookmark.page < MOST_PAGES)
            && self.reading.iter().all(|reading| {
                (reading.position.is_some() || reading.furthest.is_some() || reading.read.is_some())
                    && reading.position.is_none_or(|page| page < MOST_PAGES)
                    && reading.furthest.is_none_or(|page| page < MOST_PAGES)
                    && reading
                        .position
                        .zip(reading.furthest)
                        .is_none_or(|(position, furthest)| position <= furthest)
            })
            && self.series_edits.iter().all(SeriesEdit::is_valid);
        if !is_valid {
            return Err(Error::BackupDamaged);
        }
        self.preferences.validate(&categories)
    }

    /// Covers and their pictures in ascending order, each picture that of a cover in the file.
    fn validate_covers(&self) -> Result<(), Error> {
        let bytes: usize = self
            .cover_pictures
            .iter()
            .map(|picture| picture.jpeg().len())
            .sum();
        if u64::try_from(bytes).is_ok_and(|bytes| bytes > MOST_COVER_PICTURES_BYTES) {
            return Err(Error::PortableBackupTooLarge);
        }
        let shown: BTreeSet<PictureName> = self
            .covers
            .iter()
            .filter_map(Cover::chosen)
            .map(|cover| cover.picture())
            .collect();
        let is_valid = self
            .covers
            .is_sorted_by(|one, next| one.series < next.series)
            && self
                .cover_pictures
                .is_sorted_by(|one, next| one.name() < next.name())
            && self
                .cover_pictures
                .iter()
                .all(|picture| shown.contains(&picture.name()));
        if is_valid {
            Ok(())
        } else {
            Err(Error::BackupDamaged)
        }
    }

    fn validate_notes(&self, bookmarks: &BTreeSet<(BookId, u32)>) -> Result<(), Error> {
        unique(
            self.notes
                .iter()
                .map(|note| (note.place.book, note.place.page)),
        )?;
        if self.notes.iter().any(|note| {
            !bookmarks.contains(&(note.place.book, note.place.page))
                || !valid_note_text(note.note.as_str())
        }) {
            return Err(Error::BackupDamaged);
        }
        Ok(())
    }
}

impl History {
    /// Leaves out the `count` oldest sessions and clears History just before the oldest one kept, since History lists only sessions started after it was cleared.
    pub(super) fn leave_out_oldest(&mut self, count: usize) {
        let count = count.min(self.sessions.len());
        let newest_left_out = self
            .sessions
            .drain(..count)
            .next_back()
            .map(|session| session.started_at_ms);
        let cleared = match self.sessions.first() {
            Some(oldest_kept) => oldest_kept
                .started_at_ms
                .checked_sub(1)
                .filter(|at| *at >= 0),
            None => newest_left_out,
        };
        if let Some(cleared) = cleared {
            self.cleared_at_ms = Some(self.cleared_at_ms.map_or(cleared, |was| was.max(cleared)));
        }
    }

    pub(super) fn oldest_start(&self) -> Option<i64> {
        self.sessions.first().map(|session| session.started_at_ms)
    }

    fn validate(&self) -> Result<(), Error> {
        unique(self.hidden.iter().map(|hidden| hidden.book))?;
        let is_valid = self.sessions.iter().all(Session::is_valid)
            && self
                .hidden
                .iter()
                .all(|hidden| is_time(hidden.hidden_at_ms))
            && self.cleared_at_ms.is_none_or(is_time);
        if is_valid {
            Ok(())
        } else {
            Err(Error::BackupDamaged)
        }
    }
}

impl Session {
    fn is_valid(&self) -> bool {
        is_time(self.started_at_ms)
            && is_time(self.ended_at_ms)
            && (0..=MOST_SESSION_MS).contains(&(self.ended_at_ms - self.started_at_ms))
            && (-MOST_UTC_OFFSET_MINUTES..=MOST_UTC_OFFSET_MINUTES)
                .contains(&self.utc_offset_minutes)
            && self.page < self.page_count
            && self.page_count <= MOST_PAGES
            && self.first_page.is_none_or(|page| page < MOST_PAGES)
    }
}

impl FolderHint {
    fn is_valid(&self) -> bool {
        is_clean_name(&self.name) && is_clean_text(&self.place, MOST_NAME_BYTES)
    }
}

impl Cover {
    /// Nothing for a value that tells no kind of cover or is longer than one may be.
    pub(super) fn new(series: SeriesId, value: &Value) -> Option<Self> {
        let written = value.to_cbor();
        (ChosenCover::is_cover(value) && written.len() <= MOST_COVER_VALUE_BYTES)
            .then_some(Self { series, written })
    }

    /// Reads what `written` gives back, and nothing else.
    pub(super) fn read(series: SeriesId, written: &[u8]) -> Option<Self> {
        let value = Value::from_cbor(written).ok()?;
        Self::new(series, &value).filter(|cover| cover.written == written)
    }

    pub(super) fn written(&self) -> &[u8] {
        &self.written
    }

    pub(super) fn value(&self) -> Result<Value, Error> {
        Value::from_cbor(&self.written).map_err(|_| Error::BackupDamaged)
    }

    /// The cover chosen, unless only a later version reads it.
    pub(super) fn chosen(&self) -> Option<ChosenCover> {
        ChosenCover::read(&self.value().ok()?)
    }
}

/// Whether the app could have drawn this picture of a cover; one that is still what its name was made from was decoded before it was named.
pub(super) fn is_drawn_cover(picture: &CoverPicture) -> bool {
    if picture.is_the_one_named() {
        has_bare_cover_form(picture.jpeg())
    } else {
        is_bare_cover(picture.jpeg())
    }
}

impl SeriesEdit {
    fn is_valid(&self) -> bool {
        is_valid_edit(&self.edits)
    }
}

impl Preferences {
    fn validate(&self, categories: &BTreeSet<CategoryId>) -> Result<(), Error> {
        let has_valid_view = self.view.is_none_or(|view| {
            PHONE_COVERS_PER_ROW.contains(&view.phone_covers_per_row)
                && TABLET_COVERS_PER_ROW.contains(&view.tablet_covers_per_row)
                && DESKTOP_COVERS_PER_ROW.contains(&view.desktop_covers_per_row)
        });
        let has_valid_tabs = self.tabs.iter().all(|place| match &place.tab {
            StoredTab::All | StoredTab::NewChapters => true,
            StoredTab::Category(id) => id.parse::<CategoryId>().is_ok_and(|category| {
                categories.contains(&category) && category.to_string() == *id
            }),
        });
        if !has_valid_view
            || !has_valid_tabs
            || !self.hidden_file_types.iter().all(|text| is_file_type(text))
        {
            return Err(Error::BackupDamaged);
        }
        unique(self.tabs.iter().map(|place| tab_key(&place.tab)))?;
        unique(self.hidden_file_types.iter())?;
        Ok(())
    }
}

const UNTITLED: &str = "Untitled";

/// Keeps every name no other is alike to and the first real one of each alike group, then numbers the rest " (2)", " (3)" and on, never as a name already taken.
fn give_unique_names<'a>(names: impl Iterator<Item = &'a mut String>) {
    let mut names: Vec<&mut String> = names.collect();
    let wanted: Vec<(String, bool)> = names
        .iter()
        .map(|name| {
            let cleaned = cleaned_within(name, MOST_NAME_BYTES);
            if cleaned.is_empty() {
                (UNTITLED.to_owned(), true)
            } else {
                (cleaned, false)
            }
        })
        .collect();
    let mut taken = BTreeSet::new();
    let mut keeps = vec![false; wanted.len()];
    for stand_ins in [false, true] {
        for ((name, is_stand_in), keep) in wanted.iter().zip(&mut keeps) {
            if *is_stand_in == stand_ins && taken.insert(norm(name)) {
                *keep = true;
            }
        }
    }
    let mut next_numbers = BTreeMap::new();
    for ((name, (wanted, _)), keep) in names.iter_mut().zip(wanted).zip(keeps) {
        **name = if keep {
            wanted
        } else {
            numbered(&wanted, &mut taken, &mut next_numbers)
        };
    }
}

/// The first of "Name (2)", "Name (3)" and on that no name taken is alike to, its stem cut to stay within the limit, going on from the number the same name last got.
fn numbered(
    name: &str,
    taken: &mut BTreeSet<String>,
    next_numbers: &mut BTreeMap<String, u32>,
) -> String {
    let next = next_numbers.entry(norm(name)).or_insert(2);
    loop {
        let suffix = format!(" ({next})");
        let stem = cleaned_within(name, MOST_NAME_BYTES - suffix.len());
        let candidate = format!("{stem}{suffix}");
        *next += 1;
        if taken.insert(norm(&candidate)) {
            return candidate;
        }
    }
}

fn writable_name(name: &str) -> String {
    let cleaned = cleaned_within(name, MOST_NAME_BYTES);
    if cleaned.is_empty() {
        UNTITLED.to_owned()
    } else {
        cleaned
    }
}

/// Fits a series edit to format 2 by its own rules: names cleaned and cut, empty ones and repeats left out, lists and the summary cut to their limits.
fn writable_edits(edits: SeriesEdits) -> SeriesEdits {
    let name =
        |name: &str| Some(cleaned_within(name, MOST_NAME_BYTES)).filter(|name| !name.is_empty());
    let people = edits.people.map(|people| {
        let mut kept: Vec<EditedPerson> = Vec::new();
        let mut index_of = BTreeMap::new();
        for person in people {
            let Some(name) = name(&person.name) else {
                continue;
            };
            let index = match index_of.get(&name) {
                Some(&index) => index,
                None if kept.len() < MOST_LISTED_NAMES => {
                    index_of.insert(name.clone(), kept.len());
                    kept.push(EditedPerson {
                        name,
                        roles: Vec::new(),
                    });
                    kept.len() - 1
                }
                None => continue,
            };
            if let Some(kept) = kept.get_mut(index) {
                for role in person.roles {
                    if !kept.roles.contains(&role) {
                        kept.roles.push(role);
                    }
                }
            }
        }
        kept
    });
    let tags = edits.tags.map(|tags| {
        let mut kept: Vec<String> = Vec::new();
        let mut seen = BTreeSet::new();
        for tag in tags.iter().filter_map(|tag| name(tag)) {
            if kept.len() < MOST_LISTED_NAMES && seen.insert(tag.clone()) {
                kept.push(tag);
            }
        }
        kept
    });
    SeriesEdits {
        title: edits.title.as_deref().and_then(name),
        summary: edits.summary.map(|mut summary| {
            let mut end = summary.len().min(MOST_SUMMARY_BYTES);
            while !summary.is_char_boundary(end) {
                end -= 1;
            }
            summary.truncate(end);
            summary
        }),
        people,
        tags,
        is_adult: edits.is_adult,
    }
}

fn within(count: u8, range: &std::ops::RangeInclusive<u8>) -> u8 {
    count.clamp(*range.start(), *range.end())
}

fn tab_key(tab: &StoredTab) -> (u8, &str) {
    match tab {
        StoredTab::All => (0, ""),
        StoredTab::NewChapters => (1, ""),
        StoredTab::Category(id) => (2, id.as_str()),
    }
}

/// A time as format 2 holds it: from the start of 1970 to the end of the year 9999.
const fn is_time(at_ms: i64) -> bool {
    at_ms >= 0 && at_ms <= MOST_TIME_MS
}

fn count(len: usize) -> u32 {
    u32::try_from(len).unwrap_or(u32::MAX)
}

fn unique<T: Ord>(values: impl Iterator<Item = T>) -> Result<BTreeSet<T>, Error> {
    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(Error::BackupDamaged);
        }
    }
    Ok(seen)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn renamed(names: &[&str]) -> Vec<String> {
        let mut names: Vec<String> = names.iter().map(|&name| name.to_owned()).collect();
        give_unique_names(names.iter_mut());
        names
    }

    #[test]
    fn keeps_names_already_unique_and_numbers_only_the_clashes() {
        assert_eq!(
            renamed(&["manga", "Manga (2)", "MANGA"]),
            ["manga", "Manga (2)", "MANGA (3)"]
        );
        assert_eq!(
            renamed(&["Shelf", "SHELF", "shelf", "Shelf (3)"]),
            ["Shelf", "SHELF (2)", "shelf (4)", "Shelf (3)"]
        );
        assert_eq!(renamed(&["Ａ", "a", "A (2)"]), ["Ａ", "a (3)", "A (2)"]);
    }

    #[test]
    fn gives_an_empty_name_untitled_without_taking_a_real_untitled() {
        assert_eq!(
            renamed(&["\u{7}", "Untitled"]),
            ["Untitled (2)", "Untitled"]
        );
        assert_eq!(renamed(&["", " "]), ["Untitled", "Untitled (2)"]);
    }

    #[test]
    fn numbers_many_alike_names_without_starting_again_each_time() {
        let names = renamed(&vec!["t"; 20_000]);

        assert_eq!(names[0], "t");
        assert_eq!(names[19_999], "t (20000)");
    }

    #[test]
    fn writes_every_name_and_series_edit_as_format_two_reads_them() {
        for code in (0..=0x10_FFFF).step_by(7).chain(0..=0x3000) {
            let Some(character) = char::from_u32(code) else {
                continue;
            };
            let name = writable_name(&format!(" a{character}{character}b "));
            assert!(is_clean_name(&name), "U+{code:04X}: {name:?}");
        }
        let messy = SeriesEdits {
            title: Some("  Sample\u{202E}\nTitle ".into()),
            summary: Some("x".repeat(MOST_SUMMARY_BYTES + 5)),
            people: Some(vec![
                EditedPerson {
                    name: "Sample\tWriter".into(),
                    roles: vec![crate::catalog::PersonRole::Writer],
                },
                EditedPerson {
                    name: "Sample Writer".into(),
                    roles: vec![
                        crate::catalog::PersonRole::Writer,
                        crate::catalog::PersonRole::Inker,
                    ],
                },
                EditedPerson {
                    name: "\u{7}".into(),
                    roles: Vec::new(),
                },
            ]),
            tags: Some(vec!["Genre".into(), " Genre".into(), String::new()]),
            is_adult: false,
        };

        let written = writable_edits(messy);

        assert!(is_valid_edit(&written), "{written:?}");
        assert_eq!(written.title.as_deref(), Some("Sample Title"));
        assert_eq!(written.people.as_ref().map(Vec::len), Some(1));
        assert_eq!(written.tags, Some(vec!["Genre".to_owned()]));
    }

    #[test]
    fn cuts_the_stem_so_a_numbered_name_stays_within_its_limit() {
        let long = "a".repeat(MOST_NAME_BYTES);
        let names = renamed(&[&long, &long.to_uppercase()]);

        assert_eq!(names[0], long);
        assert_eq!(names[1].len(), MOST_NAME_BYTES);
        assert!(names[1].ends_with("A (2)"));
    }
}
