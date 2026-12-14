use std::{
    collections::{BTreeMap, BTreeSet, btree_map::Entry},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{OptionalExtension, Transaction};

use crate::{
    Error,
    catalog::{
        RootId, ScannedBook,
        folder_joins::FolderJoins,
        native_path,
        series::{SeriesAdder, SeriesKey},
        series_of_book,
        stored_id::stored_id,
    },
    title_key::TitleCollation,
};

const SOLE_FOLDER: &str = "SELECT folder.location FROM series_folder AS folder
    JOIN series ON series.local_id = folder.series_local_id
    WHERE series.id = ?1 AND folder.root_id = ?2
        AND series.title_source IN ('folder_name', 'file_name')
        AND NOT EXISTS (
            SELECT 1 FROM series_folder AS other
            WHERE other.series_local_id = folder.series_local_id
                AND (other.root_id, other.location) IS NOT (folder.root_id, folder.location)
        )";
const FORGET_FOLDER: &str = "DELETE FROM series_folder WHERE root_id = ?1 AND location = ?2";
const SOURCE_MEMBERSHIP: &str = "SELECT book.id, book_file.root_id, book_file.location,
        book_file.rename_eligible, book.fp_kind IS 'dir1' AS is_image_folder
    FROM book LEFT JOIN book_file ON book_file.book_id = book.id
    WHERE book.series_local_id = (SELECT local_id FROM series WHERE id = ?1)";
const SOURCE_LOCATION_COLUMN: usize = 2;

pub struct SeriesFolderScan {
    pub root: RootId,
    pub book_counts: BTreeMap<PathBuf, usize>,
    pub folders: BTreeSet<PathBuf>,
    pub unreadable_folders: Vec<PathBuf>,
    pub folder_ids: BTreeSet<SeriesId>,
}

#[derive(Default)]
struct Destination<'a> {
    books: Vec<(&'a ScannedBook, BookId)>,
}

struct PriorFolder {
    location: PathBuf,
    books: BTreeSet<BookId>,
    files: Vec<PathBuf>,
}

#[tracing::instrument(skip_all, fields(root = %scan.root))]
pub fn follow_renamed_series<'a>(
    transaction: &Transaction<'_>,
    scan: &SeriesFolderScan,
    read: impl Iterator<Item = &'a ScannedBook>,
    gone: &[PathBuf],
) -> Result<Vec<PathBuf>, Error> {
    let mut destinations: BTreeMap<&Path, Destination<'_>> = BTreeMap::new();
    let mut copies = BTreeMap::<BookId, usize>::new();
    for book in read {
        let id = BookId::local(&book.fingerprint);
        let count = copies.entry(id).or_default();
        *count = count.saturating_add(1);
        if let SeriesKey::Folder { location, .. } = &book.series.key {
            destinations
                .entry(location)
                .or_default()
                .books
                .push((book, id));
        }
    }
    let mut keys = BTreeMap::<&str, usize>::new();
    for destination in destinations.values() {
        if let Some((sample, _)) = destination.books.first() {
            let count = keys.entry(&sample.series.natural_key).or_default();
            *count = count.saturating_add(1);
        }
    }

    let gone: BTreeSet<&Path> = gone.iter().map(PathBuf::as_path).collect();
    let collation = TitleCollation::stored(transaction)?;
    let series = SeriesAdder::new(transaction)?;
    let mut folders = FolderJoins::new(transaction)?;
    let mut moved_files = Vec::new();
    let mut prior_folders = BTreeMap::new();
    for (location, destination) in &destinations {
        let Some((sample, first)) = destination.books.first() else {
            continue;
        };
        if keys.get(sample.series.natural_key.as_str()) != Some(&1)
            || folders.series_at(scan.root, location)?.is_some()
            || !destination.is_complete(scan, location, &copies)
        {
            continue;
        }
        let Some(id) = series_of_book(transaction, *first)? else {
            continue;
        };
        let prior = match prior_folders.entry(id) {
            Entry::Occupied(known) => known.into_mut(),
            Entry::Vacant(new) => new.insert(scan.source_membership(transaction, id, &gone)?),
        };
        let Some(previous) = prior
            .as_ref()
            .filter(|previous| destination.matches(previous))
        else {
            continue;
        };
        series.retitle_moved_folder(id, &sample.series, &collation)?;
        transaction
            .prepare_cached(FORGET_FOLDER)?
            .execute((scan.root.0, native_path::to_bytes(&previous.location)))?;
        let year = sample.series.year().map(|sourced| sourced.value);
        folders.add_at(scan.root, location, id, year, &collation)?;
        moved_files.extend(previous.files.iter().cloned());
    }
    Ok(moved_files)
}

