use rusqlite::Connection;

use crate::{
    Error,
    catalog::{
        series_listing::{FilterParams, SeriesFilter, TagParams},
        staged_rows::snapshot,
    },
};

macro_rules! series_with_books {
    () => {
        concat!(
            " FROM series INDEXED BY series_by_stage_and_time_left
            WHERE reading_stage IN (:unstarted, :in_progress, :finished)",
            $crate::catalog::series_listing::counted_conditions!()
        )
    };
}

#[cfg(test)]
pub(crate) use series_with_books;

const SERIES_WITH_BOOKS: &str = concat!("SELECT count(*)", series_with_books!());

pub fn series_count(connection: &Connection, filter: &SeriesFilter) -> Result<u32, Error> {
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, filter)?;
    count_matching_series(connection, &FilterParams::of(filter, &tags))
}

pub(crate) fn count_matching_series(
    connection: &Connection,
    params: &FilterParams<'_>,
) -> Result<u32, Error> {
    Ok(connection
        .prepare(SERIES_WITH_BOOKS)?
        .query_row(params.named().as_slice(), |row| row.get(0))?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{catalog::staged_rows::plans::tag_list_steps, scratch::ScratchLibrary};

    #[test]
    fn counts_only_the_stretches_of_an_index_holding_the_stages_the_filter_lets_through() {
        let scratch = ScratchLibrary::new("series-count-plan");

        let plan = scratch.query_plan(SERIES_WITH_BOOKS);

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
}
