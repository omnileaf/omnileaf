#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;

use std::path::PathBuf;

use omnileaf_db::{
    Database,
    catalog::{
        BookDetails, BookFile, BookListing, BookNumber, BookSection, BookSummary, BooksShown,
        ChapterVolume, NewRoot, NewSeries, NumberRange, Numbering, PageRequest, PageSize, RootId,
        RootKind, RootLocator, ScannedBook, SectionRead, SeriesFilter, SeriesListing, SeriesOrder,
        SeriesSort, SortDirection, Sourced, ValueSource, VolumeOverview, VolumesRead, add_root,
        record_moved_books, record_scanned_books, remove_root, series_books,
        series_chapter_volumes, series_numberings, series_page, series_sections_read,
        series_volume, series_volumes_read,
    },
    rusqlite::types::Value,
};
use omnileaf_sync_proto::{Fingerprint, ImageEntry};
use support::{ScratchFolder, library_config};

const ADDED_AT_MS: i64 = 1_790_000_000_000;
const SERIES: &str = "Sample Series 01";

type StoredNumbers = (String, Vec<Value>);

type SeriesCounts = (String, u32, u32, u32);

struct Library {
    database: Database,
    root: RootId,
    _folder: ScratchFolder,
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

    fn found(&self, title: &str, numbering: Option<Numbering>) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(SERIES, ADDED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: fingerprint_of(title),
            title: title.to_owned(),
            added_at_ms: ADDED_AT_MS,
            page_count: 1,
            details: Some(BookDetails::default()),
            file: BookFile {
                root: self.root,
                location: PathBuf::from(format!("{SERIES}/{title}.cbz")),
                size_bytes: 1,
                modified_at_ms: ADDED_AT_MS,
            },
            numbering,
            name_language: None,
        }
    }

    async fn record(&self, scanned: Vec<ScannedBook>) {
        self.database
            .write(move |transaction| record_scanned_books(transaction, &scanned))
            .await
            .unwrap();
    }

    async fn titles_in_reading_order(&self) -> Vec<String> {
        self.listed(BookListing::IN_ORDER, 10)
            .await
            .into_iter()
            .map(|book| book.title)
            .collect()
    }

    async fn listed(&self, listing: BookListing, page_size: u16) -> Vec<BookSummary> {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        let mut listed = Vec::new();
        let mut after = None;
        loop {
            let request = PageRequest {
                after,
                size: PageSize::try_from(page_size).unwrap(),
            };
            let page = self
                .database
                .read(move |connection| series_books(connection, series, listing, &request))
                .await
                .unwrap();
            listed.extend(page.items);
            let Some(next) = page.next else {
                return listed;
            };
            after = Some(next.to_string().parse().unwrap());
        }
    }

    async fn change(&self, statement: &'static str) {
        self.database
            .write(move |transaction| {
                transaction.execute(statement, [])?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn volume_overview(&self, thousandths: u32) -> Option<VolumeOverview> {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        self.database
            .read(move |connection| {
                series_volume(
                    connection,
                    series,
                    BookNumber::from_thousandths(thousandths),
                )
            })
            .await
            .unwrap()
    }

    async fn up_next_in(&self, thousandths: u32) -> Option<(String, u32)> {
        self.volume_overview(thousandths)
            .await
            .unwrap()
            .up_next
            .map(|book| (book.title, book.position))
    }

    async fn chapter_volumes(&self) -> Vec<ChapterVolume> {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        self.database
            .read(move |connection| series_chapter_volumes(connection, series))
            .await
            .unwrap()
    }

    async fn sections_read(&self) -> Vec<SectionRead> {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        self.database
            .read(move |connection| series_sections_read(connection, series))
            .await
            .unwrap()
    }

    async fn volumes_read(&self) -> VolumesRead {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        self.database
            .read(move |connection| series_volumes_read(connection, series))
            .await
            .unwrap()
    }

    async fn series_counts(&self) -> Vec<SeriesCounts> {
        let listing = SeriesListing {
            sort: SeriesSort::ascending(SeriesOrder::Title),
            filter: SeriesFilter::NONE,
        };
        let request = PageRequest {
            after: None,
            size: PageSize::try_from(10).unwrap(),
        };
        let page = self
            .database
            .read(move |connection| series_page(connection, &listing, &request))
            .await
            .unwrap();
        page.items
            .into_iter()
            .map(|series| {
                (
                    series.title,
                    series.book_count,
                    series.volume_count,
                    series.chapter_count,
                )
            })
            .collect()
    }

    async fn numbers(&self) -> Vec<StoredNumbers> {
        self.database
            .read(|connection| {
                Ok(connection
                    .prepare(
                        "SELECT title, kind, first_number, last_number, number_source,
                            volume_number, volume_source
                        FROM book ORDER BY title",
                    )?
                    .query_map([], |row| {
                        Ok((
                            row.get(0)?,
                            (1..7)
                                .map(|column| row.get(column))
                                .collect::<Result<_, _>>()?,
                        ))
                    })?
                    .collect::<Result<_, _>>()?)
            })
            .await
            .unwrap()
    }
}

fn fingerprint_of(title: &str) -> Fingerprint {
    let crc32 = title.bytes().fold(0_u32, |crc, byte| {
        crc.wrapping_mul(31).wrapping_add(u32::from(byte))
    });
    Fingerprint::pmf1([ImageEntry { crc32, size: 1 }]).unwrap()
}

fn numbers(first: u32, last: u32, source: ValueSource) -> Sourced<NumberRange> {
    let range = NumberRange::new(
        BookNumber::from_thousandths(first),
        BookNumber::from_thousandths(last),
    );
    Sourced {
        value: range.unwrap(),
        source,
    }
}

fn volume(thousandths: u32, source: ValueSource) -> Sourced<BookNumber> {
    Sourced {
        value: BookNumber::from_thousandths(thousandths),
        source,
    }
}

fn placed(
    kind: &str,
    numbers: Option<(i64, i64, &str)>,
    volume: Option<(i64, &str)>,
) -> Vec<Value> {
    let (first, last, number_source) = numbers.map_or(
        (Value::Null, Value::Null, Value::Null),
        |(first, last, source)| (Value::Integer(first), Value::Integer(last), text(source)),
    );
    let (volume, volume_source) = volume.map_or((Value::Null, Value::Null), |(volume, source)| {
        (Value::Integer(volume), text(source))
    });
    vec![
        text(kind),
        first,
        last,
        number_source,
        volume,
        volume_source,
    ]
}

fn stored(title: &str, columns: Vec<Value>) -> StoredNumbers {
    (title.to_owned(), columns)
}

fn text(value: &str) -> Value {
    Value::Text(value.to_owned())
}

#[tokio::test]
async fn keeps_the_kind_numbers_volume_and_their_sources_for_each_book_a_scan_placed() {
    let library = Library::open("placed-books").await;
    let found = vec![
        library.found(
            "v01-03",
            Some(Numbering::Volume {
                numbers: numbers(1000, 3000, ValueSource::FileName),
            }),
        ),
        library.found(
            "v03 c012.5",
            Some(Numbering::Chapter {
                number: Some(numbers(12_500, 12_500, ValueSource::FileName)),
                volume: Some(volume(3000, ValueSource::FolderName)),
            }),
        ),
        library.found(
            "Afterword",
            Some(Numbering::Chapter {
                number: None,
                volume: None,
            }),
        ),
        library.found(
            "Extras",
            Some(Numbering::Special {
                number: Some(numbers(1000, 1000, ValueSource::Files)),
            }),
        ),
        library.found("Not placed", None),
    ];

    library.record(found).await;

    assert_eq!(
        library.numbers().await,
        [
            stored("Afterword", placed("chapter", None, None)),
            stored(
                "Extras",
                placed("special", Some((1000, 1000, "files")), None)
            ),
            stored("Not placed", vec![Value::Null; 6]),
            stored(
                "v01-03",
                placed("volume", Some((1000, 3000, "file_name")), None)
            ),
            stored(
                "v03 c012.5",
                placed(
                    "chapter",
                    Some((12_500, 12_500, "file_name")),
                    Some((3000, "folder_name")),
                ),
            ),
        ]
    );
}

#[tokio::test]
async fn refiles_a_moved_book_under_the_numbers_its_new_place_gives() {
    let library = Library::open("placed-moved").await;
    let chapter = |volume| Numbering::Chapter {
        number: Some(numbers(12_000, 12_000, ValueSource::FileName)),
        volume,
    };
    library
        .record(vec![library.found("c012", Some(chapter(None)))])
        .await;
    let moved = library.found(
        "c012",
        Some(chapter(Some(volume(3000, ValueSource::FolderName)))),
    );

    library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(
        library.numbers().await,
        [stored(
            "c012",
            placed(
                "chapter",
                Some((12_000, 12_000, "file_name")),
                Some((3000, "folder_name")),
            ),
        )]
    );
}

#[tokio::test]
async fn lists_the_books_of_a_series_in_reading_order_by_their_numbers() {
    let library = Library::open("placed-order").await;
    let chapter = |number| Numbering::Chapter {
        number: Some(numbers(number, number, ValueSource::FileName)),
        volume: None,
    };
    let found = vec![
        library.found(
            "Sample Series 01 Sketches",
            Some(Numbering::Special { number: None }),
        ),
        library.found("c010", Some(chapter(10_000))),
        library.found("c002", Some(chapter(2000))),
        library.found(
            "Volume 1",
            Some(Numbering::Volume {
                numbers: numbers(1000, 1000, ValueSource::FolderName),
            }),
        ),
    ];

    library.record(found).await;

    assert_eq!(
        library.titles_in_reading_order().await,
        ["Volume 1", "c002", "c010", "Sample Series 01 Sketches"]
    );
}

fn every_section(library: &Library) -> Vec<ScannedBook> {
    vec![
        library.found(
            "Volume 1",
            Some(Numbering::Volume {
                numbers: numbers(1000, 1000, ValueSource::FolderName),
            }),
        ),
        library.found(
            "v02 c003",
            Some(Numbering::Chapter {
                number: Some(numbers(3000, 3000, ValueSource::FileName)),
                volume: Some(volume(2000, ValueSource::FileName)),
            }),
        ),
        library.found(
            "c010",
            Some(Numbering::Chapter {
                number: Some(numbers(10_000, 10_000, ValueSource::FileName)),
                volume: None,
            }),
        ),
        library.found(
            "c011",
            Some(Numbering::Chapter {
                number: Some(numbers(11_000, 11_000, ValueSource::FileName)),
                volume: None,
            }),
        ),
        library.found(
            "c012",
            Some(Numbering::Chapter {
                number: Some(numbers(12_000, 12_000, ValueSource::FileName)),
                volume: None,
            }),
        ),
        library.found("Sketches", Some(Numbering::Special { number: None })),
        library.found("Not placed", None),
    ]
}

fn in_section(section: BookSection) -> BookListing {
    BookListing {
        section: Some(section),
        ..BookListing::IN_ORDER
    }
}

fn titles_and_positions(books: Vec<BookSummary>) -> Vec<(String, u32)> {
    books
        .into_iter()
        .map(|book| (book.title, book.position))
        .collect()
}

#[tokio::test]
async fn gives_each_listed_book_the_numbering_stored_for_it() {
    let library = Library::open("listed-numbering").await;
    let chapter = Numbering::Chapter {
        number: Some(numbers(12_500, 13_000, ValueSource::FileName)),
        volume: Some(volume(3000, ValueSource::FolderName)),
    };
    library
        .record(vec![
            library.found("v03 c012.5-13", Some(chapter)),
            library.found("Not placed", None),
        ])
        .await;

    let listed = library.listed(BookListing::IN_ORDER, 10).await;

    assert_eq!(
        listed
            .into_iter()
            .map(|book| (book.title, book.numbering))
            .collect::<Vec<_>>(),
        [
            ("v03 c012.5-13".to_owned(), Some(chapter)),
            ("Not placed".to_owned(), None),
        ]
    );
}

#[tokio::test]
async fn lists_only_the_books_of_the_section_asked_for_counting_places_across_the_series() {
    let library = Library::open("section-listing").await;
    library.record(every_section(&library)).await;

    let sections = [
        BookSection::Volumes,
        BookSection::Chapters,
        BookSection::Specials,
    ];
    let mut listed = Vec::new();
    for section in sections {
        listed.push(titles_and_positions(
            library.listed(in_section(section), 10).await,
        ));
    }

    assert_eq!(
        listed,
        [
            vec![("Volume 1".to_owned(), 1), ("v02 c003".to_owned(), 2)],
            vec![
                ("c010".to_owned(), 3),
                ("c011".to_owned(), 4),
                ("c012".to_owned(), 5),
            ],
            vec![("Sketches".to_owned(), 6)],
        ]
    );
}

#[tokio::test]
async fn pages_through_a_section_either_way_round_without_running_into_the_next() {
    let library = Library::open("section-paging").await;
    library.record(every_section(&library)).await;
    let last_first = BookListing {
        direction: SortDirection::Descending,
        ..in_section(BookSection::Chapters)
    };

    let first_first = library.listed(in_section(BookSection::Chapters), 1).await;
    let last_first = library.listed(last_first, 1).await;

    assert_eq!(
        [first_first, last_first]
            .map(|books| books.into_iter().map(|book| book.title).collect::<Vec<_>>()),
        [["c010", "c011", "c012"], ["c012", "c011", "c010"]]
    );
}

fn chapters_and_unnumbered(library: &Library) -> Vec<ScannedBook> {
    let numbered = [("c001", 1000), ("c002", 2000), ("c003", 3000)].map(|(title, number)| {
        library.found(
            title,
            Some(Numbering::Chapter {
                number: Some(numbers(number, number, ValueSource::FileName)),
                volume: None,
            }),
        )
    });
    let unnumbered = ["Afterword", "Extra"].map(|title| {
        library.found(
            title,
            Some(Numbering::Chapter {
                number: None,
                volume: None,
            }),
        )
    });
    numbered.into_iter().chain(unnumbered).collect()
}

#[tokio::test]
async fn lists_the_chapters_without_a_number_last_either_way_round() {
    let library = Library::open("unnumbered-chapters-last").await;
    library.record(chapters_and_unnumbered(&library)).await;
    let last_first = BookListing {
        direction: SortDirection::Descending,
        ..BookListing::IN_ORDER
    };
    let chapters_last_first = BookListing {
        direction: SortDirection::Descending,
        ..in_section(BookSection::Chapters)
    };

    let mut found = Vec::new();
    for (listing, page_size) in [
        (BookListing::IN_ORDER, 10),
        (last_first, 10),
        (last_first, 1),
        (chapters_last_first, 2),
    ] {
        found.push(titles_and_positions(
            library.listed(listing, page_size).await,
        ));
    }

    let in_order = vec![
        ("c001".to_owned(), 1),
        ("c002".to_owned(), 2),
        ("c003".to_owned(), 3),
        ("Afterword".to_owned(), 4),
        ("Extra".to_owned(), 5),
    ];
    let newest_first = vec![
        ("c003".to_owned(), 3),
        ("c002".to_owned(), 2),
        ("c001".to_owned(), 1),
        ("Extra".to_owned(), 5),
        ("Afterword".to_owned(), 4),
    ];
    assert_eq!(
        found,
        [
            in_order,
            newest_first.clone(),
            newest_first.clone(),
            newest_first
        ]
    );
}

fn chapter_numbered(library: &Library, title: &str, number: Option<u32>) -> ScannedBook {
    library.found(
        title,
        Some(Numbering::Chapter {
            number: number.map(|number| numbers(number, number, ValueSource::FileName)),
            volume: None,
        }),
    )
}

fn volume_numbered(library: &Library, title: &str, number: u32) -> ScannedBook {
    library.found(
        title,
        Some(Numbering::Volume {
            numbers: numbers(number, number, ValueSource::FileName),
        }),
    )
}

fn special_numbered(library: &Library, title: &str, number: u32) -> ScannedBook {
    library.found(
        title,
        Some(Numbering::Special {
            number: Some(numbers(number, number, ValueSource::FileName)),
        }),
    )
}

fn every_kind_of_place(library: &Library) -> Vec<ScannedBook> {
    vec![
        volume_numbered(library, "Volume 1", 1000),
        volume_numbered(library, "Volume 2", 2000),
        chapter_numbered(library, "c001", Some(1000)),
        chapter_numbered(library, "c002", Some(2000)),
        chapter_numbered(library, "Afterword", None),
        special_numbered(library, "S1", 1000),
    ]
}

fn last_first(shown: BooksShown) -> BookListing {
    BookListing {
        shown,
        direction: SortDirection::Descending,
        ..BookListing::IN_ORDER
    }
}

fn titled(books: &[(&str, u32)]) -> Vec<(String, u32)> {
    books
        .iter()
        .map(|(title, position)| ((*title).to_owned(), *position))
        .collect()
}

impl Library {
    async fn listed_at_page_sizes(
        &self,
        listing: BookListing,
        page_sizes: [u16; 2],
    ) -> [Vec<(String, u32)>; 2] {
        let mut found = [Vec::new(), Vec::new()];
        for (listed, page_size) in found.iter_mut().zip(page_sizes) {
            *listed = titles_and_positions(self.listed(listing, page_size).await);
        }
        found
    }

    async fn run(&self, statements: &'static str) {
        self.database
            .write(move |transaction| {
                transaction.execute_batch(statements)?;
                Ok(())
            })
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn lists_last_first_backwards_from_in_order_keeping_the_chapters_without_a_number_after_the_numbered_ones()
 {
    let library = Library::open("last-first-with-specials").await;
    library
        .record(vec![
            chapter_numbered(&library, "c001", Some(1000)),
            chapter_numbered(&library, "c002", Some(2000)),
            chapter_numbered(&library, "Afterword", None),
            special_numbered(&library, "S1", 1000),
            library.found("Notes", None),
        ])
        .await;

    let in_order = library
        .listed_at_page_sizes(BookListing::IN_ORDER, [1, 10])
        .await;
    let newest_first = library
        .listed_at_page_sizes(last_first(BooksShown::All), [1, 10])
        .await;

    let expected_in_order = titled(&[
        ("c001", 1),
        ("c002", 2),
        ("Afterword", 3),
        ("S1", 4),
        ("Notes", 5),
    ]);
    let expected_newest_first = titled(&[
        ("Notes", 5),
        ("S1", 4),
        ("c002", 2),
        ("c001", 1),
        ("Afterword", 3),
    ]);
    assert_eq!(
        (in_order, newest_first),
        (
            [expected_in_order.clone(), expected_in_order],
            [expected_newest_first.clone(), expected_newest_first]
        )
    );
}

#[tokio::test]
async fn lists_a_series_of_every_kind_last_first_with_the_chapters_without_a_number_before_the_volumes()
 {
    let library = Library::open("last-first-every-kind").await;
    library.record(every_kind_of_place(&library)).await;

    let newest_first = library
        .listed_at_page_sizes(last_first(BooksShown::All), [1, 10])
        .await;

    let expected = titled(&[
        ("S1", 6),
        ("c002", 4),
        ("c001", 3),
        ("Afterword", 5),
        ("Volume 2", 2),
        ("Volume 1", 1),
    ]);
    assert_eq!(newest_first, [expected.clone(), expected]);
}

#[tokio::test]
async fn lists_only_the_unread_or_bookmarked_books_last_first_in_the_same_order() {
    let library = Library::open("last-first-shown").await;
    library.record(every_kind_of_place(&library)).await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title IN ('c002', 'Volume 1');
             INSERT INTO book_bookmark (book_id, page)
                SELECT id, 2 FROM book WHERE title IN ('c002', 'Afterword', 'Volume 1');",
        )
        .await;

    let unread = library
        .listed_at_page_sizes(last_first(BooksShown::Unread), [1, 10])
        .await;
    let bookmarked = library
        .listed_at_page_sizes(last_first(BooksShown::Bookmarked), [1, 10])
        .await;

    let expected_unread = titled(&[("S1", 6), ("c001", 3), ("Afterword", 5), ("Volume 2", 2)]);
    let expected_bookmarked = titled(&[("c002", 4), ("Afterword", 5), ("Volume 1", 1)]);
    assert_eq!(
        (unread, bookmarked),
        (
            [expected_unread.clone(), expected_unread],
            [expected_bookmarked.clone(), expected_bookmarked]
        )
    );
}

#[tokio::test]
async fn lists_only_the_unread_chapters_last_first_with_those_without_a_number_after() {
    let library = Library::open("last-first-unread-chapters").await;
    library.record(every_kind_of_place(&library)).await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title = 'c002';",
        )
        .await;
    let unread_chapters = BookListing {
        section: Some(BookSection::Chapters),
        ..last_first(BooksShown::Unread)
    };

    let listed = library.listed_at_page_sizes(unread_chapters, [1, 10]).await;

    let expected = titled(&[("c001", 3), ("Afterword", 5)]);
    assert_eq!(listed, [expected.clone(), expected]);
}

fn chapter_in_volume(
    library: &Library,
    title: &str,
    chapter: u32,
    volume_thousandths: u32,
) -> ScannedBook {
    let mut book = library.found(
        title,
        Some(Numbering::Chapter {
            number: Some(numbers(chapter, chapter, ValueSource::FileName)),
            volume: Some(volume(volume_thousandths, ValueSource::FolderName)),
        }),
    );
    book.file.location = PathBuf::from(format!(
        "{SERIES}/Volume {}/{title}.cbz",
        volume_thousandths / 1000
    ));
    book
}

fn books_of_two_volumes(library: &Library) -> Vec<ScannedBook> {
    vec![
        library.found(
            "Volume 2",
            Some(Numbering::Volume {
                numbers: numbers(2000, 2000, ValueSource::FolderName),
            }),
        ),
        chapter_in_volume(library, "v02 c005", 5000, 2000),
        chapter_in_volume(library, "v02 c006", 6000, 2000),
        chapter_in_volume(library, "v02 c007", 7000, 2000),
        chapter_in_volume(library, "v02.5 c008", 8000, 2500),
        chapter_in_volume(library, "v03 c009", 9000, 3000),
        library.found(
            "c020",
            Some(Numbering::Chapter {
                number: Some(numbers(20_000, 20_000, ValueSource::FileName)),
                volume: None,
            }),
        ),
    ]
}

fn in_volume(thousandths: u32) -> BookListing {
    BookListing {
        volume: Some(BookNumber::from_thousandths(thousandths)),
        ..BookListing::IN_ORDER
    }
}

#[tokio::test]
async fn lists_only_the_chapters_filed_in_a_volume_counting_places_across_the_series() {
    let library = Library::open("volume-listing").await;
    library.record(books_of_two_volumes(&library)).await;

    let listed = [2000, 2500, 3000, 4000].map(|volume| library.listed(in_volume(volume), 10));
    let mut found = Vec::new();
    for listing in listed {
        found.push(titles_and_positions(listing.await));
    }

    assert_eq!(
        found,
        [
            vec![
                ("v02 c005".to_owned(), 2),
                ("v02 c006".to_owned(), 3),
                ("v02 c007".to_owned(), 4),
            ],
            vec![("v02.5 c008".to_owned(), 5)],
            vec![("v03 c009".to_owned(), 6)],
            Vec::new(),
        ]
    );
}

#[tokio::test]
async fn pages_through_a_volume_either_way_round_without_running_into_the_next() {
    let library = Library::open("volume-paging").await;
    library.record(books_of_two_volumes(&library)).await;
    let last_first = BookListing {
        direction: SortDirection::Descending,
        ..in_volume(2000)
    };

    let forwards = library.listed(in_volume(2000), 1).await;
    let backwards = library.listed(last_first, 1).await;

    assert_eq!(
        (
            titles_and_positions(forwards),
            titles_and_positions(backwards)
        ),
        (
            vec![
                ("v02 c005".to_owned(), 2),
                ("v02 c006".to_owned(), 3),
                ("v02 c007".to_owned(), 4),
            ],
            vec![
                ("v02 c007".to_owned(), 4),
                ("v02 c006".to_owned(), 3),
                ("v02 c005".to_owned(), 2),
            ],
        )
    );
}

#[tokio::test]
async fn sums_up_a_volume_by_its_chapters_read_cover_and_folder() {
    let library = Library::open("volume-overview").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .database
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title IN ('v02 c005', 'v03 c009')",
                [],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();

    let overviews = library
        .database
        .read(move |connection| {
            [2000, 3000, 4000]
                .into_iter()
                .map(|volume| {
                    series_volume(connection, series, BookNumber::from_thousandths(volume))
                })
                .collect::<Result<Vec<_>, _>>()
        })
        .await
        .unwrap();

    let summed: Vec<_> = overviews
        .into_iter()
        .map(|found| {
            found.map(|found| {
                (
                    found.book_count,
                    found.read_count,
                    found.cover.is_some(),
                    found.cover_location,
                    found.volume_source,
                )
            })
        })
        .collect();
    assert_eq!(
        summed,
        [
            Some((
                3,
                1,
                true,
                Some(PathBuf::from("Sample Series 01/Volume 2/v02 c005.cbz")),
                Some(ValueSource::FolderName)
            )),
            Some((
                1,
                1,
                true,
                Some(PathBuf::from("Sample Series 01/Volume 3/v03 c009.cbz")),
                Some(ValueSource::FolderName)
            )),
            None,
        ]
    );
}

#[tokio::test]
async fn counts_the_pages_of_a_volume_across_its_chapters() {
    let library = Library::open("volume-pages").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change(
            "UPDATE book SET page_count = CASE title
                WHEN 'v02 c005' THEN 20 WHEN 'v02 c006' THEN 22 WHEN 'v02 c007' THEN 24
                ELSE page_count END",
        )
        .await;

    let counted = [
        library.volume_overview(2000).await,
        library.volume_overview(3000).await,
    ]
    .map(|found| found.unwrap().page_count);

    assert_eq!(counted, [Some(66), Some(1)]);
}

#[tokio::test]
async fn counts_no_pages_for_a_volume_while_a_chapter_has_no_page_count() {
    let library = Library::open("volume-pages-unknown").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change("UPDATE book SET page_count = NULL WHERE title = 'v02 c006'")
        .await;

    let counted = [
        library.volume_overview(2000).await,
        library.volume_overview(3000).await,
    ]
    .map(|found| found.unwrap().page_count);

    assert_eq!(counted, [None, Some(1)]);
}

#[tokio::test]
async fn says_where_a_volumes_first_chapter_comes_among_all_the_series_books() {
    let library = Library::open("volume-first-position").await;
    library.record(books_of_two_volumes(&library)).await;
    let listed = library.listed(BookListing::IN_ORDER, 100).await;
    let place_of = |title: &str| {
        listed
            .iter()
            .find(|book| book.title == title)
            .map(|book| book.position)
    };

    let first_positions = [
        library.volume_overview(2000).await,
        library.volume_overview(3000).await,
    ]
    .map(|found| found.map(|volume| volume.first_position));

    assert_eq!(first_positions, [Some(2), Some(6)]);
    assert_eq!(
        first_positions,
        [place_of("v02 c005"), place_of("v03 c009")]
    );
}

#[tokio::test]
async fn goes_on_inside_a_volume_from_its_started_chapter_before_any_unread_one() {
    let library = Library::open("volume-up-next-started").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change(
            "INSERT INTO book_state (book_id, is_read, position_page)
            SELECT id, title = 'v02 c005', iif(title = 'v02 c007', 3, NULL) FROM book
            WHERE title IN ('v02 c005', 'v02 c007')",
        )
        .await;

    let up_next = library.up_next_in(2000).await;

    assert_eq!(up_next, Some(("v02 c007".to_owned(), 4)));
}

#[tokio::test]
async fn goes_on_inside_a_volume_from_its_first_chapter_not_read_whatever_is_started_outside_it() {
    let library = Library::open("volume-up-next-unread").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change(
            "INSERT INTO book_state (book_id, is_read, position_page)
            SELECT id, title = 'v02 c005', iif(title = 'v03 c009', 3, NULL) FROM book
            WHERE title IN ('v02 c005', 'v03 c009')",
        )
        .await;

    let up_next = [
        library.up_next_in(2000).await,
        library.up_next_in(3000).await,
    ];

    assert_eq!(
        up_next,
        [
            Some(("v02 c006".to_owned(), 3)),
            Some(("v03 c009".to_owned(), 6))
        ]
    );
}

#[tokio::test]
async fn has_nothing_up_next_inside_a_volume_whose_chapters_are_all_read() {
    let library = Library::open("volume-up-next-none").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change(
            "INSERT INTO book_state (book_id, is_read)
            SELECT id, 1 FROM book WHERE title LIKE 'v02 %'",
        )
        .await;

    let up_next = [
        library.up_next_in(2000).await,
        library.up_next_in(3000).await,
    ];

    assert_eq!(up_next, [None, Some(("v03 c009".to_owned(), 6))]);
}

fn chapter_volume(volume: u32, counts: [u32; 3]) -> ChapterVolume {
    let [book_count, read_count, started_count] = counts;
    ChapterVolume {
        volume: BookNumber::from_thousandths(volume),
        book_count,
        read_count,
        started_count,
    }
}

#[tokio::test]
async fn counts_the_chapters_read_and_started_in_each_volume_made_of_chapters() {
    let library = Library::open("chapter-volume-counts").await;
    library.record(books_of_two_volumes(&library)).await;
    library
        .change(
            "INSERT INTO book_state (book_id, is_read, position_page)
            SELECT id, title IN ('v02 c005', 'v03 c009', 'Volume 2', 'c020'),
                iif(title = 'v02 c006', 3, NULL)
            FROM book WHERE title IN ('v02 c005', 'v02 c006', 'v03 c009', 'Volume 2', 'c020')",
        )
        .await;

    let counted = library.chapter_volumes().await;

    assert_eq!(
        counted,
        [
            chapter_volume(2000, [3, 1, 2]),
            chapter_volume(2500, [1, 0, 0]),
            chapter_volume(3000, [1, 1, 1]),
        ]
    );
}

#[tokio::test]
async fn counts_no_volume_of_chapters_in_a_series_whose_chapters_are_not_filed_in_volumes() {
    let library = Library::open("chapter-volume-none").await;
    let found = books_of_two_volumes(&library)
        .into_iter()
        .filter(|book| {
            !matches!(
                book.numbering,
                Some(Numbering::Chapter {
                    volume: Some(_),
                    ..
                })
            )
        })
        .collect();
    library.record(found).await;

    let counted = library.chapter_volumes().await;

    assert_eq!(counted, []);
}

#[tokio::test]
async fn reads_the_numbering_of_every_placed_book_of_a_series_in_reading_order() {
    let library = Library::open("series-numberings").await;
    let found = every_section(&library);
    let expected: Vec<Numbering> = found.iter().filter_map(|book| book.numbering).collect();
    library.record(found).await;
    let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();

    let numberings = library
        .database
        .read(move |connection| series_numberings(connection, series))
        .await
        .unwrap();

    assert_eq!(numberings, expected);
}

#[tokio::test]
async fn counts_each_volume_once_and_reads_it_once_every_book_filed_in_it_is_read() {
    let library = Library::open("series-volumes-read").await;
    library
        .record(vec![
            volume_numbered(&library, "Volume 1", 1000),
            chapter_in_volume(&library, "v02 c003", 3000, 2000),
            chapter_in_volume(&library, "v02 c004", 4000, 2000),
            volume_numbered(&library, "Volume 3", 3000),
            chapter_numbered(&library, "c010", Some(10_000)),
            library.found("Sketches", Some(Numbering::Special { number: None })),
        ])
        .await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title IN ('Volume 1', 'v02 c003', 'c010', 'Sketches');",
        )
        .await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 3,
            read: 1
        }
    );
}

