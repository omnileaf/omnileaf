use std::{
    borrow::Cow,
    collections::HashSet,
    io,
    num::NonZeroUsize,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, RwLock, Weak},
    time::Duration,
};

use omnileaf_cache::{CacheError, DiskCache, MemoryCache};
use omnileaf_db::catalog::{BookFileId, BookReading as StoredReading, BookToRead, RootLocator};
use omnileaf_formats::{Book, Details, FileVersion, FormatError, SERVED_READ_LIMIT, Storage};
use omnileaf_imaging::{
    BookSideBorders, ImagingError, PageFormat, PanelCrop, PanelCropError, PanelPng, Transcoded,
    crop_full_size_panel_png, crop_panel_png, crop_side_borders, crop_white_borders, page_size,
    shrink_page, transcode,
};
use tokio::{
    sync::oneshot,
    time::{Instant, timeout_at},
};

use crate::{
    BookDamage, BookId, BookPage, Library, LibraryError, OpenedBook, PageCrop, PagePanelCropError,
    PagePanelCropRequest, PagePanels, PagePanelsError, PagePanelsRequest, PagePath,
    PageThumbnailPath, ProbedFormat, ReadingDirection, SeriesId,
    decode_permits::DecodePermits,
    describe_error,
    device_class::{IS_MOBILE, MEBIBYTE},
    error_chain::has_timed_out,
    file_in_storage::FileInStorage,
    file_type::FileType,
    lane::{Job, Lane, LaneStopped},
    library::BookToOpen,
    library_book::kind_and_numbers,
    library_folder::root_folder,
    network_share::{CloudApp, may_be_in_a_cloud},
    open_books::{BookFileAt, LastOpened, OpenBook, OpenBooks, PageAt},
    page_lane::{AskedPageError, PageLane},
    page_panels::PanelAccess,
    page_sizes::{
        PageSizes, SizeFills, SizeScan, SizeWindow, SolidSizeScan, one_size_read_per_page,
        opening_window, probe_window,
    },
    per_app::PerApp,
    ready_book::{NextBookJob, PreparedBook, ReadyBook, ReadyBookRequest, ReadyCause, Readying},
    side_borders::{BookLeft, Measuring, book_side_borders},
};

/// Changes whenever pages are transcoded differently, so no transcode made the old way is served again.
pub(crate) const PAGE_CACHE_VERSION: &str = "v2";
const MEMORY_BUDGET_BYTES: u64 = (if IS_MOBILE { 48 } else { 256 }) * MEBIBYTE as u64;
const TRANSCODE_BUDGET_BYTES: u64 = (if IS_MOBILE { 128 } else { 512 }) * MEBIBYTE as u64;
const PAGES_READ_AHEAD: usize = 4;
/// Android's webview decodes no image past a 25th of the device's memory, about 40 megapixels at four bytes each on a 4 GB phone, so a page past it is shrunk or refused rather than left to end the renderer.
pub(crate) const PAGE_PIXEL_BUDGET: u64 = 40_000_000;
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
    original: bool,
    pub(crate) mutable: bool,
}

pub(crate) struct Pages {
    lanes: PerApp<BookLanes>,
    opening_limit: Duration,
    #[cfg(test)]
    size_scan_observer: Option<crate::page_sizes::SizeScanObserver>,
    shared: Arc<Shared>,
}

struct BookLanes {
    pages: PageLane,
    next_book: Lane<NextBookJob>,
    sizes: Lane<SizeScan>,
}

impl BookLanes {
    fn start(workers: NonZeroUsize) -> io::Result<Self> {
        Ok(Self {
            pages: PageLane::start(WORKER_NAME, workers)?,
            next_book: Lane::start(NEXT_BOOK_WORKER, NonZeroUsize::MIN)?,
            sizes: Lane::start(SIZE_SCAN_WORKER, NonZeroUsize::MIN)?,
        })
    }

    /// Reads an app's pages one at a time, so the one read before a book is left is known.
    fn of_an_app() -> io::Result<Self> {
        Self::start(NonZeroUsize::MIN)
    }
}

struct Shared {
    memory: Arc<Mutex<PageMemory>>,
    in_flight: PagesInFlight,
    books: OpenBooks,
    ready: ReadyBook,
    last_opened: LastOpened,
    panel_owner: Arc<()>,
    size_fills: SizeFills,
    undecodable: RwLock<HashSet<ProbedFormat>>,
    transcode_folder: PathBuf,
    transcodes: OnceLock<Option<DiskCache>>,
    decodes: Arc<DecodePermits>,
    late: Mutex<HashSet<PagePath>>,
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

/// A page of the open book on the page lane, for work on the pixels the reader is shown.
struct OpenPanelPage<'page> {
    shared: &'page Shared,
    opened: &'page OpenBook,
    at: PageAt,
    served: Option<&'page ServedPage>,
    still_open: &'page dyn Fn() -> bool,
}

impl OpenPanelPage<'_> {
    /// The page as the book holds it, or None once the reader left it and for a page of a folder, whose file may have changed since it was shown.
    fn stored(&self) -> Result<Option<Cow<'_, [u8]>>, PagePanelsError> {
        if !(self.still_open)() {
            return Ok(None);
        }
        if let Some(served) = self.served
            && served.original
        {
            return Ok(Some(Cow::Borrowed(&served.bytes)));
        }
        if self.opened.is_folder() {
            return Ok(None);
        }
        let bytes = {
            let mut book = self.opened.lock();
            if !(self.still_open)() {
                return Ok(None);
            }
            book.read_page(self.at.index)?
        };
        Ok((self.still_open)().then_some(Cow::Owned(bytes)))
    }

    /// Crops a page shown shrunk or in another format from its own pixels where they can be had, and otherwise from the ones shown.
    fn crop(self, crop: PanelCrop) -> Result<Option<PanelPng>, PagePanelCropError> {
        let stored = self.stored()?;
        if let Some(bytes) = &stored
            && self.shared.is_shown_as_stored(bytes)
        {
            let _permit = self.shared.decodes.hold();
            return Ok(Some(crop_panel_png(bytes, crop)?));
        }
        let prepared;
        let shown = match (self.served, &stored) {
            (Some(served), _) => served,
            (None, None) => return Ok(None),
            (None, Some(bytes)) => {
                let whole = self.at.path.cropped(PageCrop::Whole);
                prepared = self
                    .shared
                    .prepared(self.opened, whole, bytes.to_vec())
                    .map_err(|error| PagePanelCropError::Show(error.into()))?;
                &prepared
            }
        };
        let _permit = self.shared.decodes.hold();
        if let Some(bytes) = &stored
            && page_size(&shown.bytes).is_ok_and(|size| crop.was_chosen_on(size))
        {
            match crop_full_size_panel_png(bytes, crop) {
                Err(error) if error.is_too_large() => {}
                Err(PanelCropError::Unsupported) => {}
                cropped => return Ok(Some(cropped?)),
            }
        }
        Ok(Some(crop_panel_png(&shown.bytes, crop)?))
    }
}

/// Whether the reader is shown a smaller copy of the page.
fn is_oversized(page: &[u8]) -> bool {
    page_size(page).is_ok_and(|size| size.pixels() > PAGE_PIXEL_BUDGET)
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
    if to_open.found.file != BookFileId::UNSTORED && library.is_book_not_connected(id).await? {
        return library
            .external_book_to_open(id.0)
            .await
            .ok_or(OpenBookError::NotConnected { id });
    }
    Ok(to_open)
}

