#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod library_seed;
mod support;

use std::path::PathBuf;

use library_seed::{SeriesSeed, seed_library};
use omnileaf_db::{
    Database,
    catalog::{
        Cursor, Inclusion, NewRoot, PageRequest, PageSize, RootId, RootKind, RootLocator,
        SeriesFilter, SeriesFormat, SeriesListing, SeriesOrder, SeriesSection, SeriesSort,
        add_root, section_series_page, series_place,
    },
};
use omnileaf_sync_proto::{CategoryId, SeriesId};
use support::{ScratchFolder, library_config};

const SERIES: u32 = 30;
const TWO_BOOKS: &[&str] = &["Volume 01", "Volume 02"];
const SMALL_PAGE: u16 = 7;
const TAG: &str = "harbour";
const WRITER: &str = "Author A";
const CATEGORY: &str = "Shelf";
const PAGES_LEFT: u32 = 20;
const READ_BEFORE_MS: i64 = 200;

const EVERY_ORDER: [SeriesOrder; 6] = [
    SeriesOrder::Title,
    SeriesOrder::DateAdded,
    SeriesOrder::LastRead,
    SeriesOrder::LastUpdated,
    SeriesOrder::UnreadCount,
    SeriesOrder::TimeLeft,
];

fn every_sort() -> impl Iterator<Item = SeriesSort> {
    EVERY_ORDER
        .into_iter()
        .flat_map(|order| [SeriesSort::ascending(order), SeriesSort::descending(order)])
}

fn filters() -> [SeriesFilter; 9] {
    [
        SeriesFilter::NONE,
        SeriesFilter::NONE.with_started(Inclusion::Hide),
        SeriesFilter::NONE.with_finished(Inclusion::Only),
        SeriesFilter::NONE.with_tags(vec![TAG.to_owned()]),
        SeriesFilter::NONE.with_formats(vec![SeriesFormat::Manga]),
        SeriesFilter::NONE.with_adult(Inclusion::Hide, true),
        SeriesFilter::NONE.with_languages(vec!["ja".to_owned()]),
        SeriesFilter::NONE.with_pages_left_at_most(Some(PAGES_LEFT)),
        SeriesFilter::NONE.with_last_read_before_ms(Some(READ_BEFORE_MS)),
    ]
}

struct Library {
    database: Database,
    sections: Vec<SeriesSection>,
    _folder: ScratchFolder,
}

impl Library {
    /// Series that share dates, unread counts and pages left, so only their ids part them, in every state a filter asks about and in every part of the library.
    async fn of_every_kind(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let database = Database::open(&library_config(&folder)).unwrap();
        let names: Vec<String> = (0..SERIES)
            .map(|number| format!("Sample Series {number:02}"))
            .collect();
        let seeds: Vec<SeriesSeed<'_>> = (0..)
            .zip(&names)
            .map(|(number, name)| SeriesSeed {
                added_at_ms: number / 4,
                book_titles: TWO_BOOKS,
                ..SeriesSeed::named(name)
            })
            .collect();
        seed_library(&database, &seeds).await;
        let root = database.write(fill).await.unwrap();
        Self {
            database,
            sections: vec![
                SeriesSection::All,
                SeriesSection::Category(CategoryId::from_name(CATEGORY).unwrap()),
                SeriesSection::Categoryless,
                SeriesSection::Folder(root),
                SeriesSection::Writer(WRITER.to_owned()),
                SeriesSection::Writerless,
            ],
            _folder: folder,
        }
    }

    async fn page(
        &self,
        section: &SeriesSection,
        listing: &SeriesListing,
        request: PageRequest,
    ) -> (Vec<SeriesId>, Option<Cursor>) {
        let (section, listing) = (section.clone(), listing.clone());
        let page = self
            .database
            .read(move |connection| section_series_page(connection, &section, &listing, &request))
            .await
            .unwrap();
        (
            page.items.into_iter().map(|series| series.id).collect(),
            page.next,
        )
    }

    async fn walked(&self, section: &SeriesSection, listing: &SeriesListing) -> Vec<SeriesId> {
        let mut listed = Vec::new();
        let mut after = None;
        loop {
            let size = PageSize::try_from(SMALL_PAGE).unwrap();
            let (series, next) = self
                .page(section, listing, PageRequest { after, size })
                .await;
            listed.extend(series);
            if next.is_none() {
                return listed;
            }
            after = next;
        }
    }

    async fn place(
        &self,
        section: &SeriesSection,
        listing: &SeriesListing,
        series: SeriesId,
    ) -> Option<u32> {
        let (section, listing) = (section.clone(), listing.clone());
        self.database
            .read(move |connection| series_place(connection, &section, &listing, series))
            .await
            .unwrap()
    }
}

