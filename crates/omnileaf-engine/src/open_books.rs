use std::{
    collections::{HashMap, VecDeque},
    io,
    ops::{Deref, DerefMut},
    sync::{
        Arc, Condvar, Mutex, MutexGuard, PoisonError, RwLock, Weak,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};

use omnileaf_formats::{
    Book, Damage, Details, FileVersion, FormatError, Limits, StoredFile,
    salvage_book_and_details_in,
};
use omnileaf_imaging::BookSideBorders;
use omnileaf_sync_proto::BookId;

use crate::{
    PageCrop, PagePath,
    file_in_storage::{FileInStorage, FileSource},
    network_share::CloudApp,
    pages::ServedPage,
};

/// How many books stay open at once, enough to go back and forth between a few without reading their archives' directories again.
const KEPT_OPEN: usize = 4;
const SCAN_WAIT: Duration = Duration::from_millis(10);
const READER_QUIET: Duration = Duration::from_millis(150);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) struct BookFileAt {
    pub(crate) book: BookId,
    pub(crate) rev: u32,
}

#[derive(Clone)]
pub(crate) struct OpenBook {
    pub(crate) file: BookFileAt,
    pub(crate) page_count: usize,
    pub(crate) damage: Option<Damage>,
    archive: Arc<OpenArchive>,
}

type FolderPages = Mutex<HashMap<usize, Option<Weak<ServedPage>>>>;

