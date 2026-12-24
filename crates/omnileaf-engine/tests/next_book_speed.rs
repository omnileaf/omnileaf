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

use std::{num::NonZeroUsize, sync::Arc, time::Duration};

use next_books::Shelf;
use omnileaf_testkit::{Sampling, SpeedTrial, Statistic, TimingBudget, subsampled_scan_jpeg};

const VOLUMES: u64 = 20;
const PAGES: u32 = 18;
const BUDGET: Duration = Duration::from_millis(4);
const COLD_BUDGET: Duration = Duration::from_millis(150);
const FAILURE_LIMIT: Duration = Duration::from_secs(5);

async fn scanned_shelf(name: &str) -> Shelf {
    let scans: Vec<_> = (0..VOLUMES)
        .map(|volume| subsampled_scan_jpeg(volume).unwrap())
        .collect();
    Shelf::of(name, VOLUMES, PAGES, |volume, _| {
        Ok(scans.get(usize::try_from(volume).unwrap()).unwrap().clone())
    })
    .await
}

fn sampling() -> Sampling {
    Sampling::Repeated {
        samples: NonZeroUsize::new(usize::try_from(VOLUMES - 1).unwrap()).unwrap(),
        statistic: Statistic::Percentile95,
    }
}

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn opens_the_next_book_made_ready_on_up_next_to_its_first_page_within_4_ms_at_p95() {
    let trial = SpeedTrial {
        measured: "the first page of the next book, made ready after reading through the previous volume, a book of 1800x2700 4:2:0 JPEG scans never opened before whose every open takes 5 ms",
        sampling: sampling(),
        budget: TimingBudget::from_env(BUDGET),
    };

    let outcome = trial
        .run_isolated(
            async |pass| (scanned_shelf(&format!("next-book-speed-{pass}")).await, 1),
            async |(shelf, next)| {
                shelf.read_through(shelf.books[*next - 1]).await;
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

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the gate logs the measured timings so each platform's margin under the budget shows on every run"
)]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn opens_the_book_continue_names_made_ready_on_its_series_page_within_4_ms_at_p95() {
    let trial = SpeedTrial {
        measured: "the first page of the book Continue names, made ready while its series page showed and with no book read before it, a book of 1800x2700 4:2:0 JPEG scans never opened before whose every open takes 5 ms",
        sampling: sampling(),
        budget: TimingBudget::from_env(BUDGET),
    };

    let outcome = trial
        .run_isolated(
            async |pass| {
                (
                    scanned_shelf(&format!("continue-book-speed-{pass}")).await,
                    0,
                )
            },
            async |(shelf, next)| {
                let book = shelf.books[*next];
                *next += 1;
                shelf.ready_as_its_series_shows(book).await;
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

#[tokio::test]
#[expect(
    clippy::print_stderr,
    reason = "the timing report includes the cold-open margin when speculation is still blocked"
)]
#[ignore = "a timing budget means something only in an optimised build"]
async fn opens_the_next_book_within_the_cold_open_budget_when_preparation_is_held() {
    let trial = SpeedTrial {
        measured: "the first page of the next book of 1800x2700 JPEG scans, after reading through the previous volume, with its speculative file open still held",
        sampling: sampling(),
        budget: TimingBudget::from_env(COLD_BUDGET),
    };

    let outcome = trial
        .run_isolated(
            async |pass| {
                (
                    Arc::new(scanned_shelf(&format!("next-book-held-speed-{pass}")).await),
                    1,
                )
            },
            async |(shelf, next)| {
                shelf.read_through(shelf.books[*next - 1]).await;
                let book = shelf.books[*next];
                *next += 1;
                let mut hold = shelf.tree.hold_the_next_open();
                let preparing = Arc::clone(shelf);
                let mut preparation = tokio::spawn(async move { preparing.ready(book).await });
                hold.reached(&mut preparation).await;
                (book, Some(hold), Some(preparation))
            },
            async |(shelf, _), (book, hold, preparation)| {
                let first = tokio::time::timeout(FAILURE_LIMIT, shelf.first_page(*book)).await;
                hold.take().unwrap().release();
                preparation.take().unwrap().await.unwrap();
                assert!(!first.unwrap().bytes.is_empty());
            },
        )
        .await;

    eprintln!("{outcome}");
    assert!(outcome.is_within_budget(), "{outcome}");
}
