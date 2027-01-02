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
    io::{self, Cursor, Read},
    path::{Path, PathBuf},
    sync::mpsc,
    time::Duration,
};

use omnileaf_engine::{
    CoverChoice, CoverPage, CoverPages, CoverPath, CoverPlacement, DetailEditId, DetailEdits,
    DetailField, DetailSubmission, Library, LibraryError, LibraryListing, LibrarySeries,
    LibraryUndoOutcome, PickedPicture, ReadingDirection, Resource, ResourceRouter, SeriesBook,
    SeriesBookListing, SeriesCoverError, SeriesId,
};
use omnileaf_imaging::{CoverCut, THUMBNAIL_WIDTH, draw_cover, thumbnail};
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, cbz, page_jpeg, page_png};
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
const SERIES_03: &str = "Sample Series 03";
const MANGA: &str = "<ComicInfo><Manga>YesAndRightToLeft</Manga></ComicInfo>";
const PAGES: usize = 3;
const IN_ORDER: [u32; PAGES] = [0, 1, 2];
const AN_HOUR: Duration = Duration::from_hours(1);
const SEED: u64 = 31;
const OTHER_SEED: u64 = 32;
const PICTURE_SEED: u64 = 40;
const MOST_BYTES: usize = 1024 * 1024;
const PLACEMENT: CoverPlacement = CoverPlacement {
    left: 100_000,
    top: 50_000,
    width: 500_000,
};
const CUT: CoverCut = CoverCut {
    left: 0.1,
    top: 0.05,
    width: 0.5,
};
const OUTSIDE: CoverPlacement = CoverPlacement {
    left: 600_000,
    ..PLACEMENT
};

struct Shelf {
    library: Library,
    router: ResourceRouter,
    comics: ScratchFolder,
    _home: ScratchFolder,
}

impl Shelf {
    async fn new(name: &str) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        write_book(&book_in(comics.path(), SERIES_01), SEED);
        write_book(&book_in(comics.path(), SERIES_02), OTHER_SEED);
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        let router = ResourceRouter::open(&home.path().join("cache")).unwrap();
        Self {
            library,
            router,
            comics,
            _home: home,
        }
    }

    async fn listed(&self, title: &str) -> LibrarySeries {
        let page = self
            .library
            .series(LibraryListing::default(), None)
            .await
            .unwrap();
        page.series
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
    }

    async fn series(&self) -> SeriesId {
        self.listed(SERIES_01).await.id
    }

    async fn cover(&self) -> CoverPath {
        self.listed(SERIES_01).await.cover.unwrap()
    }

    async fn book(&self, title: &str) -> SeriesBook {
        let series = self.listed(title).await.id;
        let page = self
            .library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap();
        page.books.into_iter().next().unwrap()
    }

    async fn cover_pages(&self, title: &str) -> CoverPages {
        let book = self.book(title).await.id;
        self.router.cover_pages(&self.library, book).await.unwrap()
    }

    async fn pages(&self, title: &str) -> Vec<CoverPage> {
        match self.cover_pages(title).await {
            CoverPages::Listed { pages, .. } => pages,
            CoverPages::OutOfReach => Vec::new(),
        }
    }

    async fn reading_direction(&self, title: &str) -> Option<ReadingDirection> {
        match self.cover_pages(title).await {
            CoverPages::Listed {
                reading_direction, ..
            } => reading_direction,
            CoverPages::OutOfReach => None,
        }
    }

    async fn serve(&self, path: impl ToString) -> Resource {
        let path = format!("/{}", path.to_string());
        self.router.respond(&self.library, &path).await
    }

    async fn has_chosen_cover(&self) -> [bool; 2] {
        let series = self.series().await;
        [
            self.library
                .series_overview(series)
                .await
                .unwrap()
                .has_chosen_cover,
            self.library
                .series_details(series)
                .await
                .unwrap()
                .has_chosen_cover,
        ]
    }

    async fn pick(&self) -> PickedPicture {
        self.router
            .hold_cover_picture(self.router.begin_cover_pick(), Cursor::new(picture()))
            .await
            .unwrap()
    }

    async fn submission(&self, cover: CoverChoice) -> DetailSubmission {
        let editor: DetailEditId = self
            .library
            .begin_detail_edit(self.series().await)
            .await
            .unwrap();
        DetailSubmission {
            editor,
            revision: 1,
            edits: DetailEdits {
                title: None,
                people: None,
                tags: None,
                summary: Some("An edited summary.".to_owned()),
                is_marked_adult: false,
            },
            fields: vec![DetailField::Summary],
            cover: Some(cover),
        }
    }

    async fn summary(&self) -> Option<String> {
        let series = self.series().await;
        let details = self.library.series_details(series).await.unwrap();
        details.summary.edited
    }
}

