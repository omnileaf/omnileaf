#![expect(
    clippy::unwrap_used,
    reason = "the books are generated in a scratch folder, so a failed set-up should stop the test"
)]

mod next_books;
mod support;
mod tree_of_folder;

use std::{
    fs,
    io::{Seek, SeekFrom},
    sync::Arc,
    time::Duration,
};

use next_books::Shelf;
use omnileaf_engine::{ReadingArrival, UtcOffset};
use omnileaf_testkit::{
    ArchiveEntry, Compression, FixtureError, PageShape, cbz, page_jpeg, subsampled_scan_jpeg,
};

const VOLUMES: u64 = 3;
const PAGES: u32 = 6;

fn page(volume: u64, index: u32) -> Result<Vec<u8>, FixtureError> {
    page_jpeg(volume, index, PageShape::Portrait)
}

async fn shelf(name: &str) -> Shelf {
    Shelf::of(name, VOLUMES, PAGES, page).await
}

#[tokio::test]
async fn opens_a_ready_book_with_no_more_opens_of_its_file_than_a_book_opened_before() {
    let shelf = shelf("ready-book-opens").await;
    let [first, next, last] = shelf.books[..] else {
        panic!("the shelf holds {} books", shelf.books.len());
    };
    shelf.first_page(first).await;
    shelf.first_page(last).await;
    let opened_before = shelf.first_page(first).await.opens;
    shelf.ready(next).await;

    let ready = shelf.first_page(next).await.opens;

    assert_eq!(ready, opened_before);
}

#[tokio::test]
async fn opens_the_book_a_series_page_names_without_opening_its_file_again() {
    let shelf = shelf("ready-book-series-shown").await;
    let named = shelf.books[0];
    shelf.ready_as_its_series_shows(named).await;

    let first = shelf.first_page(named).await;

    assert_eq!(first.opens, 0);
    assert!(first.bytes == page(0, 0).unwrap(), "served the wrong page");
}

#[tokio::test]
async fn serves_the_first_page_of_a_ready_book_without_reading_its_file_again() {
    let shelf = Shelf::of("ready-book-no-reads", 2, 1, |volume, _| {
        subsampled_scan_jpeg(volume)
    })
    .await;
    let next = shelf.books[1];
    let opened = shelf.tree.observe_the_next_open();
    shelf.ready(next).await;
    let mut file = opened.await.unwrap();
    let before = file.seek(SeekFrom::End(1)).unwrap();

    let first = shelf.first_page(next).await;

    assert_eq!(first.opens, 0);
    assert!(
        first.bytes == subsampled_scan_jpeg(1).unwrap(),
        "served the wrong page"
    );
    assert_eq!(file.stream_position().unwrap(), before);
}

#[tokio::test]
async fn opens_the_book_afresh_once_the_ready_book_is_dropped() {
    let shelf = shelf("ready-book-dropped").await;
    let next = shelf.books[1];
    let generation = shelf.ready(next).await;

    shelf.router.drop_ready_book(generation);

    assert_eq!(shelf.first_page(next).await.opens, 1);
}

#[tokio::test]
async fn keeps_the_ready_book_when_asked_to_drop_another() {
    let shelf = shelf("ready-book-other-dropped").await;
    let [first, next, _] = shelf.books[..] else {
        panic!("the shelf holds {} books", shelf.books.len());
    };
    let older = shelf.request(first);
    shelf.ready(next).await;

    shelf.router.drop_ready_book(older.generation);

    assert_eq!(shelf.first_page(next).await.opens, 0);
}

#[tokio::test]
async fn keeps_nothing_of_a_book_dropped_while_it_was_made_ready() {
    let shelf = Arc::new(shelf("ready-book-dropped-early").await);
    let next = shelf.books[1];
    let mut hold = shelf.tree.hold_the_next_open();
    let request = shelf.request(next);
    let preparing_shelf = Arc::clone(&shelf);
    let mut preparation = tokio::spawn(async move {
        preparing_shelf
            .router
            .ready_book(&preparing_shelf.library, request)
            .await;
    });
    hold.reached(&mut preparation).await;

    shelf.router.drop_ready_book(request.generation);
    hold.release();
    preparation.await.unwrap();

    let first = shelf.first_page(next).await;
    assert_eq!(first.opens, 1);
    assert!(first.bytes == page(1, 0).unwrap(), "served the wrong page");
}

