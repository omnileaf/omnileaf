//! Reads the lines that hold each series' chapter titles together, which finds common words sooner than the full-text index does.

use memchr::{memchr, memmem::Finder, memrchr};
use rusqlite::{Connection, OptionalExtension, functions::FunctionFlags, named_params};

use crate::Error;

const LINES_AND_PHRASES: i32 = 2;
const PHRASES: i32 = 1;

/// A title's words hold neither, since folding them turns all white space into single spaces.
const LINE_END: u8 = b'\n';
const ID_END: u8 = b'\t';

/// Finds the lines holding every phrase, whichever part of the title each is in.
pub(crate) struct LineFinder {
    longest: Finder<'static>,
    others: Vec<Finder<'static>>,
}

impl LineFinder {
    /// Absent without a phrase; reads for the longest one first, since the fewest lines are likely to hold it.
    pub(crate) fn of<'p>(phrases: impl IntoIterator<Item = &'p str>) -> Option<Self> {
        let mut phrases: Vec<&str> = phrases.into_iter().collect();
        phrases.sort_by_key(|phrase| std::cmp::Reverse(phrase.len()));
        let mut finders = phrases
            .into_iter()
            .map(|phrase| Finder::new(phrase).into_owned());
        Some(Self {
            longest: finders.next()?,
            others: finders.collect(),
        })
    }

    /// The number of each title whose line holds every phrase, in the order of the lines.
    pub(crate) fn titles<'l>(&'l self, lines: &'l str) -> impl Iterator<Item = u32> {
        self.ids(lines.as_bytes())
            .filter_map(|id| str::from_utf8(id).ok()?.parse().ok())
    }

    fn ids<'l>(&'l self, mut lines: &'l [u8]) -> impl Iterator<Item = &'l [u8]> {
        std::iter::from_fn(move || {
            while let Some(at) = self.longest.find(lines) {
                let (before, from_match) = lines.split_at_checked(at)?;
                let start = memrchr(LINE_END, before).map_or(0, |end| end + 1);
                let length = memchr(LINE_END, from_match).unwrap_or(from_match.len());
                let (line, after) = lines.get(start..)?.split_at_checked(at - start + length)?;
                lines = after;
                let id_length = memchr(ID_END, line)?;
                let (id, words) = line.split_at_checked(id_length)?;
                let is_in_the_words = at - start > id_length || self.longest.find(words).is_some();
                if is_in_the_words && self.others.iter().all(|other| other.find(words).is_some()) {
                    return Some(id);
                }
            }
            None
        })
    }
}

/// Lets SQL call `holds_chapter_title(lines, phrases)`, the phrases parted by line ends, for whether one title holds every phrase.
pub(crate) fn add_holds_chapter_title(connection: &Connection) -> rusqlite::Result<()> {
    connection.create_scalar_function(
        "holds_chapter_title",
        LINES_AND_PHRASES,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let finder = context.get_or_create_aux(PHRASES, |phrases| {
                Ok::<_, rusqlite::types::FromSqlError>(LineFinder::of(phrases.as_str()?.lines()))
            })?;
            let lines = context.get_raw(0).as_bytes()?;
            Ok((*finder)
                .as_ref()
                .is_some_and(|finder| finder.ids(lines).next().is_some()))
        },
    )
}

/// The first matches from a place on, and where the last of them is.
const MATCHES_FROM: &str = "SELECT count(*), max(rowid) FROM (
        SELECT rowid FROM series_chapter_title_fts
        WHERE series_chapter_title_fts MATCH :trigram AND rowid >= :from
        ORDER BY rowid LIMIT 128
    )";

const MATCHES_SAMPLED: u32 = 128;

/// Twice as many rows of lines on as the matches sampled, for reading a row takes about as long as reading two matches.
const PLACE_AFTER_ROWS: &str = "SELECT place FROM series_chapter_title_lines
    WHERE place >= :from ORDER BY place LIMIT 1 OFFSET 256";

const MIDDLE_PLACE: &str = "SELECT max(place) / 2 FROM series_chapter_title_lines";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Commonness {
    Absent,
    Rare,
    /// In so many titles that reading all the lines is sooner done than reading its matches.
    Common,
}

/// How common a trigram is, going by the first series and by those from the middle on, since the titles that share a word are often one series' own; never common in a library too small for either reading to take long.
pub(super) fn commonness(connection: &Connection, trigram: &str) -> Result<Commonness, Error> {
    let first = sample_from(connection, trigram, 0)?;
    if first.matches == 0 {
        return Ok(Commonness::Absent);
    }
    if !first.is_dense {
        return Ok(Commonness::Rare);
    }
    let middle = connection
        .prepare_cached(MIDDLE_PLACE)?
        .query_row([], |row| row.get(0))?;
    Ok(if sample_from(connection, trigram, middle)?.is_dense {
        Commonness::Common
    } else {
        Commonness::Rare
    })
}

struct Sample {
    matches: u32,
    is_dense: bool,
}