fn volumes_held(library: &Library, title: &str, first: u32, last: u32) -> ScannedBook {
    library.found(
        title,
        Some(Numbering::Volume {
            numbers: numbers(first, last, ValueSource::FileName),
        }),
    )
}

async fn mark_read(library: &Library, titles: &'static str) {
    let statement = format!(
        "INSERT INTO book_state (book_id, is_read) SELECT id, 1 FROM book WHERE title IN ({titles});"
    );
    library.run(Box::leak(statement.into_boxed_str())).await;
}

#[tokio::test]
async fn counts_a_file_holding_three_volumes_as_three_volumes_read() {
    let library = Library::open("series-volumes-read-range").await;
    library
        .record(vec![volumes_held(&library, "Vol 01-03", 1000, 3000)])
        .await;
    mark_read(&library, "'Vol 01-03'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 3,
            read: 3
        }
    );
}

#[tokio::test]
async fn counts_a_range_file_and_single_volumes_by_their_numbers() {
    let library = Library::open("series-volumes-read-range-and-singles").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 04", 4000),
            volume_numbered(&library, "Vol 06", 6000),
        ])
        .await;
    mark_read(&library, "'Vol 01-03', 'Vol 06'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 5,
            read: 4
        }
    );
}

#[tokio::test]
async fn counts_a_volume_two_files_hold_once_and_reads_it_once_both_are_read() {
    let library = Library::open("series-volumes-read-overlap").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 03", 3000),
        ])
        .await;
    mark_read(&library, "'Vol 01-03'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 3,
            read: 2
        }
    );
}

