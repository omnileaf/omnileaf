use std::{
    fs::{self, File},
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::SystemTime,
};

use omnileaf_engine::{
    AndroidTree, BookId, CoverChoice, CoverPage, CoverPages, CoverPlacement, Library, LibraryError,
    LibraryListing, OpenTree, ResourceRouter, RootLocator, SeriesBookListing, SeriesCoverError,
    SeriesId, SystemClock, TreeUri,
};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, ScratchFolder, cbz, page_png};

use super::{tests::streamed, *};

const BOOK: &str = "Sample Series 01/Sample Series 01 v01.cbz";
const PAGES: usize = 3;
/// Whether providers stream here, which only Unix systems tell from handing over the file.
const STREAMING: &[bool] = if cfg!(unix) { &[false, true] } else { &[false] };
const AN_HOUR: Duration = Duration::from_hours(1);
const PLACEMENT: CoverPlacement = CoverPlacement {
    left: 0,
    top: 0,
    width: 500_000,
};

/// What a provider tells of a file, and whether it hands the file over or only streams it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Manner {
    tells_size: bool,
    tells_date: bool,
    streams: bool,
}

/// Shows a folder's files, whose ids are their paths.
#[derive(Debug)]
struct Provider {
    folder: PathBuf,
    manner: Manner,
    opens: Arc<AtomicUsize>,
}

struct Shelf {
    library: Library,
    router: ResourceRouter,
    series: SeriesId,
    opens: Arc<AtomicUsize>,
    scratch: ScratchFolder,
}

impl Provider {
    fn place_of(&self, document: &DocumentId) -> Vec<String> {
        Path::new(document.as_str())
            .strip_prefix(&self.folder)
            .unwrap()
            .components()
            .map(|part| part.as_os_str().to_string_lossy().into_owned())
            .collect()
    }

    fn document(&self, path: &Path) -> io::Result<Document> {
        let metadata = path.metadata()?;
        let since_epoch = metadata
            .modified()?
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap();
        Ok(Document {
            name: path.file_name().unwrap().to_string_lossy().into_owned(),
            id: DocumentId::new(path.to_string_lossy().into_owned()),
            is_folder: metadata.is_dir(),
            size: self.manner.tells_size.then_some(metadata.len()),
            modified_ms: self
                .manner
                .tells_date
                .then_some(i64::try_from(since_epoch.as_millis()).unwrap()),
        })
    }
}

impl Documents for Provider {
    fn children(&self, _tree: &TreeUri, folder: Option<&DocumentId>) -> io::Result<Vec<Document>> {
        folder
            .map_or(self.folder.clone(), |id| PathBuf::from(id.as_str()))
            .read_dir()?
            .map(|entry| self.document(&entry?.path()))
            .collect()
    }

