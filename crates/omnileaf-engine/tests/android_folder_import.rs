#![expect(
    clippy::unwrap_used,
    reason = "the import fixtures use scratch folders and must fail on unexpected scan or database errors"
)]

mod support;
mod tree_of_folder;

use std::{
    fs::{self, File},
    future::{Future, poll_fn},
    io,
    path::Path,
    pin::pin,
    sync::{Arc, Mutex, mpsc},
    task::Poll,
};

use omnileaf_engine::{
    AndroidTree, BookReading, FolderKind, ImportStep, Library, LibraryError, LibraryListing,
    ReadMark, ScanCount, ScanId, ScanTask, SeriesBookListing, TreeUri,
};
use omnileaf_formats::{Details, Entry, Storage};
use omnileaf_testkit::{GENERATED_LIBRARY_NAME, GeneratedLibrary};
use support::{FixedClock, ScratchFolder};
use tokio::{sync::oneshot, task::JoinHandle};
use tree_of_folder::{Opening, TreeOfFolder};

const FIRST_TREE: &str = "content://documents.test/tree/a";
const SECOND_TREE: &str = "content://documents.test/tree/b";
const THIRD_TREE: &str = "content://documents.test/tree/c";
const BOOKS_IN_FIRST_BATCH: u32 = 32;
const LATER_BOOK: &str = "Sample Series 001 v33.cbz";

fn tree(uri: &str) -> AndroidTree {
    AndroidTree::new(
        TreeUri::parse(uri.to_owned()).unwrap(),
        GENERATED_LIBRARY_NAME.to_owned(),
        "Internal storage".to_owned(),
    )
    .unwrap()
}

fn generated(books_per_series: u16) -> Arc<TreeOfFolder> {
    TreeOfFolder::generated(
        "import-books",
        GeneratedLibrary {
            series: 1,
            books_per_series,
            pages_per_book: 2,
        },
        Opening::Immediately,
    )
}

#[derive(Debug)]
enum PauseAt {
    Listing,
    Opening(&'static str),
}

#[derive(Debug)]
struct PausedTree {
    tree: Arc<TreeOfFolder>,
    at: PauseAt,
    gate: Mutex<Option<(oneshot::Sender<()>, mpsc::Receiver<()>)>>,
}

impl PausedTree {
    fn new(tree: Arc<TreeOfFolder>, at: PauseAt) -> (Arc<Self>, Pause) {
        let (reached, wait) = oneshot::channel();
        let (release, released) = mpsc::channel();
        let tree = Self {
            tree,
            at,
            gate: Mutex::new(Some((reached, released))),
        };
        (Arc::new(tree), Pause { wait, release })
    }

    fn pause(&self) {
        let gate = self.gate.lock().unwrap().take();
        if let Some((reached, released)) = gate {
            reached.send(()).unwrap();
            let _ = released.recv();
        }
    }
}

struct Pause {
    wait: oneshot::Receiver<()>,
    release: mpsc::Sender<()>,
}

impl Pause {
    async fn reached(&mut self, job: &mut JoinHandle<Result<(), LibraryError>>) {
        tokio::select! {
            reached = &mut self.wait => reached.unwrap(),
            result = job => panic!("the scan ended without reaching the gate: {result:?}"),
        }
    }

    fn resume(self) {
        drop(self.release);
    }
}

impl Storage for PausedTree {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        if matches!(self.at, PauseAt::Listing) {
            self.pause();
        }
        self.tree.entries(folder)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        self.tree.details(path)
    }

    fn open(&self, path: &Path) -> io::Result<File> {
        if matches!(self.at, PauseAt::Opening(book) if path.ends_with(book)) {
            self.pause();
        }
        self.tree.open(path)
    }
}

async fn open(storage: &Path, first: Arc<dyn Storage>, other: Arc<dyn Storage>) -> Arc<Library> {
    Arc::new(
        Library::open(storage.to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree| {
                if tree.uri().as_str() == FIRST_TREE {
                    Arc::clone(&first)
                } else {
                    Arc::clone(&other)
                }
            })),
    )
}

async fn start(
    library: &Arc<Library>,
    selected: &str,
) -> (ScanId, JoinHandle<Result<(), LibraryError>>) {
    let job = library.queue_android_import(tree(selected)).await.unwrap();
    let id = job.id();
    let library = Arc::clone(library);
    (
        id,
        tokio::spawn(async move { library.run_android_import(job).await }),
    )
}

fn step(library: &Library, id: ScanId) -> ImportStep {
    library
        .folder_scans()
        .current()
        .into_iter()
        .find_map(|state| match state.task {
            ScanTask::Importing { step, .. } if state.scan == id => Some(step),
            _ => None,
        })
        .unwrap()
}

async fn cancel_while_paused(library: &Library, id: ScanId, pause: Pause) {
    let mut cancellation = pin!(library.cancel_android_import(id));
    poll_fn(|cx| {
        assert!(cancellation.as_mut().poll(cx).is_pending());
        Poll::Ready(())
    })
    .await;
    pause.resume();
    cancellation.await.unwrap();
}

