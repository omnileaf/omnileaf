#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod long_series;
mod support;

use std::{path::PathBuf, time::Instant};

use long_series::{ADDED_AT_MS, BOOKS, LONG_FOLDER, Library, add_folder, assert_within};
use omnileaf_db::catalog::{
    BookFile, NamedSeries, ScannedBook, mark_root_unavailable, remove_book_files,
    show_root_while_missing,
};

const BOOKS_FOUND_LATER: u32 = 1_000;
const BUDGET_MS: u128 = 2_000;
const SIDE_FOLDER: &str = "Side";
const BOOKS_FOR_EACH_PRESENT: u32 = 10;
const SPARSE_BUDGET_MS: u128 = 300;

impl Library {
    async fn lose_folder(&self, is_shown: bool) {
        let root = self.root;
        self.write(move |transaction| {
            mark_root_unavailable(transaction, root, ADDED_AT_MS)?;
            show_root_while_missing(transaction, root, is_shown)
        })
        .await;
    }

    fn book_naming_its_series(&self, folder: &str, number: u32) -> ScannedBook {
        ScannedBook {
            named_series: Some(
                NamedSeries::new("comics", "Sample Series 01", ADDED_AT_MS).unwrap(),
            ),
            ..self.book(folder, number)
        }
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn removes_a_missing_folder_of_a_series_of_5_000_books_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-removal-speed").await;
        let books = (1..=BOOKS).map(|number| library.book(LONG_FOLDER, number));
        library.record(books.collect()).await;
        library.lose_folder(is_shown).await;
        let started = Instant::now();

        library.remove_folder().await;

        assert_within(BUDGET_MS, started, &format!("removing, shown {is_shown}"));
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn records_1_000_more_books_in_a_missing_series_of_5_000_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-scan-speed").await;
        let books = (1..=BOOKS).map(|number| library.book(LONG_FOLDER, number));
        library.record(books.collect()).await;
        library.lose_folder(is_shown).await;
        let found_later = (1..=BOOKS_FOUND_LATER)
            .map(|number| library.book(LONG_FOLDER, BOOKS + number))
            .collect();
        let started = Instant::now();

        library.record(found_later).await;

        assert_within(
            BUDGET_MS,
            started,
            &format!("recording more, shown {is_shown}"),
        );
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn joins_two_missing_series_of_2_500_books_within_2_s() {
    for is_shown in [true, false] {
        let library = Library::open("long-series-missing-join-speed").await;
        let half = BOOKS / 2;
        let named = (1..=half).map(|number| library.book_naming_its_series(LONG_FOLDER, number));
        library.record(named.collect()).await;
        let unnamed = (1..=half).map(|number| library.book(SIDE_FOLDER, half + number));
        library.record(unnamed.collect()).await;
        library.lose_folder(is_shown).await;
        let naming = library.book_naming_its_series(SIDE_FOLDER, BOOKS + 1);
        let started = Instant::now();

        library.record(vec![naming]).await;

        assert_within(BUDGET_MS, started, &format!("joining, shown {is_shown}"));
    }
}

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn removes_the_500_books_present_among_5_000_in_either_order_within_300_ms() {
    let library = Library::open("long-series-sparse-removal-speed").await;
    let present_folder = add_folder(&library.database, "/media/Present").await;
    let book_added_in_turn = |number| ScannedBook {
        added_at_ms: ADDED_AT_MS + i64::from(number),
        ..library.book(LONG_FOLDER, number)
    };
    let (in_present, in_missing): (Vec<u32>, Vec<u32>) =
        (1..=BOOKS).partition(|number| number % BOOKS_FOR_EACH_PRESENT == 0);
    let present: Vec<ScannedBook> = in_present
        .into_iter()
        .map(book_added_in_turn)
        .map(|book| ScannedBook {
            file: BookFile {
                root: present_folder,
                ..book.file
            },
            ..book
        })
        .collect();
    library
        .record(in_missing.into_iter().map(book_added_in_turn).collect())
        .await;
    library.lose_folder(true).await;
    let oldest_first: Vec<PathBuf> = present
        .iter()
        .map(|book| book.file.location.clone())
        .collect();
    let newest_first = oldest_first.iter().rev().cloned().collect();

    for (order, files) in [("oldest", oldest_first), ("newest", newest_first)] {
        library.record(present.clone()).await;
        let started = Instant::now();

        library
            .write(move |transaction| {
                remove_book_files(transaction, present_folder, &files).map(drop)
            })
            .await;

        assert_within(
            SPARSE_BUDGET_MS,
            started,
            &format!("removing the {order} first"),
        );
    }
}
