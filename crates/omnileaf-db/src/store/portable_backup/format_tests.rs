use omnileaf_sync_proto::{CategoryId, PictureName, ProfileId, TagId};
use rusqlite::{Connection, types::Value};

use super::{
    model::{Category, FolderHint, FolderKind, History, LibraryData, SeriesEdit, Tag},
    sample::{BOOKS_PER_SERIES, book, invented_library, seed_catalogue, series},
    v2::{
        self,
        limits::{
            MOST_APP_VERSION_BYTES, MOST_BOOKMARKS, MOST_CATEGORIES, MOST_CATEGORY_ORDER,
            MOST_COVER_VALUE_BYTES, MOST_COVERS, MOST_DECOMPRESSED_BYTES, MOST_DEVICE_BYTES,
            MOST_FOLDERS, MOST_HIDDEN_FROM_HISTORY, MOST_LISTED_NAMES, MOST_MEMBERS,
            MOST_NAMES_IN_EDITS, MOST_PAGES, MOST_READING, MOST_REMOVED_BOOKS, MOST_SERIES_EDITS,
            MOST_SESSION_MS, MOST_SESSIONS, MOST_SUMMARY_BYTES, MOST_TAGS, MOST_TIME_MS,
        },
        test_stream,
    },
    *,
};
use crate::{
    Database,
    adult_content::{AdultTreatment, StoredAdultContent, set_adult_content},
    catalog::{AndroidTree, NewRoot, RootKind, RootLocator, TreeUri, add_root},
    hidden_file_types::hide_file_type,
    library_tabs::{StoredTab, TabPlace, set_library_tabs},
    saved_panels::{SavedPanel, note_saved_panel},
    scratch::ScratchLibrary,
    store::{Clock, SeriesEdits, projector},
};

pub(super) struct FixedClock;

impl Clock for FixedClock {
    fn now_unix_ms(&self) -> u64 {
        1_790_000_000_000
    }
}

pub(super) fn store_on(folder: &ScratchLibrary) -> Store {
    Store::new(Database::open(&folder.config).unwrap(), FixedClock)
}

pub(super) fn making(tells_counts: bool) -> BackupMaking {
    BackupMaking {
        app_version: "0.1.0".into(),
        device: "Sample Phone".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: 60,
        tells_counts,
    }
}

pub(super) fn written(data: &LibraryData, tells_counts: bool) -> Vec<u8> {
    let header = header(&making(tells_counts), ProfileId::default_profile(), data);
    v2::write(data, &header, Vec::new()).unwrap()
}

async fn exported(store: &Store, tells_counts: bool) -> Vec<u8> {
    store
        .export_backup(making(tells_counts), Vec::new())
        .await
        .unwrap()
        .out
}

pub(super) async fn restored(store: &Store, data: &LibraryData) {
    store
        .restore_backup(PortableBackup::parse(&written(data, true)).unwrap())
        .await
        .unwrap();
}