#[tokio::test]
async fn counts_a_fractional_volume_by_its_own_number() {
    let library = Library::open("series-volumes-read-fraction").await;
    library
        .record(vec![
            volume_numbered(&library, "Vol 01", 1000),
            volume_numbered(&library, "Vol 01.5", 1500),
            volumes_held(&library, "Vol 01.5-02.5", 1500, 2500),
        ])
        .await;
    mark_read(&library, "'Vol 01.5'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 3,
            read: 1
        }
    );
}

#[tokio::test]
async fn counts_a_range_wider_than_any_series_as_given_without_walking_it() {
    let library = Library::open("series-volumes-read-wide-range").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-4000000", 1000, 4_000_000_000),
            volume_numbered(&library, "Vol 02", 2000),
        ])
        .await;
    mark_read(&library, "'Vol 01-4000000'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 4_000_000,
            read: 3_999_999
        }
    );
}

#[tokio::test]
async fn counts_a_range_inside_another_once() {
    let library = Library::open("series-volumes-read-nested").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-10", 1000, 10_000),
            volumes_held(&library, "Vol 03-05", 3000, 5000),
        ])
        .await;
    mark_read(&library, "'Vol 03-05'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 10,
            read: 0
        }
    );
}

#[tokio::test]
async fn counts_overlapping_ranges_by_the_numbers_they_cover() {
    let library = Library::open("series-volumes-read-overlapping-ranges").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-04", 1000, 4000),
            volumes_held(&library, "Vol 03-06", 3000, 6000),
        ])
        .await;
    mark_read(&library, "'Vol 01-04'").await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 6,
            read: 2
        }
    );
}

