use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::Connection;

use super::{
    framing::{HEADER_BYTES, MAGIC, MAX_LIBRARY_BACKUP_BYTES},
    model, restore,
    v1::{self, MAX_RECORDS, VERSION},
    *,
};
use crate::{Database, limits, scratch::ScratchLibrary, store::Clock};

struct TestClock;

impl Clock for TestClock {
    fn now_unix_ms(&self) -> u64 {
        1_790_000_000_000
    }
}

#[tokio::test]
async fn an_empty_library_exports_a_valid_backup() {
    let folder = ScratchLibrary::new("portable");
    let store = Store::new(Database::open(&folder.config).unwrap(), TestClock);

    let bytes = version_one(&store).await;

    assert!(PortableBackup::parse(&bytes).is_ok());
}

fn making() -> BackupMaking {
    BackupMaking {
        app_version: "0.1.0".into(),
        device: "Sample Phone".into(),
        made_at_ms: 1_790_000_000_000,
        utc_offset_minutes: 0,
        tells_counts: true,
    }
}

/// Exports in the version 1 format, so these tests keep checking the version 1 reader against the library.
pub(super) async fn version_one(store: &Store) -> Vec<u8> {
    store
        .database()
        .read(|connection| {
            let profile = require_default_profile(connection)?;
            v1::encode(&export::read(connection, profile)?)
        })
        .await
        .unwrap()
}

fn store_on(folder: &ScratchLibrary) -> Store {
    Store::new(Database::open(&folder.config).unwrap(), TestClock)
}

fn book(byte: u8) -> BookId {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};
    BookId::local(
        &Fingerprint::pmf1([ImageEntry {
            crc32: u32::from(byte),
            size: 1,
        }])
        .unwrap(),
    )
}

#[tokio::test]
async fn rejects_future_truncated_corrupt_and_oversized_backups() {
    let folder = ScratchLibrary::new("portable-corrupt");
    let mut bytes = version_one(&store_on(&folder)).await;

    assert!(matches!(
        PortableBackup::parse(&bytes[..bytes.len() - 1]),
        Err(Error::BackupDamaged)
    ));
    bytes[MAGIC.len()] = 3;
    assert!(matches!(
        PortableBackup::parse(&bytes),
        Err(Error::BackupFromNewerApp { format: 3 })
    ));
    bytes[MAGIC.len()] = VERSION;
    let last_byte = bytes.last_mut().unwrap();
    *last_byte ^= 1;
    assert!(matches!(
        PortableBackup::parse(&bytes),
        Err(Error::BackupDamaged)
    ));
    assert!(matches!(
        PortableBackup::parse(&vec![0; MAX_LIBRARY_BACKUP_BYTES + 1]),
        Err(Error::NotABackup)
    ));
    let oversized = [MAGIC, &[VERSION], &vec![b' '; MAX_LIBRARY_BACKUP_BYTES]].concat();
    assert!(matches!(
        PortableBackup::parse(&oversized),
        Err(Error::BackupDamaged)
    ));
}

#[tokio::test]
async fn checksum_valid_documents_with_unknown_fields_or_wrong_ids_are_rejected() {
    let folder = ScratchLibrary::new("portable-invalid");
    let store = store_on(&folder);
    let bytes = version_one(&store).await;
    let json_start = HEADER_BYTES;
    let mut json: serde_json::Value = serde_json::from_slice(&bytes[json_start..]).unwrap();
    json["reading"] = serde_json::json!([{
        "book": vec![0; 16], "position": 1, "furthest": null, "read": null
    }]);
    let encoded = serde_json::to_vec(&json).unwrap();
    let forged = [
        MAGIC,
        &[VERSION],
        blake3::hash(&encoded).as_bytes(),
        &encoded,
    ]
    .concat();

    assert!(matches!(
        PortableBackup::parse(&forged),
        Err(Error::BackupDamaged)
    ));

    json["reading"] = serde_json::json!([]);
    json["schema"] = serde_json::json!("DROP TABLE book");
    let encoded = serde_json::to_vec(&json).unwrap();
    let forged = [
        MAGIC,
        &[VERSION],
        blake3::hash(&encoded).as_bytes(),
        &encoded,
    ]
    .concat();

    assert!(matches!(
        PortableBackup::parse(&forged),
        Err(Error::BackupDamaged)
    ));
    assert_eq!(version_one(&store).await, bytes);
}

