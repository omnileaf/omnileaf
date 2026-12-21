use std::path::Path;

use rusqlite::{Connection, OpenFlags};

use crate::{
    Error,
    adult_content::{AdultTreatment, adult_content},
    migration::{self, MIGRATIONS, Pending},
};

const HAS_ADULT_CONTENT: &str = "SELECT EXISTS (
    SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'adult_content'
)";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LibraryContents {
    pub series: u64,
    pub books: u64,
    pub hides_adult: bool,
}

#[tracing::instrument(skip_all, fields(path = %database.display()))]
pub fn library_contents(database: &Path) -> Result<LibraryContents, Error> {
    let connection = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|source| Error::Open {
            path: database.to_owned(),
            source,
        })?;
    match migration::pending(&connection, database, MIGRATIONS)? {
        Pending::NewDatabase => Err(Error::NotALibrary {
            path: database.to_owned(),
        }),
        Pending::Current | Pending::Upgrade { .. } => {
            let (series, books) = connection.query_row(
                "SELECT (SELECT count(*) FROM series), (SELECT count(*) FROM book)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            Ok(LibraryContents {
                series,
                books,
                hides_adult: hides_adult(&connection)?,
            })
        }
    }
}

fn hides_adult(connection: &Connection) -> Result<bool, Error> {
    let has_choice: bool = connection.query_row(HAS_ADULT_CONTENT, [], |row| row.get(0))?;
    if !has_choice {
        return Ok(false);
    }
    Ok(adult_content(connection)?.is_some_and(|content| content.treatment == AdultTreatment::Hide))
}
