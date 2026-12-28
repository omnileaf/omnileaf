use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_db::{
    Config, Database,
    catalog::{
        BookDetails, BookFile, DigestFailure, FileToIdentify, NewRoot, NewSeries, RescanBatch,
        RootId, RootKind, RootLocator, ScannedBook, add_root, identify_books, remove_book_files,
        remove_books_without_files, root_files,
    },
    store::{Store, reading_state},
};
use omnileaf_sync_proto::{BookId, ContentDigest, Fingerprint, ImageEntry, PagesDigest};
use omnileaf_testkit::ScratchFolder;

use super::{Known, KnownFile, Plan, ReadBook};
use crate::SystemClock;

const A: &str = "Sample Series 01/Volume 01.cbz";
const B: &str = "Sample Series 02/Volume 01.cbz";
const C: &str = "Sample Series 03/Volume 01.cbz";
const D: &str = "Sample Series 04/Volume 01.cbz";
const E: &str = "Sample Series 05/Volume 01.cbz";
const PROGRESS: u32 = 3;

struct Shelf {
    store: Store,
    root: RootId,
    disk: BTreeMap<PathBuf, Result<ContentDigest, DigestFailure>>,
    stamp: i64,
    _folder: ScratchFolder,
}

impl Shelf {
    async fn new(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let store = Store::new(
            Database::open(&Config {
                path: folder.path().join("library.sqlite"),
                backup_dir: folder.path().join("backups"),
                mmap_size_bytes: 0,
            })
            .unwrap(),
            SystemClock,
        );
        let root = store
            .database()
            .write(|transaction| {
                add_root(
                    transaction,
                    &NewRoot {
                        kind: RootKind::Linked,
                        locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                        added_at_ms: 0,
                    },
                )
            })
            .await
            .unwrap();
        Self {
            store,
            root,
            disk: BTreeMap::new(),
            stamp: 0,
            _folder: folder,
        }
    }

    async fn holder_and_split() -> Self {
        let mut shelf = Self::new("identity-sequence").await;
        shelf.put(A, Ok(pages(1)));
        shelf.put(B, Ok(pages(2)));
        shelf.read(&[A, B], &[]).await;
        shelf.expect(&[(A, v1()), (B, split(2))], &[]).await;
        shelf.set_progress(v1()).await;
        shelf
            .expect(&[(A, v1()), (B, split(2))], &[(v1(), PROGRESS)])
            .await;
        shelf
    }

    async fn expect(&self, files: &[(&str, BookId)], progress: &[(BookId, u32)]) {
        let mut placed = Vec::new();
        for location in [A, B, C, D, E] {
            if let Some(book) = self.book_at(location).await {
                placed.push((location, book));
            }
        }
        let mut started = Vec::new();
        for book in [v1(), split(2), split(3)] {
            if let Some(page) = self.progress(book).await {
                started.push((book, page));
            }
        }
        assert_eq!((placed.as_slice(), started.as_slice()), (files, progress));
    }

    fn put(&mut self, location: &str, content: Result<ContentDigest, DigestFailure>) {
        self.disk.insert(PathBuf::from(location), content);
    }

    async fn read(&mut self, locations: &[&str], gone: &[&str]) {
        self.read_with(locations, gone, |_| {}).await;
    }

    async fn read_with(
        &mut self,
        locations: &[&str],
        gone: &[&str],
        prepare: impl FnOnce(&mut RescanBatch),
    ) {
        self.stamp += 1;
        let mut reads = Vec::new();
        let mut plan = Plan::default();
        for location in gone {
            if let Some(book) = self.book_at(location).await {
                plan.note_gone(PathBuf::from(location), book);
            }
        }
        for location in locations {
            let book = scanned(self.root, location, self.stamp);
            let known = match self.book_at(location).await {
                Some(book) => Known::Changed(KnownFile {
                    book,
                    location: PathBuf::from(location),
                }),
                None => Known::NotYet,
            };
            reads.push(ReadBook {
                book: Ok(book),
                known,
            });
        }
        let files: Vec<FileToIdentify> = reads
            .iter()
            .filter_map(|read| read.book.as_ref().ok())
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect();
        let disk = self.disk.clone();
        let identities = self
            .store
            .database()
            .read(move |connection| {
                identify_books(connection, &files, |_, location: &Path, _| {
                    disk.get(location)
                        .copied()
                        .unwrap_or(Err(DigestFailure::Unreachable))
                })
            })
            .await
            .unwrap();
        let removed = identities.removed().clone();
        let mut recording = plan.sort(reads, &removed, identities);
        prepare(&mut recording);
        self.store
            .record_rescan_batch(recording, Arc::new(BTreeSet::new()))
            .await
            .unwrap();
        for location in gone {
            self.delete(location).await;
        }
    }

