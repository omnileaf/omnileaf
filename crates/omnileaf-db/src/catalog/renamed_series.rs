use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{OptionalExtension, Transaction};

use crate::{
    Error,
    catalog::{
        RootId, ScannedBook, books_of_series, files_of_books,
        folder_joins::FolderJoins,
        native_path,
        series::{SeriesAdder, SeriesKey},
        series_of_book,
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

pub struct SeriesFolderScan {
    pub root: RootId,
    pub books: BTreeSet<PathBuf>,
    pub folders: BTreeSet<PathBuf>,
    pub unreadable_folders: Vec<PathBuf>,
}

#[derive(Default)]
struct Destination<'a> {
    books: Vec<(&'a ScannedBook, BookId)>,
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
        let Some(previous) = scan.previous_folder(transaction, id)? else {
            continue;
        };
        let Some(paths) =
            destination.previous_files(transaction, id, scan.root, &previous, &gone)?
        else {
            continue;
        };
        series.retitle_moved_folder(id, &sample.series, &collation)?;
        transaction
            .prepare_cached(FORGET_FOLDER)?
            .execute((scan.root.0, native_path::to_bytes(&previous)))?;
        let year = sample.series.year().map(|sourced| sourced.value);
        folders.add_at(scan.root, location, id, year, &collation)?;
        moved_files.extend(paths);
    }
    Ok(moved_files)
}

impl SeriesFolderScan {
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
        Ok(previous.filter(|path| {
            !self.folders.contains(path) && !self.books.contains(path) && self.can_read(path)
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
            && scan
                .books
                .range(location.to_path_buf()..)
                .take_while(|path| path.starts_with(location))
                .count()
                == self.books.len()
    }

    fn previous_files(
        &self,
        transaction: &Transaction<'_>,
        series: SeriesId,
        root: RootId,
        previous: &Path,
        gone: &BTreeSet<&Path>,
    ) -> Result<Option<Vec<PathBuf>>, Error> {
        let books = books_of_series(transaction, series)?;
        let incoming: BTreeSet<BookId> = self.books.iter().map(|(_, id)| *id).collect();
        if books.len() != incoming.len() || !books.iter().all(|id| incoming.contains(id)) {
            return Ok(None);
        }
        let files = files_of_books(transaction, &books)?;
        let found: BTreeSet<BookId> = files.iter().map(|file| file.book).collect();
        if found != incoming
            || !files.iter().all(|file| {
                file.root_id == root
                    && file.location != previous
                    && file.location.starts_with(previous)
                    && gone.contains(file.location.as_path())
            })
        {
            return Ok(None);
        }
        Ok(Some(files.into_iter().map(|file| file.location).collect()))
    }
}