#[tokio::test]
async fn keeps_only_the_book_asked_for_last_ready() {
    let shelf = shelf("ready-book-replaced").await;
    let [_, replaced, kept] = shelf.books[..] else {
        panic!("the shelf holds {} books", shelf.books.len());
    };
    shelf.ready(replaced).await;
    shelf.ready(kept).await;

    let opens = [
        shelf.first_page(kept).await.opens,
        shelf.first_page(replaced).await.opens,
    ];

    assert_eq!(opens, [0, 1]);
}

#[tokio::test]
async fn drops_the_ready_book_when_another_book_opens() {
    let shelf = shelf("ready-book-other-opened").await;
    let [first, next, _] = shelf.books[..] else {
        panic!("the shelf holds {} books", shelf.books.len());
    };
    shelf.ready(next).await;
    shelf.first_page(first).await;

    assert_eq!(shelf.first_page(next).await.opens, 1);
}

#[tokio::test]
async fn keeps_nothing_ready_when_the_book_could_not_be_read() {
    let shelf = shelf("ready-book-unreadable").await;
    let next = shelf.books[1];
    shelf.tree.lose_access();
    shelf.ready(next).await;
    shelf.tree.regain_access();

    let first = shelf.first_page(next).await;

    assert_eq!((first.opens, first.bytes), (1, page(1, 0).unwrap()));
}

#[tokio::test]
async fn says_whether_the_book_is_ready() {
    let shelf = shelf("ready-book-answer").await;
    let next = shelf.books[1];
    shelf.tree.lose_access();
    let unread = shelf.request(next);
    let is_unread_ready = shelf.router.ready_book(&shelf.library, unread).await;
    shelf.tree.regain_access();

    let read = shelf.request(next);
    let is_read_ready = shelf.router.ready_book(&shelf.library, read).await;

    assert_eq!((is_unread_ready, is_read_ready), (false, true));
}

#[tokio::test]
async fn says_a_book_dropped_before_its_request_is_not_ready() {
    let shelf = shelf("ready-book-dropped-answer").await;
    let request = shelf.request(shelf.books[1]);
    shelf.router.drop_ready_book(request.generation);

    assert!(!shelf.router.ready_book(&shelf.library, request).await);
}

#[tokio::test]
async fn opening_uses_the_replacement_at_the_same_path_even_before_a_rescan() {
    let shelf = shelf("ready-book-replaced-on-disk").await;
    let next = shelf.books[1];
    shelf.ready(next).await;
    let replacement = page(42, 0).unwrap();
    fs::write(
        shelf.file_of(1),
        cbz(
            &[ArchiveEntry {
                name: "000.jpg".to_owned(),
                bytes: replacement.clone(),
            }],
            Compression::Stored,
        )
        .unwrap(),
    )
    .unwrap();

    let first = shelf.first_page(next).await;

    assert_eq!(first.bytes, replacement);
}

#[tokio::test]
async fn opening_returns_an_error_if_the_ready_file_was_deleted() {
    let shelf = shelf("ready-book-deleted-on-disk").await;
    let next = shelf.books[1];
    shelf.ready(next).await;
    fs::remove_file(shelf.file_of(1)).unwrap();

    let result = shelf
        .router
        .open_book(&shelf.library, next, Vec::new())
        .await;

    assert!(result.is_err());
}

#[tokio::test(start_paused = true)]
async fn readying_a_book_does_not_flush_the_current_books_progress() {
    let shelf = shelf("ready-book-progress").await;
    let (first, next) = (shelf.books[0], shelf.books[1]);
    shelf.first_page(first).await;
    shelf
        .library
        .reading_restored(first, 0, UtcOffset::UTC, ReadingArrival::Opened)
        .await
        .unwrap();
    let mut saved = shelf.library.reading_saved();
    shelf
        .library
        .page_shown(first, 1, UtcOffset::UTC)
        .await
        .unwrap();

    tokio::select! {
        () = async { shelf.ready(next).await; } => {}
        () = async { loop { tokio::task::yield_now().await; } } => unreachable!(),
    }

    assert!(matches!(
        saved.try_recv(),
        Err(tokio::sync::broadcast::error::TryRecvError::Empty)
    ));
}

#[tokio::test]
async fn opening_the_same_book_does_not_wait_for_its_unfinished_preparation() {
    let shelf = Arc::new(shelf("ready-book-interactive").await);
    let next = shelf.books[1];
    let mut hold = shelf.tree.hold_the_next_open();
    let preparing_shelf = Arc::clone(&shelf);
    let mut preparation = tokio::spawn(async move { preparing_shelf.ready(next).await });
    hold.reached(&mut preparation).await;

    let demand = tokio::time::timeout(Duration::from_secs(2), shelf.first_page(next)).await;
    hold.release();
    preparation.await.unwrap();

    assert_eq!(demand.unwrap().bytes, page(1, 0).unwrap());
}

