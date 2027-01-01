#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

mod stepped_clock;
mod support;
mod tree_of_folder;

use std::{
    fs,
    future::{Future, poll_fn, ready},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    task::Poll,
    time::{Duration, SystemTime},
};

use omnileaf_engine::{
    AndroidTree, BookId, BooksRemoval, CoverChoice, CoverPages, CoverPlacement, CropTurn,
    FileChanges, FolderId, FolderKind, FolderProblem, FolderShown, LIBRARY_CHANGES_GATHERED_FOR,
    Library, LibraryChanges, LibraryError, LibraryFolder, LibraryListing, OpenBookError,
    PagePanelCropRequest, PagePanelsRequest, PanelCrop, PanelCropSize, PanelRect, PowerMode,
    RESCAN_EVERY, ReadingDirection, RescanConditions, RescanOutcome, Resource, ResourceRouter,
    RootLocator, SeriesBookListing, SeriesCoverError, SeriesId, SeriesShown, ShareLookup,
    ShownInTree, TreeStanding, TreeUri, UnreachableShare,
};
use omnileaf_testkit::{GENEROUS_WAIT, PageShape, SAMPLE_LIBRARY_NAME, page_png};
use stepped_clock::SteppedClock;
use support::{FixedClock, ScratchFolder};
use tokio::time::timeout;
use tree_of_folder::{Opening, TreeOfFolder};

const EMPTIED_SERIES: &str = "Sample Series 01";
const COMICS_TREE: &str = "content://documents.test/tree/primary%3ADocuments%2FComics";
const INTERNAL_DOCUMENTS: &str = "Internal storage › Documents";
const SAMPLE_BOOKS: u32 = 7;
const ARCHIVE_BOOKS: usize = 5;
const IMAGE_FOLDER_BOOKS: usize = 2;
const IMAGES_OPENED_PER_IMAGE_FOLDER: usize = 2;
const ARCHIVES_CHANGED_AT: Duration = Duration::from_hours(500_000);
const TIMED_OUT_AFTER: Duration = Duration::from_millis(200);

struct LocalDevice;

impl RescanConditions for LocalDevice {
    fn storage_of(&self, _folder: &Path) -> impl Future<Output = omnileaf_engine::Storage> + Send {
        ready(omnileaf_engine::Storage::Local)
    }

    fn power_mode(&self) -> impl Future<Output = PowerMode> + Send {
        ready(PowerMode::Normal)
    }
}

fn sample_tree() -> RootLocator {
    RootLocator::AndroidTree(
        AndroidTree::new(
            TreeUri::parse(COMICS_TREE.to_owned()).unwrap(),
            SAMPLE_LIBRARY_NAME.to_owned(),
            INTERNAL_DOCUMENTS.to_owned(),
        )
        .unwrap(),
    )
}

async fn open(home: &Path) -> Library {
    Library::open(home.to_path_buf(), FixedClock).await.unwrap()
}

async fn open_reading(home: &Path, tree: &Arc<TreeOfFolder>) -> Library {
    open(home).await.reading_trees_with(tree.opener())
}

async fn open_keeping(home: &Path, tree: &Arc<TreeOfFolder>) -> Library {
    open_reading(home, tree)
        .await
        .keeping_trees_with(tree.keeper())
}

async fn linked_folder(library: &Library) -> LibraryFolder {
    let page = library.folders(None).await.unwrap();
    page.folders
        .into_iter()
        .find(|folder| folder.kind == FolderKind::Linked)
        .unwrap()
}

async fn first_book(library: &Library) -> BookId {
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let books = library
        .series_books(
            series.series.first().unwrap().id,
            SeriesBookListing::default(),
            None,
        )
        .await
        .unwrap();
    books.books.first().unwrap().id
}

async fn first_two_books(library: &Library) -> [BookId; 2] {
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let books = library
        .series_books(
            series.series.first().unwrap().id,
            SeriesBookListing::default(),
            None,
        )
        .await
        .unwrap();
    let mut ids = books.books.iter().map(|book| book.id);
    [ids.next().unwrap(), ids.next().unwrap()]
}

async fn rescan_linked(library: &Library) -> RescanOutcome {
    let folder = linked_folder(library).await;
    library.rescan_folder(folder.id).await.unwrap().outcome
}

#[tokio::test]
async fn refuses_to_add_an_android_folder_it_has_no_way_to_open() {
    let home = ScratchFolder::new("tree-unopenable-home");
    let library = open(home.path()).await;

    let outcome = library.add_folder(sample_tree()).await;

    assert!(matches!(
        outcome,
        Err(LibraryError::FolderUnreadable { .. })
    ));
    let page = library.folders(None).await.unwrap();
    assert_eq!(page.folders.len(), 1);
}

#[tokio::test]
#[should_panic(expected = "the scan ended before its first open")]
async fn tells_at_once_when_a_scan_ends_before_the_tree_holds_its_first_open() {
    let home = ScratchFolder::new("tree-held-open-never-reached-home");
    let tree = TreeOfFolder::over(
        ScratchFolder::new("tree-held-open-never-reached-comics"),
        SAMPLE_LIBRARY_NAME,
    );
    let library = open_reading(home.path(), &tree).await;
    let mut held = tree.hold_the_next_open();
    let folder = tree.locator();
    let mut scanning = tokio::spawn(async move { library.add_folder(folder).await });

    timeout(GENEROUS_WAIT, held.reached(&mut scanning))
        .await
        .unwrap();
}

#[tokio::test]
async fn adds_an_android_folder_and_files_its_books_under_the_folder_s_name() {
    let home = ScratchFolder::new("tree-add-home");
    let tree = TreeOfFolder::new("tree-add-comics");
    let library = open_reading(home.path(), &tree).await;

    let scan = library.add_folder(sample_tree()).await.unwrap();

    assert_eq!(
        (scan.name.as_str(), scan.series, scan.books),
        (SAMPLE_LIBRARY_NAME, Some(3), Some(SAMPLE_BOOKS))
    );
    let folder = linked_folder(&library).await;
    assert_eq!(
        folder.location,
        format!("{INTERNAL_DOCUMENTS} › {SAMPLE_LIBRARY_NAME}")
    );
}

