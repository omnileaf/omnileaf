use std::{
    collections::HashSet,
    future::{Future, ready},
    io,
    num::NonZeroUsize,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use omnileaf_cache::{CacheError, CacheKey, DiskCache};
use omnileaf_db::catalog::{Cover, SeriesCover};
use omnileaf_formats::{Book, FormatError};
use omnileaf_imaging::{ImagingError, THUMBNAIL_WIDTH, is_whole_jpeg, thumbnail};
use omnileaf_sync_proto::PictureName;
use tokio::{sync::OnceCell, task::spawn_blocking};

use crate::{
    BookId, Library, LibraryError, PagePath,
    background_lane::BackgroundLane,
    decode_permits::DecodePermits,
    describe_error,
    device_class::{IS_MOBILE, MEBIBYTE},
    file_in_storage::{CoverAccess, FileInStorage},
    lane::LaneStopped,
    network_share::CloudApp,
    per_app::PerApp,
};

const CACHE_BUDGET_BYTES: u64 = (if IS_MOBILE { 300 } else { 1024 }) * MEBIBYTE as u64;
/// One worker on a phone, whose OS ends an app holding too much memory while each decode may hold a few hundred megabytes.
pub(crate) const WORKERS: NonZeroUsize = if IS_MOBILE {
    NonZeroUsize::MIN
} else {
    NonZeroUsize::MIN.saturating_add(1)
};
const WORKER_NAME: &str = "omnileaf-thumbnails";
/// Enough for the slider's filmstrip, which draws a page about 50 points wide, on a screen of three pixels to the point.
const PAGE_THUMBNAIL_WIDTH: u32 = 160;

pub(crate) struct CoverThumbnails {
    folder: PathBuf,
    cache: OnceCell<Option<Arc<DiskCache>>>,
    lanes: PerApp<BackgroundLane>,
    decodes: Arc<DecodePermits>,
    failed_covers: Mutex<HashSet<CacheKey>>,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum ThumbnailError {
    #[error("find the cover's file")]
    Library(#[from] LibraryError),
    #[error("read the cover's book")]
    Format(#[from] FormatError),
    #[error("make a thumbnail of the cover")]
    Imaging(#[from] ImagingError),
    #[error("reach the thumbnail cache")]
    Cache(#[from] CacheError),
    #[error("make a thumbnail on the background lane")]
    Lane(#[from] LaneStopped),
    #[error("run blocking thumbnail work")]
    Interrupted(#[from] tokio::task::JoinError),
    #[error("make a thumbnail of a page that couldn't be made into one before")]
    FailedBefore,
}

#[derive(Clone, Copy)]
enum Pictured {
    Cover(Option<omnileaf_sync_proto::BookId>),
    Page(u32, Option<omnileaf_sync_proto::BookId>),
}

enum ToPicture {
    File(FileInStorage, Pictured),
    /// The JPEG the library keeps of a cover a person chose.
    Chosen(Vec<u8>),
}

struct PageToPicture {
    index: usize,
    is_for_now: bool,
}

pub(crate) enum Thumbnail {
    Kept(Vec<u8>),
    /// Stands in until a read that failed tells which page to picture, or the picture a cover was named by is here.
    ForNow(Vec<u8>),
}

impl ToPicture {
    const fn app(&self) -> Option<&CloudApp> {
        match self {
            Self::File(file, _) => file.app.as_ref(),
            Self::Chosen(_) => None,
        }
    }

    fn path(&self) -> Option<&Path> {
        match self {
            Self::File(file, _) => Some(&file.path),
            Self::Chosen(_) => None,
        }
    }
}

impl Pictured {
    const fn width(self) -> u32 {
        match self {
            Self::Cover(_) => THUMBNAIL_WIDTH,
            Self::Page(_, _) => PAGE_THUMBNAIL_WIDTH,
        }
    }
}

impl CoverThumbnails {
    pub(crate) fn open(folder: PathBuf, decodes: Arc<DecodePermits>) -> io::Result<Self> {
        Ok(Self {
            folder,
            cache: OnceCell::new(),
            lanes: PerApp::new(BackgroundLane::start(WORKER_NAME, WORKERS)?, || {
                BackgroundLane::start(WORKER_NAME, NonZeroUsize::MIN)
            }),
            decodes,
            failed_covers: Mutex::default(),
        })
    }

    /// Runs blocking work on a picture beside the thumbnails made, on the lane of the app its file comes from.
    pub(crate) fn run<T, F>(
        &self,
        app: Option<&CloudApp>,
        work: F,
    ) -> impl Future<Output = Result<T, LaneStopped>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&DecodePermits) -> T + Send + 'static,
    {
        let decodes = Arc::clone(&self.decodes);
        self.lanes.of(app).run(move || work(&decodes))
    }

    pub(crate) async fn thumbnail(
        &self,
        library: &Library,
        cover: SeriesCover,
    ) -> Result<Option<Thumbnail>, ThumbnailError> {
        match cover {
            SeriesCover::Chosen(picture) => self.chosen_thumbnail(library, picture).await,
            SeriesCover::Of(cover) => self.file_thumbnail(library, cover).await,
        }
    }

    /// Known by the bytes held rather than by their name, under which the picture from elsewhere can take the place of one drawn here.
    async fn chosen_thumbnail(
        &self,
        library: &Library,
        picture: PictureName,
    ) -> Result<Option<Thumbnail>, ThumbnailError> {
        let Some(jpeg) = library.cover_picture(picture).await? else {
            return Ok(None);
        };
        let held = PictureName::of(&jpeg);
        let found = ready(Ok(Some(ToPicture::Chosen(jpeg))));
        let made = self.thumbnail_of(chosen_cache_key(held)?, found).await?;
        Ok(made.map(|made| match made {
            Thumbnail::Kept(jpeg) if held != picture => Thumbnail::ForNow(jpeg),
            made => made,
        }))
    }

    async fn file_thumbnail(
        &self,
        library: &Library,
        cover: Cover,
    ) -> Result<Option<Thumbnail>, ThumbnailError> {
        let CoverAccess::Current(file) = library.cover_access(cover).await? else {
            return Ok(None);
        };
        let found =
            async move { Ok(file.map(|file| ToPicture::File(file, Pictured::Cover(None)))) };
        let key = cache_key(cover)?;
        let original_error = match self.thumbnail_of(key.clone(), found).await {
            Err(ThumbnailError::Format(error)) => Some(error),
            Ok(None) => None,
            other => return other,
        };
        let mut after = None;
        while let Some((cursor, file)) = library.next_cover_copy(cover, after).await? {
            after = Some(cursor);
            let outcome = self
                .thumbnail_of(key.clone(), async {
                    Ok(Some(ToPicture::File(
                        file,
                        Pictured::Cover(Some(cover.book)),
                    )))
                })
                .await;
            match outcome {
                Err(ThumbnailError::Format(_)) => {}
                other => return other,
            }
        }
        original_error.map_or(Ok(None), |error| Err(error.into()))
    }

    /// The page's thumbnail as a JPEG, or nothing once its book's file has changed or gone since the page was listed.
    pub(crate) async fn page_thumbnail(
        &self,
        library: &Library,
        page: PagePath,
    ) -> Result<Option<Thumbnail>, ThumbnailError> {
        let key = format!("page-v2-{}-{}-{}", page.book, page.rev, page.index).parse()?;
        let found = async move {
            let book = library.book_to_read(BookId(page.book)).await?;
            Ok(book.filter(|book| book.rev == page.rev).and_then(|book| {
                library.book_file(&book).map(|file| {
                    ToPicture::File(
                        file,
                        Pictured::Page(page.index, book.needs_verification.then_some(book.id)),
                    )
                })
            }))
        };
        self.thumbnail_of(key, found).await
    }

    async fn thumbnail_of(
        &self,
        key: CacheKey,
        found: impl Future<Output = Result<Option<ToPicture>, LibraryError>>,
    ) -> Result<Option<Thumbnail>, ThumbnailError> {
        if self.failed_covers().contains(&key) {
            return Err(ThumbnailError::FailedBefore);
        }
        let cache = self.cache().await;
        if let Some(cache) = cache.clone() {
            let cached_key = key.clone();
            if let Some(cached) =
                spawn_blocking(move || cached_thumbnail(&cache, &cached_key)).await?
            {
                return Ok(Some(Thumbnail::Kept(cached)));
            }
        }
        let Some(source) = found.await? else {
            return Ok(None);
        };
        let made_key = key.clone();
        let decodes = Arc::clone(&self.decodes);
        let made = self
            .lanes
            .of(source.app())
            .run(move || make_thumbnail(cache.as_deref(), &made_key, &source, &decodes))
            .await?;
        if let Err(ThumbnailError::Imaging(_)) = made {
            self.failed_covers().insert(key);
        }
        Ok(Some(made?))
    }

    fn failed_covers(&self) -> MutexGuard<'_, HashSet<CacheKey>> {
        self.failed_covers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) async fn cached_bytes(&self) -> u64 {
        self.with_cache(DiskCache::stored_bytes).await
    }

    pub(crate) async fn clear_cached(&self) -> u64 {
        self.with_cache(DiskCache::clear).await
    }

    pub(crate) async fn trim_cached(&self, bytes: u64) -> u64 {
        self.with_cache(move |cache| cache.trim_oldest(bytes)).await
    }

    async fn with_cache(&self, work: impl FnOnce(&DiskCache) -> u64 + Send + 'static) -> u64 {
        let Some(cache) = self.cache().await else {
            return 0;
        };
        spawn_blocking(move || work(&cache))
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(%error, "reach the cover cache, counted as empty");
                0
            })
    }

    async fn cache(&self) -> Option<Arc<DiskCache>> {
        self.cache
            .get_or_init(|| open_cache(self.folder.clone()))
            .await
            .clone()
    }
}

async fn open_cache(folder: PathBuf) -> Option<Arc<DiskCache>> {
    match spawn_blocking(move || DiskCache::open(folder, CACHE_BUDGET_BYTES)).await {
        Ok(Ok(cache)) => Some(Arc::new(cache)),
        Ok(Err(error)) => {
            tracing::warn!(error = %describe_error(&error), "open the cover cache, so covers are made afresh each time");
            None
        }
        Err(error) => {
            tracing::warn!(%error, "open the cover cache, so covers are made afresh each time");
            None
        }
    }
}

/// The page the book shows as its cover, the first when its `ComicInfo` can't be read, and only for now when a read failed.
fn cover_page(book: &mut Book, file: &Path) -> Result<PageToPicture, FormatError> {
    let (comic_info, is_for_now) = match book.comic_info() {
        Ok(comic_info) => (comic_info, false),
        Err(error) if error.has_timed_out() => return Err(error),
        Err(error) => {
            tracing::warn!(
                file = %file.display(),
                error = %describe_error(&error),
                "show the first page of a book whose ComicInfo can't be read"
            );
            (None, error.is_failed_read())
        }
    };
    Ok(PageToPicture {
        index: book.cover_page(comic_info.as_ref()),
        is_for_now,
    })
}

fn cache_key(cover: Cover) -> Result<CacheKey, CacheError> {
    format!("{}-{}-{}", cover.book, cover.file, cover.rev).parse()
}

fn chosen_cache_key(held: PictureName) -> Result<CacheKey, CacheError> {
    format!("{}cover-{held}", CacheKey::PRIVATE).parse()
}

fn cached_thumbnail(cache: &DiskCache, key: &CacheKey) -> Option<Vec<u8>> {
    let cached = cache.get(key)?;
    if is_whole_jpeg(&cached) {
        return Some(cached);
    }
    tracing::warn!(%key, "make a cover thumbnail again that a lost write cut short");
    cache.remove(key);
    None
}

fn make_thumbnail(
    cache: Option<&DiskCache>,
    key: &CacheKey,
    source: &ToPicture,
    decodes: &DecodePermits,
) -> Result<Thumbnail, ThumbnailError> {
    if let Some(cached) = cache.and_then(|cache| cached_thumbnail(cache, key)) {
        return Ok(Thumbnail::Kept(cached));
    }
    let made = match source {
        ToPicture::File(file, pictured) => file_thumbnail(file, *pictured, decodes)?,
        ToPicture::Chosen(jpeg) => Thumbnail::Kept(drawn(jpeg, THUMBNAIL_WIDTH, decodes)?),
    };
    if let Thumbnail::Kept(jpeg) = &made
        && let Some(Err(error)) = cache.map(|cache| cache.put(key, jpeg))
    {
        tracing::warn!(
            file = source.path().map(|path| display(path.display())),
            error = %describe_error(&error),
            "keep a cover thumbnail for next time"
        );
    }
    Ok(made)
}

fn drawn(image: &[u8], width: u32, decodes: &DecodePermits) -> Result<Vec<u8>, ImagingError> {
    let _decoding = decodes.hold();
    Ok(thumbnail(image, width)?.jpeg)
}

fn file_thumbnail(
    file: &FileInStorage,
    pictured: Pictured,
    decodes: &DecodePermits,
) -> Result<Thumbnail, ThumbnailError> {
    let expected = match pictured {
        Pictured::Cover(expected) | Pictured::Page(_, expected) => expected,
    };
    let mut book = file.open(expected)?;
    let PageToPicture { index, is_for_now } = match pictured {
        Pictured::Cover(_) => cover_page(&mut book, &file.path)?,
        Pictured::Page(index, _) => PageToPicture {
            index: usize::try_from(index).unwrap_or(usize::MAX),
            is_for_now: false,
        },
    };
    let page = book.read_page(index)?;
    let made = drawn(&page, pictured.width(), decodes)?;
    Ok(if is_for_now {
        Thumbnail::ForNow(made)
    } else {
        Thumbnail::Kept(made)
    })
}
