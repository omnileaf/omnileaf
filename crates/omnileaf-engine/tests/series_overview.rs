#![expect(
    clippy::unwrap_used,
    reason = "each test opens its own library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests need scratch folders but none of the files support can put in them"
)]
mod support;

use std::{fs, path::PathBuf};

use omnileaf_engine::{
    BookReading, BooksShown, Changed, ClearedBookmarks, DetailEdits, FileFate, FolderKind, Library,
    LibraryError, LibraryListing, ReadMark, RemovalTarget, SeriesBook, SeriesBookListing, SeriesId,
    SeriesShown, ShownOnDisk, SortDirection,
};
use omnileaf_testkit::{SAMPLE_LIBRARY_NAME, write_sample_library};
use support::{FixedClock, ScratchFolder};

const FIRST_SERIES: &str = "Sample Series 01";
const ADDED_AT_MS: i64 = 1_790_000_000_000;

struct SampleLibrary {
    library: Library,
    comics: ScratchFolder,
    _home: ScratchFolder,
}

impl SampleLibrary {
    async fn open(name: &str) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        write_sample_library(comics.path()).unwrap();
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().join(SAMPLE_LIBRARY_NAME))
            .await
            .unwrap();
        Self {
            library,
            comics,
            _home: home,
        }
    }

    async fn series_named(&self, title: &str) -> SeriesId {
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

    fn series_folder(&self, title: &str) -> PathBuf {
        self.comics.path().join(SAMPLE_LIBRARY_NAME).join(title)
    }

    async fn empty_by_a_rescan(&self, title: &str) {
        for file in fs::read_dir(self.series_folder(title)).unwrap() {
            fs::remove_file(file.unwrap().path()).unwrap();
        }
        self.rescan().await;
    }

    async fn remove_folder_by_a_rescan(&self, title: &str) {
        fs::remove_dir_all(self.series_folder(title)).unwrap();
        self.rescan().await;
    }

    async fn rescan(&self) {
        let folders = self.library.folders(None).await.unwrap().folders;
        let linked = folders
            .into_iter()
            .find(|folder| folder.kind == FolderKind::Linked)
            .unwrap();
        self.library.rescan_folder(linked.id).await.unwrap();
    }

    async fn books(&self, series: SeriesId) -> Vec<SeriesBook> {
        self.listed_books(series, SeriesBookListing::default())
            .await
    }

    async fn listed_books(&self, series: SeriesId, listing: SeriesBookListing) -> Vec<SeriesBook> {
        self.library
            .series_books(series, listing, None)
            .await
            .unwrap()
            .books
    }
}

fn titles_and_readings(books: &[SeriesBook]) -> Vec<(&str, BookReading)> {
    books
        .iter()
        .map(|book| (book.title.as_str(), book.reading))
        .collect()
}

#[tokio::test]
async fn sums_up_a_series_with_its_cover_folder_and_first_book_up_next() {
    let sample = SampleLibrary::open("overview-of-new-series").await;
    let series = sample.series_named(FIRST_SERIES).await;

    let overview = sample.library.series_overview(series).await.unwrap();

    let up_next = overview.up_next.unwrap();
    assert_eq!(
        (
            overview.title.as_str(),
            overview.book_count,
            overview.read_count,
            overview.cover.is_some(),
            overview.folder.as_deref(),
            up_next.title.as_str(),
            up_next.reading,
        ),
        (
            FIRST_SERIES,
            3,
            0,
            true,
            Some(SAMPLE_LIBRARY_NAME),
            "Sample Series 01 v01",
            BookReading::NotStarted,
        )
    );
}

#[tokio::test]
async fn lists_a_series_books_in_order_with_when_each_was_added() {
    let sample = SampleLibrary::open("books-of-series").await;
    let series = sample.series_named(FIRST_SERIES).await;

    let books = sample.books(series).await;

    let listed: Vec<(&str, i64, BookReading)> = books
        .iter()
        .map(|book| (book.title.as_str(), book.added_at_ms, book.reading))
        .collect();
    assert_eq!(
        listed,
        [
            ("Sample Series 01 v01", ADDED_AT_MS, BookReading::NotStarted),
            ("Sample Series 01 v02", ADDED_AT_MS, BookReading::NotStarted),
            ("Sample Series 01 v03", ADDED_AT_MS, BookReading::NotStarted),
        ]
    );
}

