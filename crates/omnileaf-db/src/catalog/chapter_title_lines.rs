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

const FIRST_AND_LAST_PLACE: &str = "SELECT
    (SELECT min(place) FROM series_chapter_title_lines),
    (SELECT max(place) FROM series_chapter_title_lines)";

const LINES_FROM: &str = "SELECT place, lines FROM series_chapter_title_lines
    WHERE place >= :from ORDER BY place LIMIT 1";

/// A prime, so that the rows read are not all alike in a library whose titles repeat in a pattern.
const ROWS_SAMPLED: u32 = 17;

/// Reading a match from the index takes about as long as reading this many rows of lines.
const ROWS_READ_IN_A_MATCH_S_TIME: u32 = 2;

/// Whether each trigram is in so many rows that reading them all is sooner done than reading its matches in the index, going by rows spread over the library, since the titles that share a word are often one series' own; never in a library too small for either to take long.
pub(super) fn are_common(connection: &Connection, trigrams: &[String]) -> Result<bool, Error> {
    let places: (Option<i64>, Option<i64>) = connection
        .prepare_cached(FIRST_AND_LAST_PLACE)?
        .query_row([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    let (Some(first), Some(last)) = places else {
        return Ok(false);
    };
    let mut rows_holding: Vec<(LineFinder, u32)> = trigrams
        .iter()
        .filter_map(|trigram| Some((LineFinder::of([trigram.as_str()])?, 0)))
        .collect();
    let mut lines_from = connection.prepare_cached(LINES_FROM)?;
    let mut unread = first;
    for row in 0..ROWS_SAMPLED {
        let from = first + (last - first) / i64::from(ROWS_SAMPLED) * i64::from(row);
        let read = lines_from
            .query_row(named_params! { ":from": from.max(unread) }, |row| {
                let lines = row.get_ref(1)?.as_bytes()?;
                for (finder, count) in &mut rows_holding {
                    *count += u32::from(finder.ids(lines).next().is_some());
                }
                row.get::<_, i64>(0)
            })
            .optional()?;
        let Some(place) = read else {
            return Ok(false);
        };
        unread = place + 1;
    }
    let common_at = ROWS_SAMPLED.div_ceil(ROWS_READ_IN_A_MATCH_S_TIME);
    Ok(rows_holding.iter().all(|(_, count)| *count >= common_at))
}

#[cfg(test)]
mod tests {
    use std::{
        collections::BTreeSet,
        ops::Range,
        sync::{
            Arc,
            atomic::{AtomicU32, Ordering},
        },
    };

    use omnileaf_sync_proto::SourceId;
    use proptest::{collection::vec, prelude::*};
    use rusqlite::StatementStatus;

    use super::*;
    use crate::{Database, chapter_title::as_held, connection, scratch::ScratchLibrary};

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
            .filter(|letter| *letter <= '\u{ffff}' || letter.is_alphanumeric())
            .map(|letter| letter.to_string().repeat(3))
            .filter(|letters| as_held(letters) == *letters)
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
    fn samples_the_lines_by_their_places() {
        let scratch = ScratchLibrary::new("commonness-plan");

        assert_eq!(
            [FIRST_AND_LAST_PLACE, LINES_FROM].map(|sql| scratch.query_plan(sql)),
            [
                vec![
                    "SCAN CONSTANT ROW",
                    "SCALAR SUBQUERY 1",
                    "SEARCH series_chapter_title_lines",
                    "SCALAR SUBQUERY 2",
                    "SEARCH series_chapter_title_lines",
                ],
                vec!["SEARCH series_chapter_title_lines USING INTEGER PRIMARY KEY (rowid>?)"],
            ]
        );
    }

    /// Lines of one title for each series, with the word in those the range and the step pick.
    fn is_common_in(
        every_series: impl IntoIterator<Item = i64>,
        with_the_word: Range<i64>,
        step: usize,
    ) -> bool {
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE TABLE series_chapter_title_lines (place INTEGER PRIMARY KEY, lines TEXT);",
            )
            .unwrap();
        let with_the_word: BTreeSet<i64> = with_the_word.step_by(step).collect();
        let transaction = connection.transaction().unwrap();
        for series in every_series {
            let words = if with_the_word.contains(&series) {
                "tide"
            } else {
                "rope"
            };
            transaction
                .execute(
                    "INSERT INTO series_chapter_title_lines
                    VALUES (?1 << 32, char(10) || ?1 || char(9) || ?2 || char(10))",
                    (series, words),
                )
                .unwrap();
        }
        are_common(&transaction, &["tid".to_owned()]).unwrap()
    }

    #[test]
    fn takes_a_word_for_common_only_where_every_second_row_holds_it_all_along() {
        let common = [
            is_common_in(0..1_000, 0..1_000, 1),
            is_common_in(0..1_000, 0..1_000, 2),
            is_common_in((0..50).chain(90_000..91_000), 0..91_000, 1),
        ];
        let not_common = [
            is_common_in(0..1_000, 0..1_000, 3),
            is_common_in(0..1_000, 0..400, 1),
            is_common_in(0..1_000, 600..1_000, 1),
            is_common_in(0..1_000, 0..0, 1),
            is_common_in(0..16, 0..16, 1),
            is_common_in(0..0, 0..0, 1),
        ];

        assert_eq!(common, [true; 3]);
        assert_eq!(not_common, [false; 6]);
    }

    const LONG_SERIES: u32 = 1;
    const OTHER_SERIES: u32 = 2;

    /// A library with so many titled chapters in one series, and another series without any.
    fn long_series(scratch: &ScratchLibrary, chapters: u32) -> Connection {
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = connection::open_writer(&scratch.config).unwrap();
        let transaction = connection.transaction().unwrap();
        for series in [LONG_SERIES, OTHER_SERIES] {
            transaction
                .execute(
                    "INSERT INTO series
                        (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                    VALUES (?1, ?2, ?3, ?1, 'Sample', x'', 0)",
                    (series, book_id(series), SourceId::local().as_bytes()),
                )
                .unwrap();
        }
        for number in 1..=chapters {
            transaction
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                    VALUES (?1, ?2, 'Sample File', x'', 0)",
                    (book_id(number), LONG_SERIES),
                )
                .unwrap();
            transaction
                .execute(
                    "INSERT INTO book_details (book_id, title) VALUES (?1, 'The Harbour Lantern')",
                    [book_id(number)],
                )
                .unwrap();
        }
        transaction.commit().unwrap();
        connection
    }

    fn book_id(number: u32) -> [u8; 16] {
        (0x8000_8000_0000_0000_0000_u128 | u128::from(number)).to_be_bytes()
    }

    #[test]
    fn changes_a_title_in_as_many_steps_however_many_its_series_holds() {
        let steps = [100, 600].map(|chapters| {
            let scratch = ScratchLibrary::new("steps-in-a-long-series");
            let connection = long_series(&scratch, chapters);
            [
                (50, "UPDATE book SET title = 'Renamed File' WHERE id = ?1"),
                (
                    51,
                    "UPDATE book_details SET title = 'The Pale Rope' WHERE book_id = ?1",
                ),
                (52, "UPDATE book SET series_local_id = 2 WHERE id = ?1"),
                (53, "DELETE FROM book WHERE id = ?1"),
            ]
            .map(|(number, sql)| {
                let mut statement = connection.prepare(sql).unwrap();
                assert_eq!(statement.execute([book_id(number)]).unwrap(), 1);
                statement.get_status(StatementStatus::VmStep)
            })
        });

        assert_eq!(steps[0], steps[1]);
    }

    #[test]
    fn works_out_the_words_of_a_title_once_for_each_change_to_it() {
        let scratch = ScratchLibrary::new("words-once");
        let connection = long_series(&scratch, 1);
        let calls = Arc::new(AtomicU32::new(0));
        let counted = Arc::clone(&calls);
        connection
            .create_scalar_function(
                "chapter_title_words",
                2,
                FunctionFlags::SQLITE_UTF8
                    | FunctionFlags::SQLITE_DETERMINISTIC
                    | FunctionFlags::SQLITE_INNOCUOUS,
                move |context| {
                    counted.fetch_add(1, Ordering::Relaxed);
                    context.get::<String>(0)
                },
            )
            .unwrap();

        let calls_for_each = [
            "UPDATE book SET title = 'Renamed File'",
            "UPDATE book_details SET title = 'The Pale Rope'",
            "UPDATE book SET series_local_id = 2",
            "DELETE FROM book_details",
            "INSERT INTO book_details (book_id, title) SELECT id, 'The Harbour Lantern' FROM book",
            "DELETE FROM book",
        ]
        .map(|sql| {
            assert_eq!(connection.execute(sql, []).unwrap(), 1);
            calls.swap(0, Ordering::Relaxed)
        });

        assert_eq!(calls_for_each, [1, 1, 1, 0, 1, 0]);
    }

    #[test]
    fn removes_a_series_without_rewriting_its_lines_for_each_title() {
        let scratch = ScratchLibrary::new("long-series-removed");
        let connection = long_series(&scratch, 200);
        connection
            .execute_batch(
                "CREATE TEMP TABLE rewritten (place INTEGER);
                CREATE TEMP TRIGGER notes_rewritten_lines
                AFTER UPDATE ON main.series_chapter_title_lines
                BEGIN INSERT INTO rewritten VALUES (new.place); END;",
            )
            .unwrap();

        connection
            .execute("DELETE FROM series WHERE local_id = ?1", [LONG_SERIES])
            .unwrap();

        let counts = [
            "rewritten",
            "book",
            "series_chapter_title_lines",
            "series_chapter_title_fts",
        ]
        .map(|table| -> u32 {
            connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                    row.get(0)
                })
                .unwrap()
        });
        assert_eq!(counts, [0; 4]);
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
