use std::{fmt, str::FromStr};

use serde::{Deserialize, Serialize};

use crate::{
    Error,
    adult_content::{AdultTreatment, StoredAdultContent},
    catalog::{
        Inclusion as StoredInclusion, PersonRole, SeriesFilter, SeriesListing, SeriesOrder,
        SeriesSort, SortDirection,
    },
    library_tabs::{StoredTab, TabPlace},
    library_view::{
        LibraryDisplay, LibraryGrouping, OnCovers as StoredOnCovers, StoredLibraryView,
    },
    store::series_edit::{EditedPerson, SeriesEdits},
};

use super::{framing, model};

pub(super) const VERSION: u8 = 1;

pub(super) fn encode(data: &model::LibraryData) -> Result<Vec<u8>, Error> {
    framing::frame(VERSION, &Backup::from(data))
}

pub(super) fn decode(payload: &[u8]) -> Result<model::LibraryData, Error> {
    let backup: Backup =
        serde_json::from_slice(payload).map_err(|_| Error::InvalidPortableBackup)?;
    backup.try_into()
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Backup {
    reading: Vec<Reading>,
    bookmarks: Vec<Bookmark>,
    categories: Vec<Category>,
    tags: Vec<Tag>,
    category_members: Vec<CategoryMember>,
    tag_members: Vec<TagMember>,
    series_edits: Vec<SeriesEdit>,
    preferences: Preferences,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reading {
    book: String,
    position: Option<u32>,
    furthest: Option<u32>,
    read: Option<bool>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Bookmark {
    book: String,
    page: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Category {
    id: String,
    name: String,
    order: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Tag {
    id: String,
    name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CategoryMember {
    series: String,
    category: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct TagMember {
    series: String,
    tag: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SeriesEdit {
    series: String,
    title: Option<String>,
    summary: Option<String>,
    people: Option<Vec<Person>>,
    tags: Option<Vec<String>>,
    adult: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Person {
    name: String,
    roles: Vec<Role>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Role {
    Writer,
    Penciller,
    Inker,
    Colourist,
    Letterer,
    CoverArtist,
    Editor,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Preferences {
    view: Option<View>,
    listing: Option<Listing>,
    adult_content: Option<AdultContent>,
    tabs: Vec<Tab>,
    hidden_file_types: Vec<String>,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a switch of its own in the view options"
)]
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct View {
    display: Look,
    group_by: Grouping,
    shows_category_tabs: bool,
    covers_per_row: CoversPerRow,
    fits_covers_to_width: bool,
    stacks_series_covers: bool,
    shows_item_counts: bool,
    shows_continue_row: bool,
    on_covers: OnCovers,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Look {
    Grid,
    Compact,
    Covers,
    List,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Grouping {
    None,
    Category,
    Folder,
    Creator,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CoversPerRow {
    phone: u8,
    tablet: u8,
    desktop: u8,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a switch of its own in the view options"
)]
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct OnCovers {
    shows_unread_count: bool,
    shows_volume_and_chapter_counts: bool,
    shows_downloaded: bool,
    shows_language: bool,
    shows_reading_progress: bool,
    shows_continue_button: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Listing {
    sort_by: SortBy,
    direction: Direction,
    unread: Inclusion,
    started: Inclusion,
    finished: Inclusion,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum SortBy {
    Title,
    DateAdded,
    LastRead,
    LastUpdated,
    UnreadCount,
    TimeLeft,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Direction {
    Ascending,
    Descending,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Inclusion {
    Any,
    Only,
    Hide,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct AdultContent {
    treatment: Treatment,
    counts_age_ratings: bool,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Treatment {
    Show,
    Blur,
    Hide,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Tab {
    kind: TabKind,
    category: Option<String>,
    hidden: bool,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum TabKind {
    All,
    NewChapters,
    Category,
}

fn id<T: FromStr + fmt::Display>(text: &str) -> Result<T, Error> {
    let id: T = text.parse().map_err(|_| Error::InvalidPortableBackup)?;
    if id.to_string() == text {
        Ok(id)
    } else {
        Err(Error::InvalidPortableBackup)
    }
}

fn ids<T, W>(wire: Vec<W>, convert: impl Fn(W) -> Result<T, Error>) -> Result<Vec<T>, Error> {
    wire.into_iter().map(convert).collect()
}

impl From<&model::LibraryData> for Backup {
    fn from(data: &model::LibraryData) -> Self {
        Self {
            reading: data
                .reading
                .iter()
                .map(|reading| Reading {
                    book: reading.book.to_string(),
                    position: reading.position,
                    furthest: reading.furthest,
                    read: reading.read,
                })
                .collect(),
            bookmarks: data
                .bookmarks
                .iter()
                .map(|bookmark| Bookmark {
                    book: bookmark.book.to_string(),
                    page: bookmark.page,
                })
                .collect(),
            categories: data
                .categories
                .iter()
                .map(|category| Category {
                    id: category.id.to_string(),
                    name: category.name.clone(),
                    order: category.order,
                })
                .collect(),
            tags: data
                .tags
                .iter()
                .map(|tag| Tag {
                    id: tag.id.to_string(),
                    name: tag.name.clone(),
                })
                .collect(),
            category_members: data
                .category_members
                .iter()
                .map(|member| CategoryMember {
                    series: member.series.to_string(),
                    category: member.category.to_string(),
                })
                .collect(),
            tag_members: data
                .tag_members
                .iter()
                .map(|member| TagMember {
                    series: member.series.to_string(),
                    tag: member.tag.to_string(),
                })
                .collect(),
            series_edits: data.series_edits.iter().map(SeriesEdit::from).collect(),
            preferences: Preferences::from(&data.preferences),
        }
    }
}

impl TryFrom<Backup> for model::LibraryData {
    type Error = Error;

    fn try_from(backup: Backup) -> Result<Self, Error> {
        Ok(Self {
            reading: ids(backup.reading, |reading| {
                Ok(model::Reading {
                    book: id(&reading.book)?,
                    position: reading.position,
                    furthest: reading.furthest,
                    read: reading.read,
                })
            })?,
            bookmarks: ids(backup.bookmarks, |bookmark| {
                Ok(model::Bookmark {
                    book: id(&bookmark.book)?,
                    page: bookmark.page,
                })
            })?,
            categories: ids(backup.categories, |category| {
                Ok(model::Category {
                    id: id(&category.id)?,
                    name: category.name,
                    order: category.order,
                })
            })?,
            tags: ids(backup.tags, |tag| {
                Ok(model::Tag {
                    id: id(&tag.id)?,
                    name: tag.name,
                })
            })?,
            category_members: ids(backup.category_members, |member| {
                Ok(model::CategoryMember {
                    series: id(&member.series)?,
                    category: id(&member.category)?,
                })
            })?,
            tag_members: ids(backup.tag_members, |member| {
                Ok(model::TagMember {
                    series: id(&member.series)?,
                    tag: id(&member.tag)?,
                })
            })?,
            series_edits: ids(backup.series_edits, model::SeriesEdit::try_from)?,
            preferences: backup.preferences.try_into()?,
        })
    }
}

impl From<&model::SeriesEdit> for SeriesEdit {
    fn from(edit: &model::SeriesEdit) -> Self {
        let edits = &edit.edits;
        Self {
            series: edit.series.to_string(),
            title: edits.title.clone(),
            summary: edits.summary.clone(),
            people: edits.people.as_ref().map(|people| {
                people
                    .iter()
                    .map(|person| Person {
                        name: person.name.clone(),
                        roles: person.roles.iter().copied().map(Role::from).collect(),
                    })
                    .collect()
            }),
            tags: edits.tags.clone(),
            adult: edits.is_adult,
        }
    }
}

impl TryFrom<SeriesEdit> for model::SeriesEdit {
    type Error = Error;

    fn try_from(edit: SeriesEdit) -> Result<Self, Error> {
        Ok(Self {
            series: id(&edit.series)?,
            edits: SeriesEdits {
                title: edit.title,
                summary: edit.summary,
                people: edit.people.map(|people| {
                    people
                        .into_iter()
                        .map(|person| EditedPerson {
                            name: person.name,
                            roles: person.roles.into_iter().map(PersonRole::from).collect(),
                        })
                        .collect()
                }),
                tags: edit.tags,
                is_adult: edit.adult,
            },
        })
    }
}

impl From<&model::Preferences> for Preferences {
    fn from(preferences: &model::Preferences) -> Self {
        Self {
            view: preferences.view.as_ref().map(View::from),
            listing: preferences.listing.as_ref().map(Listing::from),
            adult_content: preferences.adult_content.map(|content| AdultContent {
                treatment: content.treatment.into(),
                counts_age_ratings: content.counts_age_ratings,
            }),
            tabs: preferences.tabs.iter().map(Tab::from).collect(),
            hidden_file_types: preferences.hidden_file_types.clone(),
        }
    }
}

impl TryFrom<Preferences> for model::Preferences {
    type Error = Error;

    fn try_from(preferences: Preferences) -> Result<Self, Error> {
        Ok(Self {
            view: preferences.view.map(StoredLibraryView::from),
            listing: preferences.listing.map(SeriesListing::from),
            adult_content: preferences.adult_content.map(|content| StoredAdultContent {
                treatment: content.treatment.into(),
                counts_age_ratings: content.counts_age_ratings,
            }),
            tabs: ids(preferences.tabs, TabPlace::try_from)?,
            hidden_file_types: preferences.hidden_file_types,
        })
    }
}

impl From<&StoredLibraryView> for View {
    fn from(view: &StoredLibraryView) -> Self {
        let StoredOnCovers {
            shows_unread_count,
            shows_volume_and_chapter_counts,
            shows_downloaded,
            shows_language,
            shows_reading_progress,
            shows_continue_button,
        } = view.on_covers;
        Self {
            display: view.display.into(),
            group_by: view.group_by.into(),
            shows_category_tabs: view.shows_category_tabs,
            covers_per_row: CoversPerRow {
                phone: view.phone_covers_per_row,
                tablet: view.tablet_covers_per_row,
                desktop: view.desktop_covers_per_row,
            },
            fits_covers_to_width: view.fits_covers_to_width,
            stacks_series_covers: view.stacks_series_covers,
            shows_item_counts: view.shows_item_counts,
            shows_continue_row: view.shows_continue_row,
            on_covers: OnCovers {
                shows_unread_count,
                shows_volume_and_chapter_counts,
                shows_downloaded,
                shows_language,
                shows_reading_progress,
                shows_continue_button,
            },
        }
    }
}

impl From<View> for StoredLibraryView {
    fn from(view: View) -> Self {
        let OnCovers {
            shows_unread_count,
            shows_volume_and_chapter_counts,
            shows_downloaded,
            shows_language,
            shows_reading_progress,
            shows_continue_button,
        } = view.on_covers;
        Self {
            display: view.display.into(),
            group_by: view.group_by.into(),
            shows_category_tabs: view.shows_category_tabs,
            phone_covers_per_row: view.covers_per_row.phone,
            tablet_covers_per_row: view.covers_per_row.tablet,
            desktop_covers_per_row: view.covers_per_row.desktop,
            fits_covers_to_width: view.fits_covers_to_width,
            stacks_series_covers: view.stacks_series_covers,
            shows_item_counts: view.shows_item_counts,
            shows_continue_row: view.shows_continue_row,
            on_covers: StoredOnCovers {
                shows_unread_count,
                shows_volume_and_chapter_counts,
                shows_downloaded,
                shows_language,
                shows_reading_progress,
                shows_continue_button,
            },
        }
    }
}

impl From<&SeriesListing> for Listing {
    fn from(listing: &SeriesListing) -> Self {
        Self {
            sort_by: listing.sort.order.into(),
            direction: listing.sort.direction.into(),
            unread: listing.filter.unread.into(),
            started: listing.filter.started.into(),
            finished: listing.filter.finished.into(),
        }
    }
}

impl From<Listing> for SeriesListing {
    fn from(listing: Listing) -> Self {
        Self {
            sort: SeriesSort {
                order: listing.sort_by.into(),
                direction: listing.direction.into(),
            },
            filter: SeriesFilter {
                unread: listing.unread.into(),
                started: listing.started.into(),
                finished: listing.finished.into(),
                ..SeriesFilter::NONE
            },
        }
    }
}

impl From<&TabPlace> for Tab {
    fn from(place: &TabPlace) -> Self {
        let (kind, category) = match &place.tab {
            StoredTab::All => (TabKind::All, None),
            StoredTab::NewChapters => (TabKind::NewChapters, None),
            StoredTab::Category(id) => (TabKind::Category, Some(id.clone())),
        };
        Self {
            kind,
            category,
            hidden: place.is_hidden,
        }
    }
}

impl TryFrom<Tab> for TabPlace {
    type Error = Error;

    fn try_from(tab: Tab) -> Result<Self, Error> {
        let stored = match (tab.kind, tab.category) {
            (TabKind::All, None) => StoredTab::All,
            (TabKind::NewChapters, None) => StoredTab::NewChapters,
            (TabKind::Category, Some(id)) => StoredTab::Category(id),
            _ => return Err(Error::InvalidPortableBackup),
        };
        Ok(Self {
            tab: stored,
            is_hidden: tab.hidden,
        })
    }
}

macro_rules! same_variants {
    ($wire:ident, $stored:ident, [$($variant:ident),+ $(,)?]) => {
        impl From<$stored> for $wire {
            fn from(stored: $stored) -> Self {
                match stored {
                    $($stored::$variant => Self::$variant,)+
                }
            }
        }

        impl From<$wire> for $stored {
            fn from(wire: $wire) -> Self {
                match wire {
                    $($wire::$variant => Self::$variant,)+
                }
            }
        }
    };
}

same_variants!(
    Role,
    PersonRole,
    [
        Writer,
        Penciller,
        Inker,
        Colourist,
        Letterer,
        CoverArtist,
        Editor
    ]
);
same_variants!(Look, LibraryDisplay, [Grid, Compact, Covers, List]);
same_variants!(Grouping, LibraryGrouping, [None, Category, Folder, Creator]);
same_variants!(
    SortBy,
    SeriesOrder,
    [
        Title,
        DateAdded,
        LastRead,
        LastUpdated,
        UnreadCount,
        TimeLeft
    ]
);
same_variants!(Direction, SortDirection, [Ascending, Descending]);
same_variants!(Inclusion, StoredInclusion, [Any, Only, Hide]);
same_variants!(Treatment, AdultTreatment, [Show, Blur, Hide]);