#[tokio::test]
async fn replaces_supported_state_and_keeps_the_destination_node() {
    use crate::{
        adult_content::{AdultTreatment, StoredAdultContent, set_adult_content},
        store::SeriesEdits,
    };
    let source = ScratchLibrary::new("portable-unicode");
    let target = ScratchLibrary::new("portable-replace");
    let original = store_on(&source);
    let restored = store_on(&target);
    let read_book = book(11);
    let obsolete = book(12);
    let series = SeriesId::local("宇宙").unwrap();
    let unicode_summary = "海岸の物語 🪁 ".repeat(4000);

    original
        .write(move |writer| {
            writer.set_position(read_book, 2)?;
            writer.raise_furthest(read_book, 5)?;
            writer.set_read(read_book, false)?;
            writer.set_bookmark(read_book, 4, true)?;
            let category = writer.create_category("乗り物 🌿")?;
            writer.set_category_members(category, &[series], true)?;
            let tag = writer.create_tag("Δράμα")?;
            writer.set_tag_members(tag, &[series], true)?;
            writer.edit_series(
                series,
                SeriesEdits {
                    title: Some("משל 🪁".into()),
                    summary: Some(unicode_summary),
                    is_adult: true,
                    ..SeriesEdits::default()
                },
            )
        })
        .await
        .unwrap();
    original
        .database()
        .write(|transaction| {
            set_adult_content(
                transaction,
                &StoredAdultContent {
                    treatment: AdultTreatment::Blur,
                    counts_age_ratings: false,
                },
            )?;
            crate::hidden_file_types::hide_file_type(transaction, "rar")
        })
        .await
        .unwrap();
    restored
        .write(move |writer| {
            writer.set_read(obsolete, true)?;
            writer.set_bookmark(obsolete, 1, true)?;
            writer.create_category("Old shelf")?;
            Ok(())
        })
        .await
        .unwrap();

    let connection = Connection::open(&target.config.path).unwrap();
    let node = || {
        connection
            .query_row("SELECT node_id FROM sync_local", [], |row| {
                row.get::<_, [u8; 16]>(0)
            })
            .unwrap()
    };
    let destination_node = node();
    let bytes = version_one(&original).await;
    let preview = PortableBackup::parse(&bytes).unwrap();
    assert_eq!(
        preview.summary().counts,
        BackupCounts {
            books: 1,
            bookmarks: 1,
            categories: 1,
            tags: 1,
        }
    );

    restored.restore_backup(preview).await.unwrap();

    assert_eq!(version_one(&restored).await, bytes);
    assert_eq!(node(), destination_node);
}

#[tokio::test]
async fn rolls_back_replacement_on_a_late_write_failure_and_can_retry() {
    let source = ScratchLibrary::new("portable-retry-source");
    let target = ScratchLibrary::new("portable-retry-target");
    let original = store_on(&source);
    let restored = store_on(&target);
    original
        .database()
        .write(|tx| crate::hidden_file_types::hide_file_type(tx, "rar"))
        .await
        .unwrap();
    restored
        .write(|writer| writer.set_read(book(42), true))
        .await
        .unwrap();
    let before = version_one(&restored).await;
    let incoming = version_one(&original).await;
    let connection = Connection::open(&target.config.path).unwrap();
    connection
        .execute_batch(
            "CREATE TRIGGER refuse_import BEFORE INSERT ON hidden_file_type
        BEGIN SELECT RAISE(ABORT, 'test write failure'); END",
        )
        .unwrap();

    assert!(
        restored
            .restore_backup(PortableBackup::parse(&incoming).unwrap())
            .await
            .is_err()
    );
    assert_eq!(version_one(&restored).await, before);

    connection
        .execute_batch("DROP TRIGGER refuse_import")
        .unwrap();
    restored
        .restore_backup(PortableBackup::parse(&incoming).unwrap())
        .await
        .unwrap();
    assert_eq!(version_one(&restored).await, incoming);
}

