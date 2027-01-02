#![expect(
    clippy::unwrap_used,
    reason = "each test renames its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

mod books;
mod support;

use std::{
    fs,
    future::ready,
    io,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    time::{Duration, SystemTime},
};

use books::{write_book, write_book_with, write_page};
use omnileaf_db::{
    Config, Database,
    store::{Store, Writer},
};
use omnileaf_engine::{
    AndroidTree, BookId, BookReading, DetailEdits, Disposal, DisposalFailure, FileDisposal,
    FileFate, FolderId, FolderKind, LabelChanges, Library, LibraryListing, OpenBookError,
    RemovalTarget, RescanOutcome, Resource, ResourceRouter, RootLocator, SeriesBookListing,
    SeriesId, TreeUri,
};
use omnileaf_formats::{Details, Entry, FileVersion, LocalStorage, Storage, StoredFile};
use support::{FixedClock, ScratchFolder};
use tokio::sync::Notify;

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
const SERIES_02_RENAMED: &str = "Sample Series 02 Renamed";
const FOLDER: &str = "Comics";
const FOLDER_RENAMED: &str = "Comics Renamed";
const FOLDER_RENAMED_AGAIN: &str = "Comics Renamed Again";
const BOOKS_CHANGED_AT: Duration = Duration::from_secs(1_900_000_000);
const CATEGORY: &str = "Favourites";
const TAG: &str = "lantern";
const SUMMARY: &str = "An edited summary.";
const PAGE_READ_TO: u32 = 2;
const PAGE_BOOKMARKED: u32 = 1;
const DATABASE_FILE: &str = "library.sqlite";
const DOCUMENTS_TREES: &str = "content://documents.test/tree/primary%3ADocuments%2F";
const INTERNAL_DOCUMENTS: &str = "Internal storage › Documents";
const OTHER_DOCUMENTS: &str = "Other Documents";

#[derive(Clone, Copy, Debug)]
enum Kind {
    Disk,
    AndroidTree,
}

/// A documents provider names a tree by its folder's document id, so a renamed folder has a new tree and Android takes back the grant for the old one.
#[derive(Debug)]
struct GrantedTree {
    documents: PathBuf,
    name: String,
    pause: Option<Arc<PausedRead>>,
}

#[derive(Debug)]
struct PausedRead {
    file: &'static str,
    open_number: usize,
    opened_count: AtomicUsize,
    opened: Notify,
    release: Mutex<mpsc::Receiver<()>>,
}

impl PausedRead {
    fn on_open(file: &'static str, open_number: usize) -> (Arc<Self>, mpsc::Sender<()>) {
        let (release, waiting) = mpsc::channel();
        let pause = Arc::new(Self {
            file,
            open_number,
            opened_count: AtomicUsize::new(0),
            opened: Notify::new(),
            release: Mutex::new(waiting),
        });
        (pause, release)
    }
}

