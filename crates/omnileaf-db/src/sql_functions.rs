use rusqlite::Connection;

use crate::{
    catalog::{add_gathered_ids, add_holds_chapter_title},
    chapter_title::add_chapter_title_words,
    letter_case::add_fold_case,
};

/// Adds every function the schema and the queries call, which each connection to a library needs.
pub(crate) fn add_sql_functions(connection: &Connection) -> rusqlite::Result<()> {
    add_fold_case(connection)?;
    add_gathered_ids(connection)?;
    add_chapter_title_words(connection)?;
    add_holds_chapter_title(connection)
}