fn book_in(comics: &Path, series: &str) -> PathBuf {
    comics.join(series).join(format!("{series} v01.cbz"))
}

fn page(seed: u64, index: u32) -> Vec<u8> {
    page_jpeg(seed, index, PageShape::Portrait).unwrap()
}

fn picture() -> Vec<u8> {
    page_png(PICTURE_SEED, 0, PageShape::Portrait).unwrap()
}

fn write_book(path: &Path, seed: u64) {
    write_pages(path, seed, IN_ORDER);
}

fn write_pages(path: &Path, seed: u64, order: [u32; PAGES]) {
    write_packed(path, &pages_of(seed, order), Compression::Stored);
}

fn pages_of(seed: u64, order: [u32; PAGES]) -> Vec<ArchiveEntry> {
    order
        .into_iter()
        .zip(1..)
        .map(|(index, place)| ArchiveEntry {
            name: format!("{place:03}.jpg"),
            bytes: page(seed, index),
        })
        .collect()
}

/// Writes the files of a book in the packing given, which its ID doesn't tell.
fn write_packed(path: &Path, entries: &[ArchiveEntry], compression: Compression) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, cbz(entries, compression).unwrap()).unwrap();
}

fn shown_from(image: &[u8]) -> Resource {
    let cover = draw_cover(image, CUT, MOST_BYTES).unwrap().jpeg;
    Resource::Immutable {
        content_type: "image/jpeg",
        body: thumbnail(&cover, THUMBNAIL_WIDTH).unwrap().jpeg,
    }
}

#[tokio::test]
async fn shows_a_series_by_a_part_of_a_page_until_it_is_undone() {
    let shelf = Shelf::new("cover-page-chosen").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let chosen = CoverChoice::Page {
        page: shelf.pages(SERIES_01).await[1].path,
        placement: PLACEMENT,
    };

    let undo = shelf
        .router
        .change_series_cover(&shelf.library, series, chosen)
        .await
        .unwrap()
        .unwrap();
    let again = shelf
        .router
        .change_series_cover(&shelf.library, series, chosen)
        .await
        .unwrap();

    assert!(again.is_none());
    assert_eq!(
        shelf.serve(shelf.cover().await).await,
        shown_from(&page(SEED, 1))
    );
    assert_eq!(shelf.has_chosen_cover().await, [true; 2]);
    assert_eq!(
        shelf.library.undo_library_change(undo).await.unwrap(),
        LibraryUndoOutcome::Restored
    );
    assert_eq!(shelf.cover().await, original);
    assert_eq!(shelf.has_chosen_cover().await, [false; 2]);
}

#[tokio::test]
async fn goes_back_to_the_original_cover_and_undoes_that_too() {
    let shelf = Shelf::new("cover-original").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let change = |choice| {
        shelf
            .router
            .change_series_cover(&shelf.library, series, choice)
    };
    let nothing_to_change = change(CoverChoice::Original).await.unwrap();
    let picked = shelf.pick().await;
    change(CoverChoice::Picture {
        picture: picked.path,
        placement: PLACEMENT,
    })
    .await
    .unwrap();
    let chosen = shelf.cover().await;

    let undo = change(CoverChoice::Original).await.unwrap().unwrap();
    let after = shelf.cover().await;
    shelf.library.undo_library_change(undo).await.unwrap();

    assert!(nothing_to_change.is_none());
    assert_eq!(after, original);
    assert_ne!(chosen, original);
    assert_eq!(shelf.cover().await, chosen);
    assert_eq!(shelf.serve(chosen).await, shown_from(&picture()));
}

