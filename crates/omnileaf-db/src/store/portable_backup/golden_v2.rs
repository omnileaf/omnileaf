use omnileaf_sync_proto::{
    BookId, CategoryId, Fingerprint, ImageEntry, ProfileId, SeriesId, TagId,
};

use super::{
    BackupHeader, PortableBackup, RecordCounts,
    model::{
        Bookmark, Category, CategoryMember, FolderHint, FolderKind, HiddenBook, History,
        LibraryData, Preferences, Reading, SeriesEdit, Session, Tag, TagMember,
    },
    v2::{self, test_sealing, test_stream},
};
use crate::{
    Database,
    adult_content::{AdultTreatment, StoredAdultContent},
    catalog::{
        Inclusion, PersonRole, SeriesFilter, SeriesListing, SeriesOrder, SeriesSort, SortDirection,
    },
    library_tabs::{StoredTab, TabPlace},
    library_view::{LibraryDisplay, LibraryGrouping, OnCovers, StoredLibraryView},
    scratch::ScratchLibrary,
    store::{Clock, EditedPerson, SeriesEdits, Store},
};

const GOLDEN: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v2.omnileaf-backup"
));
const GOLDEN_SEALED: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v2-sealed.omnileaf-backup"
));

struct FixedClock;

impl Clock for FixedClock {
    fn now_unix_ms(&self) -> u64 {
        1_790_000_000_000
    }
}

pub(super) fn book(number: u32) -> BookId {
    BookId::local(
        &Fingerprint::pmf1([ImageEntry {
            crc32: number,
            size: 1,
        }])
        .unwrap(),
    )
}

pub(super) fn header() -> BackupHeader {
    BackupHeader {
        app_version: "0.1.0".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: -300,
        device: "Sample Phone 9".into(),
        profile: ProfileId::default_profile(),
        level: 3,
        counts: Some(RecordCounts {
            reading: 2,
            bookmarks: 2,
            sessions: 3,
            hidden_from_history: 1,
            history_cleared: 1,
            categories: 2,
            tags: 1,
            category_members: 2,
            tag_members: 1,
            series_edits: 2,
            covers: 0,
            cover_pictures: 0,
            removed_books: 1,
            folders: 2,
        }),
    }
}

pub(super) fn data() -> LibraryData {
    let shelf: CategoryId = "ac6cd812-df4e-810c-a5c6-52b594f93794".parse().unwrap();
    let other_shelf: CategoryId = "3c12626d-0429-8053-ae50-5dcc5b12dd0b".parse().unwrap();
    let tag: TagId = "5d703a3e-169a-8559-8f96-879f31f3e22c".parse().unwrap();
    let first = SeriesId::local("Sample Series 01").unwrap();
    let second = SeriesId::named("comic", "Sample Series 02").unwrap();
    let mut reading = vec![
        Reading {
            book: book(1),
            position: Some(2),
            furthest: Some(5),
            read: Some(false),
        },
        Reading {
            book: book(2),
            position: None,
            furthest: None,
            read: Some(true),
        },
    ];
    reading.sort_by_key(|reading| reading.book);
    let mut categories = vec![
        Category {
            id: shelf,
            name: "Sample Shelf 01".into(),
            order: 1000,
        },
        Category {
            id: other_shelf,
            name: "Sample Shelf 02".into(),
            order: 2000,
        },
    ];
    categories.sort_by_key(|category| category.id);
    let mut category_members = vec![
        CategoryMember {
            series: first,
            category: shelf,
        },
        CategoryMember {
            series: second,
            category: other_shelf,
        },
    ];
    category_members.sort_by_key(|member| (member.series, member.category));
    let series_edits = series_edits(first, second);
    LibraryData {
        reading,
        bookmarks: vec![
            Bookmark {
                book: book(1),
                page: 1,
            },
            Bookmark {
                book: book(1),
                page: 3,
            },
        ],
        notes: Vec::new(),
        categories,
        tags: vec![Tag {
            id: tag,
            name: "Sample Tag 01".into(),
        }],
        category_members,
        tag_members: vec![TagMember { series: first, tag }],
        series_edits,
        covers: Vec::new(),
        cover_pictures: Vec::new(),
        preferences: preferences(shelf),
        history: Some(history()),
        removed: Some(vec![book(3)]),
        folders: vec![
            FolderHint {
                kind: FolderKind::Home,
                name: "Omnileaf".into(),
                place: "Internal storage".into(),
            },
            FolderHint {
                kind: FolderKind::Linked,
                name: "Sample Comics".into(),
                place: "Sample Card".into(),
            },
        ],
    }
}

#[test]
fn reads_the_golden_version_two_file_as_it_was_written_for_ever() {
    let backup = PortableBackup::parse(GOLDEN).unwrap();

    assert_eq!(backup.header, Some(header()));
    assert_eq!(backup.data, data());
    let written = v2::write(&data(), &header(), Vec::new()).unwrap();
    assert_eq!(
        test_stream::records_of(&written),
        test_stream::records_of(GOLDEN)
    );
}