#[tokio::test]
async fn counts_each_section_s_books_and_those_read_over_the_same_books() {
    let library = Library::open("series-sections-read").await;
    library
        .record(vec![
            volume_numbered(&library, "Vol 01", 1000),
            chapter_in_volume(&library, "v02 c003", 3000, 2000),
            chapter_numbered(&library, "c010", Some(10_000)),
            chapter_numbered(&library, "c011", Some(11_000)),
            chapter_numbered(&library, "Oneshot", None),
            special_numbered(&library, "Extra 1", 1000),
            library.found("Loose", None),
        ])
        .await;
    mark_read(
        &library,
        "'v02 c003', 'c010', 'Oneshot', 'Extra 1', 'Loose'",
    )
    .await;

    let counted = library.sections_read().await;

    assert_eq!(
        counted,
        vec![
            SectionRead {
                section: BookSection::Volumes,
                books: 2,
                read: 1
            },
            SectionRead {
                section: BookSection::Chapters,
                books: 3,
                read: 2
            },
            SectionRead {
                section: BookSection::Specials,
                books: 1,
                read: 1
            },
        ]
    );
}

#[tokio::test]
async fn reads_a_volume_of_chapters_once_its_last_chapter_is_read() {
    let library = Library::open("series-volume-of-chapters-read").await;
    library
        .record(vec![
            chapter_in_volume(&library, "v02 c003", 3000, 2000),
            chapter_in_volume(&library, "v02 c004", 4000, 2000),
        ])
        .await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title IN ('v02 c003', 'v02 c004');",
        )
        .await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 1,
            read: 1
        }
    );
}

