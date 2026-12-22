#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;
mod tree_of_folder;

use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};

use omnileaf_engine::{
    BookId, BookReading, FileFate, FolderId, FolderScan, Library, LibraryListing, ReadingArrival,
    RemovalTarget, Resource, ResourceRouter, RootLocator, SeriesBookListing, SmartFilter,
    UtcOffset,
};
use omnileaf_formats::{Details, Entry, LocalStorage, Storage};
use omnileaf_testkit::{Compression, GENERATED_LIBRARY_NAME, colliding_books, colliding_covers};
use support::{FixedClock, ScratchFolder};
use tree_of_folder::{Opening, TreeOfFolder};

const FIRST: &str = "Sample Series 01";
const SECOND: &str = "Sample Series 02";
const THIRD: &str = "Sample Series 03";
const READ_TO: u32 = 1;
const READ_TO_SHOWN: u32 = 2;
const BOOKMARKED: u32 = 1;
const TRUE_COPIES: usize = 40;
const LOCAL_HEADER: [u8; 4] = *b"PK\x03\x04";
const LOCAL_HEADER_CRC: usize = 14;

/// The cover a library holding only a book of this content shows, made by the same thumbnailer.
async fn cover_alone(content: usize) -> Resource {
    let shelf = Shelf::on_disk(&format!("colliding-cover-alone-{content}")).await;
    shelf.write(FIRST, content);
    shelf.add().await;
    shelf.covers().await.remove(0)
}

#[derive(Debug, Default)]
struct CountedOpens(AtomicUsize);

impl CountedOpens {
    fn take(&self) -> usize {
        self.0.swap(0, Ordering::SeqCst)
    }
}

impl Storage for CountedOpens {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        LocalStorage.entries(folder)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        LocalStorage.details(path)
    }

    fn open(&self, file: &Path) -> io::Result<File> {
        self.0.fetch_add(1, Ordering::SeqCst);
        LocalStorage.open(file)
    }
}

enum Place {
    Disk(ScratchFolder),
    Tree(Arc<TreeOfFolder>),
}

struct Shelf {
    library: Library,
    router: ResourceRouter,
    place: Place,
    _home: ScratchFolder,
    cache: ScratchFolder,
}

fn write_book(folder: &Path, series: &str, content: usize) -> PathBuf {
    let path = folder.join(series).join("v01.cbz");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let books = colliding_books(Compression::Stored).unwrap();
    fs::write(&path, &books[content]).unwrap();
    path
}

/// Breaks the CRC-32 in the local header of the archive's second page, which reading the archive leaves to its directory but a digest of the pages checks.
fn damage_a_page(path: &Path) {
    let mut bytes = fs::read(path).unwrap();
    let second = bytes
        .windows(LOCAL_HEADER.len())
        .enumerate()
        .filter(|(_, window)| *window == LOCAL_HEADER)
        .nth(1)
        .unwrap()
        .0;
    bytes[second + LOCAL_HEADER_CRC] ^= 0xFF;
    fs::write(path, &bytes).unwrap();
}

impl Shelf {
    async fn on_disk(name: &str) -> Self {
        Self::open(
            name,
            Place::Disk(ScratchFolder::new(&format!("{name}-comics"))),
        )
        .await
    }