pub(super) fn every_table(path: &std::path::Path) -> Vec<(String, Vec<Vec<Value>>)> {
    let connection = Connection::open(path).unwrap();
    let names: Vec<String> = connection
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    let mut tables = vec![(
        "schema".to_owned(),
        connection
            .prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name")
            .unwrap()
            .query_map([], |row| {
                (0..4)
                    .map(|column| row.get(column))
                    .collect::<Result<_, _>>()
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap(),
    )];
    for name in names {
        let mut statement = connection
            .prepare(&format!("SELECT * FROM \"{name}\""))
            .unwrap();
        let columns = statement.column_count();
        let mut rows: Vec<Vec<Value>> = statement
            .query_map([], |row| {
                (0..columns).map(|column| row.get(column)).collect()
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        rows.sort_by_key(|row| format!("{row:?}"));
        tables.push((name, rows));
    }
    tables
}

#[test]
fn every_kind_of_record_reads_back_as_it_was_written() {
    let data = invented_library(300);
    let history = data.history.as_ref().unwrap();
    assert!(history.sessions.len() > 300);
    assert!(!history.hidden.is_empty());
    assert!(!data.removed.as_ref().unwrap().is_empty());
    assert!(!data.series_edits.is_empty());
    assert!(!data.bookmarks.is_empty());

    let backup = PortableBackup::parse(&written(&data, true)).unwrap();

    assert_eq!(backup.data, data);
    let header = backup.header.unwrap();
    assert_eq!(header.device, "Sample Phone");
    assert_eq!(header.app_version, "0.1.0");
    assert_eq!(header.made_at_ms, 1_790_000_000_000);
    assert_eq!(header.utc_offset_minutes, 60);
    assert_eq!(header.level, v2::LEVEL);
    assert_eq!(header.counts, Some(data.record_counts()));
}

#[tokio::test]
async fn a_generated_library_comes_back_whole_through_a_restore() {
    let data = invented_library(200);
    let folder = ScratchLibrary::new("portable-v2-round-trip");
    let store = store_on(&folder);

    restored(&store, &data).await;

    let mut found = PortableBackup::parse(&exported(&store, true).await)
        .unwrap()
        .data;
    assert!(found.folders.is_empty());
    found.folders.clone_from(&data.folders);
    assert_eq!(found, data);
}

#[tokio::test]
async fn names_each_folder_by_its_name_and_place_never_its_path() {
    let folder = ScratchLibrary::new("portable-v2-folders");
    let store = store_on(&folder);
    store
        .database()
        .write(|transaction| {
            let tree = AndroidTree::new(
                TreeUri::parse(
                    "content://com.android.externalstorage.documents/tree/primary%3ASample%20Comics"
                        .to_owned(),
                )?,
                "Sample Comics".to_owned(),
                "Internal storage".to_owned(),
            )?;
            for (kind, locator) in [
                (
                    RootKind::Home,
                    RootLocator::Path("/home/sample-person/Omnileaf".into()),
                ),
                (RootKind::Linked, RootLocator::AndroidTree(tree)),
            ] {
                add_root(
                    transaction,
                    &NewRoot {
                        kind,
                        locator,
                        added_at_ms: 1,
                    },
                )?;
            }
            Ok(())
        })
        .await
        .unwrap();

    let bytes = exported(&store, true).await;

    assert_eq!(
        PortableBackup::parse(&bytes).unwrap().folders(),
        [
            FolderHint {
                kind: FolderKind::Home,
                name: "Omnileaf".into(),
                place: String::new(),
            },
            FolderHint {
                kind: FolderKind::Linked,
                name: "Sample Comics".into(),
                place: "Internal storage".into(),
            },
        ]
    );
    let records = test_stream::records_of(&bytes);
    for private in [&b"sample-person"[..], b"content://", b"primary"] {
        assert!(
            !records
                .windows(private.len())
                .any(|window| window == private)
        );
    }
}

#[test]
fn the_summary_tells_when_where_and_how_much_without_restoring() {
    let data = invented_library(100);

    let summary = PortableBackup::parse(&written(&data, false))
        .unwrap()
        .summary();

    assert_eq!(
        summary.counts,
        BackupCounts {
            books: u32::try_from(data.reading.len()).unwrap(),
            bookmarks: u32::try_from(data.bookmarks.len()).unwrap(),
            categories: 12,
            tags: 14,
        }
    );
    let newest = data
        .history
        .as_ref()
        .unwrap()
        .sessions
        .iter()
        .map(|session| session.ended_at_ms)
        .max();
    assert_eq!(summary.newest_history_at_ms, newest);
    let header = summary.header.unwrap();
    assert_eq!(
        (header.made_at_ms, header.device.as_str(), header.counts),
        (1_790_000_000_000, "Sample Phone", None)
    );
}

#[test]
fn the_header_reads_alone_and_holds_no_name_and_counts_only_when_told() {
    let data = invented_library(50);
    let names: Vec<&str> = data
        .categories
        .iter()
        .map(|category| category.name.as_str())
        .chain(data.tags.iter().map(|tag| tag.name.as_str()))
        .chain(
            data.series_edits
                .iter()
                .filter_map(|edit| edit.edits.title.as_deref()),
        )
        .chain(data.folders.iter().map(|folder| folder.name.as_str()))
        .collect();

    for tells_counts in [false, true] {
        let bytes = written(&data, tells_counts);
        let records = test_stream::records_of(&bytes);
        let header_record = test_stream::bodies(&records).remove(0).1;
        for name in &names {
            assert!(
                !header_record
                    .windows(name.len())
                    .any(|window| window == name.as_bytes()),
                "{name}"
            );
        }
        let alone = read_backup_header(&bytes[..]).unwrap().unwrap();
        assert_eq!(alone.counts.is_some(), tells_counts);
        assert_eq!(
            alone,
            PortableBackup::parse(&bytes).unwrap().header.unwrap()
        );
        if !tells_counts {
            assert_eq!(header_record.last(), Some(&0));
        }
    }
}

#[tokio::test]
async fn hidden_and_adult_data_are_in_every_backup_whatever_the_display_settings() {
    let folder = ScratchLibrary::new("portable-v2-adult");
    let store = store_on(&folder);
    let mut data = invented_library(20);
    let adult = series(0);
    data.series_edits.retain(|edit| edit.series != adult);
    data.series_edits.push(SeriesEdit {
        series: adult,
        edits: SeriesEdits {
            is_adult: true,
            ..SeriesEdits::default()
        },
    });
    data.series_edits.sort_by_key(|edit| edit.series);
    restored(&store, &data).await;
    store
        .database()
        .write(|transaction| {
            set_adult_content(
                transaction,
                &StoredAdultContent {
                    treatment: AdultTreatment::Hide,
                    counts_age_ratings: true,
                },
            )
        })
        .await
        .unwrap();

    let found = PortableBackup::parse(&exported(&store, false).await)
        .unwrap()
        .data;

    assert!(
        found
            .series_edits
            .iter()
            .any(|edit| edit.series == adult && edit.edits.is_adult)
    );
    let history = found.history.unwrap();
    assert_eq!(history.hidden, data.history.as_ref().unwrap().hidden);
    assert!(
        history
            .sessions
            .iter()
            .any(|session| (0..BOOKS_PER_SERIES).any(|number| session.book == book(0, number)))
    );
}

#[tokio::test]
async fn bulk_history_restores_every_table_as_one_session_at_a_time_does() {
    let earlier = invented_library(60);
    let mut later = invented_library(80);
    for session in &mut later.history.as_mut().unwrap().sessions {
        session.ended_at_ms += 5_000;
    }
    let first = ScratchLibrary::new("portable-v2-bulk");
    let second = ScratchLibrary::new("portable-v2-one-by-one");
    {
        let store = store_on(&first);
        seed_catalogue(&store, 80).await.unwrap();
        restored(&store, &earlier).await;
    }
    Connection::open(&first.config.path)
        .unwrap()
        .execute("VACUUM INTO ?1", [second.config.path.to_str().unwrap()])
        .unwrap();
    let (bulk, one_by_one) = (store_on(&first), store_on(&second));
    let backup = || PortableBackup::parse(&written(&later, true)).unwrap();

    bulk.restore_backup_with(backup(), SessionInsertion::Bulk)
        .await
        .unwrap();
    one_by_one
        .restore_backup_with(backup(), SessionInsertion::OneByOne)
        .await
        .unwrap();

    let tables = every_table(&first.config.path);
    assert_eq!(tables, every_table(&second.config.path));
    let read_series: i64 = Connection::open(&first.config.path)
        .unwrap()
        .query_row(
            "SELECT count(*) FROM series WHERE last_read_at_ms > 0",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(read_series > 40);
}

#[tokio::test]
async fn a_restore_that_fails_at_any_stage_leaves_every_table_and_the_trigger_as_they_were() {
    let incoming = invented_library(30);
    assert!(!incoming.history.as_ref().unwrap().hidden.is_empty());
    let trigger = |path: &std::path::Path| -> String {
        Connection::open(path)
            .unwrap()
            .query_row(
                "SELECT sql FROM sqlite_schema
                WHERE type = 'trigger' AND name = 'reading_session_marks_series_read_after_insert'",
                [],
                |row| row.get(0),
            )
            .unwrap()
    };
    for (stage, refused) in [
        ("clearing the registers", "BEFORE DELETE ON sync_register"),
        ("writing the registers", "BEFORE INSERT ON sync_register"),
        ("removing the sessions", "BEFORE DELETE ON reading_session"),
        ("inserting the sessions", "BEFORE INSERT ON reading_session"),
        (
            "hiding books from history",
            "BEFORE INSERT ON history_hidden",
        ),
        ("rebuilding the projections", "BEFORE INSERT ON book_state"),
        (
            "writing the preferences",
            "BEFORE INSERT ON hidden_file_type",
        ),
        (
            "setting the last read times",
            "BEFORE UPDATE OF last_read_at_ms ON series",
        ),
        ("putting the trigger back", ""),
    ] {
        let folder = ScratchLibrary::new("portable-v2-rollback");
        let store = store_on(&folder);
        seed_catalogue(&store, 30).await.unwrap();
        restored(&store, &invented_library(20)).await;
        let was = trigger(&folder.config.path);
        let data_tables = || {
            let mut tables = every_table(&folder.config.path);
            tables.retain(|(name, _)| name != "schema");
            tables
        };
        let refusing = if refused.is_empty() {
            "CREATE TABLE refuse_restore_before_the_trigger (id INTEGER PRIMARY KEY)".to_owned()
        } else {
            format!(
                "CREATE TRIGGER refuse_restore {refused}
                BEGIN SELECT RAISE(ABORT, 'test write failure'); END"
            )
        };
        Connection::open(&folder.config.path)
            .unwrap()
            .execute_batch(&refusing)
            .unwrap();
        let before = data_tables();

        let refusal = store
            .restore_backup(PortableBackup::parse(&written(&incoming, true)).unwrap())
            .await;

        assert!(
            matches!(
                &refusal,
                Err(Error::Statement(rusqlite::Error::SqliteFailure(_, Some(message))))
                    if message == "test write failure"
            ),
            "{stage}: {refusal:?}"
        );
        assert_eq!(data_tables(), before, "{stage}");
        assert_eq!(trigger(&folder.config.path), was, "{stage}");
    }
}

fn assert_refused(bytes: &[u8], expected: fn(&Error) -> bool, case: &str) {
    match PortableBackup::parse(bytes) {
        Ok(_) => panic!("{case}: read as a backup"),
        Err(error) => assert!(expected(&error), "{case}: {error:?}"),
    }
}

const fn is_not_a_backup(error: &Error) -> bool {
    matches!(error, Error::NotABackup)
}

const fn is_damaged(error: &Error) -> bool {
    matches!(error, Error::BackupDamaged)
}

const fn is_newer(error: &Error) -> bool {
    matches!(error, Error::BackupFromNewerApp { .. })
}

#[test]
fn tells_a_file_that_is_not_a_backup_from_a_damaged_one_and_one_from_a_newer_app() {
    let data = invented_library(5);
    let bytes = written(&data, true);
    let records = test_stream::records_of(&bytes);
    let bodies = test_stream::bodies(&records);
    let rewritten = |edit: &dyn Fn(&mut Records)| {
        let mut changed = bodies.clone();
        edit(&mut changed);
        test_stream::file_of(v2::FORMAT, &test_stream::sealed(v2::FORMAT, &changed))
    };
    let with = |at: usize, value: u8| {
        let mut changed = bytes.clone();
        changed[at] = value;
        changed
    };
    let format_at = MAGIC_LENGTH;

    for (case, file) in [
        ("empty", Vec::new()),
        (
            "another kind of file",
            b"%PDF-1.7 not a backup at all".to_vec(),
        ),
        ("a different start", b"OMNILEAF-BACKUQ\0\x02\0\x01".to_vec()),
        ("one stray byte", vec![b'X']),
    ] {
        assert_refused(&file, is_not_a_backup, case);
    }
    for (case, file) in [
        ("its start cut short", bytes[..8].to_vec()),
        ("cut before its format", bytes[..MAGIC_LENGTH].to_vec()),
        ("format zero", with(format_at, 0)),
        ("a byte flipped inside", {
            let mut changed = bytes.clone();
            let middle = bytes.len() / 2;
            changed[middle] ^= 0x10;
            changed
        }),
        (
            "a byte added after its end",
            [bytes.as_slice(), &[0]].concat(),
        ),
        (
            "a second frame after its end",
            [bytes.as_slice(), &bytes[format_at + 3..]].concat(),
        ),
        (
            "a record changed under its hash",
            test_stream::file_of(v2::FORMAT, &{
                let mut changed = records.clone();
                let at = records.len() / 2;
                changed[at] ^= 1;
                changed
            }),
        ),
        (
            "a record dropped",
            rewritten(&|records| {
                records.remove(2);
            }),
        ),
        (
            "records out of order",
            rewritten(&|records| {
                let last = records.len() - 2;
                records.swap(1, last);
            }),
        ),
        (
            "an unknown kind",
            rewritten(&|records| records.insert(1, (0x12, vec![1, 2, 3]))),
        ),
        (
            "a second header",
            rewritten(&|records| {
                let header = records[0].clone();
                records.insert(1, header);
            }),
        ),
        (
            "no preferences",
            rewritten(&|records| {
                records.pop();
            }),
        ),
        (
            "a body longer than its record",
            rewritten(&|records| records[1].1.push(0)),
        ),
    ] {
        assert_refused(&file, is_damaged, case);
    }
    for (case, file) in [
        ("format five", with(format_at, 5)),
        ("the last format a byte holds", with(format_at, u8::MAX)),
        ("a flag no format 2 file has", with(format_at + 1, 2)),
        ("another codec", with(format_at + 2, 2)),
    ] {
        assert_refused(&file, is_newer, case);
    }
}

#[tokio::test]
async fn a_file_cut_at_any_point_is_damaged_and_changes_nothing() {
    let folder = ScratchLibrary::new("portable-v2-cut");
    let store = store_on(&folder);
    restored(&store, &invented_library(4)).await;
    let before = every_table(&folder.config.path);
    let bytes = written(&invented_library(3), true);
    let records = test_stream::records_of(&bytes);
    let mut boundaries = vec![0];
    let mut middles = Vec::new();
    for (kind, body) in test_stream::bodies(&records) {
        let start = *boundaries.last().unwrap();
        let length = test_stream::record_length(kind, &body);
        middles.push(start + length / 2);
        boundaries.push(start + length);
    }
    let end_starts = *boundaries.last().unwrap();
    assert!(records.len() - end_starts > blake3::OUT_LEN);
    middles.push(end_starts + (records.len() - end_starts) / 2);
    boundaries.push(records.len() - 1);

    for cut in boundaries.iter().chain(&middles) {
        let file = test_stream::file_of(v2::FORMAT, &records[..*cut]);
        assert_refused(&file, is_damaged, &format!("records cut at {cut}"));
    }
    for cut in 1..bytes.len() {
        assert_refused(&bytes[..cut], is_damaged, &format!("file cut at {cut}"));
    }
    assert_eq!(every_table(&folder.config.path), before);
}

/// A file of series edits whose summaries are each as long as a summary may be, which zstd shrinks to almost nothing.
fn file_of_long_summaries(edits: usize) -> Vec<u8> {
    const SERIES_EDIT: u8 = 0x34;
    let bytes = written(&invented_library(1), false);
    let bodies = test_stream::bodies(&test_stream::records_of(&bytes));
    let before = bodies
        .iter()
        .filter(|(kind, _)| *kind < SERIES_EDIT)
        .cloned();
    let after = bodies
        .iter()
        .filter(|(kind, _)| *kind > SERIES_EDIT)
        .cloned();
    test_stream::file_of_records(
        v2::FORMAT,
        before
            .chain((0..edits).map(|number| {
                let mut body = series(100_000 + u32::try_from(number).unwrap())
                    .as_bytes()
                    .to_vec();
                body.push(1 << 1);
                test_stream::put_text_of_length(&mut body, MOST_SUMMARY_BYTES);
                (SERIES_EDIT, body)
            }))
            .chain(after),
    )
}

#[test]
fn refuses_a_bookmark_note_in_a_version_two_file_as_damaged() {
    const BOOKMARK: u8 = 0x11;
    const BOOKMARK_NOTE: u8 = 0x12;
    let bookmark = [&book(1, 1).as_bytes()[..], &[3]].concat();
    let mut note = bookmark.clone();
    test_stream::put_text(&mut note, "Example");
    let file_in = |format: u8| {
        let mut bodies = test_stream::bodies(&test_stream::records_of(&written(
            &LibraryData::default(),
            false,
        )));
        bodies.splice(
            1..1,
            [(BOOKMARK, bookmark.clone()), (BOOKMARK_NOTE, note.clone())],
        );
        test_stream::file_of(format, &test_stream::sealed(format, &bodies))
    };

    let backup = PortableBackup::parse(&file_in(v2::FORMAT_WITH_NOTES)).unwrap();

    assert_eq!(backup.data.notes.len(), 1);
    assert_refused(&file_in(v2::FORMAT), is_damaged, "a note in version 2");
}

#[test]
fn refuses_a_small_file_that_expands_past_the_decompressed_budget() {
    let record = 16 + 1 + 3 + MOST_SUMMARY_BYTES;
    let past_budget = usize::try_from(MOST_DECOMPRESSED_BYTES).unwrap() / record + 1;
    assert_eq!(
        PortableBackup::parse(&file_of_long_summaries(8))
            .unwrap()
            .data
            .series_edits
            .len(),
        8
    );

    let file = file_of_long_summaries(past_budget);

    assert!(file.len() < 1024 * 1024, "{}", file.len());
    assert_refused(&file, is_damaged, "past the budget");
}

#[test]
fn refuses_a_frame_with_a_larger_window_a_checksum_a_size_or_a_dictionary() {
    let bytes = written(&invented_library(2), true);
    let records = test_stream::records_of(&bytes);
    assert!(PortableBackup::parse(&test_stream::file_of(v2::FORMAT, &records)).is_ok());
    let descriptor_at = MAGIC_LENGTH + 3 + 4;
    let with = |at: usize, value: u8| {
        let mut changed = bytes.clone();
        changed[at] = value;
        changed
    };
    for (case, file) in [
        ("a 16 MiB window", with(descriptor_at + 1, (24 - 10) << 3)),
        (
            "a window just over 8 MiB",
            with(descriptor_at + 1, ((23 - 10) << 3) | 1),
        ),
        (
            "a checksum",
            test_stream::file_of_checked(v2::FORMAT, &records),
        ),
        ("its size", zstd_with_size(&records)),
        ("a dictionary id", with(descriptor_at, 0b01)),
        ("a skippable frame first", {
            let mut file = bytes[..MAGIC_LENGTH + 3].to_vec();
            file.extend([0x50, 0x2A, 0x4D, 0x18, 0, 0, 0, 0]);
            file.extend(&bytes[MAGIC_LENGTH + 3..]);
            file
        }),
    ] {
        assert_refused(&file, is_damaged, case);
    }
    assert!(PortableBackup::parse(&with(descriptor_at + 1, (23 - 10) << 3)).is_ok());
}

fn zstd_with_size(records: &[u8]) -> Vec<u8> {
    let mut file = test_stream::file_of(v2::FORMAT, &[]);
    file.truncate(MAGIC_LENGTH + 3);
    file.extend(zstd::bulk::compress(records, 3).unwrap());
    file
}

#[test]
fn refuses_header_text_a_writer_would_have_cleaned_and_values_out_of_range() {
    let bytes = written(&invented_library(2), true);
    let mut bodies = test_stream::bodies(&test_stream::records_of(&bytes));
    let header = PortableBackup::parse(&bytes).unwrap().header.unwrap();
    let file_with = |bodies: &[(u8, Vec<u8>)]| {
        test_stream::file_of(v2::FORMAT, &test_stream::sealed(v2::FORMAT, bodies))
    };

    for (case, changed) in [
        (
            "a bidi control in the device",
            BackupHeader {
                device: "Sample\u{202E}Phone".into(),
                ..header.clone()
            },
        ),
        (
            "a line break in the device",
            BackupHeader {
                device: "Sample\nPhone".into(),
                ..header.clone()
            },
        ),
        (
            "a padded device",
            BackupHeader {
                device: " Sample Phone".into(),
                ..header.clone()
            },
        ),
        (
            "a device past its limit",
            BackupHeader {
                device: "a".repeat(MOST_DEVICE_BYTES + 1),
                ..header.clone()
            },
        ),
        (
            "a control character in the app version",
            BackupHeader {
                app_version: "0.1\u{7}".into(),
                ..header.clone()
            },
        ),
        (
            "an app version past its limit",
            BackupHeader {
                app_version: "1".repeat(MOST_APP_VERSION_BYTES + 1),
                ..header.clone()
            },
        ),
        (
            "an offset past 18 hours",
            BackupHeader {
                utc_offset_minutes: 1_081,
                ..header.clone()
            },
        ),
        (
            "a time past what the library stores",
            BackupHeader {
                made_at_ms: u64::MAX,
                ..header.clone()
            },
        ),
    ] {
        bodies[0].1 = test_stream::header_body(&changed);
        assert_refused(&file_with(&bodies), is_damaged, case);
    }
    bodies[0].1 = test_stream::header_body(&header);
    assert!(PortableBackup::parse(&file_with(&bodies)).is_ok());
}

#[test]
fn writes_the_header_text_it_was_given_cleaned_and_cut_to_its_limits() {
    let data = invented_library(2);
    let mut asked = making(true);
    asked.device = format!("Sample\u{202E}\nPhone {}", "9".repeat(200));
    asked.app_version = "0.1.0\u{7}".into();
    asked.utc_offset_minutes = i16::MAX;
    let header = header(&asked, ProfileId::default_profile(), &data);
    let bytes = v2::write(&data, &header, Vec::new()).unwrap();

    let found = PortableBackup::parse(&bytes).unwrap().header.unwrap();

    assert!(found.device.starts_with("Sample Phone 99"));
    assert_eq!(found.device.len(), MOST_DEVICE_BYTES);
    assert_eq!(found.app_version, "0.1.0");
    assert_eq!(found.utc_offset_minutes, 1_080);
}

#[tokio::test]
async fn restoring_older_history_leaves_last_read_as_if_the_newer_had_never_been() {
    let older = invented_library(40);
    let mut newer = invented_library(40);
    for session in &mut newer.history.as_mut().unwrap().sessions {
        session.started_at_ms += 400 * 86_400_000;
        session.ended_at_ms += 400 * 86_400_000;
    }
    let replaced = ScratchLibrary::new("portable-v2-last-read-replaced");
    let only_older = ScratchLibrary::new("portable-v2-last-read-older");
    for (folder, backups) in [
        (&replaced, vec![&newer, &older]),
        (&only_older, vec![&older]),
    ] {
        let store = store_on(folder);
        seed_catalogue(&store, 40).await.unwrap();
        for data in backups {
            restored(&store, data).await;
        }
    }
    let last_read = |folder: &ScratchLibrary| -> Vec<(Vec<u8>, i64)> {
        Connection::open(&folder.config.path)
            .unwrap()
            .prepare("SELECT id, last_read_at_ms FROM series ORDER BY id")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };

    let found = last_read(&replaced);

    assert_eq!(found, last_read(&only_older));
    assert!(found.iter().any(|(_, at)| *at > 0));
}

#[tokio::test]
async fn exports_a_library_holding_what_older_builds_left_behind() {
    let folder = ScratchLibrary::new("portable-v2-stale");
    let store = store_on(&folder);
    let id = |text: &str| -> CategoryId { text.parse().unwrap() };
    let shelves = [
        (id("3c12626d-0429-8053-ae50-5dcc5b12dd0b"), "Shelf\u{85}"),
        (id("ac6cd812-df4e-810c-a5c6-52b594f93794"), "SHELF"),
        (id("5d703a3e-169a-8559-8f96-879f31f3e22c"), "\u{7}"),
    ];
    let gone = id("b00ba9b5-da86-8092-b25c-65c1e14c7db1");
    let stale = LibraryData {
        categories: shelves
            .iter()
            .map(|&(id, name)| Category {
                id,
                name: name.into(),
                order: 1_000,
            })
            .collect(),
        tags: ["Tag\u{92}s", "tags"]
            .into_iter()
            .map(|name| Tag {
                id: TagId::from_name(name).unwrap(),
                name: name.into(),
            })
            .collect(),
        ..LibraryData::default()
    };
    store
        .database()
        .write_then(
            move |transaction| {
                restore::write_registers(transaction, &stale, 1)?;
                let changed = projector::rebuild(transaction)?;
                set_library_tabs(
                    transaction,
                    &[
                        TabPlace {
                            tab: StoredTab::Category(gone.to_string()),
                            is_hidden: false,
                        },
                        TabPlace {
                            tab: StoredTab::All,
                            is_hidden: false,
                        },
                    ],
                )?;
                hide_file_type(transaction, "r.ar")?;
                hide_file_type(transaction, "cbz")?;
                Ok(changed)
            },
            |_| {},
        )
        .await
        .unwrap();

    let found = PortableBackup::parse(&exported(&store, true).await)
        .unwrap()
        .data;

    let names: Vec<(CategoryId, &str)> = found
        .categories
        .iter()
        .map(|category| (category.id, category.name.as_str()))
        .collect();
    assert_eq!(
        names,
        [
            (shelves[0].0, "Shelf"),
            (shelves[2].0, "Untitled"),
            (shelves[1].0, "SHELF (2)"),
        ]
    );
    let mut tags: Vec<&str> = found.tags.iter().map(|tag| tag.name.as_str()).collect();
    tags.sort_unstable();
    assert_eq!(tags.len(), 2);
    assert!(tags.contains(&"Tags") || tags.contains(&"tags"));
    assert!(tags.iter().any(|tag| tag.ends_with(" (2)")));
    assert_eq!(
        found.preferences.tabs,
        [TabPlace {
            tab: StoredTab::All,
            is_hidden: false,
        }]
    );
    assert_eq!(found.preferences.hidden_file_types, ["cbz"]);
}

#[test]
fn records_ending_exactly_at_the_budget_still_refuse_anything_after_the_end() {
    let records = test_stream::records_of(&written(&invented_library(2), true));
    let budget = u64::try_from(records.len()).unwrap();
    let read = |file: &[u8], budget: u64| v2::read_within(&file[MAGIC_LENGTH + 1..], None, budget);

    assert!(read(&test_stream::file_of(v2::FORMAT, &records), budget).is_ok());
    assert!(matches!(
        read(&test_stream::file_of(v2::FORMAT, &records), budget - 1),
        Err(Error::BackupDamaged)
    ));
    for trailing in [vec![0], vec![0xFF; 200_000]] {
        let file = test_stream::file_of(v2::FORMAT, &[records.as_slice(), &trailing].concat());
        assert!(matches!(read(&file, budget), Err(Error::BackupDamaged)));
    }
}

#[test]
fn every_file_the_writer_accepts_its_reader_accepts_at_the_budget_edge() {
    let data = invented_library(3);
    let header = header(&making(true), ProfileId::default_profile(), &data);
    let length = u64::try_from(test_stream::records_of(&written(&data, true)).len()).unwrap();

    for budget in length - 2..=length + 2 {
        let file = v2::write_within(&data, &header, Vec::new(), budget);
        let is_written = file.is_ok();
        if let Ok(file) = file {
            assert!(
                v2::read_within(&file[MAGIC_LENGTH + 1..], None, budget).is_ok(),
                "{budget}"
            );
        } else {
            assert!(
                matches!(file, Err(Error::PortableBackupTooLarge)),
                "{budget}"
            );
        }
        assert_eq!(is_written, budget >= length, "{budget}");
    }
}

#[test]
fn writes_nothing_at_all_when_it_refuses_a_backup_past_the_budget() {
    let data = invented_library(3);
    let header = header(&making(true), ProfileId::default_profile(), &data);
    let length = u64::try_from(test_stream::records_of(&written(&data, true)).len()).unwrap();
    let mut out = Vec::new();

    let refused = v2::write_within(&data, &header, &mut out, length - 1);

    assert!(matches!(refused, Err(Error::PortableBackupTooLarge)));
    assert!(out.is_empty(), "{} bytes written", out.len());
}

#[tokio::test]
async fn refuses_to_write_a_library_past_the_budget_its_reader_would_refuse() {
    let mut data = invented_library(1);
    data.series_edits = (0..=usize::try_from(MOST_DECOMPRESSED_BYTES).unwrap()
        / MOST_SUMMARY_BYTES)
        .map(|number| SeriesEdit {
            series: series(100_000 + u32::try_from(number).unwrap()),
            edits: SeriesEdits {
                summary: Some("a".repeat(MOST_SUMMARY_BYTES)),
                ..SeriesEdits::default()
            },
        })
        .collect();
    data.series_edits.sort_by_key(|edit| edit.series);
    let header = header(&making(true), ProfileId::default_profile(), &data);

    assert!(matches!(
        v2::write(&data, &header, std::io::sink()),
        Err(Error::PortableBackupTooLarge)
    ));
}

#[test]
fn writes_a_frame_its_reader_allows_with_a_window_of_exactly_2_mib_at_any_level() {
    let data = invented_library(6_000);
    for level in [v2::LEVEL, 19] {
        let header = BackupHeader {
            level,
            ..header(&making(true), ProfileId::default_profile(), &data)
        };
        let file = v2::write(&data, &header, Vec::new()).unwrap();
        assert!(test_stream::records_of(&file).len() > 2 * 1024 * 1024);

        let frame_start: [u8; 6] = file[MAGIC_LENGTH + 3..MAGIC_LENGTH + 9].try_into().unwrap();

        assert_eq!(
            frame_start,
            [0x28, 0xB5, 0x2F, 0xFD, 0, (21 - 10) << 3],
            "level {level}"
        );
        assert!(PortableBackup::parse(&file).is_ok(), "level {level}");
    }
}

#[tokio::test]
async fn reads_and_restores_names_a_library_may_hold_however_alike() {
    let mut data = invented_library(2);
    let (first, second) = (data.categories[0].id, data.categories[1].id);
    data.categories[0].name = "Shelf".into();
    data.categories[1].name = "SHELF".into();
    data.tags[0].name = "Ｔａｇ".into();
    data.tags[1].name = "tag".into();
    let folder = ScratchLibrary::new("portable-v2-alike");
    let store = store_on(&folder);

    restored(&store, &data).await;

    let found = PortableBackup::parse(&exported(&store, true).await)
        .unwrap()
        .data;
    let name_of = |id| {
        found
            .categories
            .iter()
            .find(|category| category.id == id)
            .map(|category| category.name.clone())
    };
    assert_eq!(name_of(first).as_deref(), Some("Shelf"));
    assert_eq!(name_of(second).as_deref(), Some("SHELF (2)"));
}

/// A file whose series edits each list as many tags as an edit may, short and distinct.
fn file_of_listed_tags(edits: usize) -> Vec<u8> {
    const SERIES_EDIT: u8 = 0x34;
    let bytes = written(&invented_library(1), false);
    let bodies = test_stream::bodies(&test_stream::records_of(&bytes));
    let before = bodies
        .iter()
        .filter(|(kind, _)| *kind < SERIES_EDIT)
        .cloned();
    let after = bodies
        .iter()
        .filter(|(kind, _)| *kind > SERIES_EDIT)
        .cloned();
    let mut tags = vec![1 << 3];
    test_stream::put_count(&mut tags, MOST_LISTED_NAMES);
    for number in 0..MOST_LISTED_NAMES {
        test_stream::put_text(&mut tags, &format!("{number:x}"));
    }
    test_stream::file_of_records(
        v2::FORMAT,
        before
            .chain((0..edits).map(|number| {
                let mut body = series(200_000 + u32::try_from(number).unwrap())
                    .as_bytes()
                    .to_vec();
                body.extend_from_slice(&tags);
                (SERIES_EDIT, body)
            }))
            .chain(after),
    )
}

#[test]
fn refuses_a_file_whose_edits_list_more_names_than_format_two_allows() {
    let within = MOST_NAMES_IN_EDITS / MOST_LISTED_NAMES;

    assert!(PortableBackup::parse(&file_of_listed_tags(within)).is_ok());
    assert_refused(
        &file_of_listed_tags(within + 1),
        is_damaged,
        "an edit past the names cap",
    );
}

#[test]
fn refuses_to_write_edits_listing_more_names_than_format_two_allows() {
    let mut data = invented_library(1);
    data.series_edits = (0..=MOST_NAMES_IN_EDITS / MOST_LISTED_NAMES)
        .map(|number| SeriesEdit {
            series: series(200_000 + u32::try_from(number).unwrap()),
            edits: SeriesEdits {
                tags: Some(
                    (0..MOST_LISTED_NAMES)
                        .map(|tag| format!("{tag:x}"))
                        .collect(),
                ),
                ..SeriesEdits::default()
            },
        })
        .collect();
    data.series_edits.sort_by_key(|edit| edit.series);

    assert!(matches!(
        data.validate(),
        Err(Error::PortableBackupTooLarge)
    ));
}

#[test]
fn refuses_an_empty_or_unclean_name_wherever_it_is_read() {
    let bytes = written(&invented_library(2), false);
    let bodies = test_stream::bodies(&test_stream::records_of(&bytes));
    let series_id = series(300_000);
    let edit = |list_flag: u8, name: &str| {
        let mut body = series_id.as_bytes().to_vec();
        body.push(list_flag);
        if list_flag == 1 {
            test_stream::put_text(&mut body, name);
            return body;
        }
        test_stream::put_count(&mut body, 1);
        test_stream::put_text(&mut body, name);
        if list_flag == 1 << 2 {
            body.push(0);
        }
        body
    };
    let with_edit = |body: Vec<u8>| {
        let mut changed: Vec<(u8, Vec<u8>)> = bodies
            .iter()
            .filter(|(kind, _)| *kind != 0x34)
            .cloned()
            .collect();
        let at = changed.iter().position(|(kind, _)| *kind > 0x34).unwrap();
        changed.insert(at, (0x34, body));
        test_stream::file_of(v2::FORMAT, &test_stream::sealed(v2::FORMAT, &changed))
    };
    assert!(PortableBackup::parse(&with_edit(edit(1 << 3, "Sample"))).is_ok());
    for (case, flag) in [("a title", 1), ("a person", 1 << 2), ("a tag", 1 << 3)] {
        for name in ["", " Sample", "Sam\nple", "\u{202E}Sample"] {
            assert_refused(
                &with_edit(edit(flag, name)),
                is_damaged,
                &format!("{case} {name:?}"),
            );
        }
    }
}

/// Builds the file that costs a reader the most memory while passing every limit: the records that cost the most memory per byte at their count limits, then bookmarks, a one-letter note on each, and members filling what the budget leaves.
#[expect(
    clippy::too_many_lines,
    reason = "every record kind's body, count and order sit in one place to check against the limits"
)]
fn costliest_file() -> (Vec<u8>, RecordCounts, u32, u64) {
    let template = *series(0).as_bytes();
    let id = |space: u8, number: u32| {
        let mut bytes = template;
        bytes[0..4].copy_from_slice(&number.to_be_bytes());
        bytes[4] = space;
        bytes
    };
    let count = |most: usize| u32::try_from(most).unwrap();
    let length =
        |kind: u8, body: &[u8]| u64::try_from(test_stream::record_length(kind, body)).unwrap();
    let mut header = header(
        &making(false),
        ProfileId::default_profile(),
        &LibraryData::default(),
    );
    header.counts = None;
    let header = test_stream::header_body(&header);
    let reading = |number: u32| [&id(1, number)[..], &[1, 1, 2]].concat();
    let session = |number: u32| {
        [
            &id(1, number % count(MOST_READING))[..],
            &[0, 0, 0, 1, 0, 1],
        ]
        .concat()
    };
    let hidden = |number: u32| [&id(1, number)[..], &[0]].concat();
    let category = |number: u32| [&id(2, number)[..], &[0, 1, b'c']].concat();
    let people_per_edit = MOST_NAMES_IN_EDITS / MOST_SERIES_EDITS;
    let mut edit_body = vec![1 << 2];
    test_stream::put_count(&mut edit_body, people_per_edit);
    for person in 0..people_per_edit {
        test_stream::put_text(&mut edit_body, &format!("{person:x}"));
        edit_body.extend([8, 0, 1, 2, 3, 4, 5, 6, 7]);
    }
    let edit = |number: u32| [&id(4, number)[..], &edit_body].concat();
    let bookmark = |number: u32| {
        [
            &id(1, number % count(MOST_READING))[..],
            &test_stream::varint(u64::from(number / count(MOST_READING))),
        ]
        .concat()
    };
    let note = |number: u32| [&bookmark(number)[..], &[1, b'n']].concat();
    let category_member =
        |number: u32| [id(4, number / 2), id(2, number % count(MOST_CATEGORIES))].concat();
    let tag_member = |number: u32| [id(4, number / 2), id(3, number % count(MOST_TAGS))].concat();
    let cover = |number: u32| {
        let picture = PictureName::of(&number.to_be_bytes());
        let value = omnileaf_sync_proto::Value::List(vec![
            omnileaf_sync_proto::Value::Unsigned(1),
            omnileaf_sync_proto::Value::Bytes(picture.as_bytes().to_vec()),
            omnileaf_sync_proto::Value::Bytes(vec![0; MOST_COVER_VALUE_BYTES - 21]),
        ]);
        [&id(4, number)[..], &value.to_cbor()].concat()
    };
    let removed = |number: u32| id(5, number).to_vec();
    let folder = |_: u32| vec![1, 1, b'f', 0];
    let preferences = vec![0, 0, 0, 0, 0];
    let fixed = length(0x01, &header)
        + u64::from(count(MOST_READING)) * length(0x10, &reading(0))
        + u64::from(count(MOST_SESSIONS)) * length(0x20, &session(0))
        + u64::from(count(MOST_HIDDEN_FROM_HISTORY)) * length(0x21, &hidden(0))
        + u64::from(count(MOST_CATEGORIES)) * length(0x30, &category(0))
        + u64::from(count(MOST_TAGS)) * 18
        + u64::from(count(MOST_SERIES_EDITS)) * length(0x34, &edit(0))
        + u64::from(count(MOST_COVERS)) * length(0x35, &cover(0))
        + length(0x50, &preferences)
        + 64;
    let mut room = MOST_DECOMPRESSED_BYTES - fixed;
    let mut fill = |most: usize, each: u64| {
        let fitting = u32::try_from((room / each).min(u64::try_from(most).unwrap())).unwrap();
        room -= u64::from(fitting) * each;
        fitting
    };
    let bookmarks = fill(MOST_BOOKMARKS, length(0x11, &bookmark(0)));
    let notes = fill(usize::try_from(bookmarks).unwrap(), length(0x12, &note(0)));
    let category_members = fill(MOST_MEMBERS, length(0x32, &category_member(0)));
    let tag_members = fill(MOST_MEMBERS, length(0x33, &tag_member(0)));
    let removed_books = fill(MOST_REMOVED_BOOKS, length(0x40, &removed(0)));
    let folders = fill(MOST_FOLDERS, length(0x41, &folder(0)));
    let tags = u64::from(count(MOST_TAGS));
    let tag_name_length = usize::try_from((room / tags).saturating_sub(3).clamp(1, 4_096)).unwrap();
    let tag_name = "t".repeat(tag_name_length);
    let tag = |number: u32| {
        let mut body = id(3, number).to_vec();
        test_stream::put_text(&mut body, &tag_name);
        body
    };
    let counts = RecordCounts {
        reading: count(MOST_READING),
        bookmarks,
        sessions: count(MOST_SESSIONS),
        hidden_from_history: count(MOST_HIDDEN_FROM_HISTORY),
        categories: count(MOST_CATEGORIES),
        tags: count(MOST_TAGS),
        category_members,
        tag_members,
        series_edits: count(MOST_SERIES_EDITS),
        covers: count(MOST_COVERS),
        removed_books,
        folders,
        ..RecordCounts::default()
    };
    let decompressed: u64 = fixed - u64::from(count(MOST_TAGS)) * 18
        + tags * length(0x31, &tag(0))
        + u64::from(bookmarks) * length(0x11, &bookmark(0))
        + u64::from(notes) * length(0x12, &note(0))
        + u64::from(category_members) * length(0x32, &category_member(0))
        + u64::from(tag_members) * length(0x33, &tag_member(0))
        + u64::from(removed_books) * length(0x40, &removed(0))
        + u64::from(folders) * length(0x41, &folder(0));
    assert!(decompressed <= MOST_DECOMPRESSED_BYTES, "{decompressed}");
    let records = std::iter::once((0x01, header))
        .chain((0..counts.reading).map(|number| (0x10, reading(number))))
        .chain((0..bookmarks).map(|number| (0x11, bookmark(number))))
        .chain((0..notes).map(|number| (0x12, note(number))))
        .chain((0..counts.sessions).map(|number| (0x20, session(number))))
        .chain((0..counts.hidden_from_history).map(|number| (0x21, hidden(number))))
        .chain((0..counts.categories).map(|number| (0x30, category(number))))
        .chain((0..counts.tags).map(|number| (0x31, tag(number))))
        .chain((0..category_members).map(|number| (0x32, category_member(number))))
        .chain((0..tag_members).map(|number| (0x33, tag_member(number))))
        .chain((0..counts.series_edits).map(|number| (0x34, edit(number))))
        .chain((0..counts.covers).map(|number| (0x35, cover(number))))
        .chain((0..removed_books).map(|number| (0x40, removed(number))))
        .chain((0..folders).map(|number| (0x41, folder(number))))
        .chain(std::iter::once((0x50, preferences)));
    (
        test_stream::file_of_records(v2::FORMAT_WITH_COVERS, records),
        counts,
        notes,
        decompressed,
    )
}

/// Peak resident memory since it was last reset, in bytes, which Linux keeps per process.
#[cfg(target_os = "linux")]
pub(super) fn peak_memory() -> u64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let kib: u64 = status
        .lines()
        .find_map(|line| line.strip_prefix("VmHWM:"))
        .and_then(|value| value.trim().trim_end_matches("kB").trim().parse().ok())
        .unwrap();
    kib * 1024
}

#[cfg(target_os = "linux")]
#[test]
#[ignore = "measures the peak memory of reading the costliest file the format allows; run alone in release"]
#[expect(
    clippy::print_stderr,
    reason = "the measurement is the result a person reads"
)]
fn reading_the_costliest_file_stays_well_under_a_gigabyte() {
    let (file, counts, notes, decompressed) = costliest_file();
    std::fs::write("/proc/self/clear_refs", "5").unwrap();
    let before = peak_memory();

    let backup = PortableBackup::parse(&file).unwrap();
    let summary = backup.summary();

    let peak = peak_memory();
    assert_eq!(summary.counts.books, counts.reading);
    assert_eq!(notes, counts.bookmarks);
    eprintln!(
        "file {} bytes, {decompressed} decompressed, {counts:?}, {notes} notes; peak {} MiB before reading, {} MiB while reading and previewing",
        file.len(),
        before / (1024 * 1024),
        peak / (1024 * 1024)
    );
    assert!(peak < 1024 * 1024 * 1024, "{peak}");
}