#[tokio::test]
async fn confines_personal_restore_to_the_default_profile() {
    let folder = ScratchLibrary::new("portable-profile");
    let store = store_on(&folder);
    let bytes = version_one(&store).await;
    let another: ProfileId = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d".parse().unwrap();
    store.switch_profile(another).await.unwrap();
    store
        .write(|writer| writer.set_position(book(12), 4))
        .await
        .unwrap();

    assert!(matches!(
        store.export_backup(making(), Vec::new()).await,
        Err(Error::PortableBackupProfile)
    ));
    assert!(matches!(
        store
            .restore_backup(PortableBackup::parse(&bytes).unwrap())
            .await,
        Err(Error::PortableBackupProfile)
    ));

    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();
    store
        .restore_backup(PortableBackup::parse(&bytes).unwrap())
        .await
        .unwrap();
    store.switch_profile(another).await.unwrap();
    let reading = store
        .database()
        .read(|connection| crate::store::reading_state(connection, book(12)))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(reading.position_page, Some(4));
}

fn forge(json: &serde_json::Value) -> Vec<u8> {
    let encoded = serde_json::to_vec(json).unwrap();
    [
        MAGIC,
        &[VERSION],
        blake3::hash(&encoded).as_bytes(),
        &encoded,
    ]
    .concat()
}

fn many_books(count: u32) -> impl Iterator<Item = BookId> {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};
    (0..count)
        .map(|crc32| BookId::local(&Fingerprint::pmf1([ImageEntry { crc32, size: 1 }]).unwrap()))
}

fn forged(json: &serde_json::Value, edit: impl FnOnce(&mut serde_json::Value)) -> Vec<u8> {
    let mut json = json.clone();
    edit(&mut json);
    forge(&json)
}

#[tokio::test]
async fn refuses_files_that_are_not_backups_or_hold_invalid_records() {
    let folder = ScratchLibrary::new("portable-invalid-records");
    let store = store_on(&folder);
    store
        .write(|writer| {
            let category = writer.create_category("Shelf")?;
            writer.create_category("Other shelf")?;
            writer.create_tag("Tag")?;
            writer.set_category_members(category, &[SeriesId::local("Series").unwrap()], true)
        })
        .await
        .unwrap();
    store
        .database()
        .write(|tx| crate::hidden_file_types::hide_file_type(tx, "rar"))
        .await
        .unwrap();
    let before = version_one(&store).await;
    let valid: serde_json::Value = serde_json::from_slice(&before[HEADER_BYTES..]).unwrap();
    let category = valid["categories"][0].clone();
    let other_name = valid["categories"][1]["name"].as_str().unwrap().to_owned();
    let named = |name: &str| {
        forged(&valid, |json| {
            json["categories"][0]["name"] = serde_json::json!(name);
        })
    };
    let too_many = forged(&valid, |json| {
        json["bookmarks"] = many_books(u32::try_from(MAX_RECORDS).unwrap())
            .map(|book| serde_json::json!({ "book": book.to_string(), "page": 0 }))
            .collect();
    });

    for (case, bytes) in [
        ("not a backup", b"%PDF-1.7 not a backup".to_vec()),
        ("empty", Vec::new()),
    ] {
        assert!(
            matches!(PortableBackup::parse(&bytes), Err(Error::NotABackup)),
            "{case}"
        );
    }
    for (case, bytes) in [
        (
            "dangling label",
            forged(&valid, |json| json["categories"] = serde_json::json!([])),
        ),
        (
            "duplicate ids",
            forged(&valid, |json| {
                json["categories"] = serde_json::json!([category.clone(), category.clone()]);
            }),
        ),
        (
            "over-limit text",
            named(&"a".repeat(limits::MAX_NAME_BYTES + 1)),
        ),
        (
            "position past the furthest page",
            forged(&valid, |json| {
                json["reading"] = serde_json::json!([{
                    "book": many_books(1).next().unwrap().to_string(),
                    "position": 6,
                    "furthest": 5,
                    "read": null,
                }]);
            }),
        ),
        ("untrimmed name", named(" Shelf")),
        ("control character", named("Sh\u{0}elf")),
        ("bidi override", named("Sh\u{202E}elf")),
        (
            "names alike once normalised",
            named(&other_name.to_uppercase()),
        ),
        (
            "file type",
            forged(&valid, |json| {
                json["preferences"]["hidden_file_types"] = serde_json::json!(["R.AR"]);
            }),
        ),
        (
            "id not in canonical form",
            forged(&valid, |json| {
                let id = json["categories"][0]["id"].as_str().unwrap().to_uppercase();
                json["categories"][0]["id"] = serde_json::json!(id);
            }),
        ),
    ] {
        assert!(
            matches!(PortableBackup::parse(&bytes), Err(Error::BackupDamaged)),
            "{case}"
        );
    }
    assert!(matches!(
        PortableBackup::parse(&too_many),
        Err(Error::BackupDamaged)
    ));
    assert_eq!(version_one(&store).await, before);
}

