use std::{
    collections::{BTreeMap, BTreeSet, btree_map::Entry},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{
    BookId, ContentDigest, FileDigest, Fingerprint, FingerprintKind, PagesDigest,
};
use rusqlite::{Connection, Row, params_from_iter, types::Value};

use crate::{
    Error,
    catalog::{
        BookFile, RootId, book_batches::BOOKS_PER_QUERY, native_path, removed_among,
        stored_id::stored_optional_id,
    },
};

const EVIDENCE_COLUMNS: &str = "SELECT asked.book_id, asked.root_id, asked.location,
        reading.root_id AS reading_root, reading.location AS reading_location,
        book.pages_digest AS held_digest,
        reading.pages_digest AS reading_digest,
        coalesce(reading.pages_digest_rev = reading.rev, 0) AS reading_tried,
        removed.book_id IS NOT NULL AS is_removed,
        CASE WHEN removed.book_id IS NOT NULL THEN removed_pages.pages_digest END AS removed_digest,
        own.book_id AS own_book,
        own.size_bytes AS own_size,
        own.modified_at_ms AS own_modified,
        own.pages_digest AS own_digest,
        coalesce(own.pages_digest_rev = own.rev, 0) AS own_tried,
        own_book.pages_digest AS own_book_digest
    FROM asked
    LEFT JOIN book ON book.id = asked.book_id
    LEFT JOIN book_file AS reading
        ON reading.id = (SELECT min(id) FROM book_file WHERE book_id = asked.book_id)
    LEFT JOIN book_removed AS removed ON removed.book_id = asked.book_id
    LEFT JOIN removed_book_pages AS removed_pages ON removed_pages.book_id = asked.book_id
    LEFT JOIN book_file AS own ON own.root_id = asked.root_id AND own.location = asked.location
    LEFT JOIN book AS own_book ON own_book.id = own.book_id
    WHERE book.id IS NOT NULL OR removed.book_id IS NOT NULL OR own.book_id != asked.book_id";
const LEARN_FILE_DIGEST: &str = "UPDATE book_file SET pages_digest = ?3, pages_digest_rev = rev
    WHERE root_id = ?1 AND location = ?2";
const LEARN_BOOK_DIGEST: &str =
    "UPDATE book SET pages_digest = ?2 WHERE id = ?1 AND pages_digest IS NULL";

/// Why a book's content digest could not be worked out.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DigestFailure {
    Unreachable,
    Unreadable,
    Damaged,
    Unsupported,
}

impl DigestFailure {
    const fn holds_until_the_file_changes(self) -> bool {
        match self {
            Self::Unreachable | Self::Unreadable => false,
            Self::Damaged | Self::Unsupported => true,
        }
    }
}

#[derive(Clone, Debug)]
pub struct FileToIdentify {
    pub fingerprint: Fingerprint,
    pub file: BookFile,
}

/// The book each newly read file belongs to, with the digests learned on the way, to record with the files.
#[derive(Clone, Debug, Default)]
pub struct BookIdentities {
    books: BTreeMap<RootId, BTreeMap<PathBuf, BookId>>,
    removed: BTreeSet<BookId>,
    learned_files: BTreeMap<(RootId, PathBuf), Tried>,
    learned_books: BTreeMap<BookId, ContentDigest>,
}

impl BookIdentities {
    #[must_use]
    pub fn of(&self, fingerprint: &Fingerprint, file: &BookFile) -> BookId {
        self.books
            .get(&file.root)
            .and_then(|files| files.get(&file.location))
            .copied()
            .unwrap_or_else(|| BookId::local(fingerprint))
    }

    #[must_use]
    pub const fn removed(&self) -> &BTreeSet<BookId> {
        &self.removed
    }

    pub fn keep_books_of(&mut self, other: &Self) {
        for (root, files) in &other.books {
            self.books.entry(*root).or_default().extend(
                files
                    .iter()
                    .map(|(location, book)| (location.clone(), *book)),
            );
        }
    }

