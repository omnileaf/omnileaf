use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{Connection, Row, named_params};

use crate::{
    Error,
    catalog::{
        SeriesCover,
        cursor::Position,
        gathering::{Gathering, Gatherings, gatherings},
        page::{Page, PageRequest},
        series_listing::{SeriesListing, SeriesOrder, SortDirection, TagParams},
        staged_rows::{Listing, Read, TitlePlace, snapshot, title_place, title_rows},
        stored_id::stored_id,
        value_list::json_list,
    },
};

pub(crate) struct Directions<P> {
    pub(crate) ascending: Listing<P>,
    pub(crate) descending: Listing<P>,
}

/// Both ways round an order on the series column `key`, among the series that meet `condition`.
macro_rules! directions {
    (key: $key:literal, sort_position: $position:expr $(,)?) => {
        $crate::catalog::series_page::directions! {
            with: "",
            condition: "",
            key: $key,
            sort_position: $position,
        }
    };
    (
        with: $with:expr,
        condition: $condition:expr,
        key: $key:literal,
        sort_position: $position:expr $(,)?
    ) => {
        $crate::catalog::series_page::Directions {
            ascending: $crate::catalog::staged_rows::listing! {
                with: $with,
                condition: $condition,
                seek: $crate::catalog::series_order::after_cursor!(ascending, $key),
                order: $crate::catalog::series_order::ordered_by!(ascending, $key),
                sort_position: $position,
            },
            descending: $crate::catalog::staged_rows::listing! {
                with: $with,
                condition: $condition,
                seek: $crate::catalog::series_order::after_cursor!(descending, $key),
                order: $crate::catalog::series_order::ordered_by!(descending, $key),
                sort_position: $position,
            },
        }
    };
}

pub(crate) use directions;

const BY_TITLE: Gatherings<TitlePlace> = gatherings! {
    key: "title_key",
    sort_position: title_place,
};

const BY_DATE_ADDED: Gatherings<Position> = gatherings! {
    key: "added_at_ms",
    sort_position: added_place,
};

const BY_LAST_READ: Gatherings<Position> = gatherings! {
    key: "last_read_at_ms",
    sort_position: last_read_place,
};

const BY_LAST_UPDATED: Gatherings<Position> = gatherings! {
    key: "updated_at_ms",
    sort_position: last_updated_place,
};

const BY_UNREAD_COUNT: Gatherings<Position> = gatherings! {
    key: "unread_count",
    sort_position: unread_count_place,
};

const BY_TIME_LEFT: Gatherings<Position> = gatherings! {
    key: "time_left_key",
    sort_position: time_left_place,
};

pub(crate) fn time_left_place(row: &Row<'_>) -> rusqlite::Result<Position> {
    Ok(Position::TimeLeft {
        time_left_key: row.get("time_left_key")?,
        id: stored_id(row, "id")?,
    })
}

pub(crate) fn unread_count_place(row: &Row<'_>) -> rusqlite::Result<Position> {
    Ok(Position::UnreadCount {
        unread_count: row.get("unread_count")?,
        id: stored_id(row, "id")?,
    })
}

pub(crate) fn last_updated_place(row: &Row<'_>) -> rusqlite::Result<Position> {
    Ok(Position::LastUpdated {
        updated_at_ms: row.get("updated_at_ms")?,
        id: stored_id(row, "id")?,
    })
}

pub(crate) fn last_read_place(row: &Row<'_>) -> rusqlite::Result<Position> {
    Ok(Position::LastRead {
        last_read_at_ms: row.get("last_read_at_ms")?,
        id: stored_id(row, "id")?,
    })
}

