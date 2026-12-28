use omnileaf_sync_proto::{CategoryId, SeriesId};
use rusqlite::{Connection, OptionalExtension, ToSql};

use crate::{
    Error,
    catalog::{
        RootId,
        category_series::{category_series_page, members_of_category},
        categoryless_series::{categoryless_series_page, in_no_category_candidates},
        folder_series::folder_series_page,
        page::{Page, PageRequest},
        series_listing::{
            FilterParams, SeriesListing, SeriesOrder, SeriesSort, SortDirection, TagParams,
            counted_conditions,
        },
        series_order::before_series,
        series_page::{SeriesSummary, series_page},
        staged_rows::snapshot,
        writer_series::writer_series_page,
        writerless_series::writerless_series_page,
    },
};

/// The whole library or one of the parts it is grouped into, each of which lists its series in the same orders.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SeriesSection {
    All,
    Category(CategoryId),
    Categoryless,
    Folder(RootId),
    Writer(String),
    Writerless,
}

impl SeriesSection {
    pub(crate) fn named(&self) -> Option<(&'static str, &dyn ToSql)> {
        match self {
            Self::Category(category) => Some((":category", category.as_bytes())),
            Self::Folder(root) => Some((":root", &root.0)),
            Self::Writer(name) => Some((":writer", name)),
            Self::All | Self::Categoryless | Self::Writerless => None,
        }
    }
}

struct PlacesBothWays {
    ascending: &'static str,
    descending: &'static str,
}

struct Places {
    title: PlacesBothWays,
    date_added: PlacesBothWays,
    last_read: PlacesBothWays,
    last_updated: PlacesBothWays,
    unread_count: PlacesBothWays,
    time_left: PlacesBothWays,
}

macro_rules! places_both_ways {
    ($counted:expr, $key:literal) => {
        PlacesBothWays {
            ascending: concat!($counted, " AND ", before_series!(ascending, $key)),
            descending: concat!($counted, " AND ", before_series!(descending, $key)),
        }
    };
}

macro_rules! places {
    ($counted:expr) => {
        Places {
            title: places_both_ways!($counted, "title_key"),
            date_added: places_both_ways!($counted, "added_at_ms"),
            last_read: places_both_ways!($counted, "last_read_at_ms"),
            last_updated: places_both_ways!($counted, "updated_at_ms"),
            unread_count: places_both_ways!($counted, "unread_count"),
            time_left: places_both_ways!($counted, "time_left_key"),
        }
    };
}

/// Counts along the order's own index, so only the rows before the place are read.
macro_rules! places_along {
    ($index:literal, $key:literal) => {
        places_both_ways!(
            concat!(
                "SELECT count(*) FROM series INDEXED BY ",
                $index,
                " WHERE series.reading_stage IN (:unstarted, :in_progress, :finished)",
                counted_conditions!()
            ),
            $key
        )
    };
}

const IN_LIBRARY: Places = Places {
    title: places_along!("series_by_stage_and_title", "title_key"),
    date_added: places_along!("series_by_stage_and_added", "added_at_ms"),
    last_read: places_along!("series_by_stage_and_last_read", "last_read_at_ms"),
    last_updated: places_along!("series_by_stage_and_updated", "updated_at_ms"),
    unread_count: places_along!("series_by_stage_and_unread", "unread_count"),
    time_left: places_along!("series_by_stage_and_time_left", "time_left_key"),
};

const IN_CATEGORY: Places = places!(concat!(
    "SELECT count(*)",
    members_of_category!(),
    counted_conditions!()
));

const IN_NO_CATEGORY: Places = places!(concat!(
    "SELECT count(*)",
    in_no_category_candidates!(),
    counted_conditions!()
));

macro_rules! series_among {
    ($within:expr) => {
        concat!(
            " FROM series
            WHERE series.reading_stage IN (:unstarted, :in_progress, :finished)
                AND series.local_id ",
            $within,
            $crate::catalog::series_listing::counted_conditions!()
        )
    };
}

macro_rules! series_listed_in_folder {
    () => {
        $crate::catalog::series_place::series_among!(concat!(
            "IN (",
            $crate::catalog::folder_series::series_in_folder!(),
            ")"
        ))
    };
}

macro_rules! series_listed_by_writer {
    () => {
        $crate::catalog::series_place::series_among!(concat!(
            "IN (",
            $crate::catalog::writer_series::series_naming_writer!(),
            ")"
        ))
    };
}

macro_rules! series_listed_without_writer {
    () => {
        $crate::catalog::series_place::series_among!(concat!(
            "NOT IN (",
            $crate::catalog::writerless_series::series_naming_a_writer!(),
            ")"
        ))
    };
}

pub(crate) use series_among;
pub(crate) use series_listed_by_writer;
pub(crate) use series_listed_in_folder;
pub(crate) use series_listed_without_writer;

const IN_FOLDER: Places = places!(concat!("SELECT count(*)", series_listed_in_folder!()));

const NAMING_WRITER: Places = places!(concat!("SELECT count(*)", series_listed_by_writer!()));

const NAMING_NO_WRITER: Places =
    places!(concat!("SELECT count(*)", series_listed_without_writer!()));

const IS_KNOWN: &str = "SELECT 1 FROM series WHERE id = ?1";

impl Places {
    const fn along(&self, sort: SeriesSort) -> &'static str {
        let both_ways = match sort.order {
            SeriesOrder::Title => &self.title,
            SeriesOrder::DateAdded => &self.date_added,
            SeriesOrder::LastRead => &self.last_read,
            SeriesOrder::LastUpdated => &self.last_updated,
            SeriesOrder::UnreadCount => &self.unread_count,
            SeriesOrder::TimeLeft => &self.time_left,
        };
        match sort.direction {
            SortDirection::Ascending => both_ways.ascending,
            SortDirection::Descending => both_ways.descending,
        }
    }
}