    fn file(&mut self, file: &BookFile, book: BookId) {
        self.books
            .entry(file.root)
            .or_default()
            .insert(file.location.clone(), book);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Tried {
    Digest(ContentDigest),
    Refused,
}

#[derive(Clone, Debug)]
struct Holder {
    root: RootId,
    location: PathBuf,
    tried: Option<Tried>,
}

#[derive(Clone, Debug, Default)]
struct Group {
    holder: Option<Holder>,
    verified: Option<ContentDigest>,
    is_removed: bool,
    removed_digest: Option<ContentDigest>,
}

#[derive(Clone, Copy, Debug)]
struct OwnFile {
    book: BookId,
    tried: Option<Tried>,
    book_digest: Option<ContentDigest>,
}

#[derive(Default)]
struct Evidence {
    groups: BTreeMap<BookId, Group>,
    own: BTreeMap<(RootId, PathBuf), OwnFile>,
}

enum Unknown {
    AlreadyRefused,
    Now(DigestFailure),
}

/// Works out which book each newly read file belongs to, digesting files only when another file already holds its version-1 book.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all, fields(files = files.len()))]
pub fn identify_books(
    connection: &Connection,
    files: &[FileToIdentify],
    mut digest: impl FnMut(RootId, &Path) -> Result<ContentDigest, DigestFailure>,
) -> Result<BookIdentities, Error> {
    let mut evidence = Evidence::default();
    for batch in files.chunks(BOOKS_PER_QUERY) {
        evidence.read(connection, batch)?;
    }
    let mut identities = BookIdentities::default();
    let mut resolved = Vec::with_capacity(files.len());
    for file in files {
        let book = evidence.resolve(file, &mut digest, &mut identities);
        if book != BookId::local(&file.fingerprint) {
            identities.file(&file.file, book);
        }
        resolved.push(book);
    }
    let split: Vec<BookId> = identities
        .books
        .values()
        .flat_map(BTreeMap::values)
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let mut removed = if split.is_empty() {
        BTreeSet::new()
    } else {
        removed_among(connection, &split)?
    };
    for (file, book) in files.iter().zip(resolved) {
        let v1 = BookId::local(&file.fingerprint);
        if book == v1
            && evidence
                .groups
                .get(&v1)
                .is_some_and(|group| group.is_removed)
        {
            removed.insert(v1);
        }
    }
    identities.removed = removed;
    Ok(identities)
}

pub(crate) fn record_learned_digests(
    connection: &Connection,
    identities: &BookIdentities,
) -> Result<(), Error> {
    if !identities.learned_files.is_empty() {
        let mut learn = connection.prepare_cached(LEARN_FILE_DIGEST)?;
        for ((root, location), tried) in &identities.learned_files {
            let digest = match tried {
                Tried::Digest(digest) => Some(digest.as_bytes().to_vec()),
                Tried::Refused => None,
            };
            learn.execute((root.0, native_path::to_bytes(location), digest))?;
        }
    }
    if !identities.learned_books.is_empty() {
        let mut learn = connection.prepare_cached(LEARN_BOOK_DIGEST)?;
        for (book, digest) in &identities.learned_books {
            learn.execute((book.as_bytes(), digest.as_bytes()))?;
        }
    }
    Ok(())
}

impl Evidence {
    fn read(&mut self, connection: &Connection, files: &[FileToIdentify]) -> Result<(), Error> {
        let mut statement = connection.prepare_cached(&evidence_of(files.len()))?;
        let parameters = files.iter().flat_map(|file| {
            [
                Value::from(BookId::local(&file.fingerprint).as_bytes().to_vec()),
                Value::from(file.file.root.0),
                Value::from(native_path::to_bytes(&file.file.location)),
            ]
        });
        let mut rows = statement.query(params_from_iter(parameters))?;
        while let Some(row) = rows.next()? {
            self.note(row, files)?;
        }
        Ok(())
    }

    fn note(&mut self, row: &Row<'_>, files: &[FileToIdentify]) -> Result<(), Error> {
        let v1: Option<BookId> = stored_optional_id(row, "book_id")?;
        let root = RootId(row.get("root_id")?);
        let location = native_path::stored_native_path(row, 2)?;
        let (Some(v1), Some(asked)) = (
            v1,
            files
                .iter()
                .find(|file| file.file.root == root && file.file.location == location),
        ) else {
            return Ok(());
        };
        let kind = asked.fingerprint.kind();
        if let Entry::Vacant(group) = self.groups.entry(v1) {
            let reading_root: Option<i64> = row.get("reading_root")?;
            let holder = match reading_root {
                Some(reading_root) => Some(Holder {
                    root: RootId(reading_root),
                    location: native_path::stored_native_path(row, 4)?,
                    tried: tried(row, "reading_tried", "reading_digest", kind)?,
                }),
                None => None,
            };
            group.insert(Group {
                holder,
                verified: stored_digest(row, "held_digest", kind)?,
                is_removed: row.get("is_removed")?,
                removed_digest: stored_digest(row, "removed_digest", kind)?,
            });
        }
        if let Some(own_book) = stored_optional_id::<BookId>(row, "own_book")? {
            let size: Option<i64> = row.get("own_size")?;
            let modified: Option<i64> = row.get("own_modified")?;
            let unchanged = size.and_then(|size| u64::try_from(size).ok())
                == Some(asked.file.size_bytes)
                && modified == Some(asked.file.modified_at_ms);
            let tried = if unchanged {
                tried(row, "own_tried", "own_digest", kind)?
            } else {
                None
            };
            self.own.insert(
                (root, location),
                OwnFile {
                    book: own_book,
                    tried,
                    book_digest: stored_digest(row, "own_book_digest", kind)?,
                },
            );
        }
        Ok(())
    }

    fn resolve(
        &mut self,
        newcomer: &FileToIdentify,
        digest: &mut impl FnMut(RootId, &Path) -> Result<ContentDigest, DigestFailure>,
        identities: &mut BookIdentities,
    ) -> BookId {
        let fingerprint = &newcomer.fingerprint;
        let file = &newcomer.file;
        let v1 = BookId::local(fingerprint);
        let own = self.own.get(&(file.root, file.location.clone())).copied();
        let own_split = own.and_then(|own| {
            let content = own.book_digest?;
            (own.book != v1 && BookId::split(fingerprint, &content).ok() == Some(own.book))
                .then_some(own.book)
        });
        let provisional = own_split.unwrap_or(v1);
        let own_tried = own.and_then(|own| own.tried);
        let group = self.groups.entry(v1).or_default();
        let Some(holder) = group.holder.clone() else {
            if own_split.is_none() && group.removed_digest.is_none() {
                group.holder = Some(Holder {
                    root: file.root,
                    location: file.location.clone(),
                    tried: None,
                });
                return v1;
            }
            let Some(content) = learn_digest(file, own_tried, digest, identities) else {
                return provisional;
            };
            if group.removed_digest == Some(content) {
                return v1;
            }
            return split_or(fingerprint, &content, provisional, identities);
        };
        if holder.root == file.root && holder.location == file.location {
            return v1;
        }
        if let Some(verified) = group.verified {
            let Some(content) = learn_digest(file, own_tried, digest, identities) else {
                return provisional;
            };
            if content == verified {
                return v1;
            }
            return split_or(fingerprint, &content, provisional, identities);
        }
        let newcomer_digest = match tried_digest(file.root, &file.location, own_tried, digest) {
            Ok(content) => content,
            Err(unknown) => {
                remember_refusal(file.root, &file.location, &unknown, identities);
                return provisional;
            }
        };
        let holder_digest = match tried_digest(holder.root, &holder.location, holder.tried, digest)
        {
            Ok(content) => content,
            Err(unknown) => {
                remember_refusal(holder.root, &holder.location, &unknown, identities);
                return provisional;
            }
        };
        identities.learned_files.insert(
            (file.root, file.location.clone()),
            Tried::Digest(newcomer_digest),
        );
        identities.learned_files.insert(
            (holder.root, holder.location.clone()),
            Tried::Digest(holder_digest),
        );
        identities.learned_books.insert(v1, holder_digest);
        group.verified = Some(holder_digest);
        if let Some(holder) = &mut group.holder {
            holder.tried = Some(Tried::Digest(holder_digest));
        }
        if newcomer_digest == holder_digest {
            return v1;
        }
        split_or(fingerprint, &newcomer_digest, provisional, identities)
    }
}

fn learn_digest(
    file: &BookFile,
    tried: Option<Tried>,
    digest: &mut impl FnMut(RootId, &Path) -> Result<ContentDigest, DigestFailure>,
    identities: &mut BookIdentities,
) -> Option<ContentDigest> {
    match tried_digest(file.root, &file.location, tried, digest) {
        Ok(content) => {
            identities
                .learned_files
                .insert((file.root, file.location.clone()), Tried::Digest(content));
            Some(content)
        }
        Err(unknown) => {
            remember_refusal(file.root, &file.location, &unknown, identities);
            None
        }
    }
}

fn tried_digest(
    root: RootId,
    location: &Path,
    tried: Option<Tried>,
    digest: &mut impl FnMut(RootId, &Path) -> Result<ContentDigest, DigestFailure>,
) -> Result<ContentDigest, Unknown> {
    match tried {
        Some(Tried::Digest(content)) => Ok(content),
        Some(Tried::Refused) => Err(Unknown::AlreadyRefused),
        None => digest(root, location).map_err(Unknown::Now),
    }
}

fn remember_refusal(
    root: RootId,
    location: &Path,
    unknown: &Unknown,
    identities: &mut BookIdentities,
) {
    if let Unknown::Now(failure) = unknown
        && failure.holds_until_the_file_changes()
    {
        identities
            .learned_files
            .insert((root, location.to_path_buf()), Tried::Refused);
    }
}

fn split_or(
    fingerprint: &Fingerprint,
    content: &ContentDigest,
    provisional: BookId,
    identities: &mut BookIdentities,
) -> BookId {
    match BookId::split(fingerprint, content) {
        Ok(split) => {
            identities.learned_books.insert(split, *content);
            split
        }
        Err(error) => {
            tracing::warn!(%error, "a book's content digest does not suit its fingerprint");
            provisional
        }
    }
}

fn tried(
    row: &Row<'_>,
    tried_column: &str,
    digest_column: &str,
    kind: FingerprintKind,
) -> rusqlite::Result<Option<Tried>> {
    if !row.get::<_, bool>(tried_column)? {
        return Ok(None);
    }
    Ok(Some(
        stored_digest(row, digest_column, kind)?.map_or(Tried::Refused, Tried::Digest),
    ))
}

fn stored_digest(
    row: &Row<'_>,
    column: &str,
    kind: FingerprintKind,
) -> rusqlite::Result<Option<ContentDigest>> {
    let Some(bytes) = row.get::<_, Option<Vec<u8>>>(column)? else {
        return Ok(None);
    };
    let Ok(bytes) = <[u8; 32]>::try_from(bytes) else {
        return Ok(None);
    };
    Ok(Some(match kind {
        FingerprintKind::Pmf1 | FingerprintKind::Dir1 => PagesDigest::from(bytes).into(),
        FingerprintKind::Raw1 => FileDigest::from(bytes).into(),
    }))
}

fn evidence_of(count: usize) -> String {
    let asked = vec!["(?, ?, ?)"; count].join(", ");
    format!("WITH asked (book_id, root_id, location) AS (VALUES {asked}) {EVIDENCE_COLUMNS}")
}

#[cfg(test)]
mod tests {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    use omnileaf_sync_proto::ImageEntry;
    use rusqlite::trace::{TraceEvent, TraceEventCodes};

    use super::*;
    use crate::{
        Database,
        catalog::{
            BookDetails, NewRoot, NewSeries, RootKind, RootLocator, ScannedBook, add_root,
            record_identified_books,
        },
        connection::open_writer,
        scratch::ScratchLibrary,
    };

    const MODIFIED_AT_MS: i64 = 1_780_000_000_000;
    const RECORDING_THREE_NEW_BOOKS: usize = 86;
    const RECORDING_THREE_CHANGED_BOOKS: usize = 51;

    #[test]
    fn reads_what_identifies_a_book_through_the_keys_of_its_book_its_file_and_its_removal() {
        let scratch = ScratchLibrary::new("identify-books-plan");

        let plan = scratch.query_plan(&evidence_of(1));

        assert_eq!(
            plan,
            [
                "CO-ROUTINE asked",
                "SCAN CONSTANT ROW",
                "SCAN asked",
                "SEARCH book USING PRIMARY KEY (id=?) LEFT-JOIN",
                "SEARCH reading USING INTEGER PRIMARY KEY (rowid=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH book_file USING COVERING INDEX book_file_by_book (book_id=?)",
                "SEARCH removed USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "SEARCH removed_pages USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "SEARCH own USING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?) LEFT-JOIN",
                "SEARCH own_book USING PRIMARY KEY (id=?) LEFT-JOIN",
            ]
        );
    }

    #[test]
    fn identifies_books_nobody_else_holds_with_the_one_lookup_the_removed_check_ran_and_no_digest()
    {
        let scratch = ScratchLibrary::new("identify-books-statements");
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = open_writer(&scratch.config).unwrap();
        let root = {
            let transaction = connection.transaction().unwrap();
            let root = add_root(
                &transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                    added_at_ms: MODIFIED_AT_MS,
                },
            )
            .unwrap();
            transaction.commit().unwrap();
            root
        };
        let new: Vec<ScannedBook> = (1..=3)
            .map(|number| scanned(root, number, MODIFIED_AT_MS))
            .collect();
        let changed: Vec<ScannedBook> = (1..=3)
            .map(|number| scanned(root, number, MODIFIED_AT_MS + 1))
            .collect();

        let removed_lookup = statements_run(&mut connection, |connection| {
            let books: Vec<BookId> = new
                .iter()
                .map(|book| BookId::local(&book.fingerprint))
                .collect();
            removed_among(connection, &books).unwrap();
        });
        let new_run = identify_and_record(&mut connection, &new);
        let changed_run = identify_and_record(&mut connection, &changed);

        assert_eq!(
            (new_run, changed_run),
            (
                (removed_lookup, RECORDING_THREE_NEW_BOOKS),
                (removed_lookup, RECORDING_THREE_CHANGED_BOOKS)
            )
        );
    }

    fn identify_and_record(connection: &mut Connection, books: &[ScannedBook]) -> (usize, usize) {
        let files: Vec<FileToIdentify> = books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect();
        let mut identities = BookIdentities::default();
        let identifying = statements_run(connection, |connection| {
            identities = identify_books(connection, &files, |_, location| {
                panic!(
                    "digested {} though nobody else holds it",
                    location.display()
                )
            })
            .unwrap();
        });
        let recording = statements_run(connection, |connection| {
            let transaction = connection.transaction().unwrap();
            record_identified_books(&transaction, books, &identities).unwrap();
            transaction.commit().unwrap();
        });
        (identifying, recording)
    }

    fn statements_run(connection: &mut Connection, work: impl FnOnce(&mut Connection)) -> usize {
        let count = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&count);
        connection
            .trace_v2(
                TraceEventCodes::SQLITE_TRACE_PROFILE,
                Some(move |_: TraceEvent<'_>| {
                    counted.fetch_add(1, Ordering::SeqCst);
                }),
            )
            .unwrap();
        work(connection);
        connection
            .trace_v2(
                TraceEventCodes::SQLITE_TRACE_PROFILE,
                None::<fn(TraceEvent<'_>)>,
            )
            .unwrap();
        count.load(Ordering::SeqCst)
    }

    fn scanned(root: RootId, number: u32, modified_at_ms: i64) -> ScannedBook {
        let series = format!("Sample Series {number:02}");
        ScannedBook {
            series: NewSeries::local(&series, MODIFIED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 100,
            }])
            .unwrap(),
            title: "Volume 01".to_owned(),
            added_at_ms: MODIFIED_AT_MS,
            page_count: 1,
            details: BookDetails::default(),
            file: BookFile {
                root,
                location: PathBuf::from(format!("{series}/Volume 01.cbz")),
                size_bytes: 100,
                modified_at_ms,
            },
            numbering: None,
            name_language: None,
        }
    }
}
