use std::{
    fs::File,
    future::ready,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use omnileaf_engine::{
    AndroidTree, FolderId, Library, LibraryListing, PowerMode, RescanConditions, RescanOutcome,
    RootLocator, SeriesBookListing, Storage as StorageKind, SystemClock, TreeUri,
};
use omnileaf_testkit::{
    ArchiveEntry, Compression, GENEROUS_WAIT, PageShape, ScratchFolder, cbz, page_png, wait_until,
};
use tokio::time::{sleep, timeout};

use super::*;
use crate::{helper_reads::tests::ThreadHelper, questions::Questions};

const TREE_NAME: &str = "Comics";
const PROVIDER: &str = "content://documents.test/tree/comics";
const ATTIC: &str = "content://attic.test/tree/books";
const CELLAR: &str = "content://cellar.test/tree/books";
const BOOKS: u64 = 24;
const ANSWERS_WITHIN: Duration = Duration::from_secs(1);
const ANSWERS_LATE_BY: Duration = Duration::from_millis(200);

/// Shows a folder's files, whose ids are their paths.
#[derive(Clone, Debug)]
struct PlainDocuments {
    folder: PathBuf,
    left_out: LeftOut,
}

/// What a provider does not tell of its documents.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum LeftOut {
    Nothing,
    Sizes,
    Dates,
}

struct Conditions;

struct Cloud {
    library: Library,
    folder: ScratchFolder,
    helper: ThreadHelper,
    files: ProviderFiles,
    id: Option<FolderId>,
    _scratch: [ScratchFolder; 2],
}

impl PlainDocuments {
    fn path_of(&self, id: Option<&DocumentId>) -> PathBuf {
        id.map_or_else(|| self.folder.clone(), |id| PathBuf::from(id.as_str()))
    }

    fn document(&self, path: &Path) -> io::Result<Document> {
        let metadata = path.metadata()?;
        Ok(Document {
            id: DocumentId::new(path.to_string_lossy().into_owned()),
            name: path.file_name().unwrap().to_string_lossy().into_owned(),
            is_folder: metadata.is_dir(),
            size: (self.left_out != LeftOut::Sizes).then_some(metadata.len()),
            modified_ms: (self.left_out != LeftOut::Dates).then_some(0),
        })
    }
}

impl Documents for PlainDocuments {
    fn children(&self, _tree: &TreeUri, folder: Option<&DocumentId>) -> io::Result<Vec<Document>> {
        self.path_of(folder)
            .read_dir()?
            .map(|entry| self.document(&entry?.path()))
            .collect()
    }

    fn describe(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<Document> {
        self.document(&self.path_of(Some(document)))
    }

    fn open(&self, _tree: &TreeUri, document: &DocumentId) -> io::Result<File> {
        File::open(self.path_of(Some(document)))
    }

    fn delete(&self, _tree: &TreeUri, _document: &DocumentId) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn children_placed(
        &self,
        tree: &TreeUri,
        folder: &DocumentId,
    ) -> io::Result<(Vec<Document>, Option<Vec<String>>)> {
        Ok((self.children(tree, Some(folder))?, None))
    }

    fn open_placed(
        &self,
        tree: &TreeUri,
        document: &DocumentId,
    ) -> io::Result<(File, Option<Vec<String>>)> {
        Ok((self.open(tree, document)?, None))
    }
}

impl RescanConditions for Conditions {
    fn storage_of(&self, _folder: &Path) -> impl Future<Output = StorageKind> + Send {
        ready(StorageKind::Local)
    }

    fn power_mode(&self) -> impl Future<Output = PowerMode> + Send {
        ready(PowerMode::Normal)
    }
}

fn tree() -> AndroidTree {
    let address = TreeUri::parse(PROVIDER.to_owned()).unwrap();
    AndroidTree::new(address, TREE_NAME.to_owned(), String::new()).unwrap()
}

fn tree_read_by(
    files: &ProviderFiles,
    documents: PlainDocuments,
    tree: &AndroidTree,
    copied_to: &Path,
) -> DocumentTree<PlainDocuments> {
    DocumentTree {
        copies: StreamedCopies::new(files.clone(), copied_to.to_path_buf()),
        ..DocumentTree::new(documents, tree, copied_to.to_path_buf())
    }
}

impl Cloud {
    /// A library whose cloud folder holds its first book, with the others written since.
    async fn with_books_to_find() -> Self {
        Self::with_books_listed(LeftOut::Nothing).await
    }

    async fn with_books_listed(left_out: LeftOut) -> Self {
        let folder = ScratchFolder::new("refused-scan");
        let [home, copies] = ["home", "copies"].map(ScratchFolder::new);
        let helper = ThreadHelper::default();
        let files = ProviderFiles::read_by(&helper, folder.path(), PROVIDER, ANSWERS_WITHIN);
        let library = Library::open(home.path().to_path_buf(), SystemClock)
            .await
            .unwrap();
        library.set_scheduled_rescans(false);
        let documents = PlainDocuments {
            folder: folder.path().to_path_buf(),
            left_out,
        };
        let (read_by, copied_to) = (files.clone(), copies.path().to_path_buf());
        let library = library.reading_trees_with(Arc::new(move |tree: &AndroidTree| {
            Arc::new(tree_read_by(&read_by, documents.clone(), tree, &copied_to))
        }));
        let mut cloud = Self {
            library,
            folder,
            helper,
            files,
            id: None,
            _scratch: [home, copies],
        };
        cloud.write(0..1);
        let added = cloud
            .library
            .add_folder(RootLocator::AndroidTree(tree()))
            .await;
        cloud.id = added.unwrap().folder;
        cloud.write(1..BOOKS);
        cloud
    }

