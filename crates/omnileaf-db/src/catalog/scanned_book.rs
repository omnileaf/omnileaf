use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_sync_proto::{BookId, Fingerprint, SeriesId};
use rusqlite::{Statement, Transaction};

use crate::{
    Error,
    catalog::{
        BookDetails, NamedSeries, NewBook, NewSeries, Numbering, RootId,
        book::{BookFiler, Filing},
        book_details::DetailsRecorder,
        emptied_series_place::FilingPlaces,
        folder_joins::{FolderJoins, FoundIn},
        native_path,
        series::SeriesAdder,
        stored_id::stored_id,
    },
    title_key::TitleCollation,
};

const RECORD_FILE: &str =
    "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms, rename_eligible)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT (root_id, location) DO UPDATE SET
         book_id = excluded.book_id,
         size_bytes = excluded.size_bytes,
         modified_at_ms = excluded.modified_at_ms,
         rename_eligible = excluded.rename_eligible,
         rev = rev + 1
     WHERE book_id != excluded.book_id
         OR size_bytes != excluded.size_bytes
         OR modified_at_ms != excluded.modified_at_ms
         OR rename_eligible != excluded.rename_eligible";

const SERIES_OF_BOOK: &str = "SELECT series.id
     FROM book JOIN series ON series.local_id = book.series_local_id
     WHERE book.id = ?1";

#[derive(Clone, Debug)]
pub struct ScannedBook {
    pub series: NewSeries,
    pub named_series: Option<NamedSeries>,
    pub fingerprint: Fingerprint,
    pub title: String,
    pub added_at_ms: i64,
    pub page_count: u32,
    pub details: BookDetails,
    pub file: BookFile,
    pub numbering: Option<Numbering>,
    pub name_language: Option<String>,
}

#[derive(Default)]
pub struct RescanBatch {
    pub scanned: Vec<ScannedBook>,
    pub moved: Vec<ScannedBook>,
    pub replaced: Vec<(BookId, BookId)>,
    pub displaced: Vec<BookId>,
    pub replacing_root: bool,
    pub verifying_folders: BTreeSet<PathBuf>,
}

#[derive(Clone, Debug)]
pub struct BookFile {
    pub root: RootId,
    pub location: PathBuf,
    pub size_bytes: u64,
    pub modified_at_ms: i64,
}

pub struct ScannedPlacement {
    pub series: NewSeries,
    pub named_series: Option<NamedSeries>,
    pub fingerprint: Fingerprint,
    pub file: BookFile,
    title: String,
    added_at_ms: i64,
    page_count: u32,
    numbering: Option<Numbering>,
    name_language: Option<String>,
}

#[derive(Clone, Copy)]
struct PlaceBook<'a> {
    series: &'a NewSeries,
    named_series: Option<&'a NamedSeries>,
    fingerprint: Fingerprint,
    file: &'a BookFile,
    title: &'a str,
    added_at_ms: i64,
    page_count: u32,
    numbering: Option<Numbering>,
    name_language: Option<&'a str>,
}

impl ScannedBook {
    fn placement(&self) -> PlaceBook<'_> {
        PlaceBook {
            series: &self.series,
            named_series: self.named_series.as_ref(),
            fingerprint: self.fingerprint,
            file: &self.file,
            title: &self.title,
            added_at_ms: self.added_at_ms,
            page_count: self.page_count,
            numbering: self.numbering,
            name_language: self.name_language.as_deref(),
        }
    }
}

impl ScannedPlacement {
    fn placement(&self) -> PlaceBook<'_> {
        PlaceBook {
            series: &self.series,
            named_series: self.named_series.as_ref(),
            fingerprint: self.fingerprint,
            file: &self.file,
            title: &self.title,
            added_at_ms: self.added_at_ms,
            page_count: self.page_count,
            numbering: self.numbering,
            name_language: self.name_language.as_deref(),
        }
    }
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_verified_move_details(
    transaction: &Transaction<'_>,
    scanned: Vec<ScannedBook>,
) -> Result<Vec<ScannedPlacement>, Error> {
    let collation = TitleCollation::stored(transaction)?;
    let mut details = DetailsRecorder::new(transaction)?;
    scanned
        .into_iter()
        .map(|book| {
            details.record(BookId::local(&book.fingerprint), &book.details, &collation)?;
            Ok(ScannedPlacement {
                series: book.series,
                named_series: book.named_series,
                fingerprint: book.fingerprint,
                file: book.file,
                title: book.title,
                added_at_ms: book.added_at_ms,
                page_count: book.page_count,
                numbering: book.numbering,
                name_language: book.name_language,
            })
        })
        .collect()
}