#[tokio::test]
async fn version_one_refuses_any_field_it_does_not_define_and_other_versions_are_refused() {
    let folder = ScratchLibrary::new("portable-format-rule");
    let bytes = version_one(&store_on(&folder)).await;
    let valid: serde_json::Value = serde_json::from_slice(&bytes[HEADER_BYTES..]).unwrap();
    let added_view_field = forged(&valid, |json| {
        json["preferences"]["view"] = serde_json::json!({ "added_later": true });
    });
    let added_top_field = forged(&valid, |json| {
        json["added_later"] = serde_json::json!([]);
    });
    let missing_top_field = forged(&valid, |json| {
        json.as_object_mut().unwrap().remove("tags");
    });
    let missing_optional_key = forged(&valid, |json| {
        json["preferences"].as_object_mut().unwrap().remove("view");
    });
    let wrong_type = forged(&valid, |json| {
        json["preferences"]["hidden_file_types"] = serde_json::json!("rar");
    });

    for refused in [
        added_view_field,
        added_top_field,
        missing_top_field,
        missing_optional_key,
        wrong_type,
    ] {
        assert!(matches!(
            PortableBackup::parse(&refused),
            Err(Error::BackupDamaged)
        ));
    }
    let mut other = bytes.clone();
    other[MAGIC.len()] = 0;
    assert!(matches!(
        PortableBackup::parse(&other),
        Err(Error::BackupDamaged)
    ));
    for version in [3, u8::MAX] {
        other[MAGIC.len()] = version;
        assert!(matches!(
            PortableBackup::parse(&other),
            Err(Error::BackupFromNewerApp { format }) if format == version
        ));
    }
}

#[tokio::test]
async fn restore_keeps_the_destination_folder_links() {
    use crate::catalog::{NewRoot, RootKind, RootLocator, add_root};
    let source = ScratchLibrary::new("portable-links-source");
    let target = ScratchLibrary::new("portable-links-target");
    let restored = store_on(&target);
    restored
        .database()
        .write(|transaction| {
            add_root(
                transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path("/storage/comics".into()),
                    added_at_ms: 1,
                },
            )
            .map(drop)
        })
        .await
        .unwrap();
    let links = || {
        Connection::open(&target.config.path)
            .unwrap()
            .query_row(
                "SELECT group_concat(location) FROM library_root",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap()
    };
    let linked = links();

    let incoming = version_one(&store_on(&source)).await;
    restored
        .restore_backup(PortableBackup::parse(&incoming).unwrap())
        .await
        .unwrap();

    assert_eq!(links(), linked);
}

