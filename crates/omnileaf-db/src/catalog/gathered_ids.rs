use omnileaf_sync_proto::SeriesId;
use rusqlite::{
    Connection,
    functions::{Aggregate, Context, FunctionFlags},
    types::FromSqlError,
};

use crate::catalog::stored_id::malformed_id;

const GATHERED_IDS_ARGUMENTS: i32 = 1;
const ID_BYTES: usize = 16;

struct GatherIds;

impl Aggregate<Vec<u8>, Vec<u8>> for GatherIds {
    fn init(&self, _context: &mut Context<'_>) -> rusqlite::Result<Vec<u8>> {
        Ok(Vec::new())
    }

    fn step(&self, context: &mut Context<'_>, gathered: &mut Vec<u8>) -> rusqlite::Result<()> {
        let id = context.get_raw(0).as_blob()?;
        if id.len() != ID_BYTES {
            return Err(FromSqlError::InvalidBlobSize {
                expected_size: ID_BYTES,
                blob_size: id.len(),
            }
            .into());
        }
        gathered.extend_from_slice(id);
        Ok(())
    }

    fn finalize(
        &self,
        _context: &mut Context<'_>,
        gathered: Option<Vec<u8>>,
    ) -> rusqlite::Result<Vec<u8>> {
        Ok(gathered.unwrap_or_default())
    }
}

/// Lets SQL call `gathered_ids(id)`, which answers with every id in one blob, since handing thousands over a row at a time takes longer than finding them.
pub(crate) fn add_gathered_ids(connection: &Connection) -> rusqlite::Result<()> {
    connection.create_aggregate_function(
        "gathered_ids",
        GATHERED_IDS_ARGUMENTS,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        GatherIds,
    )
}

pub(crate) fn series_ids_in(gathered: &[u8]) -> rusqlite::Result<Vec<SeriesId>> {
    let mut ids = Vec::with_capacity(gathered.len().div_ceil(ID_BYTES));
    for id in gathered.chunks(ID_BYTES) {
        ids.push(SeriesId::try_from(id).map_err(|error| malformed_id(0, error))?);
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gathered(rows: &str) -> rusqlite::Result<Vec<SeriesId>> {
        let connection = Connection::open_in_memory().unwrap();
        add_gathered_ids(&connection).unwrap();
        connection.query_row(
            &format!("SELECT gathered_ids(column1) FROM (VALUES {rows}) WHERE column1 IS NOT NULL"),
            [],
            |row| series_ids_in(row.get_ref(0)?.as_blob()?),
        )
    }

    fn literal(id: SeriesId) -> String {
        use std::fmt::Write as _;

        let hex = id.as_bytes().iter().fold(String::new(), |mut hex, byte| {
            write!(hex, "{byte:02x}").unwrap();
            hex
        });
        format!("(x'{hex}')")
    }

    #[test]
    fn gathers_each_id_in_the_order_read() {
        let ids =
            ["Sample Series 02", "Sample Series 01"].map(|name| SeriesId::local(name).unwrap());

        let read = gathered(&ids.map(literal).join(", ")).unwrap();

        assert_eq!(read, ids);
    }

    #[test]
    fn gathers_nothing_from_no_rows() {
        assert_eq!(gathered("(NULL)").unwrap(), []);
    }

    #[test]
    fn refuses_a_value_that_is_no_id() {
        gathered("(x'0102')").unwrap_err();
    }
}