#[tokio::test]
async fn lists_each_series_book_and_the_book_up_next_with_its_own_cover() {
    let sample = SampleLibrary::open("series-book-covers").await;
    let series = sample.series_named(FIRST_SERIES).await;

    let books = sample.books(series).await;
    let overview = sample.library.series_overview(series).await.unwrap();

    let is_own_cover = |book: &SeriesBook| {
        book.cover.is_some_and(|cover| {
            cover
                .to_string()
                .starts_with(&format!("thumb/v1/{}/", book.id))
        })
    };
    assert_eq!(
        (
            books.iter().map(is_own_cover).collect::<Vec<_>>(),
            overview.up_next.as_ref().map(is_own_cover),
        ),
        (vec![true, true, true], Some(true))
    );
}

#[tokio::test]
async fn lists_only_a_series_books_not_read_the_other_way_round_numbered_by_place() {
    let sample = SampleLibrary::open("unread-books-reversed").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    sample
        .library
        .mark_books(vec![books[1].id], ReadMark::Read)
        .await
        .unwrap();
    let unread_reversed = SeriesBookListing {
        shown: BooksShown::Unread,
        direction: SortDirection::Descending,
        ..SeriesBookListing::default()
    };

    let listed = sample.listed_books(series, unread_reversed).await;

    let numbered: Vec<(&str, u32)> = listed
        .iter()
        .map(|book| (book.title.as_str(), book.position))
        .collect();
    assert_eq!(
        numbered,
        [("Sample Series 01 v03", 3), ("Sample Series 01 v01", 1)]
    );
}

#[tokio::test]
async fn lists_the_books_with_a_bookmarked_page_and_counts_them_in_the_overview() {
    let sample = SampleLibrary::open("bookmarked-books").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    sample
        .library
        .bookmark_pages(books[2].id, vec![0, 3], true)
        .await
        .unwrap();
    let bookmarked = SeriesBookListing {
        shown: BooksShown::Bookmarked,
        ..SeriesBookListing::default()
    };

    let listed = sample.listed_books(series, bookmarked).await;
    let overview = sample.library.series_overview(series).await.unwrap();

    assert_eq!(
        (
            listed
                .iter()
                .map(|book| (book.id, book.is_bookmarked))
                .collect::<Vec<_>>(),
            overview.bookmark_count
        ),
        (vec![(books[2].id, true)], 1)
    );
}

#[tokio::test]
async fn tells_a_bookmarked_first_page_apart_from_bookmarks_on_other_pages() {
    let sample = SampleLibrary::open("first-page-bookmarks").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    sample
        .library
        .bookmark_pages(books[0].id, vec![0], true)
        .await
        .unwrap();
    sample
        .library
        .bookmark_pages(books[1].id, vec![2, 5], true)
        .await
        .unwrap();

    let listed = sample
        .listed_books(series, SeriesBookListing::default())
        .await;

    assert_eq!(
        listed
            .iter()
            .take(3)
            .map(|book| (book.is_bookmarked, book.is_first_page_bookmarked))
            .collect::<Vec<_>>(),
        [(true, true), (true, false), (false, false)]
    );
}

#[tokio::test]
async fn lists_no_book_as_bookmarked_once_every_bookmark_was_taken_off() {
    let sample = SampleLibrary::open("bookmarks-taken-off").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    let book = books[0].id;
    sample
        .library
        .bookmark_pages(book, vec![1, 2], true)
        .await
        .unwrap();
    sample
        .library
        .bookmark_pages(book, vec![1, 2], false)
        .await
        .unwrap();
    let bookmarked = SeriesBookListing {
        shown: BooksShown::Bookmarked,
        ..SeriesBookListing::default()
    };

    let listed = sample.listed_books(series, bookmarked).await;

    assert!(listed.is_empty());
}

