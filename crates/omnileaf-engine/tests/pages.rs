#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests need scratch folders but none of the files support can put in them"
)]
mod support;

use std::{
    fs,
    path::{Path, PathBuf},
};

use omnileaf_engine::{
    BookDamage, BookId, BookPlace, BookReading, DamageCause, Library, LibraryListing,
    OpenBookError, OpenedBook, PageCrop, PageDimensions, PagePanelRect, PagePanels,
    PagePanelsRequest, PagePath, ProbedFormat, ReadMark, ReadingDirection, Resource,
    ResourceRouter, SeriesBookListing, SeriesId,
};
use omnileaf_imaging::{Size, page_size};
use omnileaf_testkit::{
    ArchiveEntry, Compression, DrawnScan, ENCODED_PAGE_HEIGHT, ENCODED_PAGE_WIDTH,
    INK_OVER_CLEAR_JXL, INK_OVER_PAPER_JXL, Packing, PageShape, cb7, cbz, cut_inside_entry,
    page_jpeg, page_png, strip_jpeg, webp_header_only,
};
#[cfg(feature = "rar")]
use omnileaf_testkit::{RarFormat, RarOptions, cbr};
use support::{FixedClock, ScratchFolder};

const SEED: u64 = 31;
const PAGES: u32 = 5;
const FOLDER: &str = "Sample Library";
const SERIES: &str = "Sample Series 01";
const BOOK: &str = "Sample Series 01 v01";
const NEXT_BOOK: &str = "Sample Series 01 v02";
const PORTRAIT: PageDimensions = PageDimensions {
    width: 400,
    height: 600,
};
const SPREAD: PageDimensions = PageDimensions {
    width: 800,
    height: 600,
};
const NOTHING_UNDECODABLE: Vec<ProbedFormat> = Vec::new();
const PAGES_LEFT_WHOLE: u32 = 3;
const UNKNOWN_RAR_SIGNATURE: &[u8] = b"Rar!\x1a\x07\x02\x00";
const SCAN: DrawnScan = DrawnScan {
    width: 400,
    height: 600,
    seed: 3,
    grain: 12,
};
const SCAN_MARGIN: u32 = 40;
const PAPER: [u8; 3] = [255; 3];
const INK: [u8; 3] = [40; 3];
const WIDER_SCAN_MARGIN: u32 = 64;
const STRIP_PAGES: usize = 8;
const PAGE_NEVER_READ_AHEAD: usize = 7;
/// A byte JPEG lets any marker begin with, which a decoder skips but the size reader here doesn't.
const FILL_BYTE: u8 = 0xFF;

struct Reader {
    library: Library,
    router: ResourceRouter,
    comics: ScratchFolder,
    cache: ScratchFolder,
    home: ScratchFolder,
}

impl Reader {
    async fn with_pages(name: &str, pages: &[Vec<u8>]) -> Self {
        Self::with_books(name, &[(BOOK, pages.to_vec())]).await
    }

    /// A book stored without compression, for pages that deflate far enough to look like an archive bomb.
    async fn with_stored_pages(name: &str, pages: &[Vec<u8>]) -> Self {
        Self::with_books_compressed(name, &[(BOOK, pages.to_vec())], Compression::Stored).await
    }

    async fn with_books(name: &str, books: &[(&str, Vec<Vec<u8>>)]) -> Self {
        Self::with_books_compressed(name, books, Compression::Deflated).await
    }

    async fn with_books_compressed(
        name: &str,
        books: &[(&str, Vec<Vec<u8>>)],
        compression: Compression,
    ) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        for (title, pages) in books {
            write_named_book(
                &comics.path().join(FOLDER).join(SERIES),
                (title, pages),
                compression,
            );
        }
        Self::over(name, comics).await
    }

    async fn with_solid_cb7(name: &str, pages: &[Vec<u8>]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = comics.path().join(FOLDER).join(SERIES);
        fs::create_dir_all(&series).unwrap();
        fs::write(
            series.join(format!("{BOOK}.cb7")),
            cb7(&page_entries(pages), Packing::Solid).unwrap(),
        )
        .unwrap();
        Self::over(name, comics).await
    }

    #[cfg(feature = "rar")]
    async fn with_rar(name: &str, pages: &[Vec<u8>], file: &str, format: RarFormat) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = comics.path().join(FOLDER).join(SERIES);
        fs::create_dir_all(&series).unwrap();
        fs::write(
            series.join(file),
            cbr(&page_entries(pages), &RarOptions::of(format)).unwrap(),
        )
        .unwrap();
        Self::over(name, comics).await
    }

    async fn with_comic_info(name: &str, comic_info: &[u8]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let mut entries = page_entries(&portrait_pages(SEED));
        entries.push(ArchiveEntry {
            name: "ComicInfo.xml".to_owned(),
            bytes: comic_info.to_vec(),
        });
        write_cbz(
            &comics.path().join(FOLDER).join(SERIES),
            BOOK,
            &cbz(&entries, Compression::Deflated).unwrap(),
        );
        Self::over(name, comics).await
    }

    async fn over(name: &str, comics: ScratchFolder) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().join(FOLDER))
            .await
            .unwrap();
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let router = ResourceRouter::open(cache.path()).unwrap();
        Self {
            library,
            router,
            comics,
            cache,
            home,
        }
    }

    async fn with_book(name: &str) -> Self {
        Self::with_pages(name, &portrait_pages(SEED)).await
    }

    fn fresh_router(&self) -> ResourceRouter {
        ResourceRouter::open(self.cache.path()).unwrap()
    }

    fn book_path(&self) -> PathBuf {
        self.comics
            .path()
            .join(FOLDER)
            .join(SERIES)
            .join(format!("{BOOK}.cbz"))
    }

    async fn series(&self) -> SeriesId {
        let listed = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        listed.series.first().unwrap().id
    }

    async fn page_counts(&self) -> Vec<Option<u32>> {
        let books = self
            .library
            .series_books(self.series().await, SeriesBookListing::default(), None)
            .await
            .unwrap();
        books.books.iter().map(|book| book.page_count).collect()
    }

    fn move_folder_away(&self) {
        fs::rename(
            self.comics.path().join(FOLDER),
            self.comics.path().join(format!("{FOLDER}, moved")),
        )
        .unwrap();
    }

    fn cut_short(&self) {
        let archive = cbz(&page_entries(&portrait_pages(SEED)), Compression::Deflated).unwrap();
        let entry = usize::try_from(PAGES_LEFT_WHOLE).unwrap();
        fs::write(self.book_path(), cut_inside_entry(&archive, entry).unwrap()).unwrap();
    }

    fn forget_page_counts(&self) {
        omnileaf_db::rusqlite::Connection::open(self.home.path().join("library.sqlite"))
            .unwrap()
            .execute("UPDATE book SET page_count = NULL", [])
            .unwrap();
    }

    async fn books(&self) -> Vec<BookId> {
        let books = self
            .library
            .series_books(self.series().await, SeriesBookListing::default(), None)
            .await
            .unwrap();
        books.books.iter().map(|book| book.id).collect()
    }

    async fn book(&self) -> BookId {
        *self.books().await.first().unwrap()
    }

    async fn open(&self, undecodable: Vec<ProbedFormat>) -> OpenedBook {
        let book = self.book().await;
        self.router
            .open_book(&self.library, book, undecodable)
            .await
            .unwrap()
    }

    async fn page(&self, opened: &OpenedBook, index: usize) -> Resource {
        self.serve(opened.pages.get(index).unwrap().path).await
    }

    async fn serve(&self, path: PagePath) -> Resource {
        self.router
            .respond(&self.library, &format!("/{path}"))
            .await
    }
}