#[tokio::test]
async fn counts_a_volume_file_and_the_chapters_filed_in_that_volume_as_one_read_once_all_its_books_are_read()
 {
    let library = Library::open("series-mixed-volume-read").await;
    library
        .record(vec![
            volume_numbered(&library, "Volume 2", 2000),
            chapter_in_volume(&library, "v02 c003", 3000, 2000),
            chapter_in_volume(&library, "v02 c004", 4000, 2000),
        ])
        .await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title IN ('Volume 2', 'v02 c003');",
        )
        .await;
    let partly_read = library.volumes_read().await;
    library
        .run(
            "INSERT INTO book_state (book_id, is_read)
                SELECT id, 1 FROM book WHERE title = 'v02 c004';",
        )
        .await;

    let all_read = library.volumes_read().await;

    assert_eq!(
        (partly_read, all_read),
        (
            VolumesRead {
                volumes: 1,
                read: 0
            },
            VolumesRead {
                volumes: 1,
                read: 1
            }
        )
    );
}

#[tokio::test]
async fn counts_no_volumes_in_a_series_of_loose_chapters() {
    let library = Library::open("series-no-volumes-read").await;
    library
        .record(vec![chapter_numbered(&library, "c010", Some(10_000))])
        .await;

    let counted = library.volumes_read().await;

    assert_eq!(
        counted,
        VolumesRead {
            volumes: 0,
            read: 0
        }
    );
}