    fn write(&self, books: impl IntoIterator<Item = u64>) {
        for book in books {
            let page = ArchiveEntry {
                name: "001.png".to_owned(),
                bytes: page_png(book, 0, PageShape::Portrait).unwrap(),
            };
            let name = format!("Sample Series/Sample Series v{book:02}.cbz");
            self.folder
                .write(&name, &cbz(&[page], Compression::Stored).unwrap());
        }
    }

    /// Leaves a read of the app unanswered for longer than anyone waits.
    fn is_stuck(&self, address: &str) {
        self.helper.stall(address);
        let book = File::open(
            self.folder
                .path()
                .join("Sample Series/Sample Series v00.cbz"),
        );
        let files = self.files.of_app(address);
        files
            .open(&book.unwrap(), &Questions::default())
            .unwrap_err();
    }

    /// Has the app answer for the book, each time, only once nobody waits for it any more.
    fn answers_late_for(&self, book: u64) {
        let name = format!("Sample Series/Sample Series v{book:02}.cbz");
        let file = File::open(self.folder.path().join(name)).unwrap();
        self.helper
            .answer_late_for(&file, ANSWERS_WITHIN + ANSWERS_LATE_BY);
    }

    async fn rescan(&self) -> RescanOutcome {
        let rescan = self.library.rescan_folder(self.id.unwrap()).await;
        rescan.unwrap().outcome
    }

    async fn listed(&self) -> u64 {
        let series = self.library.series(LibraryListing::default(), None).await;
        let id = series.unwrap().series[0].id;
        let books = self
            .library
            .series_books(id, SeriesBookListing::default(), None);
        books.await.unwrap().books.len() as u64
    }

    async fn lists_every_book_in_time(&self) -> bool {
        self.lists_in_time(BOOKS).await
    }

    async fn lists_in_time(&self, books: u64) -> bool {
        let listing = async {
            while self.listed().await < books {
                sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::select! {
            () = self.library.rescan_on_schedule(&Conditions, || ready(())) => false,
            listed = timeout(GENEROUS_WAIT, listing) => listed.is_ok(),
        }
    }
}

#[tokio::test]
async fn the_books_an_app_was_not_asked_for_are_read_once_it_has_answered() {
    let cloud = Cloud::with_books_to_find().await;
    cloud.is_stuck(PROVIDER);

    let outcome = cloud.rescan().await;

    assert_eq!(
        (outcome, cloud.listed().await),
        (RescanOutcome::Unreachable, 1)
    );
    cloud.helper.free(PROVIDER);
    assert!(cloud.lists_every_book_in_time().await);
}

#[tokio::test]
async fn books_listed_without_a_size_are_read_once_the_app_has_answered() {
    let cloud = Cloud::with_books_listed(LeftOut::Sizes).await;
    cloud.is_stuck(PROVIDER);

    let outcome = cloud.rescan().await;

    assert_eq!(
        (outcome, cloud.listed().await),
        (RescanOutcome::Unreachable, 1)
    );
    cloud.helper.free(PROVIDER);
    assert!(cloud.lists_every_book_in_time().await);
}

#[tokio::test]
async fn known_books_listed_without_a_size_are_not_told_as_unreadable_while_the_app_is_stuck() {
    let cloud = Cloud::with_books_listed(LeftOut::Sizes).await;
    cloud.rescan().await;
    let listed = cloud.listed().await;
    cloud.is_stuck(PROVIDER);

    let outcome = cloud.rescan().await;

    assert_eq!((listed, outcome), (BOOKS, RescanOutcome::Unreachable));
}

#[tokio::test]
async fn a_new_book_listed_without_a_date_that_comes_late_keeps_no_other_from_being_read() {
    let cloud = Cloud::with_books_listed(LeftOut::Dates).await;
    cloud.answers_late_for(1);

    cloud.rescan().await;

    assert!(cloud.lists_in_time(BOOKS - 1).await);
}

#[tokio::test]
async fn a_known_book_listed_without_a_date_that_comes_late_keeps_no_other_from_being_read() {
    let cloud = Cloud::with_books_listed(LeftOut::Dates).await;
    cloud.answers_late_for(0);

    cloud.rescan().await;

    assert!(cloud.lists_every_book_in_time().await);
}

#[tokio::test]
async fn a_known_book_listed_without_a_size_that_comes_late_keeps_no_other_from_being_read() {
    let cloud = Cloud::with_books_listed(LeftOut::Sizes).await;
    cloud.answers_late_for(0);

    cloud.rescan().await;

    assert!(cloud.lists_every_book_in_time().await);
}

#[tokio::test]
async fn an_app_refused_because_two_others_are_stuck_is_read_once_one_of_them_answers() {
    let cloud = Cloud::with_books_to_find().await;
    cloud.is_stuck(ATTIC);
    cloud.is_stuck(CELLAR);

    let outcome = cloud.rescan().await;

    assert_eq!(
        (outcome, cloud.listed().await),
        (RescanOutcome::Unreachable, 1)
    );
    cloud.helper.free(ATTIC);
    assert!(cloud.lists_every_book_in_time().await);
}

#[tokio::test]
async fn a_folder_says_that_it_refuses_reads_until_its_app_has_answered() {
    let cloud = Cloud::with_books_to_find().await;
    let documents = PlainDocuments {
        folder: cloud.folder.path().to_path_buf(),
        left_out: LeftOut::Nothing,
    };
    let folder = tree_read_by(&cloud.files, documents, &tree(), cloud.folder.path());
    let before = folder.refuses_reads();
    cloud.is_stuck(PROVIDER);

    let while_stuck = folder.refuses_reads();
    cloud.helper.free(PROVIDER);

    assert_eq!((before, while_stuck), (false, true));
    assert!(wait_until(GENEROUS_WAIT, || !folder.refuses_reads()));
}
