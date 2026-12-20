use std::{
    collections::{BTreeMap, BTreeSet, btree_map::Entry},
    path::{Path, PathBuf},
};

use omnileaf_db::catalog::{BookIdentities, RescanBatch, ScannedBook, StoredFile};
use omnileaf_sync_proto::BookId;

use crate::{
    FileChanges, SkippedType,
    file_stamp::FileStamp,
    library_layout::{FoundBook, Layout},
    saturating_u32::saturating_u32,
    scan_target::Target,
    unread_books::UnreadBooks,
    unreadable_book::{UnreadableBook, warn_unreadable},
};

pub(crate) struct ToRead {
    pub(crate) found: FoundBook,
    pub(crate) known: Known,
}

pub(crate) enum Known {
    NotYet,
    Changed(KnownFile),
    DetailsUnread(KnownFile),
    Unverified(KnownFile),
}

pub(crate) struct KnownFile {
    book: BookId,
    location: PathBuf,
}

pub(crate) struct Plan {
    changes: FileChanges,
    unread: UnreadBooks,
    gone: Vec<PathBuf>,
    gone_books: BTreeMap<BookId, u32>,
    replacing_root: bool,
    observe_unchanged: bool,
    pub(crate) unchanged: Vec<(PathBuf, BookId)>,
}

pub(crate) struct ReadBook {
    pub(crate) book: Result<ScannedBook, UnreadableBook>,
    pub(crate) known: Known,
}

pub(crate) struct Finished {
    pub(crate) changes: FileChanges,
    pub(crate) skipped_types: Vec<SkippedType>,
    pub(crate) gone: Vec<PathBuf>,
}

impl Plan {
    pub(crate) fn settling() -> Self {
        Self {
            changes: FileChanges::default(),
            unread: UnreadBooks::default(),
            gone: Vec::new(),
            gone_books: BTreeMap::new(),
            replacing_root: false,
            observe_unchanged: false,
            unchanged: Vec::new(),
        }
    }

    pub(crate) fn new(
        target: &Target,
        layout: Layout,
        stored: Vec<StoredFile>,
        root_was_replaced: bool,
    ) -> (Self, Vec<ToRead>) {
        let replacing_root = root_was_replaced && stored.iter().any(|file| !file.rename_eligible);
        let mut stored: BTreeMap<PathBuf, StoredFile> = stored
            .into_iter()
            .map(|file| (file.location.clone(), file))
            .collect();
        let mut to_read = Vec::new();
        let mut plan = Self {
            changes: FileChanges {
                unreadable_folders: Some(saturating_u32(layout.unreadable_folders.len())),
                ..FileChanges::default()
            },
            unread: UnreadBooks::default(),
            gone: Vec::new(),
            gone_books: BTreeMap::new(),
            replacing_root,
            observe_unchanged: root_was_replaced,
            unchanged: Vec::new(),
        };
        for found in layout.books {
            to_read.extend(plan.compare(target, found, &mut stored));
        }
        let unread = relative_to(&target.folder, &layout.unreadable_folders);
        for (location, file) in stored {
            if !unread
                .iter()
                .any(|unreadable| location.starts_with(unreadable))
            {
                if plan.replacing_root && !file.rename_eligible {
                    plan.gone.push(location);
                } else {
                    plan.note_gone(location, file.book);
                }
            }
        }
        (plan, to_read)
    }

    pub(crate) fn sort(
        &mut self,
        read: Vec<ReadBook>,
        removed: &BTreeSet<BookId>,
        identities: BookIdentities,
    ) -> RescanBatch {
        let mut recording = RescanBatch {
            replacing_root: self.replacing_root,
            scope_named_joins: self.observe_unchanged,
            ..RescanBatch::default()
        };
        for ReadBook { book, known } in read {
            let book = match book {
                Ok(book) => book,
                Err(unread) if unread.is_hidden() => {
                    self.leave_out(known);
                    continue;
                }
                Err(unread) => {
                    self.unread.count(&unread);
                    continue;
                }
            };
            let id = identities.of(&book.fingerprint, &book.file);
            if removed.contains(&id) {
                self.leave_out(known);
                continue;
            }
            match known {
                Known::Unverified(previous) => {
                    if previous.book != id {
                        one_more(&mut self.changes.updated);
                        recording.displaced.push(previous.book);
                    }
                    recording.scanned.push(book);
                }
                Known::DetailsUnread(kept) if kept.book == id => recording.scanned.push(book),
                Known::Changed(previous) | Known::DetailsUnread(previous) => {
                    one_more(&mut self.changes.updated);
                    if previous.book != id && identities.left_its_group_book(&book.file) {
                        recording.displaced.push(previous.book);
                    } else if previous.book != id {
                        recording.replaced.push((previous.book, id));
                    }
                    recording.scanned.push(book);
                }
                Known::NotYet if self.take_gone(id) => {
                    one_more(&mut self.changes.moved);
                    recording.moved.push(book);
                }
                Known::NotYet => {
                    one_more(&mut self.changes.added);
                    recording.scanned.push(book);
                }
            }
        }
        recording.identities = identities;
        recording
    }

