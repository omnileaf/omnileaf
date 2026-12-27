use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_sync_proto::{BookId, Fingerprint, SeriesId};
use rusqlite::{CachedStatement, Connection, OptionalExtension, Transaction};

use crate::{
    Error,
    catalog::{
        BookDetails, BookIdentities, NamedSeries, NewBook, NewSeries, Numbering, ReplacedFile,
        RootId, SeriesMoves, UnreadFiles,
        book::{BookFiler, Filing},
        book_details::DetailsRecorder,
        book_identity::record_learned_digests,
        emptied_series_place::FilingPlaces,
        folder_joins::{FolderJoins, FoundIn},
        native_path, replacements_to_hold_back,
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

const OTHER_FILES_OF_BOOK: &str = "SELECT root_id, location FROM book_file
    WHERE book_id = ?1 AND (root_id, location) IS NOT (?2, ?3)";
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
    /// None while a failed read leaves them unknown, so that the next rescan reads the book again.
    pub details: Option<BookDetails>,
    pub file: BookFile,
    pub numbering: Option<Numbering>,
    pub name_language: Option<String>,
}

#[derive(Default)]
pub struct RescanBatch {
    pub scanned: Vec<ScannedBook>,
    pub moved: Vec<ScannedBook>,
    pub renumbered: Vec<RenumberedBook>,
    pub refiled: Vec<RefiledBook>,
    /// Files whose new book takes over what was read of the book it replaces, wherever the catalog shows that nothing else still holds that one.
    pub replaced: Vec<ReplacedFile>,
    pub unread: UnreadFiles,
    pub displaced: Vec<BookId>,
    pub is_before_every_file_is_read: bool,
    pub replacing_root: bool,
    pub scope_named_joins: bool,
    pub verifying_folders: BTreeSet<PathBuf>,
    pub identities: BookIdentities,
    /// Where the books of each series went earlier in the same rescan.
    pub moves: SeriesMoves,
}

/// The series each book was filed in, in the order given, with which series books left for another.
#[derive(Debug)]
pub struct FiledBooks {
    pub series: Vec<SeriesId>,
    pub moves: SeriesMoves,
}

/// A book found at another place than before, which takes its name and series from there once only files that no longer hold it are left elsewhere.
pub struct RenumberedBook {
    pub book: ScannedBook,
    /// The locations in the same folder whose rows may still name the book although its files are gone or hold another one.
    pub left: BTreeSet<PathBuf>,
}

/// A renumbered book already recorded, looked at again because one of its former files was not read by then.
pub struct RefiledBook {
    pub id: BookId,
    pub placement: ScannedPlacement,
    pub left: BTreeSet<PathBuf>,
}

impl RescanBatch {
    /// Records each replaced file without handing anything over, for books found to have nothing to give or to receive while other files are still to be read.
    pub const fn hand_nothing_over(&mut self) {
        self.is_before_every_file_is_read = true;
    }

    /// Leaves the row of each file as it is whose old book was read since the batch was sorted, so that the next rescan holds its new book back.
    pub(crate) fn leave_out_books_read_since(
        &mut self,
        connection: &Connection,
    ) -> Result<(), Error> {
        if !self.is_before_every_file_is_read {
            return Ok(());
        }
        let read_since = replacements_to_hold_back(connection, &self.replaced)?;
        for file in self.scanned.iter().map(|book| &book.file) {
            if read_since.contains(&file.location) {
                self.identities.hold_back(file);
            }
        }
        self.scanned
            .retain(|book| !read_since.contains(&book.file.location));
        let recorded = self.replaced.drain(..);
        self.displaced.extend(
            recorded
                .filter(|file| !read_since.contains(&file.location))
                .map(|file| file.previous),
        );
        Ok(())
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
    are_details_unread: bool,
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
    are_details_unread: bool,
}

impl ScannedBook {
    #[must_use]
    pub fn into_parts(self) -> (ScannedPlacement, Option<BookDetails>) {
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
            are_details_unread: self.details.is_none(),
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
            are_details_unread: self.details.is_none(),
        }
    }
}

impl ScannedPlacement {
    #[must_use]
    pub fn with_details(self, details: Option<BookDetails>) -> ScannedBook {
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
            are_details_unread: self.are_details_unread,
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
            match &book.details {
                Some(read) => details.record(id, read, &collation)?,
                None => details.keep_unread(id)?,
            }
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
) -> Result<SeriesMoves, Error> {
    let mut recorder = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved.iter().try_for_each(|book| {
        let id = identities.of(&book.fingerprint, &book.file);
        recorder.record(book.placement(id), None).map(|_| ())
    })?;
    record_learned_digests(transaction, identities)?;
    Ok(recorder.folders.moves)
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_scanned_books(
    transaction: &Transaction<'_>,
    scanned: &[ScannedBook],
) -> Result<Vec<SeriesId>, Error> {
    Ok(record_identified_books(transaction, scanned, &BookIdentities::default())?.series)
}

#[tracing::instrument(skip_all, fields(books = scanned.len()))]
pub fn record_identified_books(
    transaction: &Transaction<'_>,
    scanned: &[ScannedBook],
    identities: &BookIdentities,
) -> Result<FiledBooks, Error> {
    let mut recorder = Recorder::new(transaction, Filing::FollowingItsOnlyFile, None)?;
    let series = recorder.record_books(scanned, identities)?;
    record_learned_digests(transaction, identities)?;
    Ok(FiledBooks {
        series,
        moves: recorder.folders.moves,
    })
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
) -> Result<SeriesMoves, Error> {
    let filing = if batch.replacing_root {
        Filing::IgnoringUnverifiedFilesInRoot
    } else {
        Filing::FollowingItsOnlyFile
    };
    let mut scanned = Recorder::new(transaction, filing, Some(observed))?;
    scanned.verifying_folders = Some(&batch.verifying_folders);
    scanned.scope_named_joins = batch.scope_named_joins;
    let mut moved = Recorder::new(transaction, Filing::WhereFoundNow, Some(observed))?;
    moved.verifying_folders = Some(&batch.verifying_folders);
    moved.scope_named_joins = batch.scope_named_joins;
    for RefiledBook {
        id,
        placement,
        left,
    } in &batch.refiled
    {
        if !is_held_elsewhere(transaction, *id, &placement.file, left)? {
            moved.record(placement.placement(*id), None)?;
        }
    }
    scanned.go_on_after(&mut moved);
    scanned.record_books(&batch.scanned, &batch.identities)?;
    moved.go_on_after(&mut scanned);
    moved.record_books(&batch.moved, &batch.identities)?;
    for RenumberedBook { book, left } in &batch.renumbered {
        let id = batch.identities.of(&book.fingerprint, &book.file);
        let recorder = if is_held_elsewhere(transaction, id, &book.file, left)? {
            scanned.go_on_after(&mut moved);
            &mut scanned
        } else {
            moved.go_on_after(&mut scanned);
            &mut moved
        };
        recorder.record(book.placement(id), book.details.as_ref())?;
    }
    record_learned_digests(transaction, &batch.identities)?;
    scanned.go_on_after(&mut moved);
    Ok(scanned.folders.moves)
}

/// Whether another file of any linked folder still holds the book, passing over those in the file's own folder that left it.
fn is_held_elsewhere(
    transaction: &Transaction<'_>,
    book: BookId,
    file: &BookFile,
    left: &BTreeSet<PathBuf>,
) -> Result<bool, Error> {
    let mut others = transaction.prepare_cached(OTHER_FILES_OF_BOOK)?;
    let mut others = others.query((
        book.as_bytes(),
        file.root.0,
        native_path::to_bytes(&file.location),
    ))?;
    while let Some(other) = others.next()? {
        let root = RootId(other.get("root_id")?);
        if root != file.root || !left.contains(&native_path::stored_native_path(other, 1)?) {
            return Ok(true);
        }
    }
    Ok(false)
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
    file: CachedStatement<'t>,
    series_of_book: CachedStatement<'t>,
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
            file: transaction.prepare_cached(RECORD_FILE)?,
            series_of_book: transaction.prepare_cached(SERIES_OF_BOOK)?,
        })
    }

    /// Takes over what another recorder of the same batch noted, so that both know which series were empty at first.
    fn go_on_after(&mut self, other: &mut Self) {
        self.folders
            .moves
            .extend(std::mem::take(&mut other.folders.moves));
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
                self.record(book.placement(id), book.details.as_ref())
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
        if scanned.are_details_unread
            && let Some(series) = self.series_holding(scanned.book)?
        {
            let held_before = self.places.held_before_filing(scanned.book, scanned.file)?;
            self.record_file(&scanned, restoring)?;
            self.details.keep_unread(scanned.book)?;
            self.places.remember_emptied(&held_before)?;
            return Ok(series);
        }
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
            self.series_holding(id)?
        } else {
            None
        };
        if restored_owner.is_none_or(|owner| owner == series) {
            let left = self.folders.left_with_its_folder(&found_in, id, series)?;
            self.books.file(id, &book, scanned.file)?;
            if let Some(left) = left {
                self.folders.note_left(left, id, series)?;
            }
            self.books.record_page_count(id, scanned.page_count)?;
            if let Some(details) = details {
                self.details.record(id, details, &self.collation)?;
            }
        }
        self.record_file(&scanned, restoring)?;
        self.places.remember_emptied(&held_before)?;
        Ok(self
            .series_of_book
            .query_row([id.as_bytes()], |row| stored_id(row, "id"))?)
    }

    fn series_holding(&mut self, book: BookId) -> Result<Option<SeriesId>, Error> {
        Ok(self
            .series_of_book
            .query_row([book.as_bytes()], |row| stored_id(row, "id"))
            .optional()?)
    }

    fn record_file(&mut self, scanned: &PlaceBook<'_>, restoring: bool) -> Result<(), Error> {
        let file = scanned.file;
        self.file.execute((
            scanned.book.as_bytes(),
            file.root.0,
            native_path::to_bytes(&file.location),
            i64::try_from(file.size_bytes).unwrap_or(i64::MAX),
            file.modified_at_ms,
            !restoring,
        ))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::{
        path::Path,
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
    };

    use omnileaf_sync_proto::ImageEntry;
    use rusqlite::hooks::{AuthAction, AuthContext, Authorization};

    use super::*;
    use crate::{
        Database,
        catalog::{
            NewRoot, RootKind, RootLocator, SeriesFolder, SeriesNaming, Sourced, ValueSource,
            add_root,
        },
        connection::open_writer,
        scratch::ScratchLibrary,
    };

    fn chapter(root: RootId, number: u32) -> ScannedBook {
        let title = Sourced {
            value: "Sample Series 01".to_owned(),
            source: ValueSource::FolderName,
        };
        ScannedBook {
            series: NewSeries::folder(
                SeriesFolder {
                    linked_folder: "Library",
                    location: Path::new("Sample Series 01"),
                },
                SeriesNaming { title, year: None },
                0,
            )
            .unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
            title: format!("Chapter {number}"),
            added_at_ms: 0,
            page_count: 1,
            details: Some(BookDetails {
                title: Some(format!("The Harbour Lantern {number}")),
                ..BookDetails::default()
            }),
            file: BookFile {
                root,
                location: format!("Sample Series 01/Chapter {number}.cbz").into(),
                size_bytes: 1,
                modified_at_ms: 0,
            },
            numbering: None,
            name_language: None,
        }
    }

    #[test]
    fn records_a_second_batch_without_preparing_a_write_again() {
        let scratch = ScratchLibrary::new("scan-prepares-once");
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = open_writer(&scratch.config).unwrap();
        let prepared = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&prepared);
        connection
            .authorizer(Some(move |context: AuthContext<'_>| {
                if let AuthAction::Insert { .. }
                | AuthAction::Update { .. }
                | AuthAction::Delete { .. } = context.action
                {
                    counted.fetch_add(1, Ordering::Relaxed);
                }
                Authorization::Allow
            }))
            .unwrap();
        let transaction = connection.transaction().unwrap();
        let folder = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path("/media/Comics".into()),
            added_at_ms: 0,
        };
        let root = add_root(&transaction, &folder).unwrap();
        record_scanned_books(&transaction, &[chapter(root, 1), chapter(root, 2)]).unwrap();
        assert!(prepared.swap(0, Ordering::Relaxed) > 0);

        record_scanned_books(&transaction, &[chapter(root, 3), chapter(root, 4)]).unwrap();

        assert_eq!(prepared.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn finds_the_other_files_of_a_book_through_their_book_index() {
        let scratch = ScratchLibrary::new("other-files-of-book-plan");

        let plan = scratch.query_plan(OTHER_FILES_OF_BOOK);

        assert_eq!(
            plan,
            ["SEARCH book_file USING INDEX book_file_by_book (book_id=?)"]
        );
    }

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
