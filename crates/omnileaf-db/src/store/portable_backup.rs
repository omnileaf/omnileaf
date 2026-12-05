mod preferences;

use std::{
    collections::{BTreeMap, BTreeSet},
    io::{self, Write},
};

use omnileaf_sync_proto::{
    BookId, BookmarkId, CategoryId, MergeClass, ProfileId, Register, SeriesId, TagId, Value,
};
use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};

use crate::{
    Error,
    store::{
        BookmarkKey, Changed, Key, LabelKey, LatestKey, MaximumKey, Store, announce,
        key::read_inheritance_address,
        local::{LocalReplica, current_profile},
        projector, register,
        writer::book_halves,
    },
};

use preferences::Preferences;

pub const MAX_LIBRARY_BACKUP_BYTES: usize = 32 * 1024 * 1024;
const MAGIC: &[u8] = b"OMNILEAF-BACKUP\0";
const VERSION: u8 = 1;
const HEADER_BYTES: usize = MAGIC.len() + 1 + blake3::OUT_LEN;
const MAX_RECORDS: usize = 200_000;
const MAX_TEXT_BYTES: usize = 256 * 1024;

type Id = [u8; 16];

pub struct PortableBackup(Snapshot);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BackupCounts {
    pub books: u32,
    pub series: u32,
    pub bookmarks: u32,
    pub categories: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Snapshot {
    reading: Vec<Reading>,
    bookmarks: Vec<(Id, u32)>,
    categories: Vec<(Id, String, u64)>,
    tags: Vec<(Id, String)>,
    category_members: Vec<(Id, Id)>,
    tag_members: Vec<(Id, Id)>,
    edits: Vec<EditField>,
    preferences: Preferences,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reading {
    book: Id,
    position: Option<u32>,
    furthest: Option<u32>,
    read: Option<bool>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct EditField {
    series: Id,
    field: Edit,
    value: EditValue,
}

#[derive(Clone, Copy, Ord, PartialOrd, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Edit {
    Title,
    Summary,
    People,
    Tags,
    Adult,
}

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum EditValue {
    Text(String),
    Flag(bool),
}

impl PortableBackup {
    pub fn parse(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() > MAX_LIBRARY_BACKUP_BYTES {
            return Err(Error::PortableBackupTooLarge);
        }
        let (version, contents) = bytes
            .strip_prefix(MAGIC)
            .and_then(<[u8]>::split_first)
            .ok_or(Error::InvalidPortableBackup)?;
        if *version != VERSION {
            return Err(Error::PortableBackupVersion { version: *version });
        }
        let (checksum, json) = contents
            .split_first_chunk::<{ blake3::OUT_LEN }>()
            .ok_or(Error::InvalidPortableBackup)?;
        if blake3::hash(json).as_bytes() != checksum {
            return Err(Error::InvalidPortableBackup);
        }
        let snapshot: Snapshot =
            serde_json::from_slice(json).map_err(|_| Error::InvalidPortableBackup)?;
        snapshot.validate()?;
        Ok(Self(snapshot))
    }

    #[must_use]
    pub fn counts(&self) -> BackupCounts {
        let snapshot = &self.0;
        let books: BTreeSet<_> = snapshot
            .reading
            .iter()
            .map(|row| row.book)
            .chain(snapshot.bookmarks.iter().map(|&(book, _)| book))
            .collect();
        let series: BTreeSet<_> = snapshot
            .category_members
            .iter()
            .chain(&snapshot.tag_members)
            .map(|&(series, _)| series)
            .chain(snapshot.edits.iter().map(|edit| edit.series))
            .collect();
        BackupCounts {
            books: count(books.len()),
            series: count(series.len()),
            bookmarks: count(snapshot.bookmarks.len()),
            categories: count(snapshot.categories.len()),
        }
    }
}

fn count(len: usize) -> u32 {
    u32::try_from(len).unwrap_or(u32::MAX)
}

impl Store {
    pub async fn export_backup(&self) -> Result<Vec<u8>, Error> {
        self.database()
            .read(|connection| {
                let transaction = connection.unchecked_transaction()?;
                require_default_profile(&transaction)?;
                Snapshot::read(&transaction)?.encode()
            })
            .await
    }

    pub async fn restore_backup(&self, backup: PortableBackup) -> Result<(), Error> {
        let now = self.clock().now_unix_ms();
        let subscribers = self.subscribers.clone();
        self.database()
            .write_then(
                move |transaction| {
                    require_default_profile(transaction)?;
                    let before = projector::shown_keys(transaction)?;
                    let snapshot = backup.0;
                    clear_portable_registers(transaction)?;
                    restore_registers(transaction, &snapshot, now)?;
                    let mut changed = projector::rebuild(transaction)?;
                    snapshot.preferences.replace(transaction)?;
                    if let Changed::Registers { keys, .. } = &mut changed {
                        keys.extend(before);
                    }
                    Ok(changed)
                },
                move |changed| announce(&subscribers, changed),
            )
            .await?;
        Ok(())
    }
}

fn require_default_profile(connection: &Connection) -> Result<(), Error> {
    if current_profile(connection)? != ProfileId::default_profile() {
        return Err(Error::PortableBackupProfile);
    }
    Ok(())
}

impl Snapshot {
    fn read(connection: &Connection) -> Result<Self, Error> {
        check_export_text_size(connection)?;
        let reading = rows(
            connection,
            "SELECT book_id, position_page, furthest_page, is_read
            FROM book_state WHERE coalesce(position_page, furthest_page, is_read) IS NOT NULL
            ORDER BY book_id",
            |row| {
                Ok(Reading {
                    book: row.get(0)?,
                    position: row.get(1)?,
                    furthest: row.get(2)?,
                    read: row.get(3)?,
                })
            },
        )?;
        let bookmarks = rows(
            connection,
            "SELECT book_id, page FROM book_bookmark
            ORDER BY book_id, page",
            pair,
        )?;
        let categories = rows(
            connection,
            "SELECT category_id, name, position FROM category
            ORDER BY category_id",
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        let tags = rows(
            connection,
            "SELECT tag_id, name FROM label_tag ORDER BY tag_id",
            pair,
        )?;
        let category_members = rows(
            connection,
            "SELECT series_id, membership.category_id
            FROM series_category AS membership JOIN category USING (category_id)
            ORDER BY series_id, membership.category_id",
            pair,
        )?;
        let tag_members = rows(
            connection,
            "SELECT series_id, membership.tag_id
            FROM series_label_tag AS membership JOIN label_tag USING (tag_id)
            ORDER BY series_id, membership.tag_id",
            pair,
        )?;
        Ok(Self {
            reading,
            bookmarks,
            categories,
            tags,
            category_members,
            tag_members,
            edits: read_edits(connection)?,
            preferences: Preferences::read(connection)?,
        })
    }

    fn encode(self) -> Result<Vec<u8>, Error> {
        self.validate()?;
        let mut payload = LimitedPayload(Vec::new());
        serde_json::to_writer(&mut payload, &self).map_err(|error| {
            if error.io_error_kind() == Some(io::ErrorKind::FileTooLarge) {
                Error::PortableBackupTooLarge
            } else {
                Error::InvalidPortableBackup
            }
        })?;
        let json = payload.0;
        Ok([MAGIC, &[VERSION], blake3::hash(&json).as_bytes(), &json].concat())
    }

    fn validate(&self) -> Result<(), Error> {
        let records = self.reading.len()
            + self.bookmarks.len()
            + self.categories.len()
            + self.tags.len()
            + self.category_members.len()
            + self.tag_members.len()
            + self.edits.len();
        if records > MAX_RECORDS {
            return Err(Error::PortableBackupTooLarge);
        }
        let categories = unique(self.categories.iter().map(|row| row.0))?;
        let tags = unique(self.tags.iter().map(|row| row.0))?;
        unique(self.reading.iter().map(|row| row.book))?;
        unique(self.bookmarks.iter().copied())?;
        unique(self.category_members.iter().copied())?;
        unique(self.tag_members.iter().copied())?;
        unique(self.edits.iter().map(|row| (row.series, row.field)))?;
        if self.categories.iter().any(|row| !valid_name(&row.1))
            || self.tags.iter().any(|row| !valid_name(&row.1))
            || self
                .category_members
                .iter()
                .any(|(_, label)| !categories.contains(label))
            || self
                .tag_members
                .iter()
                .any(|(_, label)| !tags.contains(label))
            || self
                .reading
                .iter()
                .any(|row| row.position.is_none() && row.furthest.is_none() && row.read.is_none())
        {
            return Err(Error::InvalidPortableBackup);
        }
        for id in self
            .reading
            .iter()
            .map(|row| &row.book)
            .chain(self.bookmarks.iter().map(|row| &row.0))
        {
            read_id::<BookId>(id)?;
        }
        for (id, _, order) in &self.categories {
            read_id::<CategoryId>(id)?;
            i64::try_from(*order).map_err(|_| Error::InvalidPortableBackup)?;
        }
        for id in tags {
            read_id::<TagId>(&id)?;
        }
        for (id, _) in self.category_members.iter().chain(&self.tag_members) {
            read_id::<SeriesId>(id)?;
        }
        for edit in &self.edits {
            read_id::<SeriesId>(&edit.series)?;
            edit.validate()?;
        }
        self.preferences.validate(&categories)
    }
}

struct LimitedPayload(Vec<u8>);

impl Write for LimitedPayload {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_LIBRARY_BACKUP_BYTES - HEADER_BYTES - self.0.len() {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        self.0.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn check_export_text_size(connection: &Connection) -> Result<(), Error> {
    let bytes: u64 = connection.query_row(
        "SELECT coalesce((SELECT sum(length(CAST(name AS BLOB))) FROM category), 0)
             + coalesce((SELECT sum(length(CAST(name AS BLOB))) FROM label_tag), 0)
             + coalesce((SELECT sum(length(CAST(tab AS BLOB))) FROM library_tab), 0)
             + coalesce((SELECT sum(length(CAST(file_type AS BLOB))) FROM hidden_file_type), 0)
             + coalesce((SELECT sum(length(value)) FROM sync_register
                WHERE profile = ?1 AND entity = 'series' AND field GLOB 'meta.*'), 0)",
        [ProfileId::shared().as_bytes()],
        |row| row.get(0),
    )?;
    if usize::try_from(bytes).map_or(true, |bytes| bytes > MAX_LIBRARY_BACKUP_BYTES) {
        return Err(Error::PortableBackupTooLarge);
    }
    Ok(())
}

fn unique<T: Ord>(values: impl Iterator<Item = T>) -> Result<BTreeSet<T>, Error> {
    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(Error::InvalidPortableBackup);
        }
    }
    Ok(seen)
}

fn read_id<'a, T: TryFrom<&'a [u8]>>(id: &'a Id) -> Result<T, Error> {
    T::try_from(id.as_slice()).map_err(|_| Error::InvalidPortableBackup)
}

fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= MAX_TEXT_BYTES
}

fn rows<T>(
    connection: &Connection,
    sql: &str,
    read: impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>, Error> {
    let mut statement = connection.prepare(sql)?;
    let entries = statement.query_map([], read)?;
    let mut result = Vec::new();
    for entry in entries {
        if result.len() == MAX_RECORDS {
            return Err(Error::PortableBackupTooLarge);
        }
        result.push(entry?);
    }
    Ok(result)
}

fn pair<A: rusqlite::types::FromSql, B: rusqlite::types::FromSql>(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<(A, B)> {
    Ok((row.get(0)?, row.get(1)?))
}

fn read_edits(connection: &Connection) -> Result<Vec<EditField>, Error> {
    let mut statement = connection.prepare(
        "SELECT id, field, value FROM sync_register
        WHERE profile = ?1 AND entity = 'series' AND field GLOB 'meta.*'
        ORDER BY id, field",
    )?;
    let mut records = statement.query([ProfileId::shared().as_bytes()])?;
    let mut edits = Vec::new();
    while let Some(row) = records.next()? {
        let Some(field) = Edit::from_field(
            row.get_ref(1)?
                .as_str()
                .map_err(|_| Error::InvalidPortableBackup)?,
        ) else {
            continue;
        };
        let data: Vec<u8> = row.get(2)?;
        let value = match Value::from_cbor(&data).map_err(|_| Error::InvalidPortableBackup)? {
            Value::Text(text) => EditValue::Text(text),
            Value::Bool(true) => EditValue::Flag(true),
            Value::Null | Value::Bool(false) => continue,
            Value::Unsigned(_) => return Err(Error::InvalidPortableBackup),
        };
        if edits.len() == MAX_RECORDS {
            return Err(Error::PortableBackupTooLarge);
        }
        edits.push(EditField {
            series: row.get(0)?,
            field,
            value,
        });
    }
    Ok(edits)
}

impl Edit {
    fn from_field(field: &str) -> Option<Self> {
        Some(match field {
            "meta.title" => Self::Title,
            "meta.summary" => Self::Summary,
            "meta.people" => Self::People,
            "meta.tags" => Self::Tags,
            "meta.adult" => Self::Adult,
            _ => return None,
        })
    }

    const fn key(self, series: SeriesId) -> crate::store::SeriesEditKey {
        use crate::store::SeriesEditKey;
        match self {
            Self::Title => SeriesEditKey::Title(series),
            Self::Summary => SeriesEditKey::Summary(series),
            Self::People => SeriesEditKey::People(series),
            Self::Tags => SeriesEditKey::Tags(series),
            Self::Adult => SeriesEditKey::Adult(series),
        }
    }
}

impl EditField {
    fn validate(&self) -> Result<(), Error> {
        let valid = match (&self.field, &self.value) {
            (Edit::Adult, EditValue::Flag(true)) => true,
            (Edit::Title, EditValue::Text(text)) => valid_name(text),
            (Edit::Summary, EditValue::Text(text)) => text.len() <= MAX_TEXT_BYTES,
            (Edit::People | Edit::Tags, EditValue::Text(text)) => {
                text.len() <= MAX_TEXT_BYTES && text.lines().take(1025).count() <= 1024
            }
            _ => false,
        };
        if valid {
            Ok(())
        } else {
            Err(Error::InvalidPortableBackup)
        }
    }
}

fn clear_portable_registers(connection: &Connection) -> Result<(), Error> {
    let profile = ProfileId::default_profile();
    let mut statement = connection.prepare(
        "SELECT profile, entity, id, field FROM sync_register
        WHERE profile IN (?1, ?2)",
    )?;
    let mut records = statement.query([profile.as_bytes(), ProfileId::shared().as_bytes()])?;
    let mut remove = Vec::new();
    while let Some(row) = records.next()? {
        let scope: Id = row.get(0)?;
        let entity: String = row.get(1)?;
        let id: Id = row.get(2)?;
        let field: String = row.get(3)?;
        if &scope == profile.as_bytes() && entity == "book" && field == "read.inherited" {
            remove.push(read_inheritance_address(profile, read_id::<BookId>(&id)?));
        } else if let Ok(Some(key)) = Key::stored(&entity, &id, &field)
            && !matches!(key, Key::Removal(_))
        {
            let address = key.address(profile);
            if address.profile.as_bytes() == &scope {
                remove.push(address);
            }
        }
    }
    for address in remove {
        register::remove(connection, &address)?;
    }
    Ok(())
}

fn restore_registers(
    transaction: &Transaction<'_>,
    snapshot: &Snapshot,
    now: u64,
) -> Result<(), Error> {
    let mut local = LocalReplica::read(transaction)?;
    let mut set = |key: Key, class: MergeClass, value: Value| {
        let address = key.address(local.profile());
        let saved = Register {
            class,
            stamp: local.stamp(now)?,
            value: value.to_cbor(),
        };
        register::upsert(transaction, &address, &saved, local.next_seq())?;
        local.advance_seq_saturating();
        Ok::<_, Error>(())
    };
    restore_reading(transaction, snapshot, &mut set)?;
    let mut set = |key: Key, value: Value| set(key, MergeClass::LastWriterWins, value);
    for &(id, ref name, order) in &snapshot.categories {
        let category = read_id::<CategoryId>(&id)?;
        set(
            LabelKey::CategoryName(category).into(),
            Value::Text(name.clone()),
        )?;
        set(
            LabelKey::CategoryOrder(category).into(),
            Value::Unsigned(order.into()),
        )?;
    }
    for &(id, ref name) in &snapshot.tags {
        set(
            LabelKey::TagName(read_id::<TagId>(&id)?).into(),
            Value::Text(name.clone()),
        )?;
    }
    for &(series, category) in &snapshot.category_members {
        set(
            LabelKey::SeriesCategory {
                series: read_id::<SeriesId>(&series)?,
                category: read_id::<CategoryId>(&category)?,
            }
            .into(),
            Value::Bool(true),
        )?;
    }
    for &(series, tag) in &snapshot.tag_members {
        set(
            LabelKey::SeriesTag {
                series: read_id::<SeriesId>(&series)?,
                tag: read_id::<TagId>(&tag)?,
            }
            .into(),
            Value::Bool(true),
        )?;
    }
    for edit in &snapshot.edits {
        let value = match &edit.value {
            EditValue::Text(text) => Value::Text(text.clone()),
            EditValue::Flag(flag) => Value::Bool(*flag),
        };
        set(
            edit.field.key(read_id::<SeriesId>(&edit.series)?).into(),
            value,
        )?;
    }
    local.save(transaction)
}

fn restore_reading(
    transaction: &Transaction<'_>,
    snapshot: &Snapshot,
    set: &mut impl FnMut(Key, MergeClass, Value) -> Result<(), Error>,
) -> Result<(), Error> {
    let latest = MergeClass::LastWriterWins;
    let mut shared_read = transaction.prepare(
        "SELECT id FROM sync_register
        WHERE profile = ?1 AND entity = 'book' AND field = 'read'",
    )?;
    let mut marks: BTreeMap<Id, Option<bool>> = shared_read
        .query_map([ProfileId::shared().as_bytes()], |row| {
            Ok((row.get(0)?, None))
        })?
        .collect::<Result<_, _>>()?;
    for reading in &snapshot.reading {
        let book = read_id::<BookId>(&reading.book)?;
        if let Some(page) = reading.position {
            set(
                LatestKey::BookPosition(book).into(),
                latest,
                Value::Unsigned(page.into()),
            )?;
        }
        if let Some(page) = reading.furthest {
            set(
                MaximumKey::BookFurthest(book).into(),
                MergeClass::Maximum { rank: page },
                Value::Unsigned(page.into()),
            )?;
        }
        if reading.read.is_some() {
            marks.insert(reading.book, reading.read);
        }
    }
    for (book, mark) in marks {
        let key = LatestKey::BookRead(read_id::<BookId>(&book)?).into();
        set(key, latest, mark.map_or(Value::Null, Value::Bool))?;
    }
    for &(book, page) in &snapshot.bookmarks {
        let book = read_id::<BookId>(&book)?;
        let bookmark = BookmarkId::of(book, page);
        let (high, low) = book_halves(book);
        for (key, value) in [
            (BookmarkKey::BookHigh(bookmark), Value::Unsigned(high)),
            (BookmarkKey::BookLow(bookmark), Value::Unsigned(low)),
            (BookmarkKey::Page(bookmark), Value::Unsigned(page.into())),
            (BookmarkKey::Deleted(bookmark), Value::Bool(false)),
        ] {
            set(key.into(), latest, value)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Database, scratch::ScratchLibrary, store::Clock};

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
                    row.get::<_, Id>(0)
                })
                .unwrap()
        };
        let destination_node = node();
        let bytes = original.export_backup().await.unwrap();
        let preview = PortableBackup::parse(&bytes).unwrap();
        assert_eq!(
            preview.counts(),
            BackupCounts {
                books: 1,
                series: 1,
                bookmarks: 1,
                categories: 1
            }
        );

        restored.restore_backup(preview).await.unwrap();

        assert_eq!(restored.export_backup().await.unwrap(), bytes);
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
        let before = restored.export_backup().await.unwrap();
        let incoming = original.export_backup().await.unwrap();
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
        assert_eq!(restored.export_backup().await.unwrap(), before);

        connection
            .execute_batch("DROP TRIGGER refuse_import")
            .unwrap();
        restored
            .restore_backup(PortableBackup::parse(&incoming).unwrap())
            .await
            .unwrap();
        assert_eq!(restored.export_backup().await.unwrap(), incoming);
    }

    #[tokio::test]
    async fn confines_personal_restore_to_the_default_profile() {
        let folder = ScratchLibrary::new("portable-profile");
        let store = store_on(&folder);
        let bytes = store.export_backup().await.unwrap();
        let another: ProfileId = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d".parse().unwrap();
        store.switch_profile(another).await.unwrap();
        store
            .write(|writer| writer.set_position(book(12), 4))
            .await
            .unwrap();

        assert!(matches!(
            store.export_backup().await,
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
        (0..count).map(|crc32| {
            BookId::local(&Fingerprint::pmf1([ImageEntry { crc32, size: 1 }]).unwrap())
        })
    }

    #[tokio::test]
    async fn refuses_files_that_are_not_backups_or_hold_invalid_records() {
        let folder = ScratchLibrary::new("portable-invalid-records");
        let store = store_on(&folder);
        store
            .write(|writer| {
                let category = writer.create_category("Shelf")?;
                writer.set_category_members(category, &[SeriesId::local("Series").unwrap()], true)
            })
            .await
            .unwrap();
        let before = store.export_backup().await.unwrap();
        let valid: serde_json::Value = serde_json::from_slice(&before[HEADER_BYTES..]).unwrap();
        let mut dangling = valid.clone();
        dangling["categories"] = serde_json::json!([]);
        let mut duplicated = valid.clone();
        let category = valid["categories"][0].clone();
        duplicated["categories"] = serde_json::json!([category.clone(), category]);
        let mut long_name = valid.clone();
        long_name["categories"][0][1] = serde_json::json!("a".repeat(MAX_TEXT_BYTES + 1));
        let mut too_many = valid.clone();
        too_many["bookmarks"] = many_books(u32::try_from(MAX_RECORDS).unwrap())
            .map(|book| serde_json::json!([book.as_bytes(), 0]))
            .collect();

        for (case, bytes) in [
            ("not a backup", b"%PDF-1.7 not a backup".to_vec()),
            ("empty", Vec::new()),
            ("dangling label", forge(&dangling)),
            ("duplicate ids", forge(&duplicated)),
            ("over-limit text", forge(&long_name)),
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
            PortableBackup::parse(&forge(&too_many)),
            Err(Error::PortableBackupTooLarge)
        ));
        assert_eq!(store.export_backup().await.unwrap(), before);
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

        let incoming = store_on(&source).export_backup().await.unwrap();
        restored
            .restore_backup(PortableBackup::parse(&incoming).unwrap())
            .await
            .unwrap();

        assert_eq!(links(), linked);
    }

    #[tokio::test]
    async fn restores_a_backup_at_the_record_limit() {
        let source = ScratchLibrary::new("portable-limit-source");
        let target = ScratchLibrary::new("portable-limit-target");
        let PortableBackup(mut snapshot) =
            PortableBackup::parse(&store_on(&source).export_backup().await.unwrap()).unwrap();
        let half = u32::try_from(MAX_RECORDS / 2).unwrap();
        let mut books: Vec<_> = many_books(half).collect();
        books.sort_unstable_by_key(|book| *book.as_bytes());
        snapshot.reading = books
            .iter()
            .map(|book| Reading {
                book: *book.as_bytes(),
                position: Some(3),
                furthest: Some(7),
                read: None,
            })
            .collect();
        snapshot.bookmarks = books.iter().map(|book| (*book.as_bytes(), 2)).collect();
        let bytes = snapshot.encode().unwrap();
        let restored = store_on(&target);

        let backup = PortableBackup::parse(&bytes).unwrap();
        assert_eq!(backup.counts().books, half);
        restored.restore_backup(backup).await.unwrap();

        assert_eq!(restored.export_backup().await.unwrap(), bytes);
    }
}
