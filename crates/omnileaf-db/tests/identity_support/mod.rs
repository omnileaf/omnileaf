#![expect(
    clippy::unwrap_used,
    reason = "the library is test set-up, so a failure should stop the test"
)]

use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};

use omnileaf_db::{
    Database,
    catalog::{
        BookDetails, BookFile, BookIdentities, DigestFailure, FileToIdentify, NewRoot, NewSeries,
        RootId, RootKind, RootLocator, ScannedBook, SeriesFolder, SeriesNaming, Sourced,
        UnsettledFile, ValueSource, add_root, identify_books, record_identified_books,
        remove_book_files, remove_books_without_files, unsettled_files,
    },
    store::{Clock, Store},
};
use omnileaf_sync_proto::{BookId, ContentDigest, Fingerprint, ImageEntry, PagesDigest};
use rusqlite::{Connection, types::Value};

use crate::{
    stored_paths::stored_location,
    support::{ScratchFolder, library_config},
};

pub(crate) const MODIFIED_AT_MS: i64 = 1_780_000_000_000;
pub(crate) const CHANGED_AT_MS: i64 = 1_780_000_100_000;
pub(crate) const FIRST_SERIES: &str = "Sample Series 01";
pub(crate) const SECOND_SERIES: &str = "Sample Series 02";
pub(crate) const THIRD_SERIES: &str = "Sample Series 03";
pub(crate) const HOLDER: &str = "Sample Series 01/Volume 01.cbz";
pub(crate) const NEWCOMER: &str = "Sample Series 02/Volume 01.cbz";
pub(crate) const THIRD: &str = "Sample Series 03/Volume 01.cbz";
pub(crate) const RENAMED_FOLDER: &str = "Sample Series 04";
pub(crate) const RENAMED: &str = "Sample Series 04/Volume 01.cbz";
pub(crate) const HOLDER_PAGES: u8 = 1;
pub(crate) const OTHER_PAGES: u8 = 2;
pub(crate) const THIRD_PAGES: u8 = 3;
const NOW_UNIX_MS: u64 = 1_790_000_000_000;
const STATE_OF_BOOK: [&str; 6] = [
    "SELECT * FROM book_state WHERE book_id = ?1",
    "SELECT * FROM book_bookmark WHERE book_id = ?1 ORDER BY page",
    "SELECT * FROM reading_session WHERE book_id = ?1 ORDER BY id",
    "SELECT * FROM book_details WHERE book_id = ?1",
    "SELECT * FROM book_removed WHERE book_id = ?1",
    "SELECT * FROM sync_register WHERE ?1 IS NOT NULL ORDER BY profile, entity, id, field",
];

struct StoppedClock;

impl Clock for StoppedClock {
    fn now_unix_ms(&self) -> u64 {
        NOW_UNIX_MS
    }
}

pub(crate) struct Library {
    pub(crate) store: Store,
    pub(crate) root: RootId,
    _folder: ScratchFolder,
}

#[derive(Clone, Default)]
pub(crate) struct Disk {
    contents: BTreeMap<PathBuf, Result<ContentDigest, DigestFailure>>,
    otherwise: Option<DigestFailure>,
    reads: Arc<AtomicUsize>,
}

impl Disk {
    pub(crate) fn holding(files: &[(&str, Result<ContentDigest, DigestFailure>)]) -> Self {
        Self {
            contents: files
                .iter()
                .map(|(location, content)| (PathBuf::from(location), *content))
                .collect(),
            otherwise: None,
            reads: Arc::default(),
        }
    }

    pub(crate) fn answering(mut self, otherwise: DigestFailure) -> Self {
        self.otherwise = Some(otherwise);
        self
    }

    pub(crate) fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }

    pub(crate) fn digest(&self, location: &Path) -> Result<ContentDigest, DigestFailure> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.contents
            .get(location)
            .copied()
            .unwrap_or(Err(self.otherwise.unwrap_or(DigestFailure::Unreachable)))
    }
}