/// Where the two steps of the restore measurement keep the full library between their processes.
fn full_library_config() -> crate::Config {
    let folder = std::env::temp_dir().join("omnileaf-costliest-full-library");
    crate::Config {
        path: folder.join("library.sqlite"),
        backup_dir: folder.join("backups"),
        mmap_size_bytes: 0,
    }
}

#[tokio::test]
#[ignore = "first step of the restore measurement: fills a library to every limit, in its own process"]
async fn fills_a_library_to_every_limit_for_the_restore_measurement() {
    let config = full_library_config();
    let folder = config.path.parent().unwrap().to_owned();
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let store = Store::new(Database::open(&config).unwrap(), FixedClock);
    let (file, _, _, _) = costliest_file();

    store
        .restore_backup(PortableBackup::parse(&file).unwrap())
        .await
        .unwrap();
}

#[cfg(target_os = "linux")]
#[tokio::test]
#[ignore = "second step of the restore measurement, in a fresh process after the first: restores the costliest file over the full library; run in release"]
#[expect(
    clippy::print_stderr,
    reason = "the measurement is the result a person reads"
)]
async fn restoring_the_costliest_file_over_a_full_library_stays_within_768_mib() {
    let config = full_library_config();
    assert!(config.path.exists(), "run the first step first");
    let (file, counts, notes, _) = costliest_file();
    let store = Store::new(Database::open(&config).unwrap(), FixedClock);
    std::fs::write("/proc/self/clear_refs", "5").unwrap();
    let before = peak_memory();

    let backup = PortableBackup::parse(&file).unwrap();
    store.restore_backup(backup).await.unwrap();

    let peak = peak_memory();
    drop(store);
    std::fs::remove_dir_all(config.path.parent().unwrap()).unwrap();
    eprintln!(
        "{counts:?}, {notes} notes; peak {} MiB before restoring, {} MiB while reading and restoring",
        before / (1024 * 1024),
        peak / (1024 * 1024)
    );
    assert!(peak < 768 * 1024 * 1024, "{peak}");
}