fn unreadable_copy(found: &BookToRead, source: FormatError) -> OpenBookError {
    OpenBookError::unreadable(BookId(found.id), FileType::of(&found.location), source)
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
            lanes: PerApp::new(BookLanes::start(workers)?, BookLanes::of_an_app),
            opening_limit: SERVED_READ_LIMIT,
            #[cfg(test)]
            size_scan_observer: None,
            shared: Arc::new(Shared {
                memory: Arc::new(Mutex::new(PageMemory::new(MEMORY_BUDGET_BYTES))),
                in_flight: PagesInFlight::default(),
                books: OpenBooks::default(),
                ready: ReadyBook::default(),
                last_opened: LastOpened::default(),
                panel_owner: Arc::new(()),
                size_fills: SizeFills::default(),
                undecodable: RwLock::default(),
                transcode_folder,
                transcodes: OnceLock::new(),
                decodes,
                late: Mutex::default(),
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
        let panel_session = library
            .panel_sessions
            .begin(id, Arc::clone(&self.shared.panel_owner));
        *self
            .shared
            .undecodable
            .write()
            .unwrap_or_else(PoisonError::into_inner) = undecodable.into_iter().collect();
        self.shared.late().clear();
        let to_open = connected_book_to_open(library, id).await?;
        let (to_open, opening, is_filled) = self.open_available_copy(library, to_open).await?;
        let found = &to_open.found;
        let Opening {
            opened,
            sizes,
            probed,
            direction,
        } = opening;
        let direction = match direction {
            WrittenDirection::Read(direction) => direction,
            WrittenDirection::Unread => library.written_reading_direction(id).await?,
        };
        let fill_window = probed
            .as_ref()
            .filter(|window| window.len() < opened.page_count);
        if fill_window.is_none()
            && (is_filled || probed.is_some())
            && !opened.is_replacement()
            && !opened.is_displaced()
        {
            store_sizes(library, found.file, found.rev, sizes.clone()).await;
        }

        let damage = BookDamage::of(opened.damage, found.page_count, opened.page_count);
        if damage.is_none()
            && !opened.is_replacement()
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
        if let Some(window) = fill_window {
            self.fill_sizes_later(&opened, found.file, sizes.clone(), window.clone());
        }
        {
            let page_count = opened.page_count;
            let _lifecycle = library.reader_lifecycle.lock().await;
            if library
                .panel_sessions
                .opened(&panel_session, &opened, found.file)
                && let Err(error) = library.start_reading(id, page_count).await
            {
                tracing::debug!(error = %describe_error(&error), "save the page reached in the book read before this one");
            }
        }
        Ok(OpenedBook {
            bookmarked_pages,
            damage,
            generation: Some(panel_session.generation),
            ..opened_book(to_open, &sizes, start, direction, seconds_per_page)
        })
    }

    async fn open_available_copy(
        &self,
        library: &Library,
        mut candidate: BookToOpen,
    ) -> Result<(BookToOpen, Opening, bool), OpenBookError> {
        let asked_at = Instant::now();
        let mut prepared = self.shared.ready.take(BookId(candidate.found.id));
        let mut first_failure = None;
        let has_explicit_copy = library.opened_file_in_storage(candidate.found.id).is_some();
        loop {
            let verify = has_explicit_copy || first_failure.is_some();
            match self
                .open_in_turn(library, &candidate, prepared.take(), (verify, asked_at))
                .await
            {
                Ok((opened, filled)) => return Ok((candidate, opened, filled)),
                Err(
                    error @ (OpenBookError::FolderClosed { .. }
                    | OpenBookError::NotConnected { .. }
                    | OpenBookError::Unreadable { .. }
                    | OpenBookError::UnsupportedType { .. }),
                ) => {
                    if first_failure.is_none() {
                        first_failure = Some(error);
                    }
                    let Some(alternate) = library.next_book_to_open(&candidate).await? else {
                        return Err(first_failure.unwrap_or(OpenBookError::BookNotFound {
                            id: BookId(candidate.found.id),
                        }));
                    };
                    candidate = alternate;
                }
                Err(error) => return Err(error),
            }
        }
    }

    /// Opens the copy apart from the reads of every other app, and gives up when it has to wait behind a read of its own app for as long as one read of it may take.
    async fn open_in_turn(
        &self,
        library: &Library,
        to_open: &BookToOpen,
        prepared: Option<PreparedBook>,
        (verify, asked_at): (bool, Instant),
    ) -> Result<(Opening, bool), OpenBookError> {
        let found = &to_open.found;
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let app = CloudApp::behind(&found.root);
        let lanes = self.lanes.of(app.as_ref());
        for others in self.lanes.every() {
            others.pages.supersede_other_books(file);
            if !Arc::ptr_eq(&others, &lanes) {
                others.pages.stop_reading_ahead();
            }
        }
        let is_next = app.is_none() || lanes.pages.turn_to(file);
        self.shared.last_opened.record(file);
        let opening = self.open_catalog_copy(library, (to_open, &lanes), prepared, verify);
        if is_next {
            return opening.await;
        }
        timeout_at(asked_at + self.opening_limit, opening)
            .await
            .unwrap_or_else(|_| {
                Err(unreadable_copy(
                    found,
                    FormatError::Read {
                        path: found.location.clone(),
                        source: io::Error::new(
                            io::ErrorKind::TimedOut,
                            "the app still has a book opened before this one to read",
                        ),
                    },
                ))
            })
    }

    async fn open_catalog_copy(
        &self,
        library: &Library,
        (to_open, lanes): (&BookToOpen, &BookLanes),
        prepared: Option<PreparedBook>,
        verify: bool,
    ) -> Result<(Opening, bool), OpenBookError> {
        let found = &to_open.found;
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let prepared = self
            .try_prepared(found, (library, lanes), prepared.filter(|_| !verify))
            .await?
            .map(|mut prepared| {
                prepared.opened = self
                    .shared
                    .activate_book(prepared.opened, found.file_stamp)
                    .0;
                prepared
            });
        let filled = match self.shared.size_fills.take(file) {
            Some(pending) => pending.sizes.await.ok(),
            None => None,
        };
        let is_filled = filled.is_some();
        let opening = match prepared {
            Some(prepared) => Opening::from_prepared(prepared, filled, found.reading)
                .map_err(|source| unreadable_copy(found, source))?,
            None => {
                self.open_afresh((library, lanes), to_open, filled, verify)
                    .await?
            }
        };
        Ok((opening, is_filled))
    }

    async fn try_prepared(
        &self,
        found: &BookToRead,
        (library, lanes): (&Library, &BookLanes),
        prepared: Option<PreparedBook>,
    ) -> Result<Option<PreparedBook>, LaneStopped> {
        let Some(prepared) = prepared.filter(|prepared| {
            !found.needs_verification
                && prepared.file == found.file
                && prepared.opened.file.rev == found.rev
                && prepared.first_page.index
                    == start_page(found.reading, prepared.opened.page_count)
        }) else {
            return Ok(None);
        };
        let Some(located) = library.book_file(found) else {
            return Ok(None);
        };
        lanes
            .pages
            .run(prepared.opened.file, move || {
                (located.path == prepared.path
                    && file_version(&located).is_some_and(|version| version == prepared.version))
                .then_some(prepared)
            })
            .await
    }

    async fn open_afresh(
        &self,
        (library, lanes): (&Library, &BookLanes),
        BookToOpen { found, .. }: &BookToOpen,
        filled: Option<PageSizes>,
        verify: bool,
    ) -> Result<Opening, OpenBookError> {
        let id = BookId(found.id);
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let runtime_fill = filled.is_some();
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
        let stamp = found.file_stamp;
        let use_checked_open =
            verify || found.needs_verification || found.file == BookFileId::UNSTORED;
        lanes
            .pages
            .run(file, move || {
                let opened = shared
                    .books
                    .catalog_file(file, &located, use_checked_open)
                    .map_err(|source| {
                        if is_folder_gone(&*located.storage, &folder) {
                            OpenBookError::NotConnected { id }
                        } else {
                            OpenBookError::unreadable(id, file_type, source)
                        }
                    })?;
                let (opened, invalidated) = shared.activate_book(opened, stamp);
                let known = if invalidated || (!runtime_fill && opened.is_replacement()) {
                    None
                } else {
                    known
                };
                Ok::<_, OpenBookError>(Opening::of(opened, known, reading))
            })
            .await??
            .map_err(|source| unreadable_copy(found, source))
    }

    /// Answers whether the book is ready, once it is or the attempt is over.
    pub(crate) async fn ready_book(&self, library: &Library, request: ReadyBookRequest) -> bool {
        let Some(preparation) = self.shared.ready.begin(request) else {
            return false;
        };
        let readying = &preparation.readied;
        let job = tokio::select! {
            is_ready = readying.settling().settled() => return is_ready,
            job = self.ready_job(library, request, readying) => job,
        };
        if let Some((lanes, job)) = job {
            let discarded = lanes.next_book.queue(|queue| {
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
        readying.settling().settled().await
    }

    /// Lists the folders down to a book only looked at, since an Android folder is slow to list on the tap that opens a book in it.
    pub(crate) async fn list_folder_of(&self, library: &Library, book: BookId) {
        let found = match library.book_to_read(book).await {
            Ok(Some(found)) => found,
            Ok(None) => return,
            Err(error) => {
                tracing::debug!(error = %describe_error(&error), "leave the folder of a book unlisted");
                return;
            }
        };
        if !matches!(found.root, RootLocator::AndroidTree(_)) || may_be_in_a_cloud(&found.root) {
            return;
        }
        let Some(located) = library.book_file(&found) else {
            return;
        };
        match tokio::task::spawn_blocking(move || located.storage.details(&located.path)).await {
            Ok(Ok(_)) => {}
            Ok(Err(error)) => tracing::debug!(%error, "list the folder of a book looked at"),
            Err(error) => tracing::warn!(%error, "list the folder of a book looked at"),
        }
    }

    async fn ready_job(
        &self,
        library: &Library,
        request: ReadyBookRequest,
        readying: &Readying,
    ) -> Option<(Arc<BookLanes>, Job)> {
        let found = library.book_to_read(request.book).await.inspect_err(|error| {
            tracing::debug!(error = %describe_error(error), "leave a book unready that can't be found");
        }).ok()??;
        if found.needs_verification || found.file == BookFileId::UNSTORED {
            return None;
        }
        if request.cause == ReadyCause::SeriesShown && may_be_in_a_cloud(&found.root) {
            return None;
        }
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
            stamp: found.file_stamp,
        };
        let shared = Arc::clone(&self.shared);
        let lanes = self.lanes.of(located.app.as_ref());
        let job = readying.settling_job(move |readying| {
            shared.prepare(&located, ready, &|| readying.is_dropped())
        });
        Some((lanes, job))
    }

    pub(crate) fn drop_ready_book(&self, generation: u64) {
        self.shared.ready.drop_generation(generation);
    }

    fn fill_sizes_later(
        &self,
        opened: &OpenBook,
        file: BookFileId,
        sizes: PageSizes,
        window: SizeWindow,
    ) {
        let lanes = self.lanes.of(opened.app());
        if opened.size_scan().is_some() {
            let shared = Arc::clone(&self.shared);
            let opened = opened.clone();
            lanes.sizes.queue(|queue| {
                if !shared.last_opened.is_other_than(opened.file) && !opened.is_displaced() {
                    let scan = SolidSizeScan {
                        sizes,
                        window,
                        fill: shared.size_fills.start_scan(opened.file, file),
                        #[cfg(test)]
                        observer: self.size_scan_observer.clone(),
                    };
                    queue.0 = Some(Box::new(move || {
                        scan.scan(&opened, || shared.last_opened.is_other_than(opened.file));
                    }));
                }
            });
        } else {
            let (sender, receiver) = oneshot::channel();
            self.shared.size_fills.insert(opened.file, file, receiver);
            lanes.pages.read_sizes(
                opened.file,
                one_size_read_per_page(opened, sizes, &window, sender),
            );
        }
    }

    /// Whether the page was last left unserved because its file didn't come rather than for what the file holds.
    pub(crate) fn came_too_late(&self, path: PagePath) -> bool {
        self.shared.late().contains(&path)
    }

    pub(crate) async fn page(
        &self,
        library: &Library,
        path: PagePath,
    ) -> Result<Option<Arc<ServedPage>>, PageError> {
        let served = self.served_page(library, path).await;
        let is_late = served.as_ref().is_err_and(|error| has_timed_out(error));
        let mut late = self.shared.late();
        if is_late {
            late.insert(path);
        } else {
            late.remove(&path);
        }
        drop(late);
        served
    }

    /// The page, or nothing for a page of a revision the library no longer holds or past the end of its book.
    async fn served_page(
        &self,
        library: &Library,
        path: PagePath,
    ) -> Result<Option<Arc<ServedPage>>, PageError> {
        let file = BookFileAt {
            book: path.book,
            rev: path.rev,
        };
        let (kept, opened) = {
            let mut memory = self.shared.memory();
            (memory.get(&path), self.shared.books.get(file))
        };
        let opened = match opened {
            Some(opened) => opened,
            None if kept.is_some() => return Ok(kept),
            None => match library.book_to_read(BookId(path.book)).await? {
                Some(found) if found.rev == path.rev => {
                    let Some(stored) = library.book_file(&found) else {
                        return Ok(None);
                    };
                    let shared = Arc::clone(&self.shared);
                    let sessions = Arc::clone(&library.panel_sessions);
                    self.lanes
                        .of(stored.app.as_ref())
                        .pages
                        .run(file, move || {
                            let opened = shared.books.catalog_file(
                                file,
                                &stored,
                                found.needs_verification || found.file == BookFileId::UNSTORED,
                            )?;
                            let before = sessions.open_copy_of(file);
                            let (opened, _) = shared.activate_book(opened, found.file_stamp);
                            if before.is_some_and(|before| opened.reopens(&before)) {
                                sessions.follow(&opened);
                            }
                            Ok::<_, FormatError>(opened)
                        })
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
            self.lanes
                .of(opened.app())
                .pages
                .read_page(page.path, move || {
                    let _foreground = reading.reserve_foreground_read();
                    shared.serve(&reading, page)
                })
                .await??
        };
        if opened.is_displaced() {
            return Ok(None);
        }
        if path.crop == PageCrop::Whole {
            opened.note_folder_page(index, &served);
        }
        self.read_ahead(&opened, page.index.saturating_add(1), path.crop);
        if !opened.is_replacement()
            && !opened.is_displaced()
            && let Some((file, sizes)) = self.shared.size_fills.take_finished(opened.file)
        {
            store_sizes(library, file, path.rev, sizes).await;
        }
        Ok(Some(served))
    }

    pub(crate) async fn panel_crop_is_current(
        &self,
        library: &Library,
        request: PagePanelCropRequest,
    ) -> Result<bool, PagePanelsError> {
        let Some(access) = library.panel_sessions.current(Some(request.generation)) else {
            return Ok(false);
        };
        let Some(page) = access.page(request.path, &self.shared.panel_owner) else {
            return Ok(false);
        };
        Ok(access.copy_is_current(library, true).await?
            && (!access.opened.is_folder()
                || access.opened.served_folder_page(page.index).is_some()))
    }

    pub(crate) async fn crop_panel(
        &self,
        library: &Library,
        PagePanelCropRequest {
            path,
            generation,
            crop,
        }: PagePanelCropRequest,
    ) -> Result<Option<PanelPng>, PagePanelCropError> {
        self.with_open_panel_page(library, (path, Some(generation)), move |page| {
            page.crop(crop)
        })
        .await
    }

    pub(crate) async fn page_panels(
        &self,
        library: &Library,
        PagePanelsRequest { path, direction }: PagePanelsRequest,
    ) -> Result<Option<PagePanels>, PagePanelsError> {
        self.with_open_panel_page(library, (path, None), move |page| {
            if page.served.is_some_and(|served| !served.original) {
                return Ok(None);
            }
            let Some(bytes) = page.stored()? else {
                return Ok(None);
            };
            PagePanels::analyze(&bytes, direction, &page.shared.decodes).map(Some)
        })
        .await
    }

    async fn with_open_panel_page<T, E>(
        &self,
        library: &Library,
        (path, generation): (PagePath, Option<u32>),
        use_page: impl FnOnce(OpenPanelPage<'_>) -> Result<Option<T>, E> + Send + 'static,
    ) -> Result<Option<T>, E>
    where
        T: Send + 'static,
        E: From<PagePanelsError> + Send + 'static,
    {
        let Some(access) = library.panel_sessions.current(generation) else {
            return Ok(None);
        };
        let PanelAccess {
            session,
            opened,
            crop_epoch,
        } = &access;
        let crop_epoch = *crop_epoch;
        let Some(PageAt { index, .. }) = access.page(path, &self.shared.panel_owner) else {
            return Ok(None);
        };
        let file = opened.file;
        let copy = library.panel_page_copy(file, session.copy).await;
        if !library.panel_sessions.contains(session, crop_epoch) {
            return Ok(None);
        }
        let Some((source, needs_verification)) = copy
            .map_err(PagePanelsError::from)?
            .filter(|(source, _)| opened.is_at(source))
        else {
            return Ok(None);
        };
        let must_verify = needs_verification || opened.is_replacement();
        let shared = Arc::clone(&self.shared);
        let reading = Arc::clone(session);
        let sessions = Arc::clone(&library.panel_sessions);
        let archive = opened.clone();
        let result = self
            .lanes
            .of(opened.app())
            .pages
            .read_page(path, move || -> Result<_, PagePanelsError> {
                let still_open = || {
                    !reading.is_closed()
                        && !archive.is_displaced()
                        && (crop_epoch.is_none() || sessions.contains(&reading, crop_epoch))
                };
                if !still_open() {
                    return Ok(None);
                }
                if must_verify && (!source.holds(file.book) || !still_open()) {
                    return Ok(None);
                }
                let served = if archive.is_folder() {
                    archive.served_folder_page(index)
                } else {
                    shared.memory().get(&path)
                };
                let outcome = use_page(OpenPanelPage {
                    shared: &shared,
                    opened: &archive,
                    at: PageAt { path, index },
                    served: served.as_deref(),
                    still_open: &still_open,
                });
                Ok(Some((outcome, served)))
            })
            .await;
        if !library.panel_sessions.contains(session, crop_epoch) {
            return Ok(None);
        }
        let outcome = match result {
            Ok(outcome) => outcome?,
            Err(AskedPageError::Superseded) => return Ok(None),
            Err(AskedPageError::Stopped(error)) => return Err(PagePanelsError::from(error).into()),
        };
        let Some((outcome, served)) = outcome else {
            return Ok(None);
        };
        let permitted = access.copy_is_current(library, must_verify).await?;
        let same_folder_page = !opened.is_folder()
            || served
                .zip(opened.served_folder_page(index))
                .is_some_and(|(before, now)| Arc::ptr_eq(&before, &now));
        if permitted && same_folder_page {
            outcome
        } else {
            Ok(None)
        }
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
                let foreground = opened.reserve_foreground_read();
                Box::new(move || {
                    let _foreground = foreground;
                    if let Err(error) = shared.serve(&opened, page) {
                        tracing::debug!(path = %page.path, error = %describe_error(&error), "read a page ahead");
                    }
                })
            })
            .collect();
        drop(memory);
        self.lanes
            .of(opened.app())
            .pages
            .prefetch(opened.file, jobs);
    }
}

impl Shared {
    fn late(&self) -> MutexGuard<'_, HashSet<PagePath>> {
        self.late.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn memory(&self) -> MutexGuard<'_, PageMemory> {
        self.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads the page into memory unless another job read it meanwhile, a job asking for a page another is reading waiting for that one's result.
    fn serve(&self, opened: &OpenBook, page: PageAt) -> Result<Arc<ServedPage>, PageError> {
        let PageAt { path, index } = page;
        let _claim = self.in_flight.claim(path);
        if opened.is_displaced() {
            return Err(BookLeft.into());
        }
        if let Some(page) = self.memory().get(&path) {
            return Ok(page);
        }
        let is_left = || opened.is_displaced() || self.last_opened.is_other_than(opened.file);
        let page = self.read(opened, PageAt { path, index }, &is_left)?;
        let mut memory = self.memory();
        if opened.is_displaced() {
            return Err(BookLeft.into());
        }
        memory.insert(path, Arc::clone(&page));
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
            Arc::new(self.prepared(opened, whole_path, bytes)?)
        };
        Ok(self.cropped_as_asked(opened, path, whole, is_left)?)
    }

    #[cfg(test)]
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
        let opened = self.books.prepare(ready.file, located, &version)
            .inspect_err(|error| {
                tracing::debug!(error = %describe_error(error), "leave a book unready whose file can't be opened");
            })
            .ok()?;
        if is_dropped() || (opened.size_scan().is_some() && opened.version() != Some(&version)) {
            return None;
        }
        let known = if !opened.matches_catalog_stamp(ready.stamp)
            || self.books.differs_from_open_version(&opened)
        {
            None
        } else {
            ready.known
        };
        let first = opened.page(start_page(ready.reading, opened.page_count))?;
        let Opening {
            opened,
            sizes,
            probed,
            direction,
        } = Opening::unless_cancelled(opened, known, ready.reading, is_dropped)?;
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
        if self.needs_transcoding(format) || is_oversized(&bytes) {
            return None;
        }
        Some(ServedPage {
            content_type: format.content_type(),
            bytes,
            original: true,
            mutable: opened.is_folder(),
        })
    }

    fn activate_book(&self, opened: OpenBook, stamp: Option<(u64, i64)>) -> (OpenBook, bool) {
        let mut memory = self.memory();
        let (opened, replaced) = self.books.activate(opened);
        let invalidated =
            replaced || (!opened.matches_catalog_stamp(stamp) && opened.mark_replacement());
        if invalidated {
            memory
                .asked
                .retain(|path| path.book != opened.file.book || path.rev != opened.file.rev);
            self.size_fills.take(opened.file);
        }
        (opened, invalidated)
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
            PageCrop::Borders => self.cropped(opened, path, whole, |page| {
                let _decoding = self.decodes.hold();
                crop_white_borders(page)
            }),
            PageCrop::SideBorders => {
                let book = self.side_borders_of(opened, is_left)?;
                if book.crops_nothing() {
                    return Ok(whole);
                }
                self.cropped(opened, path, whole, |page| {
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
                kept: self.transcodes_for(opened),
                is_left,
            },
        )
    }

    fn prepared(
        &self,
        opened: &OpenBook,
        path: PagePath,
        bytes: Vec<u8>,
    ) -> Result<ServedPage, PageError> {
        let format = PageFormat::sniff(&bytes).ok_or(PageError::NotAnImage)?;
        let is_oversized = is_oversized(&bytes);
        if !is_oversized && !self.needs_transcoding(format) {
            return Ok(ServedPage {
                content_type: format.content_type(),
                bytes,
                original: true,
                mutable: opened.is_folder(),
            });
        }
        let key = path.cache_key()?;
        let cache = self.transcodes_for(opened);
        if let Some(cached) = cache.and_then(|cache| cache.get(&key))
            && let Some(format) = PageFormat::sniff(&cached)
        {
            return Ok(ServedPage {
                content_type: format.content_type(),
                bytes: cached,
                original: false,
                mutable: opened.is_folder(),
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
            original: false,
            mutable: opened.is_folder(),
        })
    }

    fn cropped(
        &self,
        opened: &OpenBook,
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
        let cache = self.transcodes_for(opened);
        if let Some(kept) = cache.and_then(|cache| cache.get(&key))
            && let Some(format) = PageFormat::sniff(&kept)
        {
            return Arc::new(ServedPage {
                content_type: format.content_type(),
                bytes: kept,
                original: false,
                mutable: whole.mutable,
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
                    original: false,
                    mutable: whole.mutable,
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

    fn is_shown_as_stored(&self, page: &[u8]) -> bool {
        !is_oversized(page)
            && PageFormat::sniff(page).is_none_or(|format| !self.needs_transcoding(format))
    }

    fn needs_transcoding(&self, format: PageFormat) -> bool {
        let undecodable = self
            .undecodable
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        ProbedFormat::of(format).is_some_and(|probed| undecodable.contains(&probed))
    }

    fn transcodes_for(&self, opened: &OpenBook) -> Option<&DiskCache> {
        if opened.is_replacement() || opened.is_displaced() {
            None
        } else {
            self.transcodes()
        }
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

    fn promote(&self, opened: &OpenBook, path: PagePath) {
        let Some(memory) = self.memory.upgrade() else {
            return;
        };
        let mut cache = memory.lock().unwrap_or_else(PoisonError::into_inner);
        if !opened.is_displaced()
            && let Some(ready) = cache.take_ready(&self.owner)
        {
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

/// What the book's `ComicInfo` says of its direction.
#[derive(Clone, Copy)]
pub(crate) enum WrittenDirection {
    Read(Option<ReadingDirection>),
    /// A read of it failed, so the direction it gave before still holds.
    Unread,
}

struct Opening {
    opened: OpenBook,
    sizes: PageSizes,
    probed: Option<SizeWindow>,
    direction: WrittenDirection,
}

impl Opening {
    fn from_prepared(
        prepared: PreparedBook,
        filled: Option<PageSizes>,
        reading: StoredReading,
    ) -> Result<Self, FormatError> {
        let opened = prepared.opened;
        if opened.is_replacement() && prepared.probed.is_none() && filled.is_none() {
            return Opening::of(opened, None, reading);
        }
        if let Some(page) = prepared.first_served {
            page.promote(&opened, prepared.first_page);
        }
        let (sizes, probed) = match filled {
            Some(sizes) if sizes.len() == opened.page_count => (sizes, None),
            Some(_) | None => (prepared.sizes, prepared.probed),
        };
        Ok(Self {
            opened,
            sizes,
            probed,
            direction: prepared.direction,
        })
    }

    fn of(
        opened: OpenBook,
        known: Option<PageSizes>,
        reading: StoredReading,
    ) -> Result<Self, FormatError> {
        let direction = written_direction(&mut opened.lock())?;
        Ok(match known {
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
                let (sizes, window) = probe_window(&mut opened.lock(), window)?;
                Self {
                    opened,
                    sizes,
                    probed: Some(window),
                    direction,
                }
            }
        })
    }

    fn unless_cancelled(
        opened: OpenBook,
        known: Option<PageSizes>,
        reading: StoredReading,
        cancelled: &dyn Fn() -> bool,
    ) -> Option<Self> {
        let direction = written_direction(&mut opened.lock()).ok()?;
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
                let (sizes, window) = crate::page_sizes::probe_window_unless_cancelled(
                    &mut opened.lock(),
                    window,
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
    stamp: Option<(u64, i64)>,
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
    BookToOpen {
        found,
        place,
        earlier_series,
    }: BookToOpen,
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
    let (kind, numbers) = kind_and_numbers(found.numbering);
    OpenedBook {
        id: BookId(found.id),
        generation: None,
        title: found.title,
        series: SeriesId(found.series),
        earlier_series: earlier_series.into_iter().map(SeriesId).collect(),
        new_series_folder: found.new_series_folder.map(crate::FolderId),
        series_number: found.series_number,
        series_title: found.series_title,
        pages,
        start_page,
        reading: found.reading.into(),
        kind,
        numbers,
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

/// Fails only when the book's file didn't come, since the book would open in a direction that may be wrong.
fn written_direction(book: &mut Book) -> Result<WrittenDirection, FormatError> {
    let error = match book.comic_info() {
        Ok(comic_info) => {
            let direction = comic_info.and_then(|info| info.reading_direction);
            return Ok(WrittenDirection::Read(direction.map(Into::into)));
        }
        Err(error) if error.has_timed_out() => return Err(error),
        Err(error) => error,
    };
    tracing::debug!(
        error = %describe_error(&error),
        "open a book whose ComicInfo can't be read without the direction it gives"
    );
    Ok(if error.is_failed_read() {
        WrittenDirection::Unread
    } else {
        WrittenDirection::Read(None)
    })
}

#[cfg(test)]
mod silent_app_tests;

#[cfg(test)]
mod tests {
    use std::{
        ffi::OsStr,
        sync::{Barrier, mpsc},
        thread,
        time::Duration,
    };

    use omnileaf_formats::{Entry, LocalStorage, StoredFile};
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};
    use omnileaf_testkit::{
        ArchiveEntry, Compression, Packing, PageShape, ScratchFolder, cb7, cbz, page_png,
        page_webp, strip_jpeg, strip_jpeg_in_scans,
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

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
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

    fn any_book() -> BookFileAt {
        BookFileAt {
            book: omnileaf_sync_proto::BookId::local(
                &Fingerprint::pmf1([ImageEntry { crc32: 9, size: 9 }]).unwrap(),
            ),
            rev: 1,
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

    #[test]
    fn a_cached_reader_for_the_same_revision_opens_the_selected_copy() {
        let folder = ScratchFolder::new("panel-open-copy");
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

        let mut sources = Vec::new();
        for (name, shape) in [("old", PageShape::Portrait), ("new", PageShape::Spread)] {
            let bytes = page_png(3, 0, shape).unwrap();
            let folder_page = format!("{name}/001.png");
            folder.write(&folder_page, &bytes);
            let zip = cbz(
                &[ArchiveEntry {
                    name: "001.png".to_owned(),
                    bytes: bytes.clone(),
                }],
                Compression::Stored,
            )
            .unwrap();
            let archive = format!("{name}.cbz");
            folder.write(&archive, &zip);
            sources.push((name, archive, bytes));
        }
        let [(old_folder, old_zip, _), (new_folder, new_zip, expected)] = sources.as_slice() else {
            panic!("exactly two copies are required");
        };
        let storage: Arc<dyn Storage> = Arc::new(LocalStorage);
        for (old, new) in [
            (old_folder.to_string(), new_folder.to_string()),
            (old_zip.clone(), new_zip.clone()),
        ] {
            let stored = |path: &str| FileInStorage {
                storage: Arc::clone(&storage),
                path: folder.path().join(path),
                app: None,
            };
            let previous = pages.shared.books.open(file, &stored(&old)).unwrap();
            let actual = pages
                .shared
                .books
                .catalog_file(file, &stored(&new), false)
                .unwrap();
            let actual = pages.shared.activate_book(actual, None).0;
            assert!(previous.is_displaced());
            assert!(
                pages
                    .shared
                    .serve(&previous, previous.page(0).unwrap())
                    .is_err()
            );
            assert_eq!(
                pages
                    .shared
                    .serve(&actual, actual.page(0).unwrap())
                    .unwrap()
                    .bytes,
                *expected,
            );
            assert_eq!(
                page_size(&actual.lock().read_page(0).unwrap()).unwrap(),
                page_size(expected).unwrap()
            );
        }
    }

    const CROPPED_PAGE: &str = "library/Sample Series/Book/001.png";

    struct Cropping {
        folder: ScratchFolder,
        library: Library,
        router: crate::ResourceRouter,
        original: Vec<u8>,
        book: BookId,
        request: crate::PagePanelCropRequest,
    }

    impl Cropping {
        async fn opened(name: &str) -> Self {
            let original = page_png(3, 0, PageShape::Portrait).unwrap();
            Self::opened_from(name, (CROPPED_PAGE, &original.clone()), original).await
        }

        /// Opens a book of one page, which a file of the library is or holds, on a webview that reads no WebP.
        async fn opened_from(name: &str, (place, file): (&str, &[u8]), original: Vec<u8>) -> Self {
            let folder = ScratchFolder::new(name);
            folder.write(place, file);
            let library = Library::open(folder.path().join("home"), ScanClock)
                .await
                .unwrap();
            library
                .add_folder(folder.path().join("library"))
                .await
                .unwrap();
            let listing = crate::LibraryListing::default();
            let series = library.series(listing, None).await.unwrap().series[0].id;
            let listing = crate::SeriesBookListing::default();
            let listed = library.series_books(series, listing, None).await.unwrap();
            let book = listed.books[0].id;
            let router = crate::ResourceRouter::open(&folder.path().join("cache")).unwrap();
            let undecodable = vec![ProbedFormat::Webp];
            let opened = router.open_book(&library, book, undecodable).await.unwrap();
            let request = crate::PagePanelCropRequest {
                path: opened.pages[0].path,
                generation: opened.generation.unwrap(),
                crop: omnileaf_imaging::PanelCrop {
                    rect: omnileaf_imaging::PanelRect {
                        x: 1,
                        y: 2,
                        width: 3,
                        height: 4,
                    },
                    page_size: page_size(&original).unwrap(),
                    turn: omnileaf_imaging::CropTurn::Upright,
                },
            };
            Self {
                folder,
                library,
                router,
                original,
                book,
                request,
            }
        }

        async fn serve_page(&self) {
            let served = self
                .router
                .respond(&self.library, &format!("/{}", self.request.path))
                .await;
            assert!(matches!(served, crate::Resource::Volatile { .. }));
        }

        /// Asks for the whole page at the size of the picture the reader was given.
        async fn crop_everything_shown(&mut self) -> PanelPng {
            let path = format!("/{}", self.request.path);
            let served = self.router.respond(&self.library, &path).await;
            let (crate::Resource::Immutable { body, .. } | crate::Resource::Volatile { body, .. }) =
                served
            else {
                panic!("the page was not served");
            };
            let shown = page_size(&body).unwrap();
            self.request.crop = PanelCrop {
                rect: omnileaf_imaging::PanelRect {
                    x: 0,
                    y: 0,
                    width: shown.width,
                    height: shown.height,
                },
                page_size: shown,
                turn: omnileaf_imaging::CropTurn::Upright,
            };
            self.crop(self.request).await.unwrap()
        }

        async fn crop(&self, request: crate::PagePanelCropRequest) -> Option<PanelPng> {
            let cropped = self
                .router
                .crop_panel(&self.library, request)
                .await
                .unwrap();
            let is_current = self
                .router
                .panel_crop_is_current(&self.library, request)
                .await
                .unwrap();
            assert_eq!(cropped.is_some(), is_current);
            cropped
        }
    }

    #[tokio::test]
    async fn crops_the_page_the_reader_was_shown_and_leaves_the_book_as_it_was() {
        let open = Cropping::opened("panel-crop-shown").await;
        assert_eq!(open.crop(open.request).await, None);
        open.serve_page().await;
        let changed = page_png(4, 0, PageShape::Portrait).unwrap();
        open.folder.write(CROPPED_PAGE, &changed);
        let before = open.library.book_to_read(open.book).await.unwrap().unwrap();

        let cropped = open.crop(open.request).await.unwrap();

        assert_eq!(
            cropped,
            crop_panel_png(&open.original, open.request.crop).unwrap()
        );
        let after = open.library.book_to_read(open.book).await.unwrap().unwrap();
        assert_eq!(before.reading, after.reading);
        assert_eq!(
            std::fs::read(open.folder.path().join(CROPPED_PAGE)).unwrap(),
            changed
        );
    }

    fn cbz_of(name: &str, page: &[u8]) -> Vec<u8> {
        let entry = ArchiveEntry {
            name: name.to_owned(),
            bytes: page.to_vec(),
        };
        cbz(&[entry], Compression::Stored).unwrap()
    }

    #[tokio::test]
    async fn crops_a_page_shown_shrunk_at_its_own_size() {
        let page = strip_jpeg(6000, 9000).unwrap();
        let book = cbz_of("001.jpg", &page);
        let place = "library/Sample Series/Book.cbz";
        let mut open = Cropping::opened_from("panel-crop-shrunk", (place, &book), page).await;

        let cropped = open.crop_everything_shown().await;

        assert!(open.request.crop.page_size.pixels() <= PAGE_PIXEL_BUDGET);
        assert_eq!(
            page_size(&cropped.whole).unwrap(),
            page_size(&open.original).unwrap()
        );
        assert!(cropped.smaller.is_some());
    }

    #[tokio::test]
    async fn crops_a_shrunk_page_the_webview_drew_smaller_still_at_its_own_size() {
        let page = strip_jpeg(6000, 9000).unwrap();
        let book = cbz_of("001.jpg", &page);
        let place = "library/Sample Series/Book.cbz";
        let mut open =
            Cropping::opened_from("panel-crop-drawn-smaller", (place, &book), page).await;
        open.crop_everything_shown().await;
        let half = |length: u32| length.div_ceil(2);
        let crop = &mut open.request.crop;
        for side in [
            &mut crop.page_size.width,
            &mut crop.page_size.height,
            &mut crop.rect.width,
            &mut crop.rect.height,
        ] {
            *side = half(*side);
        }

        let cropped = open.crop(open.request).await.unwrap();

        assert_eq!(
            page_size(&cropped.whole).unwrap(),
            page_size(&open.original).unwrap()
        );
    }

    #[tokio::test]
    async fn crops_a_shrunk_page_too_large_to_read_whole_as_it_was_shown() {
        let page = strip_jpeg_in_scans(6400, 10000).unwrap();
        let book = cbz_of("001.jpg", &page);
        let place = "library/Sample Series/Book.cbz";
        let mut open = Cropping::opened_from("panel-crop-in-scans", (place, &book), page).await;

        let cropped = open.crop_everything_shown().await;

        assert_eq!(
            page_size(&cropped.whole).unwrap(),
            open.request.crop.page_size
        );
    }

    #[tokio::test]
    async fn crops_a_shrunk_page_of_a_folder_as_it_was_shown() {
        let page = strip_jpeg(6000, 9000).unwrap();
        let place = "library/Sample Series/Book/001.jpg";
        let mut open =
            Cropping::opened_from("panel-crop-shrunk-folder", (place, &page.clone()), page).await;

        let cropped = open.crop_everything_shown().await;

        let shown = open.request.crop.page_size;
        assert!(shown.pixels() <= PAGE_PIXEL_BUDGET);
        assert_eq!(page_size(&cropped.whole).unwrap(), shown);
    }

    #[tokio::test]
    async fn crops_the_own_pixels_of_a_page_the_webview_is_given_in_another_format() {
        let page = page_webp(4, 0, PageShape::Portrait).unwrap();
        let book = cbz_of("001.webp", &page);
        let place = "library/Sample Series/Book.cbz";
        let mut open = Cropping::opened_from("panel-crop-webp", (place, &book), page).await;

        let cropped = open.crop_everything_shown().await;

        assert_eq!(
            cropped,
            crop_panel_png(&open.original, open.request.crop).unwrap()
        );
    }

    #[tokio::test]
    async fn crops_only_for_the_opening_the_reader_is_in() {
        let open = Cropping::opened("panel-crop-session").await;
        open.serve_page().await;
        let cropped = open.crop(open.request).await;
        assert!(cropped.is_some());

        let pending = open.library.panel_sessions.begin(open.book, Arc::new(()));
        assert_eq!(open.crop(open.request).await, None);
        drop(pending);
        open.library.close_book(open.book).await.unwrap();
        assert_eq!(open.crop(open.request).await, None);
        let reopened = open
            .router
            .open_book(&open.library, open.book, Vec::new())
            .await
            .unwrap();
        open.serve_page().await;
        let current = crate::PagePanelCropRequest {
            generation: reopened.generation.unwrap(),
            ..open.request
        };

        assert_eq!(reopened.pages[0].path, open.request.path);
        assert_eq!(open.crop(open.request).await, None);
        assert_eq!(open.crop(current).await, cropped);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_slow_panel_verification_uses_the_page_lane_and_expires_on_close() {
        let folder = ScratchFolder::new("panel-verify-lane");
        for index in 0..FOLDER_PAGES {
            folder.write(
                &format!("library/Sample Series/Book/{index:03}.png"),
                &page_png(3, index, PageShape::Portrait).unwrap(),
            );
        }
        let home = folder.path().join("home");
        let mut library = Library::open(home.clone(), ScanClock).await.unwrap();
        library
            .add_folder(folder.path().join("library"))
            .await
            .unwrap();
        let series = library
            .series(crate::LibraryListing::default(), None)
            .await
            .unwrap();
        let listed = library
            .series_books(
                series.series[0].id,
                crate::SeriesBookListing::default(),
                None,
            )
            .await
            .unwrap();
        let book = listed.books[0].id;
        let (release, released) = mpsc::channel();
        let storage = Arc::new(HeldFolder {
            opened: Mutex::default(),
            held_file: "000.png",
            reached: Mutex::new(None),
            release: Mutex::new(released),
        });
        library.local_storage = Arc::clone(&storage) as Arc<dyn Storage>;
        let library = Arc::new(library);
        let pages = Arc::new(
            Pages::with_workers(
                folder.path().join("transcodes"),
                Arc::new(DecodePermits::new(1)),
                NonZeroUsize::MIN,
            )
            .unwrap(),
        );
        let opened = pages.open_book(&library, book, Vec::new()).await.unwrap();
        let lanes = pages.lanes.of(None);
        lanes.pages.prefetch(any_book(), Vec::new());
        lanes.pages.run(any_book(), || ()).await.unwrap();

        omnileaf_db::rusqlite::Connection::open(home.join("library.sqlite"))
            .unwrap()
            .execute("UPDATE book_file SET rename_eligible = 0", [])
            .unwrap();
        storage.opened.lock().unwrap().clear();
        let (reached, has_reached) = mpsc::channel();
        *storage.reached.lock().unwrap() = Some(reached);
        let request = PagePanelsRequest {
            path: opened.pages[0].path,
            direction: ReadingDirection::LeftToRight,
        };
        let analyzed = {
            let pages = Arc::clone(&pages);
            let library = Arc::clone(&library);
            tokio::spawn(async move { pages.page_panels(&library, request).await })
        };
        has_reached.recv_timeout(WAIT).unwrap();

        let lane_finished = lanes.pages.run(any_book(), || ());
        let mut queued = Box::pin(lane_finished);
        let lane_stayed_busy = tokio::time::timeout(Duration::from_millis(50), &mut queued)
            .await
            .is_err();
        library.close_book(book).await.unwrap();
        release.send(()).unwrap();
        queued.await.unwrap();
        assert!(lane_stayed_busy);
        assert_eq!(analyzed.await.unwrap().unwrap(), None);
        assert_eq!(pages.page_panels(&library, request).await.unwrap(), None);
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
            app: None,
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
        let (known, window) = probe_window(&mut opened.lock(), window).unwrap();
        pages.fill_sizes_later(&opened, BookFileId::UNSTORED, known, window);
        has_reached.recv_timeout(WAIT).unwrap();
        let page = opened.page(ASKED_PAGE).unwrap();
        let shared = Arc::clone(&pages.shared);
        let reading = opened.clone();

        let asked = pages
            .lanes
            .of(None)
            .pages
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

    const SOLID_PAGES: u32 = 12;
    const LAST_SOLID_PAGE: usize = 11;
    const SOLID_SEED: u64 = 3;
    const SOLID_FILE: &str = "library/Sample Series/Sample Series v01.cb7";

    type ResumeCheck = Arc<Mutex<Option<(PagePath, oneshot::Sender<(usize, bool)>)>>>;

    struct HeldSizeReader {
        library: Library,
        router: crate::ResourceRouter,
        books: Vec<BookId>,
        shared: Arc<Shared>,
        reached: oneshot::Receiver<usize>,
        release: mpsc::Sender<()>,
        pauses: tokio::sync::mpsc::UnboundedReceiver<usize>,
        resume_check: ResumeCheck,
        visited: Arc<Mutex<Vec<usize>>>,
    }

    struct ScanClock;

    impl crate::Clock for ScanClock {
        fn now_unix_ms(&self) -> u64 {
            1_790_000_000_000
        }
    }

    async fn held_size_reader(folder: &ScratchFolder) -> HeldSizeReader {
        held_size_reader_with(folder, 2, 1).await
    }

    async fn held_size_reader_with(
        folder: &ScratchFolder,
        book_count: u64,
        pause_count: usize,
    ) -> HeldSizeReader {
        let entries: Vec<_> = (0..SOLID_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.jpg"),
                bytes: solid_page(index),
            })
            .collect();
        folder.write(SOLID_FILE, &cb7(&entries, Packing::Solid).unwrap());
        for volume in 2..=book_count {
            let other = [ArchiveEntry {
                name: "000.png".to_owned(),
                bytes: page_png(volume, 0, PageShape::Portrait).unwrap(),
            }];
            folder.write(
                &format!("library/Sample Series/Sample Series v{volume:02}.cbz"),
                &cbz(&other, Compression::Deflated).unwrap(),
            );
        }
        let library = Library::open(folder.path().join("home"), ScanClock)
            .await
            .unwrap();
        library
            .add_folder(folder.path().join("library"))
            .await
            .unwrap();
        let series = library
            .series(crate::LibraryListing::default(), None)
            .await
            .unwrap();
        let listed = library
            .series_books(
                series.series[0].id,
                crate::SeriesBookListing::default(),
                None,
            )
            .await
            .unwrap();
        let books = listed.books.into_iter().map(|book| book.id).collect();
        let (started, reached) = oneshot::channel();
        let started = Mutex::new(Some(started));
        let (release, released) = mpsc::channel();
        let released = Mutex::new(released);
        let (reported_pause, pauses) = tokio::sync::mpsc::unbounded_channel();
        let visited = Arc::new(Mutex::new(Vec::new()));
        let mut pages = Pages::with_workers(
            folder.path().join("transcodes"),
            Arc::new(DecodePermits::new(1)),
            NonZeroUsize::MIN,
        )
        .unwrap();
        let resume_check: ResumeCheck = Arc::default();
        pages.size_scan_observer = Some(Arc::new({
            let visited = Arc::clone(&visited);
            let resume_check = Arc::clone(&resume_check);
            let shared = Arc::downgrade(&pages.shared);
            move |index| {
                let count = {
                    let mut visited = visited.lock().unwrap();
                    visited.push(index);
                    visited.len()
                };
                if let Some((wanted, resumed)) = resume_check.lock().unwrap().take() {
                    let served = shared
                        .upgrade()
                        .is_some_and(|shared| shared.memory().contains(&wanted));
                    let _ = resumed.send((index, served));
                }
                if let Some(started) = started.lock().unwrap().take() {
                    let _ = started.send(index);
                }
                if count <= pause_count {
                    let _ = reported_pause.send(index);
                    let _ = released.lock().unwrap().recv();
                }
            }
        }));
        let shared = Arc::clone(&pages.shared);
        let router = crate::ResourceRouter::with_pages(folder.path(), pages);
        HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            pauses,
            resume_check,
            visited,
        }
    }

    fn solid_page(index: u32) -> Vec<u8> {
        omnileaf_testkit::DrawnScan {
            width: 320,
            height: 480,
            grain: 160,
            seed: SOLID_SEED + u64::from(index),
        }
        .to_jpeg(|_, _| [250; 3])
        .unwrap()
    }

    fn file_of(opened: &OpenedBook) -> BookFileAt {
        let path = opened.pages[0].path;
        BookFileAt {
            book: path.book,
            rev: path.rev,
        }
    }

    async fn require_exclusive_scan(
        reader: &HeldSizeReader,
    ) -> Arc<crate::open_books::ForegroundReads> {
        use crate::open_books::ForegroundReads;

        let found = reader
            .library
            .book_to_read(reader.books[0])
            .await
            .unwrap()
            .unwrap();
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let mut book = OpenBook::open(file, &reader.library.book_file(&found).unwrap()).unwrap();
        let foreground = Arc::new(ForegroundReads::default());
        book.force_exclusive_scan(Arc::clone(&foreground));
        reader.shared.books.keep(book);
        foreground
    }

    #[tokio::test]
    async fn the_scan_retries_solid_cb7_pages_whose_opening_reads_failed() {
        let folder = ScratchFolder::new("solid-sizes-opening-io");
        let reader = held_size_reader(&folder).await;
        let found = reader
            .library
            .book_to_read(reader.books[0])
            .await
            .unwrap()
            .unwrap();
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let stored = reader.library.book_file(&found).unwrap();
        let pages = Pages::open(
            folder.path().join("opening-cache"),
            Arc::new(DecodePermits::new(1)),
        )
        .unwrap();
        let book = pages.shared.books.open(file, &stored).unwrap();
        let original = std::fs::read(&stored.path).unwrap();
        std::fs::OpenOptions::new()
            .write(true)
            .open(&stored.path)
            .unwrap()
            .set_len(0)
            .unwrap();

        let Opening {
            opened,
            sizes,
            probed,
            ..
        } = Opening::of(book, None, StoredReading::NotStarted).unwrap();
        assert!(sizes[0].is_none());
        std::fs::write(&stored.path, original).unwrap();
        pages.fill_sizes_later(&opened, found.file, sizes, probed.unwrap());
        let finished = pages.shared.size_fills.take(file).unwrap().sizes;
        let finished = tokio::time::timeout(WAIT, finished).await.unwrap().unwrap();

        assert!(finished.iter().all(Option::is_some));
    }

    #[tokio::test]
    async fn a_prepared_solid_cb7_replacement_supplies_every_page_before_rescan() {
        let folder = ScratchFolder::new("solid-sizes-replaced-preparation");
        let replacement: Vec<_> = (0..=SOLID_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.jpg"),
                bytes: solid_page(SOLID_PAGES + index),
            })
            .collect();
        let HeldSizeReader {
            library,
            router,
            books,
            reached,
            release,
            ..
        } = held_size_reader(&folder).await;
        let old = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let first = old.pages[0].path;
        assert!(matches!(
            router.respond(&library, &format!("/{first}")).await,
            crate::Resource::Immutable { .. }
        ));
        tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        release.send(()).unwrap();
        router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();

        let staged = folder.write(
            "replacement.cb7",
            &cb7(&replacement, Packing::Solid).unwrap(),
        );
        std::fs::rename(staged, folder.path().join(SOLID_FILE)).unwrap();
        router
            .ready_book(
                &library,
                ReadyBookRequest {
                    generation: 1,
                    book: books[0],
                    cause: ReadyCause::UpNext,
                    crop: PageCrop::Whole,
                },
            )
            .await;
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let last = opened.pages.last().unwrap().path;
        let served = router.respond(&library, &format!("/{last}")).await;

        assert_eq!(opened.pages.len(), replacement.len());
        assert!(
            matches!(served, crate::Resource::Immutable { body, .. } if body == replacement.last().unwrap().bytes),
            "the uncached page did not come from the replacement"
        );
        assert_eq!(
            router.respond(&library, &format!("/{first}")).await,
            crate::Resource::Immutable {
                content_type: "image/jpeg",
                body: replacement[0].bytes.clone()
            },
        );
    }

    #[tokio::test]
    async fn a_same_length_replacement_reprobes_sizes_kept_by_the_old_router() {
        let folder = ScratchFolder::new("solid-sizes-replaced-manifest");
        let HeldSizeReader {
            library,
            router,
            books,
            reached,
            release,
            ..
        } = held_size_reader(&folder).await;
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        release.send(()).unwrap();
        let old = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        assert_eq!(old.pages.len(), opened.pages.len());
        assert!(old.pages.iter().all(|page| page.size.is_some()));
        drop(router);
        let replacement: Vec<_> = (0..SOLID_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.png"),
                bytes: page_png(30, index, PageShape::Spread).unwrap(),
            })
            .collect();

        let staged = folder.write(
            "replacement.cb7",
            &cb7(&replacement, Packing::Solid).unwrap(),
        );
        std::fs::rename(staged, folder.path().join(SOLID_FILE)).unwrap();
        let fresh = crate::ResourceRouter::open(folder.path()).unwrap();
        fresh
            .ready_book(
                &library,
                ReadyBookRequest {
                    generation: 1,
                    book: books[0],
                    cause: ReadyCause::UpNext,
                    crop: PageCrop::Whole,
                },
            )
            .await;
        let prepared = fresh
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();

        let first = prepared.pages[0].size.unwrap();
        assert_eq!(
            (first.width, first.height),
            (PageShape::Spread.width(), PageShape::Spread.height())
        );
        assert_ne!(prepared.pages[0].size, old.pages[0].size);
    }

    #[tokio::test]
    async fn evicting_a_solid_cb7_handle_does_not_bypass_its_exclusive_scan_admission() {
        let folder = ScratchFolder::new("solid-sizes-evicted-foreground");
        let reader = held_size_reader_with(&folder, 5, 1).await;
        let foreground = require_exclusive_scan(&reader).await;
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            ..
        } = reader;
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        for &book in &books[1..] {
            let found = library.book_to_read(book).await.unwrap().unwrap();
            let page = PagePath {
                book: found.id,
                rev: found.rev,
                index: 0,
                crop: PageCrop::Whole,
            };
            assert!(matches!(
                router.respond(&library, &format!("/{page}")).await,
                crate::Resource::Immutable { .. }
            ));
        }
        assert!(shared.books.get(file_of(&opened)).is_none());

        let path = format!("/{}", opened.pages[LAST_SOLID_PAGE].path);
        let request = router.respond(&library, &path);
        tokio::pin!(request);
        tokio::time::timeout(WAIT, async {
            tokio::select! {
                _ = &mut request => panic!("the request bypassed the exclusive decoder"),
                () = foreground.until_wanted() => release.send(()).unwrap(),
            }
        })
        .await
        .unwrap();

        assert!(matches!(request.await, crate::Resource::Immutable { .. }));
    }

    #[tokio::test]
    async fn an_exclusive_solid_cb7_scan_finishes_after_four_page_interruptions() {
        const INTERRUPTIONS: usize = 4;
        let folder = ScratchFolder::new("solid-sizes-resume-after-turning");
        let reader = held_size_reader_with(&folder, 2, INTERRUPTIONS).await;
        let foreground = require_exclusive_scan(&reader).await;
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            mut pauses,
            release,
            ..
        } = reader;
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let mut done = shared.size_fills.take(file_of(&opened)).unwrap().sizes;
        for turn in 0..INTERRUPTIONS {
            tokio::time::timeout(WAIT, async {
                tokio::select! {
                    page = pauses.recv() => assert_eq!(page, Some(PAGES_READ_AHEAD + 1 + turn)),
                    _ = &mut done => panic!("the scan ended before turn {turn}"),
                }
            })
            .await
            .unwrap();
            let path = format!("/{}", opened.pages[LAST_SOLID_PAGE - turn].path);
            let request = router.respond(&library, &path);
            let interrupt = async {
                foreground.until_wanted().await;
                release.send(()).unwrap();
            };
            let (response, ()) =
                tokio::time::timeout(WAIT, async { tokio::join!(request, interrupt) })
                    .await
                    .unwrap();
            assert!(matches!(response, crate::Resource::Immutable { .. }));
        }
        let sizes = tokio::time::timeout(WAIT, done).await.unwrap().unwrap();

        assert!(sizes.iter().all(Option::is_some));
    }

    #[tokio::test]
    async fn serves_an_uncached_page_during_an_active_solid_cb7_size_scan() {
        let folder = ScratchFolder::new("solid-sizes-yield-to-pages");
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            ..
        } = held_size_reader(&folder).await;
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        assert_eq!(
            tokio::time::timeout(WAIT, reached).await.unwrap().unwrap(),
            PAGES_READ_AHEAD + 1
        );
        let page = opened.pages[LAST_SOLID_PAGE].path;
        assert!(!shared.memory().contains(&page));

        let served = tokio::time::timeout(WAIT, router.respond(&library, &format!("/{page}")))
            .await
            .unwrap();

        assert_eq!(
            served,
            crate::Resource::Immutable {
                content_type: "image/jpeg",
                body: solid_page(u32::try_from(LAST_SOLID_PAGE).unwrap()),
            }
        );
        assert!(shared.size_fills.take_finished(file_of(&opened)).is_none());
        release.send(()).unwrap();
    }

    #[tokio::test]
    async fn retries_an_exclusive_solid_cb7_scan_after_serving_a_requested_page() {
        use crate::open_books::ForegroundReads;

        let folder = ScratchFolder::new("solid-sizes-prioritize-foreground");
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            resume_check,
            visited,
            ..
        } = held_size_reader(&folder).await;
        let found = library.book_to_read(books[0]).await.unwrap().unwrap();
        let file = BookFileAt {
            book: found.id,
            rev: found.rev,
        };
        let mut book = OpenBook::open(file, &library.book_file(&found).unwrap()).unwrap();
        let foreground = Arc::new(ForegroundReads::default());
        book.force_exclusive_scan(Arc::clone(&foreground));
        shared.books.keep(book);
        let opened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let held_page = tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        let page = opened.pages[LAST_SOLID_PAGE].path;
        assert!(!foreground.is_wanted());
        assert!(!shared.memory().contains(&page));
        let (resumed, served_before_resume) = oneshot::channel();
        *resume_check.lock().unwrap() = Some((page, resumed));

        let request = format!("/{page}");
        let wanted = router.respond(&library, &request);
        let release_when_asked = async {
            foreground.until_wanted().await;
            assert!(!shared.memory().contains(&page));
            release.send(()).unwrap();
        };
        let (response, ()) =
            tokio::time::timeout(WAIT, async { tokio::join!(wanted, release_when_asked) })
                .await
                .unwrap();
        let expected = solid_page(u32::try_from(LAST_SOLID_PAGE).unwrap());
        assert!(matches!(response, crate::Resource::Immutable { body, .. } if body == expected));
        let (resumed_page, requested_page_cached) =
            tokio::time::timeout(WAIT, served_before_resume)
                .await
                .unwrap()
                .unwrap();
        assert_eq!(
            (resumed_page, requested_page_cached),
            (held_page + 1, true),
            "the first probe after the hold must follow the requested page's cache insertion"
        );
        let completed = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        assert!(completed.pages.iter().all(|page| page.size.is_some()));
        assert_eq!(
            *visited.lock().unwrap(),
            (held_page..=LAST_SOLID_PAGE).collect::<Vec<_>>()
        );
    }

    #[tokio::test]
    async fn concurrent_solid_cb7_reopens_finish_with_the_matching_scan() {
        let folder = ScratchFolder::new("solid-sizes-concurrent-reopen");
        let HeldSizeReader {
            library,
            router,
            books,
            reached,
            release,
            ..
        } = held_size_reader(&folder).await;
        router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();

        let (still_opening, reopened) = tokio::time::timeout(WAIT, async {
            let a = router.open_book(&library, books[0], Vec::new());
            let b = router.open_book(&library, books[0], Vec::new());
            tokio::pin!(a, b);
            tokio::select! {
                reopened = &mut a => {
                    release.send(()).unwrap();
                    (b.await.unwrap(), reopened.unwrap())
                }
                reopened = &mut b => {
                    release.send(()).unwrap();
                    (a.await.unwrap(), reopened.unwrap())
                }
            }
        })
        .await
        .unwrap();
        let finished = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();

        assert_eq!(reopened.id, books[0]);
        assert!(still_opening.pages.iter().all(|page| page.size.is_some()));
        assert_eq!(finished.pages, still_opening.pages);
    }

    #[tokio::test]
    async fn stops_an_active_solid_cb7_scan_on_book_switch_and_reads_sizes_on_reopen() {
        let folder = ScratchFolder::new("solid-sizes-switch-books");
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            visited,
            ..
        } = held_size_reader(&folder).await;
        let first = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let held_page = tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        let abandoned = shared.size_fills.take(file_of(&first)).unwrap().sizes;

        let second = router
            .open_book(&library, books[1], Vec::new())
            .await
            .unwrap();
        assert_eq!(second.id, books[1]);
        release.send(()).unwrap();

        assert!(
            tokio::time::timeout(WAIT, abandoned)
                .await
                .unwrap()
                .is_err()
        );
        assert_eq!(*visited.lock().unwrap(), [held_page]);

        let reopened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let finished = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();

        assert_eq!(reopened.pages[LAST_SOLID_PAGE].size, None);
        assert!(finished.pages.iter().all(|page| page.size.is_some()));
    }

    #[tokio::test]
    async fn retries_solid_cb7_sizes_after_an_incomplete_archive_read() {
        let folder = ScratchFolder::new("solid-sizes-retry-read");
        let HeldSizeReader {
            library,
            router,
            books,
            shared,
            reached,
            release,
            ..
        } = held_size_reader(&folder).await;
        let first = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        tokio::time::timeout(WAIT, reached).await.unwrap().unwrap();
        let unfinished = shared.size_fills.take(file_of(&first)).unwrap().sizes;
        let path = folder.path().join(SOLID_FILE);
        let archive = std::fs::read(&path).unwrap();

        std::fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(0)
            .unwrap();
        release.send(()).unwrap();
        let result = tokio::time::timeout(WAIT, unfinished).await.unwrap();
        std::fs::write(&path, archive).unwrap();
        let reopened = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();
        let finished = router
            .open_book(&library, books[0], Vec::new())
            .await
            .unwrap();

        assert!(result.is_err());
        assert_eq!(reopened.pages[LAST_SOLID_PAGE].size, None);
        assert!(finished.pages.iter().all(|page| page.size.is_some()));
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
            app: None,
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
                stamp: None,
            },
        )
    }

    #[test]
    fn a_panel_session_releases_the_archive_with_the_page_cache() {
        let folder = ScratchFolder::new("panel-archive-lifetime");
        let (stored, ready) = ready_fixture(&folder);
        let books = OpenBooks::default();
        let opened = books.open(ready.file, &stored).unwrap();
        let sessions = crate::page_panels::PanelSessions::default();
        let owner = Arc::new(());
        let attempt = sessions.begin(BookId(ready.file.book), Arc::clone(&owner));
        assert!(sessions.opened(&attempt, &opened, ready.stored_as));
        drop(opened);
        assert!(sessions.current(None).is_some());

        drop(books);

        assert!(sessions.current(None).is_none());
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
                    app: None,
                },
            )
            .unwrap();
        let page = demanded.page(0).unwrap();
        let shared = Arc::clone(&pages.shared);
        pages.lanes.of(None).next_book.queue(|queue| {
            queue.0 = Some(Box::new(move || {
                let _prepared = shared.prepare(&stored, ready, &|| false);
            }));
        });
        has_reached.recv_timeout(WAIT).unwrap();

        let shared = Arc::clone(&pages.shared);
        let demand = tokio::time::timeout(
            WAIT,
            pages
                .lanes
                .of(None)
                .pages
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
        let opened = Opening::from_prepared(prepared, None, StoredReading::NotStarted)
            .unwrap()
            .opened;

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
                original: true,
                mutable: false,
                content_type: "image/webp",
            }),
        );

        let prepared = pages.shared.prepare(&stored, ready, &|| false);

        let mut prepared = prepared.unwrap();
        prepared.opened = pages.shared.activate_book(prepared.opened, None).0;
        let next = prepared.opened.file;
        let opened = Opening::from_prepared(prepared, None, StoredReading::NotStarted)
            .unwrap()
            .opened;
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
                original: true,
                mutable: false,
            }),
        );

        Opening::from_prepared(prepared, None, StoredReading::NotStarted).unwrap();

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