#[tokio::test]
async fn restores_the_golden_version_two_file_into_an_empty_library() {
    let folder = ScratchLibrary::new("portable-golden-v2");
    let store = Store::new(Database::open(&folder.config).unwrap(), FixedClock);

    store
        .restore_backup(PortableBackup::parse(GOLDEN).unwrap())
        .await
        .unwrap();

    let making = super::BackupMaking {
        app_version: "0.1.0".into(),
        device: "Sample Phone 9".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: -300,
        tells_counts: true,
    };
    let mut restored =
        PortableBackup::parse(&store.export_backup(making, Vec::new()).await.unwrap().out)
            .unwrap()
            .data;
    restored.folders = data().folders;
    assert_eq!(restored, data());
}

fn preferences(shelf: CategoryId) -> Preferences {
    Preferences {
        view: Some(StoredLibraryView {
            display: LibraryDisplay::List,
            group_by: LibraryGrouping::Folder,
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
        }),
        listing: Some(SeriesListing {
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
        }),
        adult_content: Some(StoredAdultContent {
            treatment: AdultTreatment::Blur,
            counts_age_ratings: false,
        }),
        tabs: vec![
            TabPlace {
                tab: StoredTab::Category(shelf.to_string()),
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
        ],
        hidden_file_types: vec!["rar".into()],
    }
}

fn history() -> History {
    History {
        sessions: vec![
            Session {
                book: book(1),
                started_at_ms: 1_789_000_000_000,
                ended_at_ms: 1_789_000_900_000,
                utc_offset_minutes: -300,
                first_page: Some(0),
                page: 2,
                page_count: 24,
            },
            Session {
                book: book(2),
                started_at_ms: 1_789_100_000_000,
                ended_at_ms: 1_789_101_200_000,
                utc_offset_minutes: 330,
                first_page: None,
                page: 23,
                page_count: 24,
            },
            Session {
                book: book(1),
                started_at_ms: 1_789_200_000_000,
                ended_at_ms: 1_789_200_060_000,
                utc_offset_minutes: -300,
                first_page: Some(2),
                page: 5,
                page_count: 24,
            },
        ],
        hidden: vec![HiddenBook {
            book: book(2),
            hidden_at_ms: 1_789_300_000_000,
        }],
        cleared_at_ms: Some(1_788_000_000_000),
    }
}

fn series_edits(first: SeriesId, second: SeriesId) -> Vec<SeriesEdit> {
    let mut series_edits = vec![
        SeriesEdit {
            series: first,
            edits: SeriesEdits {
                title: Some("Sample Title 01".into()),
                summary: Some("A sample summary.\nOn two lines.".into()),
                people: Some(vec![
                    EditedPerson {
                        name: "Sample Writer".into(),
                        roles: vec![PersonRole::Writer, PersonRole::CoverArtist],
                    },
                    EditedPerson {
                        name: "Sample Helper".into(),
                        roles: vec![PersonRole::Translator],
                    },
                ]),
                tags: Some(vec!["Sample Genre".into()]),
                is_adult: true,
            },
        },
        SeriesEdit {
            series: second,
            edits: SeriesEdits {
                summary: Some("Another sample summary.".into()),
                ..SeriesEdits::default()
            },
        },
    ];
    series_edits.sort_by_key(|edit| edit.series);
    series_edits
}

#[test]
fn reads_the_golden_sealed_file_as_it_was_written_for_ever() {
    let password = test_sealing::password("sample password");
    let clear = [
        &b"OMNILEAF-BACKUP\0"[..],
        &[2, 1, 1, 1],
        &65_536_u32.to_le_bytes(),
        &3_u32.to_le_bytes(),
        &1_u32.to_le_bytes(),
        &(1..=16).collect::<Vec<u8>>(),
        &(17..=23).collect::<Vec<u8>>(),
    ]
    .concat();

    let backup = PortableBackup::read_with_password(GOLDEN_SEALED, &password).unwrap();

    assert_eq!(backup.header, Some(header()));
    assert_eq!(backup.data, data());
    assert_eq!(GOLDEN_SEALED[..clear.len()], clear[..]);
    let written = test_sealing::sealed_file(
        &data(),
        &header(),
        &password,
        test_sealing::KeyDerivation::WRITTEN,
        1,
    );
    assert_eq!(
        written[..test_sealing::CLEAR_BYTES],
        GOLDEN_SEALED[..test_sealing::CLEAR_BYTES]
    );
    let records = |file: &[u8]| {
        test_stream::records_of(
            &[&clear[..19], &test_sealing::opened_frame(file, &password)].concat(),
        )
    };
    assert_eq!(records(&written), records(GOLDEN_SEALED));
}