impl GrantedTree {
    fn on_device(&self, path: &Path) -> io::Result<PathBuf> {
        let folder = self.documents.join(&self.name);
        if !folder.is_dir() {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let inside = path
            .strip_prefix(&self.name)
            .map_err(|_| io::Error::from(io::ErrorKind::NotFound))?;
        Ok(folder.join(inside))
    }
}

impl Storage for GrantedTree {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        if folder.ends_with("Ｓample Series 02")
            && self.documents.join(".unreadable-alias").exists()
        {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        LocalStorage.entries(&self.on_device(folder)?)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(&self.on_device(path)?)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        LocalStorage.file_version(&self.on_device(path)?)
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        if file.ends_with("Other copy/v01.cbz") && self.documents.join(".transient-error").exists()
        {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if let Some(pause) = &self.pause
            && file.ends_with(pause.file)
            && pause
                .opened_count
                .fetch_add(1, Ordering::Relaxed)
                .saturating_add(1)
                == pause.open_number
        {
            pause.opened.notify_one();
            let _released = pause.release.lock().unwrap().recv();
        }
        LocalStorage.open(&self.on_device(file)?)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct KeptBook {
    id: BookId,
    reading: BookReading,
    is_bookmarked: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct KeptSeries {
    title: String,
    id: SeriesId,
    categories: Vec<String>,
    tags: Vec<String>,
    edited_summary: Option<String>,
    books: Vec<KeptBook>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Kept {
    series: Vec<KeptSeries>,
    hidden_series: Option<u32>,
}

struct Shelf {
    kind: Kind,
    library: Library,
    home: ScratchFolder,
    documents: ScratchFolder,
    linked: FolderId,
}

impl Shelf {
    async fn new(name: &str, kind: Kind) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let documents = ScratchFolder::new(&format!("{name}-documents"));
        let comics = documents.path().join(FOLDER);
        write_book(&comics.join(SERIES_01).join("v01.cbz"), 1);
        write_book(&comics.join(SERIES_01).join("v02.cbz"), 2);
        write_book(&comics.join(SERIES_02).join("v01.cbz"), 3);
        let library = Self::open_library(&home, &documents).await;
        let linked = add_folder(&library, locator(kind, documents.path(), FOLDER)).await;
        let shelf = Self {
            kind,
            library,
            home,
            documents,
            linked,
        };
        shelf.personalise().await;
        shelf
    }

    async fn open_library(home: &ScratchFolder, documents: &ScratchFolder) -> Library {
        Self::open_pausing(home, documents, None).await
    }

    async fn open_pausing(
        home: &ScratchFolder,
        documents: &ScratchFolder,
        pause: Option<Arc<PausedRead>>,
    ) -> Library {
        let opened = documents.path().to_path_buf();
        Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree: &AndroidTree| {
                Arc::new(GrantedTree {
                    documents: if tree.place() == OTHER_DOCUMENTS {
                        opened.join(OTHER_DOCUMENTS)
                    } else {
                        opened.clone()
                    },
                    name: tree.name().to_owned(),
                    pause: pause.clone(),
                }) as Arc<dyn Storage>
            }))
    }

    async fn reopen(self) -> Self {
        drop(self.library);
        Self {
            library: Self::open_library(&self.home, &self.documents).await,
            ..self
        }
    }

    fn comics(&self) -> PathBuf {
        self.documents.path().join(FOLDER)
    }

    fn locator(&self, name: &str) -> RootLocator {
        locator(self.kind, self.documents.path(), name)
    }

    async fn add(&self, name: &str) -> FolderId {
        add_folder(&self.library, self.locator(name)).await
    }

    async fn rename_away(&self, from: &str, to: &str, folder: FolderId) {
        fs::rename(
            self.documents.path().join(from),
            self.documents.path().join(to),
        )
        .unwrap();
        assert_eq!(self.rescan(folder).await, RescanOutcome::Unreachable);
    }

    fn change_every_book(&self, folder: &str) {
        for series in fs::read_dir(self.documents.path().join(folder)).unwrap() {
            for book in fs::read_dir(series.unwrap().path()).unwrap() {
                fs::File::options()
                    .write(true)
                    .open(book.unwrap().path())
                    .unwrap()
                    .set_modified(SystemTime::UNIX_EPOCH + BOOKS_CHANGED_AT)
                    .unwrap();
            }
        }
    }

    async fn rescan(&self, folder: FolderId) -> RescanOutcome {
        self.library.rescan_folder(folder).await.unwrap().outcome
    }

    async fn series_id(&self, title: &str) -> SeriesId {
        let page = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        page.series
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
            .id
    }

    async fn first_book(&self, series: SeriesId) -> BookId {
        self.library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books
            .first()
            .unwrap()
            .id
    }

    async fn personalise(&self) {
        let first = self.series_id(SERIES_01).await;
        let second = self.series_id(SERIES_02).await;
        self.library
            .label_series(
                vec![first, second],
                LabelChanges {
                    categories_created: vec![CATEGORY.to_owned()],
                    tags_added: vec![TAG.to_owned()],
                    ..LabelChanges::default()
                },
            )
            .await
            .unwrap();
        for series in [first, second] {
            self.library
                .edit_series_details(
                    series,
                    DetailEdits {
                        title: None,
                        people: None,
                        tags: None,
                        summary: Some(SUMMARY.to_owned()),
                        is_marked_adult: false,
                    },
                )
                .await
                .unwrap();
        }
        let read = self.first_book(first).await;
        self.write(move |writer| writer.set_position(stored(read), PAGE_READ_TO))
            .await;
        let bookmarked = self.first_book(second).await;
        self.library
            .bookmark_pages(bookmarked, vec![PAGE_BOOKMARKED], true)
            .await
            .unwrap();
    }

    async fn write(
        &self,
        change: impl FnOnce(&mut Writer<'_>) -> Result<(), omnileaf_db::Error> + Send + 'static,
    ) {
        let home = self.home.path();
        let config = Config {
            path: home.join(DATABASE_FILE),
            backup_dir: home.join("backups"),
            mmap_size_bytes: 0,
        };
        Store::new(Database::open(&config).unwrap(), FixedClock)
            .write(change)
            .await
            .unwrap();
    }

    async fn kept(&self) -> Kept {
        let page = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let mut series = Vec::new();
        for listed in page.series {
            let labels = self.library.series_labels(vec![listed.id]).await.unwrap();
            let details = self.library.series_details(listed.id).await.unwrap();
            let books = self
                .library
                .series_books(listed.id, SeriesBookListing::default(), None)
                .await
                .unwrap()
                .books;
            series.push(KeptSeries {
                title: listed.title,
                id: listed.id,
                categories: labels
                    .categories
                    .into_iter()
                    .filter(|held| held.holding > 0)
                    .map(|held| held.category.name)
                    .collect(),
                tags: labels
                    .tags
                    .into_iter()
                    .filter(|held| held.holding > 0)
                    .map(|held| held.tag)
                    .collect(),
                edited_summary: details.summary.edited,
                books: books
                    .into_iter()
                    .map(|book| KeptBook {
                        id: book.id,
                        reading: book.reading,
                        is_bookmarked: book.is_bookmarked,
                    })
                    .collect(),
            });
        }
        series.sort_by(|one, other| one.title.cmp(&other.title));
        Kept {
            series,
            hidden_series: self.library.hidden_series_count().await.unwrap(),
        }
    }
}

fn locator(kind: Kind, documents: &Path, name: &str) -> RootLocator {
    match kind {
        Kind::Disk => RootLocator::Path(documents.join(name)),
        Kind::AndroidTree => RootLocator::AndroidTree(
            AndroidTree::new(
                TreeUri::parse(format!("{DOCUMENTS_TREES}{}", name.replace(' ', "%20"))).unwrap(),
                name.to_owned(),
                INTERNAL_DOCUMENTS.to_owned(),
            )
            .unwrap(),
        ),
    }
}

fn replacement_tree() -> RootLocator {
    RootLocator::AndroidTree(
        AndroidTree::new(
            TreeUri::parse(format!("{DOCUMENTS_TREES}Other%20Documents%2F{FOLDER}")).unwrap(),
            FOLDER.to_owned(),
            OTHER_DOCUMENTS.to_owned(),
        )
        .unwrap(),
    )
}

async fn add_folder(library: &Library, folder: RootLocator) -> FolderId {
    let scan = library.add_folder(folder).await.unwrap();
    let folders = library.folders(None).await.unwrap().folders;
    folders
        .into_iter()
        .rfind(|folder| folder.kind == FolderKind::Linked && folder.name == scan.name)
        .unwrap()
        .id
}

fn stored(book: BookId) -> omnileaf_sync_proto::BookId {
    book.to_string().parse().unwrap()
}

fn assert_personalised(kept: &Kept) {
    let titles: Vec<&str> = kept
        .series
        .iter()
        .map(|series| series.title.as_str())
        .collect();
    assert_eq!(titles, [SERIES_01, SERIES_02]);
    for series in &kept.series {
        assert_eq!(
            (
                series.categories.as_slice(),
                series.tags.as_slice(),
                series.edited_summary.as_deref()
            ),
            (
                [CATEGORY.to_owned()].as_slice(),
                [TAG.to_owned()].as_slice(),
                Some(SUMMARY)
            )
        );
    }
    let marked: Vec<(&str, bool, bool)> = kept
        .series
        .iter()
        .map(|series| {
            (
                series.title.as_str(),
                series
                    .books
                    .iter()
                    .any(|book| matches!(book.reading, BookReading::Started { .. })),
                series.books.iter().any(|book| book.is_bookmarked),
            )
        })
        .collect();
    assert_eq!(marked, [(SERIES_01, true, false), (SERIES_02, false, true)]);
}

async fn personalised(name: &str, kind: Kind) -> (Shelf, Kept) {
    let shelf = Shelf::new(name, kind).await;
    let before = shelf.kept().await;
    assert_personalised(&before);
    (shelf, before)
}

async fn keeps_everything_of_a_renamed_folder_chosen_again(name: &str, kind: Kind) {
    let (shelf, before) = personalised(name, kind).await;
    shelf
        .rename_away(FOLDER, FOLDER_RENAMED, shelf.linked)
        .await;

    shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();

    assert_eq!(shelf.kept().await, before);
}

async fn keeps_everything_of_a_folder_chosen_again_once_its_books_are_read_again(
    name: &str,
    kind: Kind,
) {
    let (shelf, before) = personalised(name, kind).await;
    shelf
        .rename_away(FOLDER, FOLDER_RENAMED, shelf.linked)
        .await;
    shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();
    shelf.change_every_book(FOLDER_RENAMED);

    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.kept().await, before);
}

async fn keeps_everything_of_a_renamed_folder_added_again_while_listed_missing(
    name: &str,
    kind: Kind,
) {
    let (shelf, before) = personalised(name, kind).await;
    shelf
        .rename_away(FOLDER, FOLDER_RENAMED, shelf.linked)
        .await;

    let added = shelf.add(FOLDER_RENAMED).await;
    let after_adding = shelf.kept().await;
    shelf.rescan(added).await;

    assert_eq!((after_adding, shelf.kept().await), (before.clone(), before));
}

async fn keeps_everything_of_a_folder_added_again_then_renamed_and_chosen_again(
    name: &str,
    kind: Kind,
) {
    let (shelf, before) = personalised(name, kind).await;
    shelf
        .rename_away(FOLDER, FOLDER_RENAMED, shelf.linked)
        .await;
    let added = shelf.add(FOLDER_RENAMED).await;
    shelf
        .rename_away(FOLDER_RENAMED, FOLDER_RENAMED_AGAIN, added)
        .await;

    shelf
        .library
        .relocate_folder(added, shelf.locator(FOLDER_RENAMED_AGAIN))
        .await
        .unwrap();

    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn keeps_everything_of_a_renamed_folder_on_disk_chosen_again() {
    keeps_everything_of_a_renamed_folder_chosen_again("chosen-again-disk", Kind::Disk).await;
}

#[tokio::test]
async fn keeps_everything_of_a_renamed_android_folder_chosen_again() {
    keeps_everything_of_a_renamed_folder_chosen_again("chosen-again-tree", Kind::AndroidTree).await;
}

#[tokio::test]
async fn keeps_everything_of_a_folder_on_disk_chosen_again_once_its_books_are_read_again() {
    keeps_everything_of_a_folder_chosen_again_once_its_books_are_read_again(
        "chosen-again-read-disk",
        Kind::Disk,
    )
    .await;
}

#[tokio::test]
async fn keeps_everything_of_an_android_folder_chosen_again_once_its_books_are_read_again() {
    keeps_everything_of_a_folder_chosen_again_once_its_books_are_read_again(
        "chosen-again-read-tree",
        Kind::AndroidTree,
    )
    .await;
}

#[tokio::test]
async fn keeps_everything_of_a_renamed_folder_on_disk_added_again_while_listed_missing() {
    keeps_everything_of_a_renamed_folder_added_again_while_listed_missing(
        "added-again-disk",
        Kind::Disk,
    )
    .await;
}

#[tokio::test]
async fn keeps_everything_of_a_renamed_android_folder_added_again_while_listed_missing() {
    keeps_everything_of_a_renamed_folder_added_again_while_listed_missing(
        "added-again-tree",
        Kind::AndroidTree,
    )
    .await;
}

#[tokio::test]
async fn keeps_everything_of_a_folder_on_disk_added_again_then_renamed_and_chosen_again() {
    keeps_everything_of_a_folder_added_again_then_renamed_and_chosen_again(
        "added-then-chosen-disk",
        Kind::Disk,
    )
    .await;
}

#[tokio::test]
async fn keeps_everything_of_an_android_folder_added_again_then_renamed_and_chosen_again() {
    keeps_everything_of_a_folder_added_again_then_renamed_and_chosen_again(
        "added-then-chosen-tree",
        Kind::AndroidTree,
    )
    .await;
}

async fn keeps_the_series_when_its_folder_is_renamed(name: &str, kind: Kind) {
    let shelf = Shelf::new(name, kind).await;
    let comics = shelf.comics();
    add_volumes_to_second_series(&shelf).await;
    let reading = shelf.first_book(shelf.series_id(SERIES_02).await).await;
    shelf
        .write(move |writer| writer.set_position(stored(reading), PAGE_READ_TO))
        .await;
    let mut expected = shelf.kept().await;
    let renamed = expected.series.get_mut(1).unwrap();
    let series = renamed.id;
    assert_eq!(renamed.books.len(), 35);
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    SERIES_02_RENAMED.clone_into(&mut renamed.title);

    assert!(matches!(
        shelf.rescan(shelf.linked).await,
        RescanOutcome::Rescanned(changes) if changes.moved == Some(35)
    ));
    assert_eq!(shelf.kept().await, expected);
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.kept().await, expected);

    let shelf = shelf.reopen().await;
    shelf.change_every_book(FOLDER);
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.kept().await, expected);
    let cache = ScratchFolder::new(&format!("{name}-reader"));
    let opened = ResourceRouter::open(cache.path())
        .unwrap()
        .open_book(&shelf.library, reading, Vec::new())
        .await
        .unwrap();
    assert_eq!(opened.series, series);
}

async fn add_volumes_to_second_series(shelf: &Shelf) {
    let comics = shelf.comics();
    for volume in 2..=35 {
        write_book(
            &comics.join(SERIES_02).join(format!("v{volume:02}.cbz")),
            volume + 3,
        );
    }
    shelf.rescan(shelf.linked).await;
}

#[tokio::test]
async fn keeps_the_series_when_its_folder_on_disk_is_renamed() {
    keeps_the_series_when_its_folder_is_renamed("series-renamed-disk", Kind::Disk).await;
}

#[tokio::test]
async fn keeps_the_series_when_its_android_folder_is_renamed() {
    keeps_the_series_when_its_folder_is_renamed("series-renamed-tree", Kind::AndroidTree).await;
}

#[tokio::test]
async fn retries_a_rename_after_an_interruption_in_the_second_batch() {
    let mut shelf = Shelf::new("series-rename-interrupted", Kind::AndroidTree).await;
    add_volumes_to_second_series(&shelf).await;
    let mut expected = shelf.kept().await;
    let comics = shelf.comics();
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    let (release, waiting) = mpsc::channel();
    let pause = Arc::new(PausedRead {
        file: "v35.cbz",
        open_number: 1,
        opened_count: AtomicUsize::new(0),
        opened: Notify::new(),
        release: Mutex::new(waiting),
    });
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
    tokio::select! {
        () = pause.opened.notified() => {},
        finished = shelf.rescan(shelf.linked) => panic!("rescan finished before the pause: {finished:?}"),
        () = tokio::time::sleep(omnileaf_testkit::GENEROUS_WAIT) => panic!("rescan did not reach the pause"),
    }
    drop(release);
    assert_eq!(shelf.kept().await, expected);

    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;
    SERIES_02_RENAMED.clone_into(&mut expected.series.get_mut(1).unwrap().title);
    assert_eq!(shelf.kept().await, expected);
}

#[tokio::test]
async fn records_unrelated_books_while_a_possible_series_rename_waits_for_its_last_batch() {
    let mut shelf = Shelf::new("series-rename-with-unrelated-batch", Kind::AndroidTree).await;
    add_volumes_to_second_series(&shelf).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    let unrelated = "A New Sample Series";
    write_book(&comics.join(unrelated).join("v01.cbz"), 60);
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    let (release, waiting) = mpsc::channel();
    let pause = Arc::new(PausedRead {
        file: "v35.cbz",
        open_number: 1,
        opened_count: AtomicUsize::new(0),
        opened: Notify::new(),
        release: Mutex::new(waiting),
    });
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
    tokio::select! {
        paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => paused.unwrap(),
        finished = shelf.rescan(shelf.linked) => panic!("rescan finished before the pause: {finished:?}"),
    }

    let current = shelf.kept().await;
    assert!(
        current
            .series
            .iter()
            .any(|series| series.title == unrelated && series.books.len() == 1)
    );
    assert_eq!(shelf.series_id(SERIES_02).await, original);
    drop(release);
}

#[tokio::test]
async fn a_recreated_old_folder_gets_its_own_unlabelled_series_on_each_reuse() {
    let shelf = Shelf::new("series-recreated", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&comics.join(SERIES_02).join("v01.cbz"), 10);
    shelf.rescan(shelf.linked).await;
    let second = shelf.series_id(SERIES_02).await;
    assert_ne!(second, original);

    let second_name = "Sample Series 02 Moved Again";
    fs::rename(comics.join(SERIES_02), comics.join(second_name)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&comics.join(SERIES_02).join("v01.cbz"), 11);
    shelf.rescan(shelf.linked).await;
    let third = shelf.series_id(SERIES_02).await;
    assert_ne!(third, original);
    assert_ne!(third, second);
    assert_eq!(shelf.series_id(second_name).await, second);

    let before = shelf.kept().await;
    let renamed = before
        .series
        .iter()
        .find(|series| series.id == original)
        .unwrap();
    assert_eq!(renamed.title, SERIES_02_RENAMED);
    assert_eq!(renamed.tags, [TAG]);
    assert_eq!(renamed.categories, [CATEGORY]);
    assert_eq!(renamed.edited_summary.as_deref(), Some(SUMMARY));
    for series in before
        .series
        .iter()
        .filter(|series| [second, third].contains(&series.id))
    {
        assert_is_unlabelled(series);
    }
    let shelf = shelf.reopen().await;
    shelf.change_every_book(FOLDER);
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn numbers_the_ids_of_the_series_recreated_in_a_folder_whose_own_id_moved_away() {
    let shelf = Shelf::new("series-recreated-ids", Kind::Disk).await;
    let series_02 = shelf.comics().join(SERIES_02);
    let mut ids = vec![shelf.series_id(SERIES_02).await.to_string()];

    for seed in 10..=20 {
        let moved_to = format!("{SERIES_02} Moved {seed}");
        fs::rename(&series_02, shelf.comics().join(moved_to)).unwrap();
        shelf.rescan(shelf.linked).await;
        write_book(&series_02.join("v01.cbz"), seed);
        shelf.rescan(shelf.linked).await;
        ids.push(shelf.series_id(SERIES_02).await.to_string());
    }

    assert_eq!(
        [0, 1, 2, 11].map(|times_recreated| ids[times_recreated].as_str()),
        [
            "a628e688-6224-87e6-8325-ec35e2974987",
            "674ba817-4622-8465-98a9-6cd722505769",
            "d5a174b3-a833-8473-a16d-80621f831d5f",
            "4a77166d-c006-86aa-84c1-fdaa57f4f3dd"
        ]
    );
}

#[tokio::test]
async fn reusing_the_old_name_after_a_rename_with_the_same_normalized_key_keeps_labels_separate() {
    let shelf = Shelf::new("series-rename-same-key", Kind::Disk).await;
    let comics = shelf.comics();
    let neighbour = shelf.series_id(SERIES_01).await;
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join("Ｓample Series 02")).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&comics.join(SERIES_02).join("v01.cbz"), 10);
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 3);
    let recreated = current
        .series
        .iter()
        .find(|series| series.id != original && series.id != neighbour)
        .unwrap();
    assert_ne!(recreated.id, original);
    assert_is_unlabelled(recreated);
    let retained = current
        .series
        .iter()
        .find(|series| series.id == original)
        .unwrap();
    assert_eq!(retained.tags, [TAG]);
    assert_eq!(retained.categories, [CATEGORY]);
    assert_eq!(retained.edited_summary.as_deref(), Some(SUMMARY));
}