fn limit_sized(from_book: u32, page: u32) -> model::LibraryData {
    let half = u32::try_from(MAX_RECORDS / 2).unwrap();
    let mut books: Vec<_> = many_books(from_book + half)
        .skip(usize::try_from(from_book).unwrap())
        .collect();
    books.sort_unstable();
    model::LibraryData {
        reading: books
            .iter()
            .map(|&book| model::Reading {
                book,
                position: Some(page),
                furthest: Some(page + 4),
                read: None,
            })
            .collect(),
        bookmarks: books
            .iter()
            .map(|&book| model::Bookmark { book, page })
            .collect(),
        categories: Vec::new(),
        tags: Vec::new(),
        category_members: Vec::new(),
        tag_members: Vec::new(),
        series_edits: Vec::new(),
        preferences: model::Preferences {
            view: None,
            listing: None,
            adult_content: None,
            tabs: Vec::new(),
            hidden_file_types: Vec::new(),
        },
        history: None,
        removed: None,
        folders: Vec::new(),
    }
}

#[tokio::test]
async fn restores_a_backup_at_the_record_limit() {
    let target = ScratchLibrary::new("portable-limit-target");
    let bytes = v1::encode(&limit_sized(0, 3)).unwrap();
    let restored = store_on(&target);

    let backup = PortableBackup::parse(&bytes).unwrap();
    assert_eq!(
        backup.summary().counts.books,
        u32::try_from(MAX_RECORDS / 2).unwrap()
    );
    restored.restore_backup(backup).await.unwrap();

    assert_eq!(version_one(&restored).await, bytes);
}

#[tokio::test]
async fn restores_a_limit_sized_backup_over_a_limit_sized_library() {
    let target = ScratchLibrary::new("portable-limit-over");
    let restored = store_on(&target);
    let first = v1::encode(&limit_sized(0, 3)).unwrap();
    restored
        .restore_backup(PortableBackup::parse(&first).unwrap())
        .await
        .unwrap();
    let second = v1::encode(&limit_sized(u32::try_from(MAX_RECORDS).unwrap(), 5)).unwrap();

    restored
        .restore_backup(PortableBackup::parse(&second).unwrap())
        .await
        .unwrap();

    assert_eq!(version_one(&restored).await, second);
}

#[tokio::test]
async fn the_library_refuses_only_names_and_text_too_long_for_a_backup() {
    use crate::store::SeriesEdits;
    let folder = ScratchLibrary::new("portable-writer-limits");
    let store = store_on(&folder);
    let series = SeriesId::local("Sample Series 01").unwrap();
    let edit = |edits: SeriesEdits| store.write(move |writer| writer.edit_series(series, edits));

    for (refused, expected) in [
        (
            SeriesEdits {
                summary: Some("a".repeat(limits::MAX_SUMMARY_BYTES + 1)),
                ..SeriesEdits::default()
            },
            "text",
        ),
        (
            SeriesEdits {
                tags: Some(
                    (0..=limits::MAX_LISTED_NAMES)
                        .map(|tag| format!("Tag {tag}"))
                        .collect(),
                ),
                ..SeriesEdits::default()
            },
            "text",
        ),
        (
            SeriesEdits {
                title: Some("a".repeat(limits::MAX_NAME_BYTES + 1)),
                ..SeriesEdits::default()
            },
            "name",
        ),
    ] {
        let refusal = edit(refused).await;
        match expected {
            "name" => assert!(matches!(refusal, Err(Error::NameTooLong))),
            _ => assert!(matches!(refusal, Err(Error::TextTooLong))),
        }
    }
    let long_name = "a".repeat(limits::MAX_NAME_BYTES + 1);
    assert!(matches!(
        store
            .write(move |writer| writer.create_category(&long_name).map(drop))
            .await,
        Err(Error::NameTooLong)
    ));
    edit(SeriesEdits {
        summary: Some("a".repeat(limits::MAX_SUMMARY_BYTES)),
        tags: Some(
            (0..limits::MAX_LISTED_NAMES)
                .map(|tag| format!("Tag {tag}"))
                .collect(),
        ),
        ..SeriesEdits::default()
    })
    .await
    .unwrap();

    assert!(PortableBackup::parse(&version_one(&store).await).is_ok());
}