struct OpenArchive {
    source: FileSource,
    app: Option<CloudApp>,
    file: Option<StoredFile>,
    book: Mutex<Book>,
    side_borders: Mutex<Option<BookSideBorders>>,
    size_scan: Option<SizeScanMode>,
    version: Option<FileVersion>,
    details: Option<Details>,
    active: AtomicBool,
    displaced: AtomicBool,
    replacement: AtomicBool,
    /// Whether it was opened only because a read of the copy before it failed, which that copy may have got over since.
    follows_failure: AtomicBool,
    verification: ContentVerification,
    folder_pages: Option<FolderPages>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ContentVerification {
    Catalog,
    Fingerprint,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct PageAt {
    pub(crate) path: PagePath,
    pub(crate) index: usize,
}

#[derive(Default)]
pub(crate) struct LastOpened(RwLock<Option<BookFileAt>>);

impl LastOpened {
    pub(crate) fn record(&self, file: BookFileAt) {
        *self.0.write().unwrap_or_else(PoisonError::into_inner) = Some(file);
    }

    pub(crate) fn is_other_than(&self, file: BookFileAt) -> bool {
        self.0
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .is_some_and(|last| last != file)
    }
}

/// The books opened last, most recent first.
#[derive(Default)]
pub(crate) struct OpenBooks(Mutex<OpenBookCache>);

#[derive(Default)]
struct OpenBookCache {
    recent: VecDeque<OpenBook>,
    live: Vec<LiveArchive>,
}

pub(crate) struct LiveArchive {
    pub(crate) file: BookFileAt,
    page_count: usize,
    damage: Option<Damage>,
    archive: Weak<OpenArchive>,
}

impl OpenArchive {
    fn is_lost(&self) -> bool {
        self.file.as_ref().is_some_and(StoredFile::is_lost)
    }

    /// Whether `newer` holds other bytes, taken as so unless this one was only opened again because a read of it failed.
    fn is_replaced_by(&self, newer: &Self) -> bool {
        let follows_failure = self.is_lost() || newer.follows_failure.load(Ordering::Acquire);
        !follows_failure || self.details != newer.details
    }
}

impl LiveArchive {
    pub(crate) fn upgrading(&self) -> Option<OpenBook> {
        Some(OpenBook {
            file: self.file,
            page_count: self.page_count,
            damage: self.damage,
            archive: self.archive.upgrade()?,
        })
    }
}

impl OpenBook {
    pub(crate) fn downgrade(&self) -> LiveArchive {
        LiveArchive {
            file: self.file,
            page_count: self.page_count,
            damage: self.damage,
            archive: Arc::downgrade(&self.archive),
        }
    }

    pub(crate) fn open(file: BookFileAt, stored: &FileInStorage) -> Result<Self, FormatError> {
        Self::open_with(file, stored, ContentVerification::Catalog)
    }

    fn open_with(
        file: BookFileAt,
        stored: &FileInStorage,
        verification: ContentVerification,
    ) -> Result<Self, FormatError> {
        let (book, details) = match verification {
            ContentVerification::Catalog => {
                let (book, details) =
                    salvage_book_and_details_in(&stored.storage, &stored.path, &Limits::default())?;
                (book, Some(details))
            }
            ContentVerification::Fingerprint => (stored.open(Some(file.book))?, None),
        };
        let folder_pages = matches!(book, Book::Folder(_)).then(Mutex::default);
        let version = match &book {
            Book::SevenZip(archive) => archive.file_version().cloned(),
            _ => None,
        };
        Ok(Self {
            file,
            page_count: book.pages().len(),
            damage: book.damage(),
            archive: Arc::new(OpenArchive {
                source: stored.source(),
                app: stored.app.clone(),
                file: book.file().cloned(),
                size_scan: SizeScanMode::for_book(&book),
                book: Mutex::new(book),
                side_borders: Mutex::default(),
                version,
                details,
                active: AtomicBool::new(false),
                displaced: AtomicBool::new(false),
                replacement: AtomicBool::new(false),
                follows_failure: AtomicBool::new(false),
                verification,
                folder_pages,
            }),
        })
    }

    fn following_failure(self, follows_failure: bool) -> Self {
        self.archive
            .follows_failure
            .store(follows_failure, Ordering::Release);
        self
    }

    pub(crate) fn is_from(&self, source: &FileInStorage) -> bool {
        self.archive.source.matches(source)
    }

    /// Whether the open copy still lies where `source` finds it, however often its folder's storage was opened again since.
    pub(crate) fn is_at(&self, source: &FileInStorage) -> bool {
        self.archive.source.is_at(source)
    }

    pub(crate) fn app(&self) -> Option<&CloudApp> {
        self.archive.app.as_ref()
    }

    pub(crate) fn is_folder(&self) -> bool {
        self.archive.folder_pages.is_some()
    }

    pub(crate) fn note_folder_page(&self, index: usize, served: &Arc<ServedPage>) {
        if let Some(pages) = &self.archive.folder_pages {
            let mut pages = pages.lock().unwrap_or_else(PoisonError::into_inner);
            let served = Arc::downgrade(served);
            pages
                .entry(index)
                .and_modify(|first| {
                    if first.as_ref().is_some_and(|first| !first.ptr_eq(&served)) {
                        *first = None;
                    }
                })
                .or_insert(Some(served));
        }
    }

    pub(crate) fn served_folder_page(&self, index: usize) -> Option<Arc<ServedPage>> {
        self.archive
            .folder_pages
            .as_ref()?
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&index)?
            .as_ref()?
            .upgrade()
    }

    pub(crate) fn size_scan(&self) -> Option<&SizeScanMode> {
        self.archive.size_scan.as_ref()
    }

    pub(crate) fn version(&self) -> Option<&FileVersion> {
        self.archive.version.as_ref()
    }

    /// Whether the book is still as it was when it was opened, as far as the storage can tell without listing a folder.
    fn is_unchanged_in(&self, stored: &FileInStorage) -> bool {
        let FileInStorage { storage, path, .. } = stored;
        if let Some(known) = self.version() {
            return storage
                .file_version(path)
                .is_ok_and(|current| current.as_ref() == Some(known));
        }
        match storage.details_now(path) {
            Ok(now) => now.is_none() || now == self.archive.details,
            Err(error) => error.kind() != io::ErrorKind::NotFound,
        }
    }

    /// Whether a read of the book's file failed, after which no page of it can be read until it is opened again.
    fn is_lost(&self) -> bool {
        self.archive.is_lost()
    }

    /// Whether this copy was opened afresh only because a read of `before` failed.
    pub(crate) fn reopens(&self, before: &Self) -> bool {
        !Arc::ptr_eq(&self.archive, &before.archive)
            && !before.archive.is_replaced_by(&self.archive)
    }

    pub(crate) fn is_displaced(&self) -> bool {
        self.archive.displaced.load(Ordering::Acquire)
    }

    pub(crate) fn is_replacement(&self) -> bool {
        self.archive.replacement.load(Ordering::Acquire)
    }

    pub(crate) fn matches_catalog_stamp(&self, stamp: Option<(u64, i64)>) -> bool {
        self.size_scan().is_none()
            || stamp
                .zip(self.version())
                .is_none_or(|((size, modified), version)| {
                    version.size_bytes() == size
                        && crate::clock::stored_ms(version.modified_at()) == modified
                })
    }

    pub(crate) fn mark_replacement(&self) -> bool {
        !self.archive.replacement.swap(true, Ordering::AcqRel)
    }

    #[cfg(test)]
    pub(crate) fn force_exclusive_scan(&mut self, foreground: Arc<ForegroundReads>) {
        Arc::get_mut(&mut self.archive).unwrap().size_scan =
            Some(SizeScanMode::Exclusive(foreground));
    }

    pub(crate) fn page(&self, index: u32) -> Option<PageAt> {
        let at = usize::try_from(index)
            .ok()
            .filter(|at| *at < self.page_count)?;
        Some(PageAt {
            path: PagePath {
                book: self.file.book,
                rev: self.file.rev,
                index,
                crop: PageCrop::Whole,
            },
            index: at,
        })
    }

    #[cfg(test)]
    pub(crate) fn archive_is_locked(&self) -> bool {
        matches!(
            self.archive.book.try_lock(),
            Err(std::sync::TryLockError::WouldBlock)
        )
    }

    pub(crate) fn lock(&self) -> LockedBook<'_> {
        let reading = self.reserve_foreground_read();
        LockedBook {
            book: self
                .archive
                .book
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
            _reading: reading,
        }
    }

