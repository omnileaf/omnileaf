use omnileaf_sync_proto::{BookId, SeriesId};

use super::{
    framing::{HEADER_BYTES, MAGIC},
    model::MAX_RECORDS,
    v1::VERSION,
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

    let bytes = store.export_backup().await.unwrap();

    assert!(PortableBackup::parse(&bytes).is_ok());
}

fn store_on(folder: &ScratchLibrary) -> Store {
    Store::new(Database::open(&folder.config).unwrap(), TestClock)
}

#[tokio::test]
async fn rejects_future_truncated_corrupt_and_oversized_backups() {
    let folder = ScratchLibrary::new("portable-corrupt");
    let mut bytes = store_on(&folder).export_backup().await.unwrap();

    assert!(matches!(
        PortableBackup::parse(&bytes[..bytes.len() - 1]),
        Err(Error::InvalidPortableBackup)
    ));
    bytes[MAGIC.len()] += 1;
    assert!(matches!(
        PortableBackup::parse(&bytes),
        Err(Error::PortableBackupVersion { version: 2 })
    ));
    bytes[MAGIC.len()] = VERSION;
    let last_byte = bytes.last_mut().unwrap();
    *last_byte ^= 1;
    assert!(matches!(
        PortableBackup::parse(&bytes),
        Err(Error::InvalidPortableBackup)
    ));
    assert!(matches!(
        PortableBackup::parse(&vec![0; MAX_LIBRARY_BACKUP_BYTES + 1]),
        Err(Error::PortableBackupTooLarge)
    ));
}

#[tokio::test]
async fn checksum_valid_documents_with_unknown_fields_or_wrong_ids_are_rejected() {
    let folder = ScratchLibrary::new("portable-invalid");
    let store = store_on(&folder);
    let bytes = store.export_backup().await.unwrap();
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
        Err(Error::InvalidPortableBackup)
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
        Err(Error::InvalidPortableBackup)
    ));
    assert_eq!(store.export_backup().await.unwrap(), bytes);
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
    let before = store.export_backup().await.unwrap();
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
            matches!(
                PortableBackup::parse(&bytes),
                Err(Error::InvalidPortableBackup)
            ),
            "{case}"
        );
    }
    assert!(matches!(
        PortableBackup::parse(&too_many),
        Err(Error::PortableBackupTooLarge)
    ));
    assert_eq!(store.export_backup().await.unwrap(), before);
}

#[tokio::test]
async fn version_one_refuses_any_field_it_does_not_define_and_other_versions_are_refused() {
    let folder = ScratchLibrary::new("portable-format-rule");
    let bytes = store_on(&folder).export_backup().await.unwrap();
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
            Err(Error::InvalidPortableBackup)
        ));
    }
    for version in [0, VERSION + 1, u8::MAX] {
        let mut other = bytes.clone();
        other[MAGIC.len()] = version;
        assert!(matches!(
            PortableBackup::parse(&other),
            Err(Error::PortableBackupVersion { version: refused }) if refused == version
        ));
    }
}