#[tokio::test]
async fn counts_the_volumes_and_chapters_of_a_series_leaving_out_its_specials() {
    let library = Library::open("counts-every-kind").await;

    library.record(every_kind_of_place(&library)).await;

    assert_eq!(
        library.series_counts().await,
        [(SERIES.to_owned(), 6, 2, 3)]
    );
}

#[tokio::test]
async fn counts_a_book_again_when_a_scan_files_it_as_another_kind() {
    let library = Library::open("counts-kind-changed").await;
    library
        .record(vec![chapter_numbered(&library, "Part 1", Some(1000))])
        .await;

    library
        .record(vec![volume_numbered(&library, "Part 1", 1000)])
        .await;

    assert_eq!(
        library.series_counts().await,
        [(SERIES.to_owned(), 1, 1, 0)]
    );
}

#[tokio::test]
async fn counts_out_a_removed_book() {
    let library = Library::open("counts-removed").await;
    library.record(every_kind_of_place(&library)).await;

    library
        .change("DELETE FROM book WHERE title IN ('Volume 1', 'c001')")
        .await;

    assert_eq!(
        library.series_counts().await,
        [(SERIES.to_owned(), 4, 1, 2)]
    );
}

#[tokio::test]
async fn counts_a_book_moved_to_another_series_under_its_new_series() {
    let library = Library::open("counts-moved").await;
    library.record(every_kind_of_place(&library)).await;
    let moved = ScannedBook {
        series: NewSeries::local("Sample Series 02", ADDED_AT_MS).unwrap(),
        ..volume_numbered(&library, "Volume 2", 2000)
    };

    library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(
        library.series_counts().await,
        [
            (SERIES.to_owned(), 5, 1, 3),
            ("Sample Series 02".to_owned(), 1, 1, 0),
        ]
    );
}

#[tokio::test]
async fn leaves_a_series_of_unnumbered_books_with_no_volumes_or_chapters() {
    let library = Library::open("counts-unnumbered").await;

    library
        .record(vec![
            library.found("Sample Series 01", None),
            library.found("Extra", None),
        ])
        .await;

    assert_eq!(
        library.series_counts().await,
        [(SERIES.to_owned(), 2, 0, 0)]
    );
}

struct VolumeCase {
    name: &'static str,
    books: fn(&Library) -> Vec<ScannedBook>,
    volumes: u32,
    chapters: u32,
}

