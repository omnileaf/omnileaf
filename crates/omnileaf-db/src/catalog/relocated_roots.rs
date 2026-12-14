use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::PathBuf,
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{Connection, OptionalExtension, Transaction, types::ValueRef};

use crate::{
    Error,
    catalog::{
        native_path,
        root::{RootId, RootLocator, relocate_root, stored_location},
        stored_id::stored_id,
    },
};

pub enum RootChoice {
    Same,
    Substituted,
    AlreadyLinked,
}

#[tracing::instrument(skip_all, fields(%id))]
pub fn choose_root_again(
    transaction: &Transaction<'_>,
    id: RootId,
    locator: RootLocator,
) -> Result<RootChoice, Error> {
    let location = stored_location(&locator).location;
    let substituted: Option<bool> = transaction
        .prepare("SELECT location IS NOT ?2 FROM library_root WHERE id = ?1")?
        .query_row((id.0, location), |row| row.get(0))
        .optional()?;
    let stayed = !relocate_roots(transaction, &[(id, locator)])?.is_empty();
    if stayed {
        return Ok(RootChoice::AlreadyLinked);
    }
    if substituted == Some(true) {
        snapshot_replacement_files(transaction, id)?;
        transaction
            .prepare("UPDATE book_file SET rename_eligible = 0 WHERE root_id = ?1 AND rename_eligible = 1")?
            .execute([id.0])?;
        transaction
            .prepare("UPDATE library_root SET was_replaced = 1 WHERE id = ?1")?
            .execute([id.0])?;
        transaction
            .prepare("UPDATE series_folder SET replacement_pending = 1 WHERE root_id = ?1")?
            .execute([id.0])?;
        transaction
            .prepare("UPDATE root_replacement_series SET replacement_id = NULL WHERE root_id = ?1")?
            .execute([id.0])?;
        transaction
            .prepare(
                "INSERT OR IGNORE INTO root_replacement_series (root_id, former_id)
                 SELECT ?1, series.id FROM series_folder
                 JOIN series ON series.local_id = series_folder.series_local_id
                 WHERE series_folder.root_id = ?1
                 UNION
                 SELECT ?1, series.id FROM series_emptied_place
                 JOIN series ON series.local_id = series_emptied_place.series_local_id
                 WHERE series_emptied_place.root_id = ?1",
            )?
            .execute([id.0])?;
        return Ok(RootChoice::Substituted);
    }
    Ok(RootChoice::Same)
}

fn snapshot_replacement_files(transaction: &Transaction<'_>, root: RootId) -> Result<(), Error> {
    transaction.prepare(
        "DELETE FROM root_replacement_file AS old WHERE root_id = ?1
         AND NOT EXISTS (
             SELECT 1 FROM series_folder AS folder JOIN series ON series.local_id = folder.series_local_id
             WHERE folder.root_id = ?1 AND folder.replacement_pending = 1 AND series.id = old.series_id
         )",
    )?.execute([root.0])?;
    transaction
        .prepare(
            "INSERT OR IGNORE INTO root_replacement_file (root_id, series_id, location, book_id)
         SELECT file.root_id, series.id, file.location, file.book_id
         FROM book_file AS file JOIN book ON book.id = file.book_id
         JOIN series ON series.local_id = book.series_local_id
         WHERE file.root_id = ?1 AND file.rename_eligible = 1",
        )?
        .execute([root.0])?;
    Ok(())
}

pub fn root_was_replaced(connection: &Connection, root: RootId) -> Result<bool, Error> {
    Ok(connection
        .prepare_cached(
            "SELECT was_replaced OR EXISTS (SELECT 1 FROM root_replacement_series WHERE root_id = ?1)
             FROM library_root WHERE id = ?1",
        )?
        .query_row([root.0], |row| row.get(0))?)
}

pub struct PriorReplacementFile {
    pub series: SeriesId,
    pub location: PathBuf,
    pub book: BookId,
}