async fn recreate_with_first_volume(volume: u64) -> SeriesId {
    let shelf = Shelf::new("series-recreated-in-different-order", Kind::Disk).await;
    let comics = shelf.comics();
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(
        &comics.join(SERIES_02).join(format!("v{volume:02}.cbz")),
        volume + 20,
    );
    shelf.rescan(shelf.linked).await;
    let other = 3 - volume;
    write_book(
        &comics.join(SERIES_02).join(format!("v{other:02}.cbz")),
        other + 20,
    );
    shelf.rescan(shelf.linked).await;
    shelf.series_id(SERIES_02).await
}

#[tokio::test]
async fn replacing_a_renamed_folder_derives_the_same_id_regardless_of_which_volume_arrives_first() {
    assert_eq!(
        recreate_with_first_volume(1).await,
        recreate_with_first_volume(2).await
    );
}

#[tokio::test]
async fn a_split_does_not_give_either_destination_the_old_series_identity() {
    let shelf = Shelf::new("series-split", Kind::AndroidTree).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_01).await;
    let another = comics.join("Another Series");
    fs::create_dir(&another).unwrap();
    fs::rename(
        comics.join(SERIES_01).join("v01.cbz"),
        another.join("v01.cbz"),
    )
    .unwrap();
    fs::rename(comics.join(SERIES_01), comics.join("Split Series")).unwrap();
    shelf.rescan(shelf.linked).await;

    for series in shelf
        .kept()
        .await
        .series
        .iter()
        .filter(|series| series.title != SERIES_02)
    {
        assert_ne!(series.id, original);
        assert_is_unlabelled(series);
    }
    assert_eq!(shelf.kept().await.series.len(), 3);
}

#[tokio::test]
async fn moving_all_books_out_of_a_folder_that_still_exists_keeps_the_destination_separate() {
    let shelf = Shelf::new("series-folder-remains", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    fs::create_dir(comics.join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let renamed = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02_RENAMED)
        .unwrap();
    assert_ne!(renamed.id, original);
    assert_is_unlabelled(renamed);
}

#[tokio::test]
async fn two_discovered_copies_of_the_same_series_do_not_take_its_identity() {
    let shelf = Shelf::new("series-rename-duplicate", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    let another = comics.join("Another Series");
    fs::create_dir(&another).unwrap();
    fs::copy(
        comics.join(SERIES_02_RENAMED).join("v01.cbz"),
        another.join("v01.cbz"),
    )
    .unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let filed = current
        .series
        .iter()
        .find(|series| series.title != SERIES_01)
        .unwrap();
    assert_ne!(filed.id, original);
    assert_is_unlabelled(filed);
}

#[tokio::test]
async fn a_destination_with_an_extra_book_does_not_take_the_old_series_identity() {
    let shelf = Shelf::new("series-rename-overlap", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    write_book(&comics.join(SERIES_02_RENAMED).join("v02.cbz"), 10);
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let overlap = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02_RENAMED)
        .unwrap();
    assert_eq!(overlap.books.len(), 2);
    assert_ne!(overlap.id, original);
    assert_is_unlabelled(overlap);
}

#[tokio::test]
async fn a_rename_into_a_former_series_folder_keeps_the_moving_series_identity() {
    let shelf = Shelf::new("series-rename-into-former-location", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_01).await;
    let retired = shelf.series_id(SERIES_02).await;
    shelf
        .library
        .label_series(
            vec![retired],
            LabelChanges {
                tags_added: vec!["retired".to_owned()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    fs::remove_dir_all(comics.join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;
    fs::rename(comics.join(SERIES_01), comics.join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 1);
    let renamed = current.series.first().unwrap();
    assert_eq!(renamed.id, original);
    assert_eq!(renamed.title, SERIES_02);
    assert_eq!(renamed.tags, [TAG]);
}

#[tokio::test]
async fn another_tree_with_the_same_series_path_does_not_inherit_its_state() {
    assert_replacement_has_its_own_series(SERIES_02, false).await;
}

#[tokio::test]
async fn another_tree_with_a_normalized_equivalent_series_path_does_not_inherit_its_state() {
    assert_replacement_has_its_own_series("Ｓample Series 02", false).await;
}

#[tokio::test]
async fn another_tree_cannot_revive_an_emptied_series_by_its_normalized_folder_name() {
    let shelf = Shelf::new("another-tree-after-an-emptied-series", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    fs::remove_dir_all(shelf.comics().join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&destination.join("Ｓample Series 02/v01.cbz"), 81);
    let shelf = shelf.reopen().await;

    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();

    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 1, "{current:?}");
    let series = current.series.first().unwrap();
    assert_is_unlabelled(series);
    assert_ne!(series.id, original);
}

#[tokio::test]
async fn another_tree_with_an_overlapping_book_does_not_inherit_its_state() {
    assert_replacement_has_its_own_series(SERIES_02, true).await;
}

async fn assert_replacement_has_its_own_series(relative: &str, overlaps: bool) {
    let (shelf, before) = personalised("another-tree-with-the-same-name", Kind::AndroidTree).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&destination.join(relative).join("v01.cbz"), 80);
    write_book(
        &destination.join(relative).join("v02.cbz"),
        if overlaps { 3 } else { 81 },
    );
    write_book(
        &destination.join(relative).join("v03.cbz"),
        if overlaps { 1 } else { 82 },
    );

    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 1, "{current:?}");
    let series = current.series.first().unwrap();
    assert_is_unlabelled(series);
    assert_eq!(series.books.len(), 3);
    let cache = ScratchFolder::new("replacement-tree-reader");
    let router = ResourceRouter::open(cache.path()).unwrap();
    for book in &series.books {
        let opened = router
            .open_book(&shelf.library, book.id, Vec::new())
            .await
            .unwrap();
        assert!(opened.is_in_library);
        assert_eq!(opened.series, series.id);
        assert!(before.series.iter().all(|old| old.id != opened.series));
    }
}

#[tokio::test]
async fn choosing_another_grant_for_the_same_series_content_keeps_its_identity() {
    let (shelf, before) = personalised("same-content-with-another-grant", Kind::AndroidTree).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(destination.parent().unwrap()).unwrap();
    fs::rename(shelf.comics(), destination).unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();

    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn replacement_identity_converges_for_the_same_content_and_keeps_unambiguous_ids() {
    let first = replacement_ids([80, 81]).await;
    let reordered = replacement_ids([81, 80]).await;
    let different = replacement_ids([80, 82]).await;

    assert_eq!(first, reordered);
    assert_ne!(first.0, different.0);
    assert_ne!(first.1, different.1);
    let canonical = omnileaf_sync_proto::SeriesId::folder(FOLDER, &["Sample New Series"]).unwrap();
    assert_eq!(first.2.to_string(), canonical.to_string());
    assert_eq!(first.2, different.2);
}

async fn replacement_ids(volumes: [u64; 2]) -> (SeriesId, SeriesId, SeriesId) {
    let shelf = Shelf::new("replacement-id-convergence", Kind::AndroidTree).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Shelf/v01.cbz"), 98, metadata);
    shelf.rescan(shelf.linked).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    for (index, volume) in volumes.into_iter().enumerate() {
        write_book(
            &destination.join(SERIES_02).join(format!("v{index}.cbz")),
            volume,
        );
        write_book_with(
            &destination.join(format!("New Shelf {index}/v01.cbz")),
            volume + 10,
            metadata,
        );
    }
    write_book(&destination.join("Sample New Series/v01.cbz"), 240);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let replaced = shelf.series_id(SERIES_02).await;
    let named = shelf.series_id("Sample Named Series").await;
    let canonical = shelf.series_id("Sample New Series").await;
    let shelf = shelf.reopen().await;
    write_book(&destination.join(SERIES_02).join("v03.cbz"), 83);
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.series_id(SERIES_02).await, replaced);
    assert_eq!(shelf.series_id("Sample Named Series").await, named);
    (replaced, named, canonical)
}

#[tokio::test]
async fn another_tree_cannot_inherit_state_through_the_same_embedded_series_name() {
    let shelf = Shelf::new(
        "another-tree-with-the-same-embedded-name",
        Kind::AndroidTree,
    )
    .await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Shelf/v01.cbz"), 81, metadata);
    shelf.rescan(shelf.linked).await;
    let original = shelf.series_id("Sample Named Series").await;
    shelf
        .library
        .label_series(
            vec![original],
            LabelChanges {
                tags_added: vec![TAG.to_owned()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(&destination).unwrap();
    let chosen = shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    assert_eq!(chosen.outcome, RescanOutcome::FoundEmpty);
    let shelf = shelf.reopen().await;
    let witness = destination.join("Temporary Shelf/v01.cbz");
    write_book(&witness, 86);
    shelf.rescan(shelf.linked).await;
    fs::remove_file(witness).unwrap();
    let shelf = shelf.reopen().await;
    write_book_with(&destination.join("New Shelf/v01.cbz"), 82, metadata);
    write_book_with(&destination.join("Another Shelf/v02.cbz"), 83, metadata);

    shelf.library.add_folder(replacement_tree()).await.unwrap();

    let current = shelf.kept().await;
    let [series] = current.series.as_slice() else {
        panic!("expected one replacement series, got {current:?}");
    };
    assert_is_unlabelled(series);
    assert_ne!(series.id, original);
    assert_eq!(series.books.len(), 2);
}

#[tokio::test]
async fn choosing_another_root_does_not_infer_a_rename_for_its_changed_relative_path() {
    let (shelf, before) = personalised("series-chosen-in-another-root", Kind::AndroidTree).await;
    let replacement = shelf.documents.path().join(FOLDER_RENAMED);
    write_book(&replacement.join(SERIES_01).join("v01.cbz"), 1);
    write_book(&replacement.join(SERIES_01).join("v02.cbz"), 2);
    write_book(&replacement.join(SERIES_02_RENAMED).join("v01.cbz"), 3);

    shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();

    let after = shelf.kept().await;
    assert_eq!(after.series.len(), 2);
    assert_eq!(after.series.first(), before.series.first());
    let moved = after.series.get(1).unwrap();
    let previous = before.series.get(1).unwrap();
    assert_eq!(moved.title, SERIES_02_RENAMED);
    assert_eq!(moved.books, previous.books);
    assert_ne!(moved.id, previous.id);
    assert_is_unlabelled(moved);
}

#[tokio::test]
async fn an_empty_replacement_root_cannot_inherit_old_folder_labels_after_reopening() {
    let shelf = Shelf::new("series-chosen-empty", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    let replacement = shelf.documents.path().join(FOLDER_RENAMED);
    fs::create_dir(&replacement).unwrap();
    let substituted = shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();
    assert_eq!(substituted.outcome, RescanOutcome::FoundEmpty);
    let shelf = shelf.reopen().await;

    write_book(&replacement.join(SERIES_02_RENAMED).join("v01.cbz"), 3);
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let changed = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02_RENAMED)
        .unwrap();
    assert_ne!(changed.id, original);
    assert_is_unlabelled(changed);
}

#[tokio::test]
async fn rereading_an_unchanged_relative_path_in_a_replacement_root_allows_a_later_rename() {
    let shelf = Shelf::new("series-chosen-then-observed", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    let original_file = shelf.comics().join(SERIES_02).join("v01.cbz");
    let modified = fs::metadata(&original_file).unwrap().modified().unwrap();
    let replacement = shelf.documents.path().join(FOLDER_RENAMED);
    fs::create_dir(&replacement).unwrap();
    let chosen = shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();
    assert_eq!(chosen.outcome, RescanOutcome::FoundEmpty);
    let shelf = shelf.reopen().await;

    let folder = replacement.join(SERIES_02);
    fs::create_dir(&folder).unwrap();
    let copied = folder.join("v01.cbz");
    fs::copy(original_file, &copied).unwrap();
    fs::File::options()
        .write(true)
        .open(copied)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.series_id(SERIES_02).await, original);

    fs::rename(folder, replacement.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, original);
}

#[tokio::test]
async fn an_unrelated_book_cannot_revive_the_retired_identity_of_a_former_destination() {
    let shelf = Shelf::new("series-rename-through-retired", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_01).await;
    let retired = shelf.series_id(SERIES_02).await;
    fs::remove_dir_all(comics.join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;
    fs::rename(comics.join(SERIES_01), comics.join(SERIES_02)).unwrap();
    shelf.rescan(shelf.linked).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;

    write_book(&comics.join(SERIES_02).join("v01.cbz"), 20);
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let new = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02)
        .unwrap();
    assert_ne!(new.id, original);
    assert_ne!(new.id, retired);
    assert_is_unlabelled(new);
    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, original);
}

#[tokio::test]
async fn keeps_the_identity_of_a_renamed_top_level_folder_of_images() {
    let shelf = Shelf::new("series-rename-loose-pages", Kind::Disk).await;
    let comics = shelf.comics();
    let pages = "Sample Loose Pages";
    let renamed = "Sample Renamed Loose Pages";
    fs::create_dir(comics.join(pages)).unwrap();
    write_page(&comics.join(pages), 40);
    shelf.rescan(shelf.linked).await;
    let original = shelf.series_id(pages).await;

    fs::rename(comics.join(pages), comics.join(renamed)).unwrap();
    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.series_id(renamed).await, original);
}

#[tokio::test]
async fn a_folder_with_an_archive_suffix_remains_a_folder_for_rename_evidence() {
    let shelf = Shelf::new("series-rename-images-with-suffix", Kind::Disk).await;
    let comics = shelf.comics();
    let original = comics.join("Loose.cbz");
    fs::create_dir(&original).unwrap();
    write_page(&original, 40);
    shelf.rescan(shelf.linked).await;
    let identity = shelf.series_id("Loose").await;

    fs::rename(original, comics.join("New Loose")).unwrap();
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.series_id("New Loose").await, identity);
}

#[tokio::test]
async fn moving_a_loose_archive_does_not_count_as_renaming_a_series_folder() {
    let shelf = Shelf::new("series-rename-loose-archive", Kind::Disk).await;
    let comics = shelf.comics();
    let archive = comics.join("Loose.cbz");
    write_book(&archive, 40);
    shelf.rescan(shelf.linked).await;
    let identity = shelf.series_id("Loose").await;
    let original_book = shelf.first_book(identity).await;

    let folder = comics.join("New Loose");
    fs::create_dir(&folder).unwrap();
    fs::rename(archive, folder.join("v01.cbz")).unwrap();
    shelf.rescan(shelf.linked).await;
    let replacement = shelf.series_id("New Loose").await;
    assert_ne!(replacement, identity);
    assert_eq!(shelf.first_book(replacement).await, original_book);
}

#[tokio::test]
async fn regranting_the_same_tree_keeps_the_identity_of_a_series_renamed_inside_it() {
    let shelf = Shelf::new("series-renamed-on-same-tree-regrant", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    let comics = shelf.comics();
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER))
        .await
        .unwrap();

    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, original);
}

#[tokio::test]
async fn a_destination_missing_one_of_two_original_copies_cannot_claim_the_series() {
    let shelf = Shelf::new("series-rename-incomplete-copies", Kind::Disk).await;
    let comics = shelf.comics();
    let previous = comics.join(SERIES_02);
    fs::copy(previous.join("v01.cbz"), previous.join("v02.cbz")).unwrap();
    shelf.rescan(shelf.linked).await;
    let identity = shelf.series_id(SERIES_02).await;

    fs::remove_file(previous.join("v02.cbz")).unwrap();
    fs::rename(previous, comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let replacement = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02_RENAMED)
        .unwrap();
    assert_ne!(replacement.id, identity);
    assert_is_unlabelled(replacement);
}

async fn discover_replacement_aliases(first_name: &str, second_name: &str) -> SeriesId {
    let shelf = Shelf::new("series-recreated-aliases", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&comics.join(first_name).join("v01.cbz"), 20);
    shelf.rescan(shelf.linked).await;
    let replacement = shelf.series_id(first_name).await;
    assert_ne!(replacement, original);

    write_book(&comics.join(second_name).join("v02.cbz"), 21);
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 3);
    let new = current
        .series
        .iter()
        .find(|series| series.id == replacement)
        .unwrap();
    assert_eq!(new.books.len(), 2);
    assert_is_unlabelled(new);
    replacement
}

#[tokio::test]
async fn recreated_normalized_aliases_share_one_identity_in_either_discovery_order() {
    let alias = "Ｓample Series 02";
    assert_eq!(
        discover_replacement_aliases(SERIES_02, alias).await,
        discover_replacement_aliases(alias, SERIES_02).await
    );
}

#[tokio::test]
async fn renaming_a_folder_keeps_the_series_and_its_separately_grouped_side_story() {
    let shelf = Shelf::new("series-rename-side-story", Kind::Disk).await;
    let comics = shelf.comics();
    let side_story = "Sample Side Story";
    write_book(&comics.join(SERIES_02).join(side_story).join("v01.cbz"), 20);
    shelf.rescan(shelf.linked).await;
    let main = shelf.series_id(SERIES_02).await;
    let side = shelf.series_id(side_story).await;

    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, main);
    assert_eq!(shelf.series_id(side_story).await, side);
}