    fn describe(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<Document> {
        self.document(Path::new(document.as_str()))
    }

    fn open(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<File> {
        self.opens.fetch_add(1, Ordering::SeqCst);
        let file = File::open(document.as_str())?;
        Ok(if self.manner.streams {
            streamed(file)
        } else {
            file
        })
    }

    fn delete(&self, _tree: &TreeUri, _document: &DocumentId) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn children_placed(
        &self,
        tree: &TreeUri,
        folder: &DocumentId,
    ) -> io::Result<(Vec<Document>, Option<Vec<String>>)> {
        Ok((
            self.children(tree, Some(folder))?,
            Some(self.place_of(folder)),
        ))
    }

    fn open_placed(
        &self,
        tree: &TreeUri,
        document: &DocumentId,
    ) -> io::Result<(File, Option<Vec<String>>)> {
        Ok((self.open(tree, document)?, Some(self.place_of(document))))
    }
}

impl Shelf {
    /// A library whose one book lies in a folder of a provider of this manner.
    async fn of(manner: Manner) -> Self {
        let scratch = ScratchFolder::new("cover-page-of-a-provider");
        let folder = scratch.path().join("comics");
        fs::create_dir_all(folder.join(BOOK).parent().unwrap()).unwrap();
        let copies = scratch.path().join("copies");
        let opens = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&opens);
        let opening: OpenTree = Arc::new(move |tree: &AndroidTree| {
            let provider = Provider {
                folder: folder.clone(),
                manner,
                opens: Arc::clone(&counted),
            };
            Arc::new(DocumentTree::kept(provider, tree, copies.clone()))
        });
        let library = Library::open(scratch.path().join("home"), SystemClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::clone(&opening))
            .keeping_trees_with(opening);
        library.set_scheduled_rescans(false);
        write_book(&scratch, [0, 1, 2], Compression::Stored);
        let address = TreeUri::parse("content://documents.test/tree/comics".to_owned()).unwrap();
        let tree = AndroidTree::new(address, "Comics".to_owned(), String::new()).unwrap();
        library
            .add_folder(RootLocator::AndroidTree(tree))
            .await
            .unwrap();
        let listed = library.series(LibraryListing::default(), None).await;
        let series = listed.unwrap().series[0].id;
        Self {
            library,
            router: ResourceRouter::open(&scratch.path().join("cache")).unwrap(),
            series,
            opens,
            scratch,
        }
    }

    async fn book(&self) -> BookId {
        let books = self
            .library
            .series_books(self.series, SeriesBookListing::default(), None);
        books.await.unwrap().books[0].id
    }

    /// The pages offered for a cover, and how often the provider was asked for the file meanwhile.
    async fn pages(&self) -> (Result<Vec<CoverPage>, SeriesCoverError>, usize) {
        let book = self.book().await;
        self.opens.store(0, Ordering::SeqCst);
        let offered = self.router.cover_pages(&self.library, book).await;
        let pages = offered.map(|offered| match offered {
            CoverPages::Listed { pages, .. } => pages,
            CoverPages::OutOfReach => Vec::new(),
        });
        (pages, self.opens.load(Ordering::SeqCst))
    }

    async fn choose(&self, page: CoverPage) -> Result<(), SeriesCoverError> {
        let choice = CoverChoice::Page {
            page: page.path,
            placement: PLACEMENT,
        };
        self.router
            .change_series_cover(&self.library, self.series, choice)
            .await
            .map(drop)
    }
}

/// Writes the book's pages in this order an hour later than before, neither of which its ID tells.
fn write_book(scratch: &ScratchFolder, order: [u32; PAGES], compression: Compression) {
    let path = scratch.path().join("comics").join(BOOK);
    let before = path.metadata().and_then(|metadata| metadata.modified());
    let pages: Vec<_> = order
        .into_iter()
        .zip(1..)
        .map(|(page, place)| ArchiveEntry {
            name: format!("{place:03}.png"),
            bytes: page_png(9, page, PageShape::Portrait).unwrap(),
        })
        .collect();
    fs::write(&path, cbz(&pages, compression).unwrap()).unwrap();
    if let Ok(before) = before {
        let file = File::options().write(true).open(&path).unwrap();
        file.set_modified(before + AN_HOUR).unwrap();
    }
}

fn manners() -> impl Iterator<Item = Manner> {
    STREAMING.iter().flat_map(|&streams| {
        (0..4_u8).map(move |one| Manner {
            tells_size: one & 1 == 0,
            tells_date: one & 2 == 0,
            streams,
        })
    })
}

fn must_be_scanned_again<T>(answer: &Result<T, SeriesCoverError>) -> bool {
    matches!(
        answer,
        Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
    )
}

#[tokio::test]
async fn a_page_can_be_a_cover_whatever_its_provider_leaves_out_and_costs_no_further_fetch() {
    for manner in manners() {
        let shelf = Shelf::of(manner).await;
        for scan in 1..=2 {
            let (pages, fetched) = shelf.pages().await;
            let pages = pages.unwrap();

            assert_eq!(pages.len(), PAGES, "{manner:?}, scan {scan}");
            assert!(fetched <= 2, "{manner:?}, scan {scan}: {fetched}");
            if scan == 1 {
                shelf.library.rescan_folders().await.unwrap();
            } else {
                shelf.choose(pages[1]).await.unwrap();
            }
        }
    }
}

#[tokio::test]
async fn a_page_of_a_file_of_another_size_is_refused_until_a_scan_whatever_its_provider_leaves_out()
{
    for manner in manners() {
        let shelf = Shelf::of(manner).await;
        let listed = shelf.pages().await.0.unwrap();

        write_book(&shelf.scratch, [2, 1, 0], Compression::Deflated);
        let offered = shelf.pages().await.0;
        let chosen = shelf.choose(listed[0]).await;
        shelf.library.rescan_folders().await.unwrap();
        let scanned = shelf.pages().await.0.unwrap();

        assert!(must_be_scanned_again(&offered), "{manner:?}: {offered:?}");
        assert!(must_be_scanned_again(&chosen), "{manner:?}: {chosen:?}");
        assert_eq!(scanned.len(), PAGES, "{manner:?}");
    }
}

#[tokio::test]
async fn a_page_of_a_file_changed_in_date_alone_is_refused_though_the_folder_was_listed_before() {
    for &streams in STREAMING {
        let shelf = Shelf::of(Manner {
            tells_size: true,
            tells_date: true,
            streams,
        })
        .await;
        let listed = shelf.pages().await.0.unwrap();

        write_book(&shelf.scratch, [2, 1, 0], Compression::Stored);
        let offered = shelf.pages().await.0;
        let chosen = shelf.choose(listed[0]).await;

        assert!(must_be_scanned_again(&offered), "{streams}: {offered:?}");
        assert!(must_be_scanned_again(&chosen), "{streams}: {chosen:?}");
    }
}
