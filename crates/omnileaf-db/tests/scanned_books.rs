#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod stored_paths;
mod support;

use std::path::{Path, PathBuf};

use omnileaf_db::{
    Database, Error,
    catalog::{
        AgeRating, BookDetails, BookFile, BookListing, BookNumber, BookPerson, NamedSeries,
        NewBook, NewRoot, NewSeries, NumberRange, Numbering, PageRequest, PageSize, PersonRole,
        ReadingDirection, RootId, RootKind, RootLocator, ScannedBook, SeriesFolder, SeriesNaming,
        Sourced, ValueSource, add_book, add_root, record_moved_books, record_page_count,
        record_scanned_books, root_files, series_books,
    },
    rusqlite::{Row, types::Value},
};
use omnileaf_sync_proto::{BookId, Fingerprint, ImageEntry, SeriesId, SourceId};
use stored_paths::stored_location;
use support::{ScratchFolder, library_config};

const ADDED_AT_MS: i64 = 1_790_000_000_000;
const MODIFIED_AT_MS: i64 = 1_780_000_000_000;
const PAGE_COUNT: u32 = 24;
const PAGE_COUNT_AFTER_EDIT: u32 = 26;

struct Library {
    database: Database,
    root: RootId,
    _folder: ScratchFolder,
}

#[derive(Debug, PartialEq, Eq)]
struct StoredFile {
    book: Vec<u8>,
    location: Vec<u8>,
    size_bytes: i64,
    modified_at_ms: i64,
    rev: i64,
}

