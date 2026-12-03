use std::{
    collections::HashSet,
    io,
    num::NonZeroUsize,
    ops::Range,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, RwLock, Weak},
};

use omnileaf_cache::{CacheError, DiskCache, MemoryCache};
use omnileaf_db::catalog::{BookFileId, BookReading as StoredReading, BookToRead};
use omnileaf_formats::{Book, Details, FileVersion, FormatError, Storage};
use omnileaf_imaging::{
    BookSideBorders, ImagingError, PageFormat, Transcoded, crop_side_borders, crop_white_borders,
    page_size, shrink_page, transcode,
};
use tokio::sync::oneshot;

use crate::{
    BookDamage, BookId, BookPage, Library, LibraryError, OpenedBook, PageCrop, PagePath,
    PageThumbnailPath, ProbedFormat, ReadingDirection, SeriesId,
    decode_permits::DecodePermits,
    describe_error,
    device_class::{IS_MOBILE, MEBIBYTE},
    file_in_storage::FileInStorage,
    file_type::FileType,
    lane::{Job, Lane, LaneStopped},
    library::BookToOpen,
    library_folder::root_folder,
    open_books::{BookFileAt, LastOpened, OpenBook, OpenBooks, PageAt},
    page_lane::{AskedPageError, PageLane},
    page_sizes::{
        PageSizes, SizeFill, SizeFills, SizeScan, SolidSizeScan, one_size_read_per_page,
        opening_window, probe_window,
    },
    ready_book::{NextBookJob, PreparedBook, ReadyBook, ReadyBookRequest, Readying},
    side_borders::{BookLeft, Measuring, book_side_borders},
};

/// Changes whenever pages are transcoded differently, so no transcode made the old way is served again.
pub(crate) const PAGE_CACHE_VERSION: &str = "v1";
const MEMORY_BUDGET_BYTES: u64 = (if IS_MOBILE { 48 } else { 256 }) * MEBIBYTE as u64;
const TRANSCODE_BUDGET_BYTES: u64 = (if IS_MOBILE { 128 } else { 512 }) * MEBIBYTE as u64;
const PAGES_READ_AHEAD: usize = 4;
/// Android's webview decodes no image past a 25th of the device's memory, about 40 megapixels at four bytes each on a 4 GB phone, so a page past it is shrunk or refused rather than left to end the renderer.
const PAGE_PIXEL_BUDGET: u64 = 40_000_000;
pub(crate) const WORKERS: NonZeroUsize = if IS_MOBILE {
    NonZeroUsize::MIN
} else {
    NonZeroUsize::MIN.saturating_add(1)
};
const WORKER_NAME: &str = "omnileaf-pages";
const NEXT_BOOK_WORKER: &str = "omnileaf-next-book";
const SIZE_SCAN_WORKER: &str = "omnileaf-page-sizes";

pub(crate) struct ServedPage {
    pub(crate) content_type: &'static str,
    pub(crate) bytes: Vec<u8>,
}

pub(crate) struct Pages {
    lane: PageLane,
    speculation: Lane<NextBookJob>,
    size_scan: Lane<SizeScan>,
    shared: Arc<Shared>,
}

struct Shared {
    memory: Arc<Mutex<PageMemory>>,
    in_flight: PagesInFlight,
    books: OpenBooks,
    ready: ReadyBook,
    last_opened: LastOpened,
    size_fills: SizeFills,
    undecodable: RwLock<HashSet<ProbedFormat>>,
    transcode_folder: PathBuf,
    transcodes: OnceLock<Option<DiskCache>>,
    decodes: Arc<DecodePermits>,
}

