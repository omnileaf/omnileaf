use std::collections::BTreeMap;

use omnileaf_db::catalog::{
    FilterChoices, Inclusion as StoredInclusion, SeriesFilter, SeriesFormat as StoredFormat,
    SeriesListing, SeriesOrder, SeriesSort, SortDirection as StoredDirection,
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::adult_content::AdultView;

const QUICK_READ_SECONDS: u32 = 30 * 60;

fn smart_filters_kept(knows_speed: bool) -> Vec<SmartFilter> {
    knows_speed
        .then_some(SmartFilter::QuickReads)
        .into_iter()
        .chain([SmartFilter::Forgotten, SmartFilter::Duplicates])
        .collect()
}

fn quick_read_pages(seconds_per_page: Option<u32>) -> u32 {
    seconds_per_page
        .and_then(|seconds| (QUICK_READ_SECONDS - 1).checked_div(seconds))
        .unwrap_or(0)
}

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const UNOPENED_UNTIL_FORGOTTEN_MS: i64 = 90 * DAY_MS;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryListing {
    pub sort: LibrarySort,
    pub filter: LibraryFilter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySort {
    pub by: LibrarySortBy,
    pub direction: SortDirection,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LibrarySortBy {
    Title,
    DateAdded,
    LastRead,
    LastUpdated,
    UnreadCount,
    TimeLeft,
}

/// Ascending lists titles from A to Z, series added, updated or read longest ago first with those never read before them, the fewest unread books first, and the fewest pages left first with those whose pages aren't all counted last.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SortDirection {
    #[default]
    Ascending,
    Descending,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFilter {
    /// Holds a book not marked read.
    pub unread: Inclusion,
    /// Holds a book opened, or marked read.
    pub started: Inclusion,
    /// Has every book marked read.
    pub finished: Inclusion,
    /// Is one of these formats, or any format when empty.
    pub formats: Vec<SeriesFormat>,
    /// Is in one of these languages, or any language when empty.
    pub languages: Vec<String>,
    /// Carries one of these tags, or any tag when empty.
    pub tags: Vec<String>,
    /// Has an adult age rating, or is marked adult by hand.
    pub adult: Inclusion,
    /// Has a bookmarked page.
    pub bookmarked: Inclusion,
    /// Meets every one of these smart filters.
    pub smart: Vec<SmartFilter>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SmartFilter {
    /// Under 30 minutes left, at the reader's own reading speed.
    QuickReads,
    /// Not opened in three months.
    Forgotten,
    /// Holds the same book as another folder, even renamed.
    Duplicates,
    /// Downloaded and finished.
    ReadyToCleanUp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SeriesFormat {
    Comic,
    Manga,
    Book,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFilterChoices {
    pub formats: Vec<SeriesFormat>,
    pub languages: Vec<String>,
    pub tags: Vec<String>,
    #[serde(default)]
    #[specta(optional)]
    pub tag_aliases: BTreeMap<String, String>,
    pub rates_adult: bool,
    pub keeps_bookmarks: bool,
    pub smart: Vec<SmartFilter>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Inclusion {
    Any,
    Only,
    Hide,
}

impl Default for LibraryListing {
    fn default() -> Self {
        Self {
            sort: LibrarySort {
                by: LibrarySortBy::Title,
                direction: SortDirection::Ascending,
            },
            filter: LibraryFilter {
                unread: Inclusion::Any,
                started: Inclusion::Any,
                finished: Inclusion::Any,
                formats: Vec::new(),
                languages: Vec::new(),
                tags: Vec::new(),
                adult: Inclusion::Any,
                bookmarked: Inclusion::Any,
                smart: Vec::new(),
            },
        }
    }
}

impl LibraryListing {
    pub(crate) fn at(
        &self,
        now_ms: i64,
        adult: AdultView,
        seconds_per_page: Option<u32>,
    ) -> SeriesListing {
        SeriesListing {
            sort: SeriesSort {
                order: match self.sort.by {
                    LibrarySortBy::Title => SeriesOrder::Title,
                    LibrarySortBy::DateAdded => SeriesOrder::DateAdded,
                    LibrarySortBy::LastRead => SeriesOrder::LastRead,
                    LibrarySortBy::LastUpdated => SeriesOrder::LastUpdated,
                    LibrarySortBy::UnreadCount => SeriesOrder::UnreadCount,
                    LibrarySortBy::TimeLeft => SeriesOrder::TimeLeft,
                },
                direction: self.sort.direction.into(),
            },
            filter: self.filter.at(now_ms, adult, seconds_per_page),
        }
    }
}

impl From<SortDirection> for StoredDirection {
    fn from(direction: SortDirection) -> Self {
        match direction {
            SortDirection::Ascending => Self::Ascending,
            SortDirection::Descending => Self::Descending,
        }
    }
}

impl From<SeriesListing> for LibraryListing {
    fn from(listing: SeriesListing) -> Self {
        Self {
            sort: LibrarySort {
                by: match listing.sort.order {
                    SeriesOrder::Title => LibrarySortBy::Title,
                    SeriesOrder::DateAdded => LibrarySortBy::DateAdded,
                    SeriesOrder::LastRead => LibrarySortBy::LastRead,
                    SeriesOrder::LastUpdated => LibrarySortBy::LastUpdated,
                    SeriesOrder::UnreadCount => LibrarySortBy::UnreadCount,
                    SeriesOrder::TimeLeft => LibrarySortBy::TimeLeft,
                },
                direction: match listing.sort.direction {
                    StoredDirection::Ascending => SortDirection::Ascending,
                    StoredDirection::Descending => SortDirection::Descending,
                },
            },
            filter: listing.filter.into(),
        }
    }
}

impl LibraryFilterChoices {
    pub(crate) fn new(stored: FilterChoices, adult: AdultView, knows_speed: bool) -> Self {
        let keeps_bookmarks = !stored.formats.is_empty();
        Self {
            formats: stored.formats.into_iter().map(SeriesFormat::from).collect(),
            languages: stored.languages,
            tags: stored.tags,
            tag_aliases: stored.tag_aliases,
            rates_adult: !adult.leaves_out_adult_series()
                && adult
                    .setting()
                    .counts_as_adult(stored.holds_rated_adult, stored.holds_marked_adult),
            keeps_bookmarks,
            smart: smart_filters_kept(knows_speed),
        }
    }
}

impl LibraryFilter {
    pub(crate) fn at(
        &self,
        now_ms: i64,
        adult: AdultView,
        seconds_per_page: Option<u32>,
    ) -> SeriesFilter {
        SeriesFilter {
            unread: self.unread.into(),
            started: self.started.into(),
            finished: self.finished.into(),
            last_read_before_ms: self
                .smart
                .contains(&SmartFilter::Forgotten)
                .then(|| now_ms.saturating_sub(UNOPENED_UNTIL_FORGOTTEN_MS)),
            duplicates: if self.smart.contains(&SmartFilter::Duplicates) {
                StoredInclusion::Only
            } else {
                StoredInclusion::Any
            },
            formats: self
                .formats
                .iter()
                .copied()
                .map(StoredFormat::from)
                .collect(),
            languages: self.languages.clone(),
            tags: self.tags.clone(),
            bookmarked: self.bookmarked.into(),
            adult: if adult.leaves_out_adult_series() {
                StoredInclusion::Hide
            } else {
                self.adult.into()
            },
            counts_age_ratings: adult.setting().counts_age_ratings,
            pages_left_at_most: self
                .smart
                .contains(&SmartFilter::QuickReads)
                .then(|| quick_read_pages(seconds_per_page)),
        }
    }
}

impl From<SeriesFilter> for LibraryFilter {
    fn from(filter: SeriesFilter) -> Self {
        Self {
            unread: filter.unread.into(),
            started: filter.started.into(),
            finished: filter.finished.into(),
            ..LibraryListing::default().filter
        }
    }
}

impl From<SeriesFormat> for StoredFormat {
    fn from(format: SeriesFormat) -> Self {
        match format {
            SeriesFormat::Comic => Self::Comic,
            SeriesFormat::Manga => Self::Manga,
            SeriesFormat::Book => Self::Book,
        }
    }
}

impl From<StoredFormat> for SeriesFormat {
    fn from(format: StoredFormat) -> Self {
        match format {
            StoredFormat::Comic => Self::Comic,
            StoredFormat::Manga => Self::Manga,
            StoredFormat::Book => Self::Book,
        }
    }
}

impl From<Inclusion> for StoredInclusion {
    fn from(inclusion: Inclusion) -> Self {
        match inclusion {
            Inclusion::Any => Self::Any,
            Inclusion::Only => Self::Only,
            Inclusion::Hide => Self::Hide,
        }
    }
}

impl From<StoredInclusion> for Inclusion {
    fn from(inclusion: StoredInclusion) -> Self {
        match inclusion {
            StoredInclusion::Any => Self::Any,
            StoredInclusion::Only => Self::Only,
            StoredInclusion::Hide => Self::Hide,
        }
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_db::catalog;

    use super::*;
    use crate::series_overview::SeriesOverview;

    const NOW_MS: i64 = 1_790_000_000_000;
    const NINETY_DAYS_MS: i64 = 7_776_000_000;

    #[test]
    fn lists_a_new_library_from_a_to_z_unfiltered() {
        let listing = LibraryListing::default();

        assert_eq!(
            listing.at(NOW_MS, AdultView::default(), None),
            SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title))
        );
    }

    #[test]
    fn crosses_to_the_interface_with_each_choice_named() {
        let listing = LibraryListing {
            sort: LibrarySort {
                by: LibrarySortBy::DateAdded,
                direction: SortDirection::Descending,
            },
            filter: LibraryFilter {
                unread: Inclusion::Only,
                started: Inclusion::Any,
                finished: Inclusion::Hide,
                formats: vec![SeriesFormat::Manga],
                languages: vec!["ja".to_owned()],
                tags: vec!["Seinen".to_owned()],
                adult: Inclusion::Hide,
                bookmarked: Inclusion::Only,
                smart: vec![SmartFilter::QuickReads, SmartFilter::ReadyToCleanUp],
            },
        };

        let json = serde_json::to_value(listing).unwrap();

        assert_eq!(
            json,
            serde_json::json!({
                "sort": { "by": "dateAdded", "direction": "descending" },
                "filter": {
                    "unread": "only",
                    "started": "any",
                    "finished": "hide",
                    "formats": ["manga"],
                    "languages": ["ja"],
                    "tags": ["Seinen"],
                    "adult": "hide",
                    "bookmarked": "only",
                    "smart": ["quickReads", "readyToCleanUp"],
                },
            })
        );
    }

    #[test]
    fn starts_a_new_library_narrowed_by_no_format_language_tag_rating_or_bookmark() {
        let filter = LibraryListing::default().filter;

        assert_eq!(
            (
                filter.formats,
                filter.languages,
                filter.tags,
                filter.adult,
                filter.bookmarked,
            ),
            (
                Vec::new(),
                Vec::new(),
                Vec::new(),
                Inclusion::Any,
                Inclusion::Any
            )
        );
    }

    #[test]
    fn asks_for_the_series_last_read_more_than_ninety_days_ago_once_forgotten_is_on() {
        let filter = LibraryFilter {
            smart: vec![SmartFilter::Forgotten],
            ..LibraryListing::default().filter
        };

        let stored = filter.at(NOW_MS, AdultView::default(), None);

        assert_eq!(stored.last_read_before_ms, Some(NOW_MS - NINETY_DAYS_MS));
    }

    #[test]
    fn asks_for_only_the_series_holding_a_book_stored_twice_once_duplicates_is_on() {
        let filter = LibraryFilter {
            smart: vec![SmartFilter::Duplicates],
            ..LibraryListing::default().filter
        };

        let stored = filter.at(NOW_MS, AdultView::default(), None);

        assert_eq!(stored.duplicates, StoredInclusion::Only);
    }

    fn quick_reads_filter() -> LibraryFilter {
        LibraryFilter {
            smart: vec![SmartFilter::QuickReads],
            ..LibraryListing::default().filter
        }
    }

    fn pages_asked_for_at(seconds_per_page: Option<u32>) -> Option<u32> {
        quick_reads_filter()
            .at(NOW_MS, AdultView::default(), seconds_per_page)
            .pages_left_at_most
    }

    #[test]
    fn asks_for_149_pages_left_at_most_at_12_seconds_a_page() {
        assert_eq!(pages_asked_for_at(Some(12)), Some(149));
    }

    #[test]
    fn asks_for_1799_pages_left_at_most_at_one_second_a_page() {
        assert_eq!(pages_asked_for_at(Some(1)), Some(1799));
    }

    #[test]
    fn asks_for_no_pages_once_a_single_page_takes_thirty_minutes() {
        assert_eq!(
            [1800, 1801, 3600].map(|seconds| pages_asked_for_at(Some(seconds))),
            [Some(0); 3]
        );
    }

    #[test]
    fn asks_for_no_pages_while_the_reading_speed_is_unknown() {
        assert_eq!(pages_asked_for_at(None), Some(0));
    }

    #[test]
    fn asks_for_no_pages_left_limit_unless_quick_reads_is_on() {
        let filter = LibraryFilter {
            smart: vec![SmartFilter::Forgotten, SmartFilter::Duplicates],
            ..LibraryListing::default().filter
        };

        let stored = filter.at(NOW_MS, AdultView::default(), Some(12));

        assert_eq!(stored.pages_left_at_most, None);
    }

    fn is_under_thirty_minutes_left_as_the_overview_counts_it(
        pages_left: u32,
        seconds_per_page: u32,
    ) -> bool {
        let overview = SeriesOverview::new(
            catalog::SeriesOverview {
                id: omnileaf_sync_proto::SeriesId::local("Sample Series 04").unwrap(),
                local_number: 4,
                title: "Sample Series 04".to_owned(),
                file_title: "Sample Series 04".to_owned(),
                title_source: None,
                year: None,
                language: None,
                book_count: 8,
                read_count: 2,
                cover: None,
                folder: None,
                series_folder: None,
                pages_left: Some(pages_left),
                is_rated_adult: false,
                is_marked_adult: false,
                bookmark_count: 0,
                books_not_connected: 0,
            },
            None,
            Some(seconds_per_page),
        );
        overview
            .seconds_left
            .is_some_and(|seconds| seconds < QUICK_READ_SECONDS)
    }

    #[test]
    fn asks_for_the_most_pages_left_that_the_overview_still_counts_as_a_quick_read() {
        for seconds_per_page in 1..=3600_u32 {
            let most_pages = pages_asked_for_at(Some(seconds_per_page)).unwrap();

            let at_most = most_pages == 0
                || is_under_thirty_minutes_left_as_the_overview_counts_it(
                    most_pages,
                    seconds_per_page,
                );
            let one_more = is_under_thirty_minutes_left_as_the_overview_counts_it(
                most_pages + 1,
                seconds_per_page,
            );

            assert_eq!(
                (at_most, one_more),
                (true, false),
                "{most_pages} pages at {seconds_per_page} s a page"
            );
        }
    }

    #[test]
    fn offers_quick_reads_first_once_a_reading_speed_is_known() {
        let choices =
            LibraryFilterChoices::new(FilterChoices::default(), AdultView::default(), true);

        assert_eq!(
            choices.smart,
            [
                SmartFilter::QuickReads,
                SmartFilter::Forgotten,
                SmartFilter::Duplicates
            ]
        );
    }

    #[test]
    fn offers_no_quick_reads_while_no_reading_speed_is_known() {
        let choices =
            LibraryFilterChoices::new(FilterChoices::default(), AdultView::default(), false);

        assert_eq!(
            choices.smart,
            [SmartFilter::Forgotten, SmartFilter::Duplicates]
        );
    }

    #[test]
    fn starts_a_new_library_with_no_smart_filter_on() {
        assert_eq!(LibraryListing::default().filter.smart, Vec::new());
    }

    #[test]
    fn stores_a_listing_and_reads_it_back_unchanged() {
        let listing = LibraryListing {
            sort: LibrarySort {
                by: LibrarySortBy::Title,
                direction: SortDirection::Descending,
            },
            filter: LibraryFilter {
                unread: Inclusion::Hide,
                started: Inclusion::Only,
                finished: Inclusion::Any,
                ..LibraryListing::default().filter
            },
        };

        let read = LibraryListing::from(listing.at(NOW_MS, AdultView::default(), None));

        assert_eq!(read, listing);
    }
}
