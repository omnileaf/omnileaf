use rusqlite::{Connection, ToSql, named_params};

use crate::{
    Error,
    catalog::{
        page::{Page, PageRequest},
        search_text::{Lookup, SearchText},
        series_listing::{FilterParams, SeriesFilter, TagParams, counted_conditions},
        series_page::SeriesSummary,
        staged_rows::{Listing, Read, TitlePlace, listing, snapshot, title_place, title_rows},
    },
};

/// The series whose title, or one tag, one person's name or one chapter's title, holds every phrase.
macro_rules! matching_series {
    () => {
        concat!(
            series_matching_by_title!(),
            " UNION ALL ",
            series_matching_beyond_title!()
        )
    };
}

macro_rules! series_matching_by_title {
    () => {
        "SELECT rowid AS local_id FROM series_fts WHERE series_fts MATCH :phrases"
    };
}

/// The series one of whose tags, people's names or chapters' titles holds every phrase.
macro_rules! series_matching_beyond_title {
    () => {
        concat!(
            series_matching_by_tag_or_person!(),
            " UNION ALL ",
            series_matching_by_chapter_title!()
        )
    };
}

macro_rules! series_matching_by_tag_or_person {
    () => {
        "SELECT series_tag.series_local_id FROM search_name_fts
            JOIN search_name ON search_name.id = search_name_fts.rowid AND search_name.kind = 'tag'
            JOIN series_tag ON series_tag.name = search_name.name
            WHERE search_name_fts MATCH :phrases
        UNION ALL
        SELECT labelled.local_id FROM search_name_fts
            JOIN search_name ON search_name.id = search_name_fts.rowid AND search_name.kind = 'tag'
            JOIN label_tag ON label_tag.name = search_name.name
            JOIN series_label_tag ON series_label_tag.tag_id = label_tag.tag_id
            JOIN series AS labelled ON labelled.id = series_label_tag.series_id
            WHERE search_name_fts MATCH :phrases
        UNION ALL
        SELECT series_person.series_local_id FROM search_name_fts
            JOIN search_name ON search_name.id = search_name_fts.rowid AND search_name.kind = 'person'
            JOIN series_person ON series_person.name = search_name.name
            WHERE search_name_fts MATCH :phrases"
    };
}

macro_rules! series_matching_by_chapter_title {
    () => {
        "SELECT rowid >> 32 FROM series_chapter_title_fts
            WHERE series_chapter_title_fts MATCH :phrases"
    };
}

/// Holds the series a search matched while its page is read, keyed so each stage looks a series up in it rather than building a list of its own.
const KEEP_MATCHES: &str =
    "CREATE TEMP TABLE IF NOT EXISTS search_matches (local_id INTEGER PRIMARY KEY)";

const FORGET_MATCHES: &str = "DELETE FROM temp.search_matches";

const NOTE_MATCHES: &str = concat!(
    "INSERT OR IGNORE INTO temp.search_matches (local_id) ",
    matching_series!()
);

const NOTE_MATCHES_BY_NAME: &str = concat!(
    "INSERT OR IGNORE INTO temp.search_matches (local_id) ",
    series_matching_by_title!(),
    " UNION ALL ",
    series_matching_by_tag_or_person!()
);

/// Lists each stage's series found in the table of the search's matches, which `note_matches` fills once for the page.
const MATCHED: Listing<TitlePlace> = listing! {
    with: "",
    condition: " AND series.local_id IN (SELECT local_id FROM temp.search_matches)",
    seek: "(series.title_key, series.id) > (:after_key, :after_id)",
    order: "title_key, id",
    sort_position: title_place,
};

const CONTAINING: Listing<TitlePlace> = listing! {
    with: "",
    condition: " AND instr(fold_case(series.title), :characters) > 0",
    seek: "(series.title_key, series.id) > (:after_key, :after_id)",
    order: "title_key, id",
    sort_position: title_place,
};