    pub(crate) fn finish(self) -> Finished {
        Finished {
            changes: FileChanges {
                unreadable_books: Some(self.unread.unreadable),
                unsupported_books: Some(self.unread.unsupported),
                ..self.changes
            },
            skipped_types: self.unread.skipped.into(),
            gone: self.gone,
        }
    }

    pub(crate) fn gone(&self) -> &[PathBuf] {
        &self.gone
    }

    pub(crate) fn keep_pending(&mut self, folders: &BTreeSet<PathBuf>) {
        self.gone
            .retain(|file| !folders.contains(crate::placement::series_location(file)));
    }

    fn compare(
        &mut self,
        target: &Target,
        found: FoundBook,
        stored: &mut BTreeMap<PathBuf, StoredFile>,
    ) -> Option<ToRead> {
        let location = match found.path.strip_prefix(&target.folder) {
            Ok(location) => location.to_path_buf(),
            Err(outside) => {
                self.unread.count(&outside.into());
                return None;
            }
        };
        let known = stored.remove(&location);
        match FileStamp::read(&target.storage, &found.path) {
            Ok(stamp) => {
                let unchanged = if self.observe_unchanged {
                    known
                        .as_ref()
                        .map(|file| (file.location.clone(), file.book))
                } else {
                    None
                };
                if let Some(known) = Known::of(known, location, stamp, self.replacing_root) {
                    Some(ToRead { found, known })
                } else {
                    if let Some(file) = unchanged {
                        self.unchanged.push(file);
                    }
                    None
                }
            }
            Err(error) => {
                warn_unreadable(&found, &error);
                self.unread.count(&error);
                None
            }
        }
    }

    fn leave_out(&mut self, hidden: Known) {
        match hidden {
            Known::Changed(file) | Known::DetailsUnread(file) => {
                self.note_gone(file.location, file.book);
            }
            Known::Unverified(file) => self.gone.push(file.location),
            Known::NotYet => {}
        }
    }

    fn note_gone(&mut self, location: PathBuf, book: BookId) {
        let files = self.gone_books.entry(book).or_insert(0);
        *files = files.saturating_add(1);
        self.gone.push(location);
    }

    fn take_gone(&mut self, book: BookId) -> bool {
        let Entry::Occupied(mut files) = self.gone_books.entry(book) else {
            return false;
        };
        let left = files.get().saturating_sub(1);
        if left == 0 {
            files.remove();
        } else {
            files.insert(left);
        }
        true
    }
}

impl Known {
    pub(crate) const fn settling(book: BookId, location: PathBuf) -> Self {
        Self::Changed(KnownFile { book, location })
    }

    fn of(
        stored: Option<StoredFile>,
        location: PathBuf,
        stamp: FileStamp,
        substituted: bool,
    ) -> Option<Self> {
        let Some(file) = stored else {
            return Some(Self::NotYet);
        };
        let known = KnownFile {
            book: file.book,
            location,
        };
        if substituted && !file.rename_eligible {
            return Some(Self::Unverified(known));
        }
        if FileStamp::from(&file) != stamp {
            return Some(Self::Changed(known));
        }
        (!file.has_details || !file.rename_eligible).then_some(Self::DetailsUnread(known))
    }
}

impl From<&StoredFile> for FileStamp {
    fn from(file: &StoredFile) -> Self {
        Self {
            size_bytes: file.size_bytes,
            modified_at_ms: file.modified_at_ms,
        }
    }
}