fn sample_from(connection: &Connection, trigram: &str, from: i64) -> Result<Sample, Error> {
    let (matches, last): (u32, Option<i64>) = connection.prepare_cached(MATCHES_FROM)?.query_row(
        named_params! { ":trigram": trigram, ":from": from },
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    if matches < MATCHES_SAMPLED {
        return Ok(Sample {
            matches,
            is_dense: false,
        });
    }
    let after_rows: Option<i64> = connection
        .prepare_cached(PLACE_AFTER_ROWS)?
        .query_row(named_params! { ":from": from }, |row| row.get(0))
        .optional()?;
    Ok(Sample {
        matches,
        is_dense: last < after_rows,
    })
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeSet, ops::Range};

    use proptest::{collection::vec, prelude::*};

    use super::*;
    use crate::{letter_case::fold_case, scratch::ScratchLibrary};

    /// The index folds letter case in its own way, so it may tell apart fewer letters than the lines do.
    #[test]
    fn leaves_the_index_no_folded_letters_to_take_for_one_another() {
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE VIRTUAL TABLE words USING fts5 (word, content = '', tokenize = 'trigram');
                CREATE VIRTUAL TABLE terms USING fts5vocab (words, 'row');",
            )
            .unwrap();
        let folded: Vec<String> = ('\0'..=char::MAX)
            .filter(|letter| letter.is_alphanumeric())
            .map(|letter| letter.to_string().repeat(3))
            .filter(|letters| fold_case(letters) == *letters)
            .collect();

        let transaction = connection.transaction().unwrap();
        for letters in &folded {
            transaction
                .prepare_cached("INSERT INTO words (word) VALUES (?1)")
                .unwrap()
                .execute([letters])
                .unwrap();
        }
        let terms: usize = transaction
            .query_row("SELECT count(*) FROM terms", [], |row| row.get(0))
            .unwrap();

        assert_eq!(terms, folded.len());
    }

    const LINES: &str = "\n12\tthe long tide\n512\tharbour gate 12\n7\tthe tide\n";

    fn titles(lines: &str, phrases: &[&str]) -> Vec<u32> {
        LineFinder::of(phrases.iter().copied())
            .map(|finder| finder.titles(lines).collect())
            .unwrap_or_default()
    }

    #[test]
    fn finds_each_title_holding_every_phrase_in_its_own_words() {
        let found = [
            titles(LINES, &["the"]),
            titles(LINES, &["tide", "the long"]),
            titles(LINES, &["long", "gate"]),
            titles(LINES, &["12"]),
            titles(LINES, &["512"]),
            titles(LINES, &[]),
            titles("", &["the"]),
        ];

        assert_eq!(
            found,
            [
                vec![12, 7],
                vec![12],
                vec![],
                vec![512],
                vec![],
                vec![],
                vec![],
            ]
        );
    }

    #[test]
    fn samples_the_index_and_the_lines_from_a_place_on_without_sorting() {
        let scratch = ScratchLibrary::new("commonness-plan");

        assert_eq!(
            [MATCHES_FROM, PLACE_AFTER_ROWS, MIDDLE_PLACE].map(|sql| scratch.query_plan(sql)),
            [
                vec![
                    "CO-ROUTINE (subquery-1)",
                    "SCAN series_chapter_title_fts VIRTUAL TABLE INDEX 64:M1>",
                    "SCAN (subquery-1)",
                ],
                vec!["SEARCH series_chapter_title_lines USING INTEGER PRIMARY KEY (rowid>?)"],
                vec!["SEARCH series_chapter_title_lines"],
            ]
        );
    }

    /// An index and lines of one title for each of a thousand series, with the word in those the range and the step pick.
    fn commonness_of_a_word_in(series: Range<i64>, step: usize) -> Commonness {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE VIRTUAL TABLE series_chapter_title_fts USING fts5 (words, tokenize = 'trigram');
                CREATE TABLE series_chapter_title_lines (place INTEGER PRIMARY KEY, lines TEXT);",
            )
            .unwrap();
        let with_the_word: BTreeSet<i64> = series.step_by(step).collect();
        for series in 0..1_000 {
            let words = if with_the_word.contains(&series) {
                "tide"
            } else {
                "rope"
            };
            connection
                .execute(
                    "INSERT INTO series_chapter_title_fts (rowid, words) VALUES (?1 << 32 | 7, ?2)",
                    (series, words),
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO series_chapter_title_lines VALUES (?1 << 32, '')",
                    [series],
                )
                .unwrap();
        }
        commonness(&connection, "\"tid\"").unwrap()
    }

    #[test]
    fn takes_a_word_for_common_only_where_every_second_row_holds_it_all_along() {
        let words = [
            commonness_of_a_word_in(0..1_000, 1),
            commonness_of_a_word_in(0..1_000, 2),
            commonness_of_a_word_in(0..1_000, 3),
            commonness_of_a_word_in(0..400, 1),
            commonness_of_a_word_in(400..1_000, 1),
            commonness_of_a_word_in(999..1_000, 1),
            commonness_of_a_word_in(0..0, 1),
        ];

        assert_eq!(
            words,
            [
                Commonness::Common,
                Commonness::Common,
                Commonness::Rare,
                Commonness::Rare,
                Commonness::Rare,
                Commonness::Rare,
                Commonness::Absent,
            ]
        );
    }

    proptest! {
        #[test]
        fn finds_the_titles_that_reading_each_line_alone_finds(
            held in vec("[ab1é ]{0,8}", 0..12),
            phrases in vec("[ab1é ]{1,3}", 1..4),
        ) {
            let lines: String = std::iter::once("\n".to_owned())
                .chain(held.iter().enumerate().map(|(id, words)| format!("{id}\t{words}\n")))
                .collect();
            let phrases: Vec<&str> = phrases.iter().map(String::as_str).collect();

            let found = titles(&lines, &phrases);

            let expected: Vec<u32> = (0..)
                .zip(&held)
                .filter(|(_, words)| phrases.iter().all(|phrase| words.contains(phrase)))
                .map(|(id, _)| id)
                .collect();
            prop_assert_eq!(found, expected);
        }
    }
}