#[tokio::test]
async fn an_old_drop_cannot_discard_a_newer_preparation_of_the_same_book() {
    let shelf = shelf("ready-book-old-drop").await;
    let next = shelf.books[1];
    let old_generation = shelf.ready(next).await;
    shelf.ready(next).await;

    shelf.router.drop_ready_book(old_generation);

    assert_eq!(shelf.first_page(next).await.opens, 0);
}

#[tokio::test]
async fn a_drop_before_the_request_arrives_prevents_that_generation_from_preparing() {
    let shelf = shelf("ready-book-late-request").await;
    let next = shelf.books[1];
    let request = shelf.request(next);

    shelf.router.drop_ready_book(request.generation);
    shelf.router.ready_book(&shelf.library, request).await;

    assert_eq!(shelf.first_page(next).await.opens, 1);
}

#[tokio::test]
async fn retries_the_same_book_after_its_previous_lookup_was_aborted() {
    let shelf = shelf("ready-book-aborted-lookup").await;
    let next = shelf.books[1];
    let request = shelf.request(next);
    {
        let mut lookup = std::pin::pin!(shelf.router.ready_book(&shelf.library, request));
        let waiting =
            std::future::poll_fn(|context| std::task::Poll::Ready(lookup.as_mut().poll(context)))
                .await;
        assert!(waiting.is_pending());
    }

    tokio::time::timeout(Duration::from_secs(2), shelf.ready(next))
        .await
        .unwrap();

    assert_eq!(shelf.first_page(next).await.opens, 0);
}

#[tokio::test]
async fn retries_the_same_book_after_its_previous_preparation_was_aborted() {
    let shelf = Arc::new(shelf("ready-book-aborted-preparation").await);
    let next = shelf.books[1];
    let mut hold = shelf.tree.hold_the_next_open();
    let request = shelf.request(next);
    let preparing_shelf = Arc::clone(&shelf);
    let mut preparation = tokio::spawn(async move {
        preparing_shelf
            .router
            .ready_book(&preparing_shelf.library, request)
            .await;
    });
    hold.reached(&mut preparation).await;
    preparation.abort();
    assert!(preparation.await.unwrap_err().is_cancelled());
    hold.release();

    tokio::time::timeout(Duration::from_secs(2), shelf.ready(next))
        .await
        .unwrap();

    assert_eq!(shelf.first_page(next).await.opens, 0);
}

#[cfg(unix)]
#[tokio::test]
async fn detects_a_replacement_with_the_same_size_and_modification_time() {
    let shelf = shelf("ready-book-same-timestamp").await;
    let next = shelf.books[1];
    let old = shelf.file_of(1);
    let metadata = fs::metadata(&old).unwrap();
    let replacement = old.with_extension("replacement");
    let entries: Vec<_> = (0..PAGES)
        .map(|index| {
            let mut bytes = page(1, index).unwrap();
            if index == 0 {
                const JFIF_MAJOR_VERSION_BYTE: usize = 11;
                *bytes.get_mut(JFIF_MAJOR_VERSION_BYTE).unwrap() ^= 1;
            }
            ArchiveEntry {
                name: format!("{index:03}.jpg"),
                bytes,
            }
        })
        .collect();
    fs::write(&replacement, cbz(&entries, Compression::Stored).unwrap()).unwrap();
    let replaced_by = fs::File::options().write(true).open(&replacement).unwrap();
    replaced_by
        .set_modified(metadata.modified().unwrap())
        .unwrap();
    assert_eq!(replaced_by.metadata().unwrap().len(), metadata.len());
    shelf.ready(next).await;
    fs::rename(replacement, old).unwrap();

    let first = shelf.first_page(next).await;

    assert!(
        first.bytes == entries[0].bytes,
        "page bytes came from a replaced file"
    );
}

#[tokio::test]
async fn opens_the_next_volume_after_reading_every_page_of_the_previous_one() {
    let shelf = shelf("ready-next-from-end-of-volume").await;
    let (first, next) = (shelf.books[0], shelf.books[1]);
    shelf.read_through(first).await;
    shelf.ready(next).await;

    let opened = shelf.first_page(next).await;

    assert_eq!(opened.opens, 0);
    assert_eq!(opened.bytes, page(1, 0).unwrap());
}
