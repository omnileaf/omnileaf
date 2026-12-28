use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::BookId;
use rusqlite::{Connection, Row, named_params};

use crate::{
    Error,
    catalog::{
        Numbering, PersonRole,
        chapter_title_lines::LineFinder,
        numbering::stored_numbering,
        search_text::{ChapterWords, Lookup, SearchText},
        series_books::book_up_next,
        series_page::SeriesSummary,
        staged_rows::snapshot,
        stored_id::stored_id,
        value_list::json_numbers,
    },
    letter_case::fold_case,
};

/// How many of the fields that matched a series a search result names.
pub const MATCHED_FIELDS_NAMED: usize = 2;

const TITLE: u8 = 0;
const TAG: u8 = 1;

/// The title, tags and people of the listed series, the same three the search matches, for the phrases to be looked for in each once.
const LISTED_FIELDS: &str =
    "WITH listed AS (SELECT key AS at, value AS local_id FROM json_each(:series))
    SELECT listed.at, 0 AS field, series.title AS name, NULL AS role FROM listed
        JOIN series ON series.local_id = listed.local_id
    UNION ALL
    SELECT listed.at, 1, series_tag.name, NULL FROM listed
        JOIN series_tag ON series_tag.series_local_id = listed.local_id
    UNION ALL
    SELECT listed.at, 1, label_tag.name, NULL FROM listed
        JOIN series ON series.local_id = listed.local_id
        JOIN series_label_tag ON series_label_tag.series_id = series.id
        JOIN label_tag ON label_tag.tag_id = series_label_tag.tag_id
    UNION ALL
    SELECT listed.at, 2, series_person.name, series_person.role FROM listed
        JOIN series_person ON series_person.series_local_id = listed.local_id";

const CHAPTER_TITLE_LINES: &str =
    "SELECT listed.value, held.lines FROM json_each(:series) AS listed
    CROSS JOIN series_chapter_title_lines AS held
        ON held.place BETWEEN listed.value << 32 AND listed.value << 32 | 0xffffffff";

/// Gives every chapter a row, with or without a title of its own, so that reading a number of rows reads as many chapters.
const CHAPTERS_IN_ORDER: &str = "SELECT named.id, named.title FROM book
    LEFT JOIN book_title_search AS named
        ON named.book_id = book.id AND named.kind = 'comic_info'
    WHERE book.series_local_id = :series
    ORDER BY book.reading_order_key, book.id";

const MATCHED_CHAPTER_TITLES: &str = "SELECT book.series_local_id, book.reading_order_key, book.id,
        book_title_search.title
    FROM json_each(:titles) AS matched
    CROSS JOIN book_title_search ON book_title_search.id = matched.value
    CROSS JOIN book ON book.id = book_title_search.book_id";

/// The most matches of a series that are looked up without first reading its chapters from the start.
const FEW_MATCHES: usize = 8;