fn scan_with_margin(margin: u32) -> Vec<u8> {
    let (width, height) = (u32::from(SCAN.width), u32::from(SCAN.height));
    SCAN.to_jpeg(|column, row| {
        let is_margin =
            column < margin || row < margin || column >= width - margin || row >= height - margin;
        if is_margin { PAPER } else { INK }
    })
    .unwrap()
}

fn served_size(resource: &Resource) -> Size {
    let body = match resource {
        Resource::Immutable { body, .. } | Resource::Volatile { body, .. } => Some(body),
        Resource::NotFound | Resource::Failed => None,
    };
    page_size(body.unwrap()).unwrap()
}

fn portrait_pages(seed: u64) -> Vec<Vec<u8>> {
    (0..PAGES)
        .map(|index| page_jpeg(seed, index, PageShape::Portrait).unwrap())
        .collect()
}

fn write_book(series: &Path, pages: &[Vec<u8>]) {
    write_named_book(series, (BOOK, pages), Compression::Deflated);
}

fn write_named_book(series: &Path, (title, pages): (&str, &[Vec<u8>]), compression: Compression) {
    write_cbz(
        series,
        title,
        &cbz(&page_entries(pages), compression).unwrap(),
    );
}

fn page_entries(pages: &[Vec<u8>]) -> Vec<ArchiveEntry> {
    pages
        .iter()
        .enumerate()
        .map(|(index, bytes)| ArchiveEntry {
            name: format!("{:03}.img", index + 1).replace(".img", extension_of(bytes)),
            bytes: bytes.clone(),
        })
        .collect()
}

fn write_cbz(series: &Path, title: &str, archive: &[u8]) {
    fs::create_dir_all(series).unwrap();
    fs::write(series.join(format!("{title}.cbz")), archive).unwrap();
}

fn extension_of(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0xFF, 0xD8]) {
        ".jpg"
    } else if bytes.starts_with(&[0xFF, 0x0A]) || bytes.starts_with(b"\x00\x00\x00\x0cJXL ") {
        ".jxl"
    } else {
        ".png"
    }
}

/// A ZIP entry's CRC covers its data, so a byte flipped in a stored page fails the page's read without changing the archive's listing.
fn damage_last_page(book: &Path, page: &[u8]) {
    let mut archive = fs::read(book).unwrap();
    let start = archive
        .windows(page.len())
        .rposition(|bytes| bytes == page)
        .unwrap();
    *archive.get_mut(start + page.len() / 2).unwrap() ^= u8::MAX;
    fs::write(book, archive).unwrap();
}

fn gif_header(width: u16, height: u16) -> Vec<u8> {
    [
        &b"GIF89a"[..],
        &width.to_le_bytes(),
        &height.to_le_bytes(),
        &[0; 8],
    ]
    .concat()
}

fn served(content_type: &'static str, body: Vec<u8>) -> Resource {
    Resource::Immutable { content_type, body }
}

#[tokio::test]
async fn counts_a_book_s_pages_as_the_scan_reads_it() {
    let reader = Reader::with_book("page-count-scanned").await;

    let page_counts = reader.page_counts().await;

    assert_eq!(page_counts, [Some(PAGES)]);
}

#[tokio::test]
async fn counts_the_pages_of_a_book_found_before_page_counts_once_it_opens() {
    let reader = Reader::with_book("page-count-opened").await;
    reader.forget_page_counts();

    reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(reader.page_counts().await, [Some(PAGES)]);
}

#[tokio::test]
async fn opens_a_book_with_its_series_and_every_page_in_reading_order() {
    let reader = Reader::with_book("opened").await;
    let book = reader.book().await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.id, book);
    assert_eq!(opened.title, BOOK);
    assert_eq!(opened.series_title, SERIES);
    assert_eq!(opened.series, reader.series().await);
    assert_eq!(opened.reading, BookReading::NotStarted);
    assert_eq!(opened.start_page, 0);
    let paths: Vec<String> = opened
        .pages
        .iter()
        .map(|page| page.path.to_string())
        .collect();
    let expected: Vec<String> = (0..PAGES)
        .map(|index| format!("page/v1/{book}/1/{index}"))
        .collect();
    assert_eq!(paths, expected);
}

#[tokio::test]
async fn opens_a_book_with_its_place_in_the_series_and_the_books_either_side() {
    let titles = [
        "Sample Series 01 v01",
        "Sample Series 01 v02",
        "Sample Series 01 v03",
    ];
    let books: Vec<(&str, Vec<Vec<u8>>)> = (0_u64..)
        .zip(titles)
        .map(|(seed, title)| (title, portrait_pages(SEED + seed)))
        .collect();
    let reader = Reader::with_books("place", &books).await;
    let listed = reader
        .library
        .series_books(reader.series().await, SeriesBookListing::default(), None)
        .await
        .unwrap();
    let ids: Vec<BookId> = listed.books.iter().map(|book| book.id).collect();

    let middle = reader
        .router
        .open_book(&reader.library, ids[1], NOTHING_UNDECODABLE)
        .await
        .unwrap();

    assert_eq!(middle.position, 2);
    assert_eq!(
        middle
            .previous
            .map(|neighbour| (neighbour.id, neighbour.title)),
        Some((ids[0], titles[0].to_owned()))
    );
    assert_eq!(
        middle.next.map(|neighbour| (neighbour.id, neighbour.title)),
        Some((ids[2], titles[2].to_owned()))
    );
}

#[tokio::test]
async fn shows_the_next_book_by_its_own_cover_and_how_far_it_was_read() {
    let books: Vec<(&str, Vec<Vec<u8>>)> = vec![
        ("Sample Series 01 v01", portrait_pages(SEED)),
        ("Sample Series 01 v02", portrait_pages(SEED + 1)),
    ];
    let reader = Reader::with_books("next-cover", &books).await;
    let listed = reader
        .library
        .series_books(reader.series().await, SeriesBookListing::default(), None)
        .await
        .unwrap();
    let ids: Vec<BookId> = listed.books.iter().map(|book| book.id).collect();
    reader
        .library
        .mark_books(vec![ids[1]], ReadMark::Read)
        .await
        .unwrap();

    let first = reader
        .router
        .open_book(&reader.library, ids[0], NOTHING_UNDECODABLE)
        .await
        .unwrap();

    let next = first.next.unwrap();
    assert!(next.cover.is_some_and(|cover| {
        cover
            .to_string()
            .starts_with(&format!("thumb/v1/{}/", ids[1]))
    }));
    assert_eq!(next.reading, BookReading::Read);
    assert_eq!(next.page_count, Some(books[1].1.len().try_into().unwrap()));
}