#[tokio::test]
async fn lists_the_pages_of_a_book_nobody_opened_and_serves_them() {
    let shelf = Shelf::new("cover-pages").await;

    let pages = shelf.pages(SERIES_01).await;

    assert_eq!(pages.len(), 3);
    for (index, listed) in (0..).zip(&pages) {
        let whole = shelf.serve(listed.path).await;
        let small = shelf.serve(listed.thumbnail).await;
        assert!(
            matches!(whole, Resource::Immutable { body, .. } if body == page(SEED, index)),
            "{index}"
        );
        assert!(matches!(small, Resource::Immutable { .. }), "{small:?}");
    }
}

#[tokio::test]
async fn tells_which_way_a_book_nobody_opened_says_it_reads() {
    let shelf = Shelf::new("cover-pages-direction").await;
    let comic_info = ArchiveEntry {
        name: "ComicInfo.xml".to_owned(),
        bytes: MANGA.as_bytes().to_vec(),
    };
    let entries: Vec<ArchiveEntry> = pages_of(PICTURE_SEED, IN_ORDER)
        .into_iter()
        .chain([comic_info])
        .collect();
    write_packed(
        &book_in(shelf.comics.path(), SERIES_03),
        &entries,
        Compression::Stored,
    );
    shelf.library.rescan_folders().await.unwrap();

    let directions = [
        shelf.reading_direction(SERIES_01).await,
        shelf.reading_direction(SERIES_03).await,
    ];

    assert_eq!(directions, [None, Some(ReadingDirection::RightToLeft)]);
}

#[tokio::test]
async fn says_the_pages_of_a_book_are_out_of_reach_while_its_file_is_gone() {
    let shelf = Shelf::new("cover-pages-away").await;
    let file = book_in(shelf.comics.path(), SERIES_01);
    let aside = shelf.comics.path().join("aside");
    fs::rename(&file, &aside).unwrap();

    let while_gone = shelf.cover_pages(SERIES_01).await;
    fs::rename(&aside, &file).unwrap();

    assert_eq!(while_gone, CoverPages::OutOfReach);
    assert_eq!(shelf.pages(SERIES_01).await.len(), 3);
}

#[tokio::test]
async fn writes_nothing_for_a_page_that_changed_or_belongs_to_another_series() {
    let shelf = Shelf::new("cover-page-stale").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let of_another = shelf.pages(SERIES_02).await[0].path;
    let listed = shelf.pages(SERIES_01).await[0].path;
    let past_the_last = listed.to_string().replace("/0", "/99");

    let mut refused = Vec::new();
    for page in [
        of_another,
        serde_json::from_value(past_the_last.into()).unwrap(),
    ] {
        let choice = CoverChoice::Page {
            page,
            placement: PLACEMENT,
        };
        refused.push(
            shelf
                .router
                .change_series_cover(&shelf.library, series, choice)
                .await,
        );
    }

    assert!(matches!(
        refused[0],
        Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
    ));
    assert!(matches!(refused[1], Err(SeriesCoverError::Page(_))));
    assert_eq!(shelf.cover().await, original);
}

#[tokio::test]
async fn refuses_a_page_listed_before_its_book_was_written_anew() {
    let shelf = Shelf::new("cover-page-rewritten").await;
    let series = shelf.series().await;
    let listed = shelf.pages(SERIES_01).await[0].path;
    write_book(&book_in(shelf.comics.path(), SERIES_01), PICTURE_SEED);
    shelf.library.rescan_folders().await.unwrap();

    let changed = shelf
        .router
        .change_series_cover(
            &shelf.library,
            series,
            CoverChoice::Page {
                page: listed,
                placement: PLACEMENT,
            },
        )
        .await;

    assert!(matches!(
        changed,
        Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
    ));
    assert_eq!(shelf.has_chosen_cover().await, [false; 2]);
}

