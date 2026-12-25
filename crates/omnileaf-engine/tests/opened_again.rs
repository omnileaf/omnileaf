#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each test reads its own generated library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests keep one clock, so the ways to move it go unused"
)]
mod support;

use std::fs;

use omnileaf_engine::{BookId, Library, LibraryListing, ResourceRouter, SeriesBookListing};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, cbz, page_png};
use support::{FixedClock, ScratchFolder};

const FOLDER_BOOK: &str = "comics/Sample Series/Book";
const ZIP_BOOK: &str = "comics/Sample Series/Book.cbz";
const SEED: u64 = 3;

fn page(index: u32) -> Vec<u8> {
    page_png(SEED, index, PageShape::Portrait).unwrap()
}

fn zip_of(pages: u32) -> Vec<u8> {
    let entries: Vec<_> = (0..pages)
        .map(|index| ArchiveEntry {
            name: format!("{index:03}.png"),
            bytes: page(index),
        })
        .collect();
    cbz(&entries, Compression::Stored).unwrap()
}

struct Shelf {
    folder: ScratchFolder,
    library: Library,
    router: ResourceRouter,
    book: BookId,
}

impl Shelf {
    async fn holding(name: &str, files: &[(String, Vec<u8>)]) -> Self {
        let folder = ScratchFolder::new(name);
        for (file, bytes) in files {
            folder.write(file, bytes);
        }
        let library = Library::open(folder.path().join("home"), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(folder.path().join("comics"))
            .await
            .unwrap();
        let series = library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series[0]
            .id;
        let listed = library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap();
        let router = ResourceRouter::open(&folder.path().join("cache")).unwrap();
        Self {
            folder,
            library,
            router,
            book: listed.books[0].id,
        }
    }

    async fn pages_opened(&self) -> usize {
        self.router
            .open_book(&self.library, self.book, Vec::new())
            .await
            .unwrap()
            .pages
            .len()
    }
}

#[tokio::test]
async fn opens_a_folder_book_again_with_the_pages_it_holds_now() {
    let files = [0, 1].map(|index| (format!("{FOLDER_BOOK}/{index:03}.png"), page(index)));
    let shelf = Shelf::holding("folder-opened-again", &files).await;
    let first = shelf.pages_opened().await;

    let added = shelf
        .folder
        .write(&format!("{FOLDER_BOOK}/002.png"), &page(2));
    let with_one_more = shelf.pages_opened().await;
    fs::remove_file(added).unwrap();
    let with_it_gone = shelf.pages_opened().await;

    assert_eq!([first, with_one_more, with_it_gone], [2, 3, 2]);
}

#[tokio::test]
async fn opens_the_book_file_put_in_place_of_one_opened_before() {
    let shelf = Shelf::holding("zip-opened-again", &[(ZIP_BOOK.to_owned(), zip_of(2))]).await;
    let first = shelf.pages_opened().await;

    shelf.folder.write("new.cbz", &zip_of(3));
    fs::rename(
        shelf.folder.path().join("new.cbz"),
        shelf.folder.path().join(ZIP_BOOK),
    )
    .unwrap();

    assert_eq!([first, shelf.pages_opened().await], [2, 3]);
}