const VOLUME_CASES: [VolumeCase; 13] = [
    VolumeCase {
        name: "single volumes",
        books: |library| {
            vec![
                volume_numbered(library, "Vol 01", 1000),
                volume_numbered(library, "Vol 02", 2000),
                volume_numbered(library, "Vol 03", 3000),
            ]
        },
        volumes: 3,
        chapters: 0,
    },
    VolumeCase {
        name: "a range file",
        books: |library| vec![volumes_held(library, "Vol 01-03", 1000, 3000)],
        volumes: 3,
        chapters: 0,
    },
    VolumeCase {
        name: "a range beside single volumes",
        books: |library| {
            vec![
                volumes_held(library, "Vol 01-03", 1000, 3000),
                volume_numbered(library, "Vol 04", 4000),
                volume_numbered(library, "Vol 06", 6000),
            ]
        },
        volumes: 5,
        chapters: 0,
    },
    VolumeCase {
        name: "overlapping ranges",
        books: |library| {
            vec![
                volumes_held(library, "Vol 01-04", 1000, 4000),
                volumes_held(library, "Vol 03-06", 3000, 6000),
            ]
        },
        volumes: 6,
        chapters: 0,
    },
    VolumeCase {
        name: "a range inside another",
        books: |library| {
            vec![
                volumes_held(library, "Vol 01-10", 1000, 10_000),
                volumes_held(library, "Vol 03-05", 3000, 5000),
            ]
        },
        volumes: 10,
        chapters: 0,
    },
    VolumeCase {
        name: "fractional numbers",
        books: |library| {
            vec![
                volume_numbered(library, "Vol 01", 1000),
                volume_numbered(library, "Vol 01.5", 1500),
                volumes_held(library, "Vol 01.5-02.5", 1500, 2500),
            ]
        },
        volumes: 3,
        chapters: 0,
    },
    VolumeCase {
        name: "books with no volume number",
        books: |library| {
            vec![
                library.found("Extra", None),
                chapter_numbered(library, "c010", Some(10_000)),
                special_numbered(library, "S1", 1000),
            ]
        },
        volumes: 0,
        chapters: 1,
    },
    VolumeCase {
        name: "chapters filed inside volumes",
        books: |library| {
            vec![
                volume_numbered(library, "Volume 2", 2000),
                chapter_in_volume(library, "v02 c003", 3000, 2000),
                chapter_in_volume(library, "v03 c004", 4000, 3000),
                chapter_numbered(library, "c010", Some(10_000)),
            ]
        },
        volumes: 2,
        chapters: 1,
    },
    VolumeCase {
        name: "a range wider than any series",
        books: |library| {
            vec![
                volumes_held(library, "Vol 01-4000000", 1000, 4_000_000_000),
                volume_numbered(library, "Vol 02", 2000),
            ]
        },
        volumes: 4_000_000,
        chapters: 0,
    },
    VolumeCase {
        name: "a book filed under a fractional volume only",
        books: |library| vec![volume_numbered(library, "Vol 00.5", 500)],
        volumes: 1,
        chapters: 0,
    },
    VolumeCase {
        name: "one chapter filed in a volume",
        books: |library| vec![chapter_in_volume(library, "v02 c003", 3000, 2000)],
        volumes: 1,
        chapters: 0,
    },
    VolumeCase {
        name: "ten chapters filed across two volumes",
        books: |library| {
            (1..=10_u32)
                .map(|chapter| {
                    chapter_in_volume(
                        library,
                        &format!("v0{} c{chapter:03}", chapter.div_ceil(5)),
                        chapter * 1000,
                        chapter.div_ceil(5) * 1000,
                    )
                })
                .collect()
        },
        volumes: 2,
        chapters: 0,
    },
    VolumeCase {
        name: "a volume, a chapter filed in another and a loose chapter",
        books: |library| {
            vec![
                volume_numbered(library, "Volume 1", 1000),
                chapter_in_volume(library, "v02 c003", 3000, 2000),
                chapter_numbered(library, "c010", Some(10_000)),
            ]
        },
        volumes: 2,
        chapters: 1,
    },
];

#[tokio::test]
async fn counts_the_library_s_volumes_and_chapters_as_the_series_page_does() {
    for case in VOLUME_CASES {
        let library = Library::open(&format!("volume-count-{}", case.name.replace(' ', "-"))).await;
        library.record((case.books)(&library)).await;

        let listed = library.series_counts().await;
        let page = library.series_page_counts().await;

        assert_eq!(
            (
                case.name,
                listed.first().map(|series| (series.2, series.3)),
                page
            ),
            (
                case.name,
                Some((case.volumes, case.chapters)),
                (case.volumes, case.chapters)
            )
        );
    }
}

#[tokio::test]
async fn counts_a_range_file_s_numbers_again_once_a_rescan_changes_its_range() {
    let library = Library::open("volume-count-rescanned-range").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 05", 5000),
        ])
        .await;

    library
        .record(vec![volumes_held(&library, "Vol 01-03", 1000, 4000)])
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 5)]);
}

#[tokio::test]
async fn counts_a_volume_again_once_its_book_is_renumbered() {
    let library = Library::open("volume-count-renumbered").await;
    library
        .record(vec![
            volume_numbered(&library, "Vol 01", 1000),
            volume_numbered(&library, "Vol 02", 2000),
        ])
        .await;

    library
        .record(vec![volume_numbered(&library, "Vol 01", 2000)])
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 1)]);
}

#[tokio::test]
async fn counts_a_volume_again_once_its_book_is_renumbered_by_a_statement() {
    let library = Library::open("volume-count-renumbered-statement").await;
    library
        .record(vec![volumes_held(&library, "Vol 01-03", 1000, 3000)])
        .await;

    library
        .change("UPDATE book SET last_number = 6000 WHERE title = 'Vol 01-03'")
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 6)]);
}

#[tokio::test]
async fn counts_no_volume_of_a_book_once_it_is_filed_as_a_chapter_outside_any_volume() {
    let library = Library::open("volume-count-refiled").await;
    library
        .record(vec![volume_numbered(&library, "Part 1", 1000)])
        .await;

    library
        .record(vec![chapter_numbered(&library, "Part 1", Some(1000))])
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 0)]);
}

#[tokio::test]
async fn counts_out_the_volumes_of_a_removed_range_file() {
    let library = Library::open("volume-count-removed").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 03", 3000),
        ])
        .await;

    library
        .change("DELETE FROM book WHERE title = 'Vol 01-03'")
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 1)]);
}

#[tokio::test]
async fn counts_the_volumes_of_a_moved_range_file_under_its_new_series() {
    let library = Library::open("volume-count-moved").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 04", 4000),
        ])
        .await;
    let moved = ScannedBook {
        series: NewSeries::local("Sample Series 02", ADDED_AT_MS).unwrap(),
        ..volumes_held(&library, "Vol 01-03", 1000, 3000)
    };

    library
        .database
        .write(move |transaction| record_moved_books(transaction, &[moved]))
        .await
        .unwrap();

    assert_eq!(
        library.volume_counts().await,
        [(SERIES.to_owned(), 1), ("Sample Series 02".to_owned(), 3)]
    );
}

#[tokio::test]
async fn counts_the_volumes_of_a_series_whose_books_are_all_added_in_one_scan() {
    let library = Library::open("volume-count-one-scan").await;

    library
        .record(
            (1..=50)
                .map(|number| {
                    volumes_held(
                        &library,
                        &format!("Vol {number:02}"),
                        number * 2000 - 1000,
                        number * 2000,
                    )
                })
                .collect(),
        )
        .await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 100)]);
}

