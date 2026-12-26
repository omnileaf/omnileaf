#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod long_series;
mod support;

use std::time::Instant;

use long_series::{ADDED_AT_MS, BOOKS, LONG_FOLDER, Library, assert_within};
use omnileaf_db::catalog::{NewSeries, ScannedBook};

const BUDGET_MS: u128 = 3_000;

#[tokio::test]
#[ignore = "a timing test, run in release on its own"]
async fn records_and_removes_a_series_of_5_000_books_within_3_s() {
    let library = Library::open("long-series-scan-speed").await;
    let books = (1..=BOOKS)
        .map(|number| ScannedBook {
            series: NewSeries::local("Long Series", ADDED_AT_MS).unwrap(),
            ..library.book(LONG_FOLDER, number)
        })
        .collect();
    let started = Instant::now();

    library.record(books).await;
    library.remove_folder().await;

    assert_within(BUDGET_MS, started, "recording and removing");
}