#[tokio::test]
async fn cancels_a_finding_import_and_a_queued_import_without_reading_the_queued_tree() {
    let storage = ScratchFolder::new("cancel-imports-storage");
    let first_files = generated(1);
    let queued_files = generated(1);
    let (first, mut pause) = PausedTree::new(first_files.clone(), PauseAt::Listing);
    let library = open(storage.path(), first, queued_files.clone()).await;
    let (a, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;
    let (b, waiting) = start(&library, SECOND_TREE).await;
    let (c, next) = start(&library, THIRD_TREE).await;

    assert!(matches!(
        step(&library, a),
        ImportStep::Running {
            count: ScanCount::Finding { .. }
        }
    ));
    assert_eq!(step(&library, b), ImportStep::Queued);
    assert_eq!(step(&library, c), ImportStep::Queued);
    assert!(matches!(
        library.queue_android_import(tree(SECOND_TREE)).await,
        Err(LibraryError::AndroidImportAlreadyQueued)
    ));

    library.cancel_android_import(b).await.unwrap();
    waiting.await.unwrap().unwrap();
    assert_eq!(step(&library, b), ImportStep::Cancelled);
    assert!(queued_files.take_opened().is_empty());
    assert!(
        !library
            .uses_android_tree(tree(SECOND_TREE).uri())
            .await
            .unwrap()
    );

    cancel_while_paused(&library, a, pause).await;
    active.await.unwrap().unwrap();
    next.await.unwrap().unwrap();

    assert_eq!(step(&library, a), ImportStep::Cancelled);
    assert!(first_files.take_opened().is_empty());
    assert!(matches!(step(&library, c), ImportStep::Finished { result } if result.books == 1));
    assert_eq!(
        library
            .folders(None)
            .await
            .unwrap()
            .folders
            .iter()
            .filter(|folder| folder.kind == FolderKind::Linked)
            .count(),
        1
    );
}

#[tokio::test]
async fn unlinks_a_partly_filed_import_and_keeps_the_other_copy_and_its_reading_state_after_reopening()
 {
    let storage = ScratchFolder::new("partial-import-storage");
    let source = generated(33);
    let surviving = generated(1);
    let (partial, mut pause) = PausedTree::new(source.clone(), PauseAt::Opening(LATER_BOOK));
    let library = open(storage.path(), partial, surviving.clone()).await;
    let (other, finished) = start(&library, SECOND_TREE).await;
    finished.await.unwrap().unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series[0]
        .id;
    let book = library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books[0]
        .id;
    library
        .mark_books(vec![book], ReadMark::Read)
        .await
        .unwrap();

    let (scan, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;
    let in_progress = library
        .folder_scans()
        .current()
        .into_iter()
        .find(|state| state.scan == scan)
        .unwrap();
    let ScanTask::Importing {
        folder: Some(folder),
        step:
            ImportStep::Running {
                count:
                    ScanCount::Reading {
                        scanned: BOOKS_IN_FIRST_BATCH,
                        ..
                    },
            },
        ..
    } = in_progress.task
    else {
        panic!("the first batch should be filed: {:?}", in_progress.task);
    };
    assert_eq!(
        library.folder_book_count(folder).await.unwrap(),
        BOOKS_IN_FIRST_BATCH
    );

    cancel_while_paused(&library, scan, pause).await;
    active.await.unwrap().unwrap();
    assert_eq!(step(&library, scan), ImportStep::Cancelled);
    assert!(matches!(step(&library, other), ImportStep::Finished { .. }));
    assert_eq!(
        fs::read_dir(
            source
                .scratch
                .path()
                .join(GENERATED_LIBRARY_NAME)
                .join("Sample Series 001")
        )
        .unwrap()
        .count(),
        33,
    );
    assert!(matches!(
        library.queue_android_import(tree(SECOND_TREE)).await,
        Err(LibraryError::FolderAlreadyInLibrary { .. })
    ));
    drop(library);

    let reopened = open(storage.path(), source, surviving).await;
    let linked: Vec<_> = reopened
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .filter(|folder| folder.kind == FolderKind::Linked)
        .collect();
    let kept = reopened
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books;

    assert_eq!(linked.len(), 1);
    assert_eq!(
        reopened.folder_tree(linked[0].id).await.unwrap().as_ref(),
        Some(tree(SECOND_TREE).uri())
    );
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].id, book);
    assert_eq!(kept[0].reading, BookReading::Read);
}

#[tokio::test]
async fn removes_a_completed_import_from_its_original_row_without_removing_a_later_relink() {
    let storage = ScratchFolder::new("late-import-removal-storage");
    let files = generated(1);
    let library = open(storage.path(), files.clone(), files).await;
    let (scan, finished) = start(&library, FIRST_TREE).await;
    finished.await.unwrap().unwrap();
    library.folder_scans().forget(&[scan]);

    library.cancel_android_import(scan).await.unwrap();
    let (again, finished) = start(&library, FIRST_TREE).await;
    finished.await.unwrap().unwrap();
    library.cancel_android_import(scan).await.unwrap();

    assert!(matches!(step(&library, again), ImportStep::Finished { result } if result.books == 1));
    assert!(
        library
            .uses_android_tree(tree(FIRST_TREE).uri())
            .await
            .unwrap()
    );
}
