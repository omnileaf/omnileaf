use std::collections::BTreeSet;

use omnileaf_sync_proto::{BookId, CategoryId, SeriesId, TagId, norm};

use crate::{
    Error,
    adult_content::StoredAdultContent,
    catalog::SeriesListing,
    library_tabs::{StoredTab, TabPlace},
    library_view::StoredLibraryView,
    limits::{self, is_clean_name, is_file_type},
    store::SeriesEdits,
};

use super::BackupCounts;

pub(super) const MAX_RECORDS: usize = 200_000;

pub(super) struct LibraryData {
    pub(super) reading: Vec<Reading>,
    pub(super) bookmarks: Vec<Bookmark>,
    pub(super) categories: Vec<Category>,
    pub(super) tags: Vec<Tag>,
    pub(super) category_members: Vec<CategoryMember>,
    pub(super) tag_members: Vec<TagMember>,
    pub(super) series_edits: Vec<SeriesEdit>,
    pub(super) preferences: Preferences,
}

pub(super) struct Reading {
    pub(super) book: BookId,
    pub(super) position: Option<u32>,
    pub(super) furthest: Option<u32>,
    pub(super) read: Option<bool>,
}

pub(super) struct Bookmark {
    pub(super) book: BookId,
    pub(super) page: u32,
}

pub(super) struct Category {
    pub(super) id: CategoryId,
    pub(super) name: String,
    pub(super) order: u64,
}

pub(super) struct Tag {
    pub(super) id: TagId,
    pub(super) name: String,
}

pub(super) struct CategoryMember {
    pub(super) series: SeriesId,
    pub(super) category: CategoryId,
}

pub(super) struct TagMember {
    pub(super) series: SeriesId,
    pub(super) tag: TagId,
}

pub(super) struct SeriesEdit {
    pub(super) series: SeriesId,
    pub(super) edits: SeriesEdits,
}

pub(super) struct Preferences {
    pub(super) view: Option<StoredLibraryView>,
    pub(super) listing: Option<SeriesListing>,
    pub(super) adult_content: Option<StoredAdultContent>,
    pub(super) tabs: Vec<TabPlace>,
    pub(super) hidden_file_types: Vec<String>,
}

impl LibraryData {
    pub(super) fn counts(&self) -> BackupCounts {
        let books: BTreeSet<_> = self
            .reading
            .iter()
            .map(|reading| reading.book)
            .chain(self.bookmarks.iter().map(|bookmark| bookmark.book))
            .collect();
        let series: BTreeSet<_> = self
            .category_members
            .iter()
            .map(|member| member.series)
            .chain(self.tag_members.iter().map(|member| member.series))
            .chain(self.series_edits.iter().map(|edit| edit.series))
            .collect();
        BackupCounts {
            books: count(books.len()),
            series: count(series.len()),
            bookmarks: count(self.bookmarks.len()),
            categories: count(self.categories.len()),
        }
    }

    pub(super) fn validate(&self) -> Result<(), Error> {
        let records = self.reading.len()
            + self.bookmarks.len()
            + self.categories.len()
            + self.tags.len()
            + self.category_members.len()
            + self.tag_members.len()
            + self.series_edits.len()
            + self.preferences.tabs.len();
        if records > MAX_RECORDS
            || self.preferences.hidden_file_types.len() > limits::MAX_HIDDEN_FILE_TYPES
        {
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
            return Err(Error::InvalidPortableBackup);
        }
        self.preferences.validate(&categories)
    }
}

impl SeriesEdit {
    fn is_valid(&self) -> bool {
        !self.edits.is_empty()
            && self.edits.too_long().is_none()
            && self.edits.clone().normalized() == self.edits
    }
}

impl Preferences {
    fn validate(&self, categories: &BTreeSet<CategoryId>) -> Result<(), Error> {
        let has_valid_view = self.view.is_none_or(|view| {
            limits::PHONE_COVERS_PER_ROW.contains(&view.phone_covers_per_row)
                && limits::TABLET_COVERS_PER_ROW.contains(&view.tablet_covers_per_row)
                && limits::DESKTOP_COVERS_PER_ROW.contains(&view.desktop_covers_per_row)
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
            return Err(Error::InvalidPortableBackup);
        }
        unique(self.tabs.iter().map(|place| match &place.tab {
            StoredTab::All => (0, ""),
            StoredTab::NewChapters => (1, ""),
            StoredTab::Category(id) => (2, id.as_str()),
        }))?;
        unique(self.hidden_file_types.iter())?;
        Ok(())
    }
}

fn count(len: usize) -> u32 {
    u32::try_from(len).unwrap_or(u32::MAX)
}

fn unique<T: Ord>(values: impl Iterator<Item = T>) -> Result<BTreeSet<T>, Error> {
    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(Error::InvalidPortableBackup);
        }
    }
    Ok(seen)
}
