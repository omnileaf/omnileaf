use rusqlite::Connection;

use crate::{
    catalog::add_gathered_ids, chapter_title::add_says_more_than_a_number,
    letter_case::add_fold_case,
};

/// Adds every function the schema and the queries call, which each connection to a library needs.
pub(crate) fn add_sql_functions(connection: &Connection) -> rusqlite::Result<()> {
    add_fold_case(connection)?;
    add_gathered_ids(connection)?;
    add_says_more_than_a_number(connection)
}