#[tokio::test]
async fn refuses_a_page_of_a_file_replaced_since_it_was_listed_and_not_scanned_again() {
    let shelf = Shelf::new("cover-page-replaced").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let book = shelf.book(SERIES_01).await.id;
    let choice = CoverChoice::Page {
        page: shelf.pages(SERIES_01).await[0].path,
        placement: PLACEMENT,
    };
    let submission = shelf.submission(choice).await;
    write_book(&book_in(shelf.comics.path(), SERIES_01), PICTURE_SEED);

    let listed = shelf.router.cover_pages(&shelf.library, book).await;
    let changed = shelf
        .router
        .change_series_cover(&shelf.library, series, choice)
        .await;
    let saved = shelf
        .library
        .edit_series_details_undoable(Some(&shelf.router), series, submission)
        .await;

    for refused in [listed.map(drop), changed.map(drop), saved.map(drop)] {
        assert!(
            matches!(
                refused,
                Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
            ),
            "{refused:?}"
        );
    }
    assert_eq!(shelf.cover().await, original);
    assert_eq!(shelf.summary().await, None);
}

fn turn_round(path: &Path) {
    write_pages(path, SEED, [2, 1, 0]);
}

/// Gives a file another date and leaves what it holds alone, as copying it back does.
fn date_anew(path: &Path) {
    let file = fs::File::options().write(true).open(path).unwrap();
    let modified = file.metadata().unwrap().modified().unwrap();
    file.set_modified(modified + AN_HOUR).unwrap();
}

/// Turns the pages round in a file of another size that says it is as old as before.
fn repack_as_old(path: &Path) {
    let before = path.metadata().unwrap();
    write_packed(path, &pages_of(SEED, [2, 1, 0]), Compression::Deflated);
    let file = fs::File::options().write(true).open(path).unwrap();
    file.set_modified(before.modified().unwrap()).unwrap();
    assert_ne!(file.metadata().unwrap().len(), before.len());
}

#[tokio::test]
async fn takes_no_page_of_a_file_changed_since_the_scan_until_it_is_scanned_again() {
    let changes: [(_, fn(&Path), _); 3] = [
        (SERIES_01, turn_round, page(SEED, 2)),
        (SERIES_02, date_anew, page(OTHER_SEED, 0)),
        (SERIES_01, repack_as_old, page(SEED, 2)),
    ];
    for (title, change, first_page_now) in changes {
        let shelf = Shelf::new("cover-page-reordered").await;
        let (series, book) = (shelf.listed(title).await.id, shelf.book(title).await.id);
        let choice = |page| CoverChoice::Page {
            page,
            placement: PLACEMENT,
        };
        let shown_before = shelf.pages(title).await[0].path;

        change(&book_in(shelf.comics.path(), title));
        let refused = [
            shelf
                .router
                .change_series_cover(&shelf.library, series, choice(shown_before))
                .await
                .map(drop),
            shelf
                .router
                .cover_pages(&shelf.library, book)
                .await
                .map(drop),
        ];
        let overview = shelf.library.series_overview(series).await.unwrap();
        shelf.library.rescan_folders().await.unwrap();
        let shown_now = shelf.pages(title).await[0].path;
        let served = shelf.serve(shown_now).await;
        shelf
            .router
            .change_series_cover(&shelf.library, series, choice(shown_now))
            .await
            .unwrap();

        for refused in refused {
            assert!(
                matches!(
                    refused,
                    Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
                ),
                "{title}: {refused:?}"
            );
        }
        assert!(!overview.has_chosen_cover, "{title}");
        assert!(
            matches!(served, Resource::Immutable { body, .. } if body == first_page_now),
            "{title}"
        );
        let cover = shelf.listed(title).await.cover.unwrap();
        assert_eq!(
            shelf.serve(cover).await,
            shown_from(&first_page_now),
            "{title}"
        );
    }
}

