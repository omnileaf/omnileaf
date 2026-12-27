#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod long_series;
mod support;

use std::{path::PathBuf, time::Duration};

use long_series::{
    ADDED_AT_MS, BOOKS, LONG_FOLDER, Library, add_folder, assert_fastest_pass_within,
};
use omnileaf_db::catalog::{
    BookFile, NamedSeries, RootId, ScannedBook, mark_root_unavailable, remove_book_files,
    show_root_while_missing,
};

const BOOKS_FOUND_LATER: u32 = 1_000;
const BUDGET: Duration = Duration::from_secs(2);
const SIDE_FOLDER: &str = "Side";
const BOOKS_FOR_EACH_PRESENT: u32 = 10;
const SPARSE_BUDGET: Duration = Duration::from_millis(300);

impl Library {
    async fn lose_folder(&self, is_shown: bool) {
        let root = self.root;
        self.write(move |transaction| {
            mark_root_unavailable(transaction, root, ADDED_AT_MS)?;
            show_root_while_missing(transaction, root, is_shown)
        })
        .await;
    }

    async fn record_long_series(&self) {
        let books: Vec<ScannedBook> = (1..=BOOKS)
            .map(|number| self.book(LONG_FOLDER, number))
            .collect();
        self.record(&books).await;
    }

    async fn record_with_few_books_present(&self) -> (RootId, Vec<PathBuf>) {
        let present_folder = add_folder(&self.database, "/media/Present").await;
        let book_added_in_turn = |number| ScannedBook {
            added_at_ms: ADDED_AT_MS + i64::from(number),
            ..self.book(LONG_FOLDER, number)
        };
        let (present, missing): (Vec<u32>, Vec<u32>) =
            (1..=BOOKS).partition(|number| number % BOOKS_FOR_EACH_PRESENT == 0);
        let missing: Vec<ScannedBook> = missing.into_iter().map(book_added_in_turn).collect();
        self.record(&missing).await;
        self.lose_folder(true).await;
        let present: Vec<ScannedBook> = present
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
        self.record(&present).await;
        let files = present.into_iter().map(|book| book.file.location).collect();
        (present_folder, files)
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
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn removes_a_missing_folder_of_a_series_of_5_000_books_within_2_s() {
    for (is_shown, measured) in [
        (true, "removing a missing folder of 5,000 books, shown"),
        (false, "removing a missing folder of 5,000 books, hidden"),
    ] {
        assert_fastest_pass_within(
            BUDGET,
            measured,
            async |pass| {
                let library = Library::open(&format!("long-series-missing-removal-{pass}")).await;
                library.record_long_series().await;
                library.lose_folder(is_shown).await;
                library
            },
            async |library| library.remove_folder().await,
        )
        .await;
    }
}

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn records_1_000_more_books_in_a_missing_series_of_5_000_within_2_s() {
    for (is_shown, measured) in [
        (
            true,
            "recording 1,000 more books in a missing series, shown",
        ),
        (
            false,
            "recording 1,000 more books in a missing series, hidden",
        ),
    ] {
        assert_fastest_pass_within(
            BUDGET,
            measured,
            async |pass| {
                let library = Library::open(&format!("long-series-missing-scan-{pass}")).await;
                library.record_long_series().await;
                library.lose_folder(is_shown).await;
                let found_later: Vec<ScannedBook> = (1..=BOOKS_FOUND_LATER)
                    .map(|number| library.book(LONG_FOLDER, BOOKS + number))
                    .collect();
                (library, found_later)
            },
            async |(library, found_later)| library.record(found_later).await,
        )
        .await;
    }
}

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn joins_two_missing_series_of_2_500_books_within_2_s() {
    for (is_shown, measured) in [
        (true, "joining two missing series of 2,500 books, shown"),
        (false, "joining two missing series of 2,500 books, hidden"),
    ] {
        assert_fastest_pass_within(
            BUDGET,
            measured,
            async |pass| {
                let library = Library::open(&format!("long-series-missing-join-{pass}")).await;
                let half = BOOKS / 2;
                let named: Vec<ScannedBook> = (1..=half)
                    .map(|number| library.book_naming_its_series(LONG_FOLDER, number))
                    .collect();
                library.record(&named).await;
                let unnamed: Vec<ScannedBook> = (1..=half)
                    .map(|number| library.book(SIDE_FOLDER, half + number))
                    .collect();
                library.record(&unnamed).await;
                library.lose_folder(is_shown).await;
                let naming = library.book_naming_its_series(SIDE_FOLDER, BOOKS + 1);
                (library, [naming])
            },
            async |(library, naming)| library.record(naming).await,
        )
        .await;
    }
}

#[tokio::test]
#[ignore = "a timing budget means something only in an optimised build, so the gate runs it on its own in release"]
async fn removes_the_500_books_present_among_5_000_in_either_order_within_300_ms() {
    for (is_newest_first, measured) in [
        (
            false,
            "removing the 500 books present among 5,000, oldest first",
        ),
        (
            true,
            "removing the 500 books present among 5,000, newest first",
        ),
    ] {
        assert_fastest_pass_within(
            SPARSE_BUDGET,
            measured,
            async |pass| {
                let library = Library::open(&format!("long-series-sparse-removal-{pass}")).await;
                let (present_folder, mut files) = library.record_with_few_books_present().await;
                if is_newest_first {
                    files.reverse();
                }
                (library, present_folder, files)
            },
            async |(library, present_folder, files)| {
                let present_folder = *present_folder;
                let files = std::mem::take(files);
                library
                    .write(move |transaction| {
                        remove_book_files(transaction, present_folder, &files).map(drop)
                    })
                    .await;
            },
        )
        .await;
    }
}