impl Library {
    async fn series_page_counts(&self) -> (u32, u32) {
        let series = NewSeries::local(SERIES, ADDED_AT_MS).unwrap().id();
        let chapters = self
            .database
            .read(move |connection| series_numberings(connection, series))
            .await
            .unwrap()
            .iter()
            .filter(|numbering| numbering.section() == BookSection::Chapters)
            .count();
        (
            self.volumes_read().await.volumes,
            u32::try_from(chapters).unwrap(),
        )
    }

    async fn volume_counts(&self) -> Vec<(String, u32)> {
        self.series_counts()
            .await
            .into_iter()
            .map(|(title, _, volumes, _)| (title, volumes))
            .collect()
    }
}

const BOOKS_PER_BATCH: usize = 32;
const BOOKS_IN_A_LONG_SERIES: u32 = 2_000;

impl Library {
    async fn count_volume_recounts(&self) {
        self.run(
            "CREATE TABLE volume_recounts (volumes INTEGER NOT NULL);
            CREATE TRIGGER volume_recounted AFTER UPDATE OF volume_count ON series
            BEGIN INSERT INTO volume_recounts VALUES (new.volume_count); END;",
        )
        .await;
    }

    async fn volume_recounts(&self) -> Vec<u32> {
        self.database
            .read(|connection| {
                Ok(connection
                    .prepare("SELECT volumes FROM volume_recounts ORDER BY rowid")?
                    .query_map([], |row| row.get(0))?
                    .collect::<Result<_, _>>()?)
            })
            .await
            .unwrap()
    }

    async fn record_in_batches_deferring_volume_counts(&self, scanned: Vec<ScannedBook>) {
        for batch in scanned.chunks(BOOKS_PER_BATCH) {
            let batch = batch.to_vec();
            self.database
                .write_deferring_volume_counts(move |transaction| {
                    record_scanned_books(transaction, &batch)
                })
                .await
                .unwrap();
        }
        self.database.settle_volume_counts().await.unwrap();
    }
}

#[tokio::test]
async fn counts_the_volumes_of_a_long_series_once_after_a_scan_that_reads_it_in_batches() {
    let library = Library::open("volume-count-long-series").await;
    library.count_volume_recounts().await;
    let scanned = (1..=BOOKS_IN_A_LONG_SERIES)
        .map(|number| volume_numbered(&library, &format!("Vol {number:04}"), number * 1000))
        .collect();

    library
        .record_in_batches_deferring_volume_counts(scanned)
        .await;

    assert_eq!(
        (
            library.volume_recounts().await,
            library.volume_counts().await
        ),
        (
            vec![BOOKS_IN_A_LONG_SERIES],
            vec![(SERIES.to_owned(), BOOKS_IN_A_LONG_SERIES)]
        )
    );
}

#[tokio::test]
async fn leaves_the_volume_count_behind_while_a_scan_runs_and_right_once_it_settles() {
    let library = Library::open("volume-count-mid-scan").await;
    library
        .record(vec![volume_numbered(&library, "Vol 01", 1000)])
        .await;
    let batch = vec![
        volume_numbered(&library, "Vol 02", 2000),
        volume_numbered(&library, "Vol 03", 3000),
    ];

    library
        .database
        .write_deferring_volume_counts(move |transaction| record_scanned_books(transaction, &batch))
        .await
        .unwrap();
    let mid_scan = library.series_counts().await;
    library.database.settle_volume_counts().await.unwrap();

    assert_eq!(
        (mid_scan, library.series_counts().await),
        (
            vec![(SERIES.to_owned(), 3, 1, 0)],
            vec![(SERIES.to_owned(), 3, 3, 0)]
        )
    );
}

#[tokio::test]
async fn settles_a_scan_left_unsettled_with_the_next_write() {
    let library = Library::open("volume-count-unsettled-scan").await;
    let batch = vec![volumes_held(&library, "Vol 01-03", 1000, 3000)];
    library
        .database
        .write_deferring_volume_counts(move |transaction| record_scanned_books(transaction, &batch))
        .await
        .unwrap();

    library.run("SELECT 1;").await;

    assert_eq!(library.volume_counts().await, [(SERIES.to_owned(), 3)]);
}

impl Library {
    async fn record_deferring_volume_counts(&self, scanned: Vec<ScannedBook>) {
        self.database
            .write_deferring_volume_counts(move |transaction| {
                record_scanned_books(transaction, &scanned)
            })
            .await
            .unwrap();
    }

    async fn pending_series(&self) -> u32 {
        self.database
            .read(|connection| {
                Ok(connection.query_row(
                    "SELECT count(*) FROM series_volumes_pending",
                    [],
                    |row| row.get(0),
                )?)
            })
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn leaves_a_series_unpending_while_its_new_books_cannot_change_its_volumes() {
    let library = Library::open("volume-count-unpending").await;

    library
        .record_deferring_volume_counts(vec![
            chapter_numbered(&library, "c010", Some(10_000)),
            special_numbered(&library, "S1", 1000),
            library.found("Extra", None),
        ])
        .await;
    let before_a_volume = library.pending_series().await;
    library
        .record_deferring_volume_counts(vec![chapter_in_volume(&library, "v02 c003", 3000, 2000)])
        .await;

    assert_eq!((before_a_volume, library.pending_series().await), (0, 1));
}

#[tokio::test]
async fn counts_the_volumes_of_a_series_deleted_with_its_books_by_cascade() {
    let library = Library::open("volume-count-series-cascade").await;
    library
        .record(vec![volumes_held(&library, "Vol 01-03", 1000, 3000)])
        .await;

    library
        .database
        .write_deferring_volume_counts(|transaction| {
            transaction.execute("DELETE FROM series", [])?;
            Ok(())
        })
        .await
        .unwrap();
    let pending_with_the_books = library.pending_series().await;
    library.run("SELECT 1;").await;
    library
        .record(vec![volume_numbered(&library, "Vol 04", 4000)])
        .await;

    assert_eq!(
        (
            pending_with_the_books,
            library.pending_series().await,
            library.series_counts().await
        ),
        (1, 0, vec![(SERIES.to_owned(), 1, 1, 0)])
    );
}

#[tokio::test]
async fn leaves_no_series_pending_after_its_library_root_is_removed() {
    let library = Library::open("volume-count-root-cascade").await;
    library
        .record(vec![
            volumes_held(&library, "Vol 01-03", 1000, 3000),
            volume_numbered(&library, "Vol 04", 4000),
        ])
        .await;
    let root = library.root;

    library
        .database
        .write(move |transaction| remove_root(transaction, root))
        .await
        .unwrap();
    library.run("SELECT 1;").await;

    assert_eq!(
        (
            library.pending_series().await,
            library.series_counts().await
        ),
        (0, vec![])
    );
}