#[tokio::test]
async fn later_comic_info_joins_the_books_of_a_recreated_folder() {
    let shelf = Shelf::new("series-rename-recreated-comic-info", Kind::Disk).await;
    let comics = shelf.comics();
    let named = "Sample Named Series";
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&comics.join(SERIES_02).join("v01.cbz"), 20);
    shelf.rescan(shelf.linked).await;

    write_book_with(
        &comics.join(SERIES_02).join("v02.cbz"),
        21,
        Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>"),
    );
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let joined = current
        .series
        .iter()
        .find(|series| series.title == named)
        .unwrap();
    assert_eq!(joined.books.len(), 2);
    assert_is_unlabelled(joined);
}

#[tokio::test]
async fn changing_the_book_during_rename_revalidation_does_not_bind_the_destination() {
    let mut shelf = Shelf::new("series-rename-revalidation", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    let comics = shelf.comics();
    let destination = comics.join(SERIES_02_RENAMED);
    fs::rename(comics.join(SERIES_02), &destination).unwrap();
    let (release, waiting) = mpsc::channel();
    let pause = Arc::new(PausedRead {
        file: "v01.cbz",
        open_number: 2,
        opened_count: AtomicUsize::new(0),
        opened: Notify::new(),
        release: Mutex::new(waiting),
    });
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
    {
        let scanning = shelf.library.rescan_folder(shelf.linked);
        tokio::pin!(scanning);
        tokio::select! {
            paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => paused.unwrap(),
            finished = &mut scanning => panic!("rescan finished before revalidation: {finished:?}"),
        }
        write_book(&destination.join("v01.cbz"), 80);
        drop(release);
        assert!(scanning.await.is_err());
    }
    assert_eq!(shelf.series_id(SERIES_02).await, original);

    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;
    let after = shelf.kept().await;
    let unrelated = after
        .series
        .iter()
        .find(|series| series.title == SERIES_02_RENAMED)
        .unwrap();
    assert_ne!(unrelated.id, original);
    assert_is_unlabelled(unrelated);
}

#[tokio::test]
async fn an_interrupted_root_replacement_trusts_only_the_relative_paths_it_observed() {
    resume_interrupted_replacement(true).await;
}

#[tokio::test]
async fn an_interrupted_root_replacement_cannot_reuse_the_unread_series_path() {
    resume_interrupted_replacement(false).await;
}

async fn resume_interrupted_replacement(rename: bool) {
    let mut shelf = Shelf::new("series-choose-paused", Kind::AndroidTree).await;
    let old = shelf.comics();
    for volume in 3..=32 {
        write_book(
            &old.join(SERIES_01).join(format!("v{volume:02}.cbz")),
            100 + volume,
        );
    }
    shelf.rescan(shelf.linked).await;
    let original = shelf.series_id(SERIES_02).await;
    let original_book = shelf.first_book(original).await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(replacement.join(SERIES_01)).unwrap();
    fs::create_dir(replacement.join(SERIES_02)).unwrap();
    for file in fs::read_dir(old.join(SERIES_01)).unwrap() {
        let file = file.unwrap();
        fs::copy(
            file.path(),
            replacement.join(SERIES_01).join(file.file_name()),
        )
        .unwrap();
    }
    let candidate = replacement.join(SERIES_02).join("v01.cbz");
    if rename {
        fs::copy(old.join(SERIES_02).join("v01.cbz"), &candidate).unwrap();
    } else {
        write_book(&candidate, 250);
    }
    let witness = "A Newly Observed Series";
    write_book(&replacement.join(witness).join("v01.cbz"), 200);
    let (pause, release) = PausedRead::on_open("Sample Series 02/v01.cbz", 1);
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;

    let finished = tokio::select! {
        paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => {
            paused.unwrap();
            None
        },
        finished = shelf.library.relocate_folder(shelf.linked, replacement_tree()) => {
            Some(finished)
        }
    };
    assert!(
        finished.is_none(),
        "the replacement scan finished before its second batch: {finished:?}"
    );
    assert!(
        shelf
            .kept()
            .await
            .series
            .iter()
            .any(|series| series.title == witness)
    );
    if !rename {
        let cache = ScratchFolder::new("unverified-replacement-reader");
        let open = ResourceRouter::open(cache.path())
            .unwrap()
            .open_book(&shelf.library, original_book, Vec::new())
            .await;
        assert!(matches!(open, Err(OpenBookError::BookNotFound { id }) if id == original_book));
    }
    drop(release);

    let shelf = shelf.reopen().await;
    let title = if rename {
        fs::rename(
            replacement.join(SERIES_02),
            replacement.join(SERIES_02_RENAMED),
        )
        .unwrap();
        SERIES_02_RENAMED
    } else {
        SERIES_02
    };
    shelf.rescan(shelf.linked).await;
    let current = shelf.kept().await;
    let later = current
        .series
        .iter()
        .find(|series| series.title == title)
        .unwrap();
    assert_ne!(later.id, original);
    assert_is_unlabelled(later);
}

async fn rescan_copy_across_batches(rename_to: &str, copy_to: &str) {
    let shelf = Shelf::new("series-rename-copy-across-batches", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    for volume in 1..=32 {
        write_book(
            &comics
                .join("Middle Sample Series")
                .join(format!("v{volume:02}.cbz")),
            100 + volume,
        );
    }
    fs::rename(comics.join(SERIES_02), comics.join(rename_to)).unwrap();
    fs::create_dir(comics.join(copy_to)).unwrap();
    fs::copy(
        comics.join(rename_to).join("v01.cbz"),
        comics.join(copy_to).join("v01.cbz"),
    )
    .unwrap();

    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let recipient = current
        .series
        .iter()
        .find(|series| [rename_to, copy_to].contains(&series.title.as_str()))
        .unwrap();
    assert_ne!(recipient.id, original);
    assert_is_unlabelled(recipient);
}

#[tokio::test]
async fn copies_in_different_batches_do_not_claim_labels_in_either_enumeration_order() {
    rescan_copy_across_batches("Another Sample Series", "Z Sample Series").await;
    rescan_copy_across_batches("Z Sample Series", "Another Sample Series").await;
}

#[tokio::test]
async fn files_renamed_inside_still_present_series_do_not_need_a_second_read() {
    let mut shelf = Shelf::new("ordinary-move-near-series-rename", Kind::AndroidTree).await;
    let comics = shelf.comics();
    let first = shelf.series_id(SERIES_01).await;
    let second = shelf.series_id(SERIES_02).await;
    fs::rename(
        comics.join(SERIES_01).join("v01.cbz"),
        comics.join(SERIES_01).join("v01 Updated.cbz"),
    )
    .unwrap();
    fs::rename(comics.join(SERIES_02), comics.join(SERIES_02_RENAMED)).unwrap();
    let (pause, release) = PausedRead::on_open("v01 Updated.cbz", 2);
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;

    tokio::select! {
        () = pause.opened.notified() => panic!("an ordinary file move was read twice"),
        outcome = shelf.rescan(shelf.linked) => {
            assert!(matches!(outcome, RescanOutcome::Rescanned(changes) if changes.moved == Some(2)));
        }
        () = tokio::time::sleep(omnileaf_testkit::GENEROUS_WAIT) => panic!("rescan did not finish"),
    }
    drop(release);
    assert_eq!(shelf.series_id(SERIES_01).await, first);
    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, second);
}

#[tokio::test]
async fn a_renamed_series_keeps_its_identity_when_a_later_book_names_a_series() {
    let shelf = Shelf::new("series-rename-later-comic-info", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    let destination = comics.join(SERIES_02_RENAMED);
    fs::rename(comics.join(SERIES_02), &destination).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book_with(
        &destination.join("v02.cbz"),
        20,
        Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>"),
    );

    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let renamed = current
        .series
        .iter()
        .find(|series| series.id == original)
        .unwrap();
    assert_eq!(renamed.books.len(), 2);
    assert_eq!(renamed.tags, [TAG]);
}

fn assert_is_unlabelled(series: &KeptSeries) {
    assert!(series.categories.is_empty());
    assert!(series.tags.is_empty());
    assert!(series.edited_summary.is_none());
}

#[tokio::test]
async fn a_replacement_keeps_its_saved_page_when_rename_revalidation_aborts() {
    retry_replacement_after_failed_rename("series-rename-replacement-progress", false).await;
}

#[tokio::test]
async fn a_replacement_takes_nothing_while_its_old_book_has_another_file_through_a_failed_rename() {
    retry_replacement_after_failed_rename("series-rename-replacement-old-file", true).await;
}

async fn retry_replacement_after_failed_rename(name: &str, old_book_has_another_file: bool) {
    let mut shelf = Shelf::new(name, Kind::AndroidTree).await;
    let series = shelf.series_id(SERIES_01).await;
    let old = shelf.first_book(series).await;
    let before = shelf.kept().await;
    let saved = before
        .series
        .iter()
        .flat_map(|series| &series.books)
        .find(|book| book.id == old)
        .unwrap()
        .reading;
    assert!(matches!(saved, BookReading::Started { page: Some(_) }));
    let comics = shelf.comics();
    let replaced = comics.join(SERIES_01).join("v01.cbz");
    if old_book_has_another_file {
        fs::copy(&replaced, comics.join(SERIES_01).join("Extra.cbz")).unwrap();
        shelf.rescan(shelf.linked).await;
    }
    let destination = comics.join(SERIES_02_RENAMED);
    write_book(&replaced, 80);
    shelf.change_every_book(FOLDER);
    fs::rename(comics.join(SERIES_02), &destination).unwrap();

    let (pause, release) = PausedRead::on_open("Sample Series 02 Renamed/v01.cbz", 2);
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
    {
        let scanning = shelf.library.rescan_folder(shelf.linked);
        tokio::pin!(scanning);
        tokio::select! {
            paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => paused.unwrap(),
            finished = &mut scanning => panic!("rescan finished before revalidation: {finished:?}"),
        }
        assert_eq!(shelf.first_book(series).await, old);
        write_book(&destination.join("v01.cbz"), 81);
        drop(release);
        assert!(scanning.await.is_err());
    }
    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;

    let books = shelf
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books;
    let replacement = books
        .iter()
        .find(|book| book.id != old && book.title == "v01")
        .unwrap();
    assert_eq!(
        replacement.reading,
        if old_book_has_another_file {
            BookReading::NotStarted
        } else {
            saved
        }
    );
    assert_eq!(
        books
            .iter()
            .find(|book| book.id == old)
            .map(|book| book.reading),
        old_book_has_another_file.then_some(saved),
    );
}

#[tokio::test]
async fn a_split_cannot_inherit_a_recreated_folders_labels_through_a_normalized_alias() {
    let shelf = Shelf::new("series-recreated-alias-split", Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    let alias = "Ｓample Series 02";
    let other = "Split Sample Series";
    let tag = "recreated";

    let recreated_path = comics.join(SERIES_02);
    fs::rename(&recreated_path, comics.join(SERIES_02_RENAMED)).unwrap();
    shelf.rescan(shelf.linked).await;
    write_book(&recreated_path.join("v01.cbz"), 20);
    write_book(&recreated_path.join("v02.cbz"), 21);
    shelf.rescan(shelf.linked).await;
    let recreated = shelf.series_id(SERIES_02).await;
    assert_ne!(recreated, original);
    shelf
        .library
        .label_series(
            vec![recreated],
            LabelChanges {
                tags_added: vec![tag.to_owned()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    let before = shelf.kept().await;
    let books = &before
        .series
        .iter()
        .find(|series| series.id == recreated)
        .unwrap()
        .books;
    assert_eq!(books.len(), 2);
    for (name, book) in [(alias, "v01.cbz"), (other, "v02.cbz")] {
        fs::create_dir(comics.join(name)).unwrap();
        fs::rename(recreated_path.join(book), comics.join(name).join(book)).unwrap();
    }
    fs::remove_dir(recreated_path).unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let mut recipients = Vec::new();
    for book in books {
        let split = current
            .series
            .iter()
            .find(|series| series.books.iter().any(|listed| listed.id == book.id))
            .unwrap();
        assert_ne!(
            split.id, recreated,
            "{} inherited {:?}",
            split.title, split.tags
        );
        assert_is_unlabelled(split);
        assert!(!recipients.contains(&split.id));
        recipients.push(split.id);
    }
    assert_eq!(recipients.len(), 2);
    assert_eq!(shelf.series_id(SERIES_02_RENAMED).await, original);
}

#[tokio::test]
async fn a_split_cannot_inherit_labels_when_all_original_normalized_aliases_are_gone() {
    split_a_default_series_with_aliases("series-default-alias-split", false).await;
}

#[tokio::test]
async fn a_new_normalized_alias_joins_when_an_original_alias_is_still_present() {
    split_a_default_series_with_aliases("series-default-alias-visible", true).await;
}

async fn split_a_default_series_with_aliases(name: &str, leave_original: bool) {
    let shelf = Shelf::new(name, Kind::Disk).await;
    let comics = shelf.comics();
    let original = shelf.series_id(SERIES_02).await;
    let first = comics.join(SERIES_02);
    let second = comics.join("Ｓample Series 02");
    let alias = comics.join("Ｓａｍｐｌｅ Series 02");
    let unrelated = comics.join("Split Sample Series");
    write_book(&second.join("v02.cbz"), 20);
    if leave_original {
        write_book(&first.join("v03.cbz"), 21);
    }
    shelf.rescan(shelf.linked).await;
    let before = shelf.kept().await;
    let original_books = &before
        .series
        .iter()
        .find(|series| series.id == original)
        .unwrap()
        .books;
    assert_eq!(original_books.len(), if leave_original { 3 } else { 2 });
    let first_book = original_books.first().unwrap().id;
    let second_book = original_books.get(1).unwrap().id;

    for (from, into, file) in [
        (&first, &alias, "v01.cbz"),
        (&second, &unrelated, "v02.cbz"),
    ] {
        fs::create_dir(into).unwrap();
        fs::rename(from.join(file), into.join(file)).unwrap();
    }
    if !leave_original {
        fs::remove_dir(&first).unwrap();
    }
    fs::remove_dir(&second).unwrap();
    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let recipient = |id| {
        current
            .series
            .iter()
            .find(|series| series.books.iter().any(|book| book.id == id))
            .unwrap()
    };
    let moved_to_alias = recipient(first_book);
    let moved_elsewhere = recipient(second_book);
    assert_ne!(moved_elsewhere.id, original);
    assert_ne!(moved_elsewhere.id, moved_to_alias.id);
    assert_is_unlabelled(moved_elsewhere);
    if leave_original {
        assert_eq!(moved_to_alias.id, original);
        assert_eq!(moved_to_alias.tags, [TAG]);
    } else {
        assert_ne!(
            moved_to_alias.id, original,
            "inherited {:?}",
            moved_to_alias.tags
        );
        assert_is_unlabelled(moved_to_alias);
    }

    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.kept().await, current);
}

fn write_book_at_old_stamp(old: &Path, replacement: &Path) {
    let old = fs::metadata(old).unwrap();
    for seed in 240..260 {
        write_book(replacement, seed);
        if fs::metadata(replacement).unwrap().len() <= old.len() {
            break;
        }
    }
    let file = fs::OpenOptions::new()
        .write(true)
        .open(replacement)
        .unwrap();
    let exact_size = old.len();
    assert!(file.metadata().unwrap().len() <= exact_size);
    file.set_len(exact_size).unwrap();
    file.set_modified(old.modified().unwrap()).unwrap();
}

async fn series_cover(shelf: &Shelf, series: SeriesId) -> String {
    let page = shelf
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let listed = page
        .series
        .into_iter()
        .find(|listed| listed.id == series)
        .unwrap();
    format!("/{}", listed.cover.unwrap())
}

#[tokio::test]
async fn a_cover_uses_its_verified_copy_when_the_first_file_is_unverified() {
    let shelf = Shelf::new("replacement-cover-copy", Kind::Disk).await;
    let series = shelf.series_id(SERIES_02).await;
    let original = shelf.comics().join(SERIES_02).join("v01.cbz");
    let copy = shelf
        .documents
        .path()
        .join("Copies")
        .join(SERIES_02)
        .join("v01.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    fs::copy(&original, &copy).unwrap();
    shelf.add("Copies").await;
    let cover = series_cover(&shelf, series).await;
    let first_cache = ScratchFolder::new("first-cover-copy");
    let original_cover = ResourceRouter::open(first_cache.path())
        .unwrap()
        .respond(&shelf.library, &cover)
        .await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(&replacement).unwrap();
    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(replacement.clone()))
        .await
        .unwrap();
    write_book_at_old_stamp(&original, &replacement.join(SERIES_02).join("v01.cbz"));

    let cache = ScratchFolder::new("verified-cover-copy");
    let verified = ResourceRouter::open(cache.path())
        .unwrap()
        .respond(&shelf.library, &cover)
        .await;

    assert!(matches!(original_cover, Resource::Immutable { .. }));
    assert_eq!(verified, original_cover);
}

#[tokio::test]
async fn names_the_folder_of_the_copy_it_shows_when_the_first_copy_no_longer_holds_the_book() {
    let shelf = Shelf::new("shown-copy-folder", Kind::Disk).await;
    let series = shelf.series_id(SERIES_02).await;
    let book = shelf
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books[0]
        .id;
    let original = shelf.comics().join(SERIES_02).join("v01.cbz");
    let copy = shelf
        .documents
        .path()
        .join("Copies")
        .join(SERIES_02)
        .join("v01.cbz");
    fs::create_dir_all(copy.parent().unwrap()).unwrap();
    fs::copy(&original, &copy).unwrap();
    let copies = shelf.add("Copies").await;
    write_book_at_old_stamp(&original, &original);
    rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE))
        .unwrap()
        .execute("UPDATE book_file SET rename_eligible = 0", [])
        .unwrap();
    let shelf = shelf.reopen().await;

    assert_eq!(
        shelf.library.book_in_folder(book).await.unwrap(),
        Some(copy)
    );
    assert_eq!(
        (
            shelf.library.series_folder(series).await.unwrap(),
            shelf.library.book_folder(book).await.unwrap(),
        ),
        (Some(copies), Some(copies))
    );
}

struct DeleteFile;

impl FileDisposal for DeleteFile {
    fn dispose(
        &self,
        file: &Path,
    ) -> impl Future<Output = Result<Disposal, DisposalFailure>> + Send {
        ready(
            fs::remove_file(file)
                .map(|()| Disposal::Deleted)
                .map_err(|error| error.kind().into()),
        )
    }
}

#[tokio::test]
async fn disposal_cannot_delete_an_unverified_replacement_at_the_old_stamp() {
    let shelf = Shelf::new("unsafe-disposal-of-replacement", Kind::Disk).await;
    let book = shelf.first_book(shelf.series_id(SERIES_02).await).await;
    let old = shelf.comics().join(SERIES_02).join("v01.cbz");
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(&replacement).unwrap();
    let chosen = shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(replacement.clone()))
        .await
        .unwrap();
    assert_eq!(chosen.outcome, RescanOutcome::FoundEmpty);
    let new = replacement.join(SERIES_02).join("v01.cbz");
    write_book_at_old_stamp(&old, &new);
    let shelf = shelf.reopen().await;

    shelf
        .library
        .remove_from_library(
            &[RemovalTarget::Book { id: book }],
            FileFate::Dispose(&DeleteFile),
        )
        .await
        .unwrap();

    assert!(new.is_file());
}

#[tokio::test]
async fn an_unreadable_replacement_does_not_shrink_the_original_membership() {
    let shelf = Shelf::new("probe-failed-shrink", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_01).await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    let remaining = replacement.join(SERIES_01).join("v01.cbz");
    fs::create_dir_all(remaining.parent().unwrap()).unwrap();
    fs::write(&remaining, b"invalid CBZ").unwrap();
    write_book(&replacement.join("Unrelated/v01.cbz"), 140);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    write_book(&remaining, 1);
    shelf.rescan(shelf.linked).await;
    let after = shelf.kept().await;
    let new = after
        .series
        .iter()
        .find(|series| series.title == SERIES_01)
        .unwrap();
    assert_ne!(new.id, original, "{new:?}");
    assert_is_unlabelled(new);
}

#[tokio::test]
async fn another_replacement_cannot_reuse_a_guarded_named_id() {
    let shelf = Shelf::new("probe-second-subst", Kind::AndroidTree).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Shelf/v01.cbz"), 88, metadata);
    shelf.rescan(shelf.linked).await;
    let second = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book_with(&second.join("Second Shelf/v01.cbz"), 90, metadata);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let pre = shelf.series_id("Sample Named Series").await;
    shelf
        .library
        .label_series(
            vec![pre],
            LabelChanges {
                tags_added: vec![TAG.to_owned()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    let third = shelf.documents.path().join(FOLDER_RENAMED);
    write_book_with(&third.join("Third Shelf/v01.cbz"), 90, metadata);
    shelf
        .library
        .relocate_folder(shelf.linked, shelf.locator(FOLDER_RENAMED))
        .await
        .unwrap();
    let after = shelf.kept().await;
    let new = after
        .series
        .iter()
        .find(|s| s.title == "Sample Named Series")
        .unwrap();
    assert_ne!(new.id, pre, "{new:?}");
    assert_is_unlabelled(new);
}

#[tokio::test]
async fn an_isolated_series_can_be_named_by_a_later_volume() {
    let shelf = Shelf::new("probe-stable-comicinfo", Kind::AndroidTree).await;
    let other = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&other.join(SERIES_02).join("v01.cbz"), 70);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    write_book_with(
        &other.join(SERIES_02).join("v02.cbz"),
        71,
        Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>"),
    );
    shelf.rescan(shelf.linked).await;
    let after = shelf.kept().await;
    let joined = after
        .series
        .iter()
        .find(|series| series.title == "Sample Named Series");
    assert!(
        joined.is_some_and(|series| series.books.len() == 2),
        "{after:?}"
    );
}

#[tokio::test]
async fn a_missing_normalized_alias_prevents_reusing_the_original_series() {
    let shelf = Shelf::new("probe-missing-alias", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    write_book(&shelf.comics().join("Ｓample Series 02/v02.cbz"), 89);
    shelf.rescan(shelf.linked).await;
    assert_eq!(
        shelf
            .kept()
            .await
            .series
            .iter()
            .find(|s| s.id == original)
            .unwrap()
            .books
            .len(),
        2
    );
    let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&dest.join(SERIES_02).join("v01.cbz"), 3);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let after = shelf.kept().await;
    let new = after.series.iter().find(|s| s.title == SERIES_02).unwrap();
    assert_ne!(new.id, original, "{new:?}");
    assert_is_unlabelled(new);
}

#[tokio::test]
async fn legacy_unverified_file_must_match_before_reading_or_disposing() {
    let shelf = Shelf::new("legacy-paused-replacement", Kind::Disk).await;
    let old_series = shelf.series_id(SERIES_02).await;
    let matching_series = shelf.series_id(SERIES_01).await;
    let book = shelf.first_book(old_series).await;
    let matching = shelf.first_book(matching_series).await;
    let old_cover = series_cover(&shelf, old_series).await;
    let matching_cover = series_cover(&shelf, matching_series).await;
    let cache = ScratchFolder::new("legacy-unverified-reader");
    let warm = ResourceRouter::open(cache.path()).unwrap();
    let old_open = warm
        .open_book(&shelf.library, matching, Vec::new())
        .await
        .unwrap();
    let old_page = format!("/{}", old_open.pages.first().unwrap().path);
    assert!(matches!(
        warm.respond(&shelf.library, &old_page).await,
        Resource::Immutable { .. }
    ));
    assert!(matches!(
        warm.respond(&shelf.library, &matching_cover).await,
        Resource::Immutable { .. }
    ));
    drop(warm);
    let other = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    let new = other.join(SERIES_02).join("v01.cbz");
    write_book_at_old_stamp(&shelf.comics().join(SERIES_02).join("v01.cbz"), &new);
    fs::create_dir_all(other.join(SERIES_01)).unwrap();
    for volume in ["v01.cbz", "v02.cbz"] {
        fs::copy(
            shelf.comics().join(SERIES_01).join(volume),
            other.join(SERIES_01).join(volume),
        )
        .unwrap();
    }
    stage_partial_v79_replacement(&shelf, &other, matching);
    let shelf = shelf.reopen().await;
    let router = ResourceRouter::open(cache.path()).unwrap();

    assert_eq!(
        shelf.library.book_in_folder(matching).await.unwrap(),
        Some(other.join(SERIES_01).join("v01.cbz"))
    );
    assert!(
        router
            .open_book(&shelf.library, matching, Vec::new())
            .await
            .is_ok()
    );
    assert!(
        matches!(router.open_book(&shelf.library, book, Vec::new()).await, Err(OpenBookError::BookNotFound { id }) if id == book)
    );
    assert!(matches!(
        router.respond(&shelf.library, &old_cover).await,
        Resource::NotFound
    ));
    assert_eq!(
        router.respond(&shelf.library, &matching_cover).await,
        Resource::NotFound
    );
    assert_eq!(
        router.respond(&shelf.library, &old_page).await,
        Resource::NotFound
    );
    let current_cover = series_cover(&shelf, matching_series).await;
    assert!(matches!(
        router.respond(&shelf.library, &current_cover).await,
        Resource::Immutable { .. }
    ));
    shelf
        .library
        .remove_from_library(
            &[RemovalTarget::Book { id: book }],
            FileFate::Dispose(&DeleteFile),
        )
        .await
        .unwrap();
    assert!(new.is_file());
    shelf.rescan(shelf.linked).await;
    assert_ne!(shelf.series_id(SERIES_01).await, matching_series);
    assert_ne!(shelf.series_id(SERIES_02).await, old_series);
}

const HIDE_THE_SERIES_OF_MISSING_FOLDERS: &str =
    include_str!("../../omnileaf-db/migrations/0029_hide_the_series_of_missing_folders.sql");

/// Puts back the triggers from before a series was marked as shown while missing.
fn leave_series_unmarked_while_missing(connection: &rusqlite::Connection) {
    connection
        .execute_batch(
            "DROP TRIGGER library_root_reach_while_missing;
         DROP TRIGGER library_root_reach_after_return;
         DROP TRIGGER book_file_reach_after_insert;
         DROP TRIGGER book_file_reach_after_delete;
         DROP TRIGGER book_file_reach_after_move;
         DROP TRIGGER book_reach_after_move;
         DROP TRIGGER book_reach_before_delete;
         DROP TRIGGER library_root_reach_before_delete;
         DROP VIEW series_file_reach;
         DROP VIEW library_root_reach;
         DROP INDEX series_shown_while_missing;
         ALTER TABLE series DROP COLUMN is_shown_while_missing;",
        )
        .unwrap();
    let (_, reach) = HIDE_THE_SERIES_OF_MISSING_FOLDERS
        .split_once("CREATE VIEW series_file_reach")
        .unwrap();
    let (reach, _) = reach.split_once("CREATE INDEX").unwrap();
    connection
        .execute_batch(&format!("CREATE VIEW series_file_reach{reach}"))
        .unwrap();
}

fn stage_partial_v79_replacement(shelf: &Shelf, other: &Path, matching: BookId) {
    let connection = rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE)).unwrap();
    let root: i64 = shelf.linked.to_string().parse().unwrap();
    let original_locator: Vec<u8> = connection
        .query_row(
            "SELECT location FROM library_root WHERE id = ?1",
            [root],
            |row| row.get(0),
        )
        .unwrap();
    let original = shelf.comics();
    let original = original.to_str().unwrap();
    let replacement = other.to_str().unwrap();
    let encoded = if original_locator == original.as_bytes() {
        replacement.as_bytes().to_vec()
    } else {
        replacement
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect()
    };
    connection
        .execute(
            "UPDATE library_root SET location = ?2 WHERE id = ?1",
            (root, encoded),
        )
        .unwrap();
    connection
        .execute(
            "UPDATE book_file SET rename_eligible = 0 WHERE root_id = ?1",
            [root],
        )
        .unwrap();
    connection
        .execute(
            "UPDATE book_file SET rename_eligible = 1 WHERE root_id = ?1 AND book_id = ?2",
            (root, stored(matching).as_bytes()),
        )
        .unwrap();
    connection
        .execute_batch(
            "DROP TABLE saved_panel;
         DROP TRIGGER series_earlier_after_series_delete;
         DROP TRIGGER series_earlier_after_series_refill;
         DROP TABLE series_earlier;
         DROP TRIGGER series_findable_by_chapter_title_after_insert;
         DROP TRIGGER series_findable_by_chapter_title_again_after_retitle;
         DROP TRIGGER series_findable_by_chapter_title_again_after_file_retitle;
         DROP TRIGGER series_unfindable_by_chapter_title_before_delete;
         DROP TRIGGER book_unfindable_by_chapter_title_before_delete;
         DROP TRIGGER series_takes_its_chapter_titles_along_before_delete;
         DROP TRIGGER book_leaves_its_chapter_title_before_move;
         DROP TRIGGER book_brings_its_chapter_title_after_move;
         DROP TRIGGER chapter_title_becomes_findable;
         DROP TRIGGER chapter_title_stops_being_findable;
         DROP TABLE series_chapter_title_fts;
         DROP TABLE series_chapter_title_lines;
         DROP TABLE series_chapter_title_held;
         DROP VIEW series_chapter_title_words;
         DROP VIEW series_chapter_title;
         DROP TRIGGER book_ever_held_after_insert;
         DROP TABLE book_ever_held;
         DROP TRIGGER book_pages_kept_after_delete;
         DROP TABLE kept_book_pages;
         DROP TABLE book_bookmark_note;
         DROP INDEX book_by_digested_content;
         ALTER TABLE book DROP COLUMN pages_digest;
         ALTER TABLE book_file DROP COLUMN pages_digest;
         ALTER TABLE book_file DROP COLUMN pages_digest_rev;
         DROP INDEX book_file_unsettled;
         ALTER TABLE book_file DROP COLUMN pages_unsettled;
         DROP TABLE stand_in;
         DROP TABLE stand_in_last_number;
         DROP TRIGGER stand_ins_pruned_after_library_root_share_address_update;
         DROP TABLE stand_in_prune;
         DROP TRIGGER stand_ins_pruned_after_library_root_delete;
         DROP TRIGGER stand_ins_pruned_after_library_root_share_delete;
         DROP TRIGGER stand_ins_pruned_after_series_folder_delete;
         DROP TRIGGER stand_ins_pruned_after_book_file_delete;
         DROP TRIGGER stand_ins_pruned_after_series_delete;
         DROP TRIGGER stand_ins_pruned_after_series_person_delete;
         DROP TRIGGER stand_ins_pruned_after_book_person_delete;
         DROP TRIGGER stand_ins_pruned_after_series_tag_delete;
         DROP TRIGGER stand_ins_pruned_after_book_tag_delete;
         DROP TRIGGER stand_ins_pruned_after_label_tag_delete;
         DROP TRIGGER stand_ins_pruned_after_category_delete;
         DROP TRIGGER stand_ins_pruned_after_library_root_location_update;
         DROP TRIGGER stand_ins_pruned_after_series_folder_location_update;
         DROP TRIGGER stand_ins_pruned_after_book_file_location_update;
         DROP TRIGGER stand_ins_pruned_after_label_tag_name_update;
         DROP TABLE root_replacement_file;
         DROP TABLE root_replacement_series;
         ALTER TABLE series_folder DROP COLUMN replacement_pending;
         ALTER TABLE library_root DROP COLUMN was_replaced;
         PRAGMA user_version = 79;",
        )
        .unwrap();
    leave_series_unmarked_while_missing(&connection);
    keep_no_chosen_cover(&connection);
}

fn keep_no_chosen_cover(connection: &rusqlite::Connection) {
    connection
        .execute_batch(
            "DROP TRIGGER series_cover_shown_after_insert;
             DROP TRIGGER series_cover_taken_off_after_delete;
             DROP TRIGGER series_cover_picture_shown_after_insert;
             DROP TRIGGER series_takes_its_chosen_cover_after_insert;
             DROP TABLE series_cover;
             DROP TABLE series_cover_picture;
             ALTER TABLE series DROP COLUMN chosen_cover;",
        )
        .unwrap();
}

#[tokio::test]
async fn a_protected_comicinfo_join_leaves_another_root_alone_and_uses_all_volumes() {
    let first = replace_named_group_with_shared_folder(143).await;
    let different_sibling = replace_named_group_with_shared_folder(144).await;
    assert_ne!(first, different_sibling);
}

async fn replace_named_group_with_shared_folder(sibling: u64) -> SeriesId {
    let shelf = Shelf::new("replacement-named-shared-folder", Kind::Disk).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(
        &shelf.comics().join("Original Named/v01.cbz"),
        141,
        metadata,
    );
    shelf.rescan(shelf.linked).await;
    let old_name = shelf.series_id("Sample Named Series").await;
    let other = shelf.documents.path().join("Unchanged").join(FOLDER);
    write_book(&other.join("New Shared/v01.cbz"), 149);
    shelf
        .library
        .add_folder(RootLocator::Path(other))
        .await
        .unwrap();
    let unchanged_id = shelf.series_id("New Shared").await;
    let unchanged_book = shelf.first_book(unchanged_id).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book_with(&destination.join("Ｎew Shared/v01.cbz"), 142, metadata);
    write_book(&destination.join("Ｎew Shared/v02.cbz"), sibling);

    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(destination))
        .await
        .unwrap();

    let seen = shelf.kept().await;
    let unchanged = seen
        .series
        .iter()
        .find(|series| series.id == unchanged_id)
        .unwrap();
    assert_eq!(unchanged.books.len(), 1);
    assert_eq!(unchanged.books.first().unwrap().id, unchanged_book);
    let named = seen
        .series
        .iter()
        .find(|series| series.title == "Sample Named Series")
        .unwrap();
    assert_ne!(named.id, old_name);
    assert_eq!(named.books.len(), 2, "{seen:?}");
    named.id
}

#[tokio::test]
async fn an_unreadable_root_can_later_prove_all_its_original_books_after_reopening() {
    let (shelf, before) = personalised("unreadable-root-replacement", Kind::AndroidTree).await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    let chosen = shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    assert_eq!(chosen.outcome, RescanOutcome::Unreachable);
    let shelf = shelf.reopen().await;
    fs::create_dir_all(replacement.parent().unwrap()).unwrap();
    fs::rename(shelf.comics(), &replacement).unwrap();

    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn a_book_changed_between_replacement_batches_cannot_gain_the_old_series() {
    let mut shelf = Shelf::new("paused-replacement-replay", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    for volume in 2..=40 {
        write_book(
            &shelf
                .comics()
                .join(SERIES_02)
                .join(format!("v{volume:02}.cbz")),
            150 + volume,
        );
    }
    shelf.rescan(shelf.linked).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(destination.parent().unwrap()).unwrap();
    fs::rename(shelf.comics(), &destination).unwrap();
    let (pause, release) = PausedRead::on_open("Sample Series 02/v40.cbz", 2);
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;

    {
        let relocation = shelf
            .library
            .relocate_folder(shelf.linked, replacement_tree());
        tokio::pin!(relocation);
        tokio::select! {
            paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => paused.unwrap(),
            finished = &mut relocation => panic!("replacement finished before replaying its second batch: {finished:?}"),
        }
        write_book(&destination.join(SERIES_02).join("v40.cbz"), 230);
        drop(release);
        assert!(relocation.await.is_err());
    }
    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;
    let current = shelf.kept().await;
    let replacement = current
        .series
        .iter()
        .find(|series| series.title == SERIES_02)
        .unwrap();
    assert_eq!(replacement.books.len(), 40);
    assert_ne!(replacement.id, original);
    assert_is_unlabelled(replacement);
}

#[tokio::test]
async fn reusing_an_earlier_book_set_does_not_revive_a_guarded_folder_id() {
    let shelf = Shelf::new("guarded-replacement-series-history", Kind::Disk).await;
    let roots = shelf.documents.path();
    let second = roots.join("Second").join(FOLDER);
    let third = roots.join("Third").join(FOLDER);
    for root in [&second, &third] {
        write_book(&root.join(SERIES_01).join("v01.cbz"), 140);
        write_book(&root.join(SERIES_01).join("v02.cbz"), 141);
    }
    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(second.clone()))
        .await
        .unwrap();
    let prior = shelf.series_id(SERIES_01).await;
    write_book(&second.join(SERIES_01).join("v02.cbz"), 142);
    shelf.rescan(shelf.linked).await;
    assert_eq!(shelf.series_id(SERIES_01).await, prior);
    shelf
        .library
        .label_series(
            vec![prior],
            LabelChanges {
                tags_added: vec![TAG.to_owned()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(third))
        .await
        .unwrap();

    let seen = shelf.kept().await;
    let latest = seen.series.first().unwrap();
    assert_eq!(latest.books.len(), 2);
    assert_ne!(latest.id, prior);
    assert_is_unlabelled(latest);
}

#[tokio::test]
async fn an_unreadable_comicinfo_sibling_does_not_bind_an_incomplete_group() {
    let shelf = Shelf::new("incomplete-named-replacement", Kind::Disk).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Named/v01.cbz"), 165, metadata);
    shelf.rescan(shelf.linked).await;
    let original = shelf.series_id("Sample Named Series").await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book_with(&destination.join("First Group/v01.cbz"), 166, metadata);
    write_book_with(&destination.join("Other Group/v01.cbz"), 167, metadata);
    let unreadable = destination.join("Other Group/v02.cbz");
    fs::write(&unreadable, b"invalid CBZ").unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(destination))
        .await
        .unwrap();
    assert!(
        !shelf
            .kept()
            .await
            .series
            .iter()
            .any(|series| series.title == "Sample Named Series" && series.id != original)
    );
    let shelf = shelf.reopen().await;
    write_book(&unreadable, 168);
    shelf.rescan(shelf.linked).await;

    let named_id = shelf.series_id("Sample Named Series").await;
    let named = shelf
        .kept()
        .await
        .series
        .into_iter()
        .find(|series| series.id == named_id)
        .unwrap();
    assert_ne!(named.id, original);
    assert_eq!(named.books.len(), 3);
    assert_is_unlabelled(&named);
}

#[tokio::test]
async fn cancelling_replacement_does_not_retire_an_alias_early() {
    let mut shelf = Shelf::new("round2-cancel-normalized-alias", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    write_book(&shelf.comics().join("Ｓample Series 02/v02.cbz"), 89);
    shelf.rescan(shelf.linked).await;
    assert_eq!(
        shelf
            .kept()
            .await
            .series
            .iter()
            .find(|s| s.id == original)
            .unwrap()
            .books
            .len(),
        2
    );
    let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&dest.join(SERIES_02).join("v01.cbz"), 3);
    let (pause, release) = PausedRead::on_open("Sample Series 02/v01.cbz", 2);
    shelf.library =
        Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
    tokio::select! {
        paused=tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT,pause.opened.notified())=>paused.unwrap(),
        x=shelf.library.relocate_folder(shelf.linked,replacement_tree())=>panic!("unexpected completion {x:?}")
    }
    drop(release);
    let shelf = shelf.reopen().await;
    shelf.rescan(shelf.linked).await;
    let seen = shelf.kept().await;
    let v = seen.series.iter().find(|s| s.title == SERIES_02).unwrap();
    assert_ne!(v.id, original, "{v:?}");
    assert_is_unlabelled(v);
}

#[tokio::test]
async fn a_repopulated_alias_cannot_revive_the_original_series() {
    let shelf = Shelf::new("round2-empty-normalized-alias", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    write_book(&shelf.comics().join("Ｓample Series 02/v02.cbz"), 89);
    shelf.rescan(shelf.linked).await;
    assert_eq!(
        shelf
            .kept()
            .await
            .series
            .iter()
            .find(|s| s.id == original)
            .unwrap()
            .books
            .len(),
        2
    );
    let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(dest.join(SERIES_02)).unwrap();
    write_book(&dest.join("Ｓample Series 02/v02.cbz"), 90);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    write_book(&dest.join(SERIES_02).join("v01.cbz"), 3);
    shelf.rescan(shelf.linked).await;
    let seen = shelf.kept().await;
    assert!(!seen.series.iter().any(|s| s.id == original), "{seen:?}");
}

#[tokio::test]
async fn physical_duplicate_counts_even_when_filed_in_another_series() {
    let shelf = Shelf::new("round2-shared-book-folder", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    write_book(&shelf.comics().join(SERIES_02).join("v02.cbz"), 1);
    shelf.rescan(shelf.linked).await;
    let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&dest.join(SERIES_02).join("v01.cbz"), 3);
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let seen = shelf.kept().await;
    let v = seen.series.iter().find(|s| s.title == SERIES_02).unwrap();
    assert_ne!(v.id, original, "{v:?}");
    assert_is_unlabelled(v);
}

#[tokio::test]
async fn unreadable_copy_prevents_a_premature_continuity_decision() {
    for temporarily_unreadable in [false, true] {
        let shelf = Shelf::new("round2-duplicate-unreadable", Kind::AndroidTree).await;
        let original = shelf.series_id(SERIES_02).await;
        let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
        write_book(&dest.join(SERIES_02).join("v01.cbz"), 3);
        write_book(&dest.join("Other copy/v01.cbz"), 3);
        let marker = dest.parent().unwrap().join(".transient-error");
        if temporarily_unreadable {
            fs::write(&marker, b"").unwrap();
        }
        shelf
            .library
            .relocate_folder(shelf.linked, replacement_tree())
            .await
            .unwrap();
        let shelf = shelf.reopen().await;
        if temporarily_unreadable {
            fs::remove_file(&marker).unwrap();
        }
        shelf.rescan(shelf.linked).await;
        let seen = shelf.kept().await;
        assert!(
            !seen.series.iter().any(|s| s.id == original),
            "transient={temporarily_unreadable} {seen:?}"
        );
    }
}

#[tokio::test]
async fn a_deliberately_removed_book_does_not_block_a_readable_sibling() {
    let shelf = Shelf::new("round2-dont-restore-removed", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_01).await;
    let removed = shelf.first_book(original).await;
    shelf
        .library
        .remove_from_library(&[RemovalTarget::Book { id: removed }], FileFate::keep())
        .await
        .unwrap();
    let dest = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&dest.join(SERIES_01).join("v01.cbz"), 1);
    write_book(&dest.join(SERIES_01).join("v02.cbz"), 180);
    let result = shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    let rescan = shelf.rescan(shelf.linked).await;
    let seen = shelf.kept().await;
    let v = seen.series.iter().find(|s| s.title == SERIES_01).unwrap();
    assert_ne!(v.id, original, "{v:?} {result:?} {rescan:?}");
    assert_eq!(v.books.len(), 1);
    assert_ne!(v.books[0].id, removed);
    assert_is_unlabelled(v);
}

#[tokio::test]
async fn regranting_the_identical_tree_preserves_series_with_duplicate_files() {
    let shelf = Shelf::new("identical-tree-with-duplicate", Kind::Disk).await;
    fs::copy(
        shelf.comics().join(SERIES_01).join("v01.cbz"),
        shelf.comics().join(SERIES_02).join("v02.cbz"),
    )
    .unwrap();
    shelf.rescan(shelf.linked).await;
    let before = shelf.kept().await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(replacement.parent().unwrap()).unwrap();
    fs::rename(shelf.comics(), &replacement).unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(replacement))
        .await
        .unwrap();

    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn a_corrupt_ordinary_sibling_does_not_hold_back_readable_books_after_replacement() {
    let shelf = Shelf::new("replacement-ordinary-corrupt-sibling", Kind::Disk).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Named/v01.cbz"), 210, metadata);
    shelf.rescan(shelf.linked).await;
    let replacement = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book_with(&replacement.join("New Named/v01.cbz"), 211, metadata);
    let ordinary = replacement.join("Sample Ordinary Series");
    write_book(&ordinary.join("v01.cbz"), 212);
    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(replacement))
        .await
        .unwrap();
    let id = shelf.series_id("Sample Ordinary Series").await;
    write_book(&ordinary.join("v02.cbz"), 213);
    fs::write(ordinary.join("v03.cbz"), b"invalid CBZ").unwrap();

    shelf.rescan(shelf.linked).await;

    let current = shelf.kept().await;
    let series = current
        .series
        .iter()
        .find(|series| series.id == id)
        .unwrap();
    assert_eq!(series.books.len(), 2);
}

#[tokio::test]
async fn a_cover_finds_earlier_matching_legacy_copy_after_a_missing_verified_copy() {
    let shelf = Shelf::new("cover-with-earlier-legacy-copy", Kind::Disk).await;
    let series = shelf.series_id(SERIES_02).await;
    let book = shelf.first_book(series).await;
    let original = shelf.comics().join(SERIES_02).join("v01.cbz");
    let cover = series_cover(&shelf, series).await;
    let cache = ScratchFolder::new("cover-before-copy-loss");
    let expected = ResourceRouter::open(cache.path())
        .unwrap()
        .respond(&shelf.library, &cover)
        .await;
    assert!(matches!(expected, Resource::Immutable { .. }));
    for folder in ["Legacy", "Verified"] {
        let copy = shelf
            .documents
            .path()
            .join(folder)
            .join(SERIES_02)
            .join("v01.cbz");
        fs::create_dir_all(copy.parent().unwrap()).unwrap();
        fs::copy(&original, &copy).unwrap();
        shelf.add(folder).await;
    }
    let missing = shelf
        .documents
        .path()
        .join("Verified")
        .join(SERIES_02)
        .join("v01.cbz");
    fs::remove_file(missing).unwrap();
    let legacy = shelf
        .documents
        .path()
        .join("Legacy")
        .join(SERIES_02)
        .join("v01.cbz");
    let connection = rusqlite::Connection::open(shelf.home.path().join(DATABASE_FILE)).unwrap();
    connection.execute(
        "UPDATE book_file SET rename_eligible = 0 WHERE book_id = ?1 AND id < (SELECT max(id) FROM book_file WHERE book_id = ?1)",
        [shelf.first_book(series).await.to_string().parse::<omnileaf_sync_proto::BookId>().unwrap().as_bytes()],
    ).unwrap();
    drop(connection);
    let other = original.with_file_name("wrong-content.cbz");
    write_book_at_old_stamp(&original, &other);
    fs::rename(other, original).unwrap();
    assert!(legacy.is_file());
    let shelf = shelf.reopen().await;
    let cache = ScratchFolder::new("cover-after-copy-loss");

    let router = ResourceRouter::open(cache.path()).unwrap();
    assert_eq!(router.respond(&shelf.library, &cover).await, expected);
    assert!(
        router
            .open_book(&shelf.library, book, Vec::new())
            .await
            .unwrap()
            .is_in_library
    );

    let external = shelf.documents.path().join("Explicit copy.cbz");
    fs::rename(legacy, &external).unwrap();
    let supplied = shelf.library.open_file(external).await.unwrap();
    assert_eq!(supplied.book, book);
    assert!(
        !router
            .open_book(&shelf.library, supplied.book, Vec::new())
            .await
            .unwrap()
            .is_in_library
    );
}

#[tokio::test]
async fn an_unseen_comicinfo_name_in_a_replacement_stays_with_its_own_root() {
    let shelf = Shelf::new("replacement-unseen-name", Kind::Disk).await;
    let other = shelf.documents.path().join("Unchanged").join(FOLDER);
    write_book(&other.join("Sample Shared/v01.cbz"), 330);
    shelf
        .library
        .add_folder(RootLocator::Path(other))
        .await
        .unwrap();
    let unchanged = shelf.series_id("Sample Shared").await;
    let before = shelf
        .kept()
        .await
        .series
        .into_iter()
        .find(|series| series.id == unchanged)
        .unwrap();
    let destination = shelf.documents.path().join("Replacement").join(FOLDER);
    write_book_with(
        &destination.join("Ｓample Shared/v01.cbz"),
        331,
        Some("<ComicInfo><Series>A New Embedded Name</Series></ComicInfo>"),
    );

    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(destination))
        .await
        .unwrap();

    let seen = shelf.kept().await;
    assert_eq!(
        seen.series.iter().find(|series| series.id == unchanged),
        Some(&before)
    );
    assert_eq!(
        seen.series
            .iter()
            .find(|series| series.title == "A New Embedded Name")
            .unwrap()
            .books
            .len(),
        1
    );
}

