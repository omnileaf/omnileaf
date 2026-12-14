#![expect(
    clippy::unwrap_used,
    reason = "each test renames its own generated folder in a scratch library, so a failed set-up should stop the test"
)]

#[expect(dead_code, reason = "these tests write whole books, never loose pages")]
mod books;
mod support;

use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, SystemTime},
};

use books::write_book;
use omnileaf_db::{
    Config, Database,
    store::{Store, Writer},
};
use omnileaf_engine::{
    AndroidTree, BookId, BookReading, DetailEdits, FolderId, FolderKind, LabelChanges, Library,
    LibraryListing, RescanOutcome, RootLocator, SeriesBookListing, SeriesId, TreeUri,
};
use omnileaf_formats::{Details, Entry, FileVersion, LocalStorage, Storage};
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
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
        LocalStorage.entries(&self.on_device(folder)?)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(&self.on_device(path)?)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        LocalStorage.file_version(&self.on_device(path)?)
    }

    fn open(&self, file: &Path) -> io::Result<fs::File> {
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
    hidden_series: u32,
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
        let opened = documents.path().to_path_buf();
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
            .reading_trees_with(Arc::new(move |tree: &AndroidTree| {
                Arc::new(GrantedTree {
                    documents: opened.clone(),
                    name: tree.name().to_owned(),
                }) as Arc<dyn Storage>
            }));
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