fn relative_to(folder: &Path, paths: &[PathBuf]) -> Vec<PathBuf> {
    paths
        .iter()
        .filter_map(|path| path.strip_prefix(folder).ok())
        .map(Path::to_path_buf)
        .collect()
}

fn one_more(count: &mut Option<u32>) {
    *count = Some(count.unwrap_or(0).saturating_add(1));
}

#[cfg(test)]
mod identity_sequences;

#[cfg(test)]
mod tests {
    use omnileaf_db::{
        Config, Database,
        catalog::{
            BookDetails, BookFile, DigestFailure, FileToIdentify, NewRoot, NewSeries, RootId,
            RootKind, RootLocator, add_root, identify_books, record_identified_books,
            remove_book_files, remove_books_without_files,
        },
        store::{Store, reading_state},
    };
    use omnileaf_sync_proto::{ContentDigest, Fingerprint, ImageEntry, PagesDigest};
    use std::sync::Arc;

    use omnileaf_testkit::ScratchFolder;

    use super::*;
    use crate::SystemClock;

    const HOLDER: &str = "Sample Series 01/Volume 01.cbz";
    const SPLIT: &str = "Sample Series 02/Volume 01.cbz";
    const MOVED: &str = "Sample Series 03/Volume 01.cbz";

    #[tokio::test]
    async fn counts_a_split_book_found_in_another_place_as_moved() {
        assert_eq!(moved_split_book(false).await, (1, 0, Some(1)));
    }

    #[tokio::test]
    async fn counts_a_split_book_found_in_another_place_as_moved_once_its_holder_is_gone() {
        assert_eq!(moved_split_book(true).await, (1, 0, Some(1)));
    }

