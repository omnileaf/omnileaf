#![expect(
    clippy::unwrap_used,
    reason = "the books are generated in a scratch folder, so a failed set-up should stop the test"
)]

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use omnileaf_engine::{
    AndroidTree, BookId, Library, LibraryListing, PageCrop, ReadingArrival, ReadyBookRequest,
    ReadyCause, Resource, ResourceRouter, RootLocator, SeriesBookListing, TreeUri, UtcOffset,
};
use omnileaf_testkit::{ArchiveEntry, Compression, FixtureError, GENERATED_LIBRARY_NAME, cbz};

use crate::{
    support::{FixedClock, ScratchFolder},
    tree_of_folder::{Opening, TreeOfFolder},
};

pub(crate) const OPEN_LATENCY: Duration = Duration::from_millis(5);
const SERIES: &str = "Sample Series 01";
const GENERATED_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FGenerated";
const INTERNAL_DOCUMENTS: &str = "Internal storage › Documents";

pub(crate) struct Shelf {
    pub(crate) tree: Arc<TreeOfFolder>,
    pub(crate) library: Library,
    pub(crate) router: ResourceRouter,
    pub(crate) books: Vec<BookId>,
    generation: AtomicU64,
    _home: ScratchFolder,
    _cache: ScratchFolder,
}

pub(crate) struct FirstPage {
    pub(crate) opens: usize,
    pub(crate) bytes: Vec<u8>,
}

fn generated_tree() -> RootLocator {
    RootLocator::AndroidTree(
        AndroidTree::new(
            TreeUri::parse(GENERATED_TREE.to_owned()).unwrap(),
            GENERATED_LIBRARY_NAME.to_owned(),
            INTERNAL_DOCUMENTS.to_owned(),
        )
        .unwrap(),
    )
}

fn volume_name(volume: u64) -> String {
    format!("{SERIES} v{:02}.cbz", volume + 1)
}

fn write_volumes(
    folder: &Path,
    volumes: u64,
    pages: u32,
    draw: &impl Fn(u64, u32) -> Result<Vec<u8>, FixtureError>,
) -> Vec<PathBuf> {
    let series = folder.join(SERIES);
    fs::create_dir_all(&series).unwrap();
    (0..volumes)
        .map(|volume| {
            let entries: Vec<ArchiveEntry> = (0..pages)
                .map(|index| ArchiveEntry {
                    name: format!("{index:03}.jpg"),
                    bytes: draw(volume, index).unwrap(),
                })
                .collect();
            let path = series.join(volume_name(volume));
            fs::write(&path, cbz(&entries, Compression::Stored).unwrap()).unwrap();
            path
        })
        .collect()
}

impl Shelf {
    pub(crate) async fn of(
        name: &str,
        volumes: u64,
        pages: u32,
        draw: impl Fn(u64, u32) -> Result<Vec<u8>, FixtureError>,
    ) -> Self {
        let tree = TreeOfFolder::written_by(
            name,
            |folder| write_volumes(folder, volumes, pages, &draw),
            Opening::After(OPEN_LATENCY),
        );
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(tree.opener());
        library.add_folder(generated_tree()).await.unwrap();
        let series = library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .first()
            .unwrap()
            .id;
        let books = library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books
            .into_iter()
            .map(|book| book.id)
            .collect();
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let router = ResourceRouter::open(cache.path()).unwrap();
        tree.take_opened();
        Self {
            tree,
            library,
            router,
            books,
            generation: AtomicU64::default(),
            _home: home,
            _cache: cache,
        }
    }

    pub(crate) fn file_of(&self, volume: u64) -> PathBuf {
        self.tree
            .scratch
            .path()
            .join(GENERATED_LIBRARY_NAME)
            .join(SERIES)
            .join(volume_name(volume))
    }

    pub(crate) fn request(&self, book: BookId) -> ReadyBookRequest {
        ReadyBookRequest {
            book,
            crop: PageCrop::Whole,
            cause: ReadyCause::UpNext,
            generation: self.generation.fetch_add(1, Ordering::Relaxed) + 1,
        }
    }

    pub(crate) async fn ready(&self, book: BookId) -> u64 {
        let request = self.request(book);
        self.router.ready_book(&self.library, request).await;
        request.generation
    }

    pub(crate) async fn ready_as_its_series_shows(&self, book: BookId) {
        let request = ReadyBookRequest {
            cause: ReadyCause::SeriesShown,
            ..self.request(book)
        };
        self.router.ready_book(&self.library, request).await;
    }

    pub(crate) async fn read_through(&self, book: BookId) {
        let opened = self
            .router
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        self.library
            .reading_restored(book, 0, UtcOffset::UTC, ReadingArrival::Opened)
            .await
            .unwrap();
        for (index, page) in opened.pages.iter().enumerate() {
            let served = self
                .router
                .respond(&self.library, &format!("/{}", page.path))
                .await;
            assert!(matches!(served, Resource::Immutable { .. }));
            self.library
                .page_shown(book, u32::try_from(index).unwrap(), UtcOffset::UTC)
                .await
                .unwrap();
        }
        self.library.turned_past_end(book).await.unwrap();
    }

    pub(crate) async fn first_page(&self, book: BookId) -> FirstPage {
        self.tree.take_opened();
        let opened = self
            .router
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        let first = opened.pages.first().unwrap().path;
        let served = self
            .router
            .respond(&self.library, &format!("/{first}"))
            .await;
        let opens = self.tree.take_opened().len();
        let bytes = match served {
            Resource::Immutable { body, .. } | Resource::Volatile { body, .. } => body,
            Resource::NotFound | Resource::Failed => Vec::new(),
        };
        FirstPage { opens, bytes }
    }
}