#[tokio::test]
async fn takes_every_bookmark_off_the_books_asked_for_and_gives_the_pages_cleared_in_each() {
    let sample = SampleLibrary::open("bookmarks-cleared").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    sample
        .library
        .bookmark_pages(books[0].id, vec![0, 1], true)
        .await
        .unwrap();
    sample
        .library
        .set_bookmark_note(books[1].id, 2, "Example".to_owned())
        .await
        .unwrap();
    sample
        .library
        .bookmark_pages(books[2].id, vec![0], true)
        .await
        .unwrap();

    let cleared = sample
        .library
        .clear_bookmarks(vec![books[0].id, books[1].id, books[0].id])
        .await
        .unwrap();

    let bookmarked = SeriesBookListing {
        shown: BooksShown::Bookmarked,
        ..SeriesBookListing::default()
    };
    let left = sample.listed_books(series, bookmarked).await;
    assert!(
        sample
            .library
            .bookmark_notes(books[1].id)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        (cleared, left.iter().map(|book| book.id).collect::<Vec<_>>()),
        (
            vec![
                ClearedBookmarks {
                    book: books[0].id,
                    pages: vec![0, 1],
                },
                ClearedBookmarks {
                    book: books[1].id,
                    pages: vec![2],
                },
            ],
            vec![books[2].id]
        )
    );
}

#[tokio::test]
async fn finds_no_series_by_a_creator_no_book_names() {
    let sample = SampleLibrary::open("creator-series").await;

    let found = sample
        .library
        .creator_series("Author A".to_owned())
        .await
        .unwrap();

    assert_eq!(found, Vec::new());
}

#[tokio::test]
async fn refuses_an_overview_of_a_series_the_library_does_not_hold() {
    let elsewhere = SampleLibrary::open("overview-of-missing-series").await;
    let series = elsewhere.series_named(FIRST_SERIES).await;
    let home = ScratchFolder::new("overview-of-missing-series-empty-home");
    let empty = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();

    let outcome = empty.series_overview(series).await;

    assert!(
        matches!(outcome, Err(LibraryError::SeriesNotFound { id }) if id == series),
        "{outcome:?}"
    );
}

#[tokio::test]
async fn sums_up_a_series_whose_books_left_its_folder_with_no_books_cover_or_up_next() {
    let sample = SampleLibrary::open("overview-of-emptied-series").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample.empty_by_a_rescan(FIRST_SERIES).await;

    let overview = sample.library.series_overview(series).await.unwrap();

    assert_eq!(
        (
            overview.title.as_str(),
            overview.book_count,
            overview.cover,
            overview.up_next,
        ),
        (FIRST_SERIES, 0, None, None)
    );
}

#[tokio::test]
async fn refuses_an_overview_of_a_series_whose_books_were_removed_from_the_library() {
    let sample = SampleLibrary::open("overview-of-removed-series").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample
        .library
        .remove_from_library(&[RemovalTarget::Series { id: series }], FileFate::keep())
        .await
        .unwrap();

    let outcome = sample.library.series_overview(series).await;

    assert!(
        matches!(outcome, Err(LibraryError::SeriesNotFound { id }) if id == series),
        "{outcome:?}"
    );
}

#[tokio::test]
async fn refuses_the_details_of_a_series_whose_books_left_its_folder() {
    let sample = SampleLibrary::open("details-of-emptied-series").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample.empty_by_a_rescan(FIRST_SERIES).await;

    let outcome = sample.library.series_details(series).await;

    assert!(
        matches!(outcome, Err(LibraryError::SeriesNotFound { id }) if id == series),
        "{outcome:?}"
    );
}

#[tokio::test]
async fn refuses_to_edit_the_details_of_a_series_whose_books_left_its_folder() {
    let sample = SampleLibrary::open("edit-emptied-series").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample.empty_by_a_rescan(FIRST_SERIES).await;

    let outcome = sample
        .library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some("Renamed".to_owned()),
                people: None,
                tags: None,
                summary: None,
                is_marked_adult: false,
            },
        )
        .await;

    assert!(
        matches!(outcome, Err(LibraryError::SeriesNotFound { id }) if id == series),
        "{outcome:?}"
    );
}

#[tokio::test]
async fn shows_the_folder_a_series_books_left() {
    let sample = SampleLibrary::open("show-emptied-series").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample.empty_by_a_rescan(FIRST_SERIES).await;

    let shown = sample.library.series_shown(series).await.unwrap();

    assert_eq!(
        shown,
        Some(SeriesShown::Disk(ShownOnDisk::Folder(
            sample.series_folder(FIRST_SERIES)
        )))
    );
}

