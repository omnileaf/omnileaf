use omnileaf_sync_proto::SeriesId;
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    catalog::{SeriesMoves, stored_id::stored_id},
};

const EARLIER_SERIES: &str =
    "SELECT earlier_id FROM series_earlier WHERE series_id = ?1 AND took_over = 1 ORDER BY id";

const REMEMBER: &str = "INSERT INTO series_earlier (series_id, earlier_id, took_over)
    VALUES (?1, ?2, 1)
    ON CONFLICT DO UPDATE SET took_over = 1, id = (SELECT max(id) + 1 FROM series_earlier)
        WHERE took_over = 0";
const REMEMBER_THOSE_BEFORE_IT: &str =
    "INSERT INTO series_earlier (series_id, earlier_id, took_over)
    SELECT ?1, earlier_id, 1 FROM series_earlier
        WHERE series_id = ?2 AND earlier_id != ?1 AND took_over = 1
        ORDER BY id
    ON CONFLICT DO UPDATE SET took_over = 1, id = (SELECT max(id) + 1 FROM series_earlier)
        WHERE took_over = 0";
const REMEMBER_REFUSED: &str = "INSERT INTO series_earlier (series_id, earlier_id, took_over)
    VALUES (?1, ?2, 0)
    ON CONFLICT DO NOTHING";
const REMEMBERED: &str =
    "SELECT took_over FROM series_earlier WHERE series_id = ?1 AND earlier_id = ?2";

/// What a scan decided about a series whose books it filed in another.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Joined {
    /// The other took over from it, so what was set on it belongs to both.
    TookOver,
    /// It was empty and the other had books of its own, so the two have nothing to do with each other.
    Refused,
}

/// The series whose books this one took over, nearest first, each followed by those it had taken over from by then.
#[tracing::instrument(skip_all, fields(%series))]
pub fn earlier_series(connection: &Connection, series: SeriesId) -> Result<Vec<SeriesId>, Error> {
    Ok(connection
        .prepare_cached(EARLIER_SERIES)?
        .query_map([series.as_bytes()], |row| stored_id(row, "earlier_id"))?
        .collect::<rusqlite::Result<_>>()?)
}

/// Remembers what was decided for each move noted now: that the one series took over from the other and from all the other had taken over from, or that it was refused.
#[tracing::instrument(skip_all)]
pub(crate) fn remember_earlier_series(
    connection: &Connection,
    moved_now: &SeriesMoves,
    whole_rescan: &SeriesMoves,
) -> Result<(), Error> {
    let mut remember = connection.prepare_cached(REMEMBER)?;
    let mut remember_those_before_it = connection.prepare_cached(REMEMBER_THOSE_BEFORE_IT)?;
    let mut remember_refused = connection.prepare_cached(REMEMBER_REFUSED)?;
    for (from, to) in moved_now.pairs() {
        let joined = (to.as_bytes(), from.as_bytes());
        match decided(connection, whole_rescan, (from, to))? {
            Some(Joined::TookOver) => {
                remember.execute(joined)?;
                remember_those_before_it.execute(joined)?;
            }
            Some(Joined::Refused) => {
                remember_refused.execute(joined)?;
            }
            None => {}
        }
    }
    Ok(())
}

/// Whether [`remember_earlier_series`] would add nothing for the moves of a whole rescan.
#[tracing::instrument(skip_all)]
pub(crate) fn has_all_remembered(
    connection: &Connection,
    rescanned: &SeriesMoves,
) -> Result<bool, Error> {
    for pair in rescanned.pairs() {
        let is_remembered = match decided(connection, rescanned, pair)? {
            Some(Joined::TookOver) => remembered_join(connection, pair)? == Some(Joined::TookOver),
            Some(Joined::Refused) => remembered_join(connection, pair)?.is_some(),
            None => true,
        };
        if !is_remembered {
            return Ok(false);
        }
    }
    Ok(true)
}

/// What a scan decided when it filed the books of the first series in the second, unless that was before the library kept it.
pub(crate) fn remembered_join(
    connection: &Connection,
    (from, to): (SeriesId, SeriesId),
) -> Result<Option<Joined>, Error> {
    let took_over = connection
        .prepare_cached(REMEMBERED)?
        .query_row((to.as_bytes(), from.as_bytes()), |row| row.get(0))
        .optional()?;
    Ok(took_over.map(|took_over| {
        if took_over {
            Joined::TookOver
        } else {
            Joined::Refused
        }
    }))
}

/// Whether what was set on a series goes along to another, which once refused it only does with books of its own.
pub(crate) fn takes_along(
    connection: &Connection,
    moves: &SeriesMoves,
    (from, to): (SeriesId, SeriesId),
) -> Result<bool, Error> {
    Ok(moves.held_books(from)
        || (moves.takes_along(from, to)
            && remembered_join(connection, (from, to))? != Some(Joined::Refused)))
}