impl Library {
    async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from("/media/Sample Library")),
            added_at_ms: ADDED_AT_MS,
        };
        let root = database
            .write(move |transaction| add_root(transaction, &root))
            .await
            .unwrap();
        Self {
            database,
            root,
            _folder: folder,
        }
    }

    fn found(&self, series: &str, location: impl Into<PathBuf>, page_crc: u32) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(series, ADDED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: fingerprint(page_crc),
            title: format!("Volume {page_crc:02}"),
            added_at_ms: ADDED_AT_MS,
            page_count: PAGE_COUNT,
            details: Some(BookDetails::default()),
            file: BookFile {
                root: self.root,
                location: location.into(),
                size_bytes: u64::from(page_crc) * 100,
                modified_at_ms: MODIFIED_AT_MS,
            },
            numbering: None,
            name_language: None,
        }
    }

    fn found_in_folder(&self, series_folder: &str, book: &str, page_crc: u32) -> ScannedBook {
        let title = series_folder.rsplit('/').next().unwrap();
        ScannedBook {
            series: series_in_folder("Sample Library", series_folder, ADDED_AT_MS),
            title: book.to_owned(),
            ..self.found(title, format!("{series_folder}/{book}.cbz"), page_crc)
        }
    }

    async fn record(&self, scanned: ScannedBook) -> SeriesId {
        let filed_in = self
            .database
            .write(move |transaction| record_scanned_books(transaction, &[scanned]))
            .await
            .unwrap();
        *filed_in.first().unwrap()
    }

    async fn series(&self) -> Vec<(String, i64)> {
        self.rows(
            "SELECT title, book_count FROM series ORDER BY local_id",
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .await
    }

    /// Whether the details of the book in each file have been read, so that a rescan passes it over.
    async fn with_details_read(&self) -> Vec<bool> {
        let root = self.root;
        let files = self
            .database
            .read(move |connection| root_files(connection, root))
            .await
            .unwrap();
        files.into_iter().map(|file| file.has_details).collect()
    }

    async fn books(&self) -> Vec<String> {
        self.rows("SELECT title FROM book ORDER BY title", |row| row.get(0))
            .await
    }

    async fn files(&self) -> Vec<StoredFile> {
        self.rows(
            "SELECT book_id, location, size_bytes, modified_at_ms, rev FROM book_file ORDER BY id",
            |row| {
                Ok(StoredFile {
                    book: row.get(0)?,
                    location: row.get(1)?,
                    size_bytes: row.get(2)?,
                    modified_at_ms: row.get(3)?,
                    rev: row.get(4)?,
                })
            },
        )
        .await
    }

    async fn page_counts(&self, series: SeriesId) -> Vec<Option<u32>> {
        let request = PageRequest {
            after: None,
            size: PageSize::try_from(10).unwrap(),
        };
        let page = self
            .database
            .read(move |connection| {
                series_books(connection, series, BookListing::IN_ORDER, &request)
            })
            .await
            .unwrap();
        page.items.into_iter().map(|book| book.page_count).collect()
    }

    async fn details(&self) -> Vec<Vec<Value>> {
        self.rows(
            "SELECT series, number, title, volume, summary, publisher, format, language,
                reading_direction, age_rating, year, is_manga
            FROM book_details ORDER BY book_id",
            |row| {
                (0..row.as_ref().column_count())
                    .map(|column| row.get(column))
                    .collect()
            },
        )
        .await
    }

    async fn people(&self) -> Vec<(String, String)> {
        self.rows(
            "SELECT role, name FROM book_person ORDER BY role, name",
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .await
    }

    async fn tags(&self) -> Vec<(String, String)> {
        self.rows(
            "SELECT kind, name FROM book_tag ORDER BY kind, name",
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .await
    }

    async fn changes_recording(&self, scanned: ScannedBook) -> u64 {
        self.database
            .write(move |transaction| {
                let before = transaction.total_changes();
                record_scanned_books(transaction, &[scanned])?;
                Ok(transaction.total_changes() - before)
            })
            .await
            .unwrap()
    }

    async fn changes_retitling_in_place(&self, title: &'static str) -> u64 {
        self.database
            .write(move |transaction| {
                let before = transaction.total_changes();
                transaction.execute_batch("SAVEPOINT retitled")?;
                transaction.execute("UPDATE book SET title = ?1", [title])?;
                transaction.execute_batch("RELEASE retitled")?;
                Ok(transaction.total_changes() - before)
            })
            .await
            .unwrap()
    }

    async fn rows<T: Send + 'static>(
        &self,
        sql: &'static str,
        read: fn(&Row<'_>) -> omnileaf_db::rusqlite::Result<T>,
    ) -> Vec<T> {
        self.database
            .read(move |connection| {
                Ok(connection
                    .prepare(sql)?
                    .query_map([], read)?
                    .collect::<Result<_, _>>()?)
            })
            .await
            .unwrap()
    }
}

fn series_in_folder(linked_folder: &str, series_folder: &str, added_at_ms: i64) -> NewSeries {
    NewSeries::folder(
        SeriesFolder {
            linked_folder,
            location: Path::new(series_folder),
        },
        SeriesNaming {
            title: Sourced {
                value: series_folder.rsplit('/').next().unwrap().to_owned(),
                source: ValueSource::FolderName,
            },
            year: None,
        },
        added_at_ms,
    )
    .unwrap()
}

fn fingerprint(page_crc: u32) -> Fingerprint {
    Fingerprint::pmf1([ImageEntry {
        crc32: page_crc,
        size: 1,
    }])
    .unwrap()
}

fn sample_details() -> BookDetails {
    BookDetails {
        series: Some("Sample Series 01".to_owned()),
        number: Some("1".to_owned()),
        title: Some("Sample Story".to_owned()),
        volume: Some(1),
        summary: Some("A sample summary.".to_owned()),
        people: vec![
            person(PersonRole::Writer, "Sample Author"),
            person(PersonRole::Penciller, "Sample Artist"),
        ],
        publisher: Some("Sample Publisher".to_owned()),
        format: Some("Digital".to_owned()),
        genres: vec!["Mystery".to_owned()],
        tags: vec!["harbour".to_owned()],
        language: Some("en".to_owned()),
        reading_direction: Some(ReadingDirection::RightToLeft),
        is_manga: Some(true),
        age_rating: Some(AgeRating::Teen),
        year: Some(2019),
    }
}

fn person(role: PersonRole, name: &str) -> BookPerson {
    BookPerson {
        role,
        name: name.to_owned(),
    }
}

fn text(value: &str) -> Value {
    Value::Text(value.to_owned())
}

fn pairs(rows: &[(&str, &str)]) -> Vec<(String, String)> {
    rows.iter()
        .map(|(code, name)| ((*code).to_owned(), (*name).to_owned()))
        .collect()
}

fn book_id(page_crc: u32) -> Vec<u8> {
    BookId::local(&fingerprint(page_crc)).as_bytes().to_vec()
}

#[tokio::test]
async fn adds_the_series_the_book_and_the_file_a_scan_found() {
    let library = Library::open("scanned-new").await;

    library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;

    assert_eq!(library.series().await, [("Sample Series 01".to_owned(), 1)]);
    assert_eq!(library.books().await, ["Volume 01"]);
    assert_eq!(
        library.files().await,
        [StoredFile {
            book: book_id(1),
            location: stored_location("Sample Series 01/Volume 01.cbz"),
            size_bytes: 100,
            modified_at_ms: MODIFIED_AT_MS,
            rev: 1,
        }]
    );
}

#[tokio::test]
async fn files_each_book_of_a_batch_in_the_series_its_folder_names() {
    let library = Library::open("scanned-batch").await;
    let batch = vec![
        library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1),
        library.found("Sample Series 02", "Sample Series 02/Volume 02.cbz", 2),
        library.found("Sample Series 01", "Sample Series 01/Volume 03.cbz", 3),
    ];
    let expected: Vec<SeriesId> = batch.iter().map(|book| book.series.id()).collect();

    let filed_in = library
        .database
        .write(move |transaction| record_scanned_books(transaction, &batch))
        .await
        .unwrap();

    assert_eq!(filed_in, expected);
    assert_eq!(
        library.series().await,
        [
            ("Sample Series 01".to_owned(), 2),
            ("Sample Series 02".to_owned(), 1)
        ]
    );
}

#[tokio::test]
async fn keeps_one_book_and_one_file_when_a_file_is_scanned_again() {
    let library = Library::open("scanned-again").await;
    let found = library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1);
    library.record(found.clone()).await;

    library.record(found).await;

    assert_eq!(library.series().await, [("Sample Series 01".to_owned(), 1)]);
    assert_eq!(library.books().await, ["Volume 01"]);
    assert_eq!(
        library
            .files()
            .await
            .iter()
            .map(|file| file.rev)
            .collect::<Vec<_>>(),
        [1]
    );
}

