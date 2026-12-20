use omnileaf_sync_proto::{BookId, CategoryId, Fingerprint, ImageEntry, SeriesId};
use rusqlite::Connection;

use super::PortableBackup;
use crate::{
    Database,
    adult_content::{AdultTreatment, StoredAdultContent, adult_content},
    catalog::{
        Inclusion, PersonRole, SeriesFilter, SeriesListing, SeriesOrder, SeriesSort, SortDirection,
        book_bookmarks, library_categories,
    },
    hidden_file_types::hidden_file_types,
    library_listing::library_listing,
    library_tabs::{StoredTab, TabPlace, library_tabs},
    library_view::{LibraryDisplay, LibraryGrouping, OnCovers, StoredLibraryView, library_view},
    scratch::ScratchLibrary,
    store::{Clock, EditedPerson, SeriesEdits, Store, reading_state, series_edits},
};

const GOLDEN: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v1.omnileaf-backup"
));

struct FixedClock;

impl Clock for FixedClock {
    fn now_unix_ms(&self) -> u64 {
        1_790_000_000_000
    }
}

fn book(number: u32) -> BookId {
    BookId::local(
        &Fingerprint::pmf1([ImageEntry {
            crc32: number,
            size: 1,
        }])
        .unwrap(),
    )
}

fn first_series() -> SeriesId {
    SeriesId::local("Sample Series 01").unwrap()
}

fn second_series() -> SeriesId {
    SeriesId::named("comic", "Sample Series 02").unwrap()
}

fn view() -> StoredLibraryView {
    StoredLibraryView {
        display: LibraryDisplay::List,
        group_by: LibraryGrouping::Category,
        shows_category_tabs: true,
        phone_covers_per_row: 4,
        tablet_covers_per_row: 6,
        desktop_covers_per_row: 10,
        fits_covers_to_width: false,
        stacks_series_covers: true,
        shows_item_counts: true,
        shows_continue_row: false,
        on_covers: OnCovers {
            shows_unread_count: false,
            shows_volume_and_chapter_counts: true,
            shows_downloaded: false,
            shows_language: true,
            shows_reading_progress: false,
            shows_continue_button: true,
        },
    }
}

fn listing() -> SeriesListing {
    SeriesListing {
        sort: SeriesSort {
            order: SeriesOrder::LastRead,
            direction: SortDirection::Descending,
        },
        filter: SeriesFilter {
            unread: Inclusion::Only,
            started: Inclusion::Any,
            finished: Inclusion::Hide,
            ..SeriesFilter::NONE
        },
    }
}

fn adult() -> StoredAdultContent {
    StoredAdultContent {
        treatment: AdultTreatment::Blur,
        counts_age_ratings: false,
    }
}

fn first_edits() -> SeriesEdits {
    SeriesEdits {
        title: Some("Sample Title 01".into()),
        summary: Some("A sample summary.\nOn two lines.".into()),
        people: Some(vec![
            EditedPerson {
                name: "Sample Writer".into(),
                roles: vec![PersonRole::Writer, PersonRole::CoverArtist],
            },
            EditedPerson {
                name: "Sample Helper".into(),
                roles: Vec::new(),
            },
        ]),
        tags: Some(vec!["Sample Genre".into()]),
        is_adult: true,
    }
}

fn second_edits() -> SeriesEdits {
    SeriesEdits {
        summary: Some("Another sample summary.".into()),
        ..SeriesEdits::default()
    }
}

fn names(connection: &Connection, sql: &str) -> Vec<String> {
    connection
        .prepare(sql)
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[tokio::test]
async fn restores_the_golden_version_one_file_into_an_empty_library() {
    let folder = ScratchLibrary::new("portable-golden");
    let store = Store::new(Database::open(&folder.config).unwrap(), FixedClock);
    let backup = PortableBackup::parse(GOLDEN).unwrap();
    assert_eq!(
        backup.summary().counts,
        super::BackupCounts {
            books: 2,
            bookmarks: 2,
            categories: 2,
            tags: 1,
        }
    );

    store.restore_backup(backup).await.unwrap();

    let connection = Connection::open(&folder.config.path).unwrap();
    let first = reading_state(&connection, book(1)).unwrap().unwrap();
    assert_eq!(
        (first.position_page, first.furthest_page, first.is_read),
        (Some(2), Some(5), Some(false))
    );
    let second = reading_state(&connection, book(2)).unwrap().unwrap();
    assert_eq!(second.is_read, Some(true));
    assert_eq!(book_bookmarks(&connection, book(1)).unwrap(), [1, 3]);
    let categories = library_categories(&connection).unwrap();
    let category_names: Vec<_> = categories
        .iter()
        .map(|category| category.name.as_str())
        .collect();
    assert_eq!(category_names, ["Sample Shelf 01", "Sample Shelf 02"]);
    assert_eq!(
        names(&connection, "SELECT name FROM label_tag ORDER BY name"),
        ["Sample Tag 01"]
    );
    assert_eq!(
        names(
            &connection,
            "SELECT category.name FROM series_category JOIN category USING (category_id)
            ORDER BY series_id, category.name"
        )
        .len(),
        3
    );
    assert_eq!(
        names(
            &connection,
            "SELECT label_tag.name FROM series_label_tag JOIN label_tag USING (tag_id)"
        ),
        ["Sample Tag 01"]
    );
    assert_eq!(
        series_edits(&connection, first_series()).unwrap(),
        first_edits()
    );
    assert_eq!(
        series_edits(&connection, second_series()).unwrap(),
        second_edits()
    );
    assert_eq!(library_view(&connection).unwrap(), Some(view()));
    assert_eq!(library_listing(&connection).unwrap(), Some(listing()));
    assert_eq!(adult_content(&connection).unwrap(), Some(adult()));
    let first_shelf: CategoryId = categories.first().unwrap().id;
    assert_eq!(
        library_tabs(&connection).unwrap(),
        [
            TabPlace {
                tab: StoredTab::Category(first_shelf.to_string()),
                is_hidden: false,
            },
            TabPlace {
                tab: StoredTab::All,
                is_hidden: false,
            },
            TabPlace {
                tab: StoredTab::NewChapters,
                is_hidden: true,
            },
        ]
    );
    assert_eq!(hidden_file_types(&connection).unwrap(), ["rar"]);
    assert_eq!(super::tests::version_one(&store).await, GOLDEN);
}