/// Counts the series matched by nothing but their titles straight from the title index, and any others from one list of every field's matches, so a series matched in several ways is counted once.
const MATCHED_COUNT: &str = concat!(
    "SELECT CASE WHEN EXISTS (",
    series_matching_beyond_title!(),
    ") THEN (SELECT count(*) FROM series NOT INDEXED
        WHERE local_id IN (",
    matching_series!(),
    ")
            AND reading_stage IN (:unstarted, :in_progress, :finished)",
    counted_conditions!(),
    ") ELSE (SELECT count(*) FROM series_fts
        CROSS JOIN series ON series.local_id = series_fts.rowid
        WHERE series_fts MATCH :phrases
            AND series.reading_stage IN (:unstarted, :in_progress, :finished)",
    counted_conditions!(),
    ") END"
);

const CONTAINING_COUNT: &str = concat!(
    "SELECT count(*) FROM series INDEXED BY series_by_stage_and_time_left
    WHERE reading_stage IN (:unstarted, :in_progress, :finished)
        AND instr(fold_case(title), :characters) > 0",
    counted_conditions!()
);

const MATCHED_ANY: &str = concat!(
    "SELECT EXISTS (SELECT 1 FROM series INDEXED BY series_by_stage_and_time_left
    WHERE reading_stage IN (:unstarted, :in_progress, :finished)
        AND local_id IN (",
    matching_series!(),
    ")",
    counted_conditions!(),
    ")"
);

const CONTAINING_ANY: &str = concat!(
    "SELECT EXISTS (SELECT 1 FROM series INDEXED BY series_by_stage_and_time_left
    WHERE reading_stage IN (:unstarted, :in_progress, :finished)
        AND instr(fold_case(title), :characters) > 0",
    counted_conditions!(),
    ")"
);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeriesSearch {
    pub text: SearchText,
    pub filter: SeriesFilter,
}

pub fn search_page(
    connection: &Connection,
    search: &SeriesSearch,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    page_noting(NOTE_MATCHES, connection, search, request)
}

/// The page of a search by the series' own titles, tags and people, for a list that says nothing of a chapter's title and so has no reason to show for one.
pub fn search_page_by_name(
    connection: &Connection,
    search: &SeriesSearch,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    page_noting(NOTE_MATCHES_BY_NAME, connection, search, request)
}

#[tracing::instrument(name = "search_page", skip_all, fields(filter = ?search.filter, size = ?request.size))]
fn page_noting(
    note_matches_with: &str,
    connection: &Connection,
    search: &SeriesSearch,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    let lookup = &search.text.0;
    if connection.is_autocommit() {
        keep_search_matches(connection)?;
    }
    let _snapshot = snapshot(connection)?;
    let bound: &[(&str, &dyn ToSql)] = match lookup {
        Lookup::Phrases(phrases) => {
            note_matches(connection, note_matches_with, phrases)?;
            &[]
        }
        Lookup::Characters(characters) => &[(":characters", characters)],
    };
    let read = Read {
        connection,
        filter: &search.filter,
        tags: TagParams::read(connection, &search.filter)?,
        limit: request.size.rows_to_fetch(),
        bound,
    };
    let after = request.after.as_ref().map(|cursor| &cursor.0);
    let rows = title_rows(&read, lookup.listing(), after)?;
    Ok(Page::of(rows, request.size))
}

#[tracing::instrument(skip_all, fields(filter = ?search.filter))]
pub fn search_count(connection: &Connection, search: &SeriesSearch) -> Result<u32, Error> {
    one_answer(connection, search, search.text.0.count())
}

#[tracing::instrument(skip_all, fields(filter = ?search.filter))]
pub(crate) fn search_finds_a_series(
    connection: &Connection,
    search: &SeriesSearch,
) -> Result<bool, Error> {
    one_answer(connection, search, search.text.0.any())
}

fn one_answer<T: rusqlite::types::FromSql>(
    connection: &Connection,
    search: &SeriesSearch,
    sql: &str,
) -> Result<T, Error> {
    let lookup = &search.text.0;
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, &search.filter)?;
    let filter = FilterParams::of(&search.filter, &tags);
    let mut params = filter.named().to_vec();
    params.extend_from_slice(&lookup.bound());
    Ok(connection
        .prepare_cached(sql)?
        .query_row(params.as_slice(), |row| row.get(0))?)
}

/// Makes the table of a search's matches, only ever outside a transaction, since a page's own transaction is rolled back and would take the table with it.
pub(crate) fn keep_search_matches(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute(KEEP_MATCHES, []).map(drop)
}

fn note_matches(connection: &Connection, note_with: &str, phrases: &str) -> Result<(), Error> {
    connection.prepare_cached(FORGET_MATCHES)?.execute([])?;
    connection
        .prepare_cached(note_with)?
        .execute(named_params! { ":phrases": phrases })?;
    Ok(())
}

impl Lookup {
    fn bound(&self) -> [(&'static str, &dyn ToSql); 1] {
        match self {
            Self::Phrases(query) => [(":phrases", query)],
            Self::Characters(characters) => [(":characters", characters)],
        }
    }

    const fn listing(&self) -> &'static Listing<TitlePlace> {
        match self {
            Self::Phrases(_) => &MATCHED,
            Self::Characters(_) => &CONTAINING,
        }
    }

    const fn count(&self) -> &'static str {
        match self {
            Self::Phrases(_) => MATCHED_COUNT,
            Self::Characters(_) => CONTAINING_COUNT,
        }
    }

    const fn any(&self) -> &'static str {
        match self {
            Self::Phrases(_) => MATCHED_ANY,
            Self::Characters(_) => CONTAINING_ANY,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        catalog::staged_rows::plans::{
            continuing_from_the_book_up_next, merging, merging_each_stage, tag_list_steps,
            tag_probe_steps, with_covers,
        },
        scratch::ScratchLibrary,
    };

    const FIRST_TITLES: &str =
        "SEARCH series USING INDEX series_by_stage_and_title (reading_stage=?)";
    const TITLES_AFTER: &str = "SEARCH series USING INDEX series_by_stage_and_title (reading_stage=? AND (title_key,id)>(?,?))";
    const MATCHING_FIELDS: [&str; 19] = [
        "COMPOUND QUERY",
        "LEFT-MOST SUBQUERY",
        "SCAN series_fts VIRTUAL TABLE INDEX 0:M1",
        "UNION ALL",
        "SCAN search_name_fts VIRTUAL TABLE INDEX 0:M1",
        "SEARCH search_name USING INTEGER PRIMARY KEY (rowid=?)",
        "SEARCH series_tag USING COVERING INDEX series_tag_by_name (name=?)",
        "UNION ALL",
        "SCAN search_name_fts VIRTUAL TABLE INDEX 0:M1",
        "SEARCH search_name USING INTEGER PRIMARY KEY (rowid=?)",
        "SEARCH label_tag USING COVERING INDEX label_tag_by_name (name=?)",
        "SEARCH series_label_tag USING COVERING INDEX series_label_tag_by_tag (tag_id=?)",
        "SEARCH labelled USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
        "UNION ALL",
        "SCAN search_name_fts VIRTUAL TABLE INDEX 0:M1",
        "SEARCH search_name USING INTEGER PRIMARY KEY (rowid=?)",
        "SEARCH series_person USING COVERING INDEX series_person_by_name (name=?)",
        "UNION ALL",
        "SCAN series_chapter_title_fts VIRTUAL TABLE INDEX 0:M1",
    ];

    const CHAPTER_TITLE_STEPS_FROM: usize = 17;

    /// Asking whether any series is found reads the list straight from the union, whose five parts each build a bloom filter.
    fn matching_fields_for_any() -> Vec<String> {
        let bloom_filter_after = [2, 6, 12, 16, 18];
        MATCHING_FIELDS
            .iter()
            .enumerate()
            .flat_map(|(at, &step)| {
                let bloom = bloom_filter_after
                    .contains(&at)
                    .then_some("CREATE BLOOM FILTER");
                [Some(step), bloom].into_iter().flatten()
            })
            .map(ToOwned::to_owned)
            .collect()
    }

    /// The numbers SQLite gives each stage's probes of a series' chosen tags.
    const TAG_PROBES_OF_EACH_MATCHED_STAGE: [u8; 3] = [2, 10, 16];
    const IN_PROGRESS_BOOK_UP_NEXT_SUBQUERIES: (u8, u8) = (7, 8);

    fn matching_each_stage(series_step: &str) -> Vec<String> {
        let [unstarted, in_progress, finished] = matched_stages(series_step);
        merging([
            unstarted,
            continuing_from_the_book_up_next(in_progress, IN_PROGRESS_BOOK_UP_NEXT_SUBQUERIES),
            finished,
        ])
    }

    /// Each stage looks a series up in the table of the search's matches, rather than listing them again.
    fn matched_stages(series_step: &str) -> [Vec<String>; 3] {
        TAG_PROBES_OF_EACH_MATCHED_STAGE.map(|tags| {
            let steps = [
                series_step.to_owned(),
                "USING ROWID SEARCH ON TABLE search_matches FOR IN-OPERATOR".to_owned(),
            ]
            .into_iter()
            .chain(tag_probe_steps(tags))
            .collect();
            with_covers(steps)
        })
    }

    #[test]
    fn reads_the_phrases_matches_from_each_stage_s_stretch_of_the_title_index_without_sorting() {
        let scratch = ScratchLibrary::new("matched-plan");

        let plans = [
            scratch.query_plan_after(KEEP_MATCHES, MATCHED.first_page_query),
            scratch.query_plan_after(KEEP_MATCHES, MATCHED.next_page_query),
        ];

        assert_eq!(
            plans,
            [
                matching_each_stage(FIRST_TITLES),
                matching_each_stage(TITLES_AFTER)
            ]
        );
    }

    #[test]
    fn notes_the_matches_of_every_field_once_for_the_page() {
        let scratch = ScratchLibrary::new("note-matches-plan");

        assert_eq!(
            scratch.query_plan_after(KEEP_MATCHES, NOTE_MATCHES),
            MATCHING_FIELDS
        );
        assert_eq!(
            scratch.query_plan_after(KEEP_MATCHES, NOTE_MATCHES_BY_NAME),
            MATCHING_FIELDS[..CHAPTER_TITLE_STEPS_FROM]
        );
    }

    #[test]
    fn reads_titles_holding_a_few_characters_from_each_stage_s_stretch_of_the_title_index_without_sorting()
     {
        let scratch = ScratchLibrary::new("containing-plan");

        let plans = [
            scratch.query_plan(CONTAINING.first_page_query),
            scratch.query_plan(CONTAINING.next_page_query),
        ];

        assert_eq!(
            plans,
            [
                merging_each_stage(FIRST_TITLES),
                merging_each_stage(TITLES_AFTER)
            ]
        );
    }

    #[test]
    fn counts_through_the_stretches_of_an_index_holding_the_stages_the_filter_lets_through() {
        let scratch = ScratchLibrary::new("search-count-plan");

        let plan = scratch.query_plan(CONTAINING_COUNT);

        let by_stage = "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=?)";
        assert_eq!(
            plan,
            [by_stage.to_owned()]
                .into_iter()
                .chain(tag_list_steps(2))
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn counts_from_the_title_index_unless_another_field_matches_and_then_from_one_list_of_all() {
        let scratch = ScratchLibrary::new("search-count-matched-plan");

        let plan = scratch.query_plan(MATCHED_COUNT);

        let series = "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)";
        let expected: Vec<String> = [
            "SCAN CONSTANT ROW",
            "SCALAR SUBQUERY 4",
            "COMPOUND QUERY",
            "LEFT-MOST SUBQUERY",
        ]
        .into_iter()
        .chain(MATCHING_FIELDS.into_iter().skip(4))
        .chain(["SCALAR SUBQUERY 12", series, "LIST SUBQUERY 9"])
        .chain(MATCHING_FIELDS)
        .map(ToOwned::to_owned)
        .chain(tag_list_steps(11))
        .chain(
            [
                "SCALAR SUBQUERY 15",
                "SCAN series_fts VIRTUAL TABLE INDEX 0:M1",
                series,
            ]
            .map(ToOwned::to_owned),
        )
        .chain(tag_list_steps(14))
        .collect();
        assert_eq!(plan, expected);
    }

    #[test]
    fn asks_whether_any_series_matches_through_the_same_stretches_the_count_reads() {
        let scratch = ScratchLibrary::new("search-any-plan");

        let plans = [
            scratch.query_plan(MATCHED_ANY),
            scratch.query_plan(CONTAINING_ANY),
        ];

        let matched_by_stage =
            "SEARCH series USING COVERING INDEX series_by_stage_and_time_left (reading_stage=?)";
        let containing_by_stage =
            "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=?)";
        assert_eq!(
            plans,
            [
                [
                    "SCAN CONSTANT ROW".to_owned(),
                    "SCALAR SUBQUERY 8".to_owned(),
                    matched_by_stage.to_owned(),
                    "LIST SUBQUERY 5".to_owned(),
                ]
                .into_iter()
                .chain(matching_fields_for_any())
                .chain(tag_list_steps(7))
                .collect::<Vec<_>>(),
                [
                    "SCAN CONSTANT ROW".to_owned(),
                    "SCALAR SUBQUERY 3".to_owned(),
                    containing_by_stage.to_owned(),
                ]
                .into_iter()
                .chain(tag_list_steps(2))
                .collect::<Vec<_>>(),
            ]
        );
    }
}