#[tokio::test]
async fn points_a_changed_file_at_the_book_it_now_holds_and_counts_up_its_revision() {
    let library = Library::open("scanned-changed").await;
    let location = "Sample Series 01/Volume 01.cbz";
    library
        .record(library.found("Sample Series 01", location, 1))
        .await;

    library
        .record(library.found("Sample Series 01", location, 2))
        .await;

    let files = library.files().await;
    assert_eq!(
        files
            .iter()
            .map(|file| (file.book.clone(), file.size_bytes, file.rev))
            .collect::<Vec<_>>(),
        [(book_id(2), 200, 2)]
    );
}

#[tokio::test]
async fn adds_books_from_folders_whose_names_normalise_alike_to_one_series() {
    let library = Library::open("scanned-shared-series").await;
    library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;

    library
        .record(library.found(
            "SAMPLE  series 01",
            "Elsewhere/SAMPLE  series 01/Volume 02.cbz",
            2,
        ))
        .await;

    assert_eq!(library.series().await, [("Sample Series 01".to_owned(), 2)]);
}

#[tokio::test]
async fn files_a_book_found_again_in_another_series_where_it_was_first_found() {
    let library = Library::open("scanned-elsewhere").await;
    let first = library.found_in_folder("Sample Series 01", "Volume 01", 1);
    let first_series = first.series.id();
    library.record(first).await;

    let filed_in = library
        .record(library.found_in_folder("Sample Series 02", "Volume 01", 1))
        .await;

    assert_eq!(filed_in, first_series);
}

#[tokio::test]
async fn refiles_a_moved_book_in_the_series_and_under_the_title_of_its_new_place() {
    let library = Library::open("scanned-moved").await;
    library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;
    let mut moved = library.found(
        "Sample Series 02",
        "Sample Series 02/Volume 01 (fixed).cbz",
        1,
    );
    moved.title = "Volume 01 (fixed)".to_owned();
    let new_series = moved.series.id();

    let filed_in = library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(filed_in, [new_series]);
    assert_eq!(
        library.series().await,
        [
            ("Sample Series 01".to_owned(), 0),
            ("Sample Series 02".to_owned(), 1)
        ]
    );
    assert_eq!(library.books().await, ["Volume 01 (fixed)"]);
}

