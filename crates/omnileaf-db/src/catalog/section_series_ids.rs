use omnileaf_sync_proto::SeriesId;
use rusqlite::Connection;

use crate::{
    Error,
    catalog::{
        category_series::members_of_category,
        categoryless_series::in_no_category_candidates,
        gathered_ids::series_ids_in,
        series_connection::keep_connected,
        series_count::series_with_books,
        series_listing::{FilterParams, SeriesFilter, TagParams, counted_conditions},
        series_place::{
            SeriesSection, series_listed_by_writer, series_listed_in_folder,
            series_listed_without_writer,
        },
        staged_rows::snapshot,
    },
};

const IN_LIBRARY: &str = concat!("SELECT gathered_ids(series.id)", series_with_books!());

const IN_CATEGORY: &str = concat!(
    "SELECT gathered_ids(series.id)",
    members_of_category!(),
    counted_conditions!()
);

const IN_NO_CATEGORY: &str = concat!(
    "SELECT gathered_ids(series.id)",
    in_no_category_candidates!(),
    counted_conditions!()
);

const IN_FOLDER: &str = concat!("SELECT gathered_ids(series.id)", series_listed_in_folder!());

const NAMING_WRITER: &str = concat!("SELECT gathered_ids(series.id)", series_listed_by_writer!());

const NAMING_NO_WRITER: &str = concat!(
    "SELECT gathered_ids(series.id)",
    series_listed_without_writer!()
);

const fn ids_in(section: &SeriesSection) -> &'static str {
    match section {
        SeriesSection::All => IN_LIBRARY,
        SeriesSection::Category(_) => IN_CATEGORY,
        SeriesSection::Categoryless => IN_NO_CATEGORY,
        SeriesSection::Folder(_) => IN_FOLDER,
        SeriesSection::Writer(_) => NAMING_WRITER,
        SeriesSection::Writerless => NAMING_NO_WRITER,
    }
}

/// The series a section lists through the filter, in no order a reader chose, without those not connected.
#[tracing::instrument(skip_all, fields(?filter))]
pub fn section_series_ids(
    connection: &Connection,
    section: &SeriesSection,
    filter: &SeriesFilter,
) -> Result<Vec<SeriesId>, Error> {
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, filter)?;
    let filter = FilterParams::of(filter, &tags);
    let mut params = filter.named().to_vec();
    params.extend(section.named());
    let ids = connection
        .prepare(ids_in(section))?
        .query_row(params.as_slice(), |row| {
            series_ids_in(row.get_ref(0)?.as_blob()?)
        })?;
    keep_connected(connection, ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{catalog::staged_rows::plans::tag_list_steps, scratch::ScratchLibrary};

    #[test]
    fn reads_the_ids_of_the_library_from_the_index_its_count_reads() {
        let scratch = ScratchLibrary::new("section-ids-library-plan");

        let plan = scratch.query_plan(IN_LIBRARY);

        assert_eq!(
            plan,
            [
                "SEARCH series USING COVERING INDEX series_by_stage_and_time_left (reading_stage=?)"
                    .to_owned()
            ]
            .into_iter()
            .chain(tag_list_steps(2))
            .collect::<Vec<_>>()
        );
    }

    #[test]
    fn reads_the_ids_of_a_category_from_its_index() {
        let scratch = ScratchLibrary::new("section-ids-category-plan");

        let plan = scratch.query_plan(IN_CATEGORY);

        assert!(
            plan.iter()
                .any(|step| step == "SEARCH category_member USING PRIMARY KEY (category_id=?)"),
            "{plan:?}"
        );
    }
}
