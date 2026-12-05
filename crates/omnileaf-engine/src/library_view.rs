use omnileaf_db::library_view::{
    LibraryDisplay as StoredDisplay, LibraryGrouping as StoredGrouping, OnCovers as StoredOnCovers,
    StoredLibraryView,
};
use omnileaf_db::limits;
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};

use crate::Platform;

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a switch of its own in the view options"
)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryView {
    pub display: LibraryDisplay,
    pub covers_per_row: CoversPerRow,
    /// Draws as many covers a row as the width allows, rather than `covers_per_row`.
    pub fits_covers_to_width: bool,
    /// Draws a series of more than one book as a stack of covers.
    pub stacks_series_covers: bool,
    pub group_by: LibraryGrouping,
    /// Shows the library's categories as tabs above it, once it has two or more.
    pub shows_category_tabs: bool,
    pub shows_item_counts: bool,
    /// Shows the books started and not finished in a row above the library.
    pub shows_continue_row: bool,
    pub on_covers: OnCovers,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LibraryGrouping {
    #[default]
    None,
    Category,
    Folder,
    Creator,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a switch of its own in the view options"
)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct OnCovers {
    pub shows_unread_count: bool,
    pub shows_volume_and_chapter_counts: bool,
    pub shows_downloaded: bool,
    pub shows_language: bool,
    pub shows_reading_progress: bool,
    pub shows_continue_button: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LibraryDisplay {
    Grid,
    Compact,
    Covers,
    List,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CoversPerRow {
    pub phone: PhoneCoversPerRow,
    pub tablet: TabletCoversPerRow,
    pub desktop: DesktopCoversPerRow,
}

pub type PhoneCoversPerRow = CoversPerRowCount<
    { limits::FEWEST_PHONE_COVERS_PER_ROW },
    { limits::MOST_PHONE_COVERS_PER_ROW },
>;
pub type TabletCoversPerRow = CoversPerRowCount<
    { limits::FEWEST_TABLET_COVERS_PER_ROW },
    { limits::MOST_TABLET_COVERS_PER_ROW },
>;
pub type DesktopCoversPerRow = CoversPerRowCount<
    { limits::FEWEST_DESKTOP_COVERS_PER_ROW },
    { limits::MOST_DESKTOP_COVERS_PER_ROW },
>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(into = "u8", try_from = "u8")]
pub struct CoversPerRowCount<const FEWEST: u8, const MOST: u8>(u8);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
pub struct CoversPerRowRange {
    pub fewest: u8,
    pub most: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
pub struct CoversPerRowRanges {
    pub phone: CoversPerRowRange,
    pub tablet: CoversPerRowRange,
    pub desktop: CoversPerRowRange,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
#[error("show {found} covers per row, outside the {fewest} to {most} this size holds")]
pub struct CoversPerRowOutOfRange {
    pub found: u8,
    pub fewest: u8,
    pub most: u8,
}

impl CoversPerRow {
    pub const RANGES: CoversPerRowRanges = CoversPerRowRanges {
        phone: PhoneCoversPerRow::RANGE,
        tablet: TabletCoversPerRow::RANGE,
        desktop: DesktopCoversPerRow::RANGE,
    };
}

impl<const FEWEST: u8, const MOST: u8> CoversPerRowCount<FEWEST, MOST> {
    pub const RANGE: CoversPerRowRange = CoversPerRowRange {
        fewest: FEWEST,
        most: MOST,
    };

    #[must_use]
    pub const fn get(self) -> u8 {
        self.0
    }
}

impl<const FEWEST: u8, const MOST: u8> TryFrom<u8> for CoversPerRowCount<FEWEST, MOST> {
    type Error = CoversPerRowOutOfRange;

    fn try_from(count: u8) -> Result<Self, Self::Error> {
        if (FEWEST..=MOST).contains(&count) {
            Ok(Self(count))
        } else {
            Err(CoversPerRowOutOfRange {
                found: count,
                fewest: FEWEST,
                most: MOST,
            })
        }
    }
}

impl<const FEWEST: u8, const MOST: u8> From<CoversPerRowCount<FEWEST, MOST>> for u8 {
    fn from(count: CoversPerRowCount<FEWEST, MOST>) -> Self {
        count.0
    }
}

impl<const FEWEST: u8, const MOST: u8> Type for CoversPerRowCount<FEWEST, MOST> {
    fn definition(types: &mut Types) -> DataType {
        u8::definition(types)
    }
}

const fn stacks_series_covers_by_default(platform: Platform) -> bool {
    match platform {
        Platform::Android => false,
        Platform::Ios | Platform::Macos | Platform::Windows | Platform::Linux => true,
    }
}

impl LibraryView {
    #[must_use]
    pub fn default_on(platform: Platform) -> Self {
        Self {
            stacks_series_covers: stacks_series_covers_by_default(platform),
            ..Self::default()
        }
    }
}

impl Default for LibraryView {
    fn default() -> Self {
        Self {
            display: LibraryDisplay::Grid,
            covers_per_row: CoversPerRow {
                phone: CoversPerRowCount(3),
                tablet: CoversPerRowCount(5),
                desktop: CoversPerRowCount(6),
            },
            fits_covers_to_width: true,
            stacks_series_covers: true,
            group_by: LibraryGrouping::None,
            shows_category_tabs: true,
            shows_item_counts: true,
            shows_continue_row: false,
            on_covers: OnCovers {
                shows_unread_count: true,
                shows_volume_and_chapter_counts: false,
                shows_downloaded: true,
                shows_language: false,
                shows_reading_progress: true,
                shows_continue_button: false,
            },
        }
    }
}

impl From<OnCovers> for StoredOnCovers {
    fn from(on_covers: OnCovers) -> Self {
        Self {
            shows_unread_count: on_covers.shows_unread_count,
            shows_volume_and_chapter_counts: on_covers.shows_volume_and_chapter_counts,
            shows_downloaded: on_covers.shows_downloaded,
            shows_language: on_covers.shows_language,
            shows_reading_progress: on_covers.shows_reading_progress,
            shows_continue_button: on_covers.shows_continue_button,
        }
    }
}

impl From<StoredOnCovers> for OnCovers {
    fn from(stored: StoredOnCovers) -> Self {
        Self {
            shows_unread_count: stored.shows_unread_count,
            shows_volume_and_chapter_counts: stored.shows_volume_and_chapter_counts,
            shows_downloaded: stored.shows_downloaded,
            shows_language: stored.shows_language,
            shows_reading_progress: stored.shows_reading_progress,
            shows_continue_button: stored.shows_continue_button,
        }
    }
}

impl From<LibraryView> for StoredLibraryView {
    fn from(view: LibraryView) -> Self {
        Self {
            display: match view.display {
                LibraryDisplay::Grid => StoredDisplay::Grid,
                LibraryDisplay::Compact => StoredDisplay::Compact,
                LibraryDisplay::Covers => StoredDisplay::Covers,
                LibraryDisplay::List => StoredDisplay::List,
            },
            phone_covers_per_row: view.covers_per_row.phone.get(),
            tablet_covers_per_row: view.covers_per_row.tablet.get(),
            desktop_covers_per_row: view.covers_per_row.desktop.get(),
            fits_covers_to_width: view.fits_covers_to_width,
            stacks_series_covers: view.stacks_series_covers,
            group_by: match view.group_by {
                LibraryGrouping::None => StoredGrouping::None,
                LibraryGrouping::Category => StoredGrouping::Category,
                LibraryGrouping::Folder => StoredGrouping::Folder,
                LibraryGrouping::Creator => StoredGrouping::Creator,
            },
            shows_category_tabs: view.shows_category_tabs,
            shows_item_counts: view.shows_item_counts,
            shows_continue_row: view.shows_continue_row,
            on_covers: view.on_covers.into(),
        }
    }
}

impl TryFrom<StoredLibraryView> for LibraryView {
    type Error = CoversPerRowOutOfRange;

    fn try_from(stored: StoredLibraryView) -> Result<Self, Self::Error> {
        Ok(Self {
            display: match stored.display {
                StoredDisplay::Grid => LibraryDisplay::Grid,
                StoredDisplay::Compact => LibraryDisplay::Compact,
                StoredDisplay::Covers => LibraryDisplay::Covers,
                StoredDisplay::List => LibraryDisplay::List,
            },
            covers_per_row: CoversPerRow {
                phone: stored.phone_covers_per_row.try_into()?,
                tablet: stored.tablet_covers_per_row.try_into()?,
                desktop: stored.desktop_covers_per_row.try_into()?,
            },
            fits_covers_to_width: stored.fits_covers_to_width,
            stacks_series_covers: stored.stacks_series_covers,
            group_by: match stored.group_by {
                StoredGrouping::None => LibraryGrouping::None,
                StoredGrouping::Category => LibraryGrouping::Category,
                StoredGrouping::Folder => LibraryGrouping::Folder,
                StoredGrouping::Creator => LibraryGrouping::Creator,
            },
            shows_category_tabs: stored.shows_category_tabs,
            shows_item_counts: stored.shows_item_counts,
            shows_continue_row: stored.shows_continue_row,
            on_covers: stored.on_covers.into(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_a_new_library_as_a_grid_of_three_five_and_six_covers_per_row_with_its_item_count() {
        let view = LibraryView::default();

        let widths = (
            view.covers_per_row.phone.get(),
            view.covers_per_row.tablet.get(),
            view.covers_per_row.desktop.get(),
        );
        assert_eq!(view.display, LibraryDisplay::Grid);
        assert_eq!(widths, (3, 5, 6));
        assert!(view.shows_item_counts);
    }

    #[test]
    fn shows_a_new_library_s_unread_downloaded_and_progress_badges_but_not_its_language_or_continue_button()
     {
        let view = LibraryView::default();

        assert_eq!(
            view.on_covers,
            OnCovers {
                shows_unread_count: true,
                shows_volume_and_chapter_counts: false,
                shows_downloaded: true,
                shows_language: false,
                shows_reading_progress: true,
                shows_continue_button: false,
            }
        );
    }

    #[test]
    fn leaves_the_volume_and_chapter_counts_off_covers_of_a_new_library() {
        let view = LibraryView::default();

        assert!(!view.on_covers.shows_volume_and_chapter_counts);
    }

    #[test]
    fn stores_the_volume_and_chapter_counts_on_covers_and_reads_them_back() {
        let view = LibraryView {
            on_covers: OnCovers {
                shows_volume_and_chapter_counts: true,
                ..LibraryView::default().on_covers
            },
            ..LibraryView::default()
        };

        let read = LibraryView::try_from(StoredLibraryView::from(view));

        assert_eq!(read, Ok(view));
    }

    #[test]
    fn shows_a_new_library_s_category_tabs_ungrouped() {
        let view = LibraryView::default();

        assert_eq!(
            (view.shows_category_tabs, view.group_by),
            (true, LibraryGrouping::None)
        );
    }

    #[test]
    fn fits_a_new_library_s_covers_to_the_width() {
        let view = LibraryView::default();

        assert!(view.fits_covers_to_width);
    }

    #[test]
    fn stacks_a_new_library_s_series_covers() {
        let view = LibraryView::default();

        assert!(view.stacks_series_covers);
    }

    #[test]
    fn keeps_a_new_library_s_covers_flat_on_android_and_stacks_them_elsewhere() {
        let platforms = [
            Platform::Android,
            Platform::Ios,
            Platform::Macos,
            Platform::Windows,
            Platform::Linux,
        ];

        let stacked =
            platforms.map(|platform| LibraryView::default_on(platform).stacks_series_covers);

        assert_eq!(stacked, [false, true, true, true, true]);
    }

    #[test]
    fn stores_unstacked_series_covers_and_reads_them_back() {
        let view = LibraryView {
            stacks_series_covers: false,
            ..LibraryView::default()
        };

        let read = LibraryView::try_from(StoredLibraryView::from(view));

        assert_eq!(read, Ok(view));
    }

    #[test]
    fn leaves_a_new_library_without_the_continue_reading_row() {
        let view = LibraryView::default();

        assert!(!view.shows_continue_row);
    }

    #[test]
    fn crosses_to_the_interface_with_each_size_s_covers_per_row_as_a_number() {
        let view = LibraryView::default();

        let json = serde_json::to_value(view).unwrap();

        assert_eq!(
            json,
            serde_json::json!({
                "display": "grid",
                "coversPerRow": { "phone": 3, "tablet": 5, "desktop": 6 },
                "fitsCoversToWidth": true,
                "stacksSeriesCovers": true,
                "groupBy": "none",
                "showsCategoryTabs": true,
                "showsItemCounts": true,
                "showsContinueRow": false,
                "onCovers": {
                    "showsUnreadCount": true,
                    "showsVolumeAndChapterCounts": false,
                    "showsDownloaded": true,
                    "showsLanguage": false,
                    "showsReadingProgress": true,
                    "showsContinueButton": false,
                },
            })
        );
    }

    #[test]
    fn refuses_more_covers_per_row_than_a_phone_holds() {
        let outcome = serde_json::from_value::<LibraryView>(serde_json::json!({
            "display": "list",
            "coversPerRow": { "phone": 6, "tablet": 5, "desktop": 6 },
            "fitsCoversToWidth": false,
            "showsItemCounts": false,
                "showsContinueRow": false,
            "onCovers": {
                "showsUnreadCount": true,
                "showsDownloaded": true,
                "showsLanguage": false,
                "showsReadingProgress": true,
                "showsContinueButton": false,
            },
        }));

        assert!(outcome.is_err());
    }

    #[test]
    fn refuses_fewer_covers_per_row_than_a_desktop_holds() {
        let outcome = DesktopCoversPerRow::try_from(3);

        assert_eq!(
            outcome,
            Err(CoversPerRowOutOfRange {
                found: 3,
                fewest: 4,
                most: 12,
            })
        );
    }

    #[test]
    fn takes_every_count_from_the_fewest_to_the_most_a_tablet_holds() {
        let counts: Vec<u8> = (0..=u8::MAX)
            .filter_map(|count| TabletCoversPerRow::try_from(count).ok())
            .map(TabletCoversPerRow::get)
            .collect();

        assert_eq!(counts, [3, 4, 5, 6, 7, 8]);
    }

    #[test]
    fn stores_covers_only_and_reads_it_back() {
        let view = LibraryView {
            display: LibraryDisplay::Covers,
            ..LibraryView::default()
        };

        let read = LibraryView::try_from(StoredLibraryView::from(view));

        assert_eq!(read, Ok(view));
    }

    #[test]
    fn stores_a_view_grouped_by_creator_and_reads_it_back() {
        let view = LibraryView {
            group_by: LibraryGrouping::Creator,
            ..LibraryView::default()
        };

        let read = LibraryView::try_from(StoredLibraryView::from(view));

        assert_eq!(read, Ok(view));
    }

    #[test]
    fn names_covers_only_covers_for_the_interface() {
        let sent = serde_json::to_value(LibraryDisplay::Covers).unwrap();

        assert_eq!(sent, serde_json::json!("covers"));
    }

    #[test]
    fn stores_a_view_and_reads_it_back_unchanged() {
        let view = LibraryView {
            display: LibraryDisplay::Compact,
            covers_per_row: CoversPerRow {
                phone: PhoneCoversPerRow::try_from(5).unwrap(),
                tablet: TabletCoversPerRow::try_from(8).unwrap(),
                desktop: DesktopCoversPerRow::try_from(12).unwrap(),
            },
            fits_covers_to_width: false,
            stacks_series_covers: false,
            group_by: LibraryGrouping::Folder,
            shows_category_tabs: false,
            shows_item_counts: true,
            shows_continue_row: true,
            on_covers: OnCovers {
                shows_unread_count: false,
                shows_volume_and_chapter_counts: true,
                shows_downloaded: true,
                shows_language: true,
                shows_reading_progress: false,
                shows_continue_button: true,
            },
        };

        let read = LibraryView::try_from(StoredLibraryView::from(view));

        assert_eq!(read, Ok(view));
    }
}
