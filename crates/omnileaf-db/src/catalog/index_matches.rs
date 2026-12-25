use std::collections::BTreeSet;

use rusqlite::{Connection, named_params};

use crate::Error;

/// How many matches elsewhere are read past before the index is asked for the next wanted place, about as many as can be read in the time one more question takes.
const PASSED_BEFORE_A_JUMP: usize = 256;

/// The rows of a full-text index that match the phrases in one of the wanted places, a place being a row's number without its lowest `bits_within_a_place`; read forwards once with a jump over each long gap, since a lookup bounded to one place still reads on to the next match in the library.
pub(super) fn matches_in_places(
    connection: &Connection,
    matches_from: &str,
    phrases: &str,
    wanted: &BTreeSet<i64>,
    bits_within_a_place: u32,
) -> Result<Vec<i64>, Error> {
    let mut statement = connection.prepare_cached(matches_from)?;
    let mut matches = Vec::new();
    let mut jump_to = wanted.first().copied();
    while let Some(place) = jump_to.take() {
        let mut rows = statement.query(named_params! {
            ":phrases": phrases,
            ":from": place << bits_within_a_place,
        })?;
        let mut passed = 0;
        while let Some(row) = rows.next()? {
            let id: i64 = row.get(0)?;
            let place = id >> bits_within_a_place;
            if wanted.contains(&place) {
                matches.push(id);
                passed = 0;
                continue;
            }
            passed += 1;
            let next = wanted.range(place..).next().copied();
            if next.is_none() || passed == PASSED_BEFORE_A_JUMP {
                jump_to = next;
                break;
            }
        }
    }
    Ok(matches)
}

/// The same matches where reading every match from the first wanted place to the last takes at most `most` of them, and nothing for phrases more common than that.
pub(super) fn matches_in_places_if_few(
    connection: &Connection,
    matches_from: &str,
    phrases: &str,
    wanted: &BTreeSet<i64>,
    bits_within_a_place: u32,
    most: usize,
) -> Result<Option<Vec<i64>>, Error> {
    let (Some(first), Some(last)) = (wanted.first(), wanted.last()) else {
        return Ok(Some(Vec::new()));
    };
    let mut statement = connection.prepare_cached(matches_from)?;
    let mut rows = statement.query(named_params! {
        ":phrases": phrases,
        ":from": first << bits_within_a_place,
    })?;
    let mut matches = Vec::new();
    for _ in 0..=most {
        let Some(row) = rows.next()? else {
            return Ok(Some(matches));
        };
        let id: i64 = row.get(0)?;
        let place = id >> bits_within_a_place;
        if place > *last {
            return Ok(Some(matches));
        }
        if wanted.contains(&place) {
            matches.push(id);
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MATCHES_FROM: &str = "SELECT rowid FROM words
        WHERE words MATCH :phrases AND rowid >= :from ORDER BY rowid";
    const ROWS: i64 = 4_000;
    const BITS_WITHIN_A_PLACE: u32 = 2;

    fn index_matching_every(nth: i64) -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch("CREATE VIRTUAL TABLE words USING fts5 (word, tokenize = 'trigram')")
            .unwrap();
        for row in 0..ROWS {
            let word = if row % nth == 0 { "lantern" } else { "harbour" };
            connection
                .execute(
                    "INSERT INTO words (rowid, word) VALUES (?1, ?2)",
                    (row, word),
                )
                .unwrap();
        }
        connection
    }

    fn found(connection: &Connection, wanted: &[i64]) -> Vec<i64> {
        matches_in_places(
            connection,
            MATCHES_FROM,
            "\"lantern\"",
            &wanted.iter().copied().collect(),
            BITS_WITHIN_A_PLACE,
        )
        .unwrap()
    }

    #[test]
    fn finds_every_match_in_the_wanted_places_and_none_between_them() {
        let connection = index_matching_every(1);

        assert_eq!(
            found(&connection, &[1, 2, 50, 999]),
            [
                4, 5, 6, 7, 8, 9, 10, 11, 200, 201, 202, 203, 3_996, 3_997, 3_998, 3_999
            ]
        );
    }

    #[test]
    fn finds_the_matches_however_far_apart_the_wanted_places_and_the_matches_are() {
        for nth in [1, 3, 7, 900] {
            let connection = index_matching_every(nth);
            for apart in [1, 2, 20, 70, 400] {
                let wanted: Vec<i64> = (0..1_200)
                    .filter(|place| place % apart == 1 % apart)
                    .collect();
                let expected: Vec<i64> = (0..ROWS)
                    .filter(|row| row % nth == 0 && wanted.contains(&(row >> BITS_WITHIN_A_PLACE)))
                    .collect();

                assert_eq!(found(&connection, &wanted), expected, "{nth} {apart}");
            }
        }
    }

    #[test]
    fn finds_nothing_in_no_places() {
        assert_eq!(found(&index_matching_every(1), &[]), Vec::<i64>::new());
    }

    #[test]
    fn gives_up_on_phrases_with_more_matches_between_the_wanted_places_than_it_may_read() {
        let connection = index_matching_every(1);
        let few = |wanted: &[i64], most| {
            matches_in_places_if_few(
                &connection,
                MATCHES_FROM,
                "\"lantern\"",
                &wanted.iter().copied().collect(),
                BITS_WITHIN_A_PLACE,
                most,
            )
            .unwrap()
        };

        assert_eq!(
            [
                few(&[1, 3], 12),
                few(&[1, 3], 11),
                few(&[999], 4),
                few(&[], 0)
            ],
            [
                Some(vec![4, 5, 6, 7, 12, 13, 14, 15]),
                None,
                Some(vec![3_996, 3_997, 3_998, 3_999]),
                Some(Vec::new()),
            ]
        );
    }
}