/// A library with every number at the largest format 2 allows: pages, times, a session as long as one may be, offsets at both ends and the last category order.
fn library_at_its_largest_numbers() -> LibraryData {
    let mut data = invented_library(2);
    let last_page = MOST_PAGES - 1;
    for reading in &mut data.reading {
        reading.position = Some(last_page);
        reading.furthest = Some(last_page);
    }
    for bookmark in &mut data.bookmarks {
        bookmark.page = last_page;
    }
    data.bookmarks.dedup_by_key(|bookmark| bookmark.book);
    let history = data.history.as_mut().unwrap();
    for (index, session) in history.sessions.iter_mut().enumerate() {
        session.started_at_ms = MOST_TIME_MS - MOST_SESSION_MS;
        session.ended_at_ms = MOST_TIME_MS;
        session.utc_offset_minutes = if index % 2 == 0 { 1_080 } else { -1_080 };
        session.page = last_page;
        session.page_count = MOST_PAGES;
        session.first_page = Some(last_page);
    }
    for hidden in &mut history.hidden {
        hidden.hidden_at_ms = MOST_TIME_MS;
    }
    history.cleared_at_ms = Some(MOST_TIME_MS);
    for category in &mut data.categories {
        category.order = MOST_CATEGORY_ORDER;
    }
    data
}