#[tokio::test]
async fn takes_no_page_of_a_folder_whose_pages_changed_places_since_the_scan() {
    const PAGE_BYTES: usize = 512 * 1024;
    let shelf = Shelf::new("cover-page-renamed").await;
    let folder = shelf.comics.path().join(SERIES_03).join("v01");
    fs::create_dir_all(&folder).unwrap();
    let at = |place: u32| folder.join(format!("{place:03}.jpg"));
    for place in 1..=4 {
        let mut of_one_size = page(PICTURE_SEED, place);
        assert!(of_one_size.len() < PAGE_BYTES);
        of_one_size.resize(PAGE_BYTES, 0);
        fs::write(at(place), of_one_size).unwrap();
    }
    shelf.library.rescan_folders().await.unwrap();
    let series = shelf.listed(SERIES_03).await.id;
    let choice = CoverChoice::Page {
        page: shelf.pages(SERIES_03).await[1].path,
        placement: PLACEMENT,
    };

    for (from, to) in [(2, 5), (3, 2), (5, 3)] {
        fs::rename(at(from), at(to)).unwrap();
    }
    let changed = shelf
        .router
        .change_series_cover(&shelf.library, series, choice)
        .await
        .map(drop);

    assert!(
        matches!(
            changed,
            Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
        ),
        "{changed:?}"
    );
}

#[tokio::test]
async fn says_a_page_is_out_of_reach_while_its_file_is_gone() {
    let shelf = Shelf::new("cover-page-away").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let choice = CoverChoice::Page {
        page: shelf.pages(SERIES_01).await[0].path,
        placement: PLACEMENT,
    };
    let submission = shelf.submission(choice).await;
    let file = book_in(shelf.comics.path(), SERIES_01);
    let aside = shelf.comics.path().join("aside");
    fs::rename(&file, &aside).unwrap();

    let changed = shelf
        .router
        .change_series_cover(&shelf.library, series, choice)
        .await;
    let saved = shelf
        .library
        .edit_series_details_undoable(Some(&shelf.router), series, submission)
        .await;
    let while_gone = (shelf.cover().await, shelf.summary().await);
    fs::rename(&aside, &file).unwrap();
    let once_back = shelf
        .router
        .change_series_cover(&shelf.library, series, choice)
        .await;

    for refused in [changed.map(drop), saved.map(drop)] {
        assert!(
            matches!(refused, Err(SeriesCoverError::OutOfReach)),
            "{refused:?}"
        );
    }
    assert_eq!(while_gone, (original, None));
    assert!(matches!(once_back, Ok(Some(_))));
}

#[tokio::test]
async fn tells_a_book_it_cannot_read_apart_from_one_out_of_reach() {
    let shelf = Shelf::new("cover-pages-damaged").await;
    let book = shelf.book(SERIES_01).await.id;
    fs::write(book_in(shelf.comics.path(), SERIES_01), b"a text").unwrap();

    let listed = shelf.router.cover_pages(&shelf.library, book).await;

    assert!(
        matches!(listed, Err(SeriesCoverError::Page(_))),
        "{listed:?}"
    );
}

#[tokio::test]
async fn holds_a_picked_picture_until_it_is_used() {
    let shelf = Shelf::new("cover-picture").await;
    let series = shelf.series().await;
    let picked = shelf.pick().await;
    let change = |placement| {
        let choice = CoverChoice::Picture {
            picture: picked.path,
            placement,
        };
        shelf
            .router
            .change_series_cover(&shelf.library, series, choice)
    };

    let served = shelf.serve(String::from(picked.path)).await;
    let misplaced = change(OUTSIDE).await;
    let changed = change(PLACEMENT).await;
    let once_used = change(PLACEMENT).await;

    assert_eq!(
        (picked.width, picked.height),
        (PageShape::Portrait.width(), PageShape::Portrait.height())
    );
    assert!(
        matches!(
            served,
            Resource::Volatile {
                content_type: "image/jpeg",
                ..
            }
        ),
        "{served:?}"
    );
    assert!(matches!(misplaced, Err(SeriesCoverError::Placement(_))));
    assert!(changed.unwrap().is_some());
    assert!(matches!(once_used, Err(SeriesCoverError::PictureGone)));
    assert_eq!(
        shelf.serve(shelf.cover().await).await,
        shown_from(&picture())
    );
}