    #[tokio::test]
    async fn takes_no_reading_state_from_the_holder_when_a_provisional_copy_turns_out_different() {
        let folder = ScratchFolder::new("provisional-copy-split");
        let database = Database::open(&Config {
            path: folder.path().join("library.sqlite"),
            backup_dir: folder.path().join("backups"),
            mmap_size_bytes: 0,
        })
        .unwrap();
        let root = database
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
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        database
            .write(move |transaction| {
                let identities = identify_books(transaction, &to_identify(&first), |_, _| {
                    Err(DigestFailure::Unreachable)
                })?;
                record_identified_books(transaction, &first, &identities)
            })
            .await
            .unwrap();
        let again = book(root, SPLIT);
        let files = to_identify(std::slice::from_ref(&again));
        let identities = database
            .read(move |connection| identify_books(connection, &files, digest))
            .await
            .unwrap();
        let holder = BookId::local(&again.fingerprint);
        let mut plan = Plan {
            changes: FileChanges::default(),
            unread: UnreadBooks::default(),
            gone: Vec::new(),
            gone_books: BTreeMap::new(),
            replacing_root: false,
            observe_unchanged: false,
            unchanged: Vec::new(),
        };

        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(again),
                known: Known::DetailsUnread(KnownFile {
                    book: holder,
                    location: PathBuf::from(SPLIT),
                }),
            }],
            &BTreeSet::new(),
            identities,
        );

        assert_eq!(
            (recording.replaced, recording.displaced),
            (Vec::new(), vec![holder])
        );
    }

    #[tokio::test]
    async fn moves_a_holder_file_overwritten_by_a_split_s_content_to_that_split_with_no_state() {
        let overwritten = overwrite_the_holder_s_only_file(2).await;

        assert_eq!(overwritten, (Some(3), None, false, true));
    }

    #[tokio::test]
    async fn carries_the_holder_s_state_to_a_new_split_when_its_only_file_is_overwritten() {
        let overwritten = overwrite_the_holder_s_only_file(3).await;

        assert_eq!(overwritten, (Some(3), Some(3), false, true));
    }

    async fn overwrite_the_holder_s_only_file(
        content: u8,
    ) -> (Option<u32>, Option<u32>, bool, bool) {
        let folder = ScratchFolder::new("overwritten-holder-file");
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
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        store
            .database()
            .write(move |transaction| {
                let identities = identify_books(transaction, &to_identify(&first), digest)?;
                record_identified_books(transaction, &first, &identities)
            })
            .await
            .unwrap();
        let mut overwritten = book(root, HOLDER);
        overwritten.file.modified_at_ms = 1;
        let holder = BookId::local(&overwritten.fingerprint);
        let split = BookId::split(&overwritten.fingerprint, &pages(content)).unwrap();
        store
            .write(move |writer| writer.set_position(holder, 3))
            .await
            .unwrap();
        let files = to_identify(std::slice::from_ref(&overwritten));
        let identities = store
            .database()
            .read(move |connection| {
                identify_books(connection, &files, move |_, _| Ok(pages(content)))
            })
            .await
            .unwrap();
        let mut plan = Plan {
            changes: FileChanges::default(),
            unread: UnreadBooks::default(),
            gone: Vec::new(),
            gone_books: BTreeMap::new(),
            replacing_root: false,
            observe_unchanged: false,
            unchanged: Vec::new(),
        };
        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(overwritten),
                known: Known::Changed(KnownFile {
                    book: holder,
                    location: PathBuf::from(HOLDER),
                }),
            }],
            &BTreeSet::new(),
            identities,
        );

        store
            .record_rescan_batch(recording, Arc::new(BTreeSet::new()))
            .await
            .unwrap();

        store
            .database()
            .read(move |connection| {
                let holder_row: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM book WHERE id = ?1)",
                    [holder.as_bytes()],
                    |row| row.get(0),
                )?;
                let kept: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM kept_book_pages WHERE book_id = ?1)",
                    [holder.as_bytes()],
                    |row| row.get(0),
                )?;
                Ok((
                    reading_state(connection, holder)?.and_then(|state| state.position_page),
                    reading_state(connection, split)?.and_then(|state| state.position_page),
                    holder_row,
                    kept,
                ))
            })
            .await
            .unwrap()
    }

    async fn moved_split_book(holder_gone: bool) -> (usize, usize, Option<u32>) {
        let folder = ScratchFolder::new("split-book-moved");
        let database = Database::open(&Config {
            path: folder.path().join("library.sqlite"),
            backup_dir: folder.path().join("backups"),
            mmap_size_bytes: 0,
        })
        .unwrap();
        let root = database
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
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        let recorded = first.clone();
        database
            .write(move |transaction| {
                let identities = identify_books(transaction, &to_identify(&recorded), digest)?;
                record_identified_books(transaction, &recorded, &identities)
            })
            .await
            .unwrap();
        if holder_gone {
            database
                .write(move |transaction| {
                    let books = remove_book_files(transaction, root, &[PathBuf::from(HOLDER)])?;
                    remove_books_without_files(transaction, &books)
                })
                .await
                .unwrap();
        }
        let moved = book(root, MOVED);
        let files = to_identify(std::slice::from_ref(&moved));
        let identities = database
            .read(move |connection| identify_books(connection, &files, digest))
            .await
            .unwrap();
        let split = BookId::split(&moved.fingerprint, &pages(2)).unwrap();
        let mut plan = Plan {
            changes: FileChanges::default(),
            unread: UnreadBooks::default(),
            gone: vec![PathBuf::from(SPLIT)],
            gone_books: BTreeMap::from([(split, 1)]),
            replacing_root: false,
            observe_unchanged: false,
            unchanged: Vec::new(),
        };

        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(moved),
                known: Known::NotYet,
            }],
            &BTreeSet::new(),
            identities,
        );

        (
            recording.moved.len(),
            recording.scanned.len(),
            plan.changes.moved,
        )
    }

    fn digest(_: RootId, location: &Path) -> Result<ContentDigest, DigestFailure> {
        match location.to_str() {
            Some(HOLDER) => Ok(pages(1)),
            Some(SPLIT | MOVED) => Ok(pages(2)),
            _ => Err(DigestFailure::Unreachable),
        }
    }

    fn pages(content: u8) -> ContentDigest {
        PagesDigest::from([content; 32]).into()
    }

    fn to_identify(books: &[ScannedBook]) -> Vec<FileToIdentify> {
        books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect()
    }

    fn book(root: RootId, location: &str) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(location.split('/').next().unwrap(), 0).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: 7,
                size: 100,
            }])
            .unwrap(),
            title: "Volume 01".to_owned(),
            added_at_ms: 0,
            page_count: 1,
            details: BookDetails::default(),
            file: BookFile {
                root,
                location: PathBuf::from(location),
                size_bytes: 100,
                modified_at_ms: 0,
            },
            numbering: None,
            name_language: None,
        }
    }
}