    pub(crate) fn reserve_foreground_read(&self) -> Option<ForegroundRead> {
        match self.size_scan() {
            Some(SizeScanMode::Exclusive(foreground)) => Some(foreground.begin()),
            Some(SizeScanMode::Concurrent) | None => None,
        }
    }

    pub(crate) fn lock_for_exclusive_scan(
        &self,
        start: ScanStart,
        cancelled: &dyn Fn() -> bool,
    ) -> Option<MutexGuard<'_, Book>> {
        let Some(SizeScanMode::Exclusive(foreground)) = self.size_scan() else {
            return None;
        };
        foreground.lock_when_idle(&self.archive.book, start, cancelled)
    }

    pub(crate) fn side_borders_once<E>(
        &self,
        measure: impl FnOnce() -> Result<BookSideBorders, E>,
    ) -> Result<BookSideBorders, E> {
        let mut settled = self
            .archive
            .side_borders
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(book) = *settled {
            return Ok(book);
        }
        let book = measure()?;
        *settled = Some(book);
        Ok(book)
    }
}

#[derive(Clone)]
pub(crate) enum SizeScanMode {
    Concurrent,
    Exclusive(Arc<ForegroundReads>),
}

impl SizeScanMode {
    fn for_book(book: &Book) -> Option<Self> {
        if book.can_scan_solid_in_background() {
            Some(Self::Concurrent)
        } else if book.is_solid_seven_zip() {
            Some(Self::Exclusive(Arc::default()))
        } else {
            None
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) enum ScanStart {
    WhenIdle,
    AfterQuiet,
}

#[derive(Default)]
pub(crate) struct ForegroundReads {
    readers: AtomicUsize,
    changed: Mutex<Option<Instant>>,
    idle: Condvar,
    #[cfg(test)]
    demanded: tokio::sync::Notify,
}

impl ForegroundReads {
    fn begin(self: &Arc<Self>) -> ForegroundRead {
        let _change = self.changed.lock().unwrap_or_else(PoisonError::into_inner);
        self.readers.fetch_add(1, Ordering::Release);
        #[cfg(test)]
        self.demanded.notify_one();
        ForegroundRead(Arc::clone(self))
    }

    #[cfg(test)]
    pub(crate) async fn until_wanted(&self) {
        while !self.is_wanted() {
            self.demanded.notified().await;
        }
    }

    pub(crate) fn is_wanted(&self) -> bool {
        self.readers.load(Ordering::Acquire) != 0
    }

    fn lock_when_idle<'a>(
        &self,
        book: &'a Mutex<Book>,
        start: ScanStart,
        cancelled: &dyn Fn() -> bool,
    ) -> Option<MutexGuard<'a, Book>> {
        let mut change = self.changed.lock().unwrap_or_else(PoisonError::into_inner);
        while !cancelled() {
            let quiet = match start {
                ScanStart::WhenIdle => true,
                ScanStart::AfterQuiet => change.is_none_or(|last| last.elapsed() >= READER_QUIET),
            };
            if !self.is_wanted() && quiet {
                return Some(book.lock().unwrap_or_else(PoisonError::into_inner));
            }
            (change, _) = self
                .idle
                .wait_timeout(change, SCAN_WAIT)
                .unwrap_or_else(PoisonError::into_inner);
        }
        None
    }
}