#[tokio::test]
async fn adds_a_moved_book_the_catalog_no_longer_holds() {
    let library = Library::open("scanned-moved-new").await;
    let moved = library.found("Sample Series 02", "Sample Series 02/Volume 01.cbz", 1);

    library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(library.series().await, [("Sample Series 02".to_owned(), 1)]);
    assert_eq!(library.books().await, ["Volume 01"]);
}

#[cfg(unix)]
#[tokio::test]
async fn keeps_a_book_file_location_that_is_not_unicode_byte_for_byte() {
    use std::{ffi::OsString, os::unix::ffi::OsStringExt};
    let library = Library::open("scanned-bytes").await;
    let location = b"Sample Series 01/Volume \xff.cbz".to_vec();

    library
        .record(library.found("Sample Series 01", OsString::from_vec(location.clone()), 1))
        .await;

    assert_eq!(
        library
            .files()
            .await
            .into_iter()
            .map(|file| file.location)
            .collect::<Vec<_>>(),
        [location]
    );
}

#[tokio::test]
async fn refuses_a_book_whose_series_name_is_held_by_another_series_id() {
    let library = Library::open("scanned-name-taken").await;
    library
        .database
        .write(|transaction| {
            Ok(transaction.execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )?)
        })
        .await
        .unwrap();
    let found = library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1);
    let series = found.series.id();

    let outcome = library
        .database
        .write(move |transaction| record_scanned_books(transaction, &[found]))
        .await;

    assert!(matches!(outcome, Err(Error::UnknownSeries { id }) if id == series));
    assert!(library.files().await.is_empty());
}

#[tokio::test]
async fn keeps_how_many_pages_each_book_a_scan_found_holds() {
    let library = Library::open("scanned-page-count").await;

    let series = library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;

    assert_eq!(library.page_counts(series).await, [Some(PAGE_COUNT)]);
}

#[tokio::test]
async fn counts_a_moved_book_s_pages_as_its_new_place_holds_them() {
    let library = Library::open("moved-page-count").await;
    let series = library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;
    let moved = ScannedBook {
        page_count: PAGE_COUNT_AFTER_EDIT,
        ..library.found("Sample Series 01", "Sample Series 01/Volume 1.cbz", 1)
    };

    library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(
        library.page_counts(series).await,
        [Some(PAGE_COUNT_AFTER_EDIT)]
    );
}

#[tokio::test]
async fn knows_no_page_count_for_a_book_added_without_one_until_it_is_recorded() {
    let library = Library::open("recorded-page-count").await;
    let series = NewSeries::local("Sample Series 01", ADDED_AT_MS).unwrap();
    let book = NewBook {
        fingerprint: fingerprint(1),
        series: series.id(),
        title: "Volume 01".to_owned(),
        added_at_ms: ADDED_AT_MS,
        page_count: None,
        numbering: None,
        name_language: None,
    };
    let id = book.id();
    library
        .database
        .write(move |transaction| {
            omnileaf_db::catalog::add_series(transaction, &series)?;
            add_book(transaction, &book)
        })
        .await
        .unwrap();
    let before = library
        .page_counts(SeriesId::local("Sample Series 01").unwrap())
        .await;

    library
        .database
        .write(move |transaction| record_page_count(transaction, id, PAGE_COUNT))
        .await
        .unwrap();

    let after = library
        .page_counts(SeriesId::local("Sample Series 01").unwrap())
        .await;
    assert_eq!((before, after), (vec![None], vec![Some(PAGE_COUNT)]));
}