#[tokio::test]
async fn an_ordinary_series_keeps_its_id_when_renamed_after_a_named_replacement() {
    let shelf = Shelf::new("ordinary-rename-after-named-replacement", Kind::Disk).await;
    let metadata = Some("<ComicInfo><Series>Sample Named Series</Series></ComicInfo>");
    write_book_with(&shelf.comics().join("Old Named/v01.cbz"), 350, metadata);
    shelf.rescan(shelf.linked).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book_with(&destination.join("New Named/v01.cbz"), 351, metadata);
    write_book(&destination.join("Sample Ordinary/v01.cbz"), 352);
    shelf
        .library
        .relocate_folder(shelf.linked, RootLocator::Path(destination.clone()))
        .await
        .unwrap();
    let ordinary = shelf.series_id("Sample Ordinary").await;

    fs::rename(
        destination.join("Sample Ordinary"),
        destination.join("Renamed Ordinary"),
    )
    .unwrap();
    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.series_id("Renamed Ordinary").await, ordinary);
}

#[tokio::test]
async fn a_cancelled_recheck_does_not_bind_a_prospective_book_set() {
    let recovered = replacement_after_paused_recheck(true).await;
    let direct = replacement_after_paused_recheck(false).await;
    assert_eq!(recovered, direct);
}