impl SeriesFolderScan {
    #[tracing::instrument(skip_all, fields(root = %self.root))]
    pub fn protect_missing_folder_ids(&self, transaction: &Transaction<'_>) -> Result<(), Error> {
        let series = SeriesAdder::new(transaction)?;
        for &id in &self.folder_ids {
            if self.previous_folder(transaction, id)?.is_some() {
                series.detach_missing_folder_key(id)?;
            }
        }
        Ok(())
    }

    fn previous_folder(
        &self,
        transaction: &Transaction<'_>,
        series: SeriesId,
    ) -> Result<Option<PathBuf>, Error> {
        let previous = transaction
            .prepare_cached(SOLE_FOLDER)?
            .query_row((series.as_bytes(), self.root.0), |row| {
                native_path::stored_native_path(row, 0)
            })
            .optional()?;
        Ok(previous.filter(|path| !self.folders.contains(path) && self.can_read(path)))
    }

    fn source_membership(
        &self,
        transaction: &Transaction<'_>,
        id: SeriesId,
        gone: &BTreeSet<&Path>,
    ) -> Result<Option<PriorFolder>, Error> {
        let Some(location) = self.previous_folder(transaction, id)? else {
            return Ok(None);
        };
        let mut statement = transaction.prepare_cached(SOURCE_MEMBERSHIP)?;
        let mut rows = statement.query([id.as_bytes()])?;
        let mut books = BTreeSet::new();
        let mut files = Vec::new();
        while let Some(row) = rows.next()? {
            let root: Option<i64> = row.get("root_id")?;
            let eligible: Option<bool> = row.get("rename_eligible")?;
            if root != Some(self.root.0) || eligible != Some(true) {
                return Ok(None);
            }
            let file = native_path::stored_native_path(row, SOURCE_LOCATION_COLUMN)?;
            let is_image_folder: bool = row.get("is_image_folder")?;
            if !file.starts_with(&location)
                || !gone.contains(file.as_path())
                || (file == location && !is_image_folder)
            {
                return Ok(None);
            }
            if !books.insert(stored_id(row, "id")?) {
                return Ok(None);
            }
            files.push(file);
        }
        Ok(Some(PriorFolder {
            location,
            books,
            files,
        }))
    }

    fn can_read(&self, location: &Path) -> bool {
        !self
            .unreadable_folders
            .iter()
            .any(|unreadable| location.starts_with(unreadable) || unreadable.starts_with(location))
    }
}

impl Destination<'_> {
    fn is_complete(
        &self,
        scan: &SeriesFolderScan,
        location: &Path,
        copies: &BTreeMap<BookId, usize>,
    ) -> bool {
        scan.folders.contains(location)
            && scan.can_read(location)
            && self
                .books
                .iter()
                .all(|(book, id)| book.named_series.is_none() && copies.get(id) == Some(&1))
            && scan.book_counts.get(location) == Some(&self.books.len())
    }

    fn matches(&self, previous: &PriorFolder) -> bool {
        previous.books.len() == self.books.len()
            && self.books.iter().all(|(_, id)| previous.books.contains(id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_a_move_candidate_through_the_series_book_and_file_indexes() {
        let scratch = ScratchLibrary::new("rename-source-plan");
        let plan = scratch.query_plan(SOURCE_MEMBERSHIP);

        assert!(
            plan.iter()
                .any(|step| step.starts_with("SEARCH book ") && step.contains("series_local_id"))
        );
        assert!(
            plan.iter()
                .any(|step| step.starts_with("SEARCH book_file ") && step.contains("book_id"))
        );
    }
}