#[tokio::test]
async fn reads_a_book_the_way_its_comic_info_says() {
    for (manga, direction) in [
        ("YesAndRightToLeft", Some(ReadingDirection::RightToLeft)),
        ("No", Some(ReadingDirection::LeftToRight)),
        ("Unknown", None),
    ] {
        let comic_info = format!("<ComicInfo><Manga>{manga}</Manga></ComicInfo>");
        let reader =
            Reader::with_comic_info(&format!("direction-{manga}"), comic_info.as_bytes()).await;

        let opened = reader.open(NOTHING_UNDECODABLE).await;

        assert_eq!(opened.reading_direction, direction, "{manga}");
    }
}

#[tokio::test]
async fn leaves_the_direction_unknown_for_a_book_without_comic_info() {
    let reader = Reader::with_book("no-comic-info").await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.reading_direction, None);
}

#[tokio::test]
async fn names_a_books_place_for_the_way_back_without_opening_it() {
    let reader = Reader::with_book("place-named").await;
    let book = reader.book().await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let place = reader.library.book_place(book).await.unwrap();

    assert_eq!(
        place,
        Some(BookPlace {
            id: book,
            title: opened.title,
            kind: opened.kind,
            numbers: opened.numbers,
            series: opened.series,
            earlier_series: Vec::new(),
            series_number: opened.series_number,
            series_title: opened.series_title,
            is_in_library: true,
        })
    );
}

#[tokio::test]
async fn knows_no_place_for_a_book_missing_from_the_library() {
    let reader = Reader::with_book("place-missing").await;
    let missing = BookId::try_from("0190a3e4-0000-8000-8000-00000000ffff".to_owned()).unwrap();

    let place = reader.library.book_place(missing).await.unwrap();

    assert_eq!(place, None);
}

#[tokio::test]
async fn finds_no_damage_in_a_whole_book() {
    let reader = Reader::with_book("no-damage").await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.damage, None);
}

#[tokio::test]
async fn opens_the_pages_that_work_of_a_book_whose_file_ends_early() {
    let reader = Reader::with_book("damage-ends-early").await;
    reader.cut_short();

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.pages.len(), PAGES_LEFT_WHOLE as usize);
    assert_eq!(
        opened.damage,
        Some(BookDamage {
            promised_pages: PAGES,
            cause: DamageCause::ArchiveEndsEarly,
        })
    );
}

#[tokio::test]
async fn reads_the_last_page_that_works_of_a_book_whose_file_ends_early() {
    let reader = Reader::with_book("damage-read").await;
    reader.cut_short();
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let last = usize::try_from(PAGES_LEFT_WHOLE - 1).unwrap();

    let page = reader.page(&opened, last).await;

    let expected = page_jpeg(SEED, PAGES_LEFT_WHOLE - 1, PageShape::Portrait).unwrap();
    assert_eq!(page, served("image/jpeg", expected));
}

#[tokio::test]
async fn keeps_reporting_the_pages_a_damaged_book_lost_each_time_it_opens() {
    let reader = Reader::with_book("damage-again").await;
    reader.cut_short();
    reader.open(NOTHING_UNDECODABLE).await;

    let again = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(
        again.damage.map(|damage| damage.promised_pages),
        Some(PAGES)
    );
    assert_eq!(reader.page_counts().await, [Some(PAGES)]);
}

#[tokio::test]
async fn opens_the_pages_that_work_with_no_damage_named_while_the_library_never_counted_them() {
    let reader = Reader::with_book("damage-uncounted").await;
    reader.cut_short();
    reader.forget_page_counts();

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.pages.len(), PAGES_LEFT_WHOLE as usize);
    assert_eq!(opened.damage, None);
}

#[tokio::test]
async fn opens_a_book_with_the_pages_bookmarked_in_it_in_order() {
    let reader = Reader::with_book("bookmarked-pages").await;
    let book = reader.book().await;
    reader
        .library
        .bookmark_pages(book, vec![2, 0], true)
        .await
        .unwrap();
    reader
        .library
        .bookmark_pages(book, vec![2], false)
        .await
        .unwrap();
    reader
        .library
        .bookmark_pages(book, vec![1], true)
        .await
        .unwrap();

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.bookmarked_pages, Some(vec![0, 1]));
}

#[tokio::test]
async fn opens_a_book_with_no_bookmarks_as_one_with_an_empty_list() {
    let reader = Reader::with_book("no-bookmarks").await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.bookmarked_pages, Some(Vec::new()));
}

#[tokio::test]
async fn opens_a_book_whose_comic_info_is_malformed_with_no_direction() {
    let reader = Reader::with_comic_info("bad-comic-info", b"<ComicInfo><Manga>Yes</Title>").await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.reading_direction, None);
    assert_eq!(opened.pages.len(), PAGES as usize);
}

#[tokio::test]
async fn opens_a_book_alone_in_its_series_with_no_book_either_side() {
    let reader = Reader::with_book("alone").await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.position, 1);
    assert_eq!(opened.previous, None);
    assert_eq!(opened.next, None);
}

#[tokio::test]
async fn gives_the_size_of_every_page_from_its_header() {
    let mut pages = portrait_pages(SEED);
    pages[2] = page_png(SEED, 2, PageShape::Spread).unwrap();
    let reader = Reader::with_pages("sizes", &pages).await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let sizes: Vec<Option<PageDimensions>> = opened.pages.iter().map(|page| page.size).collect();
    assert_eq!(
        sizes,
        [
            Some(PORTRAIT),
            Some(PORTRAIT),
            Some(SPREAD),
            Some(PORTRAIT),
            Some(PORTRAIT)
        ]
    );
}