#[tokio::test]
async fn names_from_file_metadata_with_control_characters_are_stored_cleaned() {
    use crate::store::{EditedPerson, SeriesEdits, series_edits};
    let folder = ScratchLibrary::new("portable-control-names");
    let store = store_on(&folder);
    let series = SeriesId::local("Sample Series 01").unwrap();

    store
        .write(move |writer| {
            writer.create_category("Shelf\u{85}")?;
            writer.edit_series(
                series,
                SeriesEdits {
                    title: Some("Sample\u{202E} Title".into()),
                    people: Some(vec![EditedPerson {
                        name: "O\u{92}Brien".into(),
                        roles: Vec::new(),
                    }]),
                    tags: Some(vec!["Genre\u{85}".into()]),
                    ..SeriesEdits::default()
                },
            )
        })
        .await
        .unwrap();

    let connection = Connection::open(&folder.config.path).unwrap();
    let stored = series_edits(&connection, series).unwrap();
    assert_eq!(stored.title.as_deref(), Some("Sample Title"));
    assert_eq!(stored.people.unwrap()[0].name, "OBrien");
    assert_eq!(stored.tags.unwrap(), ["Genre"]);
    let category: String = connection
        .query_row("SELECT name FROM category", [], |row| row.get(0))
        .unwrap();
    assert_eq!(category, "Shelf");
}

#[tokio::test]
async fn a_library_an_older_build_stored_with_control_characters_exports_and_restores() {
    use omnileaf_sync_proto::{CategoryId, TagId};

    use crate::store::{EditedPerson, SeriesEdits};
    let source = ScratchLibrary::new("portable-older-names-source");
    let target = ScratchLibrary::new("portable-older-names-target");
    let original = store_on(&source);
    let series = SeriesId::local("Sample Series 01").unwrap();
    let category: CategoryId = "3c12626d-0429-8053-ae50-5dcc5b12dd0b".parse().unwrap();
    let tag: TagId = "5d703a3e-169a-8559-8f96-879f31f3e22c".parse().unwrap();
    let mut raw = limit_sized(0, 1);
    raw.reading.clear();
    raw.bookmarks.clear();
    raw.categories = vec![model::Category {
        id: category,
        name: "Shelf\u{85}".into(),
        order: 1000,
    }];
    raw.tags = vec![model::Tag {
        id: tag,
        name: "Tag\u{92}s".into(),
    }];
    raw.series_edits = vec![model::SeriesEdit {
        series,
        edits: SeriesEdits {
            people: Some(vec![EditedPerson {
                name: "O\u{92}Brien".into(),
                roles: Vec::new(),
            }]),
            ..SeriesEdits::default()
        },
    }];
    original
        .database()
        .write_then(
            move |transaction| {
                restore::write_registers(transaction, &raw, 1)?;
                projector::rebuild(transaction)
            },
            |_| {},
        )
        .await
        .unwrap();

    let bytes = version_one(&original).await;
    let restored = store_on(&target);
    restored
        .restore_backup(PortableBackup::parse(&bytes).unwrap())
        .await
        .unwrap();

    let connection = Connection::open(&target.config.path).unwrap();
    let names: Vec<String> = connection
        .prepare("SELECT name FROM category UNION ALL SELECT name FROM label_tag")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(names, ["Shelf", "Tags"]);
    assert_eq!(
        crate::store::series_edits(&connection, series)
            .unwrap()
            .people
            .unwrap()[0]
            .name,
        "OBrien"
    );
}