#[derive(Debug, thiserror::Error)]
pub enum OpenBookError {
    #[error("book {id} isn't in the library")]
    BookNotFound { id: BookId },
    #[error("read book {id} from a folder this build can't open")]
    FolderClosed { id: BookId },
    #[error("read book {id}, whose folder or drive isn't there")]
    NotConnected { id: BookId },
    #[error("read the file of book {id}")]
    Unreadable {
        id: BookId,
        #[source]
        source: FormatError,
    },
    #[error("read the {file_type} file of book {id}, a type this build can't read")]
    UnsupportedType {
        id: BookId,
        file_type: FileType,
        #[source]
        source: FormatError,
    },
    #[error("find the book in the library")]
    Library(#[from] LibraryError),
    #[error("open the book on the page lane")]
    Lane(#[from] LaneStopped),
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum PageError {
    #[error("find the page's book")]
    Library(#[from] LibraryError),
    #[error("read the page's book")]
    Format(#[from] FormatError),
    #[error("serve a page that isn't an image in a format pages are kept in")]
    NotAnImage,
    #[error("transcode the page")]
    Transcode(#[from] ImagingError),
    #[error("name the page's transcode in the cache")]
    CacheKey(#[from] CacheError),
    #[error("open the page's book on the page lane")]
    Lane(#[from] LaneStopped),
    #[error("read the page on the page lane")]
    Asked(#[from] AskedPageError),
    #[error("crop a page by its book's side borders")]
    Left(#[from] BookLeft),
}

impl OpenBookError {
    fn unreadable(id: BookId, file_type: Option<FileType>, source: FormatError) -> Self {
        match file_type {
            Some(file_type) if file_type.is_unsupported_given(&source) => Self::UnsupportedType {
                id,
                file_type,
                source,
            },
            Some(_) | None => Self::Unreadable { id, source },
        }
    }
}

async fn connected_book_to_open(
    library: &Library,
    id: BookId,
) -> Result<BookToOpen, OpenBookError> {
    let to_open = library
        .book_to_open(id)
        .await?
        .ok_or(OpenBookError::BookNotFound { id })?;
    if library.is_book_not_connected(id).await? {
        return Err(OpenBookError::NotConnected { id });
    }
    Ok(to_open)
}

fn is_folder_gone(storage: &dyn Storage, folder: &Path) -> bool {
    !matches!(storage.details(folder), Ok(Details::Folder { .. }))
}

impl PageError {
    pub(crate) fn is_superseded(&self) -> bool {
        matches!(
            self,
            Self::Asked(AskedPageError::Superseded) | Self::Left(_)
        )
    }
}

impl Drop for Pages {
    fn drop(&mut self) {
        self.shared.ready.cancel_all();
        self.shared.size_fills.clear();
    }
}

impl Pages {
    pub(crate) fn open(transcode_folder: PathBuf, decodes: Arc<DecodePermits>) -> io::Result<Self> {
        Self::with_workers(transcode_folder, decodes, WORKERS)
    }

    fn with_workers(
        transcode_folder: PathBuf,
        decodes: Arc<DecodePermits>,
        workers: NonZeroUsize,
    ) -> io::Result<Self> {
        Ok(Self {
            lane: PageLane::start(WORKER_NAME, workers)?,
            speculation: Lane::start(NEXT_BOOK_WORKER, NonZeroUsize::MIN)?,
            size_scan: Lane::start(SIZE_SCAN_WORKER, NonZeroUsize::MIN)?,
            shared: Arc::new(Shared {
                memory: Arc::new(Mutex::new(PageMemory::new(MEMORY_BUDGET_BYTES))),
                in_flight: PagesInFlight::default(),
                books: OpenBooks::default(),
                ready: ReadyBook::default(),
                last_opened: LastOpened::default(),
                size_fills: SizeFills::default(),
                undecodable: RwLock::default(),
                transcode_folder,
                transcodes: OnceLock::new(),
                decodes,
            }),
        })
    }

    pub(crate) async fn cached_bytes(&self) -> u64 {
        self.with_transcodes(DiskCache::stored_bytes).await
    }

    pub(crate) async fn clear_cached(&self) -> u64 {
        self.with_transcodes(DiskCache::clear).await
    }

    pub(crate) async fn trim_cached(&self, bytes: u64) -> u64 {
        self.with_transcodes(move |cache| cache.trim_oldest(bytes))
            .await
    }

    async fn with_transcodes(&self, work: impl FnOnce(&DiskCache) -> u64 + Send + 'static) -> u64 {
        let shared = Arc::clone(&self.shared);
        tokio::task::spawn_blocking(move || shared.transcodes().map_or(0, work))
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(%error, "reach the transcoded page cache, counted as empty");
                0
            })
    }

    /// Opens the book's file and starts reading ahead from where reading goes on, the first time reading the sizes of the pages around there and the rest after it opens.
    pub(crate) async fn open_book(
        &self,
        library: &Library,
        id: BookId,
        undecodable: Vec<ProbedFormat>,
    ) -> Result<OpenedBook, OpenBookError> {
        *self
            .shared
            .undecodable
            .write()
            .unwrap_or_else(PoisonError::into_inner) = undecodable.into_iter().collect();
        let prepared = self.shared.ready.take(id);
        let to_open = connected_book_to_open(library, id).await?;
        let found = &to_open.found;
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        self.lane.supersede_other_books(file);
        self.shared.last_opened.record(file);
        let filled = match self.shared.size_fills.take(file) {
            Some(pending) => pending.sizes.await.ok(),
            None => None,
        };
        let is_filled = filled.is_some();
        let Opening {
            opened,
            sizes,
            probed,
            direction,
        } = match self.try_prepared(found, library, prepared).await? {
            Some(prepared) => self.shared.keep_prepared(prepared, filled),
            None => self.open_afresh(library, &to_open, filled).await?,
        };
        match probed {
            Some(window) if window.len() < opened.page_count => {
                self.fill_sizes_later(&opened, found.file, sizes.clone(), window);
            }
            Some(_) => store_sizes(library, found.file, found.rev, sizes.clone()).await,
            None if is_filled => store_sizes(library, found.file, found.rev, sizes.clone()).await,
            None => {}
        }
        if let Err(error) = library.start_reading(id, opened.page_count).await {
            tracing::debug!(error = %describe_error(&error), "save the page reached in the book read before this one");
        }
        let damage = BookDamage::of(opened.damage, found.page_count, opened.page_count);
        if damage.is_none()
            && found.file != BookFileId::UNSTORED
            && let Err(error) = library.record_page_count(id, opened.page_count).await
        {
            tracing::warn!(error = %describe_error(&error), "keep how many pages the book holds");
        }
        let seconds_per_page = library.seconds_per_page().await.unwrap_or_else(|error| {
            tracing::debug!(error = %describe_error(&error), "learn how long a page takes to read");
            None
        });
        let bookmarked_pages = library.bookmarked_pages(id).await.map_or_else(
            |error| {
                tracing::debug!(error = %describe_error(&error), "show the book without its bookmarks");
                None
            },
            Some,
        );
        let start = start_page(found.reading, opened.page_count);
        self.read_ahead(
            &opened,
            start_index(found.reading, opened.page_count),
            PageCrop::Whole,
        );
        Ok(OpenedBook {
            bookmarked_pages,
            damage,
            ..opened_book(to_open, &sizes, start, direction, seconds_per_page)
        })
    }

    async fn try_prepared(
        &self,
        found: &BookToRead,
        library: &Library,
        prepared: Option<PreparedBook>,
    ) -> Result<Option<PreparedBook>, LaneStopped> {
        let Some(prepared) = prepared.filter(|prepared| {
            prepared.file == found.file
                && prepared.opened.file.rev == found.rev
                && prepared.first_page.index
                    == start_page(found.reading, prepared.opened.page_count)
        }) else {
            return Ok(None);
        };
        let Some(located) = library.book_file(found) else {
            return Ok(None);
        };
        self.lane
            .run(move || {
                (located.path == prepared.path
                    && file_version(&located).is_some_and(|version| version == prepared.version))
                .then_some(prepared)
            })
            .await
    }

    async fn open_afresh(
        &self,
        library: &Library,
        BookToOpen { found, .. }: &BookToOpen,
        filled: Option<PageSizes>,
    ) -> Result<Opening, OpenBookError> {
        let id = BookId(found.id);
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let known = match filled {
            Some(sizes) => Some(sizes),
            None => library.page_dimensions(found.file, found.rev).await?,
        };
        let shared = Arc::clone(&self.shared);
        let located = library
            .book_file(found)
            .ok_or(OpenBookError::FolderClosed { id })?;
        let file_type = FileType::of(&located.path);
        let folder = root_folder(&found.root);
        let reading = found.reading;
        self.lane
            .run(move || {
                let opened = shared.books.open(file, &located).map_err(|source| {
                    if is_folder_gone(&*located.storage, &folder) {
                        OpenBookError::NotConnected { id }
                    } else {
                        OpenBookError::unreadable(id, file_type, source)
                    }
                })?;
                Ok(Opening::of(opened, known, reading))
            })
            .await?
    }

    pub(crate) async fn ready_book(&self, library: &Library, request: ReadyBookRequest) {
        let Some(preparation) = self.shared.ready.begin(request) else {
            return;
        };
        let readying = &preparation.readied;
        let job = tokio::select! {
            () = readying.settling().settled() => return,
            job = self.ready_job(library, request.book, readying) => job,
        };
        if let Some(job) = job {
            let discarded = self.speculation.queue(|queue| {
                if readying.is_dropped() {
                    Some(job)
                } else {
                    queue.0.replace(job)
                }
            });
            drop(discarded);
        } else {
            readying.give_up();
        }
        readying.settling().settled().await;
    }

    async fn ready_job(&self, library: &Library, id: BookId, readying: &Readying) -> Option<Job> {
        let found = library.book_to_read(id).await.inspect_err(|error| {
            tracing::debug!(error = %describe_error(error), "leave a book unready that can't be found");
        }).ok()??;
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let known = library
            .page_dimensions(found.file, found.rev)
            .await
            .unwrap_or_else(|error| {
                tracing::debug!(error = %describe_error(&error), "make a book ready without the page sizes kept for it");
                None
            });
        let located = library.book_file(&found)?;
        let ready = Ready {
            file,
            known,
            reading: found.reading,
            stored_as: found.file,
        };
        let shared = Arc::clone(&self.shared);
        Some(readying.settling_job(move |readying| {
            shared.prepare(&located, ready, &|| readying.is_dropped())
        }))
    }

    pub(crate) fn drop_ready_book(&self, generation: u64) {
        self.shared.ready.drop_generation(generation);
    }

    fn fill_sizes_later(
        &self,
        opened: &OpenBook,
        file: BookFileId,
        sizes: PageSizes,
        window: Range<usize>,
    ) {
        let (sender, receiver) = oneshot::channel();
        self.shared.size_fills.insert(
            opened.file,
            SizeFill {
                file,
                sizes: receiver,
            },
        );
        if opened.is_solid_seven_zip {
            let shared = Arc::clone(&self.shared);
            let opened = opened.clone();
            self.size_scan.queue(|queue| {
                if !shared.last_opened.is_other_than(opened.file) {
                    queue.0 = Some(Box::new(move || {
                        SolidSizeScan {
                            sizes,
                            window,
                            done: sender,
                        }
                        .scan(&opened, || shared.last_opened.is_other_than(opened.file));
                    }));
                }
            });
        } else {
            self.lane
                .read_sizes(one_size_read_per_page(opened, sizes, &window, sender));
        }
    }

    /// The page, or nothing for a page of a revision the library no longer holds or past the end of its book.
    pub(crate) async fn page(
        &self,
        library: &Library,
        path: PagePath,
    ) -> Result<Option<Arc<ServedPage>>, PageError> {
        let file = BookFileAt {
            book: path.book,
            rev: path.rev,
        };
        let kept = self.shared.memory().get(&path);
        let opened = match self.shared.books.get(file) {
            Some(opened) => opened,
            None if kept.is_some() => return Ok(kept),
            None => match library.book_to_read(BookId(path.book)).await? {
                Some(found) if found.rev == path.rev => {
                    let Some(stored) = library.book_file(&found) else {
                        return Ok(None);
                    };
                    let shared = Arc::clone(&self.shared);
                    self.lane
                        .run(move || shared.books.open(file, &stored))
                        .await??
                }
                _ => return Ok(None),
            },
        };
        let Some(PageAt { index, .. }) = opened.page(path.index) else {
            return Ok(None);
        };
        let page = PageAt { path, index };
        let served = if let Some(served) = kept {
            served
        } else {
            let shared = Arc::clone(&self.shared);
            let reading = opened.clone();
            self.lane
                .read_page(page.path, move || shared.serve(&reading, page))
                .await??
        };
        self.read_ahead(&opened, page.index.saturating_add(1), path.crop);
        if let Some((file, sizes)) = self.shared.size_fills.take_finished(opened.file) {
            store_sizes(library, file, path.rev, sizes).await;
        }
        Ok(Some(served))
    }

    fn read_ahead(&self, opened: &OpenBook, first: usize, crop: PageCrop) {
        let memory = self.shared.memory();
        let jobs = (first..opened.page_count)
            .take(PAGES_READ_AHEAD)
            .filter_map(|index| {
                let PageAt { path, index } = opened.page(u32::try_from(index).ok()?)?;
                let page = PageAt {
                    path: path.cropped(crop),
                    index,
                };
                (!memory.contains(&page.path) && !self.shared.in_flight.contains(&page.path))
                    .then_some(page)
            })
            .map(|page| -> Job {
                let shared = Arc::clone(&self.shared);
                let opened = opened.clone();
                Box::new(move || {
                    if let Err(error) = shared.serve(&opened, page) {
                        tracing::debug!(path = %page.path, error = %describe_error(&error), "read a page ahead");
                    }
                })
            })
            .collect();
        drop(memory);
        self.lane.prefetch(jobs);
    }
}

impl Shared {
    fn memory(&self) -> MutexGuard<'_, PageMemory> {
        self.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads the page into memory unless another job read it meanwhile, a job asking for a page another is reading waiting for that one's result.
    fn serve(&self, opened: &OpenBook, page: PageAt) -> Result<Arc<ServedPage>, PageError> {
        let PageAt { path, index } = page;
        let _claim = self.in_flight.claim(path);
        if let Some(page) = self.memory().get(&path) {
            return Ok(page);
        }
        let is_left = || self.last_opened.is_other_than(opened.file);
        let page = self.read(opened, PageAt { path, index }, &is_left)?;
        self.keep_in_memory(path, Arc::clone(&page));
        Ok(page)
    }

    fn read(
        &self,
        opened: &OpenBook,
        PageAt { path, index }: PageAt,
        is_left: &dyn Fn() -> bool,
    ) -> Result<Arc<ServedPage>, PageError> {
        let whole_path = path.cropped(PageCrop::Whole);
        let kept_whole = (path != whole_path)
            .then(|| self.memory().get(&whole_path))
            .flatten();
        let whole = if let Some(kept) = kept_whole {
            kept
        } else {
            let bytes = opened.lock().read_page(index)?;
            Arc::new(self.prepared(whole_path, bytes)?)
        };
        Ok(self.cropped_as_asked(opened, path, whole, is_left)?)
    }

    fn keep_in_memory(&self, path: PagePath, page: Arc<ServedPage>) {
        self.memory().insert(path, page);
    }

    fn prepare(
        &self,
        located: &FileInStorage,
        ready: Ready,
        is_dropped: &dyn Fn() -> bool,
    ) -> Option<PreparedBook> {
        let version = file_version(located)?;
        let opened = OpenBook::open(ready.file, located)
            .inspect_err(|error| {
                tracing::debug!(error = %describe_error(error), "leave a book unready whose file can't be opened");
            })
            .ok()?;
        if is_dropped() {
            return None;
        }
        let first = opened.page(start_page(ready.reading, opened.page_count))?;
        let Opening {
            opened,
            sizes,
            probed,
            direction,
        } = Opening::unless_cancelled(opened, ready.known, ready.reading, is_dropped)?;
        let first_served = self.read_ready_page(&opened, first.index);
        opened.lock().release_cursor();
        if is_dropped() || !file_version(located).is_some_and(|current| current == version) {
            return None;
        }
        let first_served = first_served.and_then(|page| PreparedPage::keep(&self.memory, page));
        Some(PreparedBook {
            file: ready.stored_as,
            path: located.path.clone(),
            version,
            opened,
            sizes,
            probed,
            direction,
            first_page: first.path,
            first_served,
        })
    }

    fn read_ready_page(&self, opened: &OpenBook, index: usize) -> Option<ServedPage> {
        let limit = self.memory().remaining_bytes();
        if limit == 0 {
            return None;
        }
        let mut book = opened.lock();
        if book.pages().get(index)?.size > limit {
            return None;
        }
        let mut bytes = book.read_page_for_cache(index, limit).inspect_err(|error| {
            tracing::debug!(error = %describe_error(error), "leave the first page of the next book out of the cache");
        }).ok()??;
        bytes.shrink_to_fit();
        let format = PageFormat::sniff(&bytes)?;
        if self.needs_transcoding(format)
            || page_size(&bytes).is_ok_and(|size| size.pixels() > PAGE_PIXEL_BUDGET)
        {
            return None;
        }
        Some(ServedPage {
            content_type: format.content_type(),
            bytes,
        })
    }

    fn keep_prepared(&self, prepared: PreparedBook, filled: Option<PageSizes>) -> Opening {
        self.books.keep(prepared.opened.clone());
        if let Some(page) = prepared.first_served {
            page.promote(prepared.first_page);
        }
        let (sizes, probed) = match filled {
            Some(sizes) if sizes.len() == prepared.opened.page_count => (sizes, None),
            Some(_) | None => (prepared.sizes, prepared.probed),
        };
        Opening {
            opened: prepared.opened,
            sizes,
            probed,
            direction: prepared.direction,
        }
    }

    fn cropped_as_asked(
        &self,
        opened: &OpenBook,
        path: PagePath,
        whole: Arc<ServedPage>,
        is_left: &dyn Fn() -> bool,
    ) -> Result<Arc<ServedPage>, BookLeft> {
        Ok(match path.crop {
            PageCrop::Whole => whole,
            PageCrop::Borders => self.cropped(path, whole, |page| {
                let _decoding = self.decodes.hold();
                crop_white_borders(page)
            }),
            PageCrop::SideBorders => {
                let book = self.side_borders_of(opened, is_left)?;
                if book.crops_nothing() {
                    return Ok(whole);
                }
                self.cropped(path, whole, |page| {
                    let _decoding = self.decodes.hold();
                    crop_side_borders(page, book)
                })
            }
        })
    }

    fn side_borders_of(
        &self,
        opened: &OpenBook,
        is_left: &dyn Fn() -> bool,
    ) -> Result<BookSideBorders, BookLeft> {
        book_side_borders(
            opened,
            &Measuring {
                decodes: &self.decodes,
                kept: self.transcodes(),
                is_left,
            },
        )
    }

    fn prepared(&self, path: PagePath, bytes: Vec<u8>) -> Result<ServedPage, PageError> {
        let format = PageFormat::sniff(&bytes).ok_or(PageError::NotAnImage)?;
        let is_oversized = page_size(&bytes).is_ok_and(|size| size.pixels() > PAGE_PIXEL_BUDGET);
        if !is_oversized && !self.needs_transcoding(format) {
            return Ok(ServedPage {
                content_type: format.content_type(),
                bytes,
            });
        }
        let key = path.cache_key()?;
        let cache = self.transcodes();
        if let Some(cached) = cache.and_then(|cache| cache.get(&key))
            && let Some(format) = PageFormat::sniff(&cached)
        {
            return Ok(ServedPage {
                content_type: format.content_type(),
                bytes: cached,
            });
        }
        let transcoded = {
            let _decoding = self.decodes.hold();
            if is_oversized {
                shrink_page(&bytes, PAGE_PIXEL_BUDGET)?
            } else {
                transcode(&bytes)?
            }
        };
        if let Some(Err(error)) = cache.map(|cache| cache.put(&key, &transcoded.bytes)) {
            tracing::warn!(%path, error = %describe_error(&error), "keep a transcoded page for next time");
        }
        Ok(ServedPage {
            content_type: transcoded.format.content_type(),
            bytes: transcoded.bytes,
        })
    }

    fn cropped(
        &self,
        path: PagePath,
        whole: Arc<ServedPage>,
        crop: impl FnOnce(&[u8]) -> Result<Option<Transcoded>, ImagingError>,
    ) -> Arc<ServedPage> {
        let key = match path.cache_key() {
            Ok(key) => key,
            Err(error) => {
                tracing::warn!(%path, error = %describe_error(&error), "name a cropped page in the cache, so it's served whole");
                return whole;
            }
        };
        let cache = self.transcodes();
        if let Some(kept) = cache.and_then(|cache| cache.get(&key))
            && let Some(format) = PageFormat::sniff(&kept)
        {
            return Arc::new(ServedPage {
                content_type: format.content_type(),
                bytes: kept,
            });
        }
        match crop(&whole.bytes) {
            Ok(Some(cropped)) => {
                if let Some(Err(error)) = cache.map(|cache| cache.put(&key, &cropped.bytes)) {
                    tracing::warn!(%path, error = %describe_error(&error), "keep a cropped page for next time");
                }
                Arc::new(ServedPage {
                    content_type: cropped.format.content_type(),
                    bytes: cropped.bytes,
                })
            }
            Ok(None) => whole,
            Err(ImagingError::Unsupported) => {
                tracing::debug!(%path, "serve whole a page in a format whose borders can't be found");
                whole
            }
            Err(error) => {
                tracing::warn!(%path, error = %describe_error(&error), "crop a page's white borders, so it's served whole");
                whole
            }
        }
    }

    fn needs_transcoding(&self, format: PageFormat) -> bool {
        let undecodable = self
            .undecodable
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        ProbedFormat::of(format).is_some_and(|probed| undecodable.contains(&probed))
    }

    fn transcodes(&self) -> Option<&DiskCache> {
        self.transcodes
            .get_or_init(
                || match DiskCache::open(self.transcode_folder.clone(), TRANSCODE_BUDGET_BYTES) {
                    Ok(cache) => Some(cache),
                    Err(error) => {
                        tracing::warn!(error = %describe_error(&error), "open the transcoded page cache, so pages are transcoded afresh each time");
                        None
                    }
                },
            )
            .as_ref()
    }
}

struct PageMemory {
    budget_bytes: u64,
    asked: MemoryCache<PagePath, ServedPage>,
    ready: Option<ReadyInMemory>,
}

struct ReadyInMemory {
    owner: Arc<()>,
    page: Arc<ServedPage>,
}

pub(crate) struct PreparedPage {
    owner: Arc<()>,
    memory: Weak<Mutex<PageMemory>>,
}

fn encoded_bytes(page: &ServedPage) -> u64 {
    u64::try_from(page.bytes.capacity()).unwrap_or(u64::MAX)
}

impl PageMemory {
    fn new(budget_bytes: u64) -> Self {
        Self {
            budget_bytes,
            asked: MemoryCache::new(budget_bytes),
            ready: None,
        }
    }

    fn get(&mut self, path: &PagePath) -> Option<Arc<ServedPage>> {
        self.asked.get(path)
    }

    fn contains(&self, path: &PagePath) -> bool {
        self.asked.contains(path)
    }

    fn remaining_bytes(&self) -> u64 {
        self.budget_bytes.saturating_sub(self.asked.stored_bytes())
    }

    fn insert(&mut self, path: PagePath, page: Arc<ServedPage>) {
        let weight = encoded_bytes(&page);
        self.asked.insert(path, page, weight);
        if self
            .ready
            .as_ref()
            .is_some_and(|ready| encoded_bytes(&ready.page) > self.remaining_bytes())
        {
            self.ready = None;
        }
    }

    fn take_ready(&mut self, owner: &Arc<()>) -> Option<ReadyInMemory> {
        self.ready.take_if(|ready| Arc::ptr_eq(&ready.owner, owner))
    }
}

impl PreparedPage {
    fn keep(memory: &Arc<Mutex<PageMemory>>, page: ServedPage) -> Option<Self> {
        let mut cache = memory.lock().unwrap_or_else(PoisonError::into_inner);
        if encoded_bytes(&page) > cache.remaining_bytes() {
            return None;
        }
        let owner = Arc::new(());
        cache.ready = Some(ReadyInMemory {
            owner: Arc::clone(&owner),
            page: Arc::new(page),
        });
        Some(Self {
            owner,
            memory: Arc::downgrade(memory),
        })
    }

    fn promote(&self, path: PagePath) {
        let Some(memory) = self.memory.upgrade() else {
            return;
        };
        let mut cache = memory.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(ready) = cache.take_ready(&self.owner) {
            cache.insert(path, ready.page);
        }
    }
}

impl Drop for PreparedPage {
    fn drop(&mut self) {
        if let Some(memory) = self.memory.upgrade() {
            memory
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .take_ready(&self.owner);
        }
    }
}

struct Opening {
    opened: OpenBook,
    sizes: PageSizes,
    probed: Option<Range<usize>>,
    direction: Option<ReadingDirection>,
}

impl Opening {
    fn of(opened: OpenBook, known: Option<PageSizes>, reading: StoredReading) -> Self {
        let direction = written_direction(&mut opened.lock());
        match known {
            Some(sizes) if sizes.len() == opened.page_count => Self {
                opened,
                sizes,
                probed: None,
                direction,
            },
            Some(_) | None => {
                let window = opening_window(
                    start_index(reading, opened.page_count),
                    PAGES_READ_AHEAD,
                    opened.page_count,
                );
                let sizes = probe_window(&mut opened.lock(), &window);
                Self {
                    opened,
                    sizes,
                    probed: Some(window),
                    direction,
                }
            }
        }
    }

    fn unless_cancelled(
        opened: OpenBook,
        known: Option<PageSizes>,
        reading: StoredReading,
        cancelled: &dyn Fn() -> bool,
    ) -> Option<Self> {
        let direction = written_direction(&mut opened.lock());
        if cancelled() {
            return None;
        }
        let (sizes, probed) = match known {
            Some(sizes) if sizes.len() == opened.page_count => (sizes, None),
            _ => {
                let window = opening_window(
                    start_index(reading, opened.page_count),
                    PAGES_READ_AHEAD,
                    opened.page_count,
                );
                let sizes = crate::page_sizes::probe_window_unless_cancelled(
                    &mut opened.lock(),
                    &window,
                    cancelled,
                )?;
                (sizes, Some(window))
            }
        };
        Some(Self {
            opened,
            sizes,
            probed,
            direction,
        })
    }
}

struct Ready {
    file: BookFileAt,
    known: Option<PageSizes>,
    reading: StoredReading,
    stored_as: BookFileId,
}

fn file_version(located: &FileInStorage) -> Option<FileVersion> {
    located
        .storage
        .file_version(&located.path)
        .inspect_err(|error| {
            tracing::debug!(%error, "check the file of the next book");
        })
        .ok()?
}

/// The pages a job is reading, so a second job for one waits for the first rather than reading and transcoding it again.
#[derive(Default)]
struct PagesInFlight {
    reading: Mutex<HashSet<PagePath>>,
    finished: Condvar,
}

struct PageClaim<'pages> {
    pages: &'pages PagesInFlight,
    path: PagePath,
}

impl PagesInFlight {
    fn claim(&self, path: PagePath) -> PageClaim<'_> {
        let mut reading = self.reading();
        while reading.contains(&path) {
            reading = self
                .finished
                .wait(reading)
                .unwrap_or_else(PoisonError::into_inner);
        }
        reading.insert(path);
        PageClaim { pages: self, path }
    }

    fn contains(&self, path: &PagePath) -> bool {
        self.reading().contains(path)
    }

    fn reading(&self) -> MutexGuard<'_, HashSet<PagePath>> {
        self.reading.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for PageClaim<'_> {
    fn drop(&mut self) {
        self.pages.reading().remove(&self.path);
        self.pages.finished.notify_all();
    }
}

/// The page reading goes on from, counting from 0, or the first page of a book not started or read to its end.
fn start_page(reading: StoredReading, page_count: usize) -> u32 {
    let last = u32::try_from(page_count.saturating_sub(1)).unwrap_or(u32::MAX);
    match reading {
        StoredReading::Started {
            position_page: Some(page),
        } => page.min(last),
        StoredReading::Read {
            position_page: Some(page),
        } if page < last => page,
        StoredReading::Started {
            position_page: None,
        }
        | StoredReading::Read { .. }
        | StoredReading::NotStarted => 0,
    }
}

fn start_index(reading: StoredReading, page_count: usize) -> usize {
    usize::try_from(start_page(reading, page_count)).unwrap_or(usize::MAX)
}

async fn store_sizes(library: &Library, file: BookFileId, rev: u32, sizes: PageSizes) {
    if let Err(error) = library.store_page_dimensions(file, rev, sizes).await {
        tracing::warn!(error = %describe_error(&error), "keep the size of each page for the next time the book opens");
    }
}

fn opened_book(
    BookToOpen { found, place }: BookToOpen,
    sizes: &[Option<omnileaf_db::catalog::PageDimensions>],
    start_page: u32,
    reading_direction: Option<ReadingDirection>,
    seconds_per_page: Option<u32>,
) -> OpenedBook {
    let pages = (0_u32..)
        .zip(sizes)
        .map(|(index, size)| {
            let path = PagePath {
                book: found.id,
                rev: found.rev,
                index,
                crop: PageCrop::Whole,
            };
            BookPage {
                path,
                thumbnail: PageThumbnailPath(path),
                size: size.map(Into::into),
            }
        })
        .collect();
    OpenedBook {
        id: BookId(found.id),
        title: found.title,
        series: SeriesId(found.series),
        series_title: found.series_title,
        pages,
        start_page,
        reading: found.reading.into(),
        position: place.position,
        previous: place.previous.map(Into::into),
        next: place.next.map(Into::into),
        reading_direction,
        bookmarked_pages: None,
        damage: None,
        seconds_per_page,
        is_in_library: found.file != BookFileId::UNSTORED,
    }
}

/// The direction the book's `ComicInfo` gives, none when it can't be read.
fn written_direction(book: &mut Book) -> Option<ReadingDirection> {
    let comic_info = book.comic_info().unwrap_or_else(|error| {
        tracing::debug!(
            error = %describe_error(&error),
            "leave the reading direction to the reader for a book whose ComicInfo can't be read"
        );
        None
    });
    comic_info?.reading_direction.map(Into::into)
}

#[cfg(test)]
mod tests {
    use std::{
        ffi::OsStr,
        fs::File,
        sync::{Barrier, mpsc},
        thread,
        time::Duration,
    };

    use omnileaf_formats::{Entry, LocalStorage};
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};
    use omnileaf_testkit::{
        ArchiveEntry, Compression, Packing, PageShape, ScratchFolder, cb7, cbz, page_png, page_webp,
    };

    use super::*;

    const PAGE_COUNT: usize = 30;
    const RACED_PAGES: u32 = 12;
    const FOLDER_PAGES: u32 = 8;
    const HELD_PAGE: &str = "002.png";
    const ASKED_PAGE: u32 = 5;
    const WAIT: Duration = Duration::from_secs(10);

    #[derive(Debug)]
    struct HeldFolder {
        opened: Mutex<Vec<String>>,
        held_file: &'static str,
        reached: Mutex<Option<mpsc::Sender<()>>>,
        release: Mutex<mpsc::Receiver<()>>,
    }

    impl Storage for HeldFolder {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            LocalStorage.entries(folder)
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            LocalStorage.details(path)
        }

        fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
            LocalStorage.file_version(path)
        }

        fn open(&self, file: &Path) -> io::Result<File> {
            let name = file
                .file_name()
                .map(OsStr::to_string_lossy)
                .unwrap_or_default()
                .into_owned();
            let is_held = name == self.held_file;
            self.opened.lock().unwrap().push(name);
            if is_held && let Some(reached) = self.reached.lock().unwrap().take() {
                reached.send(()).unwrap();
                self.release.lock().unwrap().recv_timeout(WAIT).unwrap();
            }
            LocalStorage.open(file)
        }
    }

    fn folder_book(folder: &ScratchFolder) -> PathBuf {
        for index in 0..FOLDER_PAGES {
            folder.write(
                &format!("book/{index:03}.png"),
                &page_png(3, index, PageShape::Portrait).unwrap(),
            );
        }
        folder.path().join("book")
    }

    #[tokio::test]
    async fn reads_a_page_asked_for_while_the_sizes_of_the_other_pages_are_still_read() {
        let folder = ScratchFolder::new("sizes-yield-to-pages");
        let (reached, has_reached) = mpsc::channel();
        let (release, released) = mpsc::channel();
        let storage = Arc::new(HeldFolder {
            opened: Mutex::default(),
            held_file: HELD_PAGE,
            reached: Mutex::new(Some(reached)),
            release: Mutex::new(released),
        });
        let stored = FileInStorage {
            storage: Arc::clone(&storage) as Arc<dyn Storage>,
            path: folder_book(&folder),
        };
        let pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        let file = BookFileAt {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry { crc32: 3, size: 1 }]).unwrap(),
            ),
            rev: 1,
        };
        let opened = pages.shared.books.open(file, &stored).unwrap();
        let window = 0..1;
        let known = probe_window(&mut opened.lock(), &window);
        pages.fill_sizes_later(&opened, BookFileId::UNSTORED, known, window);
        has_reached.recv_timeout(WAIT).unwrap();
        let page = opened.page(ASKED_PAGE).unwrap();
        let shared = Arc::clone(&pages.shared);
        let reading = opened.clone();

        let asked = pages
            .lane
            .read_page(page.path, move || shared.serve(&reading, page));
        release.send(()).unwrap();
        asked.await.unwrap().unwrap();

        let opened_after_the_held_page: Vec<String> = storage
            .opened
            .lock()
            .unwrap()
            .iter()
            .skip_while(|name| *name != HELD_PAGE)
            .skip(1)
            .take(1)
            .cloned()
            .collect();
        assert_eq!(opened_after_the_held_page, ["005.png"]);
    }