#[tracing::instrument(skip_all, fields(books = moved.len()))]
pub fn record_verified_placements(
    transaction: &Transaction<'_>,
    moved: &[ScannedPlacement],
    observed: &BTreeSet<PathBuf>,
) -> Result<(), Error> {
    let mut recorder = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved
        .iter()
        .try_for_each(|book| recorder.record(book.placement(), None).map(|_| ()))
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_scanned_books(
    transaction: &Transaction<'_>,
    scanned: &[ScannedBook],
) -> Result<Vec<SeriesId>, Error> {
    Recorder::new(transaction, Filing::FollowingItsOnlyFile, None)?.record_books(scanned)
}

#[tracing::instrument(skip_all, fields(books = moved.len()))]
pub fn record_moved_books(
    transaction: &Transaction<'_>,
    moved: &[ScannedBook],
) -> Result<Vec<SeriesId>, Error> {
    Recorder::new(transaction, Filing::WhereFoundNow, None)?.record_books(moved)
}

pub(crate) fn record_rescanned_books(
    transaction: &Transaction<'_>,
    batch: &RescanBatch,
    observed: &BTreeSet<PathBuf>,
) -> Result<(), Error> {
    let filing = if batch.replacing_root {
        Filing::IgnoringUnverifiedFilesInRoot
    } else {
        Filing::FollowingItsOnlyFile
    };
    let mut scanned = Recorder::new(transaction, filing, Some(observed))?;
    scanned.verifying_folders = Some(&batch.verifying_folders);
    scanned.record_books(&batch.scanned)?;
    let mut moved = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved.verifying_folders = Some(&batch.verifying_folders);
    moved.record_books(&batch.moved)?;
    Ok(())
}

struct Recorder<'t> {
    observed: Option<&'t BTreeSet<PathBuf>>,
    verifying_folders: Option<&'t BTreeSet<PathBuf>>,
    collation: TitleCollation,
    series: SeriesAdder<'t>,
    folders: FolderJoins<'t>,
    books: BookFiler<'t>,
    places: FilingPlaces<'t>,
    details: DetailsRecorder<'t>,
    file: Statement<'t>,
    series_of_book: Statement<'t>,
}

impl<'t> Recorder<'t> {
    fn new(
        transaction: &'t Transaction<'_>,
        filing: Filing,
        observed: Option<&'t BTreeSet<PathBuf>>,
    ) -> Result<Self, Error> {
        Ok(Self {
            observed,
            verifying_folders: None,
            collation: TitleCollation::stored(transaction)?,
            series: SeriesAdder::new(transaction)?,
            folders: FolderJoins::new(transaction)?,
            books: BookFiler::new(transaction, filing)?,
            places: FilingPlaces::new(transaction)?,
            details: DetailsRecorder::new(transaction)?,
            file: transaction.prepare(RECORD_FILE)?,
            series_of_book: transaction.prepare(SERIES_OF_BOOK)?,
        })
    }

    fn record_books(&mut self, scanned: &[ScannedBook]) -> Result<Vec<SeriesId>, Error> {
        scanned
            .iter()
            .map(|book| self.record(book.placement(), Some(&book.details)))
            .collect()
    }

    fn record(
        &mut self,
        scanned: PlaceBook<'_>,
        details: Option<&BookDetails>,
    ) -> Result<SeriesId, Error> {
        let restoring = self
            .verifying_folders
            .is_some_and(|folders| match &scanned.series.key {
                crate::catalog::series::SeriesKey::Folder { location, .. } => {
                    folders.contains(location)
                }
                _ => false,
            });
        let found_in = FoundIn {
            root: scanned.file.root,
            series: scanned.series,
            named_series: scanned.named_series,
            observed: self.observed,
            restoring,
        };
        let series =
            self.folders
                .series_to_file_in(&found_in, &mut self.series, &self.collation)?;
        let book = NewBook {
            fingerprint: scanned.fingerprint,
            series,
            title: scanned.title.to_owned(),
            added_at_ms: scanned.added_at_ms,
            page_count: Some(scanned.page_count),
            numbering: scanned.numbering,
            name_language: scanned.name_language.map(str::to_owned),
        };
        let held_before = self.places.held_before_filing(book.id(), scanned.file)?;
        self.books.file(&book, scanned.file)?;
        self.books
            .record_page_count(book.id(), scanned.page_count)?;
        if let Some(details) = details {
            self.details.record(book.id(), details, &self.collation)?;
        }
        let file = scanned.file;
        self.file.execute((
            book.id().as_bytes(),
            file.root.0,
            native_path::to_bytes(&file.location),
            i64::try_from(file.size_bytes).unwrap_or(i64::MAX),
            file.modified_at_ms,
            !restoring,
        ))?;
        self.places.remember_emptied(&held_before)?;
        Ok(self
            .series_of_book
            .query_row([book.id().as_bytes()], |row| stored_id(row, "id"))?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn finds_the_series_of_a_book_by_their_keys() {
        let scratch = ScratchLibrary::new("series-of-book-plan");

        let plan = scratch.query_plan(SERIES_OF_BOOK);

        assert_eq!(
            plan,
            [
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
            ]
        );
    }
}
