#![expect(
    clippy::unwrap_used,
    reason = "the import fixtures use scratch folders and must fail on unexpected scan or database errors"
)]

mod support;
mod tree_of_folder;

use std::{
    fs,
    future::{Future, poll_fn},
    io,
    path::{Path, PathBuf},
    pin::pin,
    sync::{Arc, Mutex, mpsc},
    task::Poll,
    time::Duration,
};

use omnileaf_engine::{
    AndroidTree, BookReading, FolderId, FolderKind, ImportStep, Library, LibraryError,
    LibraryListing, ReadMark, ScanCount, ScanFailure, ScanId, ScanTask, SeriesBookListing, TreeUri,
};
use omnileaf_formats::{Details, Entry, Storage, StoredFile};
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
    named_tree(uri, GENERATED_LIBRARY_NAME)
}

fn named_tree(uri: &str, name: &str) -> AndroidTree {
    AndroidTree::new(
        TreeUri::parse(uri.to_owned()).unwrap(),
        name.to_owned(),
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
struct InnerTree {
    outer: Arc<TreeOfFolder>,
    folder: &'static str,
}

fn on_outer(path: &Path) -> PathBuf {
    Path::new(GENERATED_LIBRARY_NAME).join(path)
}

impl Storage for InnerTree {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        self.outer.entries(&on_outer(folder))
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        self.outer.details(&on_outer(path))
    }

    fn open(&self, path: &Path) -> io::Result<StoredFile> {
        assert!(path.starts_with(self.folder));
        self.outer.open(&on_outer(path))
    }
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

    fn open(&self, path: &Path) -> io::Result<StoredFile> {
        if matches!(self.at, PauseAt::Opening(book) if path.ends_with(book)) {
            self.pause();
        }
        self.tree.open(path)
    }
}

async fn open(storage: &Path, first: Arc<dyn Storage>, other: Arc<dyn Storage>) -> Arc<Library> {
    open_trees(storage, vec![(FIRST_TREE, first)], other).await
}

async fn open_trees(
    storage: &Path,
    trees: Vec<(&'static str, Arc<dyn Storage>)>,
    other: Arc<dyn Storage>,
) -> Arc<Library> {
    Arc::new(
        Library::open(storage.to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree| {
                trees
                    .iter()
                    .find(|(uri, _)| tree.uri().as_str() == *uri)
                    .map_or_else(|| Arc::clone(&other), |(_, files)| Arc::clone(files))
            })),
    )
}

async fn linked_book_counts(library: &Library) -> Vec<(String, u32)> {
    let mut counts = Vec::new();
    for folder in library.folders(None).await.unwrap().folders {
        if folder.kind == FolderKind::Linked {
            counts.push((
                folder.name,
                library.folder_book_count(folder.id).await.unwrap(),
            ));
        }
    }
    counts.sort();
    counts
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

fn imported_folder(library: &Library, id: ScanId) -> FolderId {
    library
        .folder_scans()
        .current()
        .into_iter()
        .find_map(|state| match state.task {
            ScanTask::Importing { folder, .. } if state.scan == id => folder,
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
    assert!(
        matches!(step(&library, c), ImportStep::Finished { result } if result.books == Some(1))
    );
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
                        scanned: Some(BOOKS_IN_FIRST_BATCH),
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

    assert!(
        matches!(step(&library, again), ImportStep::Finished { result } if result.books == Some(1))
    );
    assert!(
        library
            .uses_android_tree(tree(FIRST_TREE).uri())
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn a_folder_picked_inside_one_being_counted_waits_and_files_as_it_would_once_that_one_ended()
{
    const INNER: &str = "Sample Series 001";
    let library = GeneratedLibrary {
        series: 2,
        books_per_series: 1,
        pages_per_book: 2,
    };
    let files = TreeOfFolder::generated("nested-import", library, Opening::Immediately);
    let inner: Arc<dyn Storage> = Arc::new(InnerTree {
        outer: Arc::clone(&files),
        folder: INNER,
    });
    let (outer, mut pause) = PausedTree::new(Arc::clone(&files), PauseAt::Listing);
    let queued_storage = ScratchFolder::new("nested-import-queued");
    let queued = open_trees(
        queued_storage.path(),
        vec![(FIRST_TREE, outer), (SECOND_TREE, Arc::clone(&inner))],
        Arc::clone(&inner),
    )
    .await;
    let (_, mut counting) = start(&queued, FIRST_TREE).await;
    pause.reached(&mut counting).await;
    let job = queued
        .queue_android_import(named_tree(SECOND_TREE, INNER))
        .await
        .unwrap();
    let waiting = job.id();
    let waiter = {
        let library = Arc::clone(&queued);
        tokio::spawn(async move { library.run_android_import(job).await })
    };
    assert_eq!(step(&queued, waiting), ImportStep::Queued);
    assert!(files.take_opened().is_empty());
    pause.resume();
    counting.await.unwrap().unwrap();
    waiter.await.unwrap().unwrap();

    let one_after_another_storage = ScratchFolder::new("nested-import-in-turn");
    let in_turn = open_trees(
        one_after_another_storage.path(),
        vec![(FIRST_TREE, files.clone() as Arc<dyn Storage>)],
        inner,
    )
    .await;
    let (_, outer_done) = start(&in_turn, FIRST_TREE).await;
    outer_done.await.unwrap().unwrap();
    let job = in_turn
        .queue_android_import(named_tree(SECOND_TREE, INNER))
        .await
        .unwrap();
    in_turn.run_android_import(job).await.unwrap();

    assert!(matches!(
        step(&queued, waiting),
        ImportStep::Finished { .. }
    ));
    assert_eq!(
        linked_book_counts(&queued).await,
        linked_book_counts(&in_turn).await
    );
    assert_eq!(linked_book_counts(&queued).await.len(), 2);
}

#[tokio::test]
async fn a_whole_library_rescan_asked_while_imports_wait_runs_after_the_one_counting_and_reads_no_unlinked_tree()
 {
    let storage = ScratchFolder::new("rescan-beside-imports-storage");
    let linked_files = generated(1);
    let counted_files = generated(2);
    let waiting_files = generated(3);
    let (counted, mut pause) = PausedTree::new(counted_files.clone(), PauseAt::Listing);
    let library = open_trees(
        storage.path(),
        vec![
            (FIRST_TREE, counted),
            (SECOND_TREE, waiting_files.clone() as Arc<dyn Storage>),
        ],
        linked_files.clone(),
    )
    .await;
    let (x, linked) = start(&library, THIRD_TREE).await;
    linked.await.unwrap().unwrap();
    let already_linked = imported_folder(&library, x);
    linked_files.take_opened();
    let (a, mut counting) = start(&library, FIRST_TREE).await;
    pause.reached(&mut counting).await;
    let (b, waiting) = start(&library, SECOND_TREE).await;

    let rescan = {
        let library = Arc::clone(&library);
        tokio::spawn(async move { library.rescan_folders().await })
    };
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(!rescan.is_finished());
    assert!(linked_files.take_opened().is_empty());
    assert_eq!(step(&library, b), ImportStep::Queued);
    pause.resume();
    let rescanned = rescan.await.unwrap().unwrap();
    counting.await.unwrap().unwrap();
    waiting.await.unwrap().unwrap();

    assert!(rescanned.iter().any(|rescan| rescan.id == already_linked));
    assert!(
        matches!(step(&library, a), ImportStep::Finished { result } if result.books == Some(2))
    );
    assert!(
        matches!(step(&library, b), ImportStep::Finished { result } if result.books == Some(3))
    );
    let (books, copies_of_filed_books) = (3, 2);
    assert_eq!(
        waiting_files.take_opened().len(),
        books + copies_of_filed_books
    );
    assert_eq!(
        linked_book_counts(&library).await,
        vec![
            (GENERATED_LIBRARY_NAME.to_owned(), 1),
            (GENERATED_LIBRARY_NAME.to_owned(), 2),
            (GENERATED_LIBRARY_NAME.to_owned(), 3),
        ]
    );
}

#[tokio::test]
async fn an_import_cut_off_by_the_app_closing_shows_no_count_after_reopening_and_its_next_rescan_files_the_rest()
 {
    let storage = ScratchFolder::new("closed-mid-import-storage");
    let source = generated(33);
    let (partial, mut pause) = PausedTree::new(source.clone(), PauseAt::Opening(LATER_BOOK));
    let library = open(storage.path(), partial, source.clone()).await;
    let (_, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;

    active.abort();
    pause.resume();
    assert!(active.await.unwrap_err().is_cancelled());
    drop(library);
    let reopened = open(storage.path(), source.clone(), source).await;

    assert!(reopened.folder_scans().current().is_empty());
    assert_eq!(
        linked_book_counts(&reopened).await,
        vec![(GENERATED_LIBRARY_NAME.to_owned(), BOOKS_IN_FIRST_BATCH)]
    );
    reopened.rescan_folders().await.unwrap();
    assert_eq!(
        linked_book_counts(&reopened).await,
        vec![(GENERATED_LIBRARY_NAME.to_owned(), 33)]
    );
}

#[tokio::test]
async fn losing_access_before_the_folder_is_listed_fails_the_import_and_links_nothing() {
    let storage = ScratchFolder::new("import-access-lost-storage");
    let files = generated(1);
    let (lost, mut pause) = PausedTree::new(files.clone(), PauseAt::Listing);
    let library = open(storage.path(), lost, files.clone()).await;
    let (scan, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;

    files.lose_access();
    pause.resume();
    active.await.unwrap().unwrap();

    assert_eq!(
        step(&library, scan),
        ImportStep::Failed {
            failure: ScanFailure::FolderUnreadable
        }
    );
    assert!(linked_book_counts(&library).await.is_empty());
    assert!(
        !library
            .uses_android_tree(tree(FIRST_TREE).uri())
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn losing_access_while_books_are_filed_ends_the_import_counting_what_it_could_not_read() {
    let storage = ScratchFolder::new("import-access-lost-filing-storage");
    let files = generated(33);
    let (lost, mut pause) = PausedTree::new(files.clone(), PauseAt::Opening(LATER_BOOK));
    let library = open(storage.path(), lost, files.clone()).await;
    let (scan, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;

    files.lose_access();
    pause.resume();
    active.await.unwrap().unwrap();

    assert!(matches!(
        step(&library, scan),
        ImportStep::Finished { result } if result.books == Some(BOOKS_IN_FIRST_BATCH) && result.unreadable_books == Some(1)
    ));
}

#[tokio::test]
async fn names_every_tree_a_folder_or_an_import_still_reads_through_and_no_other() {
    let storage = ScratchFolder::new("trees-in-use-storage");
    let source = generated(33);
    let (filing, mut pause) = PausedTree::new(source.clone(), PauseAt::Opening(LATER_BOOK));
    let library = open(storage.path(), filing, generated(1)).await;
    let (_, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;
    let (_, waiting) = start(&library, SECOND_TREE).await;
    let (cancelled, ended) = start(&library, THIRD_TREE).await;
    library.cancel_android_import(cancelled).await.unwrap();
    ended.await.unwrap().unwrap();

    let while_importing = library.android_trees_in_use().await.unwrap();
    pause.resume();
    active.await.unwrap().unwrap();
    waiting.await.unwrap().unwrap();
    let first = library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.kind == FolderKind::Linked)
        .unwrap();
    library.remove_folder(first.id).await.unwrap();
    let after_removal = library.android_trees_in_use().await.unwrap();

    assert_eq!(
        while_importing,
        [
            tree(FIRST_TREE).uri().clone(),
            tree(SECOND_TREE).uri().clone()
        ]
        .into()
    );
    assert_eq!(after_removal.len(), 1);
}

#[tokio::test]
async fn a_whole_library_rescan_leaves_out_a_folder_whose_import_is_still_filing_it() {
    let storage = ScratchFolder::new("rescan-skips-import-storage");
    let source = generated(33);
    let (filing, mut pause) = PausedTree::new(source.clone(), PauseAt::Opening(LATER_BOOK));
    let library = open(storage.path(), filing, generated(1)).await;
    let (linked, done) = start(&library, SECOND_TREE).await;
    done.await.unwrap().unwrap();
    let already_linked = imported_folder(&library, linked);
    let (scan, mut active) = start(&library, FIRST_TREE).await;
    pause.reached(&mut active).await;
    let importing = imported_folder(&library, scan);

    let rescan = {
        let library = Arc::clone(&library);
        tokio::spawn(async move { library.rescan_folders().await })
    };
    tokio::time::sleep(Duration::from_millis(100)).await;
    pause.resume();
    active.await.unwrap().unwrap();
    let rescanned: Vec<FolderId> = rescan
        .await
        .unwrap()
        .unwrap()
        .into_iter()
        .map(|rescan| rescan.id)
        .collect();

    assert!(rescanned.contains(&already_linked));
    assert!(!rescanned.contains(&importing));
    let (books, copies_of_filed_books) = (33, 1);
    assert_eq!(source.take_opened().len(), books + copies_of_filed_books);
}

#[tokio::test]
async fn names_the_folder_a_series_and_its_book_are_filed_in() {
    let storage = ScratchFolder::new("shown-folder-storage");
    let library = open(storage.path(), generated(2), generated(1)).await;
    let (scan, done) = start(&library, FIRST_TREE).await;
    done.await.unwrap().unwrap();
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
        .books[1]
        .id;
    let folder = Some(imported_folder(&library, scan));

    assert_eq!(
        (
            library.series_folder(series).await.unwrap(),
            library.book_folder(book).await.unwrap(),
        ),
        (folder, folder)
    );
}

#[tokio::test]
async fn keeps_naming_a_folder_it_lost_access_to_among_the_trees_in_use() {
    let storage = ScratchFolder::new("lost-tree-in-use-storage");
    let files = generated(1);
    let library = open(storage.path(), files.clone(), files.clone()).await;
    let (scan, done) = start(&library, FIRST_TREE).await;
    done.await.unwrap().unwrap();
    let folder = imported_folder(&library, scan);

    files.lose_access();
    library.rescan_folders().await.unwrap();
    let listed = library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|listed| listed.id == folder)
        .unwrap();

    assert!(!listed.is_available);
    assert!(
        library
            .android_trees_in_use()
            .await
            .unwrap()
            .contains(tree(FIRST_TREE).uri())
    );
}
