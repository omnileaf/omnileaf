#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;

use std::{
    collections::{BTreeMap, BTreeSet},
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
        RootId, RootKind, RootLocator, ScannedBook, SeriesFolder, SeriesFolderScan, SeriesNaming,
        Sourced, ValueSource, add_root, identify_books, record_identified_books,
        record_renamed_folder, record_verified_move_details, remove_book_files,
        remove_books_without_files, remove_marked_books,
    },
};
use omnileaf_sync_proto::{BookId, ContentDigest, Fingerprint, ImageEntry, PagesDigest};
use rusqlite::{Connection, types::Value};
use support::{ScratchFolder, library_config};

const MODIFIED_AT_MS: i64 = 1_780_000_000_000;
const CHANGED_AT_MS: i64 = 1_780_000_100_000;
const FIRST_SERIES: &str = "Sample Series 01";
const SECOND_SERIES: &str = "Sample Series 02";
const THIRD_SERIES: &str = "Sample Series 03";
const HOLDER: &str = "Sample Series 01/Volume 01.cbz";
const NEWCOMER: &str = "Sample Series 02/Volume 01.cbz";
const THIRD: &str = "Sample Series 03/Volume 01.cbz";
const RENAMED_FOLDER: &str = "Sample Series 04";
const RENAMED: &str = "Sample Series 04/Volume 01.cbz";
const HOLDER_PAGES: u8 = 1;
const OTHER_PAGES: u8 = 2;
const THIRD_PAGES: u8 = 3;
const STATE_TABLES: [&str; 4] = [
    "SELECT * FROM book_state ORDER BY book_id",
    "SELECT * FROM book_bookmark ORDER BY book_id, page",
    "SELECT * FROM reading_session ORDER BY id",
    "SELECT * FROM book_removed ORDER BY book_id",
];

struct Library {
    database: Database,
    root: RootId,
    _folder: ScratchFolder,
}

#[derive(Clone, Default)]
struct Disk {
    contents: BTreeMap<PathBuf, Result<ContentDigest, DigestFailure>>,
    reads: Arc<AtomicUsize>,
}

impl Disk {
    fn holding(files: &[(&str, Result<ContentDigest, DigestFailure>)]) -> Self {
        Self {
            contents: files
                .iter()
                .map(|(location, content)| (PathBuf::from(location), *content))
                .collect(),
            reads: Arc::default(),
        }
    }

    fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }

    fn digest(&self, location: &Path) -> Result<ContentDigest, DigestFailure> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.contents
            .get(location)
            .copied()
            .unwrap_or(Err(DigestFailure::Unreachable))
    }
}

