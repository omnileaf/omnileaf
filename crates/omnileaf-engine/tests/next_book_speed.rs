#![expect(
    clippy::unwrap_used,
    reason = "the books are generated in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "the speed test times opens rather than counting them or changing the books"
)]
mod next_books;
mod support;
mod tree_of_folder;

use std::{num::NonZeroUsize, time::Duration};

use next_books::Shelf;
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget, subsampled_scan_jpeg};

const VOLUMES: u64 = 20;
const PAGES: u32 = 4;
const BUDGET: Duration = Duration::from_millis(4);

async fn scanned_shelf(name: &str) -> Shelf {
    Shelf::of(name, VOLUMES, PAGES, |volume, _| {
        subsampled_scan_jpeg(volume)
    })
    .await
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn opens_the_next_book_made_ready_on_up_next_to_its_first_page_within_4_ms_at_p95() {
    let trial = SpeedTrial {
        measured: "the first page of the next book, made ready while Up next showed, a book of 1800x2700 4:2:0 JPEG scans never opened before whose every open takes 5 ms",
        sampling: Sampling::Repeated {
            samples: NonZeroUsize::new(usize::try_from(VOLUMES - 1).unwrap()).unwrap(),
            statistic: Statistic::Percentile95,
        },
        budget: TimingBudget::from_env(BUDGET),
    };

    let outcome = trial
        .run_isolated(
            async |pass| (scanned_shelf(&format!("next-book-speed-{pass}")).await, 1),
            async |(shelf, next)| {
                let book = shelf.books[*next];
                *next += 1;
                shelf.ready(book).await;
                book
            },
            async |(shelf, _), book| {
                shelf.first_page(*book).await;
            },
        )
        .await;

    eprintln!("{outcome}");
    assert!(outcome.is_within_budget(), "{outcome}");
}