#[tokio::test]
async fn tells_a_book_whose_app_does_not_answer_apart_from_one_out_of_reach() {
    let home = ScratchFolder::new("tree-silent-cover-home");
    let tree = TreeOfFolder::over(
        ScratchFolder::new("tree-silent-cover-comics"),
        SAMPLE_LIBRARY_NAME,
    );
    let (library, router, series, choice) = page_to_choose(&home, &tree).await;
    let id = first_book(&library).await;

    let book = format!("{SAMPLE_LIBRARY_NAME}/{EMPTIED_SERIES}/v01");
    tree.give_no_details_of(Some(PathBuf::from(book)));
    let unanswered = [
        router.cover_pages(&library, id).await.map(drop),
        router
            .change_series_cover(&library, series, choice)
            .await
            .map(drop),
    ];

    for unanswered in unanswered {
        assert!(
            matches!(&unanswered, Err(SeriesCoverError::Page(error)) if error.has_timed_out()),
            "{unanswered:?}"
        );
    }
}

const CHOSEN_PAGE: &str = "002.png";

/// An Android folder of one book, and the cover its middle page makes.
async fn page_to_choose(
    home: &ScratchFolder,
    tree: &Arc<TreeOfFolder>,
) -> (Library, ResourceRouter, SeriesId, CoverChoice) {
    for (index, page) in ["001.png", CHOSEN_PAGE, "003.png"].into_iter().enumerate() {
        let image = page_png(1, u32::try_from(index).unwrap(), PageShape::Portrait).unwrap();
        let page = format!("{SAMPLE_LIBRARY_NAME}/{EMPTIED_SERIES}/v01/{page}");
        tree.scratch.write(&page, &image);
    }
    let library = open_reading(home.path(), tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(&home.path().join("cache")).unwrap();
    let id = first_book(&library).await;
    let listing = LibraryListing::default();
    let shown = library.series(listing, None).await.unwrap().series;
    let series = shown.first().unwrap().id;
    let CoverPages::Listed { pages, .. } = router.cover_pages(&library, id).await.unwrap() else {
        unreachable!("the book was scanned just now")
    };
    let choice = CoverChoice::Page {
        page: pages.get(1).unwrap().path,
        placement: CoverPlacement {
            left: 0,
            top: 0,
            width: 500_000,
        },
    };
    (library, router, series, choice)
}

#[tokio::test]
async fn says_a_page_of_an_android_folder_nothing_can_read_is_out_of_reach() {
    let home = ScratchFolder::new("tree-no-reader-cover-home");
    let tree = TreeOfFolder::over(
        ScratchFolder::new("tree-no-reader-cover-comics"),
        SAMPLE_LIBRARY_NAME,
    );
    let (library, router, series, choice) = page_to_choose(&home, &tree).await;
    drop(library);
    let library = open(home.path()).await;

    let chosen = router
        .change_series_cover(&library, series, choice)
        .await
        .map(drop);

    assert!(
        matches!(chosen, Err(SeriesCoverError::OutOfReach)),
        "{chosen:?}"
    );
}

#[tokio::test]
async fn says_a_page_is_out_of_reach_when_its_folder_goes_as_the_page_is_read() {
    let home = ScratchFolder::new("tree-gone-mid-cover-home");
    let tree = TreeOfFolder::over(
        ScratchFolder::new("tree-gone-mid-cover-comics"),
        SAMPLE_LIBRARY_NAME,
    );
    let (library, router, series, choice) = page_to_choose(&home, &tree).await;
    tree.take_opened();

    let mut reading = tree.hold_the_next_open();
    let mut choosing = tokio::spawn(async move {
        router
            .change_series_cover(&library, series, choice)
            .await
            .map(drop)
    });
    reading.reached(&mut choosing).await;
    while !tree
        .take_opened()
        .iter()
        .any(|file| file.ends_with(CHOSEN_PAGE))
    {
        let next = tree.hold_the_next_open();
        reading.release();
        reading = next;
        reading.reached(&mut choosing).await;
    }
    tree.lose_access();
    reading.release();
    let chosen = choosing.await.unwrap();

    assert!(
        matches!(chosen, Err(SeriesCoverError::OutOfReach)),
        "{chosen:?}"
    );
}

#[tokio::test]
async fn a_rescan_leaves_the_open_page_of_an_android_folder_ready_for_panels_and_crops() {
    let home = ScratchFolder::new("tree-panels-rescan-home");
    let tree = TreeOfFolder::new("tree-panels-rescan-comics");
    let library = open_keeping(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(&home.path().join("cache")).unwrap();
    let book = first_book(&library).await;
    let opened = router.open_book(&library, book, Vec::new()).await.unwrap();
    let page = opened.pages.first().unwrap();
    router.respond(&library, &format!("/{}", page.path)).await;
    let size = page.size.unwrap();
    let crop = PagePanelCropRequest {
        path: page.path,
        generation: opened.generation.unwrap(),
        crop: PanelCrop {
            rect: PanelRect {
                x: 0,
                y: 0,
                width: 2,
                height: 2,
            },
            page_size: PanelCropSize {
                width: size.width,
                height: size.height,
            },
            turn: CropTurn::Upright,
        },
    };
    let panels = PagePanelsRequest {
        path: page.path,
        direction: ReadingDirection::LeftToRight,
    };
    let before = (
        router.page_panels(&library, panels).await.unwrap(),
        router.crop_panel(&library, crop).await.unwrap(),
    );
    assert!(before.0.is_some() && before.1.is_some());

    rescan_linked(&library).await;

    assert!(router.panel_crop_is_current(&library, crop).await.unwrap());
    let after = (
        router.page_panels(&library, panels).await.unwrap(),
        router.crop_panel(&library, crop).await.unwrap(),
    );
    assert_eq!(after, before);
}

#[tokio::test]
async fn opens_no_file_twice_when_scanning_an_android_folder() {
    let home = ScratchFolder::new("tree-opens-home");
    let tree = TreeOfFolder::new("tree-opens-comics");
    let library = open_reading(home.path(), &tree).await;

    library.add_folder(sample_tree()).await.unwrap();

    let mut opened = tree.take_opened();
    let opens = opened.len();
    opened.sort();
    opened.dedup();
    assert_eq!(
        (opens, opened.len()),
        (
            ARCHIVE_BOOKS + IMAGE_FOLDER_BOOKS * IMAGES_OPENED_PER_IMAGE_FOLDER,
            opens
        )
    );
}

#[tokio::test]
async fn opens_several_books_at_once_when_scanning_an_android_folder() {
    let home = ScratchFolder::new("tree-overlap-home");
    let tree = TreeOfFolder::opening(
        "tree-overlap-comics",
        Opening::InCompanyWithin(GENEROUS_WAIT),
    );
    let library = open_reading(home.path(), &tree).await;

    let scan = library.add_folder(sample_tree()).await.unwrap();

    assert_eq!(scan.books, Some(SAMPLE_BOOKS));
    assert!(tree.take_most_open_at_once() > 1);
}

#[tokio::test]
async fn opens_several_changed_books_at_once_when_rescanning_an_android_folder() {
    let home = ScratchFolder::new("tree-overlap-rescan-home");
    let tree = TreeOfFolder::opening(
        "tree-overlap-rescan-comics",
        Opening::InCompanyWithin(GENEROUS_WAIT),
    );
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    tree.take_most_open_at_once();

    let outcome = rescan_linked(&library).await;

    assert_eq!(
        outcome,
        RescanOutcome::Rescanned(FileChanges {
            updated: Some(u32::try_from(ARCHIVE_BOOKS).unwrap()),
            ..FileChanges::default()
        })
    );
    assert!(tree.take_most_open_at_once() > 1);
}

#[tokio::test]
async fn reads_every_book_of_an_android_folder_whose_provider_times_out_opens_in_company() {
    let home = ScratchFolder::new("tree-timeouts-home");
    let tree = TreeOfFolder::opening(
        "tree-timeouts-comics",
        Opening::TimingOutInCompanyWithin(TIMED_OUT_AFTER),
    );
    let library = open_reading(home.path(), &tree).await;

    let scan = library.add_folder(sample_tree()).await.unwrap();

    assert_eq!(
        (scan.books, scan.unreadable_books),
        (Some(SAMPLE_BOOKS), Some(0))
    );
}

#[tokio::test]
async fn rescans_every_changed_book_of_an_android_folder_whose_provider_times_out_opens_in_company()
{
    let home = ScratchFolder::new("tree-timeouts-rescan-home");
    let tree = TreeOfFolder::opening(
        "tree-timeouts-rescan-comics",
        Opening::TimingOutInCompanyWithin(TIMED_OUT_AFTER),
    );
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);

    let outcome = rescan_linked(&library).await;

    assert_eq!(
        outcome,
        RescanOutcome::Rescanned(FileChanges {
            updated: Some(u32::try_from(ARCHIVE_BOOKS).unwrap()),
            ..FileChanges::default()
        })
    );
}

#[tokio::test]
async fn rescans_an_unchanged_android_folder_without_opening_a_file() {
    let home = ScratchFolder::new("tree-unchanged-home");
    let tree = TreeOfFolder::new("tree-unchanged-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    tree.take_opened();

    let outcome = rescan_linked(&library).await;

    assert_eq!(outcome, RescanOutcome::Rescanned(FileChanges::default()));
    assert_eq!(tree.take_opened(), Vec::<PathBuf>::new());
}

async fn remove_while_the_next_open_is_held(
    library: &Arc<Library>,
    tree: &TreeOfFolder,
    scan: impl Future<Output = Result<(), LibraryError>> + Send + 'static,
) {
    let mut held = tree.hold_the_next_open();
    let mut scanning = tokio::spawn(scan);
    timeout(GENEROUS_WAIT, held.reached(&mut scanning))
        .await
        .unwrap();
    let folder = linked_folder(library).await;
    let removing_library = Arc::clone(library);
    let mut removing = tokio::spawn(async move { removing_library.remove_folder(folder.id).await });

    let removed_mid_scan = timeout(TIMED_OUT_AFTER, &mut removing).await.is_ok();
    held.release();

    timeout(GENEROUS_WAIT, scanning)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    timeout(GENEROUS_WAIT, removing)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert!(!removed_mid_scan, "the folder was removed mid-scan");
}

async fn assert_only_the_home_folder_is_left(library: &Library) {
    let folders = library.folders(None).await.unwrap().folders;
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series;
    assert_eq!(
        (
            folders.iter().map(|folder| folder.kind).collect::<Vec<_>>(),
            series.len()
        ),
        (vec![FolderKind::Home], 0)
    );
}

#[tokio::test]
async fn removes_a_folder_asked_to_go_during_its_first_scan_once_the_scan_has_ended() {
    let home = ScratchFolder::new("tree-removed-mid-add-home");
    let tree = TreeOfFolder::new("tree-removed-mid-add-comics");
    let library = Arc::new(open_reading(home.path(), &tree).await);
    let adding = Arc::clone(&library);

    remove_while_the_next_open_is_held(&library, &tree, async move {
        adding.add_folder(sample_tree()).await.map(drop)
    })
    .await;

    assert_only_the_home_folder_is_left(&library).await;
}

#[tokio::test]
async fn removes_a_folder_asked_to_go_during_a_rescan_once_the_rescan_has_ended() {
    let home = ScratchFolder::new("tree-removed-mid-rescan-home");
    let tree = TreeOfFolder::new("tree-removed-mid-rescan-comics");
    let library = Arc::new(open_reading(home.path(), &tree).await);
    library.add_folder(sample_tree()).await.unwrap();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    let rescanning = Arc::clone(&library);

    remove_while_the_next_open_is_held(&library, &tree, async move {
        rescan_linked(&rescanning).await;
        Ok(())
    })
    .await;

    assert_only_the_home_folder_is_left(&library).await;
}

#[tokio::test]
async fn keeps_the_books_of_an_android_folder_it_lost_access_to() {
    let home = ScratchFolder::new("tree-lost-home");
    let tree = TreeOfFolder::new("tree-lost-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    tree.lose_access();

    let outcome = rescan_linked(&library).await;

    assert_eq!(outcome, RescanOutcome::Unreachable);
    let folder = linked_folder(&library).await;
    assert!(!folder.is_available);
    assert_eq!(
        library.folder_book_count(folder.id).await.unwrap(),
        SAMPLE_BOOKS
    );
}

#[tokio::test]
async fn reports_an_android_folder_unreachable_when_nothing_can_open_it() {
    let home = ScratchFolder::new("tree-elsewhere-home");
    let tree = TreeOfFolder::new("tree-elsewhere-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    drop(library);
    let reopened = open(home.path()).await;

    let outcome = rescan_linked(&reopened).await;

    assert_eq!(outcome, RescanOutcome::Unreachable);
    let folder = linked_folder(&reopened).await;
    assert!(!folder.is_available);
    assert_eq!(
        reopened.folder_book_count(folder.id).await.unwrap(),
        SAMPLE_BOOKS
    );
}

#[tokio::test]
async fn keeps_the_books_of_an_android_folder_nothing_can_open_when_asked_to_remove_them() {
    let home = ScratchFolder::new("tree-unopened-removal-home");
    let tree = TreeOfFolder::new("tree-unopened-removal-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    drop(library);
    let reopened = open(home.path()).await;
    let folder = linked_folder(&reopened).await;

    let removal = reopened
        .remove_books_of_emptied_folder(folder.id)
        .await
        .unwrap();

    assert_eq!(removal, BooksRemoval::Kept);
    assert_eq!(
        reopened.folder_book_count(folder.id).await.unwrap(),
        SAMPLE_BOOKS
    );
}

#[tokio::test]
async fn refuses_to_open_a_book_of_an_android_folder_lost_since_the_last_check_as_not_connected() {
    let home = ScratchFolder::new("tree-lost-open-home");
    let cache = ScratchFolder::new("tree-lost-open-cache");
    let tree = TreeOfFolder::new("tree-lost-open-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let book = first_book(&library).await;
    tree.lose_access();

    let opened = router.open_book(&library, book, Vec::new()).await;

    assert!(
        matches!(opened, Err(OpenBookError::NotConnected { id }) if id == book),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_to_open_an_unreadable_book_of_an_android_folder_still_there_as_unreadable() {
    let home = ScratchFolder::new("tree-unreadable-open-home");
    let cache = ScratchFolder::new("tree-unreadable-open-cache");
    let tree = TreeOfFolder::new("tree-unreadable-open-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let book = first_book(&library).await;
    std::fs::write(
        tree.scratch
            .path()
            .join(SAMPLE_LIBRARY_NAME)
            .join("Sample Series 01")
            .join("Sample Series 01 v01.cbz"),
        b"no longer an archive",
    )
    .unwrap();

    let opened = router.open_book(&library, book, Vec::new()).await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { id, .. }) if id == book),
        "{opened:?}"
    );
}

#[tokio::test]
async fn opens_the_books_of_an_android_folder_through_one_tree_it_keeps() {
    let home = ScratchFolder::new("tree-kept-home");
    let cache = ScratchFolder::new("tree-kept-cache");
    let tree = TreeOfFolder::new("tree-kept-comics");
    let library = open_keeping(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let [first, next] = first_two_books(&library).await;
    tree.take_trees_made();

    for book in [first, first, next] {
        router.open_book(&library, book, Vec::new()).await.unwrap();
    }

    assert_eq!(tree.kept_trees(), (1, 1));
    assert_eq!(tree.take_trees_made(), 0);
}

#[tokio::test]
async fn reads_an_android_folder_through_a_new_kept_tree_once_a_rescan_of_it_ends() {
    let home = ScratchFolder::new("tree-kept-rescan-home");
    let cache = ScratchFolder::new("tree-kept-rescan-cache");
    let tree = TreeOfFolder::new("tree-kept-rescan-comics");
    let library = open_keeping(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let [first, _] = first_two_books(&library).await;
    router.open_book(&library, first, Vec::new()).await.unwrap();
    tree.take_trees_made();

    rescan_linked(&library).await;
    let made_by_the_rescan = tree.take_trees_made();
    router.open_book(&library, first, Vec::new()).await.unwrap();

    assert!(made_by_the_rescan > 0);
    assert_eq!(tree.kept_trees(), (2, 1));
}

#[tokio::test]
async fn lets_the_kept_tree_of_an_android_folder_go_once_the_folder_is_removed() {
    let home = ScratchFolder::new("tree-kept-removed-home");
    let cache = ScratchFolder::new("tree-kept-removed-cache");
    let tree = TreeOfFolder::new("tree-kept-removed-comics");
    let library = open_keeping(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let [first, _] = first_two_books(&library).await;
    router.open_book(&library, first, Vec::new()).await.unwrap();

    library
        .remove_folder(linked_folder(&library).await.id)
        .await
        .unwrap();

    assert_eq!(tree.kept_trees(), (1, 0));
}

#[tokio::test]
async fn refuses_to_open_a_book_of_an_android_folder_lost_after_reading_from_it() {
    let home = ScratchFolder::new("tree-kept-lost-home");
    let cache = ScratchFolder::new("tree-kept-lost-cache");
    let tree = TreeOfFolder::new("tree-kept-lost-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let [first, next] = first_two_books(&library).await;
    router.open_book(&library, first, Vec::new()).await.unwrap();
    tree.lose_access();

    let opened = router.open_book(&library, next, Vec::new()).await;

    assert!(
        matches!(opened, Err(OpenBookError::NotConnected { id }) if id == next),
        "{opened:?}"
    );
}

#[tokio::test]
async fn serves_the_cover_of_a_book_in_an_android_folder() {
    let home = ScratchFolder::new("tree-cover-home");
    let cache = ScratchFolder::new("tree-cover-cache");
    let tree = TreeOfFolder::new("tree-cover-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let router = ResourceRouter::open(cache.path()).unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let cover = series.series.first().unwrap().cover.unwrap();
    tree.take_opened();

    let resource = router.respond(&library, &format!("/{cover}")).await;

    assert!(matches!(
        resource,
        Resource::Immutable {
            content_type: "image/jpeg",
            ..
        }
    ));
    assert_eq!(tree.take_opened().len(), 1);
}

#[tokio::test]
async fn gives_an_android_folder_its_turn_on_the_rescan_schedule() {
    let home = ScratchFolder::new("tree-schedule-home");
    let tree = TreeOfFolder::new("tree-schedule-comics");
    let clock = SteppedClock::new();
    let library = Library::open(home.path().to_path_buf(), clock.clone())
        .await
        .unwrap()
        .reading_trees_with(tree.opener());
    library.set_scheduled_rescans(true);
    library.add_folder(sample_tree()).await.unwrap();
    let folder = linked_folder(&library).await;
    library
        .rescan_due_folders(&LocalDevice, async {})
        .await
        .unwrap();
    clock.advance(RESCAN_EVERY);

    let rescans = library
        .rescan_due_folders(&LocalDevice, async {})
        .await
        .unwrap();

    assert!(rescans.iter().any(|rescan| rescan.id == folder.id));
}

#[tokio::test]
async fn names_the_tree_of_an_android_folder_so_the_picker_can_open_near_it() {
    let home = ScratchFolder::new("tree-named-home");
    let tree = TreeOfFolder::new("tree-named-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let folder = linked_folder(&library).await;

    let named = library.folder_tree(folder.id).await.unwrap();

    assert_eq!(named.as_ref().map(TreeUri::as_str), Some(COMICS_TREE));
}

#[tokio::test]
async fn names_no_tree_for_a_folder_on_the_file_system() {
    let home = ScratchFolder::new("tree-none-home");
    let comics = ScratchFolder::new("tree-none-comics");
    let library = open(home.path()).await;
    library
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();
    let folder = linked_folder(&library).await;

    assert_eq!(library.folder_tree(folder.id).await.unwrap(), None);
}

#[tokio::test]
async fn finds_the_tree_and_folder_to_show_for_a_book_in_an_android_folder() {
    let home = ScratchFolder::new("tree-show-home");
    let tree = TreeOfFolder::new("tree-show-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .next()
        .unwrap();
    let book = library
        .series_books(series.id, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books
        .into_iter()
        .next()
        .unwrap()
        .id;

    let target = library.book_in_android_tree(book).await.unwrap().unwrap();

    assert_eq!(target.tree.uri().as_str(), COMICS_TREE);
    assert!(target.folder.is_relative());
    assert_eq!(library.book_in_folder(book).await.unwrap(), None);
}

#[tokio::test]
async fn finds_the_tree_and_folder_a_series_books_left_in_an_android_folder() {
    let home = ScratchFolder::new("tree-show-emptied-home");
    let tree = TreeOfFolder::new("tree-show-emptied-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .find(|series| series.title == EMPTIED_SERIES)
        .unwrap();
    let before = in_tree(library.series_shown(series.id).await.unwrap()).unwrap();
    let series_folder = tree
        .scratch
        .path()
        .join(SAMPLE_LIBRARY_NAME)
        .join(EMPTIED_SERIES);
    for file in fs::read_dir(series_folder).unwrap() {
        fs::remove_file(file.unwrap().path()).unwrap();
    }
    rescan_linked(&library).await;

    let target = in_tree(library.series_shown(series.id).await.unwrap()).unwrap();

    assert_eq!(target, before);
}

#[tokio::test]
async fn finds_the_folder_above_a_series_folder_gone_from_an_android_folder() {
    let home = ScratchFolder::new("tree-show-removed-home");
    let tree = TreeOfFolder::new("tree-show-removed-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .find(|series| series.title == EMPTIED_SERIES)
        .unwrap();
    fs::remove_dir_all(
        tree.scratch
            .path()
            .join(SAMPLE_LIBRARY_NAME)
            .join(EMPTIED_SERIES),
    )
    .unwrap();
    rescan_linked(&library).await;

    let target = in_tree(library.series_shown(series.id).await.unwrap()).unwrap();

    assert_eq!(target.folder, PathBuf::new());
}

#[tokio::test]
async fn finds_the_tree_and_folder_to_show_for_a_series_in_an_android_folder() {
    let home = ScratchFolder::new("tree-show-series-home");
    let tree = TreeOfFolder::new("tree-show-series-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .next()
        .unwrap();
    let first_book = library
        .series_books(series.id, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books
        .into_iter()
        .next()
        .unwrap()
        .id;

    let target = in_tree(library.series_shown(series.id).await.unwrap()).unwrap();

    let book_target = library
        .book_in_android_tree(first_book)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(target.tree.uri().as_str(), COMICS_TREE);
    assert_eq!(target.folder, book_target.folder);
}

fn in_tree(shown: Option<SeriesShown>) -> Option<ShownInTree> {
    match shown {
        Some(SeriesShown::Tree(in_tree)) => Some(in_tree),
        Some(SeriesShown::Disk(_)) | None => None,
    }
}

#[tokio::test]
async fn shows_an_android_folder_at_the_top_of_its_tree() {
    let home = ScratchFolder::new("tree-show-folder-home");
    let tree = TreeOfFolder::new("tree-show-folder-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(sample_tree()).await.unwrap();
    let folder = linked_folder(&library).await;

    let shown = library.folder_shown(folder.id).await.unwrap();

    let RootLocator::AndroidTree(picked) = sample_tree() else {
        unreachable!("the sample tree is an Android tree")
    };
    assert_eq!(shown, FolderShown::Tree(picked));
}

const SECOND_CARD_TREE: &str =
    "content://com.android.externalstorage.documents/tree/6BE3-0AFC%3AMore";
const PHONE_STORAGE_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FSample%20Library";

fn phone_storage_tree() -> RootLocator {
    tree_at(PHONE_STORAGE_TREE)
}

fn tree_at(uri: &str) -> RootLocator {
    RootLocator::AndroidTree(
        AndroidTree::new(
            TreeUri::parse(uri.to_owned()).unwrap(),
            SAMPLE_LIBRARY_NAME.to_owned(),
            INTERNAL_DOCUMENTS.to_owned(),
        )
        .unwrap(),
    )
}

#[tokio::test]
async fn counts_the_series_of_an_android_folder_that_looks_empty_as_hidden() {
    let home = ScratchFolder::new("tree-looks-empty-home");
    let tree = TreeOfFolder::new("tree-looks-empty-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(phone_storage_tree()).await.unwrap();
    let listed = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .len();
    for entry in fs::read_dir(tree.scratch.path().join(SAMPLE_LIBRARY_NAME)).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            fs::remove_dir_all(path).unwrap();
        } else {
            fs::remove_file(path).unwrap();
        }
    }
    assert_eq!(rescan_linked(&library).await, RescanOutcome::FoundEmpty);

    let hidden = library.hidden_series_count().await.unwrap().unwrap();

    assert_eq!(usize::try_from(hidden).unwrap(), listed);
}

struct NoShares;

impl ShareLookup for NoShares {
    fn unreachable_share(
        &self,
        _folder: &Path,
    ) -> impl Future<Output = Option<UnreachableShare>> + Send {
        ready(None)
    }
}

async fn problems_of(library: &Library) -> Vec<FolderProblem> {
    library
        .missing_folders(&NoShares)
        .await
        .unwrap()
        .into_iter()
        .map(|missing| missing.problem)
        .collect()
}

#[tokio::test]
async fn reports_an_android_folder_that_looks_empty_as_looking_empty_not_as_lost_access() {
    let home = ScratchFolder::new("tree-looks-empty-problem-home");
    let tree = TreeOfFolder::new("tree-looks-empty-problem-comics");
    let library = open_reading(home.path(), &tree).await;
    library.add_folder(phone_storage_tree()).await.unwrap();
    for entry in fs::read_dir(tree.scratch.path().join(SAMPLE_LIBRARY_NAME)).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            fs::remove_dir_all(path).unwrap();
        } else {
            fs::remove_file(path).unwrap();
        }
    }
    assert_eq!(rescan_linked(&library).await, RescanOutcome::FoundEmpty);

    let problems = problems_of(&library).await;

    assert_eq!(problems, [FolderProblem::LooksEmpty]);
}

const HELD: TreeStanding = TreeStanding {
    is_volume_mounted: true,
    is_granted: true,
    is_there: true,
};
const DELETED: TreeStanding = TreeStanding {
    is_there: false,
    ..HELD
};
const GRANT_GONE: TreeStanding = TreeStanding {
    is_granted: false,
    ..HELD
};
const CARD_OUT: TreeStanding = TreeStanding {
    is_volume_mounted: false,
    ..HELD
};

/// Android's answer for every tree, which a test may change while the library is open.
struct StandingNow(Arc<Mutex<TreeStanding>>);

impl StandingNow {
    fn answering(library: Library, standing: TreeStanding) -> (Self, Library) {
        let now = Arc::new(Mutex::new(standing));
        let asked = Arc::clone(&now);
        let library =
            library.asking_after_trees_with(Arc::new(move |_| Some(*asked.lock().unwrap())));
        (Self(now), library)
    }

    fn becomes(&self, standing: TreeStanding) {
        *self.0.lock().unwrap() = standing;
    }
}

async fn unreachable_phone_tree(
    name: &str,
    standing: TreeStanding,
) -> (ScratchFolder, Arc<TreeOfFolder>, StandingNow, Library) {
    let home = ScratchFolder::new(&format!("{name}-home"));
    let tree = TreeOfFolder::new(&format!("{name}-comics"));
    let (now, library) = StandingNow::answering(open_reading(home.path(), &tree).await, standing);
    library.add_folder(phone_storage_tree()).await.unwrap();
    tree.lose_access();
    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);
    (home, tree, now, library)
}

#[tokio::test]
async fn still_reports_lost_access_when_the_grant_is_gone() {
    let (_home, _tree, _now, library) = unreachable_phone_tree("tree-grant-gone", GRANT_GONE).await;

    let problems = problems_of(&library).await;

    assert_eq!(problems, [FolderProblem::LostAccess]);
}

#[tokio::test]
async fn tells_of_an_android_folder_what_android_says_when_it_is_asked_not_what_the_scan_met() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-cause-changes", CARD_OUT).await;

    let while_out = problems_of(&library).await;
    now.becomes(HELD);
    let once_in = problems_of(&library).await;
    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);
    let once_looked_for = problems_of(&library).await;
    now.becomes(GRANT_GONE);
    let once_refused = problems_of(&library).await;

    assert_eq!(while_out, [FolderProblem::DriveDisconnected]);
    assert_eq!(once_in, []);
    assert_eq!(once_looked_for, [FolderProblem::Missing]);
    assert_eq!(once_refused, [FolderProblem::LostAccess]);
}

#[tokio::test]
async fn calls_nothing_missing_while_the_rescan_of_a_returned_card_is_still_reading() {
    let (_home, tree, now, library) =
        unreachable_phone_tree("tree-card-being-read", CARD_OUT).await;
    let library = Arc::new(library);
    now.becomes(HELD);
    tree.regain_access();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    let mut held = tree.hold_the_next_open();
    let rescanning = Arc::clone(&library);
    let mut scanning = tokio::spawn(async move { rescan_linked(&rescanning).await });
    timeout(GENEROUS_WAIT, held.reached(&mut scanning))
        .await
        .unwrap();

    let while_reading = problems_of(&library).await;
    held.release();
    timeout(GENEROUS_WAIT, scanning).await.unwrap().unwrap();

    assert_eq!(while_reading, []);
    assert_eq!(problems_of(&library).await, []);
}

#[tokio::test]
async fn waits_for_a_scan_of_this_run_before_calling_a_folder_missing() {
    let (home, tree, _now, library) = unreachable_phone_tree("tree-new-run", HELD).await;
    assert_eq!(problems_of(&library).await, [FolderProblem::Missing]);
    drop(library);
    let (_now, reopened) = StandingNow::answering(open_reading(home.path(), &tree).await, HELD);

    let at_launch = problems_of(&reopened).await;
    assert_eq!(rescan_linked(&reopened).await, RescanOutcome::Unreachable);

    assert_eq!(at_launch, []);
    assert_eq!(problems_of(&reopened).await, [FolderProblem::Missing]);
}

#[tokio::test]
async fn tells_of_a_deleted_folder_before_any_scan_of_this_run() {
    let (home, tree, _now, library) = unreachable_phone_tree("tree-deleted", DELETED).await;
    drop(library);
    let (now, reopened) = StandingNow::answering(open_reading(home.path(), &tree).await, DELETED);

    let at_launch = problems_of(&reopened).await;
    let waiting_at_launch = waiting(&reopened).await;
    now.becomes(HELD);

    assert_eq!(at_launch, [FolderProblem::Missing]);
    assert_eq!(waiting_at_launch, []);
    assert_eq!(problems_of(&reopened).await, []);
}

#[tokio::test]
async fn names_a_deleted_folder_as_waiting_once_it_is_put_back() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-put-back", DELETED).await;
    let linked = linked_folder(&library).await.id;
    let while_gone = waiting(&library).await;

    now.becomes(HELD);

    assert_eq!(while_gone, []);
    assert_eq!(waiting(&library).await, [linked]);
}

#[tokio::test]
async fn tells_of_a_lost_grant_and_a_card_that_is_out_before_any_scan_of_this_run() {
    let (home, tree, _now, library) = unreachable_phone_tree("tree-told-at-once", HELD).await;
    drop(library);
    let (now, reopened) =
        StandingNow::answering(open_reading(home.path(), &tree).await, GRANT_GONE);

    let refused = problems_of(&reopened).await;
    now.becomes(CARD_OUT);
    let out = problems_of(&reopened).await;

    assert_eq!(refused, [FolderProblem::LostAccess]);
    assert_eq!(out, [FolderProblem::DriveDisconnected]);
}

#[tokio::test]
async fn waits_again_for_a_folder_called_missing_whose_card_was_out_since() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-card-out-since", HELD).await;
    assert_eq!(problems_of(&library).await, [FolderProblem::Missing]);
    now.becomes(CARD_OUT);
    assert_eq!(
        problems_of(&library).await,
        [FolderProblem::DriveDisconnected]
    );

    now.becomes(HELD);

    assert_eq!(problems_of(&library).await, []);
}

async fn waiting(library: &Library) -> Vec<FolderId> {
    library.waiting_folders().await.unwrap()
}

#[tokio::test]
async fn names_a_folder_left_out_as_waiting_once_until_a_scan_has_read_it() {
    let (_home, tree, now, library) = unreachable_phone_tree("tree-named-once", CARD_OUT).await;
    let linked = linked_folder(&library).await.id;
    let while_out = waiting(&library).await;
    now.becomes(HELD);
    tree.regain_access();

    assert_eq!(problems_of(&library).await, []);
    let first_asked = waiting(&library).await;
    let asked_again = waiting(&library).await;
    rescan_linked(&library).await;

    assert_eq!(while_out, []);
    assert_eq!(first_asked, [linked]);
    assert_eq!(asked_again, []);
    assert!(linked_folder(&library).await.is_available);
    assert_eq!(waiting(&library).await, []);
}

#[tokio::test]
async fn names_a_folder_a_scan_failed_to_read_again_only_once_its_card_was_out_since() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-named-again", CARD_OUT).await;
    let linked = linked_folder(&library).await.id;
    now.becomes(HELD);
    assert_eq!(waiting(&library).await, [linked]);

    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);
    let once_looked_for = waiting(&library).await;
    now.becomes(CARD_OUT);
    let while_out = waiting(&library).await;
    now.becomes(HELD);

    assert_eq!(once_looked_for, []);
    assert_eq!(while_out, []);
    assert_eq!(waiting(&library).await, [linked]);
}

#[tokio::test]
async fn names_a_folder_again_whose_card_was_out_before_the_scan_it_was_named_for() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-out-unread", CARD_OUT).await;
    let linked = linked_folder(&library).await.id;
    now.becomes(HELD);
    assert_eq!(waiting(&library).await, [linked]);
    now.becomes(CARD_OUT);
    assert_eq!(
        problems_of(&library).await,
        [FolderProblem::DriveDisconnected]
    );

    now.becomes(HELD);

    assert_eq!(waiting(&library).await, [linked]);
}

#[tokio::test]
async fn names_no_folder_a_rescan_of_every_folder_is_reading_or_has_yet_to_read() {
    let home = ScratchFolder::new("tree-all-asked-home");
    let tree = TreeOfFolder::new("tree-all-asked-comics");
    let (now, library) = StandingNow::answering(open_reading(home.path(), &tree).await, CARD_OUT);
    let library = Arc::new(library);
    library.add_folder(phone_storage_tree()).await.unwrap();
    library.add_folder(tree_at(SECOND_CARD_TREE)).await.unwrap();
    tree.lose_access();
    library.rescan_folders().await.unwrap();
    assert_eq!(problems_of(&library).await.len(), 2);
    now.becomes(HELD);
    tree.regain_access();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    let mut held = tree.hold_the_next_open();
    let rescanning = Arc::clone(&library);
    let mut scanning = tokio::spawn(async move { rescanning.rescan_folders().await.unwrap() });
    timeout(GENEROUS_WAIT, held.reached(&mut scanning))
        .await
        .unwrap();

    let while_reading = waiting(&library).await;
    held.release();
    timeout(GENEROUS_WAIT, scanning).await.unwrap().unwrap();

    assert_eq!(while_reading, []);
    assert_eq!(problems_of(&library).await, []);
    assert_eq!(waiting(&library).await, []);
}

#[tokio::test]
async fn names_no_folder_whose_rescan_waits_for_another_to_end() {
    let home = ScratchFolder::new("tree-queued-home");
    let tree = TreeOfFolder::new("tree-queued-comics");
    let (now, library) = StandingNow::answering(open_reading(home.path(), &tree).await, CARD_OUT);
    let library = Arc::new(library);
    let first = library.add_folder(phone_storage_tree()).await.unwrap();
    let second = library.add_folder(tree_at(SECOND_CARD_TREE)).await.unwrap();
    let [first, second] = [first, second].map(|scan| scan.folder.unwrap());
    tree.lose_access();
    library.rescan_folders().await.unwrap();
    now.becomes(HELD);
    tree.regain_access();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    let mut held = tree.hold_the_next_open();
    let reading = Arc::clone(&library);
    let mut scanning = tokio::spawn(async move { reading.rescan_folder(first).await.unwrap() });
    timeout(GENEROUS_WAIT, held.reached(&mut scanning))
        .await
        .unwrap();
    let mut queued = Box::pin(library.rescan_folder(second));
    assert!(poll_fn(|cx| Poll::Ready(queued.as_mut().poll(cx).is_pending())).await);

    let while_queued = waiting(&library).await;
    drop(queued);
    let once_given_up = waiting(&library).await;
    held.release();
    timeout(GENEROUS_WAIT, scanning).await.unwrap().unwrap();

    assert_eq!(while_queued, []);
    assert_eq!(once_given_up, [second]);
}

#[tokio::test]
async fn names_no_folder_that_only_looks_empty() {
    let (_home, _tree, library) = emptied_phone_tree("tree-empty-unnamed", HELD).await;

    assert_eq!(waiting(&library).await, []);
}

#[tokio::test]
async fn tells_nothing_of_a_folder_chosen_again_while_it_is_read() {
    let (_home, tree, _now, library) = unreachable_phone_tree("tree-chosen-again", HELD).await;
    assert_eq!(problems_of(&library).await, [FolderProblem::Missing]);
    let library = Arc::new(library);
    let linked = linked_folder(&library).await.id;
    tree.regain_access();
    tree.change_every_archive(SystemTime::UNIX_EPOCH + ARCHIVES_CHANGED_AT);
    let mut held = tree.hold_the_next_open();
    let relocating = Arc::clone(&library);
    let mut choosing = tokio::spawn(async move {
        relocating
            .relocate_folder(linked, phone_storage_tree())
            .await
            .unwrap()
    });
    timeout(GENEROUS_WAIT, held.reached(&mut choosing))
        .await
        .unwrap();

    let while_reading = (problems_of(&library).await, waiting(&library).await);
    held.release();
    timeout(GENEROUS_WAIT, choosing).await.unwrap().unwrap();

    assert_eq!(while_reading, (vec![], vec![]));
    assert!(linked_folder(&library).await.is_available);
}

#[tokio::test]
async fn calls_a_folder_chosen_again_missing_once_its_rescan_failed_too() {
    let (_home, _tree, _now, library) = unreachable_phone_tree("tree-again-gone", HELD).await;
    let linked = linked_folder(&library).await.id;
    let mut changes = library.changes();
    caught_up(&mut changes).await;

    let chosen = library
        .relocate_folder(linked, phone_storage_tree())
        .await
        .unwrap();

    assert_eq!(chosen.outcome, RescanOutcome::Unreachable);
    assert!(tells_of_a_change(&mut changes).await);
    assert_eq!(problems_of(&library).await, [FolderProblem::Missing]);
    assert_eq!(waiting(&library).await, []);
}

#[tokio::test]
async fn calls_no_folder_missing_whose_card_came_in_while_the_scan_looked_for_it() {
    let home = ScratchFolder::new("tree-in-midway-home");
    let tree = TreeOfFolder::new("tree-in-midway-comics");
    let answers = Arc::new(Mutex::new(Vec::new()));
    let given = Arc::clone(&answers);
    let library = open_reading(home.path(), &tree)
        .await
        .asking_after_trees_with(Arc::new(move |_| {
            Some(given.lock().unwrap().pop().unwrap_or(HELD))
        }));
    library.add_folder(phone_storage_tree()).await.unwrap();
    tree.lose_access();
    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);
    assert_eq!(problems_of(&library).await, [FolderProblem::Missing]);
    let linked = linked_folder(&library).await.id;
    let mut changes = library.changes();
    caught_up(&mut changes).await;

    answers.lock().unwrap().push(CARD_OUT);
    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    assert!(tells_of_a_change(&mut changes).await);
    assert_eq!(problems_of(&library).await, []);
    assert_eq!(waiting(&library).await, [linked]);
}

async fn caught_up(changes: &mut LibraryChanges) {
    while timeout(LIBRARY_CHANGES_GATHERED_FOR * 2, changes.next())
        .await
        .is_ok()
    {}
}

async fn tells_of_a_change(changes: &mut LibraryChanges) -> bool {
    timeout(LIBRARY_CHANGES_GATHERED_FOR * 4, changes.next())
        .await
        .is_ok_and(|told| told.is_some())
}

#[tokio::test]
async fn tells_of_a_change_once_a_rescan_finds_another_cause_for_a_folder_still_unreachable() {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-new-cause", CARD_OUT).await;
    let mut changes = library.changes();
    caught_up(&mut changes).await;

    let mut told = Vec::new();
    for standing in [HELD, GRANT_GONE, CARD_OUT] {
        now.becomes(standing);
        assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);
        told.push(tells_of_a_change(&mut changes).await);
    }

    assert_eq!(told, [true, true, true]);
}

#[tokio::test]
async fn tells_of_a_change_once_a_folder_told_another_cause_since_is_found_as_the_scan_before_it_did()
 {
    let (_home, _tree, now, library) = unreachable_phone_tree("tree-cause-returns", HELD).await;
    let mut changes = library.changes();
    now.becomes(CARD_OUT);
    problems_of(&library).await;
    now.becomes(HELD);
    caught_up(&mut changes).await;

    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    assert!(tells_of_a_change(&mut changes).await);
}

#[tokio::test]
async fn tells_of_no_change_while_every_rescan_finds_the_same_cause() {
    let (_home, _tree, _now, library) = unreachable_phone_tree("tree-same-cause", CARD_OUT).await;
    let mut changes = library.changes();
    problems_of(&library).await;
    caught_up(&mut changes).await;

    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    assert!(!tells_of_a_change(&mut changes).await);
}

#[tokio::test]
async fn tells_of_no_change_while_a_share_from_another_provider_stays_unreachable() {
    let home = ScratchFolder::new("tree-share-stays-home");
    let tree = TreeOfFolder::new("tree-share-stays-comics");
    let first_run = open_reading(home.path(), &tree).await;
    first_run.add_folder(sample_tree()).await.unwrap();
    tree.lose_access();
    assert_eq!(rescan_linked(&first_run).await, RescanOutcome::Unreachable);
    drop(first_run);
    let library = open_reading(home.path(), &tree).await;
    let mut changes = library.changes();
    caught_up(&mut changes).await;

    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    assert!(!tells_of_a_change(&mut changes).await);
}

#[tokio::test]
async fn tells_a_series_and_a_book_of_an_android_folder_the_same_cause() {
    let home = ScratchFolder::new("tree-cause-shared-home");
    let tree = TreeOfFolder::new("tree-cause-shared-comics");
    let (_now, library) = StandingNow::answering(open_reading(home.path(), &tree).await, CARD_OUT);
    library.add_folder(phone_storage_tree()).await.unwrap();
    let series = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .remove(0);
    let book = library
        .series_books(series.id, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books
        .remove(0);
    tree.lose_access();
    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    let of_series = library
        .missing_folder_of_series(series.id, &NoShares)
        .await
        .unwrap()
        .unwrap();
    let of_book = library
        .missing_folder_of_book(book.id, &NoShares)
        .await
        .unwrap()
        .unwrap();

    assert_eq!(of_series.problem, FolderProblem::DriveDisconnected);
    assert_eq!(of_book.problem, FolderProblem::DriveDisconnected);
}

#[tokio::test]
async fn brings_an_android_folder_back_by_itself_once_its_card_is_in() {
    let (_home, tree, now, library) = unreachable_phone_tree("tree-card-back", CARD_OUT).await;
    let linked = linked_folder(&library).await;
    now.becomes(HELD);
    tree.regain_access();

    let outcome = rescan_linked(&library).await;

    assert!(
        matches!(outcome, RescanOutcome::Rescanned { .. }),
        "{outcome:?}"
    );
    assert_eq!(problems_of(&library).await, []);
    let back = linked_folder(&library).await;
    assert_eq!(back.id, linked.id);
    assert!(back.is_available);
}

async fn emptied_phone_tree(
    name: &str,
    standing: TreeStanding,
) -> (ScratchFolder, Arc<TreeOfFolder>, Library) {
    let home = ScratchFolder::new(&format!("{name}-home"));
    let tree = TreeOfFolder::new(&format!("{name}-comics"));
    let (_, library) = StandingNow::answering(open_reading(home.path(), &tree).await, standing);
    library.add_folder(phone_storage_tree()).await.unwrap();
    for entry in fs::read_dir(tree.scratch.path().join(SAMPLE_LIBRARY_NAME)).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            fs::remove_dir_all(path).unwrap();
        } else {
            fs::remove_file(path).unwrap();
        }
    }
    assert_eq!(rescan_linked(&library).await, RescanOutcome::FoundEmpty);
    (home, tree, library)
}

#[tokio::test]
async fn reads_no_folder_when_the_library_asks_which_folders_look_empty() {
    let (_home, tree, library) = emptied_phone_tree("tree-verdict-unread", GRANT_GONE).await;
    tree.lose_access();

    let problems = problems_of(&library).await;

    assert_eq!(problems, [FolderProblem::LooksEmpty]);
}

#[tokio::test]
async fn calls_a_folder_that_looked_empty_lost_once_a_rescan_finds_its_grant_gone() {
    let (_home, tree, library) = emptied_phone_tree("tree-verdict-lost", GRANT_GONE).await;
    tree.lose_access();

    assert_eq!(rescan_linked(&library).await, RescanOutcome::Unreachable);

    assert_eq!(problems_of(&library).await, [FolderProblem::LostAccess]);
}