impl Library {
    async fn open(name: &str) -> Self {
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
            database,
            root,
            _folder: folder,
        }
    }

    fn book(&self, series: &str, location: &str, modified_at_ms: i64) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(series, MODIFIED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: shared_fingerprint(),
            title: "Volume 01".to_owned(),
            added_at_ms: MODIFIED_AT_MS,
            page_count: 1,
            details: BookDetails::default(),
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

    fn in_folder(&self, location: &str) -> ScannedBook {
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

    fn holder(&self) -> ScannedBook {
        self.book(FIRST_SERIES, HOLDER, MODIFIED_AT_MS)
    }

    fn newcomer(&self) -> ScannedBook {
        self.book(SECOND_SERIES, NEWCOMER, MODIFIED_AT_MS)
    }

    fn third(&self) -> ScannedBook {
        self.book(THIRD_SERIES, THIRD, MODIFIED_AT_MS)
    }

    async fn identify(&self, books: &[ScannedBook], disk: &Disk) -> BookIdentities {
        let files: Vec<FileToIdentify> = books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect();
        let disk = disk.clone();
        self.database
            .read(move |connection| {
                identify_books(connection, &files, |_, location| disk.digest(location))
            })
            .await
            .unwrap()
    }

    async fn scan(&self, books: &[ScannedBook], disk: &Disk) -> Vec<BookId> {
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
        self.database
            .write_deferring_volume_counts(move |transaction| {
                record_identified_books(transaction, &kept, &identities)
            })
            .await
            .unwrap();
        self.database.settle_volume_counts().await.unwrap();
        ids
    }

    async fn rows(&self, sql: &'static str) -> Vec<Vec<Value>> {
        self.database
            .read(move |connection| Ok(rows(connection, sql)))
            .await
            .unwrap()
    }

    async fn state(&self) -> Vec<Vec<Vec<Value>>> {
        let mut state = Vec::new();
        for sql in STATE_TABLES {
            state.push(self.rows(sql).await);
        }
        state
    }

    async fn book_at(&self, location: &str) -> BookId {
        let location = PathBuf::from(location);
        self.database
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT book_id FROM book_file WHERE location = ?1",
                    [location.as_os_str().as_encoded_bytes()],
                    |row| row.get::<_, Vec<u8>>(0),
                )?)
            })
            .await
            .map(|bytes| BookId::try_from(bytes.as_slice()).unwrap())
            .unwrap()
    }

    async fn series_title_of(&self, book: BookId) -> String {
        self.database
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

    async fn series_id_of(&self, book: BookId) -> Vec<u8> {
        self.database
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

    async fn file_digest(&self, location: &str) -> (Option<Vec<u8>>, bool) {
        let location = PathBuf::from(location);
        self.database
            .read(move |connection| {
                Ok(connection.query_row(
                    "SELECT pages_digest, pages_digest_rev IS NOT NULL FROM book_file
                     WHERE location = ?1",
                    [location.as_os_str().as_encoded_bytes()],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?)
            })
            .await
            .unwrap()
    }

    async fn book_digest(&self, book: BookId) -> Option<Vec<u8>> {
        self.database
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

    async fn seed_state(&self, book: BookId) {
        self.database
            .write(move |transaction| {
                let book = book.as_bytes();
                transaction.execute(
                    "INSERT INTO book_state (book_id, position_page, furthest_page, is_read)
                     VALUES (?1, 3, 5, 0)",
                    [book],
                )?;
                transaction.execute(
                    "INSERT INTO book_bookmark (book_id, page) VALUES (?1, 4)",
                    [book],
                )?;
                transaction.execute(
                    "INSERT INTO reading_session
                         (book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count)
                     VALUES (?1, 1000, 2000, 0, 5, 10)",
                    [book],
                )?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn remove_from_library(&self, book: BookId) {
        self.database
            .write(move |transaction| {
                transaction.execute(
                    "INSERT INTO book_removed (book_id) VALUES (?1)",
                    [book.as_bytes()],
                )?;
                remove_marked_books(transaction)
            })
            .await
            .unwrap();
    }

    async fn remove_file(&self, location: &str) {
        let root = self.root;
        let locations = [PathBuf::from(location)];
        self.database
            .write(move |transaction| {
                let books = remove_book_files(transaction, root, &locations)?;
                remove_books_without_files(transaction, &books)
            })
            .await
            .unwrap();
    }
}

fn rows(connection: &Connection, sql: &str) -> Vec<Vec<Value>> {
    let mut statement = connection.prepare(sql).unwrap();
    let columns = statement.column_count();
    statement
        .query_map([], |row| {
            (0..columns).map(|column| row.get(column)).collect()
        })
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

fn shared_fingerprint() -> Fingerprint {
    Fingerprint::pmf1([ImageEntry {
        crc32: 7,
        size: 100,
    }])
    .unwrap()
}

fn pages(content: u8) -> ContentDigest {
    PagesDigest::from([content; 32]).into()
}

fn v1() -> BookId {
    BookId::local(&shared_fingerprint())
}

fn split(content: u8) -> BookId {
    BookId::split(&shared_fingerprint(), &pages(content)).unwrap()
}

fn holding_two_contents() -> Disk {
    Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(THIRD_PAGES))),
    ])
}

#[tokio::test]
async fn files_a_book_nobody_else_holds_under_its_fingerprint_without_digesting_it() {
    let library = Library::open("identity-nobody-holds").await;
    let disk = holding_two_contents();

    let first = library.scan(&[library.holder()], &disk).await;
    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let again = library.scan(&[changed], &disk).await;

    assert_eq!((first, again, disk.reads()), (vec![v1()], vec![v1()], 0));
    assert_eq!(library.file_digest(HOLDER).await, (None, false));
}

#[tokio::test]
async fn merges_a_true_copy_and_keeps_both_digests() {
    let library = Library::open("identity-true-copy").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let copy = library.scan(&[library.newcomer()], &disk).await;

    let digest = Some(pages(HOLDER_PAGES).as_bytes().to_vec());
    assert_eq!((copy, disk.reads()), (vec![v1()], 2));
    assert_eq!(library.file_digest(HOLDER).await, (digest.clone(), true));
    assert_eq!(library.file_digest(NEWCOMER).await, (digest.clone(), true));
    assert_eq!(library.book_digest(v1()).await, digest);
}

#[tokio::test]
async fn files_a_different_book_as_a_split_in_its_own_series_leaving_the_holder_as_it_was() {
    let library = Library::open("identity-collision").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.seed_state(v1()).await;
    let before = library.state().await;

    let newcomer = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!(newcomer, [split(OTHER_PAGES)]);
    assert_eq!(library.book_at(HOLDER).await, v1());
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(library.series_title_of(v1()).await, FIRST_SERIES);
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
    assert_eq!(library.state().await, before);
    assert_eq!(
        library.book_digest(v1()).await,
        Some(pages(HOLDER_PAGES).as_bytes().to_vec())
    );
    assert_eq!(
        library.book_digest(split(OTHER_PAGES)).await,
        Some(pages(OTHER_PAGES).as_bytes().to_vec())
    );
}

#[tokio::test]
async fn splits_two_different_books_first_read_in_one_batch() {
    let library = Library::open("identity-one-batch").await;
    let disk = holding_two_contents();

    let ids = library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;

    assert_eq!(ids, [v1(), split(OTHER_PAGES)]);
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
}

#[tokio::test]
async fn gives_a_third_content_its_own_split_digesting_only_the_newcomer() {
    let library = Library::open("identity-third-content").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let reads = disk.reads();

    let third = library.scan(&[library.third()], &disk).await;

    assert_eq!((third, disk.reads() - reads), (vec![split(THIRD_PAGES)], 1));
    assert_eq!(
        library.series_title_of(split(THIRD_PAGES)).await,
        THIRD_SERIES
    );
}

#[tokio::test]
async fn files_a_second_copy_of_the_split_content_with_the_split() {
    let library = Library::open("identity-split-copy").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(OTHER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;

    let copy = library.scan(&[library.third()], &disk).await;

    assert_eq!(copy, [split(OTHER_PAGES)]);
    assert_eq!(library.book_at(THIRD).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn keeps_a_split_book_split_once_the_holder_s_last_file_is_gone() {
    let library = Library::open("identity-holder-gone").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(HOLDER).await;
    let reads = disk.reads();

    let unchanged = library.scan(&[library.newcomer()], &disk).await;
    let changed = library
        .scan(
            &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
            &disk,
        )
        .await;

    assert_eq!(unchanged, [split(OTHER_PAGES)]);
    assert_eq!(changed, [split(OTHER_PAGES)]);
    assert_eq!(disk.reads() - reads, 1);
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn removing_the_holder_no_longer_hides_a_different_newcomer() {
    let library = Library::open("identity-removed-holder").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(HOLDER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(NEWCOMER).await;
    library.remove_from_library(v1()).await;

    let identities = library
        .identify(&[library.newcomer(), library.third()], &disk)
        .await;

    let newcomer = library.newcomer();
    let copy = library.third();
    assert_eq!(
        identities.of(&newcomer.fingerprint, &newcomer.file),
        split(OTHER_PAGES)
    );
    assert_eq!(identities.of(&copy.fingerprint, &copy.file), v1());
    assert_eq!(
        identities.removed().iter().copied().collect::<Vec<_>>(),
        [v1()]
    );
}

#[tokio::test]
async fn a_removed_book_with_no_digest_still_hides_every_book_sharing_its_fingerprint() {
    let library = Library::open("identity-removed-unverified").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.remove_from_library(v1()).await;

    let identities = library.identify(&[library.newcomer()], &disk).await;

    let newcomer = library.newcomer();
    assert_eq!(identities.of(&newcomer.fingerprint, &newcomer.file), v1());
    assert!(identities.removed().contains(&v1()));
    assert_eq!(disk.reads(), 0);
}

#[tokio::test]
async fn an_unchanged_rescan_digests_nothing_again() {
    let library = Library::open("identity-unchanged-rescan").await;
    let disk = holding_two_contents();
    library
        .scan(
            &[library.holder(), library.newcomer(), library.third()],
            &disk,
        )
        .await;
    let reads = disk.reads();

    let again = library
        .scan(
            &[library.holder(), library.newcomer(), library.third()],
            &disk,
        )
        .await;

    assert_eq!(again, [v1(), split(OTHER_PAGES), split(THIRD_PAGES)]);
    assert_eq!(disk.reads() - reads, 0);
}

#[tokio::test]
async fn resolves_a_file_whose_content_changed_again() {
    let library = Library::open("identity-changed-file").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let copied = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);

    let changed = library
        .scan(
            &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
            &copied,
        )
        .await;

    assert_eq!((changed, copied.reads()), (vec![v1()], 1));
    assert_eq!(library.book_at(NEWCOMER).await, v1());
}

#[tokio::test]
async fn an_unreadable_newcomer_is_filed_provisionally_and_tried_again_on_its_next_read() {
    let library = Library::open("identity-unreadable").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Err(DigestFailure::Unreadable)),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let first = library.scan(&[library.newcomer()], &disk).await;
    let second = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!((first, second, disk.reads()), (vec![v1()], vec![v1()], 2));
    assert_eq!(library.file_digest(NEWCOMER).await, (None, false));
    assert_eq!(library.file_digest(HOLDER).await, (None, false));
    assert_eq!(library.book_digest(v1()).await, None);
}

#[tokio::test]
async fn a_damaged_or_unsupported_newcomer_is_tried_again_only_once_its_file_changes() {
    for failure in [DigestFailure::Damaged, DigestFailure::Unsupported] {
        let library = Library::open("identity-refused").await;
        let disk = Disk::holding(&[(HOLDER, Ok(pages(HOLDER_PAGES))), (NEWCOMER, Err(failure))]);
        library.scan(&[library.holder()], &disk).await;

        let first = library.scan(&[library.newcomer()], &disk).await;
        let unchanged = library.scan(&[library.newcomer()], &disk).await;
        let reads_unchanged = disk.reads();
        let changed = library
            .scan(
                &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
                &disk,
            )
            .await;

        assert_eq!((first, unchanged), (vec![v1()], vec![v1()]), "{failure:?}");
        assert_eq!((reads_unchanged, changed), (1, vec![v1()]), "{failure:?}");
        assert_eq!(disk.reads(), 2, "{failure:?}");
        assert_eq!(
            library.file_digest(NEWCOMER).await,
            (None, true),
            "{failure:?}"
        );
        assert_eq!(library.book_digest(v1()).await, None, "{failure:?}");
    }
}

#[tokio::test]
async fn files_the_newcomer_provisionally_while_the_holder_is_unreachable_and_verifies_it_later() {
    let library = Library::open("identity-unreachable-holder").await;
    let unplugged = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Unreachable)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &unplugged).await;

    let provisional = library.scan(&[library.newcomer()], &unplugged).await;
    let cached = (
        library.file_digest(NEWCOMER).await,
        library.book_digest(v1()).await,
    );
    let plugged_in = holding_two_contents();
    let verified = library.scan(&[library.newcomer()], &plugged_in).await;

    assert_eq!(provisional, [v1()]);
    assert_eq!(cached, ((None, false), None));
    assert_eq!(
        (verified, plugged_in.reads()),
        (vec![split(OTHER_PAGES)], 2)
    );
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
}

#[tokio::test]
async fn keeps_each_content_s_book_whichever_order_they_are_read_again() {
    let library = Library::open("identity-arrival-order").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.scan(&[library.newcomer()], &disk).await;

    let again = library
        .scan(
            &[
                library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS),
                library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS),
            ],
            &disk,
        )
        .await;

    assert_eq!(again, [split(OTHER_PAGES), v1()]);
    assert_eq!(library.book_at(HOLDER).await, v1());
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn recognises_a_split_book_whose_folder_was_renamed_as_the_same_book() {
    let library = Library::open("identity-renamed-split").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (RENAMED, Ok(pages(OTHER_PAGES))),
    ]);
    library
        .scan(
            &[library.in_folder(HOLDER), library.in_folder(NEWCOMER)],
            &disk,
        )
        .await;
    let series_before = library.series_id_of(split(OTHER_PAGES)).await;
    let renamed_book = library.in_folder(RENAMED);
    let identities = library
        .identify(std::slice::from_ref(&renamed_book), &disk)
        .await;
    let root = library.root;

    let (may_move, renames) = library
        .database
        .write(move |transaction| {
            let folders =
                BTreeSet::from([PathBuf::from(FIRST_SERIES), PathBuf::from(RENAMED_FOLDER)]);
            let scan = SeriesFolderScan {
                root,
                book_counts: folders.iter().map(|folder| (folder.clone(), 1)).collect(),
                folders: folders.clone(),
                unreadable_folders: Vec::new(),
                folder_ids: BTreeSet::from([renamed_book.series.id()]),
            };
            let proof = scan.prepare_rename_proof(transaction, &[PathBuf::from(NEWCOMER)])?;
            let may_move = (proof.may_move(split(OTHER_PAGES)), proof.may_move(v1()));
            let placements =
                record_verified_move_details(transaction, vec![renamed_book], &identities)?;
            let (folders_renamed, _) =
                proof.resolve_placements(placements, &BTreeSet::new(), &identities);
            for renamed in &folders_renamed {
                record_renamed_folder(transaction, renamed, &folders, &identities)?;
            }
            Ok((may_move, folders_renamed.len()))
        })
        .await
        .unwrap();
    library.remove_file(NEWCOMER).await;

    assert_eq!((may_move, renames), ((true, false), 1));
    assert_eq!(library.book_at(RENAMED).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_id_of(split(OTHER_PAGES)).await,
        series_before
    );
    assert_eq!(library.book_at(HOLDER).await, v1());
}