fn written_at(data: &LibraryData, made_at_ms: u64) -> Vec<u8> {
    let header = BackupHeader {
        made_at_ms,
        ..header(&making(false), ProfileId::default_profile(), data)
    };
    v2::write(data, &header, Vec::new()).unwrap()
}

#[tokio::test]
async fn refuses_a_time_one_past_the_year_9999_in_every_field_and_changes_nothing() {
    let folder = ScratchLibrary::new("portable-v2-times");
    let store = store_on(&folder);
    seed_catalogue(&store, 2).await.unwrap();
    restored(&store, &invented_library(2)).await;
    let before = every_table(&folder.config.path);
    let at_cap = library_at_its_largest_numbers();
    let past = MOST_TIME_MS + 1;
    let changed = |change: &dyn Fn(&mut History)| {
        let mut data = at_cap.clone();
        change(data.history.as_mut().unwrap());
        written_at(&data, MOST_TIME_MS.unsigned_abs())
    };

    for (field, file) in [
        (
            "when the file was made",
            written_at(&at_cap, past.unsigned_abs()),
        ),
        (
            "a session's start",
            changed(&|history| {
                history.sessions[0].started_at_ms = past;
                history.sessions[0].ended_at_ms = past;
            }),
        ),
        (
            "a session's end",
            changed(&|history| history.sessions[0].ended_at_ms = past),
        ),
        (
            "a session's length",
            changed(&|history| {
                history.sessions[0].started_at_ms -= 1;
            }),
        ),
        (
            "a hidden book's time",
            changed(&|history| history.hidden[0].hidden_at_ms = past),
        ),
        (
            "when history was cleared",
            changed(&|history| history.cleared_at_ms = Some(past)),
        ),
    ] {
        assert_refused(&file, is_damaged, field);
    }
    assert_eq!(every_table(&folder.config.path), before);
}

