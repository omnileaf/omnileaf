#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests take only the store's clock, book ids and open helper"
)]
mod store_support;
mod support;

use std::{collections::BTreeSet, path::PathBuf};

use omnileaf_db::{
    catalog::{
        BookDetails, BookFile, NewRoot, NewSeries, RootId, RootKind, RootLocator, ScannedBook,
        add_root, record_scanned_books, remove_marked_books, remove_root,
    },
    rusqlite::{params_from_iter, types::Value},
    store::{
        Store,
        portable_backup::{BackupMaking, PortableBackup},
    },
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry};
use proptest::{collection::vec, option, prelude::*, sample::select};
use store_support::{FakeClock, NOW_UNIX_MS, book, open_store};
use support::ScratchFolder;

const ADDED_AT_MS: i64 = 1_780_000_000_000;
const SERIES: [&str; 3] = ["Sample Series 01", "Sample Series 02", "Sample Series 03"];
const ROOTS: [&str; 2] = ["/media/Comics", "/media/Manga"];
const BOOKS: u32 = 6;

macro_rules! five_times {
    ($words:expr) => {
        concat!($words, $words, $words, $words, $words)
    };
}

/// Two titles this long fill a row of the lines that hold a series' titles together.
const LONG_TITLE: &str = concat!(
    five_times!(five_times!(
        "Low Water at the Pale Rope and the Long Night "
    )),
    "Over"
);

/// The titles the index holds, each beside the words it finds it by, which no other title here has.
const TITLES: [(&str, &str); 5] = [
    ("Harbour Gate at Night", "Harbour Gate at Night"),
    ("Salt and Lantern (Part 2)", "Salt and Lantern"),
    ("Chapter 12: The Long Tide", "The Long Tide"),
    ("第12話 灯台守", "灯台守"),
    (LONG_TITLE, LONG_TITLE),
];
const NUMBERS: [&str; 5] = ["Chapter 12", "Vol. 3", "Capítulo 12", "12", "  "];

/// A title its own file goes by at times, when the index leaves it out.
const TITLE_OF_A_FILE: &str = "Harbour Gate at Night";
const FILE_TITLES: [&str; 2] = ["Sample File 01", TITLE_OF_A_FILE];

/// A series by its title, the book in it and the title the index finds the book by.
type Indexed = BTreeSet<(String, Vec<u8>, String)>;

#[derive(Clone, Debug)]
enum Change {
    /// Adds a book, or scans it again in whichever series and with whichever title it has now.
    Record {
        number: u32,
        series: &'static str,
        title: Option<&'static str>,
        file_title: &'static str,
    },
    RenameFile {
        number: u32,
        file_title: &'static str,
    },
    DeleteDetails {
        number: u32,
    },
    RemoveBook {
        number: u32,
    },
    DeleteSeries {
        series: &'static str,
    },
    MergeSeries {
        from: &'static str,
        into: &'static str,
    },
    RemoveRoot {
        at: usize,
    },
    BackUp,
    Restore,
}

fn change() -> impl Strategy<Value = Change> {
    let number = 0..BOOKS;
    let series = || select(SERIES.as_slice());
    let titles = TITLES.map(|(title, _)| title);
    let title = option::of(select([titles.as_slice(), NUMBERS.as_slice()].concat()));
    let file_title = || select(FILE_TITLES.as_slice());
    prop_oneof![
        8 => (number.clone(), series(), title, file_title()).prop_map(
            |(number, series, title, file_title)| Change::Record {
                number,
                series,
                title,
                file_title,
            }
        ),
        2 => (number.clone(), file_title())
            .prop_map(|(number, file_title)| Change::RenameFile { number, file_title }),
        1 => number.clone().prop_map(|number| Change::DeleteDetails { number }),
        1 => number.prop_map(|number| Change::RemoveBook { number }),
        1 => series().prop_map(|series| Change::DeleteSeries { series }),
        2 => (series(), series()).prop_map(|(from, into)| Change::MergeSeries { from, into }),
        1 => (0..ROOTS.len()).prop_map(|at| Change::RemoveRoot { at }),
        1 => Just(Change::BackUp),
        1 => Just(Change::Restore),
    ]
}

struct Library {
    store: Store,
    roots: Vec<RootId>,
    backup: Option<Vec<u8>>,
    _folder: ScratchFolder,
}

