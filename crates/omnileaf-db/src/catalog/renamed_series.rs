use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{OptionalExtension, Transaction};

use crate::{
    Error,
    catalog::{
        BookIdentities, NewSeries, RootId, ScannedPlacement, SeriesMoves,
        folder_joins::FolderJoins,
        native_path, record_verified_placements,
        series::{SeriesAdder, SeriesKey},
        stored_id::stored_id,
    },
    title_key::TitleCollation,
};

const ROOT_FOLDERS: &str = "SELECT series.id, folder.location FROM series_folder AS folder
    JOIN series ON series.local_id = folder.series_local_id
    WHERE folder.root_id = ?1 AND folder.replacement_pending = 0";
const SOLE_FOLDER: &str = "SELECT folder.location FROM series_folder AS folder
    JOIN series ON series.local_id = folder.series_local_id
    WHERE series.id = ?1 AND folder.root_id = ?2 AND folder.replacement_pending = 0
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

struct PriorFolder {
    location: PathBuf,
    books: BTreeSet<BookId>,
}

pub struct FolderRenameProof {
    scan: SeriesFolderScan,
    sources: BTreeMap<SeriesId, PriorFolder>,
    series_of_book: BTreeMap<BookId, SeriesId>,
}

pub struct RenamedFolder {
    root: RootId,
    series: SeriesId,
    source: PathBuf,
    destination: PathBuf,
    naming: NewSeries,
    books: Vec<ScannedPlacement>,
}

impl SeriesFolderScan {
    #[tracing::instrument(skip_all, fields(root = %self.root))]
    pub fn prepare_rename_proof(
        self,
        transaction: &Transaction<'_>,
        gone: &[PathBuf],
    ) -> Result<FolderRenameProof, Error> {
        let series = SeriesAdder::new(transaction)?;
        for &id in &self.folder_ids {
            if self.previous_folder(transaction, id)?.is_some() {
                series.detach_missing_folder_key(id)?;
            }
        }
        let gone: BTreeSet<&Path> = gone.iter().map(PathBuf::as_path).collect();
        let mut statement = transaction.prepare_cached(ROOT_FOLDERS)?;
        let mut rows = statement.query([self.root.0])?;
        let mut sources = BTreeMap::new();
        let mut series_of_book = BTreeMap::new();
        while let Some(row) = rows.next()? {
            let location = native_path::stored_native_path(row, 1)?;
            if !self.folder_is_missing(&location) {
                continue;
            }
            let id = stored_id(row, "id")?;
            if let Some(source) = self.source_membership(transaction, id, &gone)? {
                series_of_book.extend(source.books.iter().map(|book| (*book, id)));
                sources.insert(id, source);
            }
        }
        Ok(FolderRenameProof {
            scan: self,
            sources,
            series_of_book,
        })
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
        Ok(previous.filter(|path| self.folder_is_missing(path)))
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
                || !books.insert(stored_id(row, "id")?)
            {
                return Ok(None);
            }
        }
        Ok(Some(PriorFolder { location, books }))
    }

    fn folder_is_missing(&self, location: &Path) -> bool {
        !self.folders.contains(location) && self.can_read(location)
    }

    fn can_read(&self, location: &Path) -> bool {
        !self
            .unreadable_folders
            .iter()
            .any(|unreadable| location.starts_with(unreadable) || unreadable.starts_with(location))
    }
}

impl FolderRenameProof {
    #[must_use]
    pub fn may_move(&self, book: BookId) -> bool {
        self.series_of_book.contains_key(&book)
    }

    #[must_use]
    pub fn could_move_to(&self, book: BookId, destination: &NewSeries) -> bool {
        let SeriesKey::Folder { location, .. } = &destination.key else {
            return false;
        };
        self.series_of_book
            .get(&book)
            .and_then(|id| self.sources.get(id))
            .is_some_and(|source| {
                self.scan.folders.contains(location)
                    && self.scan.can_read(location)
                    && self.scan.book_counts.get(location) == Some(&source.books.len())
            })
    }

    #[must_use]
    pub fn resolve_placements(
        &self,
        placements: Vec<ScannedPlacement>,
        other_copies: &BTreeSet<BookId>,
        identities: &BookIdentities,
    ) -> (Vec<RenamedFolder>, Vec<ScannedPlacement>) {
        let mut destinations: BTreeMap<PathBuf, Vec<ScannedPlacement>> = BTreeMap::new();
        let mut ordinary = Vec::new();
        let mut keys = BTreeMap::<&str, usize>::new();
        for book in placements {
            if let SeriesKey::Folder { location, .. } = &book.series.key {
                destinations.entry(location.clone()).or_default().push(book);
            } else {
                ordinary.push(book);
            }
        }
        for books in destinations.values() {
            if let Some(sample) = books.first() {
                let count = keys.entry(&sample.series.natural_key).or_default();
                *count = count.saturating_add(1);
            }
        }
        let colliding: BTreeSet<String> = keys
            .into_iter()
            .filter(|(_, count)| *count > 1)
            .map(|(key, _)| key.to_owned())
            .collect();
        let mut moved = Vec::new();
        for (location, books) in destinations {
            let Some(sample) = books.first() else {
                continue;
            };
            if let Some((id, previous)) =
                self.matching_source(&location, &books, other_copies, identities)
                && !colliding.contains(&sample.series.natural_key)
            {
                moved.push(RenamedFolder {
                    root: self.scan.root,
                    series: id,
                    source: previous.location.clone(),
                    destination: location,
                    naming: sample.series.clone(),
                    books,
                });
            } else {
                ordinary.extend(books);
            }
        }
        (moved, ordinary)
    }

    fn matching_source(
        &self,
        location: &Path,
        books: &[ScannedPlacement],
        other_copies: &BTreeSet<BookId>,
        identities: &BookIdentities,
    ) -> Option<(SeriesId, &PriorFolder)> {
        let sample = books.first()?;
        let series = *self
            .series_of_book
            .get(&identities.of(&sample.fingerprint, &sample.file))?;
        let previous = self.sources.get(&series)?;
        if !self.scan.folders.contains(location)
            || !self.scan.can_read(location)
            || self.scan.book_counts.get(location) != Some(&books.len())
            || previous.books.len() != books.len()
        {
            return None;
        }
        let ids: BTreeSet<_> = books
            .iter()
            .map(|book| identities.of(&book.fingerprint, &book.file))
            .collect();
        (ids == previous.books
            && ids.is_disjoint(other_copies)
            && books.iter().all(|book| book.named_series.is_none()))
        .then_some((series, previous))
    }
}

#[tracing::instrument(skip_all, fields(root = %moved.root, books = moved.books.len()))]
pub fn record_renamed_folder(
    transaction: &Transaction<'_>,
    moved: &RenamedFolder,
    observed: &BTreeSet<PathBuf>,
    identities: &BookIdentities,
) -> Result<SeriesMoves, Error> {
    let root = moved.root;
    let collation = TitleCollation::stored(transaction)?;
    let series = SeriesAdder::new(transaction)?;
    let mut folders = FolderJoins::new(transaction)?;
    if folders.series_at(root, &moved.source)? == Some(moved.series)
        && folders.series_at(root, &moved.destination)?.is_none()
    {
        series.retitle_moved_folder(moved.series, &moved.naming, &collation)?;
        transaction
            .prepare_cached(FORGET_FOLDER)?
            .execute((root.0, native_path::to_bytes(&moved.source)))?;
        let year = moved.naming.year().map(|sourced| sourced.value);
        folders.add_at(root, &moved.destination, moved.series, year, &collation)?;
    }
    record_verified_placements(transaction, &moved.books, observed, identities)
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
