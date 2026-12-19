use std::collections::BTreeSet;

use omnileaf_sync_proto::{BookId, CategoryId, SeriesId, TagId, norm};

use crate::{
    Error,
    adult_content::StoredAdultContent,
    catalog::SeriesListing,
    library_tabs::{StoredTab, TabPlace},
    library_view::StoredLibraryView,
    limits::cleaned_within,
    store::{EditedPerson, SeriesEdits},
};

pub(super) use crate::store::session::PastSession as Session;

use super::{
    BackupCounts,
    v2::{
        RecordCounts,
        limits::{
            DESKTOP_COVERS_PER_ROW, MOST_BOOKMARKS, MOST_CATEGORIES, MOST_FOLDERS,
            MOST_HIDDEN_FILE_TYPES, MOST_HIDDEN_FROM_HISTORY, MOST_LISTED_NAMES, MOST_MEMBERS,
            MOST_NAME_BYTES, MOST_READING, MOST_REMOVED_BOOKS, MOST_SERIES_EDITS, MOST_SESSIONS,
            MOST_SUMMARY_BYTES, MOST_TAGS, MOST_UTC_OFFSET_MINUTES, PHONE_COVERS_PER_ROW,
            TABLET_COVERS_PER_ROW, is_clean_name, is_clean_text, is_file_type,
        },
    },
};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct LibraryData {
    pub(super) reading: Vec<Reading>,
    pub(super) bookmarks: Vec<Bookmark>,
    pub(super) categories: Vec<Category>,
    pub(super) tags: Vec<Tag>,
    pub(super) category_members: Vec<CategoryMember>,
    pub(super) tag_members: Vec<TagMember>,
    pub(super) series_edits: Vec<SeriesEdit>,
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

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Preferences {
    pub(super) view: Option<StoredLibraryView>,
    pub(super) listing: Option<SeriesListing>,
    pub(super) adult_content: Option<StoredAdultContent>,
    pub(super) tabs: Vec<TabPlace>,
    pub(super) hidden_file_types: Vec<String>,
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
        if let Some(view) = &mut self.preferences.view {
            view.phone_covers_per_row = within(view.phone_covers_per_row, &PHONE_COVERS_PER_ROW);
            view.tablet_covers_per_row = within(view.tablet_covers_per_row, &TABLET_COVERS_PER_ROW);
            view.desktop_covers_per_row =
                within(view.desktop_covers_per_row, &DESKTOP_COVERS_PER_ROW);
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
            (
                self.removed.as_ref().map_or(0, Vec::len),
                MOST_REMOVED_BOOKS,
            ),
            (self.folders.len(), MOST_FOLDERS),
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
        unique(self.categories.iter().map(|category| norm(&category.name)))?;
        unique(self.tags.iter().map(|tag| norm(&tag.name)))?;
        unique(self.reading.iter().map(|reading| reading.book))?;
        unique(
            self.bookmarks
                .iter()
                .map(|bookmark| (bookmark.book, bookmark.page)),
        )?;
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
            .all(|category| is_clean_name(&category.name) && i64::try_from(category.order).is_ok())
            && self.tags.iter().all(|tag| is_clean_name(&tag.name))
            && self
                .category_members
                .iter()
                .all(|member| categories.contains(&member.category))
            && self
                .tag_members
                .iter()
                .all(|member| tags.contains(&member.tag))
            && self.reading.iter().all(|reading| {
                (reading.position.is_some() || reading.furthest.is_some() || reading.read.is_some())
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
}

impl History {
    fn validate(&self) -> Result<(), Error> {
        unique(self.hidden.iter().map(|hidden| hidden.book))?;
        let is_valid = self.sessions.iter().all(Session::is_valid)
            && self.hidden.iter().all(|hidden| hidden.hidden_at_ms >= 0)
            && self.cleared_at_ms.is_none_or(|cleared| cleared >= 0);
        if is_valid {
            Ok(())
        } else {
            Err(Error::BackupDamaged)
        }
    }
}

impl Session {
    fn is_valid(&self) -> bool {
        self.started_at_ms >= 0
            && self.ended_at_ms >= self.started_at_ms
            && (-MOST_UTC_OFFSET_MINUTES..=MOST_UTC_OFFSET_MINUTES)
                .contains(&self.utc_offset_minutes)
            && self.page < self.page_count
    }
}

impl FolderHint {
    fn is_valid(&self) -> bool {
        is_clean_name(&self.name) && is_clean_text(&self.place, MOST_NAME_BYTES)
    }
}

impl SeriesEdit {
    fn fits(&self) -> bool {
        let edits = &self.edits;
        edits
            .title
            .iter()
            .chain(edits.people.iter().flatten().map(|person| &person.name))
            .chain(edits.tags.iter().flatten())
            .all(|name| name.len() <= MOST_NAME_BYTES)
            && edits
                .summary
                .as_ref()
                .is_none_or(|summary| summary.len() <= MOST_SUMMARY_BYTES)
            && edits
                .people
                .as_ref()
                .is_none_or(|people| people.len() <= MOST_LISTED_NAMES)
            && edits
                .tags
                .as_ref()
                .is_none_or(|tags| tags.len() <= MOST_LISTED_NAMES)
    }

    fn is_valid(&self) -> bool {
        !self.edits.is_empty() && self.fits() && self.edits.clone().normalized() == self.edits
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

/// Keeps the first of names alike once normalised and numbers the rest, " (2)", " (3)" and on, in the order given.
fn give_unique_names<'a>(names: impl Iterator<Item = &'a mut String>) {
    let mut taken = BTreeSet::new();
    for name in names {
        let base = writable_name(name);
        let mut candidate = base.clone();
        let mut number = 2_u32;
        while !taken.insert(norm(&candidate)) {
            let suffix = format!(" ({number})");
            let shortened = cleaned_within(&base, MOST_NAME_BYTES - suffix.len());
            candidate = format!("{shortened}{suffix}");
            number += 1;
        }
        *name = candidate;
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

fn writable_edits(edits: SeriesEdits) -> SeriesEdits {
    let name = |name: String| cleaned_within(&name, MOST_NAME_BYTES);
    SeriesEdits {
        title: edits.title.map(name),
        summary: edits.summary.map(|mut summary| {
            let mut end = summary.len().min(MOST_SUMMARY_BYTES);
            while !summary.is_char_boundary(end) {
                end -= 1;
            }
            summary.truncate(end);
            summary
        }),
        people: edits.people.map(|people| {
            people
                .into_iter()
                .take(MOST_LISTED_NAMES)
                .map(|person| EditedPerson {
                    name: name(person.name),
                    roles: person.roles,
                })
                .collect()
        }),
        tags: edits
            .tags
            .map(|tags| tags.into_iter().take(MOST_LISTED_NAMES).map(name).collect()),
        is_adult: edits.is_adult,
    }
    .normalized()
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
