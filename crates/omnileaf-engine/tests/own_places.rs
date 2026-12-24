#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in scratch folders, so a failed set-up should stop the test"
)]

mod books;
mod support;
mod tree_of_folder;

use std::{fs, path::Path};

use books::{write_book, write_page};
use omnileaf_db::rusqlite::{Connection, OpenFlags};
use omnileaf_engine::{
    AndroidTree, BookId, BookReading, FolderId, FolderKind, HistoryOf, Library, LibraryFolders,
    LibraryListing, LocalDay, OwnPlaces, ProbedFormat, ReadingArrival, ResourceRouter,
    SeriesBookListing, TreeUri, UtcOffset,
};
use omnileaf_testkit::SAMPLE_LIBRARY_NAME;
use support::{FixedClock, NOW_UNIX_MS, ScratchFolder};
use tree_of_folder::TreeOfFolder;

const SERIES: &str = "Sample Series 01";
const OTHER_SERIES: &str = "Sample Series 02";
const BOOK: &str = "Sample Series 01 v01.cbz";
const SHARE: &str = "cache/panel-share/0f8f1c1e-9d5b-4a53-8f0e-0c6d6e1a2b3c";
const SHARES_SERIES: &str = "panel-share";
const FOLDERS_BESIDE_BOOKS: [&str; 2] = ["backups", "storage"];
const SAVED_PANELS: &str = "Sample Panels";
const COMICS_TREE: &str = "content://documents.test/tree/primary%3ADocuments%2FComics";
const BOOK_SEED: u64 = 1;
const SHARE_SEED: u64 = 2;
const DAY_MS: u64 = 86_400_000;

/// What Android keeps in an app's data folder, and a folder some later feature could add.
const ANDROID_DATA_FOLDERS: [&str; 11] = [
    "cache/thumbs/v1",
    "cache/pages/v1",
    "cache/backup-transfers",
    "code_cache/pictures",
    "files/pictures",
    "no_backup/pictures",
    "shared_prefs/pictures",
    "databases/pictures",
    "app_webview/Default/pictures",
    "lib/pictures",
    "added-by-a-later-feature/pictures",
];

fn beside_books(data: &Path) -> OwnPlaces {
    OwnPlaces::new(
        vec![data.join("cache")],
        FOLDERS_BESIDE_BOOKS.map(|name| data.join(name)).to_vec(),
    )
}

fn all_private(data: &Path) -> OwnPlaces {
    OwnPlaces::new(vec![data.to_path_buf()], Vec::new())
}

async fn open(data: &Path, own: OwnPlaces) -> Library {
    let folders = LibraryFolders::from(data.to_path_buf()).with_own(own);
    Library::open(folders, FixedClock).await.unwrap()
}

/// A library as the versions before this one opened it, which took every folder of pictures for a book.
async fn open_taking_everything(data: &Path) -> Library {
    open(data, OwnPlaces::default()).await
}

fn write_real_book(folder: &Path) {
    write_book(&folder.join(SERIES).join(BOOK), BOOK_SEED);
}

async fn series_of(library: &Library) -> Vec<(String, u32)> {
    library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .map(|series| (series.title, series.book_count))
        .collect()
}

fn only_the_real_book() -> Vec<(String, u32)> {
    vec![(SERIES.to_owned(), 1)]
}

async fn home(library: &Library) -> FolderId {
    library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.kind == FolderKind::Home)
        .unwrap()
        .id
}

async fn folder_names(library: &Library) -> Vec<String> {
    library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .map(|folder| folder.name)
        .collect()
}

async fn rescan_home(library: &Library) {
    library.rescan_folder(home(library).await).await.unwrap();
}