impl Library {
    pub(crate) async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from("/media/Comics")),
            added_at_ms: MODIFIED_AT_MS,
        };
        let root = database
            .write(move |transaction| add_root(transaction, &root))
            .await
            .unwrap();
        Self {
            store: Store::new(database, StoppedClock),
            root,
            _folder: folder,
        }
    }

    pub(crate) fn book(&self, series: &str, location: &str, modified_at_ms: i64) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(series, MODIFIED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: shared_fingerprint(),
            title: "Volume 01".to_owned(),
            added_at_ms: MODIFIED_AT_MS,
            page_count: 1,
            details: Some(BookDetails::default()),
            file: BookFile {
                root: self.root,
                location: PathBuf::from(location),
                size_bytes: 100,
                modified_at_ms,
            },
            numbering: None,
            name_language: None,
        }
    }

    pub(crate) fn in_folder(&self, location: &str) -> ScannedBook {
        let folder = location.split('/').next().unwrap();
        let series = NewSeries::folder(
            SeriesFolder {
                linked_folder: "Comics",
                location: Path::new(folder),
            },
            SeriesNaming {
                title: Sourced {
                    value: folder.to_owned(),
                    source: ValueSource::FolderName,
                },
                year: None,
            },
            MODIFIED_AT_MS,
        )
        .unwrap();
        ScannedBook {
            series,
            ..self.book(folder, location, MODIFIED_AT_MS)
        }
    }

    pub(crate) fn holder(&self) -> ScannedBook {
        self.book(FIRST_SERIES, HOLDER, MODIFIED_AT_MS)
    }

    pub(crate) fn newcomer(&self) -> ScannedBook {
        self.book(SECOND_SERIES, NEWCOMER, MODIFIED_AT_MS)
    }

    pub(crate) fn third(&self) -> ScannedBook {
        self.book(THIRD_SERIES, THIRD, MODIFIED_AT_MS)
    }

    pub(crate) async fn mark(&self, book: BookId, content: u8) {
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(
                    "UPDATE book SET pages_digest = ?2 WHERE id = ?1",
                    (book.as_bytes(), pages(content).as_bytes()),
                )?;
                Ok(())
            })
            .await
            .unwrap();
    }

    pub(crate) async fn identify(&self, books: &[ScannedBook], disk: &Disk) -> BookIdentities {
        let files: Vec<FileToIdentify> = books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect();
        let disk = disk.clone();
        self.store
            .database()
            .read(move |connection| {
                identify_books(connection, &files, |_, location, _| disk.digest(location))
            })
            .await
            .unwrap()
    }

    pub(crate) async fn scan(&self, books: &[ScannedBook], disk: &Disk) -> Vec<BookId> {
        let identities = self.identify(books, disk).await;
        let ids: Vec<BookId> = books
            .iter()
            .map(|book| identities.of(&book.fingerprint, &book.file))
            .collect();
        let kept: Vec<ScannedBook> = books
            .iter()
            .filter(|book| {
                !identities
                    .removed()
                    .contains(&identities.of(&book.fingerprint, &book.file))
            })
            .cloned()
            .collect();
        self.store
            .database()
            .write_deferring_volume_counts(move |transaction| {
                record_identified_books(transaction, &kept, &identities)
            })
            .await
            .unwrap();
        self.store.database().settle_volume_counts().await.unwrap();
        ids
    }

    pub(crate) async fn state_of(&self, book: BookId) -> Vec<Vec<Vec<Value>>> {
        self.store
            .database()
            .read(move |connection| {
                Ok(STATE_OF_BOOK
                    .iter()
                    .map(|sql| rows(connection, sql, book))
                    .collect())
            })
            .await
            .unwrap()
    }

    pub(crate) async fn kept_pages(&self) -> Vec<Vec<Value>> {
        self.store
            .database()
            .read(|connection| {
                Ok(rows(
                    connection,
                    "SELECT book_id, pages_digest FROM kept_book_pages WHERE ?1 IS NOT NULL ORDER BY book_id",
                    v1(),
                ))
            })
            .await
            .unwrap()
    }

    pub(crate) async fn book_at(&self, location: &str) -> BookId {
        let location = stored_location(location);
        self.store
            .database()
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT book_id FROM book_file WHERE location = ?1",
                    [location],
                    |row| row.get::<_, Vec<u8>>(0),
                )?)
            })
            .await
            .map(|bytes| BookId::try_from(bytes.as_slice()).unwrap())
            .unwrap()
    }

    pub(crate) async fn series_title_of(&self, book: BookId) -> String {
        self.store.database()
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT series.title FROM book JOIN series ON series.local_id = book.series_local_id
                     WHERE book.id = ?1",
                    [book.as_bytes()],
                    |row| row.get(0),
                )?)
            })
            .await
            .unwrap()
    }

    pub(crate) async fn series_id_of(&self, book: BookId) -> Vec<u8> {
        self.store.database()
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT series.id FROM book JOIN series ON series.local_id = book.series_local_id
                     WHERE book.id = ?1",
                    [book.as_bytes()],
                    |row| row.get(0),
                )?)
            })
            .await
            .unwrap()
    }

    pub(crate) async fn file_digest(&self, location: &str) -> (Option<Vec<u8>>, bool) {
        let location = stored_location(location);
        self.store
            .database()
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT pages_digest, pages_digest_rev IS NOT NULL FROM book_file
                     WHERE location = ?1",
                    [location],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?)
            })
            .await
            .unwrap()
    }

    pub(crate) async fn book_digest(&self, book: BookId) -> Option<Vec<u8>> {
        self.store
            .database()
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT pages_digest FROM book WHERE id = ?1",
                    [book.as_bytes()],
                    |row| row.get(0),
                )?)
            })
            .await
            .unwrap()
    }

    pub(crate) async fn seed_state(&self, book: BookId) {
        self.store
            .write(move |writer| {
                writer.set_position(book, 3)?;
                writer.raise_furthest(book, 5)?;
                writer.set_bookmark(book, 4, true)
            })
            .await
            .unwrap();
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(
                    "INSERT INTO reading_session
                         (book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count)
                     VALUES (?1, 1000, 2000, 0, 5, 10)",
                    [book.as_bytes()],
                )?;
                Ok(())
            })
            .await
            .unwrap();
    }

    pub(crate) async fn remove_from_library(&self, book: BookId) {
        self.store
            .write(move |writer| writer.remove_books_from_library(&[book]))
            .await
            .unwrap();
    }

    pub(crate) async fn restore(&self, book: BookId) {
        self.store
            .write(move |writer| writer.restore_removed(&[book]))
            .await
            .unwrap();
    }

    pub(crate) async fn contents_with_two_books(&self) -> Vec<Vec<Value>> {
        self.store
            .database()
            .read(|connection| {
                Ok(rows(
                    connection,
                    "SELECT content_fp, pages_digest FROM book
                     WHERE pages_digest IS NOT NULL AND ?1 IS NOT NULL
                     GROUP BY content_fp, pages_digest HAVING count(*) > 1",
                    v1(),
                ))
            })
            .await
            .unwrap()
    }

    pub(crate) async fn book_digests(&self) -> BTreeMap<BookId, Vec<u8>> {
        self.store
            .database()
            .read(|connection| {
                Ok(connection
                    .prepare("SELECT id, pages_digest FROM book WHERE pages_digest IS NOT NULL")?
                    .query_map([], |row| {
                        Ok((row.get::<_, Vec<u8>>(0)?, row.get::<_, Vec<u8>>(1)?))
                    })?
                    .collect::<Result<Vec<_>, _>>()?)
            })
            .await
            .unwrap()
            .into_iter()
            .map(|(id, digest)| (BookId::try_from(id.as_slice()).unwrap(), digest))
            .collect()
    }

    pub(crate) async fn unsettled(&self) -> Vec<UnsettledFile> {
        self.store.database().read(unsettled_files).await.unwrap()
    }

    pub(crate) async fn remove_file(&self, location: &str) {
        let root = self.root;
        let locations = [PathBuf::from(location)];
        self.store
            .database()
            .write(move |transaction| {
                let books = remove_book_files(transaction, root, &locations)?;
                remove_books_without_files(transaction, &books)
            })
            .await
            .unwrap();
    }
}

fn rows(connection: &Connection, sql: &str, book: BookId) -> Vec<Vec<Value>> {
    let mut statement = connection.prepare(sql).unwrap();
    let columns = statement.column_count();
    statement
        .query_map([book.as_bytes()], |row| {
            (0..columns).map(|column| row.get(column)).collect()
        })
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

pub(crate) fn shared_fingerprint() -> Fingerprint {
    Fingerprint::pmf1([ImageEntry {
        crc32: 7,
        size: 100,
    }])
    .unwrap()
}

pub(crate) fn pages(content: u8) -> ContentDigest {
    PagesDigest::from([content; 32]).into()
}

pub(crate) fn v1() -> BookId {
    BookId::local(&shared_fingerprint())
}

pub(crate) fn split(content: u8) -> BookId {
    BookId::split(&shared_fingerprint(), &pages(content)).unwrap()
}

pub(crate) fn holding_two_contents() -> Disk {
    Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(THIRD_PAGES))),
    ])
}
