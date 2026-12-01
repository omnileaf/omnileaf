use rusqlite::{Connection, Transaction};

use crate::{
    Error,
    catalog::volumes_read::{
        book_holds_volumes, first_volume_held, last_volume_held, volumes_covered,
    },
};

const VOLUMES_HELD_BY_PENDING_SERIES: &str = concat!(
    "SELECT series_volumes_pending.series_local_id AS series, ",
    first_volume_held!(),
    " AS first, ",
    last_volume_held!(),
    " AS last
    FROM series_volumes_pending
    LEFT JOIN book ON book.series_local_id = series_volumes_pending.series_local_id
        AND ",
    book_holds_volumes!(),
    " ORDER BY series_volumes_pending.series_local_id"
);
const SET_VOLUME_COUNT: &str =
    "UPDATE series SET volume_count = ?2 WHERE local_id = ?1 AND volume_count IS NOT ?2";
const CLEAR_PENDING: &str = "DELETE FROM series_volumes_pending";

struct PendingSeries {
    local_id: i64,
    spans: Vec<(u32, u32)>,
}

#[tracing::instrument(skip_all)]
pub(crate) fn settle_volume_counts(connection: &Transaction<'_>) -> Result<(), Error> {
    let pending = pending_series(connection)?;
    if pending.is_empty() {
        return Ok(());
    }
    let mut set = connection.prepare_cached(SET_VOLUME_COUNT)?;
    for series in pending {
        set.execute((series.local_id, volumes_covered(series.spans)))?;
    }
    connection.prepare_cached(CLEAR_PENDING)?.execute([])?;
    Ok(())
}

fn pending_series(connection: &Connection) -> Result<Vec<PendingSeries>, Error> {
    let mut statement = connection.prepare_cached(VOLUMES_HELD_BY_PENDING_SERIES)?;
    let mut rows = statement.query([])?;
    let mut pending: Vec<PendingSeries> = Vec::new();
    while let Some(row) = rows.next()? {
        let local_id: i64 = row.get("series")?;
        if pending.last().is_none_or(|last| last.local_id != local_id) {
            pending.push(PendingSeries {
                local_id,
                spans: Vec::new(),
            });
        }
        let first: Option<u32> = row.get("first")?;
        let last: Option<u32> = row.get("last")?;
        if let (Some(series), Some(first), Some(last)) = (pending.last_mut(), first, last) {
            series.spans.push((first, last));
        }
    }
    Ok(pending)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_the_volumes_of_the_pending_series_by_their_keys_without_sorting() {
        let scratch = ScratchLibrary::new("volumes-of-pending-series-plan");

        let plan = scratch.query_plan(VOLUMES_HELD_BY_PENDING_SERIES);

        assert_eq!(
            plan,
            [
                "SCAN series_volumes_pending",
                "SEARCH book USING INDEX book_by_series_and_added (series_local_id=?) LEFT-JOIN",
            ]
        );
    }

    #[test]
    fn sets_the_volume_count_of_a_series_by_its_key() {
        let scratch = ScratchLibrary::new("set-volume-count-plan");

        let plan = scratch.query_plan(SET_VOLUME_COUNT);

        assert_eq!(plan, ["SEARCH series USING INTEGER PRIMARY KEY (rowid=?)"]);
    }
}
