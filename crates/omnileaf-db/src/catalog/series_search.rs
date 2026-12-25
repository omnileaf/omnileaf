use rusqlite::{Connection, ToSql};

use crate::{
    Error,
    catalog::{
        chapter_title_lines::are_common,
        page::{Page, PageRequest},
        search_text::{ChapterWords, Lookup, SearchText},
        series_listing::{FilterParams, SeriesFilter, TagParams, counted_conditions},
        series_page::SeriesSummary,
        staged_rows::{Listing, Read, TitlePlace, listing, snapshot, title_place, title_rows},
    },
};

/// The series whose title, or one tag, one person's name or one chapter's title, holds every phrase, the chapters' titles looked for by their `index` or by reading their `lines`.
macro_rules! matching_series {
    ($chapters:ident) => {
        concat!(
            series_matching_by_title!(),
            " UNION ALL ",
            series_matching_beyond_title!($chapters)
        )
    };
}

/// The series whose title, or one tag or one person's name, holds every phrase.
macro_rules! series_matching_by_name {
    () => {
        concat!(
            series_matching_by_title!(),
            " UNION ALL ",
            series_matching_by_tag_or_person!()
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
    ($chapters:ident) => {
        concat!(
            series_matching_by_tag_or_person!(),
            " UNION ALL ",
            series_matching_by_chapter_title!($chapters)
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

/// Asks the index for a phrase with no trigram, which FTS5 finds in no row, where no query for chapter titles is bound.
macro_rules! series_matching_by_chapter_title {
    (index) => {
        "SELECT rowid >> 32 FROM series_chapter_title_fts
            WHERE series_chapter_title_fts MATCH coalesce(:chapter_query, '\"\"')"
    };
    (lines) => {
        "SELECT place >> 32 FROM series_chapter_title_lines
            WHERE holds_chapter_title(lines, :chapter_phrases)"
    };
}

/// Holds the series a search matched while its page is read, keyed so each stage looks a series up in it rather than building a list of its own.
const KEEP_MATCHES: &str =
    "CREATE TEMP TABLE IF NOT EXISTS search_matches (local_id INTEGER PRIMARY KEY)";

const FORGET_MATCHES: &str = "DELETE FROM temp.search_matches";

macro_rules! note_matches {
    ($chapters:ident) => {
        concat!(
            "INSERT OR IGNORE INTO temp.search_matches (local_id) ",
            matching_series!($chapters)
        )
    };
}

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

/// Counts the series matched by nothing but their titles straight from the title index, and any others by looking each series up once however many of its fields match.
const MATCHED_COUNT: &str = concat!(
    "SELECT CASE WHEN EXISTS (",
    series_matching_beyond_title!(index),
    ") THEN (SELECT count(*) FROM (SELECT DISTINCT local_id FROM (",
    matching_series!(index),
    ")) AS matched
        CROSS JOIN series ON series.local_id = matched.local_id
        WHERE series.reading_stage IN (:unstarted, :in_progress, :finished)",
    counted_conditions!(),
    ") ELSE (SELECT count(*) FROM series_fts
        CROSS JOIN series ON series.local_id = series_fts.rowid
        WHERE series_fts MATCH :phrases
            AND series.reading_stage IN (:unstarted, :in_progress, :finished)",
    counted_conditions!(),
    ") END"
);

/// Counts a series at the first of its rows of lines that matches, and then the series matched by a name alone, since listing the thousands that common words match to count each once takes longer than finding them.
const MATCHED_COUNT_BY_LINES: &str = concat!(
    "SELECT count(*) FROM (
        SELECT held.place >> 32 AS local_id FROM series_chapter_title_lines AS held
        WHERE holds_chapter_title(held.lines, :chapter_phrases)
            AND (held.place & 0xffffffff = 0 OR NOT EXISTS (
                SELECT 1 FROM series_chapter_title_lines AS earlier
                WHERE earlier.place BETWEEN held.place & ~0xffffffff AND held.place - 1
                    AND holds_chapter_title(earlier.lines, :chapter_phrases)
            ))
        UNION ALL
        SELECT local_id FROM (SELECT DISTINCT local_id FROM (",
    series_matching_by_name!(),
    ")) AS named
        WHERE NOT EXISTS (
            SELECT 1 FROM series_chapter_title_lines
            WHERE place BETWEEN named.local_id << 32 AND named.local_id << 32 | 0xffffffff
                AND holds_chapter_title(lines, :chapter_phrases)
        )
    ) AS matched
    CROSS JOIN series ON series.local_id = matched.local_id
    WHERE series.reading_stage IN (:unstarted, :in_progress, :finished)",
    counted_conditions!()
);

const CONTAINING_COUNT: &str = concat!(
    "SELECT count(*) FROM series INDEXED BY series_by_stage_and_time_left
    WHERE reading_stage IN (:unstarted, :in_progress, :finished)
        AND instr(fold_case(title), :characters) > 0",
    counted_conditions!()
);

/// Looks each matching series up as it is met, so the first the filter lets through is the last one read.
const MATCHED_ANY: &str = concat!(
    "SELECT EXISTS (SELECT 1 FROM (SELECT DISTINCT local_id FROM (",
    matching_series!(index),
    ")) AS matched
    CROSS JOIN series ON series.local_id = matched.local_id
    WHERE series.reading_stage IN (:unstarted, :in_progress, :finished)",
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
    page_of(
        connection,
        search,
        search.text.in_chapter_titles.as_ref(),
        request,
    )
}

/// The page of a search by the series' own titles, tags and people, for a list that says nothing of a chapter's title and so has no reason to show for one.
pub fn search_page_by_name(
    connection: &Connection,
    search: &SeriesSearch,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    page_of(connection, search, None, request)
}

#[tracing::instrument(name = "search_page", skip_all, fields(filter = ?search.filter, size = ?request.size))]
fn page_of(
    connection: &Connection,
    search: &SeriesSearch,
    in_chapter_titles: Option<&ChapterWords>,
    request: &PageRequest,
) -> Result<Page<SeriesSummary>, Error> {
    let lookup = &search.text.lookup;
    if connection.is_autocommit() {
        keep_search_matches(connection)?;
    }
    let _snapshot = snapshot(connection)?;
    let bound: &[(&str, &dyn ToSql)] = match lookup {
        Lookup::Phrases(phrases) => {
            let chapters = ChapterSearch::soonest(connection, in_chapter_titles)?;
            note_matches(connection, phrases, &chapters)?;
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
    let _snapshot = snapshot(connection)?;
    let chapters = ChapterSearch::soonest(connection, search.text.in_chapter_titles.as_ref())?;
    let sql = search.text.lookup.count(&chapters);
    one_answer(connection, search, &chapters, sql)
}

/// Looks in the index however common the words are, since the first match ends the search.
#[tracing::instrument(skip_all, fields(filter = ?search.filter))]
pub(crate) fn search_finds_a_series(
    connection: &Connection,
    search: &SeriesSearch,
) -> Result<bool, Error> {
    let chapters = ChapterSearch::by_index(search.text.in_chapter_titles.as_ref());
    one_answer(connection, search, &chapters, search.text.lookup.any())
}

fn one_answer<T: rusqlite::types::FromSql>(
    connection: &Connection,
    search: &SeriesSearch,
    chapters: &ChapterSearch,
    sql: &str,
) -> Result<T, Error> {
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, &search.filter)?;
    let filter = FilterParams::of(&search.filter, &tags);
    let mut params = filter.named().to_vec();
    params.extend(search.text.bound(chapters));
    Ok(connection
        .prepare_cached(sql)?
        .query_row(params.as_slice(), |row| row.get(0))?)
}

/// Makes the table of a search's matches, only ever outside a transaction, since a page's own transaction is rolled back and would take the table with it.
pub(crate) fn keep_search_matches(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute(KEEP_MATCHES, []).map(drop)
}

fn note_matches(
    connection: &Connection,
    phrases: &str,
    chapters: &ChapterSearch,
) -> Result<(), Error> {
    connection.prepare_cached(FORGET_MATCHES)?.execute([])?;
    connection
        .prepare_cached(chapters.note_matches())?
        .execute(&[(":phrases", &phrases as &dyn ToSql), chapters.bound()])?;
    Ok(())
}

/// Where a search looks for the titles of chapters.
enum ChapterSearch {
    /// The full-text query, absent for text that says nothing of a chapter.
    Index(Option<String>),
    /// The phrases, parted by line ends.
    Lines(String),
}

impl ChapterSearch {
    fn by_index(words: Option<&ChapterWords>) -> Self {
        Self::Index(words.map(ChapterWords::full_text_query))
    }

    fn by_lines(words: &ChapterWords) -> Self {
        Self::Lines(words.phrases().collect::<Vec<_>>().join("\n"))
    }

    /// Reads the lines for words that are all common, since the index is slow only with no rare word to go by.
    fn soonest(connection: &Connection, words: Option<&ChapterWords>) -> Result<Self, Error> {
        let Some(words) = words else {
            return Ok(Self::by_index(None));
        };
        let trigrams: Vec<String> = words.first_trigrams().collect();
        Ok(if are_common(connection, &trigrams)? {
            Self::by_lines(words)
        } else {
            Self::by_index(Some(words))
        })
    }

    const fn note_matches(&self) -> &'static str {
        match self {
            Self::Index(_) => note_matches!(index),
            Self::Lines(_) => note_matches!(lines),
        }
    }

    fn bound(&self) -> (&'static str, &dyn ToSql) {
        match self {
            Self::Index(query) => (":chapter_query", query),
            Self::Lines(phrases) => (":chapter_phrases", phrases),
        }
    }
}

impl SearchText {
    fn bound<'b>(&'b self, chapters: &'b ChapterSearch) -> Vec<(&'static str, &'b dyn ToSql)> {
        match &self.lookup {
            Lookup::Phrases(query) => vec![(":phrases", query), chapters.bound()],
            Lookup::Characters(characters) => vec![(":characters", characters)],
        }
    }
}

impl Lookup {
    const fn listing(&self) -> &'static Listing<TitlePlace> {
        match self {
            Self::Phrases(_) => &MATCHED,
            Self::Characters(_) => &CONTAINING,
        }
    }

    const fn count(&self, chapters: &ChapterSearch) -> &'static str {
        match (self, chapters) {
            (Self::Phrases(_), ChapterSearch::Index(_)) => MATCHED_COUNT,
            (Self::Phrases(_), ChapterSearch::Lines(_)) => MATCHED_COUNT_BY_LINES,
            (Self::Characters(_), _) => CONTAINING_COUNT,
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
    use std::{
        cell::RefCell,
        collections::{BTreeMap, BTreeSet},
    };

    use omnileaf_sync_proto::SourceId;
    use proptest::{collection::vec, prelude::*, sample::select, test_runner::TestRunner};

    use super::*;
    use crate::{
        catalog::{
            page::PageSize,
            search_findings::{MatchedField, search_findings},
            staged_rows::plans::{
                continuing_from_the_book_up_next, merging, merging_each_stage, tag_list_steps,
                tag_probe_steps, with_covers,
            },
        },
        chapter_title::{as_held, words_beyond_its_number},
        database::Database,
        letter_case::fold_case,
        scratch::ScratchLibrary,
        sql_functions::add_sql_functions,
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
        CHAPTER_INDEX,
    ];
    const CHAPTER_INDEX: &str = "SCAN series_chapter_title_fts VIRTUAL TABLE INDEX 0:M1";
    const CHAPTER_LINES: &str = "SCAN series_chapter_title_lines";

    fn reading_the_lines(steps: impl IntoIterator<Item = impl Into<String>>) -> Vec<String> {
        steps
            .into_iter()
            .map(|step| step.into().replace(CHAPTER_INDEX, CHAPTER_LINES))
            .collect()
    }

    /// Each series is looked up as the first of its matches is met, with nothing listed beforehand.
    fn looking_each_match_up_once(subquery: u8) -> Vec<String> {
        let mut steps = vec![
            "CO-ROUTINE matched".to_owned(),
            format!("CO-ROUTINE (subquery-{subquery})"),
        ];
        steps.extend(MATCHING_FIELDS.map(ToOwned::to_owned));
        steps.extend([
            format!("SCAN (subquery-{subquery})"),
            "USE TEMP B-TREE FOR DISTINCT".to_owned(),
            "SCAN matched".to_owned(),
            "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)".to_owned(),
        ]);
        steps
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
            scratch.query_plan_after(KEEP_MATCHES, note_matches!(index)),
            MATCHING_FIELDS
        );
        assert_eq!(
            scratch.query_plan_after(KEEP_MATCHES, note_matches!(lines)),
            reading_the_lines(MATCHING_FIELDS)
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
    fn counts_from_the_title_index_unless_another_field_matches_and_then_looks_each_match_up_once()
    {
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
        .chain(["SCALAR SUBQUERY 13"])
        .map(ToOwned::to_owned)
        .chain(looking_each_match_up_once(9))
        .chain(tag_list_steps(12))
        .chain(
            [
                "SCALAR SUBQUERY 16",
                "SCAN series_fts VIRTUAL TABLE INDEX 0:M1",
                series,
            ]
            .map(ToOwned::to_owned),
        )
        .chain(tag_list_steps(15))
        .collect();
        assert_eq!(plan, expected);
    }

    #[test]
    fn counts_common_words_from_the_lines_without_listing_their_series() {
        let scratch = ScratchLibrary::new("search-count-lines-plan");

        let plan = scratch.query_plan(MATCHED_COUNT_BY_LINES);

        let by_name = &MATCHING_FIELDS[..MATCHING_FIELDS.len() - 2];
        let before = [
            "CO-ROUTINE matched",
            "COMPOUND QUERY",
            "LEFT-MOST SUBQUERY",
            "SCAN held",
            "CORRELATED SCALAR SUBQUERY 1",
            "SEARCH earlier USING INTEGER PRIMARY KEY (rowid>? AND rowid<?)",
            "UNION ALL",
            "CO-ROUTINE named",
            "CO-ROUTINE (subquery-6)",
        ];
        let after = [
            "SCAN (subquery-6)",
            "USE TEMP B-TREE FOR DISTINCT",
            "SCAN named",
            "CORRELATED SCALAR SUBQUERY 8",
            "SEARCH series_chapter_title_lines USING INTEGER PRIMARY KEY (rowid>? AND rowid<?)",
            "SCAN matched",
            "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
        ];
        let expected: Vec<String> = before
            .iter()
            .chain(by_name)
            .chain(&after)
            .map(ToString::to_string)
            .chain(tag_list_steps(11))
            .collect();
        assert_eq!(plan, expected);
    }

    #[test]
    fn asks_whether_any_series_matches_by_looking_each_match_up_as_it_is_met() {
        let scratch = ScratchLibrary::new("search-any-plan");

        let plans = [
            scratch.query_plan(MATCHED_ANY),
            scratch.query_plan(CONTAINING_ANY),
        ];

        let steps = |steps: &[&'static str]| steps.iter().map(|step| (*step).to_owned()).collect();
        let matched: Vec<String> = [
            steps(&["SCAN CONSTANT ROW", "SCALAR SUBQUERY 9"]),
            looking_each_match_up_once(5),
            tag_list_steps(8),
        ]
        .concat();
        let containing: Vec<String> = [
            steps(&[
                "SCAN CONSTANT ROW",
                "SCALAR SUBQUERY 3",
                "SEARCH series USING INDEX series_by_stage_and_time_left (reading_stage=?)",
            ]),
            tag_list_steps(2),
        ]
        .concat();
        assert_eq!(plans, [matched, containing]);
    }

    const WORDS: [&str; 14] = [
        "The",
        "long",
        "tide",
        "Tidelong",
        "GATE",
        "É",
        "e\u{301}te\u{301}",
        "of",
        "12",
        "Straße",
        "\"night\"",
        "灯台",
        "gate\u{fffe}lamp",
        "gate\u{fffd}lamp",
    ];
    const FILE_TITLE: &str = "Sample File 01";

    fn words(most: usize) -> impl Strategy<Value = String> {
        vec(select(WORDS.as_slice()), 1..=most).prop_map(|words| words.join(" "))
    }

    fn id_numbered(number: u32) -> [u8; 16] {
        (0x8000_8000_0000_0000_0000_u128 | u128::from(number)).to_be_bytes()
    }

    /// Some series go by words their chapters' titles hold too.
    const fn title_of(series: u32) -> &'static str {
        match series {
            1 => "Tide Gate",
            2 => "The long night",
            _ => "Sample",
        }
    }

    fn searchable(scratch: &ScratchLibrary) -> Connection {
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        keep_search_matches(&connection).unwrap();
        connection
    }

    /// Leaves the library with one chapter for each title, in the series beside it.
    fn hold(connection: &mut Connection, chapters: &[(u32, String)]) {
        let connection = connection.transaction().unwrap();
        connection.execute("DELETE FROM series", []).unwrap();
        for (number, (series, title)) in chapters.iter().enumerate() {
            connection
                .prepare_cached(
                    "INSERT OR IGNORE INTO series
                        (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                    VALUES (?1, ?2, ?3, ?1, ?4, x'', 0)",
                )
                .unwrap()
                .execute((
                    series,
                    id_numbered(*series),
                    SourceId::local().as_bytes(),
                    title_of(*series),
                ))
                .unwrap();
            let id = id_numbered(u32::try_from(number).unwrap());
            connection
                .prepare_cached(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                    VALUES (?1, ?2, ?3, ?4, 0)",
                )
                .unwrap()
                .execute((id, series, FILE_TITLE, [u8::try_from(number % 5).unwrap()]))
                .unwrap();
            connection
                .prepare_cached(
                    "INSERT INTO book_title_search (book_id, kind, title)
                    VALUES (?1, 'comic_info', ?2)",
                )
                .unwrap()
                .execute((id, title))
                .unwrap();
        }
        connection.commit().unwrap();
    }

    /// Each series beside how many rows hold its lines.
    fn rows_of_lines(connection: &Connection) -> Vec<(u32, u32)> {
        connection
            .prepare(
                "SELECT place >> 32, count(*) FROM series_chapter_title_lines
                GROUP BY place >> 32",
            )
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn matched_series(connection: &Connection, chapters: &ChapterSearch) -> BTreeSet<u32> {
        note_matches(connection, "\"no such name\"", chapters).unwrap();
        connection
            .prepare("SELECT local_id FROM temp.search_matches")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn finds_the_same_series_by_the_index_by_the_lines_and_by_reading_every_title() {
        let scratch = ScratchLibrary::new("two-ways-to-chapter-titles");
        let connection = RefCell::new(searchable(&scratch));
        let libraries = (vec((1..5_u32, words(5)), 1..80), words(3));

        let outcome =
            TestRunner::new(ProptestConfig::with_cases(96)).run(&libraries, |(chapters, typed)| {
                let mut connection = connection.borrow_mut();
                let search = SeriesSearch {
                    text: SearchText::parse(&typed).unwrap().unwrap(),
                    filter: SeriesFilter::NONE,
                };
                let Some(words) = &search.text.in_chapter_titles else {
                    return Ok(());
                };
                hold(&mut connection, &chapters);
                let ways = [
                    ChapterSearch::by_index(Some(words)),
                    ChapterSearch::by_lines(words),
                ];

                let found = ways.each_ref().map(|way| matched_series(&connection, way));
                let counted = ways.each_ref().map(|way| -> usize {
                    one_answer(&connection, &search, way, search.text.lookup.count(way)).unwrap()
                });
                let page = PageRequest {
                    after: None,
                    size: PageSize::try_from(100).unwrap(),
                };
                let listed = search_page(&connection, &search, &page).unwrap().items;
                let reasons = search_findings(&connection, Some(&search.text), &listed).unwrap();

                let mut expected: BTreeMap<u32, Vec<(usize, usize)>> = BTreeMap::new();
                for (number, (series, title)) in chapters.iter().enumerate() {
                    let held = words_beyond_its_number(title)
                        .map(as_held)
                        .unwrap_or_default();
                    if words.phrases().all(|phrase| held.contains(phrase)) {
                        expected
                            .entry(*series)
                            .or_default()
                            .push((number % 5, number));
                    }
                }
                let series: BTreeSet<u32> = expected.keys().copied().collect();
                let Lookup::Phrases(query) = &search.text.lookup else {
                    panic!("words for a chapter's title hold a trigram");
                };
                let is_named = |series: u32| {
                    let title = fold_case(title_of(series));
                    Lookup::folded_phrases(query)
                        .iter()
                        .all(|phrase| title.contains(phrase))
                };
                let named = chapters
                    .iter()
                    .map(|(series, _)| *series)
                    .filter(|series| is_named(*series));
                let every: BTreeSet<u32> = series.iter().copied().chain(named).collect();
                prop_assert_eq!(found, [series.clone(), series]);
                prop_assert_eq!(counted, [every.len(), every.len()]);
                prop_assert_eq!(listed.len(), every.len());
                for (listed, findings) in listed.iter().zip(reasons) {
                    let by_name = is_named(listed.local_number).then_some(MatchedField::Title);
                    let by_chapter = expected.get(&listed.local_number).map(|matched| {
                        let first = matched.iter().min().unwrap().1;
                        MatchedField::ChapterTitle {
                            title: chapters[first].1.clone(),
                        }
                    });
                    let reasons: Vec<_> = by_name.into_iter().chain(by_chapter).collect();
                    prop_assert_eq!(findings.matched, reasons);
                }
                Ok(())
            });

        assert_eq!(outcome, Ok(()));
    }

    #[test]
    fn reads_the_lines_only_for_words_that_are_all_common() {
        let scratch = ScratchLibrary::new("common-words");
        let mut connection = searchable(&scratch);
        let chapters: Vec<(u32, String)> = (1..=1_100)
            .map(|series| {
                (
                    series,
                    format!(
                        "the long tide {}",
                        ["gate", "rope"][usize::from(series % 2 == 0)]
                    ),
                )
            })
            .collect();
        hold(&mut connection, &chapters);

        let reads_lines = ["the long tide", "tide", "gate", "no such", "long such"].map(|typed| {
            let text = SearchText::parse(typed).unwrap().unwrap();
            let way = ChapterSearch::soonest(&connection, text.in_chapter_titles.as_ref());
            matches!(way.unwrap(), ChapterSearch::Lines(_))
        });

        assert_eq!(reads_lines, [true, true, true, false, false]);
    }

    #[test]
    fn counts_a_series_once_whichever_of_its_rows_of_lines_match() {
        let scratch = ScratchLibrary::new("matches-in-later-rows");
        let mut connection = searchable(&scratch);
        let fills_a_row = "Low Water at the Pale Rope ".repeat(80);
        let chapters = [
            (1, fills_a_row.as_str()),
            (1, "Harbour Lantern"),
            (3, "Harbour Lantern"),
            (3, fills_a_row.as_str()),
            (3, "Harbour Lantern"),
        ]
        .map(|(series, title)| (series, title.to_owned()));
        hold(&mut connection, &chapters);

        let counted = ["lantern", "rope", "tide gate"].map(|typed| -> usize {
            let search = SeriesSearch {
                text: SearchText::parse(typed).unwrap().unwrap(),
                filter: SeriesFilter::NONE,
            };
            let way = ChapterSearch::by_lines(search.text.in_chapter_titles.as_ref().unwrap());
            one_answer(&connection, &search, &way, search.text.lookup.count(&way)).unwrap()
        });

        assert_eq!(rows_of_lines(&connection), [(1, 2), (3, 2)]);
        assert_eq!(counted, [2, 2, 1]);
    }
}