pub(crate) struct ForegroundRead(Arc<ForegroundReads>);

impl Drop for ForegroundRead {
    fn drop(&mut self) {
        let mut change = self
            .0
            .changed
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if self.0.readers.fetch_sub(1, Ordering::Release) == 1 {
            *change = Some(Instant::now());
            self.0.idle.notify_all();
        }
    }
}

/// The archive lock releases before its foreground claim, so an exclusive scan only sees idle once the archive is unlocked.
pub(crate) struct LockedBook<'a> {
    book: MutexGuard<'a, Book>,
    _reading: Option<ForegroundRead>,
}

impl Deref for LockedBook<'_> {
    type Target = Book;

    fn deref(&self) -> &Book {
        &self.book
    }
}

impl DerefMut for LockedBook<'_> {
    fn deref_mut(&mut self) -> &mut Book {
        &mut self.book
    }
}

impl OpenBooks {
    /// The book if it is still in the cache, which makes it the most recently used.
    pub(crate) fn get(&self, file: BookFileAt) -> Option<OpenBook> {
        let mut state = self.state();
        let position = state
            .recent
            .iter()
            .position(|book| book.file == file && !book.is_lost())?;
        let book = state.recent.remove(position)?;
        state.recent.push_front(book.clone());
        Some(book)
    }

    #[cfg(test)]
    pub(crate) fn open(
        &self,
        file: BookFileAt,
        stored: &FileInStorage,
    ) -> Result<OpenBook, FormatError> {
        let book = self.current_file(file, stored)?;
        Ok(self.activate(book).0)
    }

    pub(crate) fn current_file(
        &self,
        file: BookFileAt,
        stored: &FileInStorage,
    ) -> Result<OpenBook, FormatError> {
        let follows_failure = self.state().is_lost(file);
        let current = self.get(file).or_else(|| self.state().current_solid(file));
        if let Some(book) = current.filter(|book| {
            book.archive.verification == ContentVerification::Catalog
                && book.is_from(stored)
                && book.is_unchanged_in(stored)
        }) {
            return Ok(book);
        }
        Ok(OpenBook::open(file, stored)?.following_failure(follows_failure))
    }

    pub(crate) fn catalog_file(
        &self,
        file: BookFileAt,
        stored: &FileInStorage,
        use_checked_open: bool,
    ) -> Result<OpenBook, FormatError> {
        if use_checked_open {
            let follows_failure = self.state().is_lost(file);
            let opened = OpenBook::open_with(file, stored, ContentVerification::Fingerprint)?;
            return Ok(opened.following_failure(follows_failure));
        }
        self.current_file(file, stored)
    }

    pub(crate) fn prepare(
        &self,
        file: BookFileAt,
        stored: &FileInStorage,
        version: &FileVersion,
    ) -> Result<OpenBook, FormatError> {
        let live = self.state().verified(file, &stored.source(), version);
        if let Some(book) = live {
            return Ok(book);
        }
        let opened = OpenBook::open(file, stored)?;
        Ok(self.state().share(opened))
    }

    pub(crate) fn differs_from_open_version(&self, opened: &OpenBook) -> bool {
        self.state()
            .current_solid(opened.file)
            .is_some_and(|old| !Arc::ptr_eq(&old.archive, &opened.archive))
    }

    pub(crate) fn activate(&self, opened: OpenBook) -> (OpenBook, bool) {
        let mut state = self.state();
        let opened = state.share(opened);
        let mut replaced = false;
        for old in state.recent.iter().filter(|old| old.file == opened.file) {
            if !Arc::ptr_eq(&old.archive, &opened.archive) {
                old.archive.active.store(false, Ordering::Release);
                old.archive.displaced.store(true, Ordering::Release);
                replaced |= old.archive.is_replaced_by(&opened.archive);
            }
        }
        for old in state.live.iter().filter(|old| old.file == opened.file) {
            if let Some(old) = old.archive.upgrade()
                && !Arc::ptr_eq(&old, &opened.archive)
                && old.active.swap(false, Ordering::AcqRel)
            {
                old.displaced.store(true, Ordering::Release);
                replaced |= old.is_replaced_by(&opened.archive);
            }
        }
        opened.archive.active.store(true, Ordering::Release);
        opened.archive.displaced.store(false, Ordering::Release);
        if replaced {
            opened.archive.replacement.store(true, Ordering::Release);
        }
        state.recent.retain(|book| book.file != opened.file);
        state.recent.push_front(opened.clone());
        state.recent.truncate(KEPT_OPEN);
        (opened, replaced)
    }

