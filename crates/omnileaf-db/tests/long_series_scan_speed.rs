#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod long_series;
mod support;

use std::time::Duration;

use long_series::{ADDED_AT_MS, BOOKS, LONG_FOLDER, Library, assert_fastest_pass_within};
use omnileaf_db::catalog::{NewSeries, ScannedBook};

const BUDGET: Duration = Duration::from_secs(3);

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn records_and_removes_a_series_of_5_000_books_within_3_s() {
    assert_fastest_pass_within(
        BUDGET,
        "recording and removing one series of 5,000 books",
        async |pass| {
            let library = Library::open(&format!("long-series-scan-speed-{pass}")).await;
            let books = (1..=BOOKS)
                .map(|number| ScannedBook {
                    series: NewSeries::local("Long Series", ADDED_AT_MS).unwrap(),
                    ..library.book(LONG_FOLDER, number)
                })
                .collect::<Vec<_>>();
            (library, books)
        },
        async |(library, books)| {
            library.record(books).await;
            library.remove_folder().await;
        },
    )
    .await;
}