#[tokio::test]
async fn gives_the_same_page_sizes_when_the_book_is_opened_again() {
    let reader = Reader::with_book("sizes-again").await;
    let first = reader.open(NOTHING_UNDECODABLE).await;

    let again = reader
        .fresh_router()
        .open_book(&reader.library, first.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    assert_eq!(again.pages, first.pages);
}

#[tokio::test]
async fn reads_the_sizes_of_the_pages_far_from_the_start_after_the_book_opens() {
    const LONG_BOOK: u32 = 12;
    const FAR_PAGE: usize = 10;
    let mut pages: Vec<Vec<u8>> = (0..LONG_BOOK)
        .map(|index| page_jpeg(SEED, index, PageShape::Portrait).unwrap())
        .collect();
    pages[FAR_PAGE] = page_png(SEED, 10, PageShape::Spread).unwrap();
    let reader = Reader::with_pages("deferred-sizes", &pages).await;

    let first = reader.open(NOTHING_UNDECODABLE).await;
    let again = reader.open(NOTHING_UNDECODABLE).await;
    let after_a_restart = reader
        .fresh_router()
        .open_book(&reader.library, first.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    assert_eq!(first.pages[0].size, Some(PORTRAIT));
    assert_eq!(first.pages[FAR_PAGE].size, None);
    assert_eq!(again.pages[FAR_PAGE].size, Some(SPREAD));
    assert!(again.pages.iter().all(|page| page.size.is_some()));
    assert_eq!(after_a_restart.pages, again.pages);
}

#[tokio::test]
async fn finishes_and_keeps_solid_cb7_sizes_when_the_book_is_reopened() {
    const LONG_BOOK: u32 = 12;
    const DEEP_HEADER: usize = 8;
    const MISSING_HEADER: usize = 9;
    const AFTER_MISSING: usize = 10;
    const JPEG_PREFIX: usize = 2;
    const APP_MARKER: [u8; 2] = [0xFF, 0xEF];
    const METADATA_LENGTH: u16 = 48 * 1024;

    let mut pages: Vec<_> = (0..LONG_BOOK)
        .map(|index| page_jpeg(SEED, index, PageShape::Portrait).unwrap())
        .collect();
    let mut metadata = APP_MARKER.to_vec();
    metadata.extend(METADATA_LENGTH.to_be_bytes());
    metadata.resize(APP_MARKER.len() + usize::from(METADATA_LENGTH), 0);
    let mut spread = page_jpeg(SEED, 8, PageShape::Spread).unwrap();
    spread.splice(JPEG_PREFIX..JPEG_PREFIX, metadata);
    assert!(omnileaf_imaging::page_size(&spread[..32 * 1024]).is_err());
    pages[DEEP_HEADER] = spread;
    pages[MISSING_HEADER].clear();
    let reader = Reader::with_solid_cb7("solid-cb7-sizes", &pages).await;

    let first = reader.open(NOTHING_UNDECODABLE).await;
    let response = reader.page(&first, AFTER_MISSING).await;
    let again = reader.open(NOTHING_UNDECODABLE).await;
    let after_a_restart = reader
        .fresh_router()
        .open_book(&reader.library, first.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    assert_eq!(first.pages[DEEP_HEADER].size, None);
    assert_eq!(response, served("image/jpeg", pages[AFTER_MISSING].clone()));
    assert_eq!(again.pages[DEEP_HEADER].size, Some(SPREAD));
    assert_eq!(again.pages[MISSING_HEADER].size, None);
    assert_eq!(again.pages[AFTER_MISSING].size, Some(PORTRAIT));
    assert_eq!(after_a_restart.pages, again.pages);
}

#[tokio::test]
async fn finds_the_size_of_a_deferred_jxl_after_its_full_header_can_be_read() {
    const FAR_PAGE: usize = 8;
    const INITIAL_PROBE: usize = 32 * 1024;
    const JXL_SIGNATURE: &[u8] = b"\x00\x00\x00\x0cJXL \r\n\x87\n";
    const JXL_TYPE: &[u8] = b"\x00\x00\x00\x14ftypjxl \0\0\0\0jxl ";
    const CODESTREAM_START: usize = 65_535;
    const BOX_HEADER: usize = 8;
    const JXL_SIZE: PageDimensions = PageDimensions {
        width: 16,
        height: 24,
    };

    let mut jxl = [JXL_SIGNATURE, JXL_TYPE].concat();
    let free = CODESTREAM_START - BOX_HEADER - jxl.len();
    jxl.extend(u32::try_from(free).unwrap().to_be_bytes());
    jxl.extend(b"free");
    jxl.resize(CODESTREAM_START - BOX_HEADER, 0);
    jxl.extend(
        u32::try_from(BOX_HEADER + INK_OVER_PAPER_JXL.len())
            .unwrap()
            .to_be_bytes(),
    );
    jxl.extend(b"jxlc");
    jxl.extend(INK_OVER_PAPER_JXL);
    assert!(matches!(
        page_size(&jxl[..INITIAL_PROBE]),
        Err(omnileaf_imaging::ImagingError::Truncated)
    ));
    assert!(matches!(
        page_size(&jxl[..INITIAL_PROBE * 2]),
        Err(omnileaf_imaging::ImagingError::UnreadableHeader)
    ));
    let mut pages: Vec<_> = (0..=FAR_PAGE)
        .map(|index| page_jpeg(SEED, u32::try_from(index).unwrap(), PageShape::Portrait).unwrap())
        .collect();
    pages[FAR_PAGE] = jxl;
    let reader = Reader::with_solid_cb7("solid-cb7-deferred-jxl", &pages).await;

    let first = reader.open(NOTHING_UNDECODABLE).await;
    let reopened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(first.pages[FAR_PAGE].size, None);
    assert_eq!(reopened.pages[FAR_PAGE].size, Some(JXL_SIZE));
}

#[tokio::test]
async fn leaves_a_page_whose_header_cannot_be_read_without_a_size() {
    let mut pages = portrait_pages(SEED);
    pages[1] = b"\x89PNG\r\n\x1a\n not a header".to_vec();
    let reader = Reader::with_pages("unreadable-size", &pages).await;

    let opened = reader.open(NOTHING_UNDECODABLE).await;

    assert_eq!(opened.pages[0].size, Some(PORTRAIT));
    assert_eq!(opened.pages[1].size, None);
}

#[tokio::test]
async fn refuses_to_open_a_book_the_library_does_not_hold() {
    let reader = Reader::with_book("not-held").await;
    let book = reader.book().await;
    fs::remove_file(reader.book_path()).unwrap();
    write_book(
        &reader.comics.path().join(FOLDER).join("Sample Series 02"),
        &portrait_pages(SEED + 1),
    );
    reader.library.rescan_folders().await.unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::BookNotFound { id }) if id == book),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_to_open_a_book_whose_folder_is_missing_as_not_connected() {
    let reader = Reader::with_book("missing-folder").await;
    let book = reader.book().await;
    reader.move_folder_away();
    reader.library.rescan_folders().await.unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::NotConnected { id }) if id == book),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_to_open_a_book_whose_folder_went_away_since_the_last_check_as_not_connected() {
    let reader = Reader::with_book("folder-gone-since").await;
    let book = reader.book().await;
    reader.move_folder_away();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::NotConnected { id }) if id == book),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_to_open_a_book_whose_file_cannot_be_read() {
    let reader = Reader::with_book("unreadable-file").await;
    let book = reader.book().await;
    fs::write(reader.book_path(), b"no longer an archive").unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { .. })),
        "{opened:?}"
    );
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn serves_every_page_of_a_cbr_and_of_a_rar() {
    let pages = portrait_pages(SEED);
    let wanted = page_size(&pages[0]).unwrap();
    for (name, file, format) in [
        ("cbr-rar5", format!("{BOOK}.cbr"), RarFormat::RAR5),
        ("rar-rar4", format!("{BOOK}.rar"), RarFormat::RAR4),
    ] {
        let reader = Reader::with_rar(name, &pages, &file, format).await;

        let opened = reader.open(NOTHING_UNDECODABLE).await;

        assert_eq!(opened.pages.len(), pages.len(), "{file}");
        for index in 0..pages.len() {
            let served = reader.page(&opened, index).await;
            assert_eq!(served_size(&served), wanted, "{file} page {index}");
        }
    }
}