async fn replacement_after_paused_recheck(pause_recheck: bool) -> SeriesId {
    let mut shelf = Shelf::new("cancel-prospective-replacement", Kind::AndroidTree).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    let folder = destination.join(SERIES_02);
    for volume in 1..=35 {
        write_book(&folder.join(format!("v{volume:02}.cbz")), 400 + volume);
    }
    let last = folder.join("v35.cbz");
    if pause_recheck {
        let (pause, release) = PausedRead::on_open("Sample Series 02/v35.cbz", 2);
        shelf.library =
            Shelf::open_pausing(&shelf.home, &shelf.documents, Some(Arc::clone(&pause))).await;
        let finished = tokio::select! {
            paused = tokio::time::timeout(omnileaf_testkit::GENEROUS_WAIT, pause.opened.notified()) => {
                paused.unwrap();
                None
            },
            finished = shelf.library.relocate_folder(shelf.linked, replacement_tree()) => Some(finished),
        };
        assert!(finished.is_none(), "{finished:?}");
        write_book(&last, 444);
        drop(release);
        shelf = shelf.reopen().await;
        shelf.rescan(shelf.linked).await;
    } else {
        write_book(&last, 444);
        shelf
            .library
            .relocate_folder(shelf.linked, replacement_tree())
            .await
            .unwrap();
    }
    shelf.series_id(SERIES_02).await
}