    #[cfg(test)]
    pub(crate) fn keep(&self, opened: OpenBook) {
        self.activate(opened);
    }

    fn state(&self) -> MutexGuard<'_, OpenBookCache> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl OpenBookCache {
    fn is_lost(&self, file: BookFileAt) -> bool {
        let live = self.live.iter().filter_map(LiveArchive::upgrading);
        self.recent
            .iter()
            .cloned()
            .chain(live)
            .any(|book| book.file == file && !book.is_displaced() && book.is_lost())
    }

    fn current_solid(&self, file: BookFileAt) -> Option<OpenBook> {
        self.live
            .iter()
            .filter(|live| live.file == file)
            .filter_map(LiveArchive::upgrading)
            .filter(|book| !book.is_lost())
            .find(|book| book.archive.active.load(Ordering::Acquire))
    }

    fn verified(
        &self,
        file: BookFileAt,
        source: &FileSource,
        version: &FileVersion,
    ) -> Option<OpenBook> {
        self.live
            .iter()
            .filter(|live| live.file == file)
            .filter_map(LiveArchive::upgrading)
            .filter(|book| !book.is_lost())
            .find(|book| &book.archive.source == source && book.version() == Some(version))
    }

    fn share(&mut self, opened: OpenBook) -> OpenBook {
        if opened.archive.verification == ContentVerification::Fingerprint
            || opened.size_scan().is_none()
        {
            return opened;
        }
        self.live.retain(|live| live.archive.strong_count() > 0);
        let live = match opened.version() {
            Some(version) => self.verified(opened.file, &opened.archive.source, version),
            None => self.current_solid(opened.file).filter(|book| {
                book.archive.source == opened.archive.source && book.version().is_none()
            }),
        };
        if let Some(book) = live {
            return book;
        }
        self.live.push(opened.downgrade());
        opened
    }
}

#[cfg(test)]
mod tests {
    use std::{fs::File, path::Path};

    use omnileaf_formats::{Entry, LocalStorage, Storage, Wear};
    use omnileaf_testkit::{ArchiveEntry, Compression, ScratchFolder, cbz, incompressible_bytes};

    use super::*;

    const PAGE_BYTES: usize = 70_000;

    #[derive(Clone, Debug, Default)]
    struct Card(Arc<AtomicBool>);

    impl Wear for Card {
        fn read(&self, _: std::ops::Range<u64>) -> io::Result<()> {
            if self.0.load(Ordering::SeqCst) {
                return Err(io::Error::other("the card was pulled out"));
            }
            Ok(())
        }
    }

    impl Storage for Card {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            LocalStorage.entries(folder)
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            LocalStorage.details(path)
        }

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
            Ok(StoredFile::worn_out(
                File::open(file)?,
                Arc::new(self.clone()),
            ))
        }
    }

    #[test]
    fn takes_no_book_for_replaced_whose_old_copy_was_read_while_it_opened_again() {
        let entries: Vec<ArchiveEntry> = (0..3)
            .map(|page| ArchiveEntry {
                name: format!("{page}.png"),
                bytes: incompressible_bytes(page, PAGE_BYTES),
            })
            .collect();
        for use_checked_open in [false, true] {
            let folder = ScratchFolder::new("reopened-book");
            let path = folder.path().join("Sample Series 01 v01.cbz");
            std::fs::write(&path, cbz(&entries, Compression::Stored).unwrap()).unwrap();
            let card = Card::default();
            let stored = FileInStorage {
                storage: Arc::new(card.clone()),
                path,
                app: None,
            };
            let fingerprint = stored.open(None).unwrap().fingerprint().unwrap();
            let file = BookFileAt {
                book: omnileaf_sync_proto::BookId::local(&fingerprint),
                rev: 1,
            };
            let books = OpenBooks::default();
            let open = || books.catalog_file(file, &stored, use_checked_open).unwrap();
            let (before, _) = books.activate(open());
            card.0.store(true, Ordering::SeqCst);
            before.lock().read_page(1).unwrap_err();
            card.0.store(false, Ordering::SeqCst);

            let again = open();
            before.lock().read_page(2).unwrap();
            let (again, is_replaced) = books.activate(again);

            assert!(!is_replaced);
            assert!(!again.is_replacement());
            assert!(again.reopens(&before));
        }
    }
}