pub(crate) fn added_place(row: &Row<'_>) -> rusqlite::Result<Position> {
    Ok(Position::Added {
        added_at_ms: row.get("added_at_ms")?,
        id: stored_id(row, "id")?,
    })
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeriesSummary {
    pub id: SeriesId,
    pub local_number: u32,
    pub title: String,
    pub book_count: u32,
    pub volume_count: u32,
    pub chapter_count: u32,
    pub unread_count: u32,
    pub added_at_ms: i64,
    pub cover: Option<SeriesCover>,
    pub continues_from: Option<BookId>,
    pub language: Option<String>,
    pub is_rated_adult: bool,
    pub is_marked_adult: bool,
    pub is_connected: bool,
}

/// A title cursor from before the titles were keyed again carries on after its series' new place, or fails with [`Error::StaleCursor`] when that series has gone.
#[tracing::instrument(skip_all, fields(?listing, size = ?request.size))]
pub fn series_page(
    connection: &Connection,
    listing: &SeriesListing,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, &listing.filter)?;
    let gathering = Gathering::of(connection, &listing.filter, &tags)?;
    let languages = json_list(&listing.filter.languages);
    let read = Read {
        connection,
        filter: &listing.filter,
        tags,
        limit: request.size.rows_to_fetch(),
        bound: match gathering {
            Gathering::FewInLanguages => &[(":language_list", &languages)],
            Gathering::EachStageInOrder
            | Gathering::FewForgotten
            | Gathering::FewDuplicated
            | Gathering::FewQuickReads
            | Gathering::FewRatedAdult
            | Gathering::FewTagged
            | Gathering::FewManga
            | Gathering::FewBookmarked => &[],
        },
    };
    let after = request.after.as_ref().map(|cursor| &cursor.0);
    let direction = listing.sort.direction;
    let rows = match listing.sort.order {
        SeriesOrder::Title => title_rows(&read, BY_TITLE.toward(gathering, direction), after),
        SeriesOrder::DateAdded => {
            date_added_rows(&read, BY_DATE_ADDED.toward(gathering, direction), after)
        }
        SeriesOrder::LastRead => {
            last_read_rows(&read, BY_LAST_READ.toward(gathering, direction), after)
        }
        SeriesOrder::LastUpdated => {
            last_updated_rows(&read, BY_LAST_UPDATED.toward(gathering, direction), after)
        }
        SeriesOrder::UnreadCount => {
            unread_count_rows(&read, BY_UNREAD_COUNT.toward(gathering, direction), after)
        }
        SeriesOrder::TimeLeft => {
            time_left_rows(&read, BY_TIME_LEFT.toward(gathering, direction), after)
        }
    }?;
    Ok(Page::of(rows, request.size))
}

