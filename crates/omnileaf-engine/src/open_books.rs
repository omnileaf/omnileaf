use std::{
    collections::VecDeque,
    ops::{Deref, DerefMut},
    sync::{
        Arc, Condvar, Mutex, MutexGuard, PoisonError, RwLock,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use omnileaf_formats::{Book, Damage, FormatError, Limits, salvage_book_in};
use omnileaf_imaging::BookSideBorders;
use omnileaf_sync_proto::BookId;

use crate::{PageCrop, PagePath, file_in_storage::FileInStorage};

/// How many books stay open at once, enough to go back and forth between a few without reading their archives' directories again.
const KEPT_OPEN: usize = 4;
const SCAN_WAIT: Duration = Duration::from_millis(10);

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
    pub(crate) size_scan: Option<SizeScanMode>,
    book: Arc<Mutex<Book>>,
    side_borders: Arc<Mutex<Option<BookSideBorders>>>,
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
pub(crate) struct OpenBooks(Mutex<VecDeque<OpenBook>>);

impl OpenBook {
    pub(crate) fn open(file: BookFileAt, stored: &FileInStorage) -> Result<Self, FormatError> {
        let book = salvage_book_in(&stored.storage, &stored.path, &Limits::default())?;
        Ok(Self {
            file,
            page_count: book.pages().len(),
            damage: book.damage(),
            size_scan: SizeScanMode::for_book(&book),
            book: Arc::new(Mutex::new(book)),
            side_borders: Arc::default(),
        })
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
            self.book.try_lock(),
            Err(std::sync::TryLockError::WouldBlock)
        )
    }

    pub(crate) fn lock(&self) -> LockedBook<'_> {
        let reading = self.reserve_foreground_read();
        LockedBook {
            book: self.book.lock().unwrap_or_else(PoisonError::into_inner),
            _reading: reading,
        }
    }

    pub(crate) fn reserve_foreground_read(&self) -> Option<ForegroundRead> {
        match &self.size_scan {
            Some(SizeScanMode::Exclusive(foreground)) => Some(foreground.begin()),
            Some(SizeScanMode::Concurrent) | None => None,
        }
    }

    pub(crate) fn lock_for_exclusive_scan(
        &self,
        cancelled: &dyn Fn() -> bool,
    ) -> Option<MutexGuard<'_, Book>> {
        let Some(SizeScanMode::Exclusive(foreground)) = &self.size_scan else {
            return None;
        };
        foreground.lock_when_idle(&self.book, cancelled)
    }

    pub(crate) fn side_borders_once<E>(
        &self,
        measure: impl FnOnce() -> Result<BookSideBorders, E>,
    ) -> Result<BookSideBorders, E> {
        let mut settled = self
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

#[derive(Default)]
pub(crate) struct ForegroundReads {
    readers: AtomicUsize,
    changed: Mutex<()>,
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
        cancelled: &dyn Fn() -> bool,
    ) -> Option<MutexGuard<'a, Book>> {
        let mut change = self.changed.lock().unwrap_or_else(PoisonError::into_inner);
        while !cancelled() {
            if !self.is_wanted() {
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
        let _change = self
            .0
            .changed
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if self.0.readers.fetch_sub(1, Ordering::Release) == 1 {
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
    /// The book if it is still open, which makes it the most recently used.
    pub(crate) fn get(&self, file: BookFileAt) -> Option<OpenBook> {
        let mut opened = self.opened();
        let position = opened.iter().position(|book| book.file == file)?;
        let book = opened.remove(position)?;
        opened.push_front(book.clone());
        Some(book)
    }

    pub(crate) fn open(
        &self,
        file: BookFileAt,
        stored: &FileInStorage,
    ) -> Result<OpenBook, FormatError> {
        if let Some(book) = self.get(file) {
            return Ok(book);
        }
        let opened = OpenBook::open(file, stored)?;
        Ok(self.get_or_keep(opened))
    }

    pub(crate) fn get_or_keep(&self, opened: OpenBook) -> OpenBook {
        let mut kept = self.opened();
        if let Some(known) = kept.iter().find(|book| book.file == opened.file) {
            return known.clone();
        }
        kept.push_front(opened.clone());
        kept.truncate(KEPT_OPEN);
        opened
    }

    pub(crate) fn keep(&self, opened: OpenBook) {
        let mut kept = self.opened();
        kept.retain(|book| book.file != opened.file);
        kept.push_front(opened);
        kept.truncate(KEPT_OPEN);
    }

    fn opened(&self) -> MutexGuard<'_, VecDeque<OpenBook>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