#[tokio::test]
async fn keeps_the_details_a_scan_read_from_a_book() {
    let library = Library::open("scanned-details").await;
    let found = ScannedBook {
        details: Some(sample_details()),
        ..library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1)
    };

    library.record(found).await;

    assert_eq!(
        library.details().await,
        [vec![
            text("Sample Series 01"),
            text("1"),
            text("Sample Story"),
            Value::Integer(1),
            text("A sample summary."),
            text("Sample Publisher"),
            text("Digital"),
            text("en"),
            text("right_to_left"),
            text("teen"),
            Value::Integer(2019),
            Value::Integer(1),
        ]]
    );
    assert_eq!(
        library.people().await,
        pairs(&[("penciller", "Sample Artist"), ("writer", "Sample Author")])
    );
    assert_eq!(
        library.tags().await,
        pairs(&[("genre", "Mystery"), ("tag", "harbour")])
    );
}

#[tokio::test]
async fn marks_a_book_whose_files_give_no_details_as_read_for_them() {
    let library = Library::open("scanned-no-details").await;

    library
        .record(library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1))
        .await;

    assert_eq!(library.details().await, [vec![Value::Null; 12]]);
}

#[tokio::test]
async fn keeps_the_details_a_book_gives_when_scanned_again() {
    let library = Library::open("scanned-details-again").await;
    let location = "Sample Series 01/Volume 01.cbz";
    library
        .record(ScannedBook {
            details: Some(sample_details()),
            ..library.found("Sample Series 01", location, 1)
        })
        .await;
    let edited = BookDetails {
        summary: None,
        people: vec![
            person(PersonRole::Writer, "Sample Author"),
            person(PersonRole::Inker, "Second Artist"),
        ],
        tags: vec!["storms".to_owned()],
        ..sample_details()
    };

    library
        .record(ScannedBook {
            details: Some(edited),
            ..library.found("Sample Series 01", location, 1)
        })
        .await;

    assert_eq!(library.details().await[0][4], Value::Null);
    assert_eq!(
        library.people().await,
        pairs(&[("inker", "Second Artist"), ("writer", "Sample Author")])
    );
    assert_eq!(
        library.tags().await,
        pairs(&[("genre", "Mystery"), ("tag", "storms")])
    );
}

#[tokio::test]
async fn writes_nothing_when_a_book_is_scanned_again_with_the_same_details() {
    let library = Library::open("scanned-details-unchanged").await;
    let found = ScannedBook {
        details: Some(sample_details()),
        ..library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1)
    };
    library.record(found.clone()).await;

    let changes = library.changes_recording(found).await;

    assert_eq!(changes, 0);
}

#[tokio::test]
async fn keeps_what_was_read_of_a_book_found_elsewhere_until_its_details_are_read_again() {
    let library = Library::open("scanned-details-unread").await;
    let read = ScannedBook {
        details: Some(sample_details()),
        ..library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1)
    };
    let unread = ScannedBook {
        title: "Another name".to_owned(),
        details: None,
        ..library.found("Sample Series 02", "Sample Series 02/another name.cbz", 1)
    };
    let filed_in = library.record(read.clone()).await;
    let people = library.people().await;

    assert_eq!(library.record(unread).await, filed_in);

    assert_eq!(library.books().await, ["Volume 01"]);
    assert_eq!(library.people().await, people);
    assert_eq!(library.files().await.len(), 2);
    assert_eq!(library.with_details_read().await, [false, false]);
    library.record(read).await;
    assert_eq!(library.with_details_read().await, [true, true]);
}

#[tokio::test]
async fn adds_a_new_book_to_be_read_again_while_its_details_are_unread() {
    let library = Library::open("scanned-details-never-read").await;
    let unread = ScannedBook {
        details: None,
        ..library.found("Sample Series 01", "Sample Series 01/Volume 01.cbz", 1)
    };

    library.record(unread).await;

    assert_eq!(library.books().await, ["Volume 01"]);
    assert_eq!(library.with_details_read().await, [false]);
}