#[tokio::test]
async fn restores_a_file_with_every_number_at_its_largest_and_keeps_working() {
    let folder = ScratchLibrary::new("portable-v2-largest");
    let store = store_on(&folder);
    seed_catalogue(&store, 2).await.unwrap();
    let data = library_at_its_largest_numbers();
    assert!(!data.history.as_ref().unwrap().hidden.is_empty());

    store
        .restore_backup(
            PortableBackup::parse(&written_at(&data, MOST_TIME_MS.unsigned_abs())).unwrap(),
        )
        .await
        .unwrap();

    store
        .write(|writer| writer.create_category("Sample Shelf New").map(drop))
        .await
        .unwrap();
    let connection = Connection::open(&folder.config.path).unwrap();
    let (read_ms, last_day): (i64, i64) = connection
        .query_row(
            "SELECT sum(ended_at_ms - started_at_ms), max(local_day) FROM reading_session",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert!(read_ms > 0 && last_day > 0);
    let found = PortableBackup::parse(&exported(&store, true).await)
        .unwrap()
        .data;
    assert_eq!(found.history, data.history);
    assert_eq!(found.categories.len(), data.categories.len() + 1);
    assert!(
        found
            .categories
            .iter()
            .all(|category| category.order <= MOST_CATEGORY_ORDER)
    );
}

const MAGIC_LENGTH: usize = 16;

type Records = Vec<(u8, Vec<u8>)>;

#[tokio::test]
async fn a_restore_notes_its_commit_before_anything_after_it_can_fail() {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    };

    let folder = ScratchLibrary::new("portable-v2-noted-commit");
    let store = store_on(&folder);
    seed_catalogue(&store, 20).await.unwrap();
    let library = invented_library(20);
    let committed = Arc::new(AtomicBool::new(false));
    let noted = Arc::clone(&committed);

    let restored = store
        .restore_backup_noting(
            PortableBackup::parse(&written(&library, true)).unwrap(),
            move || {
                noted.store(true, Ordering::SeqCst);
                panic!("a subscriber panics once the restore has committed");
            },
        )
        .await;

    assert!(restored.is_err());
    assert!(committed.load(Ordering::SeqCst));
    let categories: i64 = Connection::open(&folder.config.path)
        .unwrap()
        .query_row("SELECT count(*) FROM category", [], |row| row.get(0))
        .unwrap();
    assert_eq!(
        usize::try_from(categories).unwrap(),
        library.categories.len()
    );
}

