use std::collections::HashMap;

use rusqlite::{Connection, Transaction, types::Type};

use crate::Error;

const SAVED: &str = "SELECT name, size_bytes FROM saved_panel";
const NOTE: &str = "INSERT INTO saved_panel (place, name, size_bytes) VALUES (?1, ?2, ?3)
    ON CONFLICT (place) DO UPDATE SET name = excluded.name, size_bytes = excluded.size_bytes";

/// A picture the reader saved from a page, as the file system or documents provider named it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SavedPanel {
    /// The file's path or its provider's name for it, kept only as a hash so the record does not tell where it is.
    pub place: String,
    pub name: String,
    pub size_bytes: u64,
}

/// The names and sizes of every panel saved on this device.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SavedPanels(HashMap<String, Vec<u64>>);

impl SavedPanels {
    #[must_use]
    pub fn hold(&self, name: &str, size_bytes: u64) -> bool {
        self.0
            .get(name)
            .is_some_and(|sizes| sizes.contains(&size_bytes))
    }
}

/// Reads which pictures were saved from pages.
///
/// # Errors
///
/// Fails when the record cannot be read.
pub fn saved_panels(connection: &Connection) -> Result<SavedPanels, Error> {
    let mut saved = HashMap::<String, Vec<u64>>::new();
    let mut statement = connection.prepare_cached(SAVED)?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let size: i64 = row.get(1)?;
        let size = u64::try_from(size).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(1, Type::Integer, error.into())
        })?;
        saved.entry(row.get(0)?).or_default().push(size);
    }
    Ok(SavedPanels(saved))
}

/// Remembers a saved picture in place of the one its file held before.
///
/// # Errors
///
/// Fails when the record cannot be written.
pub fn note_saved_panel(transaction: &Transaction<'_>, panel: &SavedPanel) -> Result<(), Error> {
    let size = i64::try_from(panel.size_bytes)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(error.into()))?;
    transaction.prepare_cached(NOTE)?.execute((
        blake3::hash(panel.place.as_bytes()).as_bytes(),
        &panel.name,
        size,
    ))?;
    Ok(())
}