impl Library {
    async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
        let mut library = Self {
            store,
            roots: Vec::new(),
            backup: None,
            _folder: folder,
        };
        for location in ROOTS {
            let root = library.add_root(location).await;
            library.roots.push(root);
        }
        library
    }

    async fn add_root(&self, location: &str) -> RootId {
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from(location)),
            added_at_ms: ADDED_AT_MS,
        };
        self.store
            .database()
            .write(move |transaction| add_root(transaction, &root))
            .await
            .unwrap()
    }

    async fn record(&self, number: u32, series: &str, title: Option<&str>, file_title: &str) {
        let root = *self
            .roots
            .get(usize::try_from(number).unwrap() % ROOTS.len())
            .unwrap();
        let scanned = ScannedBook {
            series: NewSeries::local(series, ADDED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
            title: file_title.to_owned(),
            added_at_ms: ADDED_AT_MS,
            page_count: 10,
            details: Some(BookDetails {
                title: title.map(str::to_owned),
                ..BookDetails::default()
            }),
            file: BookFile {
                root,
                location: format!("{number}.cbz").into(),
                size_bytes: 100,
                modified_at_ms: ADDED_AT_MS,
            },
            numbering: None,
            name_language: None,
        };
        self.store
            .database()
            .write(move |transaction| record_scanned_books(transaction, &[scanned]))
            .await
            .unwrap();
    }

    async fn execute(&self, sql: &'static str, bound: Vec<Value>) {
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(sql, params_from_iter(bound))?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn apply(&mut self, change: Change) {
        match change {
            Change::Record {
                number,
                series,
                title,
                file_title,
            } => self.record(number, series, title, file_title).await,
            Change::RenameFile { number, file_title } => {
                self.execute(
                    "UPDATE book SET title = ?2 WHERE id = ?1",
                    vec![
                        book(number).as_bytes().to_vec().into(),
                        file_title.to_owned().into(),
                    ],
                )
                .await;
            }
            Change::DeleteDetails { number } => {
                self.execute(
                    "DELETE FROM book_details WHERE book_id = ?1",
                    vec![book(number).as_bytes().to_vec().into()],
                )
                .await;
            }
            Change::RemoveBook { number } => {
                self.store
                    .write(move |writer| writer.remove_books_from_library(&[book(number)]))
                    .await
                    .unwrap();
            }
            Change::DeleteSeries { series } => {
                self.execute(
                    "DELETE FROM series WHERE title = ?1",
                    vec![series.to_owned().into()],
                )
                .await;
            }
            Change::MergeSeries { from, into } => {
                self.execute(
                    "UPDATE book SET series_local_id = joined.local_id
                    FROM series AS joined, series AS left_behind
                    WHERE left_behind.title = ?1 AND joined.title = ?2
                        AND book.series_local_id = left_behind.local_id",
                    vec![from.to_owned().into(), into.to_owned().into()],
                )
                .await;
            }
            Change::RemoveRoot { at } => {
                let root = *self.roots.get(at).unwrap();
                self.store
                    .database()
                    .write(move |transaction| remove_root(transaction, root))
                    .await
                    .unwrap();
                let again = self.add_root(ROOTS.get(at).unwrap()).await;
                *self.roots.get_mut(at).unwrap() = again;
            }
            Change::BackUp => self.back_up().await,
            Change::Restore => self.restore().await,
        }
    }

    async fn back_up(&mut self) {
        let making = BackupMaking {
            app_version: "0.0.0".to_owned(),
            device: "Sample Device".to_owned(),
            made_at_ms: NOW_UNIX_MS,
            utc_offset_minutes: 0,
            tells_counts: true,
        };
        let exported = self.store.export_backup(making, Vec::new()).await.unwrap();
        self.backup = Some(exported.out);
    }

    async fn restore(&self) {
        let Some(backup) = &self.backup else {
            return;
        };
        let backup = PortableBackup::read(backup.as_slice()).unwrap();
        self.store.restore_backup(backup).await.unwrap();
        self.store
            .database()
            .write(|transaction| remove_marked_books(transaction).map(drop))
            .await
            .unwrap();
    }

    /// What the index finds: the chapters each title's words name, and how many rows it and the table of where each title's line is hold in all.
    async fn indexed(&self) -> (Indexed, [usize; 2]) {
        self.store
            .database()
            .read(|connection| {
                let mut statement = connection.prepare(
                    "SELECT series.title, book_title_search.book_id, ?2
                    FROM series_chapter_title_fts
                    LEFT JOIN series ON series.local_id = series_chapter_title_fts.rowid >> 32
                    LEFT JOIN book_title_search
                        ON book_title_search.id = series_chapter_title_fts.rowid & 0xffffffff
                    WHERE series_chapter_title_fts MATCH ?1",
                )?;
                let mut indexed = Indexed::new();
                for (title, words) in TITLES {
                    let found = statement
                        .query_map([format!("\"{words}\""), title.to_owned()], |row| {
                            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                        })?
                        .collect::<Result<Vec<_>, _>>()?;
                    indexed.extend(found);
                }
                let rows = connection.query_row(
                    "SELECT (SELECT count(*) FROM series_chapter_title_fts),
                        (SELECT count(*) FROM series_chapter_title_held)",
                    [],
                    |row| Ok([row.get(0)?, row.get(1)?]),
                )?;
                Ok((indexed, rows))
            })
            .await
            .unwrap()
    }

    /// What the lines hold: each title beside its series and its book, with its words for a title, once found to be in the row named for it.
    async fn lines(&self) -> Vec<(String, Vec<u8>, String)> {
        self.store
            .database()
            .read(|connection| {
                let rows = connection
                    .prepare(
                        "SELECT series.title, held.place, held.lines
                        FROM series_chapter_title_lines AS held
                        LEFT JOIN series ON series.local_id = held.place >> 32",
                    )?
                    .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
                    .collect::<Result<Vec<(String, i64, String)>, _>>()?;
                let mut book =
                    connection.prepare("SELECT book_id FROM book_title_search WHERE id = ?1")?;
                let mut row_named = connection.prepare(
                    "SELECT lines_place FROM series_chapter_title_held
                    WHERE place = (?1 & ~0xffffffff) | ?2",
                )?;
                let mut held = Vec::new();
                for (series, place, lines) in rows {
                    let lines = lines
                        .strip_prefix('\n')
                        .and_then(|lines| lines.strip_suffix('\n'))
                        .unwrap();
                    for line in lines.split('\n') {
                        let (title_id, words) = line.split_once('\t').unwrap();
                        let title_id: i64 = title_id.parse().unwrap();
                        let named: i64 =
                            row_named.query_row([place, title_id], |row| row.get(0))?;
                        assert_eq!(named, place);
                        let book = book.query_row([title_id], |row| row.get(0))?;
                        held.push((series.clone(), book, words.to_owned()));
                    }
                }
                held.sort();
                Ok(held)
            })
            .await
            .unwrap()
    }

    /// What the index should find, read from the books and their details without it.
    async fn held(&self) -> Indexed {
        self.store
            .database()
            .read(|connection| {
                let held = connection
                    .prepare(
                        "SELECT series.title, book.id, book_details.title, book.title
                        FROM book_details
                        JOIN book ON book.id = book_details.book_id
                        JOIN series ON series.local_id = book.series_local_id
                        WHERE book_details.title IS NOT NULL",
                    )?
                    .query_map([], |row| {
                        Ok(((row.get(0)?, row.get(1)?, row.get(2)?), row.get(3)?))
                    })?
                    .collect::<Result<Vec<((String, Vec<u8>, String), String)>, _>>()?;
                Ok(held
                    .into_iter()
                    .filter(|((_, _, title), file_title)| {
                        TITLES.iter().any(|(indexed, _)| indexed == title) && title != file_title
                    })
                    .map(|(held, _)| held)
                    .collect())
            })
            .await
            .unwrap()
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn holds_every_chapter_title_in_the_series_its_book_is_in_through_any_changes(
        changes in vec(change(), 1..32),
    ) {
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();

        let (indexed, rows, lines, held) = runtime.block_on(async {
            let mut library = Library::open("series-chapter-titles").await;
            for change in changes {
                library.apply(change).await;
            }
            let (indexed, rows) = library.indexed().await;
            (indexed, rows, library.lines().await, library.held().await)
        });

        prop_assert_eq!(&indexed, &held);
        prop_assert_eq!(rows, [held.len(); 2]);
        let mut held_in_lines: Vec<_> = held
            .into_iter()
            .map(|(series, book, title)| {
                let (_, words) = TITLES.iter().find(|(held, _)| *held == title).unwrap();
                (series, book, words.to_lowercase())
            })
            .collect();
        held_in_lines.sort();
        prop_assert_eq!(lines, held_in_lines);
    }
}
