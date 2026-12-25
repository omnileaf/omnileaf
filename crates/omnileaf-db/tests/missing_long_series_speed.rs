#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod long_series;
mod support;

use std::time::Instant;

use long_series::{ADDED_AT_MS, BOOKS, LONG_FOLDER, Library, assert_within};
use omnileaf_db::catalog::{
    NamedSeries, ScannedBook, mark_root_unavailable, show_root_while_missing,
};

const BOOKS_FOUND_LATER: u32 = 1_000;
const BUDGET_MS: u128 = 2_000;
const SIDE_FOLDER: &str = "Side";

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