#[cfg(feature = "rar")]
#[tokio::test]
async fn refuses_a_cbr_of_a_rar_version_it_cannot_open_as_unreadable() {
    let reader = Reader::with_rar(
        "cbr-unknown-version",
        &portrait_pages(SEED),
        &format!("{BOOK}.cbr"),
        RarFormat::RAR5,
    )
    .await;
    let book = reader.book().await;
    fs::write(
        reader
            .comics
            .path()
            .join(FOLDER)
            .join(SERIES)
            .join(format!("{BOOK}.cbr")),
        UNKNOWN_RAR_SIGNATURE,
    )
    .unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { .. })),
        "{opened:?}"
    );
}

#[cfg(not(feature = "rar"))]
#[tokio::test]
async fn refuses_a_book_whose_file_is_of_a_type_it_cannot_read() {
    let comics = ScratchFolder::new("unsupported-type-comics");
    let series = comics.path().join(FOLDER).join(SERIES);
    fs::create_dir_all(&series).unwrap();
    let file = series.join(format!("{BOOK}.cbr"));
    let archive = cbz(&page_entries(&portrait_pages(SEED)), Compression::Deflated).unwrap();
    fs::write(&file, archive).unwrap();
    let reader = Reader::over("unsupported-type", comics).await;
    let book = reader.book().await;
    fs::write(&file, UNKNOWN_RAR_SIGNATURE).unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::UnsupportedType { .. })),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_a_damaged_cbr_as_unreadable() {
    let comics = ScratchFolder::new("damaged-unsupported-type-comics");
    let series = comics.path().join(FOLDER).join(SERIES);
    fs::create_dir_all(&series).unwrap();
    let file = series.join(format!("{BOOK}.cbr"));
    let archive = cbz(&page_entries(&portrait_pages(SEED)), Compression::Deflated).unwrap();
    fs::write(&file, archive).unwrap();
    let reader = Reader::over("damaged-unsupported-type", comics).await;
    let book = reader.book().await;
    fs::write(&file, b"").unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { .. })),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_an_archive_put_in_place_of_a_folder_book_with_a_dot_in_its_name_as_unreadable() {
    let comics = ScratchFolder::new("unsupported-dotted-folder-comics");
    let folder_book = comics.path().join(FOLDER).join(SERIES).join("Chapter 1.5");
    fs::create_dir_all(&folder_book).unwrap();
    for entry in page_entries(&portrait_pages(SEED)) {
        fs::write(folder_book.join(entry.name), entry.bytes).unwrap();
    }
    let reader = Reader::over("unsupported-dotted-folder", comics).await;
    let book = reader.book().await;
    fs::remove_dir_all(&folder_book).unwrap();
    fs::write(&folder_book, UNKNOWN_RAR_SIGNATURE).unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { .. })),
        "{opened:?}"
    );
}

#[tokio::test]
async fn refuses_a_file_of_a_type_it_reads_holding_an_archive_it_cannot_as_unreadable() {
    let reader = Reader::with_book("unsupported-inside-cbz").await;
    let book = reader.book().await;
    fs::write(reader.book_path(), UNKNOWN_RAR_SIGNATURE).unwrap();

    let opened = reader
        .router
        .open_book(&reader.library, book, NOTHING_UNDECODABLE)
        .await;

    assert!(
        matches!(opened, Err(OpenBookError::Unreadable { .. })),
        "{opened:?}"
    );
}

#[tokio::test]
async fn serves_a_page_s_own_bytes_for_good() {
    let reader = Reader::with_book("original").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 3).await;

    assert_eq!(
        resource,
        served("image/jpeg", portrait_pages(SEED)[3].clone())
    );
}

#[tokio::test]
async fn serves_a_page_kept_in_memory_once_its_file_has_gone() {
    let reader = Reader::with_book("in-memory").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    reader.page(&opened, 0).await;
    fs::remove_file(reader.book_path()).unwrap();

    let resource = reader.page(&opened, 0).await;

    assert_eq!(
        resource,
        served("image/jpeg", portrait_pages(SEED)[0].clone())
    );
}

#[tokio::test]
async fn serves_a_page_asked_for_by_a_router_that_never_opened_its_book() {
    let reader = Reader::with_book("not-opened").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let path = opened.pages[4].path;
    let fresh = reader.fresh_router();

    let resource = fresh.respond(&reader.library, &format!("/{path}")).await;

    assert_eq!(
        resource,
        served("image/jpeg", portrait_pages(SEED)[4].clone())
    );
}

#[tokio::test]
async fn finds_no_page_past_the_end_of_a_book_or_of_a_revision_since_replaced() {
    let reader = Reader::with_book("missing-pages").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let book = opened.id;
    write_book(
        &reader.comics.path().join(FOLDER).join(SERIES),
        &portrait_pages(SEED + 1),
    );
    reader.library.rescan_folders().await.unwrap();
    let fresh = reader.fresh_router();

    let resources = [
        fresh
            .respond(&reader.library, &format!("/page/v1/{book}/1/{PAGES}"))
            .await,
        fresh
            .respond(&reader.library, &format!("/page/v1/{book}/1/0"))
            .await,
        fresh
            .respond(&reader.library, &format!("/page/v1/{book}/9/0"))
            .await,
    ];

    assert_eq!(
        resources,
        [Resource::NotFound, Resource::NotFound, Resource::NotFound]
    );
}