#[tokio::test]
async fn a_restore_that_rolls_back_notes_no_commit() {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    };

    let folder = ScratchLibrary::new("portable-v2-no-commit");
    let store = store_on(&folder);
    seed_catalogue(&store, 20).await.unwrap();
    Connection::open(&folder.config.path)
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER refuse_restore BEFORE INSERT ON reading_session
                BEGIN SELECT RAISE(ABORT, 'restore refused'); END",
        )
        .unwrap();
    let committed = Arc::new(AtomicBool::new(false));
    let noted = Arc::clone(&committed);

    let restored = store
        .restore_backup_noting(
            PortableBackup::parse(&written(&invented_library(20), true)).unwrap(),
            move || noted.store(true, Ordering::SeqCst),
        )
        .await;

    assert!(restored.is_err());
    assert!(!committed.load(Ordering::SeqCst));
}

const FIRST_RESTORE: RestoreId = RestoreId::from_bytes([1; 16]);
const SECOND_RESTORE: RestoreId = RestoreId::from_bytes([2; 16]);

#[tokio::test]
async fn a_marked_restore_leaves_its_id_in_the_library_until_the_next() {
    let folder = ScratchLibrary::new("portable-v2-marked");
    let store = store_on(&folder);
    seed_catalogue(&store, 20).await.unwrap();
    let backup = || PortableBackup::parse(&written(&invented_library(20), true)).unwrap();

    let never = store.last_marked_restore().await.unwrap();
    store
        .restore_backup(backup().marked_as(FIRST_RESTORE))
        .await
        .unwrap();
    let first = store.last_marked_restore().await.unwrap();
    store
        .restore_backup(backup().marked_as(SECOND_RESTORE))
        .await
        .unwrap();
    let second = store.last_marked_restore().await.unwrap();

    assert_eq!(never, None);
    assert_eq!(first, Some(FIRST_RESTORE));
    assert_eq!(second, Some(SECOND_RESTORE));
}