    fn solid_book(folder: &ScratchFolder, pages: &Pages, identity: u32) -> OpenBook {
        let entries: Vec<_> = (0..FOLDER_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.png"),
                bytes: page_png(u64::from(identity), index, PageShape::Portrait).unwrap(),
            })
            .collect();
        let stored = FileInStorage {
            storage: Arc::new(LocalStorage),
            path: folder.write(
                &format!("book-{identity}.cb7"),
                &cb7(&entries, Packing::Solid).unwrap(),
            ),
        };
        let file = BookFileAt {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry {
                    crc32: identity,
                    size: 1,
                }])
                .unwrap(),
            ),
            rev: 1,
        };
        pages.shared.books.open(file, &stored).unwrap()
    }

    fn hold_size_scan(pages: &Pages) -> mpsc::Sender<()> {
        let (started, has_started) = mpsc::channel();
        let (release, released) = mpsc::channel();
        pages.size_scan.queue(|queue| {
            queue.0 = Some(Box::new(move || {
                started.send(()).unwrap();
                released.recv_timeout(WAIT).unwrap();
            }));
        });
        has_started.recv_timeout(WAIT).unwrap();
        release
    }

    fn fill_solid_sizes(pages: &Pages, opened: &OpenBook) {
        let window = 0..1;
        let sizes = probe_window(&mut opened.lock(), &window);
        pages.fill_sizes_later(opened, BookFileId::UNSTORED, sizes, window);
    }

    #[tokio::test]
    async fn serves_a_requested_page_while_the_solid_cb7_size_scan_is_pending() {
        let folder = ScratchFolder::new("solid-sizes-yield-to-pages");
        let pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        let opened = solid_book(&folder, &pages, 3);
        let release = hold_size_scan(&pages);
        fill_solid_sizes(&pages, &opened);
        let page = opened.page(ASKED_PAGE).unwrap();

        let wanted = page_png(3, ASKED_PAGE, PageShape::Portrait).unwrap();
        let served = pages.lane.read_page(page.path, {
            let shared = Arc::clone(&pages.shared);
            let opened = opened.clone();
            move || shared.serve(&opened, page)
        });
        let served = tokio::time::timeout(WAIT, served)
            .await
            .unwrap()
            .unwrap()
            .unwrap();

        assert_eq!(served.bytes, wanted);
        assert!(pages.shared.size_fills.take_finished(opened.file).is_none());
        release.send(()).unwrap();
    }

    #[tokio::test]
    async fn scans_a_solid_cb7_again_after_switching_books_with_sizes_pending() {
        let folder = ScratchFolder::new("solid-sizes-switch-books");
        let pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        let first = solid_book(&folder, &pages, 3);
        let second = solid_book(&folder, &pages, 7);
        let release = hold_size_scan(&pages);
        pages.shared.last_opened.record(first.file);
        fill_solid_sizes(&pages, &first);

        pages.shared.last_opened.record(second.file);
        fill_solid_sizes(&pages, &second);
        release.send(()).unwrap();
        let abandoned = pages.shared.size_fills.take(first.file).unwrap().sizes;
        let finished = pages.shared.size_fills.take(second.file).unwrap().sizes;
        assert!(abandoned.await.is_err());
        assert!(finished.await.unwrap().iter().all(Option::is_some));
        pages.shared.last_opened.record(first.file);
        fill_solid_sizes(&pages, &first);
        let reopened = pages.shared.size_fills.take(first.file).unwrap().sizes;

        assert!(reopened.await.unwrap().iter().all(Option::is_some));
    }

    fn webp_book(folder: &ScratchFolder) -> FileInStorage {
        let entries: Vec<ArchiveEntry> = (0..RACED_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.webp"),
                bytes: page_webp(7, index, PageShape::Spread).unwrap(),
            })
            .collect();
        FileInStorage {
            storage: Arc::new(LocalStorage),
            path: folder.write("book.cbz", &cbz(&entries, Compression::Stored).unwrap()),
        }
    }

    fn ready_fixture(folder: &ScratchFolder) -> (FileInStorage, Ready) {
        let stored = webp_book(folder);
        let file = BookFileAt {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry { crc32: 7, size: 1 }]).unwrap(),
            ),
            rev: 1,
        };
        (
            stored,
            Ready {
                file,
                known: None,
                reading: StoredReading::NotStarted,
                stored_as: BookFileId::UNSTORED,
            },
        )
    }

    #[tokio::test]
    async fn reads_a_demanded_page_on_the_only_page_worker_while_the_next_book_is_busy() {
        let folder = ScratchFolder::new("ready-book-single-worker");
        let (mut stored, ready) = ready_fixture(&folder);
        let (reached, has_reached) = mpsc::channel();
        let (release, released) = mpsc::channel();
        stored.storage = Arc::new(HeldFolder {
            opened: Mutex::default(),
            held_file: "book.cbz",
            reached: Mutex::new(Some(reached)),
            release: Mutex::new(released),
        });
        let pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        let demanded = pages
            .shared
            .books
            .open(
                ready.file,
                &FileInStorage {
                    storage: Arc::new(LocalStorage),
                    path: folder_book(&folder),
                },
            )
            .unwrap();
        let page = demanded.page(0).unwrap();
        let shared = Arc::clone(&pages.shared);
        pages.speculation.queue(|queue| {
            queue.0 = Some(Box::new(move || {
                let _prepared = shared.prepare(&stored, ready, &|| false);
            }));
        });
        has_reached.recv_timeout(WAIT).unwrap();

        let shared = Arc::clone(&pages.shared);
        let demand = tokio::time::timeout(
            WAIT,
            pages
                .lane
                .read_page(page.path, move || shared.serve(&demanded, page)),
        )
        .await;
        drop(release);

        assert_eq!(demand.unwrap().unwrap().unwrap().content_type, "image/png");
    }

    #[cfg(feature = "rar")]
    #[test]
    fn leaves_rar_first_page_bytes_to_the_validated_demand_read() {
        use omnileaf_testkit::{RarFormat, RarOptions, cbr};

        let folder = ScratchFolder::new("ready-rar-demand-read");
        let (mut stored, ready) = ready_fixture(&folder);
        let page = page_png(3, 0, PageShape::Portrait).unwrap();
        let archive = cbr(
            &[ArchiveEntry {
                name: "page.png".to_owned(),
                bytes: page.clone(),
            }],
            &RarOptions::of(RarFormat::RAR5),
        )
        .unwrap();
        stored.path = folder.write("book.cbr", &archive);
        let pages = Pages::open(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();

        let prepared = pages.shared.prepare(&stored, ready, &|| false).unwrap();
        let path = prepared.first_page;
        let opened = pages.shared.keep_prepared(prepared, None).opened;

        assert!(!pages.shared.memory().contains(&path));
        assert_eq!(
            pages
                .shared
                .serve(&opened, opened.page(0).unwrap())
                .unwrap()
                .bytes,
            page
        );
    }

    #[test]
    fn keeps_next_book_metadata_when_the_page_cache_is_full() {
        let folder = ScratchFolder::new("ready-metadata-full-cache");
        let (stored, ready) = ready_fixture(&folder);
        let pages = Pages::open(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();
        let previous_page = PagePath {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry { crc32: 8, size: 1 }]).unwrap(),
            ),
            rev: 1,
            index: 0,
            crop: PageCrop::Whole,
        };
        let previous_bytes = page_webp(8, 0, PageShape::Spread).unwrap();
        *pages.shared.memory() = PageMemory::new(u64::try_from(previous_bytes.capacity()).unwrap());
        pages.shared.keep_in_memory(
            previous_page,
            Arc::new(ServedPage {
                bytes: previous_bytes,
                content_type: "image/webp",
            }),
        );

        let prepared = pages.shared.prepare(&stored, ready, &|| false);

        let prepared = prepared.unwrap();
        let next = prepared.opened.file;
        let opened = pages.shared.keep_prepared(prepared, None).opened;
        assert_eq!(opened.page_count, usize::try_from(RACED_PAGES).unwrap());
        assert!(pages.shared.books.get(next).is_some());
        assert!(pages.shared.memory().ready.is_none());
        assert!(pages.shared.memory().contains(&previous_page));
    }

    #[test]
    fn declines_preparing_an_encoded_page_larger_than_the_memory_budget() {
        let folder = ScratchFolder::new("ready-page-over-budget");
        let (stored, ready) = ready_fixture(&folder);
        let pages = Pages::open(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();
        *pages.shared.memory() = PageMemory::new(1);

        let prepared = pages.shared.prepare(&stored, ready, &|| false);

        assert!(prepared.unwrap().first_served.is_none());
        assert_eq!(pages.shared.memory().asked.stored_bytes(), 0);
    }

    #[test]
    fn evicts_the_ready_page_for_a_demanded_page_before_promotion() {
        let folder = ScratchFolder::new("ready-page-evicted");
        let (stored, ready) = ready_fixture(&folder);
        let pages = Pages::open(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();
        let ready_size = page_webp(7, 0, PageShape::Spread).unwrap().len();
        *pages.shared.memory() = PageMemory::new(u64::try_from(ready_size).unwrap());
        let prepared = pages.shared.prepare(&stored, ready, &|| false).unwrap();
        let ready_path = prepared.first_page;
        let demanded_path = PagePath {
            index: 1,
            ..ready_path
        };
        pages.shared.keep_in_memory(
            demanded_path,
            Arc::new(ServedPage {
                content_type: "image/webp",
                bytes: vec![0; ready_size],
            }),
        );

        pages.shared.keep_prepared(prepared, None);

        assert!(pages.shared.memory().contains(&demanded_path));
        assert!(!pages.shared.memory().contains(&ready_path));
    }

    #[test]
    fn leaves_the_archive_available_while_the_page_waits_for_a_decode_permit() {
        let folder = ScratchFolder::new("archive-unlocked-before-transcode");
        let (stored, ready) = ready_fixture(&folder);
        let decodes = Arc::new(DecodePermits::new(1));
        let pages = Pages::open(folder.path().join("transcodes"), Arc::clone(&decodes)).unwrap();
        *pages.shared.undecodable.write().unwrap() = HashSet::from([ProbedFormat::Webp]);
        let opened = pages.shared.books.open(ready.file, &stored).unwrap();
        let page = opened.page(0).unwrap();
        let permit = decodes.hold();

        let (is_waiting, is_locked) = thread::scope(|scope| {
            let requested = scope.spawn(|| pages.shared.serve(&opened, page).unwrap());
            let deadline = std::time::Instant::now() + WAIT;
            while !decodes.has_waiter() && std::time::Instant::now() < deadline {
                thread::yield_now();
            }
            let state = (decodes.has_waiter(), opened.archive_is_locked());
            drop(permit);
            requested.join().unwrap();
            state
        });

        assert!(is_waiting);
        assert!(!is_locked);
    }

    #[test]
    fn hands_a_page_two_jobs_ask_for_at_once_to_both_from_a_single_transcode() {
        let folder = ScratchFolder::new("pages-in-flight");
        let stored = webp_book(&folder);
        let pages = Pages::open(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();
        *pages.shared.undecodable.write().unwrap() = HashSet::from([ProbedFormat::Webp]);
        let file = BookFileAt {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry { crc32: 7, size: 1 }]).unwrap(),
            ),
            rev: 1,
        };
        let opened = pages.shared.books.open(file, &stored).unwrap();

        let shared_both = (0..RACED_PAGES).all(|index| {
            let page = opened.page(index).unwrap();
            let start = Barrier::new(2);
            let [first, second] = thread::scope(|scope| {
                [(); 2]
                    .map(|()| {
                        scope.spawn(|| {
                            start.wait();
                            pages.shared.serve(&opened, page).unwrap()
                        })
                    })
                    .map(|job| job.join().unwrap())
            });
            Arc::ptr_eq(&first, &second)
        });

        assert!(shared_both);
    }

    fn started_at(position_page: Option<u32>) -> StoredReading {
        StoredReading::Started { position_page }
    }

    fn read_at(position_page: Option<u32>) -> StoredReading {
        StoredReading::Read { position_page }
    }

    #[test]
    fn opens_a_book_read_before_on_the_page_reading_it_again_reached() {
        let start = start_page(read_at(Some(13)), PAGE_COUNT);

        assert_eq!(start, 13);
    }

    #[test]
    fn opens_on_the_first_page_a_book_read_to_its_last_page() {
        let starts =
            [read_at(Some(29)), read_at(Some(40))].map(|reading| start_page(reading, PAGE_COUNT));

        assert_eq!(starts, [0, 0]);
    }

    #[test]
    fn opens_a_started_book_on_the_page_reading_goes_on_from() {
        let start = start_page(started_at(Some(13)), PAGE_COUNT);

        assert_eq!(start, 13);
    }

    #[test]
    fn opens_on_the_last_page_a_book_whose_position_is_past_its_end() {
        let start = start_page(started_at(Some(40)), PAGE_COUNT);

        assert_eq!(start, 29);
    }

    #[test]
    fn opens_on_the_first_page_a_book_with_no_position_to_go_on_from() {
        let starts = [StoredReading::NotStarted, started_at(None), read_at(None)]
            .map(|reading| start_page(reading, PAGE_COUNT));

        assert_eq!(starts, [0, 0, 0]);
    }

    #[test]
    fn opens_a_book_with_no_pages_on_its_first_page() {
        let start = start_page(started_at(Some(3)), 0);

        assert_eq!(start, 0);
    }
}