#[tokio::test]
async fn shows_the_folder_above_a_series_folder_that_is_gone() {
    let sample = SampleLibrary::open("show-removed-series-folder").await;
    let series = sample.series_named(FIRST_SERIES).await;
    sample.remove_folder_by_a_rescan(FIRST_SERIES).await;

    let shown = sample.library.series_shown(series).await.unwrap();

    assert_eq!(
        shown,
        Some(SeriesShown::Disk(ShownOnDisk::Folder(
            sample.comics.path().join(SAMPLE_LIBRARY_NAME)
        )))
    );
}

#[tokio::test]
async fn marks_books_read_and_moves_what_is_up_next_past_them() {
    let sample = SampleLibrary::open("mark-books-read").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    let first_two = vec![books[0].id, books[1].id];

    sample
        .library
        .mark_books(first_two, ReadMark::Read)
        .await
        .unwrap();

    let overview = sample.library.series_overview(series).await.unwrap();
    assert_eq!(
        (
            titles_and_readings(&sample.books(series).await),
            overview.read_count,
            overview.up_next.map(|book| book.title),
        ),
        (
            vec![
                ("Sample Series 01 v01", BookReading::Read),
                ("Sample Series 01 v02", BookReading::Read),
                ("Sample Series 01 v03", BookReading::NotStarted),
            ],
            2,
            Some("Sample Series 01 v03".to_owned()),
        )
    );
}

#[tokio::test]
async fn marks_books_unread_again_and_counts_them_unread_in_the_library() {
    let sample = SampleLibrary::open("mark-books-unread").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let ids: Vec<_> = sample
        .books(series)
        .await
        .iter()
        .map(|book| book.id)
        .collect();
    sample
        .library
        .mark_books(ids.clone(), ReadMark::Read)
        .await
        .unwrap();

    sample
        .library
        .mark_books(vec![ids[2]], ReadMark::Unread)
        .await
        .unwrap();

    let listed = sample
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap();
    let unread = listed
        .series
        .iter()
        .find(|one| one.id == series)
        .unwrap()
        .unread_count;
    assert_eq!(
        (titles_and_readings(&sample.books(series).await), unread),
        (
            vec![
                ("Sample Series 01 v01", BookReading::Read),
                ("Sample Series 01 v02", BookReading::Read),
                ("Sample Series 01 v03", BookReading::NotStarted),
            ],
            1,
        )
    );
}

#[tokio::test]
async fn announces_the_books_marked_as_a_synced_change() {
    let sample = SampleLibrary::open("mark-books-announced").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let first = sample.books(series).await[0].id;
    let mut changes = sample.library.subscribe();

    sample
        .library
        .mark_books(vec![first], ReadMark::Read)
        .await
        .unwrap();

    let announced = changes.try_recv().unwrap();
    assert!(
        matches!(&announced, Changed::Registers { keys, recounted: true } if keys.len() == 1),
        "{announced:?}"
    );
}

#[tokio::test]
async fn undo_restores_notes_removed_with_bookmarks_but_respects_a_newer_bookmark() {
    let sample = SampleLibrary::open("bookmark-notes-undo").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let book = sample.books(series).await[0].id;
    let library = &sample.library;
    library
        .set_bookmark_note(book, 0, "One".to_owned())
        .await
        .unwrap();
    library.bookmark_pages(book, vec![1], true).await.unwrap();

    let (removed, undo) = library
        .remove_bookmarks_undoable(book, vec![2, 0, 0])
        .await
        .unwrap();
    assert_eq!(
        removed,
        [ClearedBookmarks {
            book,
            pages: vec![0]
        }]
    );
    let (nothing, no_undo) = library
        .remove_bookmarks_undoable(book, vec![2, 0])
        .await
        .unwrap();
    assert!(nothing.is_empty());
    assert!(no_undo.is_none());
    assert!(library.bookmark_notes(book).await.unwrap().is_empty());
    assert_eq!(
        library.undo_library_change(undo.unwrap()).await.unwrap(),
        omnileaf_engine::LibraryUndoOutcome::Restored
    );
    assert_eq!(
        library.bookmark_notes(book).await.unwrap()[0].1.as_str(),
        "One"
    );

    let (cleared, undo) = library
        .clear_bookmarks_undoable(vec![book, book])
        .await
        .unwrap();
    assert_eq!(
        cleared,
        [ClearedBookmarks {
            book,
            pages: vec![0, 1]
        }]
    );
    assert!(library.bookmark_notes(book).await.unwrap().is_empty());
    assert_eq!(
        library.undo_library_change(undo.unwrap()).await.unwrap(),
        omnileaf_engine::LibraryUndoOutcome::Restored
    );
    assert_eq!(
        library.bookmark_notes(book).await.unwrap()[0].1.as_str(),
        "One"
    );

    let (_, undo) = library
        .remove_bookmarks_undoable(book, vec![0])
        .await
        .unwrap();
    let undo = undo.unwrap();
    library
        .set_bookmark_note(book, 0, "Newer".to_owned())
        .await
        .unwrap();
    assert_eq!(
        library.undo_library_change(undo).await.unwrap(),
        omnileaf_engine::LibraryUndoOutcome::Unavailable
    );
    assert_eq!(
        library.bookmark_notes(book).await.unwrap()[0].1.as_str(),
        "Newer"
    );
}