#[tokio::test]
async fn a_restore_that_rolls_back_leaves_the_id_of_the_one_before() {
    let folder = ScratchLibrary::new("portable-v2-marked-rollback");
    let store = store_on(&folder);
    seed_catalogue(&store, 20).await.unwrap();
    let backup = || PortableBackup::parse(&written(&invented_library(20), true)).unwrap();
    store
        .restore_backup(backup().marked_as(FIRST_RESTORE))
        .await
        .unwrap();
    Connection::open(&folder.config.path)
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER refuse_restore BEFORE INSERT ON hidden_file_type
                BEGIN SELECT RAISE(ABORT, 'restore refused'); END",
        )
        .unwrap();
    let before = every_table(&folder.config.path);

    let refused = store
        .restore_backup(backup().marked_as(SECOND_RESTORE))
        .await;

    assert!(refused.is_err());
    assert_eq!(
        store.last_marked_restore().await.unwrap(),
        Some(FIRST_RESTORE)
    );
    assert_eq!(every_table(&folder.config.path), before);
}

#[tokio::test]
async fn the_id_of_a_restore_is_in_no_backup_and_changes_no_digest() {
    let marked = ScratchLibrary::new("portable-v2-marked-export");
    let unmarked = ScratchLibrary::new("portable-v2-unmarked-export");
    let (marked_store, unmarked_store) = (store_on(&marked), store_on(&unmarked));
    let backup = || PortableBackup::parse(&written(&invented_library(20), true)).unwrap();
    for store in [&marked_store, &unmarked_store] {
        seed_catalogue(store, 20).await.unwrap();
    }

    marked_store
        .restore_backup(backup().marked_as(FIRST_RESTORE))
        .await
        .unwrap();
    unmarked_store.restore_backup(backup()).await.unwrap();

    assert_eq!(
        exported(&marked_store, true).await,
        exported(&unmarked_store, true).await
    );
    let digest =
        |folder: &ScratchLibrary| BackupSnapshot::read(&folder.config.path).unwrap().digest();
    assert_eq!(digest(&marked), digest(&unmarked));
}

#[tokio::test]
async fn rebuilding_what_the_library_shows_passes_over_the_id_of_a_restore() {
    let mut changed_by_rebuilding = Vec::new();
    for is_marked in [false, true] {
        let folder = ScratchLibrary::new("portable-v2-marked-rebuild");
        let store = store_on(&folder);
        seed_catalogue(&store, 20).await.unwrap();
        let backup = PortableBackup::parse(&written(&invented_library(20), true)).unwrap();
        let backup = if is_marked {
            backup.marked_as(FIRST_RESTORE)
        } else {
            backup
        };
        store.restore_backup(backup).await.unwrap();
        let before = every_table(&folder.config.path);

        store
            .database()
            .write(|transaction| projector::rebuild_replacing(transaction))
            .await
            .unwrap();

        let after = every_table(&folder.config.path);
        let changed: Vec<_> = before
            .into_iter()
            .zip(after)
            .filter(|(before, after)| before != after)
            .map(|((name, before), (_, after))| (name, before.len(), after.len()))
            .collect();
        assert_eq!(
            store.last_marked_restore().await.unwrap(),
            is_marked.then_some(FIRST_RESTORE)
        );
        changed_by_rebuilding.push(changed);
    }

    assert_eq!(changed_by_rebuilding[1], changed_by_rebuilding[0]);
}

#[tokio::test]
async fn a_backup_does_not_tell_which_panels_were_saved() {
    let folder = ScratchLibrary::new("portable-saved-panels");
    let store = store_on(&folder);
    let before = exported(&store, true).await;
    let panel = SavedPanel {
        place: "/Pictures/a.png".into(),
        name: "a.png".into(),
        size_bytes: 5,
    };

    store
        .database()
        .write(move |transaction| note_saved_panel(transaction, &panel))
        .await
        .unwrap();

    assert_eq!(exported(&store, true).await, before);
}
