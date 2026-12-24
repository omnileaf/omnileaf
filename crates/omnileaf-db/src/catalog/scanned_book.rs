use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_sync_proto::{BookId, Fingerprint, SeriesId};
use rusqlite::{OptionalExtension, Statement, Transaction};

use crate::{
    Error,
    catalog::{
        BookDetails, BookIdentities, NamedSeries, NewBook, NewSeries, Numbering, ReplacedFile,
        RootId, UnreadFiles,
        book::{BookFiler, Filing},
        book_details::DetailsRecorder,
        book_identity::record_learned_digests,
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
    /// Books found elsewhere while their former files changed, which take their name and series from the new place.
    pub renumbered: Vec<ScannedBook>,
    /// Files whose new book takes over what was read of the book it replaces, wherever the catalog shows that nothing else still holds that one.
    pub replaced: Vec<ReplacedFile>,
    pub unread: UnreadFiles,
    pub displaced: Vec<BookId>,
    pub replacing_root: bool,
    pub scope_named_joins: bool,
    pub verifying_folders: BTreeSet<PathBuf>,
    pub identities: BookIdentities,
}

impl RescanBatch {
    /// Records each replaced file without handing anything over, for books known to have nothing to give or to receive.
    pub fn hand_nothing_over(&mut self) {
        self.displaced
            .extend(self.replaced.drain(..).map(|file| file.previous));
    }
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
    book: BookId,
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
    #[must_use]
    pub fn into_parts(self) -> (ScannedPlacement, BookDetails) {
        let placement = ScannedPlacement {
            series: self.series,
            named_series: self.named_series,
            fingerprint: self.fingerprint,
            file: self.file,
            title: self.title,
            added_at_ms: self.added_at_ms,
            page_count: self.page_count,
            numbering: self.numbering,
            name_language: self.name_language,
        };
        (placement, self.details)
    }

    fn placement(&self, book: BookId) -> PlaceBook<'_> {
        PlaceBook {
            book,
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
    #[must_use]
    pub fn with_details(self, details: BookDetails) -> ScannedBook {
        ScannedBook {
            series: self.series,
            named_series: self.named_series,
            fingerprint: self.fingerprint,
            file: self.file,
            title: self.title,
            added_at_ms: self.added_at_ms,
            page_count: self.page_count,
            details,
            numbering: self.numbering,
            name_language: self.name_language,
        }
    }

    fn placement(&self, book: BookId) -> PlaceBook<'_> {
        PlaceBook {
            book,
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
    identities: &BookIdentities,
) -> Result<Vec<ScannedPlacement>, Error> {
    let collation = TitleCollation::stored(transaction)?;
    let mut details = DetailsRecorder::new(transaction)?;
    scanned
        .into_iter()
        .map(|book| {
            let id = identities.of(&book.fingerprint, &book.file);
            details.record(id, &book.details, &collation)?;
            Ok(book.into_parts().0)
        })
        .collect()
}

#[tracing::instrument(skip_all, fields(books = moved.len()))]
pub fn record_verified_placements(
    transaction: &Transaction<'_>,
    moved: &[ScannedPlacement],
    observed: &BTreeSet<PathBuf>,
    identities: &BookIdentities,
) -> Result<(), Error> {
    let mut recorder = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved.iter().try_for_each(|book| {
        let id = identities.of(&book.fingerprint, &book.file);
        recorder.record(book.placement(id), None).map(|_| ())
    })?;
    record_learned_digests(transaction, identities)
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_scanned_books(
    transaction: &Transaction<'_>,
    scanned: &[ScannedBook],
) -> Result<Vec<SeriesId>, Error> {
    record_identified_books(transaction, scanned, &BookIdentities::default())
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_identified_books(
    transaction: &Transaction<'_>,
    scanned: &[ScannedBook],
    identities: &BookIdentities,
) -> Result<Vec<SeriesId>, Error> {
    let filed_in = Recorder::new(transaction, Filing::FollowingItsOnlyFile, None)?
        .record_books(scanned, identities)?;
    record_learned_digests(transaction, identities)?;
    Ok(filed_in)
}

#[tracing::instrument(skip_all, fields(books = moved.len()))]
pub fn record_moved_books(
    transaction: &Transaction<'_>,
    moved: &[ScannedBook],
) -> Result<Vec<SeriesId>, Error> {
    Recorder::new(transaction, Filing::WhereFoundNow, None)?
        .record_books(moved, &BookIdentities::default())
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
    scanned.scope_named_joins = batch.scope_named_joins;
    scanned.record_books(&batch.scanned, &batch.identities)?;
    let mut moved = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved.verifying_folders = Some(&batch.verifying_folders);
    moved.scope_named_joins = batch.scope_named_joins;
    moved.record_books(&batch.moved, &batch.identities)?;
    moved.record_books(&batch.renumbered, &batch.identities)?;
    record_learned_digests(transaction, &batch.identities)
}

struct Recorder<'t> {
    observed: Option<&'t BTreeSet<PathBuf>>,
    verifying_folders: Option<&'t BTreeSet<PathBuf>>,
    scope_named_joins: bool,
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
            scope_named_joins: false,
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

    fn record_books(
        &mut self,
        scanned: &[ScannedBook],
        identities: &BookIdentities,
    ) -> Result<Vec<SeriesId>, Error> {
        scanned
            .iter()
            .map(|book| {
                let id = identities.of(&book.fingerprint, &book.file);
                self.record(book.placement(id), Some(&book.details))
            })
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
            scope_named_joins: self.scope_named_joins,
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
        let id = scanned.book;
        let held_before = self.places.held_before_filing(id, scanned.file)?;
        let restored_owner = if restoring {
            self.series_of_book
                .query_row([id.as_bytes()], |row| stored_id::<SeriesId>(row, "id"))
                .optional()?
        } else {
            None
        };
        if restored_owner.is_none_or(|owner| owner == series) {
            self.books.file(id, &book, scanned.file)?;
            self.books.record_page_count(id, scanned.page_count)?;
            if let Some(details) = details {
                self.details.record(id, details, &self.collation)?;
            }
        }
        let file = scanned.file;
        self.file.execute((
            id.as_bytes(),
            file.root.0,
            native_path::to_bytes(&file.location),
            i64::try_from(file.size_bytes).unwrap_or(i64::MAX),
            file.modified_at_ms,
            !restoring,
        ))?;
        self.places.remember_emptied(&held_before)?;
        Ok(self
            .series_of_book
            .query_row([id.as_bytes()], |row| stored_id(row, "id"))?)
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