#[tokio::test]
async fn an_unreadable_normalized_sibling_does_not_bind_a_partial_replacement() {
    let recovered = replacement_with_unreadable_alias(true).await;
    let directly_read = replacement_with_unreadable_alias(false).await;
    assert_eq!(recovered, directly_read);
}

async fn replacement_with_unreadable_alias(initially_unreadable: bool) -> SeriesId {
    let shelf = Shelf::new("unreadable-replacement-alias", Kind::AndroidTree).await;
    let original = shelf.series_id(SERIES_02).await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    write_book(&destination.join(SERIES_02).join("v01.cbz"), 451);
    write_book(&destination.join("Ｓample Series 02/v02.cbz"), 452);
    let marker = destination.parent().unwrap().join(".unreadable-alias");
    if initially_unreadable {
        fs::write(&marker, b"").unwrap();
    }
    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    if initially_unreadable {
        fs::remove_file(marker).unwrap();
        shelf.rescan(shelf.linked).await;
    }
    let current = shelf.kept().await;
    assert_eq!(current.series.len(), 1);
    let replacement = current.series.first().unwrap();
    assert_eq!(replacement.books.len(), 2);
    assert_ne!(replacement.id, original);
    assert_is_unlabelled(replacement);
    replacement.id
}

#[tokio::test]
async fn an_unreadable_original_copy_does_not_disprove_an_identical_regrant() {
    let shelf = Shelf::new("unreadable-known-original-copy", Kind::AndroidTree).await;
    write_book(&shelf.comics().join("Other copy/v01.cbz"), 1);
    shelf.rescan(shelf.linked).await;
    let before = shelf.kept().await;
    let destination = shelf.documents.path().join(OTHER_DOCUMENTS).join(FOLDER);
    fs::create_dir_all(destination.parent().unwrap()).unwrap();
    fs::rename(shelf.comics(), &destination).unwrap();
    let marker = destination.parent().unwrap().join(".transient-error");
    fs::write(&marker, b"").unwrap();

    shelf
        .library
        .relocate_folder(shelf.linked, replacement_tree())
        .await
        .unwrap();
    let shelf = shelf.reopen().await;
    fs::remove_file(marker).unwrap();
    shelf.rescan(shelf.linked).await;

    assert_eq!(shelf.kept().await, before);
}

#[tokio::test]
async fn keeps_a_bookmark_note_when_its_folder_is_removed_and_linked_again() {
    let shelf = Shelf::new("bookmark-note-relinked", Kind::Disk).await;
    let original = shelf.first_book(shelf.series_id(SERIES_02).await).await;
    shelf
        .library
        .set_bookmark_note(original, PAGE_BOOKMARKED, "Example".to_owned())
        .await
        .unwrap();

    shelf.library.remove_folder(shelf.linked).await.unwrap();
    shelf.add(FOLDER).await;
    let relinked = shelf.first_book(shelf.series_id(SERIES_02).await).await;

    assert_eq!(relinked, original);
    let notes = shelf.library.bookmark_notes(relinked).await.unwrap();
    assert_eq!(notes.len(), 1);
    assert_eq!(
        (notes[0].0, notes[0].1.as_str()),
        (PAGE_BOOKMARKED, "Example")
    );
}