/// The book each listed series continues from, where it was opened and left on a known page.
const READING_PLACES: &str = concat!(
    "SELECT listed.key AS at, book.id, book.title, book_state.position_page,
        book.kind, book.first_number, book.last_number, book.number_source,
        book.volume_number, book.volume_source,
        (SELECT count(*) FROM book AS earlier
            WHERE earlier.series_local_id = book.series_local_id
                AND (earlier.reading_order_key, earlier.id) <= (book.reading_order_key, book.id)
        ) AS position
    FROM json_each(:series) AS listed
    CROSS JOIN series ON series.local_id = listed.value
    CROSS JOIN book ON book.id = (",
    book_up_next!(),
    ")
    CROSS JOIN book_state ON book_state.book_id = book.id
    WHERE book_state.is_started IS 1 AND book_state.is_read IS NOT 1
        AND book_state.position_page IS NOT NULL"
);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MatchedField {
    Title,
    Tag {
        name: String,
    },
    /// The role is absent for a person their books credit without one.
    Person {
        name: String,
        role: Option<PersonRole>,
    },
    /// The first chapter in reading order whose own title, from its file's details, matched.
    ChapterTitle {
        title: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReadingPlace {
    pub book: BookId,
    /// Counting from 1 in the series' order.
    pub position: u32,
    pub title: String,
    /// Absent for a book found before the library read numbers from names, until it is scanned again.
    pub numbering: Option<Numbering>,
    /// Counting from 0, as the reading position is kept.
    pub position_page: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SeriesFindings {
    /// The first fields that matched, title first, then tags, then people, then a chapter's title.
    pub matched: Vec<MatchedField>,
    pub place: Option<ReadingPlace>,
}

/// Runs every read in one transaction, so a search's page and what it says about the page see the library as it was at one moment.
pub fn in_one_read<T>(
    connection: &Connection,
    read: impl FnOnce(&Connection) -> Result<T, Error>,
) -> Result<T, Error> {
    let _snapshot = snapshot(connection)?;
    read(connection)
}

/// What matched each listed series and where its reading stands, read for the whole list at once; a search with no text matched nothing.
#[tracing::instrument(skip_all, fields(listed = found.len()))]
pub fn search_findings(
    connection: &Connection,
    text: Option<&SearchText>,
    found: &[SeriesSummary],
) -> Result<Vec<SeriesFindings>, Error> {
    let mut findings = vec![SeriesFindings::default(); found.len()];
    if found.is_empty() {
        return Ok(findings);
    }
    let _snapshot = snapshot(connection)?;
    let series = json_numbers(found.iter().map(|one| one.local_number));
    match text.map(|text| (&text.lookup, &text.in_chapter_titles)) {
        None => {}
        Some((Lookup::Characters(_), _)) => {
            for one in &mut findings {
                one.matched.push(MatchedField::Title);
            }
        }
        Some((Lookup::Phrases(query), in_chapter_titles)) => {
            let phrases = Lookup::folded_phrases(query);
            note_matched_fields(connection, &phrases, &series, &mut findings)?;
            if let Some(words) = in_chapter_titles {
                note_chapter_titles(connection, words, found, &mut findings)?;
            }
        }
    }
    if found.iter().any(|one| one.continues_from.is_some()) {
        note_reading_places(connection, &series, &mut findings)?;
    }
    Ok(findings)
}

struct MatchedRow {
    at: usize,
    field: u8,
    name: Option<String>,
    role: Option<String>,
}

fn note_matched_fields(
    connection: &Connection,
    phrases: &[String],
    series: &str,
    findings: &mut [SeriesFindings],
) -> Result<(), Error> {
    let mut rows = connection
        .prepare_cached(LISTED_FIELDS)?
        .query_map(named_params! { ":series": series }, |row| {
            Ok(MatchedRow {
                at: row.get(0)?,
                field: row.get(1)?,
                name: row.get(2)?,
                role: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.sort_by(|one, other| {
        (one.at, one.field, person_rank(one), &one.name).cmp(&(
            other.at,
            other.field,
            person_rank(other),
            &other.name,
        ))
    });
    for row in rows {
        let Some(matched) = findings.get_mut(row.at).map(|one| &mut one.matched) else {
            continue;
        };
        if matched.len() == MATCHED_FIELDS_NAMED || !holds_every(row.name.as_deref(), phrases) {
            continue;
        }
        let field = matched_field(row)?;
        if !matched.iter().any(|named| names_the_same(named, &field)) {
            matched.push(field);
        }
    }
    Ok(())
}

struct ChapterTitle {
    place: ReadingOrderPlace,
    title: String,
}

/// A book's key in its series' reading order, then the book's id, which orders books sharing a key.
type ReadingOrderPlace = (Vec<u8>, Vec<u8>);

/// Names a chapter for the series that still have room for a reason, since the reasons before it are the ones shown.
fn note_chapter_titles(
    connection: &Connection,
    words: &ChapterWords,
    found: &[SeriesSummary],
    findings: &mut [SeriesFindings],
) -> Result<(), Error> {
    let Some(finder) = LineFinder::of(words.phrases()) else {
        return Ok(());
    };
    let mut unexplained: BTreeMap<u32, &mut SeriesFindings> = found
        .iter()
        .zip(findings)
        .filter(|(_, one)| one.matched.len() < MATCHED_FIELDS_NAMED)
        .map(|(series, one)| (series.local_number, one))
        .collect();
    let mut first_titles = BTreeMap::new();
    let mut to_look_up = Vec::new();
    for (series, titles) in matched_titles(connection, &finder, unexplained.keys().copied())? {
        match first_chapter_title(connection, series, &titles)? {
            Some(title) => {
                first_titles.insert(series, title);
            }
            None => to_look_up.extend(titles),
        }
    }
    first_titles.extend(earliest_titles(connection, to_look_up)?);
    for (series, title) in first_titles {
        if let Some(one) = unexplained.get_mut(&series) {
            one.matched.push(MatchedField::ChapterTitle { title });
        }
    }
    Ok(())
}

/// The titles of each series that hold every phrase, by their numbers.
fn matched_titles(
    connection: &Connection,
    finder: &LineFinder,
    series: impl Iterator<Item = u32>,
) -> Result<BTreeMap<u32, BTreeSet<u32>>, Error> {
    let mut matched: BTreeMap<u32, BTreeSet<u32>> = BTreeMap::new();
    let mut statement = connection.prepare_cached(CHAPTER_TITLE_LINES)?;
    let mut rows = statement.query(named_params! { ":series": json_numbers(series) })?;
    while let Some(row) = rows.next()? {
        let lines = row.get_ref(1)?.as_str().map_err(rusqlite::Error::from)?;
        matched
            .entry(row.get(0)?)
            .or_default()
            .extend(finder.titles(lines));
    }
    Ok(matched)
}

/// The first of a series' many matched titles, where reading its chapters from the start meets it in as many steps as looking each match up would take.
fn first_chapter_title(
    connection: &Connection,
    series: u32,
    matched: &BTreeSet<u32>,
) -> Result<Option<String>, Error> {
    if matched.len() <= FEW_MATCHES {
        return Ok(None);
    }
    let mut in_order = connection.prepare_cached(CHAPTERS_IN_ORDER)?;
    let mut chapters = in_order.query(named_params! { ":series": series })?;
    for _ in 0..matched.len() {
        let Some(chapter) = chapters.next()? else {
            break;
        };
        let id: Option<u32> = chapter.get(0)?;
        if id.is_some_and(|id| matched.contains(&id)) {
            return Ok(Some(chapter.get(1)?));
        }
    }
    Ok(None)
}

/// The first in reading order of each series' titles, looking every title up.
fn earliest_titles(
    connection: &Connection,
    titles: Vec<u32>,
) -> Result<impl Iterator<Item = (u32, String)>, Error> {
    let mut earliest: BTreeMap<u32, ChapterTitle> = BTreeMap::new();
    let mut statement = connection.prepare_cached(MATCHED_CHAPTER_TITLES)?;
    let mut rows = statement.query(named_params! { ":titles": json_numbers(titles) })?;
    while let Some(row) = rows.next()? {
        let series = row.get(0)?;
        let place = (row.get(1)?, row.get(2)?);
        if earliest
            .get(&series)
            .is_none_or(|named| place < named.place)
        {
            let title = row.get(3)?;
            earliest.insert(series, ChapterTitle { place, title });
        }
    }
    Ok(earliest
        .into_iter()
        .map(|(series, chapter)| (series, chapter.title)))
}

/// Whether the text holds every searched phrase, as the trigram index finds them.
fn holds_every(text: Option<&str>, phrases: &[String]) -> bool {
    let folded = fold_case(text.unwrap_or_default());
    phrases
        .iter()
        .all(|phrase| folded.contains(phrase.as_str()))
}

/// Writers first, in the order roles are credited, and a person credited without a role last.
fn person_rank(row: &MatchedRow) -> usize {
    row.role.as_deref().map_or(PersonRole::ALL.len(), |role| {
        PersonRole::ALL
            .iter()
            .position(|known| known.as_stored() == role)
            .unwrap_or(PersonRole::ALL.len())
    })
}

fn matched_field(row: MatchedRow) -> Result<MatchedField, Error> {
    let name = row.name.unwrap_or_default();
    Ok(match row.field {
        TITLE => MatchedField::Title,
        TAG => MatchedField::Tag { name },
        _ => MatchedField::Person {
            name,
            role: match row.role {
                Some(role) if !role.is_empty() => Some(PersonRole::stored(role)?),
                _ => None,
            },
        },
    })
}

/// One name a series' files and its personal tags both carry, or one person in several roles, is named once.
fn names_the_same(named: &MatchedField, field: &MatchedField) -> bool {
    match (named, field) {
        (MatchedField::Title, MatchedField::Title) => true,
        (MatchedField::Tag { name }, MatchedField::Tag { name: other })
        | (MatchedField::Person { name, .. }, MatchedField::Person { name: other, .. }) => {
            name == other
        }
        _ => false,
    }
}

fn note_reading_places(
    connection: &Connection,
    series: &str,
    findings: &mut [SeriesFindings],
) -> Result<(), Error> {
    let places = connection
        .prepare_cached(READING_PLACES)?
        .query_map(named_params! { ":series": series }, |row| {
            Ok((row.get::<_, usize>("at")?, reading_place(row)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (at, place) in places {
        if let Some(one) = findings.get_mut(at) {
            one.place = Some(place);
        }
    }
    Ok(())
}

fn reading_place(row: &Row<'_>) -> rusqlite::Result<ReadingPlace> {
    Ok(ReadingPlace {
        book: stored_id(row, "id")?,
        position: row.get("position")?,
        title: row.get("title")?,
        numbering: stored_numbering(row)?,
        position_page: row.get("position_page")?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_each_listed_series_fields_by_its_own_rows_without_the_full_text_index() {
        let scratch = ScratchLibrary::new("matched-fields-plan");

        let listed = "SCAN json_each VIRTUAL TABLE INDEX 1:";
        let series = "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)";
        let expected = [
            "COMPOUND QUERY",
            "LEFT-MOST SUBQUERY",
            listed,
            series,
            "UNION ALL",
            listed,
            "SEARCH series_tag USING PRIMARY KEY (series_local_id=?)",
            "UNION ALL",
            listed,
            series,
            "SEARCH series_label_tag USING PRIMARY KEY (series_id=?)",
            "SEARCH label_tag USING PRIMARY KEY (tag_id=?)",
            "UNION ALL",
            listed,
            "SEARCH series_person USING PRIMARY KEY (series_local_id=?)",
        ];

        assert_eq!(scratch.query_plan(LISTED_FIELDS), expected);
    }

    #[test]
    fn reads_the_chapter_titles_of_each_listed_series_from_its_own_stretch_of_lines() {
        let scratch = ScratchLibrary::new("chapter-title-lines-plan");

        assert_eq!(
            scratch.query_plan(CHAPTER_TITLE_LINES),
            [
                "SCAN listed VIRTUAL TABLE INDEX 1:",
                "SEARCH held USING INTEGER PRIMARY KEY (rowid>? AND rowid<?)",
            ]
        );
    }

    #[test]
    fn reads_a_series_chapters_in_order_from_its_own_books_without_sorting() {
        let scratch = ScratchLibrary::new("chapters-in-order-plan");

        assert_eq!(
            scratch.query_plan(CHAPTERS_IN_ORDER),
            [
                "SEARCH book USING COVERING INDEX book_by_series (series_local_id=?)",
                "SEARCH named USING INDEX sqlite_autoindex_book_title_search_1 (book_id=? AND kind=?) LEFT-JOIN",
            ]
        );
    }

    #[test]
    fn reads_each_matched_chapter_by_its_keys() {
        let scratch = ScratchLibrary::new("matched-chapter-titles-plan");

        assert_eq!(
            scratch.query_plan(MATCHED_CHAPTER_TITLES),
            [
                "SCAN matched VIRTUAL TABLE INDEX 1:",
                "SEARCH book_title_search USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book USING PRIMARY KEY (id=?)",
            ]
        );
    }

    #[test]
    fn finds_each_listed_series_book_being_read_by_its_keys() {
        let scratch = ScratchLibrary::new("reading-places-plan");

        let first_book_in_series = |subquery: u8| {
            [
                format!("CORRELATED SCALAR SUBQUERY {subquery}"),
                "SEARCH book USING COVERING INDEX book_by_series (series_local_id=?)".to_owned(),
                "SEARCH book_state USING PRIMARY KEY (book_id=?) LEFT-JOIN".to_owned(),
            ]
        };
        let expected: Vec<String> = [
            "SCAN listed VIRTUAL TABLE INDEX 1:".to_owned(),
            "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)".to_owned(),
            "SEARCH book USING PRIMARY KEY (id=?)".to_owned(),
        ]
        .into_iter()
        .chain(first_book_in_series(2))
        .chain(first_book_in_series(3))
        .chain([
            "SEARCH book_state USING PRIMARY KEY (book_id=?)".to_owned(),
            "REUSE SUBQUERY 2".to_owned(),
            "REUSE SUBQUERY 3".to_owned(),
            "CORRELATED SCALAR SUBQUERY 1".to_owned(),
            "SEARCH earlier USING COVERING INDEX book_by_series (series_local_id=? AND (reading_order_key,id)<(?,?))".to_owned(),
        ])
        .collect();

        assert_eq!(scratch.query_plan(READING_PLACES), expected);
    }
}