/// How many series the section lists before `series`, which is where it stands in the list or, when the filter leaves it out, where it would; absent once the library no longer knows it.
#[tracing::instrument(skip_all, fields(?listing))]
pub fn series_place(
    connection: &Connection,
    section: &SeriesSection,
    listing: &SeriesListing,
    series: SeriesId,
) -> Result<Option<u32>, Error> {
    let _snapshot = snapshot(connection)?;
    let id = series.as_bytes();
    let is_known = connection
        .prepare_cached(IS_KNOWN)?
        .query_row([id], |_| Ok(()))
        .optional()?
        .is_some();
    if !is_known {
        return Ok(None);
    }
    let tags = TagParams::read(connection, &listing.filter)?;
    let filter = FilterParams::of(&listing.filter, &tags);
    let places = match section {
        SeriesSection::All => &IN_LIBRARY,
        SeriesSection::Category(_) => &IN_CATEGORY,
        SeriesSection::Categoryless => &IN_NO_CATEGORY,
        SeriesSection::Folder(_) => &IN_FOLDER,
        SeriesSection::Writer(_) => &NAMING_WRITER,
        SeriesSection::Writerless => &NAMING_NO_WRITER,
    };
    let mut params = filter.named().to_vec();
    params.push((":placed", &id));
    params.extend(section.named());
    Ok(Some(
        connection
            .prepare(places.along(listing.sort))?
            .query_row(params.as_slice(), |row| row.get(0))?,
    ))
}

pub fn section_series_page(
    connection: &Connection,
    section: &SeriesSection,
    listing: &SeriesListing,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    match section {
        SeriesSection::All => series_page(connection, listing, request),
        SeriesSection::Category(id) => category_series_page(connection, *id, listing, request),
        SeriesSection::Categoryless => categoryless_series_page(connection, listing, request),
        SeriesSection::Folder(root) => folder_series_page(connection, *root, listing, request),
        SeriesSection::Writer(name) => writer_series_page(connection, name, listing, request),
        SeriesSection::Writerless => writerless_series_page(connection, listing, request),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{catalog::staged_rows::plans::tag_list_steps, scratch::ScratchLibrary};

    fn finding_the_series_placed(subquery: u8) -> [String; 2] {
        [
            format!("SCALAR SUBQUERY {subquery}"),
            "SEARCH placed USING INDEX sqlite_autoindex_series_1 (id=?)".to_owned(),
        ]
    }

    fn counting_a_stretch_of(index: &str, key: &str, side: char) -> Vec<String> {
        [format!(
            "SEARCH series USING {index} (reading_stage=? AND ({key},id){side}(?,?))"
        )]
        .into_iter()
        .chain(finding_the_series_placed(3))
        .chain(tag_list_steps(2))
        .chain(["REUSE SUBQUERY 3".to_owned()])
        .collect()
    }

    #[test]
    fn counts_only_the_rows_before_the_place_along_each_order_s_own_index() {
        let scratch = ScratchLibrary::new("series-place-plan");

        for (order, index, key) in [
            (
                SeriesOrder::Title,
                "INDEX series_by_stage_and_title",
                "title_key",
            ),
            (
                SeriesOrder::DateAdded,
                "INDEX series_by_stage_and_added",
                "added_at_ms",
            ),
            (
                SeriesOrder::LastRead,
                "INDEX series_by_stage_and_last_read",
                "last_read_at_ms",
            ),
            (
                SeriesOrder::LastUpdated,
                "INDEX series_by_stage_and_updated",
                "updated_at_ms",
            ),
            (
                SeriesOrder::UnreadCount,
                "INDEX series_by_stage_and_unread",
                "unread_count",
            ),
            (
                SeriesOrder::TimeLeft,
                "COVERING INDEX series_by_stage_and_time_left",
                "time_left_key",
            ),
        ] {
            let plans = [SeriesSort::ascending(order), SeriesSort::descending(order)]
                .map(|sort| scratch.query_plan(IN_LIBRARY.along(sort)));

            assert_eq!(
                plans,
                ['<', '>'].map(|side| counting_a_stretch_of(index, key, side))
            );
        }
    }

    #[test]
    fn finds_the_series_of_a_part_of_the_library_by_that_part_s_own_index() {
        let scratch = ScratchLibrary::new("series-place-part-plan");
        let sort = SeriesSort::ascending(SeriesOrder::Title);

        for (places, step) in [
            (
                &IN_CATEGORY,
                "SEARCH category_member USING PRIMARY KEY (category_id=?)",
            ),
            (
                &IN_NO_CATEGORY,
                "SCAN series_kept_categories USING COVERING INDEX series_in_no_category",
            ),
            (
                &IN_FOLDER,
                "SEARCH book_file USING INDEX sqlite_autoindex_book_file_1 (root_id=?)",
            ),
            (
                &NAMING_WRITER,
                "SEARCH series_person USING COVERING INDEX series_person_by_name (name=?)",
            ),
            (
                &NAMING_NO_WRITER,
                "SCAN series_person USING COVERING INDEX series_person_by_writer",
            ),
        ] {
            let plan = scratch.query_plan(places.along(sort));

            assert!(plan.iter().any(|found| found == step), "{plan:?}");
            assert!(!plan.iter().any(|found| found == "SCAN series"), "{plan:?}");
        }
    }
}