pub(crate) fn time_left_rows(
    read: &Read<'_>,
    listing: &Listing<Position>,
    after: Option<&Position>,
) -> Result<Vec<(SeriesSummary, Position)>, Error> {
    match after {
        None => listing.first_rows(read),
        Some(Position::TimeLeft { time_left_key, id }) => listing.rows_after(
            read,
            named_params! { ":after_key": time_left_key, ":after_id": id.as_bytes() },
        ),
        Some(
            Position::Title { .. }
            | Position::Added { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::LastRead { .. }
            | Position::Session { .. }
            | Position::LastUpdated { .. }
            | Position::UnreadCount { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => Err(Error::CursorForAnotherList),
    }
}

pub(crate) fn unread_count_rows(
    read: &Read<'_>,
    listing: &Listing<Position>,
    after: Option<&Position>,
) -> Result<Vec<(SeriesSummary, Position)>, Error> {
    match after {
        None => listing.first_rows(read),
        Some(Position::UnreadCount { unread_count, id }) => listing.rows_after(
            read,
            named_params! { ":after_key": unread_count, ":after_id": id.as_bytes() },
        ),
        Some(
            Position::Title { .. }
            | Position::Added { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::LastRead { .. }
            | Position::Session { .. }
            | Position::LastUpdated { .. }
            | Position::TimeLeft { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => Err(Error::CursorForAnotherList),
    }
}

pub(crate) fn last_updated_rows(
    read: &Read<'_>,
    listing: &Listing<Position>,
    after: Option<&Position>,
) -> Result<Vec<(SeriesSummary, Position)>, Error> {
    match after {
        None => listing.first_rows(read),
        Some(Position::LastUpdated { updated_at_ms, id }) => listing.rows_after(
            read,
            named_params! { ":after_key": updated_at_ms, ":after_id": id.as_bytes() },
        ),
        Some(
            Position::Title { .. }
            | Position::Added { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::LastRead { .. }
            | Position::Session { .. }
            | Position::UnreadCount { .. }
            | Position::TimeLeft { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => Err(Error::CursorForAnotherList),
    }
}

pub(crate) fn last_read_rows(
    read: &Read<'_>,
    listing: &Listing<Position>,
    after: Option<&Position>,
) -> Result<Vec<(SeriesSummary, Position)>, Error> {
    match after {
        None => listing.first_rows(read),
        Some(Position::LastRead {
            last_read_at_ms,
            id,
        }) => listing.rows_after(
            read,
            named_params! { ":after_key": last_read_at_ms, ":after_id": id.as_bytes() },
        ),
        Some(
            Position::Title { .. }
            | Position::Added { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::Session { .. }
            | Position::LastUpdated { .. }
            | Position::UnreadCount { .. }
            | Position::TimeLeft { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => Err(Error::CursorForAnotherList),
    }
}

pub(crate) fn date_added_rows(
    read: &Read<'_>,
    listing: &Listing<Position>,
    after: Option<&Position>,
) -> Result<Vec<(SeriesSummary, Position)>, Error> {
    match after {
        None => listing.first_rows(read),
        Some(Position::Added { added_at_ms, id }) => listing.rows_after(
            read,
            named_params! { ":after_key": added_at_ms, ":after_id": id.as_bytes() },
        ),
        Some(
            Position::Title { .. }
            | Position::Book { .. }
            | Position::Root { .. }
            | Position::LastRead { .. }
            | Position::Session { .. }
            | Position::LastUpdated { .. }
            | Position::UnreadCount { .. }
            | Position::TimeLeft { .. }
            | Position::Writer { .. }
            | Position::FolderGroup { .. }
            | Position::Chapter { .. },
        ) => Err(Error::CursorForAnotherList),
    }
}

impl<P> Directions<P> {
    pub(crate) const fn toward(&self, direction: SortDirection) -> &Listing<P> {
        match direction {
            SortDirection::Ascending => &self.ascending,
            SortDirection::Descending => &self.descending,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        catalog::series_listing::SeriesFilter,
        catalog::staged_rows::plans::{
            connection_to_an_empty_library, continuing_from_the_book_up_next, merging_each_stage,
            tag_list_steps, tag_probe_steps, times_a_page_is_planned_again_on_reuse, with_covers,
            with_tag_probe,
        },
        scratch::ScratchLibrary,
    };

    type PickGathering = fn(&Gatherings<Position>) -> &Directions<Position>;

    const BOOK_UP_NEXT_SUBQUERIES_OF_THE_PAGE: (u8, u8) = (6, 7);
    const QUICK_PAGES_LEFT: u32 = 60;
    const LANGUAGE_LIST: &str = "[\"ja\"]";

    fn every_page_query_of<P>(directions: &Directions<P>) -> [&'static str; 4] {
        [
            directions.ascending.first_page_query,
            directions.ascending.next_page_query,
            directions.descending.first_page_query,
            directions.descending.next_page_query,
        ]
    }

    fn few_gathered_in_every_order(pick: PickGathering) -> Vec<&'static str> {
        [
            BY_DATE_ADDED,
            BY_LAST_READ,
            BY_LAST_UPDATED,
            BY_UNREAD_COUNT,
            BY_TIME_LEFT,
        ]
        .iter()
        .flat_map(|gatherings| every_page_query_of(pick(gatherings)))
        .collect()
    }

    fn sorting_only_the_page(gathered: &str) -> Vec<String> {
        sorting_the_page_gathered_by(
            with_tag_probe(vec![gathered.to_owned()], 2),
            BOOK_UP_NEXT_SUBQUERIES_OF_THE_PAGE,
        )
    }

    fn sorting_the_page_gathered_by(gathered: Vec<String>, book_up_next: (u8, u8)) -> Vec<String> {
        let rows_of_the_page = with_covers(vec![
            "SCAN page".to_owned(),
            "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)".to_owned(),
        ]);
        ["MATERIALIZE page".to_owned()]
            .into_iter()
            .chain(gathered)
            .chain(["USE TEMP B-TREE FOR ORDER BY".to_owned()])
            .chain(continuing_from_the_book_up_next(
                rows_of_the_page,
                book_up_next,
            ))
            .chain(["USE TEMP B-TREE FOR ORDER BY".to_owned()])
            .collect()
    }

    fn plans_of<P>(
        scratch: &ScratchLibrary,
        pick: fn(&Listing<P>) -> &'static str,
        directions: &Directions<P>,
    ) -> [Vec<String>; 2] {
        [
            scratch.query_plan(pick(&directions.ascending)),
            scratch.query_plan(pick(&directions.descending)),
        ]
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_title_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-title-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_TITLE.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_title (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_date_added_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-date-added-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_DATE_ADDED.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_added (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_last_read_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-last-read-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_LAST_READ.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_last_read (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn seeks_each_stage_of_the_last_read_index_either_way_on_both_sort_columns_without_sorting() {
        let scratch = ScratchLibrary::new("last-read-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_LAST_READ.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_last_read (reading_stage=? AND (last_read_at_ms,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_last_read (reading_stage=? AND (last_read_at_ms,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_last_updated_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-last-updated-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_LAST_UPDATED.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_updated (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn seeks_each_stage_of_the_last_updated_index_either_way_on_both_sort_columns_without_sorting()
    {
        let scratch = ScratchLibrary::new("last-updated-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_LAST_UPDATED.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_updated (reading_stage=? AND (updated_at_ms,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_updated (reading_stage=? AND (updated_at_ms,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_unread_count_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-unread-count-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_UNREAD_COUNT.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_unread (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn seeks_each_stage_of_the_unread_count_index_either_way_on_both_sort_columns_without_sorting()
    {
        let scratch = ScratchLibrary::new("unread-count-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_UNREAD_COUNT.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_unread (reading_stage=? AND (unread_count,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_unread (reading_stage=? AND (unread_count,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn starts_each_stage_at_either_end_of_its_stretch_of_the_time_left_index_without_sorting() {
        let scratch = ScratchLibrary::new("first-time-left-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.first_page_query,
            &BY_TIME_LEFT.each_stage_in_order,
        );

        let from_the_head = merging_each_stage(
            "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=?)",
        );
        assert_eq!(plans, [from_the_head.clone(), from_the_head]);
    }

    #[test]
    fn seeks_each_stage_of_the_time_left_index_either_way_on_both_sort_columns_without_sorting() {
        let scratch = ScratchLibrary::new("time-left-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_TIME_LEFT.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=? AND (time_left_key,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=? AND (time_left_key,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn seeks_each_stage_of_the_title_index_either_way_on_both_sort_columns_without_sorting() {
        let scratch = ScratchLibrary::new("title-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_TITLE.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_title (reading_stage=? AND (title_key,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_title (reading_stage=? AND (title_key,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn seeks_each_stage_of_the_date_added_index_either_way_on_both_sort_columns_without_sorting() {
        let scratch = ScratchLibrary::new("date-added-plan");

        let plans = plans_of(
            &scratch,
            |listing| listing.next_page_query,
            &BY_DATE_ADDED.each_stage_in_order,
        );

        assert_eq!(
            plans,
            [
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_added (reading_stage=? AND (added_at_ms,id)>(?,?))"
                ),
                merging_each_stage(
                    "SEARCH series USING INDEX series_by_stage_and_added (reading_stage=? AND (added_at_ms,id)<(?,?))"
                ),
            ]
        );
    }

    #[test]
    fn gathers_the_few_forgotten_series_by_when_each_was_last_read_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-forgotten-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_forgotten)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_forgotten
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_only_the_page(
            "SEARCH series USING INDEX series_by_stage_and_last_read (reading_stage=? AND last_read_at_ms>? AND last_read_at_ms<?)",
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_series_holding_a_book_stored_twice_by_their_own_index_then_sorts_only_their_keys()
     {
        let scratch = ScratchLibrary::new("few-duplicated-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_duplicated)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_duplicated
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_only_the_page(
            "SEARCH series USING INDEX series_with_duplicates_by_stage (reading_stage=?)",
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_quick_reads_through_the_pages_left_index_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-quick-reads-plan");
        let indexed = sorting_only_the_page(
            "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=? AND time_left_key>? AND time_left_key<?)",
        );
        let covering = sorting_only_the_page(
            "SEARCH series USING COVERING INDEX series_by_stage_and_time_left (reading_stage=? AND time_left_key>? AND time_left_key<?)",
        );

        for (queries, expected) in [
            (every_page_query_of(&BY_TITLE.few_quick), &indexed),
            (every_page_query_of(&BY_DATE_ADDED.few_quick), &indexed),
            (every_page_query_of(&BY_LAST_READ.few_quick), &covering),
            (every_page_query_of(&BY_LAST_UPDATED.few_quick), &indexed),
            (every_page_query_of(&BY_UNREAD_COUNT.few_quick), &indexed),
            (every_page_query_of(&BY_TIME_LEFT.few_quick), &covering),
        ] {
            for query in queries {
                assert_eq!(&scratch.query_plan(query), expected, "{query}");
            }
        }
    }

    #[test]
    fn gathers_the_few_series_rated_18_plus_by_their_own_index_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-rated-adult-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_rated_adult)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_rated_adult
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_only_the_page(
            "SEARCH series USING INDEX series_rated_adult_by_stage (reading_stage=?)",
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_series_in_a_chosen_language_by_the_language_index_then_sorts_only_their_keys()
     {
        let scratch = ScratchLibrary::new("few-in-languages-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_in_languages)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_in_languages
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_the_page_gathered_by(
            [
                "SEARCH series USING INDEX series_by_language (language=? AND reading_stage=?)",
                "LIST SUBQUERY 1",
                "SCAN json_each VIRTUAL TABLE INDEX 1:",
            ]
            .map(ToOwned::to_owned)
            .into_iter()
            .chain(tag_probe_steps(3))
            .collect(),
            (7, 8),
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_series_carrying_a_chosen_tag_by_the_tag_index_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-tagged-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_tagged)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_tagged
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let candidates_by_tag = tag_list_steps(2)
            .into_iter()
            .filter(|step| step != "CREATE BLOOM FILTER");
        let gathered = sorting_the_page_gathered_by(
            ["SEARCH series USING INTEGER PRIMARY KEY (rowid=?)".to_owned()]
                .into_iter()
                .chain(candidates_by_tag)
                .collect(),
            (4, 5),
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_manga_series_by_their_own_index_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-manga-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_manga)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_manga
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_only_the_page(
            "SEARCH series USING INDEX series_manga_by_stage (reading_stage=?)",
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    #[test]
    fn gathers_the_few_bookmarked_series_by_their_own_index_then_sorts_only_their_keys() {
        let scratch = ScratchLibrary::new("few-bookmarked-plan");
        let queries: Vec<&str> = every_page_query_of(&BY_TITLE.few_bookmarked)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.few_bookmarked
            }))
            .collect();

        let plans: Vec<Vec<String>> = queries
            .iter()
            .map(|query| scratch.query_plan(query))
            .collect();

        let gathered = sorting_only_the_page(
            "SEARCH series USING INDEX series_bookmarked_by_stage (reading_stage=?)",
        );
        assert_eq!(plans, vec![gathered; queries.len()]);
    }

    fn every_page_query_of_each_stage_in_order() -> Vec<&'static str> {
        every_page_query_of(&BY_TITLE.each_stage_in_order)
            .into_iter()
            .chain(few_gathered_in_every_order(|gatherings| {
                &gatherings.each_stage_in_order
            }))
            .collect()
    }

    fn planned_again_on_reuse(connection: &Connection, query: &str) -> i32 {
        times_a_page_is_planned_again_on_reuse(
            connection,
            query,
            &SeriesFilter::NONE.with_pages_left_at_most(Some(QUICK_PAGES_LEFT)),
            &[(":language_list", &LANGUAGE_LIST)],
        )
    }

    fn every_page_query_gathering_few() -> Vec<&'static str> {
        let few_by_title = [
            &BY_TITLE.few_forgotten,
            &BY_TITLE.few_duplicated,
            &BY_TITLE.few_quick,
            &BY_TITLE.few_in_languages,
            &BY_TITLE.few_rated_adult,
            &BY_TITLE.few_tagged,
            &BY_TITLE.few_manga,
            &BY_TITLE.few_bookmarked,
        ];
        let few: [PickGathering; 8] = [
            |gatherings| &gatherings.few_forgotten,
            |gatherings| &gatherings.few_duplicated,
            |gatherings| &gatherings.few_quick,
            |gatherings| &gatherings.few_in_languages,
            |gatherings| &gatherings.few_rated_adult,
            |gatherings| &gatherings.few_tagged,
            |gatherings| &gatherings.few_manga,
            |gatherings| &gatherings.few_bookmarked,
        ];
        few_by_title
            .into_iter()
            .flat_map(every_page_query_of)
            .chain(few.into_iter().flat_map(few_gathered_in_every_order))
            .collect()
    }

    #[test]
    fn reuses_each_page_query_gathering_few_series_from_the_statement_cache_without_planning_it_again()
     {
        let scratch = ScratchLibrary::new("few-gathered-page-reuse");
        let connection = connection_to_an_empty_library(&scratch);
        let queries = every_page_query_gathering_few();

        let planned_again: Vec<i32> = queries
            .iter()
            .map(|query| planned_again_on_reuse(&connection, query))
            .collect();

        assert_eq!(planned_again, vec![0; queries.len()]);
    }

    #[test]
    fn reuses_each_stage_s_page_query_from_the_statement_cache_without_planning_it_again() {
        let scratch = ScratchLibrary::new("stage-page-reuse");
        let connection = connection_to_an_empty_library(&scratch);
        let queries = every_page_query_of_each_stage_in_order();

        let planned_again: Vec<i32> = queries
            .iter()
            .map(|query| planned_again_on_reuse(&connection, query))
            .collect();

        assert_eq!(planned_again, vec![0; queries.len()]);
    }
}