#[tokio::test]
async fn reads_only_the_requested_note_and_keeps_notes_private_in_screenshot_mode() {
    let sample = SampleLibrary::open("private-bookmark-note").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    let book = books[0].id;
    let other = books[1].id;
    let library = &sample.library;
    library
        .set_bookmark_note(book, 0, "Example".to_owned())
        .await
        .unwrap();

    assert_eq!(
        library
            .bookmark_note(book, 0)
            .await
            .unwrap()
            .as_ref()
            .map(omnileaf_engine::BookmarkNote::as_str),
        Some("Example")
    );
    assert!(library.bookmark_note(book, 1).await.unwrap().is_none());
    assert!(library.bookmark_note(other, 0).await.unwrap().is_none());

    library.set_screenshot_mode(true);
    assert!(matches!(
        library.bookmark_note(book, 0).await,
        Err(LibraryError::BookmarkNotesUnavailable)
    ));
    assert!(library.bookmark_notes(book).await.unwrap().is_empty());
    assert!(matches!(
        library
            .set_bookmark_note(book, 0, "Hidden".to_owned())
            .await,
        Err(LibraryError::BookmarkNotesUnavailable)
    ));

    library.set_screenshot_mode(false);
    assert_eq!(
        library
            .bookmark_note(book, 0)
            .await
            .unwrap()
            .as_ref()
            .map(omnileaf_engine::BookmarkNote::as_str),
        Some("Example")
    );
}

#[tokio::test]
async fn one_addition_receipt_undoes_only_the_pages_it_still_owns() {
    let sample = SampleLibrary::open("bookmark-addition-undo").await;
    let series = sample.series_named(FIRST_SERIES).await;
    let books = sample.books(series).await;
    let book = books[0].id;
    let other = books[1].id;
    let library = &sample.library;
    library.bookmark_pages(book, vec![3], true).await.unwrap();

    let (added, undo) = library
        .add_bookmarks_undoable(vec![
            ClearedBookmarks {
                book,
                pages: vec![1, 2, 3],
            },
            ClearedBookmarks {
                book: other,
                pages: vec![0],
            },
        ])
        .await
        .unwrap();

    assert_eq!(
        added,
        [
            ClearedBookmarks {
                book,
                pages: vec![1, 2]
            },
            ClearedBookmarks {
                book: other,
                pages: vec![0]
            },
        ]
    );
    let (nothing, no_undo) = library
        .add_bookmarks_undoable(vec![ClearedBookmarks {
            book,
            pages: vec![1, 2, 3],
        }])
        .await
        .unwrap();
    assert!(nothing.is_empty());
    assert!(no_undo.is_none());
    library
        .set_bookmark_note(book, 2, "New note".to_owned())
        .await
        .unwrap();
    let undo = undo.unwrap();
    assert_eq!(
        library.undo_bookmark_addition(undo).await.unwrap(),
        [
            ClearedBookmarks {
                book,
                pages: vec![1]
            },
            ClearedBookmarks {
                book: other,
                pages: vec![0]
            },
        ]
    );
    assert!(
        library
            .undo_bookmark_addition(undo)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        library.clear_bookmarks(vec![book, other]).await.unwrap(),
        [ClearedBookmarks {
            book,
            pages: vec![2, 3]
        },]
    );
}