#[tokio::test]
async fn keeps_the_title_and_year_of_a_folder_series_and_where_each_came_from() {
    let library = Library::open("scanned-folder-naming").await;
    let found = ScannedBook {
        series: NewSeries::folder(
            SeriesFolder {
                linked_folder: "Sample Library",
                location: Path::new("Sample Series 04 (2019)"),
            },
            SeriesNaming {
                title: Sourced {
                    value: "Sample Series 04".to_owned(),
                    source: ValueSource::FolderName,
                },
                year: Some(Sourced {
                    value: 2019,
                    source: ValueSource::FolderName,
                }),
            },
            ADDED_AT_MS,
        )
        .unwrap(),
        ..library.found("Sample Series 04", "Sample Series 04 (2019)/v01.cbz", 1)
    };

    library.record(found).await;

    let named: Vec<Vec<Value>> = library
        .rows(
            "SELECT title, year, year_source, title_source FROM series",
            |row| (0..4).map(|column| row.get(column)).collect(),
        )
        .await;
    assert_eq!(
        named,
        [vec![
            text("Sample Series 04"),
            Value::Integer(2019),
            text("folder_name"),
            text("folder_name"),
        ]]
    );
}

#[tokio::test]
async fn keeps_same_name_folders_in_two_places_as_two_series() {
    let library = Library::open("scanned-same-name-folders").await;
    library
        .record(library.found_in_folder("Author A/Sample Series 02", "v01", 1))
        .await;

    library
        .record(library.found_in_folder("Author B/Sample Series 02", "v01", 2))
        .await;

    assert_eq!(
        library.series().await,
        [
            ("Sample Series 02".to_owned(), 1),
            ("Sample Series 02".to_owned(), 1)
        ]
    );
}

#[tokio::test]
async fn refiles_a_book_whose_only_file_is_scanned_again_in_another_series() {
    let library = Library::open("scanned-only-file-refiled").await;
    let first = library.found_in_folder("Sample Series 01", "v01", 1);
    let location = first.file.location.clone();
    library.record(first).await;
    let again = ScannedBook {
        file: BookFile {
            location,
            ..library.found_in_folder("Sample Series 02", "v01", 1).file
        },
        numbering: Some(Numbering::Volume {
            numbers: Sourced {
                value: NumberRange::single(BookNumber::from_thousandths(1000)),
                source: ValueSource::FileName,
            },
        }),
        ..library.found_in_folder("Sample Series 02", "Sample Series 02 v01", 1)
    };

    library.record(again).await;

    assert_eq!(
        library.series().await,
        [
            ("Sample Series 01".to_owned(), 0),
            ("Sample Series 02".to_owned(), 1)
        ]
    );
    assert_eq!(library.books().await, ["Sample Series 02 v01"]);
    assert_eq!(
        library
            .rows("SELECT kind FROM book", |row| row.get::<_, String>(0))
            .await,
        ["volume"]
    );
}

#[tokio::test]
async fn refiles_a_book_held_in_two_files_out_of_a_series_kept_by_its_name() {
    let library = Library::open("scanned-two-files-out-of-name-series").await;
    library
        .record(library.found("Sample Series 01", "Sample Series 01/v01.cbz", 1))
        .await;
    library
        .record(library.found("Sample Series 01", "Sample Series 01/v01 copy.cbz", 1))
        .await;

    library
        .record(library.found_in_folder("Sample Series 01", "v01", 1))
        .await;

    assert_eq!(
        library.series().await,
        [
            ("Sample Series 01".to_owned(), 0),
            ("Sample Series 01".to_owned(), 1)
        ]
    );
}

#[tokio::test]
async fn writes_only_the_book_and_its_title_index_when_a_book_is_scanned_again_under_another_title()
{
    let library = Library::open("scanned-retitled").await;
    let retitled_in_place = Library::open("scanned-retitled-in-place").await;
    for library in [&library, &retitled_in_place] {
        library
            .record(library.found_in_folder("Sample Series 01", "v01", 1))
            .await;
    }
    let retitled = ScannedBook {
        title: "Volume 01".to_owned(),
        ..library.found_in_folder("Sample Series 01", "v01", 1)
    };
    let in_place = retitled_in_place
        .changes_retitling_in_place("Volume 01")
        .await;

    let changes = library.changes_recording(retitled).await;

    assert_eq!(changes, in_place);
}