fn decided(
    connection: &Connection,
    moves: &SeriesMoves,
    (from, to): (SeriesId, SeriesId),
) -> Result<Option<Joined>, Error> {
    if moves.is_first_seen(from) {
        return Ok(None);
    }
    if !takes_along(connection, moves, (from, to))? {
        return Ok(Some(Joined::Refused));
    }
    Ok(moves
        .is_whole(connection, from, to)?
        .then_some(Joined::TookOver))
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::SourceId;

    use super::*;
    use crate::{Database, connection::open_writer, scratch::ScratchLibrary};

    fn series(number: u8) -> SeriesId {
        SeriesId::local(&format!("Sample Series {number:02}")).unwrap()
    }

    /// A library of series that hold no books, as those are that took part in a join and were left again.
    fn library(name: &str, numbers: &[u8]) -> (ScratchLibrary, Connection) {
        let scratch = ScratchLibrary::new(name);
        drop(Database::open(&scratch.config).unwrap());
        let connection = open_writer(&scratch.config).unwrap();
        for number in numbers {
            connection
                .execute(
                    "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                     VALUES (?1, ?2, ?3, 'Sample Series', x'', 0)",
                    (
                        series(*number).as_bytes(),
                        SourceId::local().as_bytes(),
                        number,
                    ),
                )
                .unwrap();
        }
        (scratch, connection)
    }

    fn join(connection: &Connection, from: u8, to: u8) {
        let mut moves = SeriesMoves::default();
        moves.note_held_books(series(from), true);
        moves.note(series(from), series(to));
        remember_earlier_series(connection, &moves, &moves).unwrap();
        assert!(has_all_remembered(connection, &moves).unwrap());
    }

    fn refuse(connection: &Connection, from: u8, to: u8) {
        let mut moves = SeriesMoves::default();
        moves.note_held_books(series(to), true);
        moves.note(series(from), series(to));
        remember_earlier_series(connection, &moves, &moves).unwrap();
        assert!(has_all_remembered(connection, &moves).unwrap());
    }

    fn earlier(connection: &Connection, number: u8) -> Vec<SeriesId> {
        earlier_series(connection, series(number)).unwrap()
    }

    fn forget(connection: &Connection, number: u8) {
        connection
            .execute(
                "DELETE FROM series WHERE id = ?1",
                [series(number).as_bytes()],
            )
            .unwrap();
    }

    fn remembered(connection: &Connection) -> usize {
        connection
            .query_row("SELECT count(*) FROM series_earlier", [], |row| row.get(0))
            .unwrap()
    }

    #[test]
    fn names_every_series_of_a_chain_nearest_first() {
        let (_scratch, connection) = library("earlier-chain", &[1, 2, 3, 4]);

        join(&connection, 1, 2);
        join(&connection, 2, 3);
        join(&connection, 3, 4);

        assert_eq!(earlier(&connection, 4), [series(3), series(2), series(1)]);
        assert_eq!(earlier(&connection, 3), [series(2), series(1)]);
        assert_eq!(earlier(&connection, 1), []);
    }

    #[test]
    fn names_two_joined_series_in_the_order_they_joined() {
        let (_scratch, connection) = library("earlier-two", &[1, 2, 3]);

        join(&connection, 3, 1);
        join(&connection, 2, 1);
        join(&connection, 3, 1);

        assert_eq!(earlier(&connection, 1), [series(3), series(2)]);
    }

    #[test]
    fn names_no_series_as_its_own_earlier_one_however_often_a_join_is_undone() {
        let (_scratch, connection) = library("earlier-undone", &[1, 2]);

        for _ in 0..3 {
            join(&connection, 1, 2);
            join(&connection, 2, 1);
        }

        assert_eq!(earlier(&connection, 1), [series(2)]);
        assert_eq!(earlier(&connection, 2), [series(1)]);
        assert_eq!(remembered(&connection), 2);
    }

    #[test]
    fn names_no_series_that_was_refused() {
        let (_scratch, connection) = library("earlier-refused", &[1, 2, 3]);

        refuse(&connection, 1, 2);
        join(&connection, 2, 3);

        assert_eq!(earlier(&connection, 2), []);
        assert_eq!(earlier(&connection, 3), [series(2)]);
    }

    #[test]
    fn names_a_series_refused_at_first_after_those_that_joined_before_it_did() {
        let (_scratch, connection) = library("earlier-refused-first", &[1, 2, 3, 4]);
        refuse(&connection, 1, 4);
        refuse(&connection, 2, 4);
        join(&connection, 1, 2);
        join(&connection, 3, 4);

        join(&connection, 2, 4);

        assert_eq!(earlier(&connection, 4), [series(3), series(2), series(1)]);
    }

    #[test]
    fn remembers_a_join_still_when_the_same_series_is_refused_later() {
        let (_scratch, connection) = library("earlier-refused-later", &[1, 2]);
        join(&connection, 1, 2);

        refuse(&connection, 1, 2);

        assert_eq!(earlier(&connection, 2), [series(1)]);
    }

    #[test]
    fn forgets_a_join_once_neither_series_exists() {
        let (_scratch, connection) = library("earlier-forgotten", &[1, 2, 3]);
        join(&connection, 1, 2);
        join(&connection, 2, 3);

        forget(&connection, 1);
        forget(&connection, 2);
        assert_eq!(earlier(&connection, 3), [series(2), series(1)]);
        assert_eq!(remembered(&connection), 2);

        forget(&connection, 3);
        assert_eq!(remembered(&connection), 0);
    }

    #[test]
    fn finds_the_earlier_series_of_a_series_by_its_id() {
        let scratch = ScratchLibrary::new("earlier-plan");

        assert_eq!(
            scratch.query_plan(EARLIER_SERIES),
            [
                "SEARCH series_earlier USING INDEX sqlite_autoindex_series_earlier_1 (series_id=?)",
                "USE TEMP B-TREE FOR ORDER BY",
            ]
        );
    }
}