    async fn delete(&self, location: &str) {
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

    async fn set_progress(&self, book: BookId) {
        self.store
            .write(move |writer| writer.set_position(book, PROGRESS))
            .await
            .unwrap();
    }

    async fn forget_content_of(&self, book: BookId) {
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(
                    "UPDATE book SET pages_digest = NULL WHERE id = ?1",
                    [book.as_bytes()],
                )?;
                transaction.execute(
                    "UPDATE book_file SET pages_digest = NULL, pages_digest_rev = NULL
                     WHERE book_id = ?1",
                    [book.as_bytes()],
                )?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn remove_from_library(&self, book: BookId) {
        self.store
            .write(move |writer| writer.remove_books_from_library(&[book]))
            .await
            .unwrap();
    }

    async fn restore(&self, book: BookId) {
        self.store
            .write(move |writer| writer.restore_removed(&[book]))
            .await
            .unwrap();
    }

    async fn book_at(&self, location: &str) -> Option<BookId> {
        let location = PathBuf::from(location);
        let root = self.root;
        self.store
            .database()
            .read(move |connection| root_files(connection, root))
            .await
            .unwrap()
            .into_iter()
            .find(|file| file.location == location)
            .map(|file| file.book)
    }

    async fn content_of(&self, book: BookId) -> Option<ContentDigest> {
        self.store
            .database()
            .read(move |connection| {
                let mut statement =
                    connection.prepare("SELECT pages_digest FROM book WHERE id = ?1")?;
                let mut rows = statement.query([book.as_bytes()])?;
                Ok(match rows.next()? {
                    Some(row) => row.get::<_, Option<Vec<u8>>>(0)?,
                    None => None,
                })
            })
            .await
            .unwrap()
            .map(|bytes| PagesDigest::from(<[u8; 32]>::try_from(bytes).unwrap()).into())
    }

    async fn progress(&self, book: BookId) -> Option<u32> {
        self.store
            .database()
            .read(move |connection| reading_state(connection, book))
            .await
            .unwrap()
            .and_then(|state| state.position_page)
    }
}

fn scanned(root: RootId, location: &str, modified_at_ms: i64) -> ScannedBook {
    ScannedBook {
        series: NewSeries::local(location.split('/').next().unwrap(), 0).unwrap(),
        named_series: None,
        fingerprint: fingerprint(),
        title: "Volume 01".to_owned(),
        added_at_ms: 0,
        page_count: 1,
        details: Some(BookDetails::default()),
        file: BookFile {
            root,
            location: PathBuf::from(location),
            size_bytes: 100,
            modified_at_ms,
        },
        numbering: None,
        name_language: None,
    }
}

fn fingerprint() -> Fingerprint {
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
    BookId::local(&fingerprint())
}

fn split(content: u8) -> BookId {
    BookId::split(&fingerprint(), &pages(content)).unwrap()
}

#[tokio::test]
async fn invariant_progress_moves_with_a_file_settled_as_its_book_s_content() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.put(A, Ok(pages(3)));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(
            &[(A, split(3)), (B, split(2))],
            &[(v1(), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn keeps_a_file_as_it_was_when_its_book_is_first_read_before_an_early_batch_is_written() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.put(A, Ok(pages(3)));

    shelf
        .read_with(&[A], &[], RescanBatch::hand_nothing_over)
        .await;

    let as_before = [(A, v1()), (B, split(2))];
    shelf.expect(&as_before, &[(v1(), PROGRESS)]).await;

    shelf.read(&[A], &[]).await;

    shelf
        .expect(
            &[(A, split(3)), (B, split(2))],
            &[(v1(), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn invariant_an_unsettled_file_settling_takes_no_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.delete(A).await;
    shelf.expect(&[(B, split(2))], &[(v1(), PROGRESS)]).await;
    shelf.put(C, Err(DigestFailure::Unreachable));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(&[(B, split(2)), (C, v1())], &[(v1(), PROGRESS)])
        .await;
    shelf.put(C, Ok(pages(3)));

    shelf.read(&[C], &[]).await;

    shelf
        .expect(&[(B, split(2)), (C, split(3))], &[(v1(), PROGRESS)])
        .await;
}

#[tokio::test]
async fn invariant_a_file_not_settled_as_version_one_s_content_takes_no_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.delete(A).await;
    shelf.expect(&[(B, split(2))], &[(v1(), PROGRESS)]).await;
    shelf.put(C, Err(DigestFailure::Damaged));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(&[(B, split(2)), (C, v1())], &[(v1(), PROGRESS)])
        .await;
    shelf.put(C, Ok(pages(3)));

    shelf.read(&[C], &[]).await;

    shelf
        .expect(&[(B, split(2)), (C, split(3))], &[(v1(), PROGRESS)])
        .await;
}

#[tokio::test]
async fn a_shared_book_with_no_known_content_adopts_the_content_read_next() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.forget_content_of(v1()).await;
    shelf
        .expect(&[(A, v1()), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
    shelf.put(A, Ok(pages(2)));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(&[(A, v1()), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
    assert_eq!(shelf.content_of(v1()).await, Some(pages(2)));
}

#[tokio::test]
async fn invariant_a_file_no_other_shares_a_fingerprint_with_keeps_its_id_undigested() {
    let mut shelf = Shelf::new("identity-sequence-uncollided").await;
    shelf.put(A, Ok(pages(1)));
    shelf.read(&[A], &[]).await;
    shelf.set_progress(v1()).await;
    shelf.expect(&[(A, v1())], &[(v1(), PROGRESS)]).await;
    shelf.put(A, Ok(pages(3)));

    shelf.read(&[A], &[]).await;

    shelf.expect(&[(A, v1())], &[(v1(), PROGRESS)]).await;
    assert_eq!(shelf.content_of(v1()).await, None);
}

#[tokio::test]
async fn sequence_holder_overwritten_by_the_split_s_content_joins_the_split() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.put(A, Ok(pages(2)));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(&[(A, split(2)), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
}

#[tokio::test]
async fn sequence_holder_removed_overwritten_by_new_content_and_restored() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.remove_from_library(v1()).await;
    shelf.expect(&[(B, split(2))], &[(v1(), PROGRESS)]).await;
    shelf.put(A, Ok(pages(3)));

    shelf.read(&[A], &[]).await;
    shelf
        .expect(&[(A, split(3)), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
    shelf.restore(v1()).await;

    shelf
        .expect(&[(A, split(3)), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
}

#[tokio::test]
async fn sequence_split_content_moved_beside_an_unsettled_file_stays_its_book() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.set_progress(split(2)).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(C, Err(DigestFailure::Unreachable));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2)), (C, v1())],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(D, Ok(pages(2)));

    shelf.read(&[D], &[B]).await;

    shelf
        .expect(
            &[(A, v1()), (C, v1()), (D, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_holder_returns_while_new_content_is_provisional_under_version_one() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.delete(A).await;
    shelf.expect(&[(B, split(2))], &[(v1(), PROGRESS)]).await;
    shelf.put(C, Err(DigestFailure::Unreachable));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(&[(B, split(2)), (C, v1())], &[(v1(), PROGRESS)])
        .await;

    shelf.read(&[A], &[]).await;
    shelf
        .expect(&[(A, v1()), (B, split(2)), (C, v1())], &[(v1(), PROGRESS)])
        .await;
    shelf.put(C, Ok(pages(3)));
    shelf.read(&[C], &[]).await;

    shelf
        .expect(
            &[(A, v1()), (B, split(2)), (C, split(3))],
            &[(v1(), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_provisional_content_settles_before_the_holder_returns() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.delete(A).await;
    shelf.put(C, Err(DigestFailure::Unreachable));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(&[(B, split(2)), (C, v1())], &[(v1(), PROGRESS)])
        .await;
    shelf.put(C, Ok(pages(3)));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(&[(B, split(2)), (C, split(3))], &[(v1(), PROGRESS)])
        .await;

    shelf.read(&[A], &[]).await;

    shelf
        .expect(
            &[(A, v1()), (B, split(2)), (C, split(3))],
            &[(v1(), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_holder_overwritten_by_new_content_then_the_old_content_returning() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.put(A, Ok(pages(3)));
    shelf.read(&[A], &[]).await;
    shelf
        .expect(
            &[(A, split(3)), (B, split(2))],
            &[(v1(), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
    shelf.put(E, Ok(pages(1)));

    shelf.read(&[E], &[]).await;

    shelf
        .expect(
            &[(A, split(3)), (B, split(2)), (E, v1())],
            &[(v1(), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_a_damaged_copy_leaves_version_one_marked_with_the_holder_s_content() {
    let mut shelf = Shelf::new("identity-sequence-damaged-copy").await;
    shelf.put(A, Ok(pages(1)));
    shelf.read(&[A], &[]).await;
    shelf.expect(&[(A, v1())], &[]).await;
    shelf.set_progress(v1()).await;
    shelf.expect(&[(A, v1())], &[(v1(), PROGRESS)]).await;
    shelf.put(B, Err(DigestFailure::Damaged));

    shelf.read(&[B], &[]).await;

    shelf
        .expect(&[(A, v1()), (B, v1())], &[(v1(), PROGRESS)])
        .await;
    assert_eq!(shelf.content_of(v1()).await, Some(pages(1)));
    shelf.put(A, Ok(pages(3)));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(&[(A, split(3)), (B, v1())], &[(v1(), PROGRESS)])
        .await;
    assert_eq!(shelf.content_of(v1()).await, Some(pages(1)));
}

#[tokio::test]
async fn sequence_an_overwritten_holder_read_after_a_failure_still_takes_its_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.put(A, Err(DigestFailure::Unreadable));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(&[(A, v1()), (B, split(2))], &[(v1(), PROGRESS)])
        .await;
    shelf.put(A, Ok(pages(3)));

    shelf.read(&[A], &[]).await;

    shelf
        .expect(
            &[(A, split(3)), (B, split(2))],
            &[(v1(), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_a_split_s_only_file_overwritten_takes_the_split_s_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.set_progress(split(2)).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(B, Ok(pages(3)));

    shelf.read(&[B], &[]).await;

    shelf
        .expect(
            &[(A, v1()), (B, split(3))],
            &[(v1(), PROGRESS), (split(2), PROGRESS), (split(3), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_a_split_file_overwritten_beside_another_copy_leaves_the_split_its_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.set_progress(split(2)).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(C, Ok(pages(2)));
    shelf.read(&[C], &[]).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2)), (C, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(B, Ok(pages(3)));

    shelf.read(&[B], &[]).await;

    shelf
        .expect(
            &[(A, v1()), (B, split(3)), (C, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
}

#[tokio::test]
async fn sequence_a_split_file_overwritten_as_its_content_arrives_leaves_the_split_its_progress() {
    let mut shelf = Shelf::holder_and_split().await;
    shelf.set_progress(split(2)).await;
    shelf
        .expect(
            &[(A, v1()), (B, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
    shelf.put(B, Ok(pages(3)));
    shelf.put(C, Ok(pages(2)));

    shelf.read(&[B, C], &[]).await;

    shelf
        .expect(
            &[(A, v1()), (B, split(3)), (C, split(2))],
            &[(v1(), PROGRESS), (split(2), PROGRESS)],
        )
        .await;
}