#[tokio::test]
async fn keeps_when_a_series_was_added_once_its_books_move_to_their_folder_series() {
    let library = Library::open("scanned-added-time-kept").await;
    library
        .record(library.found("Sample Series 01", "Sample Series 01/v01.cbz", 1))
        .await;
    let read_again = ScannedBook {
        series: series_in_folder("Sample Library", "Sample Series 01", ADDED_AT_MS + 1_000),
        ..library.found_in_folder("Sample Series 01", "v01", 1)
    };

    library.record(read_again).await;

    assert_eq!(
        library
            .rows("SELECT added_at_ms FROM series ORDER BY local_id", |row| {
                row.get::<_, i64>(0)
            })
            .await,
        [ADDED_AT_MS, ADDED_AT_MS]
    );
}

#[tokio::test]
async fn keeps_series_in_folders_whose_names_normalise_to_the_same_path_apart() {
    let library = Library::open("scanned-fullwidth-solidus").await;
    let named = ScannedBook {
        series: series_in_folder(
            "Sample Library\u{ff0f}Author A",
            "Sample Series 02",
            ADDED_AT_MS,
        ),
        ..library.found_in_folder("Sample Series 02", "v01", 1)
    };
    library.record(named).await;
    let nested = ScannedBook {
        series: series_in_folder("Sample Library", "Author A/Sample Series 02", ADDED_AT_MS),
        ..library.found_in_folder("Author A/Sample Series 02", "v01", 2)
    };

    library.record(nested).await;

    assert_eq!(
        library.series().await,
        [
            ("Sample Series 02".to_owned(), 1),
            ("Sample Series 02".to_owned(), 1)
        ]
    );
}

#[tokio::test]
async fn renames_a_series_only_when_a_title_from_a_more_trusted_source_arrives() {
    let library = Library::open("scanned-series-title-trust").await;
    library
        .record(library.found_in_folder("Sample Series 02", "v01", 1))
        .await;
    let named_in_files = SeriesNaming {
        title: Sourced {
            value: "Sample Series 07".to_owned(),
            source: ValueSource::Files,
        },
        year: None,
    };
    let renamed = ScannedBook {
        series: NewSeries::folder(
            SeriesFolder {
                linked_folder: "Sample Library",
                location: Path::new("Sample Series 02"),
            },
            named_in_files,
            ADDED_AT_MS,
        )
        .unwrap(),
        ..library.found_in_folder("Sample Series 02", "v02", 2)
    };
    library.record(renamed).await;

    library
        .record(library.found_in_folder("Sample Series 02", "v03", 3))
        .await;

    assert_eq!(library.series().await, [("Sample Series 07".to_owned(), 3)]);
}

#[tokio::test]
async fn files_the_books_of_every_folder_whose_books_name_one_series_in_that_series() {
    let library = Library::open("scanned-joined-folders").await;
    let naming = |folder, book, page_crc| ScannedBook {
        named_series: Some(series_named("Sample Series 07")),
        ..library.found_in_folder(folder, book, page_crc)
    };
    library
        .record(library.found_in_folder("Author A/Sample Series 02", "v01", 1))
        .await;
    library
        .record(naming("Author A/Sample Series 02", "v02", 2))
        .await;
    library
        .record(naming("Author B/Sample Series 02", "v03", 3))
        .await;

    library
        .record(library.found_in_folder("Author B/Sample Series 02", "v04", 4))
        .await;

    assert_eq!(
        library.series().await,
        [
            ("Sample Series 02".to_owned(), 0),
            ("Sample Series 07".to_owned(), 4),
            ("Sample Series 02".to_owned(), 0)
        ]
    );
}

fn series_named(title: &str) -> NamedSeries {
    NamedSeries::new("comics", title, ADDED_AT_MS).unwrap()
}

#[tokio::test]
async fn files_the_books_of_folders_whose_names_normalise_alike_in_the_series_one_of_them_joins() {
    let library = Library::open("scanned-joined-folders-alike").await;
    library
        .record(library.found_in_folder("SAMPLE SERIES 02", "v02", 2))
        .await;
    library
        .record(ScannedBook {
            named_series: Some(series_named("Sample Series 07")),
            ..library.found_in_folder("Sample Series 02", "v01", 1)
        })
        .await;

    library
        .record(library.found_in_folder("SAMPLE SERIES 02", "v03", 3))
        .await;

    assert_eq!(
        library.series().await,
        [
            ("SAMPLE SERIES 02".to_owned(), 0),
            ("Sample Series 07".to_owned(), 3)
        ]
    );
}