fn fill(transaction: &rusqlite::Transaction<'_>) -> Result<RootId, omnileaf_db::Error> {
    let root = add_root(
        transaction,
        &NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from("/media/Comics")),
            added_at_ms: 0,
        },
    )?;
    for statement in [
        "INSERT INTO book_state (book_id, is_read)
            SELECT book.id, 1 FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.local_id % 5 = 0
                OR (series.local_id % 3 = 0 AND book.title = 'Volume 01')",
        "INSERT INTO reading_session (
                book_id, started_at_ms, ended_at_ms, utc_offset_minutes, page, page_count
            )
            SELECT book.id, 100 * (series.local_id % 4 + 1), 100 * (series.local_id % 4 + 1), 0, 0, 9
            FROM book JOIN series ON series.local_id = book.series_local_id
            WHERE series.local_id % 2 = 0 AND book.title = 'Volume 01'",
        "UPDATE book SET page_count = 5 * (series_local_id % 3 + 1) WHERE series_local_id % 4 != 0",
        "UPDATE series SET language = 'ja', language_source = 'files' WHERE local_id % 4 = 1",
        "UPDATE series SET adult_rated_books = 1 WHERE local_id % 6 = 2",
        "INSERT INTO book_details (book_id, is_manga)
            SELECT book.id, book.series_local_id % 3 = 1 FROM book WHERE book.title = 'Volume 01'
            ON CONFLICT (book_id) DO UPDATE SET is_manga = excluded.is_manga",
        "INSERT INTO book_tag (book_id, kind, name)
            SELECT book.id, 'tag', 'harbour' FROM book
            WHERE book.title = 'Volume 01' AND book.series_local_id % 4 IN (0, 3)",
        "INSERT INTO book_person (book_id, role, name)
            SELECT book.id, 'writer', 'Author A' FROM book
            WHERE book.title = 'Volume 01' AND book.series_local_id % 5 IN (1, 2, 3)",
        "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
            SELECT book.id, library_root.id, CAST(hex(book.id) AS BLOB), 1, 0
            FROM book CROSS JOIN library_root
            WHERE book.title = 'Volume 01' AND book.series_local_id % 3 != 2",
    ] {
        transaction.execute(statement, [])?;
    }
    transaction.execute(
        "INSERT INTO series_category (series_id, category_id)
        SELECT id, ?1 FROM series WHERE local_id % 7 IN (0, 1, 2)",
        [CategoryId::from_name(CATEGORY).unwrap().as_bytes()],
    )?;
    Ok(root)
}

#[tokio::test]
async fn places_every_series_where_its_list_shows_it_or_would_in_every_order_and_part() {
    let library = Library::of_every_kind("series-place").await;
    let mut lists_with_some_left_out = 0;

    for section in &library.sections {
        for sort in every_sort() {
            let everyone = library
                .walked(&SeriesSection::All, &SeriesListing::unfiltered(sort))
                .await;
            assert_eq!(everyone.len(), usize::try_from(SERIES).unwrap());
            for filter in filters() {
                let listing = SeriesListing { sort, filter };
                let listed = library.walked(section, &listing).await;
                let mut before = 0;
                for series in &everyone {
                    let place = library.place(section, &listing, *series).await;

                    assert_eq!(place, Some(before), "{section:?} {listing:?} {series}");
                    before += u32::from(listed.contains(series));
                }
                assert_eq!(usize::try_from(before).unwrap(), listed.len());
                lists_with_some_left_out +=
                    u32::from(!listed.is_empty() && listed.len() < everyone.len());
            }
        }
    }

    assert!(lists_with_some_left_out > 0);
}

#[tokio::test]
async fn reads_a_list_through_a_place_in_one_page_just_as_its_small_pages_do() {
    let library = Library::of_every_kind("series-through").await;

    for section in &library.sections {
        for sort in every_sort() {
            let listing = SeriesListing::unfiltered(sort);
            let listed = library.walked(section, &listing).await;
            let through = u32::try_from(listed.len() - 1).unwrap();
            let size = PageSize::through(through);

            let (series, next) = library
                .page(section, &listing, PageRequest { after: None, size })
                .await;

            assert_eq!(series, listed[..listed.len() - 1]);
            let (rest, end) = library
                .page(section, &listing, PageRequest { after: next, size })
                .await;
            assert_eq!((rest.as_slice(), end), (&listed[listed.len() - 1..], None));
        }
    }
}

#[tokio::test]
async fn has_no_place_for_a_series_the_library_does_not_know() {
    let library = Library::of_every_kind("series-place-unknown").await;
    let stranger = SeriesId::local("Another Series").unwrap();
    let listing = SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title));

    let place = library.place(&SeriesSection::All, &listing, stranger).await;

    assert_eq!(place, None);
}
