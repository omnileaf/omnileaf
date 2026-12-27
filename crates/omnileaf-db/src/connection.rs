use std::time::Duration;

use rusqlite::{Connection, OpenFlags};

use crate::{Config, Error, catalog::keep_search_matches, sql_functions::add_sql_functions};

const BUSY_TIMEOUT: Duration = Duration::from_secs(5);
const WRITER_STATEMENTS_KEPT: usize = 64;
const WRITE_AHEAD_LOG: &str = "wal";

pub(crate) fn open_writer(config: &Config) -> Result<Connection, Error> {
    let connection = open(config, OpenFlags::default())?;
    let mode = configure_writing(&connection).map_err(|source| open_failed(config, source))?;
    if !mode.eq_ignore_ascii_case(WRITE_AHEAD_LOG) {
        return Err(Error::NoWriteAheadLog {
            path: config.path.clone(),
            mode,
        });
    }
    connection.set_prepared_statement_cache_capacity(WRITER_STATEMENTS_KEPT);
    Ok(connection)
}

pub(crate) fn open_reader(config: &Config) -> Result<Connection, Error> {
    let connection = open(
        config,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    keep_search_matches(&connection).map_err(|source| open_failed(config, source))?;
    Ok(connection)
}

fn open(config: &Config, flags: OpenFlags) -> Result<Connection, Error> {
    Connection::open_with_flags(&config.path, flags)
        .and_then(|connection| {
            configure(&connection, config)?;
            Ok(connection)
        })
        .map_err(|source| open_failed(config, source))
}

fn configure(connection: &Connection, config: &Config) -> rusqlite::Result<()> {
    connection.busy_timeout(BUSY_TIMEOUT)?;
    add_sql_functions(connection)?;
    connection.pragma_update(None, "foreign_keys", true)?;
    connection.pragma_update(None, "mmap_size", i64::from(config.mmap_size_bytes))
}

/// SQLite keeps its old journal mode where the file system can't hold a write-ahead log, so this returns the mode it settled on.
fn configure_writing(connection: &Connection) -> rusqlite::Result<String> {
    connection.pragma_update(None, "synchronous", "NORMAL")?;
    connection.pragma_update_and_check(None, "journal_mode", WRITE_AHEAD_LOG, |row| row.get(0))
}

fn open_failed(config: &Config, source: rusqlite::Error) -> Error {
    Error::Open {
        path: config.path.clone(),
        source,
    }
}

#[cfg(test)]
mod tests {
    use rusqlite::ErrorCode;

    use super::*;
    use crate::scratch::ScratchLibrary;

    /// SQLite writes at most 131,071 bytes to a file at once on Unix, so a statement journal kept in memory for longer than that fails when it moves to a file.
    const NOTES_PAST_THE_JOURNAL_KEPT_IN_MEMORY: u32 = 2_000;

    #[test]
    fn undoes_a_statement_that_changed_more_than_the_journal_kept_in_memory() {
        let scratch = ScratchLibrary::new("undo-a-large-statement");
        let mut connection = open_writer(&scratch.config).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE note (
                    id INTEGER PRIMARY KEY, body TEXT NOT NULL, place INTEGER CHECK (place < 2000)
                )",
            )
            .unwrap();
        let transaction = connection.transaction().unwrap();
        transaction
            .execute(
                "WITH RECURSIVE number (id) AS (
                    SELECT 1 UNION ALL SELECT id + 1 FROM number WHERE id < ?1
                )
                INSERT INTO note (id, body) SELECT id, printf('%01000d', id) FROM number",
                [NOTES_PAST_THE_JOURNAL_KEPT_IN_MEMORY],
            )
            .unwrap();

        let refused = transaction
            .execute("UPDATE note SET place = id", [])
            .unwrap_err();

        assert_eq!(
            refused.sqlite_error_code(),
            Some(ErrorCode::ConstraintViolation)
        );
        let placed: u32 = transaction
            .query_row("SELECT count(place) FROM note", [], |row| row.get(0))
            .unwrap();
        assert_eq!(placed, 0);
    }
}