async fn only_book_of(library: &Library, title: &str) -> (BookId, BookReading) {
    let listed = library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let series = listed
        .series
        .into_iter()
        .find(|series| series.title == title)
        .unwrap();
    let books = library
        .series_books(series.id, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books;
    let book = books.first().unwrap();
    (book.id, book.reading)
}

async fn only_title_of(library: &Library, title: &str) -> String {
    let (book, _) = only_book_of(library, title).await;
    library
        .history(None, HistoryOf::Book { book })
        .await
        .unwrap()
        .entries
        .first()
        .unwrap()
        .book_title
        .clone()
}

async fn read_and_bookmark(library: &Library, title: &str) {
    let (book, _) = only_book_of(library, title).await;
    let cache = ScratchFolder::new("own-places-reading");
    let router = ResourceRouter::open(cache.path()).unwrap();
    let opened = router
        .open_book(library, book, Vec::<ProbedFormat>::new())
        .await
        .unwrap();
    library
        .reading_restored(
            opened.id,
            opened.start_page,
            UtcOffset::UTC,
            ReadingArrival::Opened,
        )
        .await
        .unwrap();
    library
        .page_shown(opened.id, 0, UtcOffset::UTC)
        .await
        .unwrap();
    library.close_book(opened.id).await.unwrap();
    library.bookmark_pages(book, vec![0], true).await.unwrap();
}

async fn titles_in_history(library: &Library) -> Vec<String> {
    library
        .history(None, HistoryOf::Everything)
        .await
        .unwrap()
        .entries
        .into_iter()
        .map(|entry| entry.series_title)
        .collect()
}

async fn books_opened_this_day(library: &Library) -> u32 {
    let today = LocalDay(i64::try_from(NOW_UNIX_MS / DAY_MS).unwrap());
    library
        .reading_week(today, today)
        .await
        .unwrap()
        .books_opened
}

/// How many rows hold what was read, table by table, so a leftover shows even where nothing lists it.
fn reading_rows(data: &Path) -> [(&'static str, u32); 5] {
    let connection = Connection::open_with_flags(
        data.join("library.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .unwrap();
    [
        "sync_register",
        "reading_session",
        "book_state",
        "book_bookmark",
        "history_hidden",
    ]
    .map(|table| {
        let count = connection
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap();
        (table, count)
    })
}

#[tokio::test]
async fn finds_only_the_books_in_a_home_folder_the_app_also_writes_in() {
    for folder in [SHARE, "cache/thumbs/v1", "cache/pages/v1/book"] {
        let data = ScratchFolder::new("own-places-beside-books");
        write_real_book(data.path());
        write_page(&data.path().join(folder), SHARE_SEED);
        let library = open(data.path(), beside_books(data.path())).await;

        rescan_home(&library).await;

        assert_eq!(series_of(&library).await, only_the_real_book(), "{folder}");
    }
}

#[tokio::test]
async fn finds_nothing_in_a_home_folder_only_the_app_can_write_in() {
    let folders = ANDROID_DATA_FOLDERS.into_iter().chain([SHARE, ""]);
    for folder in folders {
        let data = ScratchFolder::new("own-places-private-home");
        write_page(&data.path().join(folder), SHARE_SEED);
        let library = open(data.path(), all_private(data.path())).await;

        rescan_home(&library).await;

        assert_eq!(series_of(&library).await, [], "{folder}");
    }
}

#[tokio::test]
async fn finds_none_of_the_apps_own_folders_in_a_linked_folder_around_them() {
    let around = ScratchFolder::new("own-places-around");
    let data = around.path().join("app.omnileaf");
    write_real_book(around.path());
    write_page(&data.join(SHARE), SHARE_SEED);
    let home = ScratchFolder::new("own-places-around-home");
    let library = open(home.path(), beside_books(&data)).await;

    library
        .add_folder(around.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(series_of(&library).await, only_the_real_book());
}

#[cfg(unix)]
#[tokio::test]
async fn finds_none_of_the_apps_own_folders_through_a_link_to_the_folder_around_them() {
    let around = ScratchFolder::new("own-places-linked");
    let data = around.path().join("app.omnileaf");
    write_real_book(around.path());
    write_page(&data.join(SHARE), SHARE_SEED);
    let home = ScratchFolder::new("own-places-linked-home");
    let link = home.path().join("Link");
    std::os::unix::fs::symlink(around.path(), &link).unwrap();
    let library = open(&home.path().join("Data"), beside_books(&data)).await;

    library.add_folder(link).await.unwrap();

    assert_eq!(series_of(&library).await, only_the_real_book());
}

#[tokio::test]
async fn finds_a_folder_of_the_readers_that_only_shares_a_name_with_one_of_the_apps() {
    let data = ScratchFolder::new("own-places-same-name");
    for name in [
        "Backups",
        "Sample Series 03/backups",
        "Sample Series 04/cache",
    ] {
        write_page(&data.path().join(name), SHARE_SEED + name.len() as u64);
    }
    let library = open(data.path(), beside_books(data.path())).await;

    rescan_home(&library).await;

    let found: u32 = series_of(&library)
        .await
        .iter()
        .map(|(_, books)| books)
        .sum();
    assert_eq!(found, 3);
}

#[tokio::test]
async fn forgets_a_shared_panel_an_earlier_version_listed_with_all_that_was_read_of_it() {
    let data = ScratchFolder::new("own-places-heal");
    write_real_book(data.path());
    write_page(&data.path().join(SHARE), SHARE_SEED);
    let before = open_taking_everything(data.path()).await;
    rescan_home(&before).await;
    read_and_bookmark(&before, SERIES).await;
    let kept_of_the_real_book = reading_rows(data.path());
    read_and_bookmark(&before, SHARES_SERIES).await;
    let (book, reading) = only_book_of(&before, SERIES).await;
    let (share, _) = only_book_of(&before, SHARES_SERIES).await;
    assert_eq!(series_of(&before).await.len(), 2);
    assert_eq!(books_opened_this_day(&before).await, 2);
    drop(before);

    let library = open(data.path(), beside_books(data.path())).await;

    assert_eq!(series_of(&library).await, only_the_real_book());
    assert_eq!(
        library
            .series_count(LibraryListing::default().filter)
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        library
            .folder_book_count(home(&library).await)
            .await
            .unwrap(),
        1
    );
    assert_eq!(titles_in_history(&library).await, [SERIES]);
    assert_eq!(books_opened_this_day(&library).await, 1);
    assert_eq!(library.book_read_time(share).await.unwrap(), 0);
    assert_eq!(reading_rows(data.path()), kept_of_the_real_book);
    assert_eq!(only_book_of(&library, SERIES).await, (book, reading));
    assert_eq!(
        library
            .clear_bookmarks(vec![share, book])
            .await
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn keeps_what_was_read_of_a_picture_the_reader_also_keeps_in_a_folder_of_theirs() {
    let data = ScratchFolder::new("own-places-copy");
    let comics = ScratchFolder::new("own-places-copy-comics");
    write_page(
        &comics.path().join(OTHER_SERIES).join("Chapter 01"),
        SHARE_SEED,
    );
    write_page(&data.path().join(SHARE), SHARE_SEED);
    let before = open_taking_everything(data.path()).await;
    before
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();
    rescan_home(&before).await;
    let title = series_of(&before).await.first().unwrap().0.clone();
    read_and_bookmark(&before, &title).await;
    let kept = only_book_of(&before, &title).await;
    drop(before);

    let library = open(data.path(), all_private(data.path())).await;

    let title = series_of(&library).await.first().unwrap().0.clone();
    assert_eq!(series_of(&library).await.len(), 1);
    assert_eq!(only_book_of(&library, &title).await, kept);
    assert_eq!(titles_in_history(&library).await.len(), 1);
}

#[tokio::test]
async fn finds_the_books_the_reader_put_in_a_folder_the_app_keeps_beside_them() {
    for name in FOLDERS_BESIDE_BOOKS {
        let data = ScratchFolder::new("own-places-readers-own");
        write_book(&data.path().join(name).join(SERIES).join(BOOK), BOOK_SEED);
        let before = open_taking_everything(data.path()).await;
        rescan_home(&before).await;
        read_and_bookmark(&before, SERIES).await;
        let read = only_book_of(&before, SERIES).await;
        drop(before);

        let library = open(data.path(), beside_books(data.path())).await;

        assert_eq!(only_book_of(&library, SERIES).await, read, "{name}");
        rescan_home(&library).await;
        assert_eq!(only_book_of(&library, SERIES).await, read, "{name}");
    }
}

/// The panel is read from the app's cache before the reader's own copies of it are, so the library files it under the share.
async fn list_a_saved_panel_under_its_share(data: &Path, copies: &[&Path]) {
    write_page(&data.join(SHARE), SHARE_SEED);
    let before = open_taking_everything(data).await;
    rescan_home(&before).await;
    for copy in copies {
        write_page(&copy.join(SAVED_PANELS).join("Page 01"), SHARE_SEED);
        before.add_folder(copy.to_path_buf()).await.unwrap();
    }
    read_and_bookmark(&before, SHARES_SERIES).await;
    assert_eq!(series_of(&before).await, [(SHARES_SERIES.to_owned(), 1)]);
}

async fn rescan_every_folder(library: &Library) {
    library.rescan_folders().await.unwrap();
}

async fn assert_filed_from_its_own_folder(library: &Library) {
    let saved = [(SAVED_PANELS.to_owned(), 1)];
    assert_eq!(series_of(library).await, saved);
    rescan_every_folder(library).await;
    assert_eq!(series_of(library).await, saved);
    assert_eq!(titles_in_history(library).await, [SAVED_PANELS]);
}

#[tokio::test]
async fn files_a_panel_the_reader_saved_under_its_own_folder_once_the_share_is_forgotten() {
    let data = ScratchFolder::new("own-places-saved");
    let comics = ScratchFolder::new("own-places-saved-comics");
    list_a_saved_panel_under_its_share(data.path(), &[comics.path()]).await;

    let library = open(data.path(), all_private(data.path())).await;

    assert_filed_from_its_own_folder(&library).await;
    assert_eq!(only_title_of(&library, SAVED_PANELS).await, "Page 01");
}

#[tokio::test]
async fn files_a_saved_panel_under_its_own_folder_when_the_share_went_before() {
    let data = ScratchFolder::new("own-places-share-gone");
    let comics = ScratchFolder::new("own-places-share-gone-comics");
    list_a_saved_panel_under_its_share(data.path(), &[comics.path()]).await;
    fs::remove_dir_all(data.path().join(SHARE)).unwrap();
    let before = open_taking_everything(data.path()).await;
    rescan_home(&before).await;
    assert_eq!(series_of(&before).await, [(SHARES_SERIES.to_owned(), 1)]);
    drop(before);

    let library = open(data.path(), all_private(data.path())).await;

    assert_filed_from_its_own_folder(&library).await;
    assert_eq!(only_title_of(&library, SAVED_PANELS).await, "Page 01");
}

#[tokio::test]
async fn files_a_panel_the_reader_saved_twice_under_a_folder_of_theirs() {
    let data = ScratchFolder::new("own-places-saved-twice");
    let comics = ScratchFolder::new("own-places-saved-twice-comics");
    let manga = ScratchFolder::new("own-places-saved-twice-manga");
    list_a_saved_panel_under_its_share(data.path(), &[comics.path(), manga.path()]).await;

    let library = open(data.path(), all_private(data.path())).await;

    assert_filed_from_its_own_folder(&library).await;
}

#[tokio::test]
async fn lets_go_of_the_apps_storage_kept_as_a_folder_when_the_home_folder_moved_away() {
    let data = ScratchFolder::new("own-places-home-moved");
    write_page(&data.path().join(SHARE), SHARE_SEED);
    let trees = TreeOfFolder::new("own-places-home-moved-comics");
    let before = open_taking_everything(data.path())
        .await
        .reading_trees_with(trees.opener());
    rescan_home(&before).await;
    move_home_to_a_tree(&before).await;
    assert_eq!(folder_names(&before).await.len(), 2);
    drop(before);

    let library = open(data.path(), all_private(data.path())).await;

    assert_eq!(folder_names(&library).await, [SAMPLE_LIBRARY_NAME]);
    assert_eq!(series_of(&library).await, []);
}

async fn move_home_to_a_tree(library: &Library) {
    let tree = AndroidTree::new(
        TreeUri::parse(COMICS_TREE.to_owned()).unwrap(),
        SAMPLE_LIBRARY_NAME.to_owned(),
        "Internal storage › Documents".to_owned(),
    )
    .unwrap();
    library.move_home_to_tree(tree).await.unwrap();
}

#[tokio::test]
async fn keeps_every_book_and_what_was_read_when_nothing_of_the_apps_is_listed() {
    let data = ScratchFolder::new("own-places-untouched");
    write_real_book(data.path());
    write_book(&data.path().join("Loose.cbz"), SHARE_SEED);
    let before = open_taking_everything(data.path()).await;
    rescan_home(&before).await;
    read_and_bookmark(&before, SERIES).await;
    let (series, read) = (
        series_of(&before).await,
        only_book_of(&before, SERIES).await,
    );
    drop(before);

    let library = open(data.path(), beside_books(data.path())).await;
    assert_eq!(series_of(&library).await, series);
    rescan_home(&library).await;

    assert_eq!(series_of(&library).await, series);
    assert_eq!(only_book_of(&library, SERIES).await, read);
    assert_eq!(titles_in_history(&library).await, [SERIES]);
}