    async fn in_a_tree(name: &str, contents: &[(&'static str, usize)]) -> Self {
        let contents = contents.to_vec();
        let tree = TreeOfFolder::written_by(
            &format!("{name}-tree"),
            move |folder| {
                contents
                    .iter()
                    .map(|(series, content)| write_book(folder, series, *content))
                    .collect()
            },
            Opening::Immediately,
        );
        Self::open(name, Place::Tree(tree)).await
    }

    async fn open(name: &str, place: Place) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        let library = match &place {
            Place::Disk(_) => library,
            Place::Tree(tree) => library.reading_trees_with(tree.opener()),
        };
        Self {
            library,
            router: ResourceRouter::open(cache.path()).unwrap(),
            place,
            _home: home,
            cache,
        }
    }

    /// Windows prevents moving the containing folder while an archive is open.
    fn release_cached_archives(&mut self) {
        self.router = ResourceRouter::open(self.cache.path()).unwrap();
    }

    fn folder(&self) -> &Path {
        match &self.place {
            Place::Disk(comics) => comics.path(),
            Place::Tree(_) => unreachable!("a tree's books are written as it is made"),
        }
    }

    fn write(&self, series: &str, content: usize) -> PathBuf {
        write_book(self.folder(), series, content)
    }

    async fn add(&self) -> FolderScan {
        let locator = match &self.place {
            Place::Disk(comics) => RootLocator::Path(comics.path().to_path_buf()),
            Place::Tree(tree) => tree.locator(),
        };
        self.library.add_folder(locator).await.unwrap()
    }

    async fn rescan(&self) {
        let folder = self.linked().await;
        self.library.rescan_folder(folder).await.unwrap();
    }

    async fn linked(&self) -> FolderId {
        self.library
            .folders(None)
            .await
            .unwrap()
            .folders
            .last()
            .unwrap()
            .id
    }

    async fn shelved(&self) -> Vec<(String, Vec<BookId>)> {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let mut shelved = Vec::new();
        for series in listed.series {
            let books = self
                .library
                .series_books(series.id, SeriesBookListing::default(), None)
                .await
                .unwrap()
                .books
                .into_iter()
                .map(|book| book.id)
                .collect();
            shelved.push((series.title, books));
        }
        shelved
    }

    async fn book_in(&self, series: &str) -> BookId {
        let shelved = self.shelved().await;
        let (_, books) = shelved.iter().find(|(title, _)| title == series).unwrap();
        books[0]
    }

    async fn reading(&self, book: BookId) -> Option<BookReading> {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        for series in listed.series {
            let books = self
                .library
                .series_books(series.id, SeriesBookListing::default(), None)
                .await
                .unwrap()
                .books;
            if let Some(found) = books.into_iter().find(|listed| listed.id == book) {
                return Some(found.reading);
            }
        }
        None
    }

    async fn first_page(&self, book: BookId) -> Vec<u8> {
        let opened = self
            .router
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        let page = format!("/{}", opened.pages[0].path);
        self.library.close_book(opened.id).await.unwrap();
        match self.router.respond(&self.library, &page).await {
            Resource::Immutable { body, .. } | Resource::Volatile { body, .. } => body,
            Resource::NotFound | Resource::Failed => Vec::new(),
        }
    }

    async fn bookmarks(&self, book: BookId) -> Option<Vec<u32>> {
        let opened = self
            .router
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        self.library.close_book(opened.id).await.unwrap();
        opened.bookmarked_pages
    }

    async fn covers(&self) -> Vec<Resource> {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        let mut covers = Vec::new();
        for series in listed.series {
            let cover = format!("/{}", series.cover.unwrap());
            covers.push(self.router.respond(&self.library, &cover).await);
        }
        covers
    }

    async fn read_to(&self, book: BookId, page: u32) {
        let opened = self
            .router
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        self.library
            .reading_restored(
                opened.id,
                opened.start_page,
                UtcOffset::UTC,
                ReadingArrival::Opened,
            )
            .await
            .unwrap();
        self.library
            .page_shown(opened.id, page, UtcOffset::UTC)
            .await
            .unwrap();
        self.library.close_book(opened.id).await.unwrap();
        self.library.put_away().await.unwrap();
    }

    async fn duplicates(&self) -> Vec<String> {
        let mut listing = LibraryListing::default();
        listing.filter.smart = vec![SmartFilter::Duplicates];
        self.library
            .series(listing, None)
            .await
            .unwrap()
            .series
            .into_iter()
            .map(|series| series.title)
            .collect()
    }

    async fn holds_two_books_apart(&self, contents: [usize; 2]) {
        let covers = colliding_covers().unwrap();
        let (first, second) = (self.book_in(FIRST).await, self.book_in(SECOND).await);
        assert_ne!(first, second);
        assert_eq!(
            self.shelved().await,
            [
                (FIRST.to_owned(), vec![first]),
                (SECOND.to_owned(), vec![second])
            ]
        );
        assert_eq!(self.first_page(first).await, covers[contents[0]]);
        assert_eq!(self.first_page(second).await, covers[contents[1]]);
        let shown = self.covers().await;
        assert!(matches!(shown[0], Resource::Immutable { .. }), "{shown:?}");
        assert_eq!(
            shown,
            [
                cover_alone(contents[0]).await,
                cover_alone(contents[1]).await
            ]
        );
        assert!(self.duplicates().await.is_empty());

        self.read_to(first, READ_TO).await;
        self.library
            .bookmark_pages(second, vec![BOOKMARKED], true)
            .await
            .unwrap();

        assert_eq!(
            self.reading(first).await,
            Some(BookReading::Started {
                page: Some(READ_TO_SHOWN)
            })
        );
        assert_eq!(self.reading(second).await, Some(BookReading::NotStarted));
        assert_eq!(self.bookmarks(first).await, Some(Vec::new()));
        assert_eq!(self.bookmarks(second).await, Some(vec![BOOKMARKED]));
    }
}

#[tokio::test]
async fn shows_two_different_books_sharing_a_fingerprint_apart_when_scanned_together() {
    for contents in [[0, 1], [1, 0]] {
        let shelf = Shelf::on_disk("colliding-together").await;
        shelf.write(FIRST, contents[0]);
        shelf.write(SECOND, contents[1]);

        let scan = shelf.add().await;

        assert_eq!(
            (scan.series, scan.books),
            (Some(2), Some(2)),
            "{contents:?}"
        );
        shelf.holds_two_books_apart(contents).await;
    }
}

#[tokio::test]
async fn shows_two_different_books_sharing_a_fingerprint_apart_when_the_second_arrives_later() {
    for contents in [[0, 1], [1, 0]] {
        let shelf = Shelf::on_disk("colliding-later").await;
        shelf.write(FIRST, contents[0]);
        let first_scan = shelf.add().await;
        shelf.write(SECOND, contents[1]);

        shelf.rescan().await;

        assert_eq!(first_scan.books, Some(1), "{contents:?}");
        shelf.holds_two_books_apart(contents).await;
    }
}

#[tokio::test]
async fn shows_two_different_books_sharing_a_fingerprint_apart_in_an_android_folder() {
    let shelf = Shelf::in_a_tree("colliding-tree", &[(FIRST, 0), (SECOND, 1)]).await;

    let scan = shelf.add().await;

    assert_eq!((scan.series, scan.books), (Some(2), Some(2)));
    shelf.holds_two_books_apart([0, 1]).await;
}

#[tokio::test]
async fn keeps_forty_true_copies_one_book_with_forty_files() {
    let shelf = Shelf::on_disk("colliding-true-copies").await;
    let original = shelf.write(FIRST, 0);
    for copy in 1..TRUE_COPIES {
        let path = shelf
            .folder()
            .join(FIRST)
            .join(format!("v01 copy {copy:02}.cbz"));
        fs::copy(&original, path).unwrap();
    }

    let scan = shelf.add().await;

    let folder = shelf.linked().await;
    assert_eq!((scan.series, scan.books), (Some(1), Some(1)));
    assert_eq!(shelf.library.folder_book_count(folder).await.unwrap(), 1);
    assert_eq!(shelf.duplicates().await, [FIRST]);
}

#[tokio::test]
async fn settles_a_newcomer_into_its_own_book_once_its_holder_s_folder_comes_back() {
    let mut shelf = Shelf::on_disk("colliding-unplugged").await;
    shelf.write(FIRST, 0);
    shelf.add().await;
    let holder_folder = shelf.linked().await;
    let holder = shelf.book_in(FIRST).await;
    shelf.read_to(holder, READ_TO).await;
    let other = ScratchFolder::new("colliding-unplugged-other");
    write_book(other.path(), SECOND, 1);
    shelf.release_cached_archives();
    let unplugged = shelf.folder().with_extension("unplugged");
    fs::rename(shelf.folder(), &unplugged).unwrap();

    let scan = shelf
        .library
        .add_folder(other.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(scan.books, Some(1));
    assert_eq!(shelf.shelved().await, [(FIRST.to_owned(), vec![holder])]);
    fs::rename(&unplugged, shelf.folder()).unwrap();

    shelf.library.rescan_folder(holder_folder).await.unwrap();

    let newcomer = shelf.book_in(SECOND).await;
    assert_ne!(newcomer, holder);
    assert_eq!(
        shelf.shelved().await,
        [
            (FIRST.to_owned(), vec![holder]),
            (SECOND.to_owned(), vec![newcomer])
        ]
    );
    assert_eq!(
        shelf.reading(holder).await,
        Some(BookReading::Started {
            page: Some(READ_TO_SHOWN)
        })
    );
    assert_eq!(shelf.reading(newcomer).await, Some(BookReading::NotStarted));
    assert_eq!(
        shelf.first_page(newcomer).await,
        colliding_covers().unwrap()[1]
    );
}

#[tokio::test]
async fn keeps_a_damaged_newcomer_with_the_book_it_matches_and_reads_it_once() {
    let damaged_file = Path::new(GENERATED_LIBRARY_NAME)
        .join(SECOND)
        .join("v01.cbz");
    let tree = TreeOfFolder::written_by(
        "colliding-damaged",
        |folder| {
            let holder = write_book(folder, FIRST, 0);
            let damaged = write_book(folder, SECOND, 1);
            damage_a_page(&damaged);
            vec![holder, damaged]
        },
        Opening::Immediately,
    );
    let shelf = Shelf::open("colliding-damaged", Place::Tree(Arc::clone(&tree))).await;

    let scan = shelf.add().await;
    let first_reads = tree
        .take_opened()
        .iter()
        .filter(|opened| **opened == damaged_file)
        .count();
    shelf.rescan().await;
    shelf.rescan().await;

    let holder = shelf.book_in(FIRST).await;
    assert_eq!((scan.books, scan.unreadable_books), (Some(1), Some(0)));
    assert_eq!(first_reads, 2);
    assert!(tree.take_opened().is_empty());
    assert_eq!(shelf.shelved().await, [(FIRST.to_owned(), vec![holder])]);
    assert_eq!(
        shelf.first_page(holder).await,
        colliding_covers().unwrap()[0]
    );
}

#[tokio::test]
async fn opens_a_copy_of_a_split_book_from_outside_the_library_as_that_book() {
    let shelf = Shelf::on_disk("colliding-opened-copy").await;
    shelf.write(FIRST, 0);
    shelf.write(SECOND, 1);
    shelf.add().await;
    let outside = ScratchFolder::new("colliding-opened-copy-outside");
    let copy = write_book(outside.path(), "Loose Comics", 1);

    let to_read = shelf.library.open_file(copy).await.unwrap();

    assert_eq!(
        (to_read.book, to_read.is_in_library),
        (shelf.book_in(SECOND).await, true)
    );
}

#[tokio::test]
async fn opens_a_different_book_from_outside_apart_from_a_checked_one_sharing_its_fingerprint() {
    let shelf = Shelf::on_disk("colliding-opened-other").await;
    shelf.write(FIRST, 0);
    shelf.write(SECOND, 0);
    shelf.add().await;
    let holder = shelf.book_in(FIRST).await;
    let outside = ScratchFolder::new("colliding-opened-other-outside");
    let other = write_book(outside.path(), "Loose Comics", 1);

    let to_read = shelf.library.open_file(other).await.unwrap();
    shelf.read_to(to_read.book, READ_TO).await;

    assert_ne!(to_read.book, holder);
    assert!(!to_read.is_in_library);
    assert_eq!(
        shelf.first_page(to_read.book).await,
        colliding_covers().unwrap()[1]
    );
    assert_eq!(shelf.reading(holder).await, Some(BookReading::NotStarted));
}

#[tokio::test]
async fn keeps_showing_a_different_book_after_the_holder_is_removed_from_the_library() {
    let shelf = Shelf::on_disk("colliding-holder-removed").await;
    shelf.write(FIRST, 0);
    let second = shelf.write(SECOND, 1);
    shelf.add().await;
    let newcomer = shelf.book_in(SECOND).await;
    let holder = shelf.book_in(FIRST).await;
    shelf
        .library
        .remove_from_library(&[RemovalTarget::Book { id: holder }], FileFate::keep())
        .await
        .unwrap();
    assert_eq!(shelf.shelved().await, [(SECOND.to_owned(), vec![newcomer])]);
    fs::remove_file(second).unwrap();
    shelf.write(THIRD, 1);

    shelf.rescan().await;

    assert_eq!(shelf.shelved().await, [(THIRD.to_owned(), vec![newcomer])]);
    assert_eq!(
        shelf.first_page(newcomer).await,
        colliding_covers().unwrap()[1]
    );
}

async fn opened_from_outside(
    name: &str,
    library: &[(&'static str, usize)],
    opened_content: usize,
) -> (Shelf, Arc<TreeOfFolder>, BookId, usize, usize) {
    let shelf = Shelf::in_a_tree(name, library).await;
    let Place::Tree(tree) = &shelf.place else {
        unreachable!("the shelf is a tree")
    };
    let tree = Arc::clone(tree);
    shelf.add().await;
    tree.take_opened();
    let outside = ScratchFolder::new(&format!("{name}-outside"));
    let copy = write_book(outside.path(), "Loose Comics", opened_content);
    let opens = Arc::new(CountedOpens::default());

    let to_read = shelf
        .library
        .open_file_in(Arc::clone(&opens) as Arc<dyn Storage>, copy)
        .await
        .unwrap();

    let library_opens = tree.take_opened().len();
    (shelf, tree, to_read.book, opens.take(), library_opens)
}

#[tokio::test]
async fn opens_a_copy_of_an_unchecked_book_without_digesting_either_file() {
    let (shelf, _tree, book, opened_reads, library_reads) =
        opened_from_outside("colliding-opened-unchecked", &[(FIRST, 0)], 0).await;

    assert_eq!(book, shelf.book_in(FIRST).await);
    assert_eq!((opened_reads, library_reads), (1, 1));
}

#[tokio::test]
async fn opens_a_file_in_a_checked_group_digesting_only_that_file_once() {
    let (shelf, _tree, book, opened_reads, library_reads) =
        opened_from_outside("colliding-opened-checked", &[(FIRST, 0), (SECOND, 1)], 1).await;

    assert_eq!(book, shelf.book_in(SECOND).await);
    assert_eq!((opened_reads, library_reads), (2, 1));
}

#[tokio::test]
async fn opens_the_holder_s_own_file_without_digesting_it() {
    let shelf = Shelf::in_a_tree("colliding-opened-holder", &[(FIRST, 0), (SECOND, 1)]).await;
    let Place::Tree(tree) = &shelf.place else {
        unreachable!("the shelf is a tree")
    };
    let tree = Arc::clone(tree);
    shelf.add().await;
    tree.take_opened();
    let holder_file = Path::new(GENERATED_LIBRARY_NAME)
        .join(FIRST)
        .join("v01.cbz");

    let to_read = shelf
        .library
        .open_file_in(Arc::clone(&tree) as Arc<dyn Storage>, holder_file)
        .await
        .unwrap();

    assert_eq!(
        (to_read.book, to_read.is_in_library),
        (shelf.book_in(FIRST).await, true)
    );
    assert_eq!(tree.take_opened().len(), 2);
}