#[tokio::test]
async fn serves_a_page_with_its_white_borders_cropped() {
    let reader = Reader::with_pages("cropped", &[scan_with_margin(SCAN_MARGIN)]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let page = &opened.pages[0];

    let cropped = served_size(&reader.serve(page.path.cropped(PageCrop::Borders)).await);
    let sides_cropped = served_size(&reader.serve(page.path.cropped(PageCrop::SideBorders)).await);

    let inked = Size {
        width: u32::from(SCAN.width) - 2 * SCAN_MARGIN,
        height: u32::from(SCAN.height) - 2 * SCAN_MARGIN,
    };
    assert!(cropped.width < inked.width + SCAN_MARGIN, "{cropped:?}");
    assert!(cropped.height < inked.height + SCAN_MARGIN, "{cropped:?}");
    assert!(
        sides_cropped.width < inked.width + SCAN_MARGIN,
        "{sides_cropped:?}"
    );
    assert_eq!(sides_cropped.height, u32::from(SCAN.height));
}

#[tokio::test]
async fn serves_a_page_whole_at_its_cropped_path_when_it_has_no_white_border() {
    let page = scan_with_margin(0);
    let reader = Reader::with_pages("uncropped", std::slice::from_ref(&page)).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader
        .serve(opened.pages[0].path.cropped(PageCrop::Borders))
        .await;

    assert_eq!(resource, served("image/jpeg", page));
}

#[tokio::test]
async fn serves_a_crop_kept_on_disk_after_a_restart_without_cropping_again() {
    let reader = Reader::with_pages("crop-kept", &[scan_with_margin(SCAN_MARGIN)]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let path = format!("/{}", opened.pages[0].path.cropped(PageCrop::Borders));
    let first = reader.router.respond(&reader.library, &path).await;
    write_book(
        &reader.comics.path().join(FOLDER).join(SERIES),
        &[scan_with_margin(0)],
    );
    let fresh = reader.fresh_router();
    fresh
        .open_book(&reader.library, opened.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    let again = fresh.respond(&reader.library, &path).await;

    assert!(
        served_size(&first).width < u32::from(SCAN.width),
        "{first:?}"
    );
    assert_eq!(again, first);
}

#[tokio::test]
async fn serves_every_page_of_a_long_strip_cropped_by_the_same_side_borders() {
    let pages = [SCAN_MARGIN, WIDER_SCAN_MARGIN, SCAN_MARGIN].map(scan_with_margin);
    let reader = Reader::with_pages("strip-cropped", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let mut widths = Vec::new();
    for page in &opened.pages {
        let served = reader.serve(page.path.cropped(PageCrop::SideBorders)).await;
        widths.push(served_size(&served).width);
    }

    assert!(widths[0] < u32::from(SCAN.width), "{widths:?}");
    assert!(widths.iter().all(|width| *width == widths[0]), "{widths:?}");
}

#[tokio::test]
async fn serves_every_page_of_a_long_strip_in_a_solid_cb7_cropped_by_the_same_side_borders() {
    let pages = [SCAN_MARGIN, WIDER_SCAN_MARGIN, SCAN_MARGIN].map(scan_with_margin);
    let reader = Reader::with_solid_cb7("strip-cropped-cb7", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let mut widths = Vec::new();
    for page in &opened.pages {
        let served = reader.serve(page.path.cropped(PageCrop::SideBorders)).await;
        widths.push(served_size(&served).width);
    }

    assert!(widths[0] < u32::from(SCAN.width), "{widths:?}");
    assert!(widths.iter().all(|width| *width == widths[0]), "{widths:?}");
}

#[tokio::test]
async fn serves_each_page_of_the_paged_reader_cropped_by_its_own_borders() {
    let pages = [SCAN_MARGIN, WIDER_SCAN_MARGIN].map(scan_with_margin);
    let reader = Reader::with_pages("paged-cropped", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let mut widths = Vec::new();
    for page in &opened.pages {
        let served = reader.serve(page.path.cropped(PageCrop::Borders)).await;
        widths.push(served_size(&served).width);
    }

    assert!(widths[1] < widths[0], "{widths:?}");
}

#[tokio::test]
async fn serves_a_long_strip_whole_when_a_page_of_it_cannot_be_measured() {
    let page = scan_with_margin(SCAN_MARGIN);
    let reader =
        Reader::with_pages("strip-unmeasured", &[page.clone(), gif_header(400, 600)]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader
        .serve(opened.pages[0].path.cropped(PageCrop::SideBorders))
        .await;

    assert_eq!(resource, served("image/jpeg", page));
}

#[tokio::test]
async fn keeps_a_long_strip_whole_after_a_restart_when_a_page_cannot_be_measured() {
    let page = scan_with_margin(SCAN_MARGIN);
    let reader = Reader::with_pages(
        "strip-unmeasured-kept",
        &[page.clone(), gif_header(400, 600)],
    )
    .await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let path = format!("/{}", opened.pages[0].path.cropped(PageCrop::SideBorders));
    let first = reader.router.respond(&reader.library, &path).await;
    write_book(
        &reader.comics.path().join(FOLDER).join(SERIES),
        &[page.clone(), page.clone()],
    );
    let fresh = reader.fresh_router();
    fresh
        .open_book(&reader.library, opened.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    let again = fresh.respond(&reader.library, &path).await;

    assert_eq!(first, served("image/jpeg", page.clone()));
    assert_eq!(again, served("image/jpeg", page));
}

#[tokio::test]
async fn serves_a_long_strip_whole_after_a_restart_when_measuring_it_again_fails() {
    let page = scan_with_margin(SCAN_MARGIN);
    let reader =
        Reader::with_stored_pages("strip-measured-again", &vec![page.clone(); STRIP_PAGES]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let path = format!("/{}", opened.pages[0].path.cropped(PageCrop::SideBorders));
    let first = reader.router.respond(&reader.library, &path).await;
    reader.router.make_room(1).await;
    damage_last_page(&reader.book_path(), &page);
    let fresh = reader.fresh_router();
    fresh
        .open_book(&reader.library, opened.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    let again = fresh.respond(&reader.library, &path).await;

    assert!(
        served_size(&first).width < u32::from(SCAN.width),
        "{first:?}"
    );
    assert_eq!(again, served("image/jpeg", page));
}

#[tokio::test]
async fn drops_a_side_cropped_page_of_a_book_the_reader_left_before_measuring_it() {
    let [pages, next_pages] =
        [SCAN_MARGIN, WIDER_SCAN_MARGIN].map(|margin| vec![scan_with_margin(margin); STRIP_PAGES]);
    let reader = Reader::with_books("strip-left", &[(BOOK, pages), (NEXT_BOOK, next_pages)]).await;
    let [left, next] = <[BookId; 2]>::try_from(reader.books().await).unwrap();
    let opened = reader
        .router
        .open_book(&reader.library, left, NOTHING_UNDECODABLE)
        .await
        .unwrap();
    reader
        .router
        .open_book(&reader.library, next, NOTHING_UNDECODABLE)
        .await
        .unwrap();

    let resource = reader
        .serve(opened.pages[0].path.cropped(PageCrop::SideBorders))
        .await;

    assert_eq!(resource, Resource::NotFound);
}

#[tokio::test]
async fn keeps_the_side_borders_of_a_long_strip_on_disk_for_after_a_restart() {
    let reader = Reader::with_pages(
        "strip-borders-kept",
        &vec![scan_with_margin(SCAN_MARGIN); STRIP_PAGES],
    )
    .await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let first = reader
        .serve(opened.pages[0].path.cropped(PageCrop::SideBorders))
        .await;
    write_book(
        &reader.comics.path().join(FOLDER).join(SERIES),
        &vec![scan_with_margin(3 * SCAN_MARGIN); STRIP_PAGES],
    );
    let fresh = reader.fresh_router();
    fresh
        .open_book(&reader.library, opened.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();
    let later = opened.pages[PAGE_NEVER_READ_AHEAD]
        .path
        .cropped(PageCrop::SideBorders);

    let again = fresh.respond(&reader.library, &format!("/{later}")).await;

    assert!(
        served_size(&first).width < u32::from(SCAN.width),
        "{first:?}"
    );
    assert_eq!(served_size(&again).width, served_size(&first).width);
}

#[tokio::test]
async fn serves_a_jpeg_xl_page_as_it_is_to_a_webview_that_shows_jpeg_xl() {
    let mut pages = portrait_pages(SEED);
    pages[0] = INK_OVER_PAPER_JXL.to_vec();
    let reader = Reader::with_pages("jxl-shown", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 0).await;

    assert_eq!(resource, served("image/jxl", INK_OVER_PAPER_JXL.to_vec()));
    assert_eq!(
        opened.pages[0].size,
        Some(PageDimensions {
            width: ENCODED_PAGE_WIDTH,
            height: ENCODED_PAGE_HEIGHT
        })
    );
}

#[tokio::test]
async fn transcodes_a_jpeg_xl_page_for_a_webview_that_cannot_show_it() {
    let mut pages = portrait_pages(SEED);
    pages[0] = INK_OVER_PAPER_JXL.to_vec();
    let reader = Reader::with_pages("jxl-transcoded", &pages).await;
    let opened = reader.open(vec![ProbedFormat::Jxl]).await;

    let resource = reader.page(&opened, 0).await;

    let Resource::Immutable { content_type, body } = resource else {
        panic!("{resource:?}");
    };
    assert_eq!(content_type, "image/jpeg");
    assert!(body.starts_with(&[0xFF, 0xD8, 0xFF]));
}

#[tokio::test]
async fn serves_a_transcode_kept_on_disk_after_a_restart_without_transcoding_again() {
    let mut pages = portrait_pages(SEED);
    pages[0] = INK_OVER_PAPER_JXL.to_vec();
    let reader = Reader::with_pages("jxl-kept", &pages).await;
    let opened = reader.open(vec![ProbedFormat::Jxl]).await;
    let first = reader.page(&opened, 0).await;
    pages[0] = INK_OVER_CLEAR_JXL.to_vec();
    write_book(&reader.comics.path().join(FOLDER).join(SERIES), &pages);
    let fresh = reader.fresh_router();
    fresh
        .open_book(&reader.library, opened.id, vec![ProbedFormat::Jxl])
        .await
        .unwrap();

    let again = fresh
        .respond(&reader.library, &format!("/{}", opened.pages[0].path))
        .await;

    assert!(
        matches!(
            first,
            Resource::Immutable {
                content_type: "image/jpeg",
                ..
            }
        ),
        "{first:?}"
    );
    assert_eq!(again, first);
}

#[tokio::test]
async fn fails_a_page_that_is_no_image() {
    let mut pages = portrait_pages(SEED);
    pages[1] = b"not an image of any kind".to_vec();
    let reader = Reader::with_pages("not-an-image", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 1).await;

    assert_eq!(resource, Resource::Failed);
}

#[tokio::test]
async fn refuses_a_page_whose_header_claims_more_pixels_than_a_webview_can_draw() {
    let mut pages = portrait_pages(SEED);
    pages[1] = gif_header(u16::MAX, u16::MAX);
    pages[2] = webp_header_only(16_384, 16_384);
    let reader = Reader::with_pages("hostile-header", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resources = [reader.page(&opened, 1).await, reader.page(&opened, 2).await];

    assert_eq!(resources, [Resource::Failed, Resource::Failed]);
}

#[tokio::test]
async fn serves_a_long_strip_as_it_is() {
    let strip = gif_header(1080, 30_000);
    let mut pages = portrait_pages(SEED);
    pages[1] = strip.clone();
    let reader = Reader::with_pages("long-strip", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 1).await;

    assert_eq!(resource, served("image/gif", strip));
}

#[tokio::test]
async fn serves_a_thumbnail_of_a_page_at_the_filmstrip_size_kept_on_disk_for_next_time() {
    let reader = Reader::with_book("page-thumbnail").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let thumbnail = format!("/{}", opened.pages[2].thumbnail);

    let first = reader.router.respond(&reader.library, &thumbnail).await;
    fs::remove_file(reader.book_path()).unwrap();
    let again = reader
        .fresh_router()
        .respond(&reader.library, &thumbnail)
        .await;

    let Resource::Immutable { content_type, body } = &first else {
        panic!("{first:?}");
    };
    assert_eq!(*content_type, "image/jpeg");
    assert_eq!(
        page_size(body).unwrap(),
        Size {
            width: 160,
            height: 240
        }
    );
    assert_eq!(again, first);
}

#[tokio::test]
async fn finds_no_thumbnail_of_a_page_of_a_revision_since_replaced() {
    let reader = Reader::with_book("page-thumbnail-replaced").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader
        .router
        .respond(
            &reader.library,
            &format!("/page-thumb/v1/{}/9/0", opened.id),
        )
        .await;

    assert_eq!(resource, Resource::NotFound);
}

#[tokio::test]
async fn serves_a_page_as_it_is_when_its_header_does_not_give_its_size() {
    let mut odd = page_jpeg(SEED, 1, PageShape::Portrait).unwrap();
    odd.insert(2, FILL_BYTE);
    let mut pages = portrait_pages(SEED);
    pages[1] = odd.clone();
    let reader = Reader::with_pages("unsized-page", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 1).await;

    assert!(page_size(&odd).is_err());
    assert_eq!(resource, served("image/jpeg", odd));
}

#[tokio::test]
async fn shrinks_a_jpeg_strip_with_more_pixels_than_a_webview_can_draw_to_half_its_size() {
    let mut pages = portrait_pages(SEED);
    pages[1] = strip_jpeg(800, 50_100).unwrap();
    let reader = Reader::with_stored_pages("long-jpeg-strip", &pages).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;

    let resource = reader.page(&opened, 1).await;

    let Resource::Immutable { content_type, body } = &resource else {
        panic!("{resource:?}");
    };
    assert_eq!(*content_type, "image/jpeg");
    assert_eq!(
        page_size(body).unwrap(),
        Size {
            width: 400,
            height: 25_050
        }
    );
}

#[tokio::test]
async fn returns_original_panel_rectangles_in_the_requested_order() {
    let left = PagePanelRect {
        x: 40,
        y: 40,
        width: 144,
        height: 520,
    };
    let right = PagePanelRect { x: 216, ..left };
    let page = SCAN
        .to_jpeg(|x, y| {
            if [left, right].iter().any(|panel| {
                (panel.x..panel.x + panel.width).contains(&x)
                    && (panel.y..panel.y + panel.height).contains(&y)
            }) {
                INK
            } else {
                PAPER
            }
        })
        .unwrap();
    let reader = Reader::with_pages("panel-order", &[page]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let path = opened.pages.first().unwrap().path;

    for (direction, ordered) in [
        (ReadingDirection::LeftToRight, vec![left, right]),
        (ReadingDirection::RightToLeft, vec![right, left]),
    ] {
        let result = reader
            .router
            .page_panels(&reader.library, PagePanelsRequest { path, direction })
            .await
            .unwrap();
        assert_eq!(
            result,
            Some(PagePanels::Panels {
                size: PORTRAIT,
                panels: ordered
            })
        );
    }
    assert_eq!(reader.library.book_read_time(opened.id).await.unwrap(), 0);
}

#[tokio::test]
async fn returns_whole_page_dimensions_for_uncertain_and_oversized_pages() {
    let flat = SCAN.to_jpeg(|_, _| INK).unwrap();
    let oversized = webp_header_only(16_384, 16_384);
    let reader = Reader::with_pages("whole-panel-page", &[flat, oversized]).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let sizes = [
        PORTRAIT,
        PageDimensions {
            width: 16_384,
            height: 16_384,
        },
    ];

    assert_eq!(opened.pages.len(), sizes.len());
    for (page, size) in opened.pages.iter().zip(sizes) {
        let request = PagePanelsRequest {
            path: page.path,
            direction: ReadingDirection::LeftToRight,
        };
        assert_eq!(
            reader
                .router
                .page_panels(&reader.library, request)
                .await
                .unwrap(),
            Some(PagePanels::WholePage { size })
        );
    }
}

#[tokio::test]
async fn rejects_panel_paths_outside_the_open_book_revision_and_page_range() {
    let reader = Reader::with_book("unavailable-panel-page").await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let whole = opened.pages.first().unwrap().path;
    let route = whole.to_string();
    let (book_revision, _) = route.rsplit_once('/').unwrap();
    let out_of_range = format!("{book_revision}/{PAGES}").parse().unwrap();
    let wrong_revision = format!("page/v1/{}/4294967295/0", opened.id)
        .parse()
        .unwrap();
    let request = |path| PagePanelsRequest {
        path,
        direction: ReadingDirection::LeftToRight,
    };
    assert_eq!(
        reader
            .fresh_router()
            .page_panels(&reader.library, request(whole))
            .await
            .unwrap(),
        None
    );

    for path in [
        out_of_range,
        wrong_revision,
        whole.cropped(PageCrop::Borders),
        whole.cropped(PageCrop::SideBorders),
    ] {
        assert_eq!(
            reader
                .router
                .page_panels(&reader.library, request(path))
                .await
                .unwrap(),
            None
        );
    }

    omnileaf_db::rusqlite::Connection::open(reader.home.path().join("library.sqlite"))
        .unwrap()
        .execute("UPDATE book_file SET rev = rev + 1", [])
        .unwrap();
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request(whole))
            .await
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn stops_analyzing_the_previous_book_after_switching_books() {
    let reader = Reader::with_books(
        "panel-book-switch",
        &[
            (BOOK, portrait_pages(SEED)),
            (NEXT_BOOK, portrait_pages(SEED + 1)),
        ],
    )
    .await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let next = opened.next.unwrap();
    let request = PagePanelsRequest {
        path: opened.pages.first().unwrap().path,
        direction: ReadingDirection::LeftToRight,
    };
    assert!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap()
            .is_some()
    );
    reader
        .router
        .open_book(&reader.library, next.id, NOTHING_UNDECODABLE)
        .await
        .unwrap();
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn a_failed_open_never_authorizes_the_attempted_book() {
    let reader = Reader::with_books(
        "failed-panel-open",
        &[
            (BOOK, portrait_pages(SEED)),
            (NEXT_BOOK, portrait_pages(SEED + 1)),
        ],
    )
    .await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let next = opened.next.unwrap();
    let request = |path| PagePanelsRequest {
        path,
        direction: ReadingDirection::LeftToRight,
    };
    let current = opened.pages.first().unwrap().path;
    let attempted = format!("page/v1/{}/1/0", next.id).parse().unwrap();
    fs::remove_file(
        reader
            .book_path()
            .with_file_name(format!("{NEXT_BOOK}.cbz")),
    )
    .unwrap();

    assert!(
        reader
            .router
            .open_book(&reader.library, next.id, NOTHING_UNDECODABLE)
            .await
            .is_err()
    );
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request(attempted))
            .await
            .unwrap(),
        None
    );
    assert!(
        reader
            .router
            .page_panels(&reader.library, request(current))
            .await
            .unwrap()
            .is_some()
    );
}

#[test]
fn panel_request_does_not_deserialize_filesystem_paths() {
    let invalid = serde_json::json!({
        "path": "/private/book.cbz",
        "direction": "leftToRight",
    });
    assert!(serde_json::from_value::<PagePanelsRequest>(invalid).is_err());
}

#[tokio::test]
async fn a_matching_close_revokes_panels_until_the_book_is_opened_again() {
    let reader = Reader::with_books(
        "panels-close",
        &[
            (BOOK, portrait_pages(SEED)),
            (NEXT_BOOK, portrait_pages(SEED + 1)),
        ],
    )
    .await;
    let book = reader.open(NOTHING_UNDECODABLE).await;
    let request = PagePanelsRequest {
        path: book.pages.first().unwrap().path,
        direction: ReadingDirection::LeftToRight,
    };
    assert!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap()
            .is_some()
    );
    reader
        .router
        .close_book(&reader.library, book.next.unwrap().id)
        .await
        .unwrap();
    assert!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap()
            .is_some()
    );
    reader.library.close_book(book.id).await.unwrap();
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap(),
        None
    );
    reader.open(NOTHING_UNDECODABLE).await;
    assert!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap()
            .is_some()
    );
}

#[tokio::test]
async fn a_late_close_cannot_revoke_a_new_opening_of_the_same_book() {
    let reader = Reader::with_book("panel-late-close").await;
    let first = reader.open(NOTHING_UNDECODABLE).await;
    let current = reader.open(NOTHING_UNDECODABLE).await;
    assert_ne!(first.generation, current.generation);
    let request = PagePanelsRequest {
        path: current.pages[0].path,
        direction: ReadingDirection::LeftToRight,
    };
    reader
        .library
        .close_book_opening(first.id, first.generation.unwrap())
        .await
        .unwrap();
    assert!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap()
            .is_some()
    );
    reader
        .library
        .close_book_opening(current.id, current.generation.unwrap())
        .await
        .unwrap();
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn folder_panels_describe_the_served_pixels_after_a_same_length_replacement() {
    let comics = ScratchFolder::new("panel-folder-served-comics");
    let folder = comics.path().join(FOLDER).join(SERIES).join(BOOK);
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join("001.jpg");
    let mut original = SCAN
        .to_jpeg(|x, y| {
            if (40..560).contains(&y) && ((40..184).contains(&x) || (216..360).contains(&x)) {
                INK
            } else {
                PAPER
            }
        })
        .unwrap();
    let mut replacement = SCAN.to_jpeg(|_, _| INK).unwrap();
    let length = original.len().max(replacement.len());
    original.resize(length, 0);
    replacement.resize(length, 0);
    fs::write(&path, &original).unwrap();
    let reader = Reader::over("panel-folder-served", comics).await;
    let opened = reader.open(NOTHING_UNDECODABLE).await;
    let request = PagePanelsRequest {
        path: opened.pages[0].path,
        direction: ReadingDirection::LeftToRight,
    };
    assert_eq!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap(),
        None
    );
    assert!(
        matches!(reader.page(&opened, 0).await, Resource::Volatile { body, .. } if body == original)
    );
    fs::write(path, replacement).unwrap();
    assert!(matches!(
        reader
            .router
            .page_panels(&reader.library, request)
            .await
            .unwrap(),
        Some(PagePanels::Panels { .. })
    ));
}