pub fn prior_replacement_files(
    connection: &Connection,
    root: RootId,
) -> Result<Vec<PriorReplacementFile>, Error> {
    Ok(connection
        .prepare_cached(
            "SELECT series_id, location, book_id FROM root_replacement_file WHERE root_id = ?1",
        )?
        .query_map([root.0], |row| {
            Ok(PriorReplacementFile {
                series: stored_id(row, "series_id")?,
                location: native_path::stored_native_path(row, 1)?,
                book: stored_id(row, "book_id")?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

pub fn has_protected_named_series(connection: &Connection, root: RootId) -> Result<bool, Error> {
    Ok(connection.prepare_cached(
        "SELECT EXISTS (
            SELECT 1 FROM root_replacement_series AS guarded JOIN series ON series.id = guarded.former_id
            WHERE guarded.root_id = ?1 AND instr(series.natural_key, char(10)) > 0
        )",
    )?.query_row([root.0], |row| row.get(0))?)
}

pub fn protected_series(
    connection: &Connection,
    root: RootId,
) -> Result<BTreeMap<SeriesId, Option<SeriesId>>, Error> {
    Ok(connection
        .prepare_cached(
            "SELECT former_id, replacement_id FROM root_replacement_series WHERE root_id = ?1",
        )?
        .query_map([root.0], |row| {
            let former = stored_id(row, "former_id")?;
            let replacement = match row.get_ref("replacement_id")? {
                ValueRef::Null => None,
                _ => Some(stored_id(row, "replacement_id")?),
            };
            Ok((former, replacement))
        })?
        .collect::<Result<_, _>>()?)
}

pub fn remember_replacement_series(
    transaction: &Transaction<'_>,
    root: RootId,
    bindings: &[(SeriesId, SeriesId)],
) -> Result<(), Error> {
    if bindings.is_empty() {
        return Ok(());
    }
    let mut statement = transaction.prepare_cached(
        "UPDATE root_replacement_series SET replacement_id = ?3
         WHERE root_id = ?1 AND former_id = ?2 AND replacement_id IS NULL",
    )?;
    for (former, replacement) in bindings {
        statement.execute((root.0, former.as_bytes(), replacement.as_bytes()))?;
    }
    Ok(())
}

#[tracing::instrument(skip_all, fields(roots = moves.len()))]
pub fn relocate_roots(
    transaction: &Transaction<'_>,
    moves: &[(RootId, RootLocator)],
) -> Result<Vec<RootId>, Error> {
    let held = places_held(transaction)?;
    let in_library: HashSet<RootId> = held.values().copied().collect();
    let mut moving = BTreeMap::new();
    for (id, locator) in moves {
        let place = stored_location(locator).location;
        match held.get(&place) {
            Some(holder) if holder == id => take_bookmark(transaction, *id, locator)?,
            _ if !in_library.contains(id) => {}
            _ => {
                moving.insert(*id, (place, locator));
            }
        }
    }
    let mut staying = Vec::new();
    loop {
        let stuck: Vec<RootId> = moving
            .iter()
            .filter(|(id, (place, _))| is_stuck(**id, place, &held, &moving))
            .map(|(id, _)| *id)
            .collect();
        if stuck.is_empty() {
            break;
        }
        for id in stuck {
            if let Some((_, locator)) = moving.remove(&id) {
                take_bookmark(transaction, id, locator)?;
                staying.push(id);
            }
        }
    }
    for id in moving.keys() {
        park(transaction, *id)?;
    }
    for (id, (_, locator)) in &moving {
        relocate_root(transaction, *id, locator)?;
    }
    Ok(staying)
}

fn places_held(transaction: &Transaction<'_>) -> Result<HashMap<Vec<u8>, RootId>, Error> {
    let mut statement = transaction.prepare("SELECT location, id FROM library_root")?;
    let held = statement
        .query_map([], |row| Ok((row.get(0)?, RootId(row.get(1)?))))?
        .collect::<Result<_, _>>()?;
    Ok(held)
}

fn is_stuck(
    id: RootId,
    place: &[u8],
    held: &HashMap<Vec<u8>, RootId>,
    moving: &BTreeMap<RootId, (Vec<u8>, &RootLocator)>,
) -> bool {
    let held_by_one_staying = held
        .get(place)
        .is_some_and(|holder| *holder != id && !moving.contains_key(holder));
    let wanted_by_one_before = moving
        .range(..id)
        .any(|(_, (other, _))| other.as_slice() == place);
    held_by_one_staying || wanted_by_one_before
}

fn park(transaction: &Transaction<'_>, id: RootId) -> Result<(), Error> {
    let parked = format!("\0moving library folder {id}").into_bytes();
    transaction
        .prepare("UPDATE library_root SET location = ?2 WHERE id = ?1")?
        .execute((id.0, parked))?;
    Ok(())
}

fn take_bookmark(
    transaction: &Transaction<'_>,
    id: RootId,
    locator: &RootLocator,
) -> Result<(), Error> {
    let stored = stored_location(locator);
    transaction
        .prepare("UPDATE library_root SET locator_kind = ?2, bookmark = ?3 WHERE id = ?1")?
        .execute((id.0, stored.kind, stored.bookmark))?;
    Ok(())
}