#[tokio::test]
async fn lets_go_of_a_picked_picture_when_told_and_not_when_another_is_picked() {
    let shelf = Shelf::new("cover-picture-let-go").await;
    let first = shelf.pick().await;
    let second = shelf.pick().await;
    shelf.router.forget_cover_picture(second.path);
    let after_another = [
        shelf.serve(String::from(first.path)).await,
        shelf.serve(String::from(second.path)).await,
    ];

    shelf.router.forget_cover_picture(first.path);
    let forgotten = shelf.serve(String::from(first.path)).await;
    let third = shelf.pick().await;
    shelf.router.forget_cover_pictures();
    let with_every_other = shelf.serve(String::from(third.path)).await;

    assert!(matches!(after_another[0], Resource::Volatile { .. }));
    assert_eq!(after_another[1], Resource::NotFound);
    assert_eq!(
        [forgotten, with_every_other],
        [Resource::NotFound, Resource::NotFound]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn lets_go_of_the_first_picture_before_it_reads_the_third() {
    struct Waiting(mpsc::Sender<()>, mpsc::Receiver<()>);
    impl Read for Waiting {
        fn read(&mut self, _buffer: &mut [u8]) -> io::Result<usize> {
            self.0.send(()).map_err(io::Error::other)?;
            self.1.recv().map_err(io::Error::other)?;
            Ok(0)
        }
    }
    let shelf = Shelf::new("cover-picture-third").await;
    let first = shelf.pick().await;
    let second = shelf.pick().await;
    let (reading, is_reading) = mpsc::channel();
    let (go_on, may_go_on) = mpsc::channel();

    let third = shelf
        .router
        .hold_cover_picture(shelf.router.begin_cover_pick(), Waiting(reading, may_go_on));
    let while_reading = async {
        tokio::task::block_in_place(|| is_reading.recv()).unwrap();
        let served = [
            shelf.serve(String::from(first.path)).await,
            shelf.serve(String::from(second.path)).await,
        ];
        go_on.send(()).unwrap();
        served
    };
    let (third, while_reading) = tokio::join!(third, while_reading);

    assert_eq!(while_reading[0], Resource::NotFound);
    assert!(matches!(while_reading[1], Resource::Volatile { .. }));
    assert!(matches!(third, Err(SeriesCoverError::Draw(_))));
}

#[tokio::test]
async fn tells_a_page_of_a_kind_no_cover_is_drawn_from() {
    let kinds: [(&str, &[u8]); 3] = [
        ("gif", b"GIF89a\x01\0\x01\0\0\0\0;"),
        (
            "bmp",
            b"BM\x1e\0\0\0\0\0\0\0\x1a\0\0\0\x0c\0\0\0\x01\0\x01\0\x01\0\x18\0\0\0\0\0",
        ),
        ("avif", b"\0\0\0\x1cftypavif\0\0\0\0avifmif1miaf"),
    ];
    let shelf = Shelf::new("cover-page-kinds").await;
    let series = shelf.series().await;
    let change = |page| {
        let choice = CoverChoice::Page {
            page,
            placement: PLACEMENT,
        };
        shelf
            .router
            .change_series_cover(&shelf.library, series, choice)
    };

    for (kind, bytes) in kinds {
        let entry = |name: String, bytes: &[u8]| ArchiveEntry {
            name,
            bytes: bytes.to_vec(),
        };
        let entries = [
            entry(format!("001.{kind}"), bytes),
            entry("002.jpg".to_owned(), b"a text"),
        ];
        let book = cbz(&entries, Compression::Stored).unwrap();
        fs::write(book_in(shelf.comics.path(), SERIES_01), book).unwrap();
        shelf.library.rescan_folders().await.unwrap();
        let pages = shelf.pages(SERIES_01).await;

        let refused = change(pages[0].path).await;
        let unreadable = change(pages[1].path).await;

        assert!(
            matches!(refused, Err(SeriesCoverError::PageKindUnsupported { .. })),
            "{kind}"
        );
        assert!(matches!(unreadable, Err(SeriesCoverError::Draw(_))));
    }
    assert_eq!(shelf.has_chosen_cover().await, [false; 2]);
}

#[tokio::test]
async fn tells_a_picture_it_cannot_use_apart_from_another_failure() {
    struct Broken;
    impl Read for Broken {
        fn read(&mut self, _buffer: &mut [u8]) -> io::Result<usize> {
            Err(io::ErrorKind::BrokenPipe.into())
        }
    }
    let shelf = Shelf::new("cover-picture-unusable").await;
    let hold = |picture: Box<dyn Read + Send>| {
        shelf
            .router
            .hold_cover_picture(shelf.router.begin_cover_pick(), picture)
    };

    let not_a_picture = hold(Box::new(Cursor::new(b"a text".to_vec()))).await;
    let endless = hold(Box::new(io::repeat(0))).await;
    let broken = hold(Box::new(Broken)).await;

    assert!(matches!(not_a_picture, Err(SeriesCoverError::Draw(_))));
    assert!(matches!(
        endless,
        Err(SeriesCoverError::PictureTooLarge { .. })
    ));
    assert!(matches!(broken, Err(SeriesCoverError::PictureUnread(_))));
    assert!(
        [not_a_picture, endless, broken]
            .into_iter()
            .all(|refused| refused.unwrap_err().is_unusable_picture())
    );
    assert!(!SeriesCoverError::PictureGone.is_unusable_picture());
}

#[tokio::test]
async fn saves_a_cover_with_the_details_beside_it_in_one_step() {
    let shelf = Shelf::new("cover-with-details").await;
    let (series, original) = (shelf.series().await, shelf.cover().await);
    let submission = shelf
        .submission(CoverChoice::Picture {
            picture: shelf.pick().await.path,
            placement: PLACEMENT,
        })
        .await;
    let save = || {
        shelf
            .library
            .edit_series_details_undoable(Some(&shelf.router), series, submission.clone())
    };

    let undo = save().await.unwrap().unwrap();
    let sent_again = save().await.unwrap().unwrap();

    assert!(undo == sent_again);
    assert_eq!(shelf.summary().await.as_deref(), Some("An edited summary."));
    assert_eq!(
        shelf.serve(shelf.cover().await).await,
        shown_from(&picture())
    );
    shelf.library.undo_library_change(undo).await.unwrap();
    assert_eq!(shelf.summary().await, None);
    assert_eq!(shelf.cover().await, original);
}

#[tokio::test]
async fn saves_no_details_beside_a_cover_it_cannot_save() {
    let shelf = Shelf::new("cover-with-details-refused").await;
    let series = shelf.series().await;
    let submission = shelf
        .submission(CoverChoice::Page {
            page: shelf.pages(SERIES_02).await[0].path,
            placement: PLACEMENT,
        })
        .await;

    let closed = shelf
        .library
        .edit_series_details_undoable(None, series, submission.clone())
        .await;
    let refused = shelf
        .library
        .edit_series_details_undoable(Some(&shelf.router), series, submission)
        .await;

    assert!(matches!(
        refused,
        Err(SeriesCoverError::Library(LibraryError::CoverPageGone))
    ));
    assert!(matches!(closed, Err(SeriesCoverError::CoversClosed)));
    assert_eq!(shelf.summary().await, None);
}
