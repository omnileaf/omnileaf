use std::{
    cell::Cell,
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::mpsc::{self, Receiver},
};

use omnileaf_sync_proto::{
    Fingerprint, ImageEntry, MergeClass, NodeId, PictureName, ProfileId, Register, SeriesId, Value,
};
use rusqlite::{
    Connection, OptionalExtension, Transaction,
    trace::{TraceEvent, TraceEventCodes},
};

use crate::{
    Config, Database,
    catalog::{
        BookDetails, BookFile, BookIdentities, MovesSoFar, NamedSeries, NewRoot, NewSeries,
        RescanBatch, RootId, RootKind, RootLocator, ScannedBook, SeriesFolder, SeriesMoves,
        SeriesNaming, Sourced, ValueSource, add_root, every_root, personal_labels_of_series,
        record_identified_books, record_rescanned_books, remove_book_files,
        remove_books_without_files, remove_root,
    },
    connection::open_writer,
    scratch::ScratchLibrary,
    store::{
        Clock, CoverOrigin, CoverPicture, EditedPerson, Key, SeriesEditKey, SeriesEdits, Writer,
        follow_books,
        local::{self, LocalReplica},
        portable_backup::{PortableBackup, restore_on},
        projector,
        register::{self, StoredRegister},
        series_cover::stored_picture_name,
        series_edits,
        session::SessionInsertion,
        with_writer,
    },
};

pub(super) const FOLDER: &str = "Sample Series 01";
pub(super) const ANOTHER_FOLDER: &str = "Sample Series 02";
pub(super) const NAMED: &str = "Sample Series 07";
pub(super) const GIVEN: &str = "Sample Series Renamed";
pub(super) const ANOTHER_PROFILE: &str = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d";
const LINKED: &str = "/media/Comics";
const ANOTHER_LINKED: &str = "/media/Copies/Comics";
const LINKED_NAME: &str = "Comics";
const SUMMARY: &str = "A summary written by hand.";
pub(super) const COVER: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/sample-cover-1.jpg"
));
const SHELF: &str = "Sample Shelf";
pub(super) const TAG: &str = "my tag";
const STARTED_AT_MS: u64 = 1_790_000_000_000;
const STEP_MS: u64 = 1_000;
const BOOKS_IN_A_FOLDER: usize = 2;

/// Whether the files of a folder name a series, as they do once a tagger went over them.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Naming {
    Plain,
    FirstPlain,
    Named,
    /// Naming a series kept apart from the one of that name, as in a linked folder chosen again elsewhere.
    NamedInAReplacedRoot,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Shown {
    pub(super) title: Option<String>,
    pub(super) summary: Option<String>,
    pub(super) people: Option<Vec<EditedPerson>>,
    pub(super) metadata_tags: Option<Vec<String>>,
    pub(super) is_marked: bool,
    pub(super) categories: Vec<String>,
    pub(super) tags: Vec<String>,
    pub(super) cover: Option<PictureName>,
}

/// The library of several devices that know the same books and edits, before any file was tagged.
pub(super) struct Base {
    scratch: ScratchLibrary,
    devices: usize,
    relay: Relay,
}

pub(super) struct Device<'c> {
    pub(super) transaction: Transaction<'c>,
    now_ms: Cell<u64>,
}

/// What a server relays: every change it accepted, merged, and the last number it saw from each device.
#[derive(Clone, Default)]
pub(super) struct Relay {
    registers: BTreeMap<(ProfileId, Key), (Register, u64)>,
    seen: BTreeMap<NodeId, u64>,
}

struct At(u64);

impl Clock for At {
    fn now_unix_ms(&self) -> u64 {
        self.0
    }
}

pub(super) fn folder_series(folder: &str) -> SeriesId {
    SeriesId::folder(LINKED_NAME, &[folder]).unwrap()
}

pub(super) fn named_series() -> SeriesId {
    named(0).id()
}

pub(super) fn named_series_of_a_replaced_root() -> SeriesId {
    folder_series("Sample Series 07 Replaced")
}

fn named(at_ms: i64) -> NamedSeries {
    NamedSeries::new("comic_info", NAMED, at_ms).unwrap()
}

impl Shown {
    pub(super) fn everything() -> Self {
        Self {
            title: Some(GIVEN.to_owned()),
            summary: Some(SUMMARY.to_owned()),
            people: Some(author()),
            metadata_tags: Some(vec!["storms".to_owned()]),
            is_marked: true,
            categories: vec![SHELF.to_owned()],
            tags: vec![TAG.to_owned()],
            cover: Some(PictureName::of(COVER)),
        }
    }
}

fn author() -> Vec<EditedPerson> {
    vec![EditedPerson {
        roles: Vec::new(),
        name: "Sample Author".to_owned(),
    }]
}

impl Base {
    pub(super) fn new(name: &str, devices: usize) -> Self {
        let mut base = Self::unedited(name, devices);
        let connections = base.open_originals();
        for (number, connection) in connections.iter().enumerate() {
            let device = Device::new(connection, number);
            if number == 0 {
                device.edit_everything(folder_series(FOLDER));
                device.push(&mut base.relay);
            }
            device.pull(&base.relay);
            device.transaction.commit().unwrap();
        }
        base
    }

    pub(super) fn unedited(name: &str, devices: usize) -> Self {
        let base = Self {
            scratch: ScratchLibrary::new(name),
            devices,
            relay: Relay::default(),
        };
        for number in 0..devices {
            drop(Database::open(&base.config(number)).unwrap());
        }
        for (number, connection) in base.open_originals().iter().enumerate() {
            let device = Device::new(connection, number);
            device.link();
            device.rescan(&[FOLDER], Naming::Plain);
            device.transaction.commit().unwrap();
        }
        base
    }

    /// The server as the base left it, which knows what the devices sent each other until then.
    pub(super) fn relay(&self) -> Relay {
        self.relay.clone()
    }

    /// Copies of every device's library as the base left it, each still the same device.
    pub(super) fn open(&self, copy: &str) -> Vec<Connection> {
        self.open_originals()
            .iter()
            .enumerate()
            .map(|(number, original)| {
                let mut config = self.config(number);
                config.path = self.folder().join(format!("{copy}-{number}.sqlite"));
                original
                    .execute("VACUUM INTO ?1", [config.path.to_str().unwrap()])
                    .unwrap();
                open_writer(&config).unwrap()
            })
            .collect()
    }

    pub(super) fn open_originals(&self) -> Vec<Connection> {
        (0..self.devices)
            .map(|number| open_writer(&self.config(number)).unwrap())
            .collect()
    }

    fn config(&self, number: usize) -> Config {
        let folder = self.folder().join(format!("device-{number}"));
        fs::create_dir_all(&folder).unwrap();
        Config {
            path: folder.join("library.sqlite"),
            backup_dir: folder.join("backups"),
            mmap_size_bytes: 0,
        }
    }

    fn folder(&self) -> &Path {
        self.scratch.config.path.parent().unwrap()
    }
}

impl<'c> Device<'c> {
    /// Every device takes its turn a little later than the one before, and starts its clock anew with each.
    pub(super) fn all<const N: usize>(connections: &'c [Connection]) -> [Self; N] {
        assert_eq!(connections.len(), N);
        std::array::from_fn(|number| Self::new(&connections[number], number))
    }

    fn new(connection: &'c Connection, number: usize) -> Self {
        Self {
            transaction: connection.unchecked_transaction().unwrap(),
            now_ms: Cell::new(STARTED_AT_MS + u64::try_from(number).unwrap()),
        }
    }

    pub(super) fn set_time(&self, steps: usize) {
        self.now_ms
            .set(STARTED_AT_MS + STEP_MS * (100 + u64::try_from(steps).unwrap()));
    }

    fn tick(&self) -> At {
        self.now_ms.set(self.now_ms.get() + STEP_MS);
        At(self.now_ms.get())
    }

    fn write(&self, job: impl FnOnce(&mut Writer<'_>)) {
        with_writer(&self.transaction, &self.tick(), |writer| {
            job(writer);
            Ok(())
        })
        .unwrap();
    }

    pub(super) fn link(&self) {
        self.link_at(LINKED);
    }

    /// Links a second folder of the same name, whose series are those of the first.
    pub(super) fn link_another(&self) {
        self.link_at(ANOTHER_LINKED);
    }

    fn link_at(&self, path: &str) {
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from(path)),
            added_at_ms: 0,
        };
        add_root(&self.transaction, &root).unwrap();
    }

    pub(super) fn unlink(&self) {
        remove_root(&self.transaction, self.root(LINKED)).unwrap();
    }

    fn root(&self, path: &str) -> RootId {
        every_root(&self.transaction)
            .unwrap()
            .into_iter()
            .find(|root| root.locator == RootLocator::Path(PathBuf::from(path)))
            .unwrap()
            .id
    }

    /// Records the two books of each folder in one batch and fills in what is lacking, as a rescan does.
    pub(super) fn rescan(&self, folders: &[&str], naming: Naming) {
        self.rescan_in_batches(folders, naming, BOOKS_IN_A_FOLDER);
    }

    pub(super) fn rescan_in_batches(&self, folders: &[&str], naming: Naming, books: usize) {
        self.rescan_at(LINKED, folders, naming, books);
    }

    pub(super) fn rescan_another(&self, folders: &[&str], naming: Naming) {
        self.rescan_at(ANOTHER_LINKED, folders, naming, BOOKS_IN_A_FOLDER);
    }

    fn rescan_at(&self, path: &str, folders: &[&str], naming: Naming, books: usize) {
        let clock = self.tick();
        let at_ms = i64::try_from(clock.0).unwrap();
        let root = self.root(path);
        let moves = MovesSoFar::default();
        for folder in folders {
            let scanned: Vec<_> = (1..)
                .take(BOOKS_IN_A_FOLDER)
                .map(|volume| {
                    let named = match naming {
                        Naming::Plain => None,
                        Naming::FirstPlain => (volume > 1).then(|| named(at_ms)),
                        Naming::Named => Some(named(at_ms)),
                        Naming::NamedInAReplacedRoot => {
                            let mut named = named(at_ms);
                            named.use_replacement_id(named_series_of_a_replaced_root());
                            Some(named)
                        }
                    };
                    scanned(root, (folder, volume), named, at_ms)
                })
                .collect();
            for batch in scanned.chunks(books) {
                let filed =
                    record_identified_books(&self.transaction, batch, &BookIdentities::default())
                        .unwrap();
                follow_books(&self.transaction, &clock, (&moves, &filed.moves), &[]).unwrap();
                moves.add(&filed.moves);
            }
        }
        self.fill_in(&moves.noted());
    }

    pub(super) fn fill_in(&self, moves: &SeriesMoves) {
        self.write(|writer| writer.fill_in_joined_series(moves).unwrap());
    }

    /// Takes the books of a folder that was deleted while its library is linked out of the library, as a rescan does.
    pub(super) fn delete_folder(&self, folder: &str) {
        let files: Vec<_> = (1..)
            .take(BOOKS_IN_A_FOLDER)
            .map(|volume| file_of(folder, volume))
            .collect();
        let books = remove_book_files(&self.transaction, self.root(LINKED), &files).unwrap();
        assert_eq!(books.len(), BOOKS_IN_A_FOLDER);
        remove_books_without_files(&self.transaction, &books).unwrap();
    }

    /// Forgets what was decided when series joined, as a library does not know it of joins older than that record.
    pub(super) fn forget_how_series_joined(&self) {
        self.transaction
            .execute("DELETE FROM series_earlier", [])
            .unwrap();
    }

    /// Files the books of one folder in another of the second linked folder, where they are copies.
    pub(super) fn copy_to_another(&self, from: &str, to: &str) {
        let books = self.books_moved(ANOTHER_LINKED, (from, to), None);
        record_identified_books(&self.transaction, &books, &BookIdentities::default()).unwrap();
    }

    /// Rescans the only folder after it was renamed and tagged at once.
    pub(super) fn rescan_renamed_and_named(&self, from: &str, to: &str) {
        let clock = self.tick();
        let batch = RescanBatch {
            scanned: self.books_moved(LINKED, (from, to), Some(&named(0))),
            ..RescanBatch::default()
        };
        self.transaction
            .execute(
                "DELETE FROM book_file WHERE root_id = ?1",
                [self.root(LINKED).0],
            )
            .unwrap();
        let observed = BTreeSet::from([PathBuf::from(to)]);
        let moves = record_rescanned_books(&self.transaction, &batch, &observed).unwrap();
        let earlier = MovesSoFar::default();
        follow_books(&self.transaction, &clock, (&earlier, &moves), &[]).unwrap();
    }

    fn books_moved(
        &self,
        path: &str,
        (from, to): (&str, &str),
        named: Option<&NamedSeries>,
    ) -> Vec<ScannedBook> {
        let root = self.root(path);
        (1..)
            .take(BOOKS_IN_A_FOLDER)
            .map(|volume| ScannedBook {
                fingerprint: scanned(root, (from, volume), None, 0).fingerprint,
                ..scanned(root, (to, volume), named.cloned(), 0)
            })
            .collect()
    }

    /// Records no book, as a rescan that finds every file as it was, and only fills in what is lacking.
    pub(super) fn rescan_unchanged(&self) {
        self.fill_in(&SeriesMoves::default());
    }

    pub(super) fn keep_a_way_back(&self) {
        self.transaction.execute_batch("SAVEPOINT back").unwrap();
    }

    pub(super) fn go_back(&self) {
        self.transaction
            .execute_batch("ROLLBACK TO back; RELEASE back")
            .unwrap();
    }

    pub(super) fn restore(&self, backup: PortableBackup) {
        restore_on(
            &self.transaction,
            backup,
            SessionInsertion::Bulk,
            self.tick().0,
        )
        .unwrap();
    }

    pub(super) fn switch_profile(&self, profile: ProfileId) {
        local::switch_profile(&self.transaction, profile).unwrap();
        projector::rebuild(&self.transaction).unwrap();
    }

    fn edit(&self, series: SeriesId, change: impl FnOnce(&mut SeriesEdits)) {
        let mut edits = series_edits(&self.transaction, series).unwrap();
        change(&mut edits);
        self.write(|writer| writer.edit_series(series, edits).unwrap());
    }

    pub(super) fn title(&self, series: SeriesId, title: Option<&str>) {
        self.edit(series, |edits| edits.title = title.map(str::to_owned));
    }

    pub(super) fn mark(&self, series: SeriesId, is_marked: bool) {
        self.edit(series, |edits| edits.is_adult = is_marked);
    }

    pub(super) fn label(&self, series: SeriesId, category: &str, tag: &str) {
        self.write(|writer| {
            let category = writer.create_category(category).unwrap();
            let tag = writer.create_tag(tag).unwrap();
            writer
                .set_category_members(category, &[series], true)
                .unwrap();
            writer.set_tag_members(tag, &[series], true).unwrap();
        });
    }

    pub(super) fn rename_tag(&self, tag: &str, to: &str) {
        self.write(|writer| {
            let tag = writer.tag_named(tag).unwrap().unwrap();
            writer.rename_tag(tag, to).unwrap();
        });
    }

    pub(super) fn rename_tag_and_undo(&self, tag: &str, to: &str) {
        self.write(|writer| {
            let tag = writer.tag_named(tag).unwrap().unwrap();
            let undo = writer.rename_tag_undoable(tag, to).unwrap();
            writer.restore(&undo).unwrap();
        });
    }

    pub(super) fn edit_everything(&self, series: SeriesId) {
        self.edit(series, |edits| {
            *edits = SeriesEdits {
                title: Some(GIVEN.to_owned()),
                summary: Some(SUMMARY.to_owned()),
                people: Some(author()),
                tags: Some(vec!["storms".to_owned()]),
                is_adult: true,
            };
        });
        self.label(series, SHELF, TAG);
        self.choose_cover(series, COVER);
    }

    pub(super) fn choose_cover(&self, series: SeriesId, jpeg: &[u8]) {
        let picture = CoverPicture::new(jpeg.to_vec()).unwrap();
        self.write(|writer| {
            writer
                .choose_series_cover(series, CoverOrigin::Picture, &picture)
                .unwrap();
        });
    }

    /// Adds to a chosen cover what a later version writes at its end, and answers the value it has then.
    pub(super) fn add_later_items_to_cover(&self, series: SeriesId) -> Vec<u8> {
        let chosen = self.register_of("cover", series).value;
        let mut items = match Value::from_cbor(&chosen).unwrap() {
            Value::List(items) => Some(items),
            _ => None,
        }
        .unwrap();
        items.extend([Value::Bytes(vec![7; 32]), Value::Bytes(vec![9; 32])]);
        let value = Value::List(items).to_cbor();
        let mut local = LocalReplica::read(&self.transaction).unwrap();
        let added = Register {
            class: MergeClass::LastWriterWins,
            stamp: local.stamp(0).unwrap(),
            value: value.clone(),
        };
        let key = Key::from(SeriesEditKey::Cover(series));
        let address = key.address(ProfileId::shared());
        assert!(register::upsert(&self.transaction, &address, &added, local.next_seq()).unwrap());
        local.advance_seq_saturating();
        local.save(&self.transaction).unwrap();
        value
    }

    pub(super) fn use_original_cover(&self, series: SeriesId) {
        self.write(|writer| writer.use_original_cover(series).unwrap());
    }

    pub(super) fn take_everything_off(&self, series: SeriesId) {
        self.edit(series, |edits| *edits = SeriesEdits::default());
        self.write(|writer| {
            let category = writer.create_category(SHELF).unwrap();
            let tag = writer.create_tag(TAG).unwrap();
            writer
                .set_category_members(category, &[series], false)
                .unwrap();
            writer.set_tag_members(tag, &[series], false).unwrap();
            writer.use_original_cover(series).unwrap();
        });
    }

    pub(super) fn shown(&self, series: SeriesId) -> Shown {
        let edits = series_edits(&self.transaction, series).unwrap();
        let mut categories = self
            .transaction
            .prepare_cached(
                "SELECT category.name FROM series_category JOIN category USING (category_id)
                 WHERE series_id = ?1 ORDER BY category.name",
            )
            .unwrap();
        Shown {
            title: edits.title,
            summary: edits.summary,
            people: edits.people,
            metadata_tags: edits.tags,
            is_marked: edits.is_adult,
            categories: categories
                .query_map([series.as_bytes()], |row| row.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap(),
            tags: personal_labels_of_series(&self.transaction, series)
                .unwrap()
                .into_iter()
                .map(|(_, name)| name)
                .collect(),
            cover: self.cover(series),
        }
    }

    /// The cover chosen for a series, whether or not this device holds its picture.
    fn cover(&self, series: SeriesId) -> Option<PictureName> {
        self.transaction
            .query_row(
                "SELECT picture FROM series_cover WHERE series_id = ?1",
                [series.as_bytes()],
                |row| stored_picture_name(row, "picture"),
            )
            .optional()
            .unwrap()
            .flatten()
    }

    /// The cover the lists show for a series, which this device has to hold.
    pub(super) fn cover_in_lists(&self, series: SeriesId) -> Option<PictureName> {
        self.transaction
            .query_row(
                "SELECT chosen_cover FROM series WHERE id = ?1",
                [series.as_bytes()],
                |row| stored_picture_name(row, "chosen_cover"),
            )
            .unwrap()
    }

    pub(super) fn holds_only_chosen_pictures(&self) -> bool {
        self.transaction
            .query_row(
                "SELECT NOT EXISTS (SELECT 1 FROM series_cover_picture
                  WHERE name NOT IN (SELECT picture FROM series_cover))",
                [],
                |row| row.get(0),
            )
            .unwrap()
    }

    pub(super) fn node(&self) -> NodeId {
        LocalReplica::read(&self.transaction).unwrap().node()
    }

    pub(super) fn next_seq(&self) -> u64 {
        LocalReplica::read(&self.transaction).unwrap().next_seq()
    }

    pub(super) fn register_of(&self, field: &str, series: SeriesId) -> StoredRegister {
        let key = Key::stored("series", series.as_bytes(), field)
            .unwrap()
            .unwrap();
        register::read(&self.transaction, &key.address(ProfileId::shared()))
            .unwrap()
            .unwrap()
    }

    pub(super) fn own_numbers(&self) -> Vec<u64> {
        self.own_changes(0).into_iter().map(|own| own.2).collect()
    }

    fn own_changes(&self, after: u64) -> Vec<((ProfileId, Key), Register, u64)> {
        let node = self.node();
        let mut own: Vec<_> = self
            .registers()
            .into_iter()
            .filter(|(_, register, seq)| register.stamp.node == node && *seq > after)
            .collect();
        own.sort_unstable_by_key(|(_, _, seq)| *seq);
        own
    }

    /// Everything stored but the restore mark, which is about one device alone.
    fn registers(&self) -> Vec<((ProfileId, Key), Register, u64)> {
        let mut statement = self
            .transaction
            .prepare_cached(
                "SELECT profile, entity, id, field, hlc, node, value, seq, class
                 FROM sync_register ORDER BY profile, entity, id, field",
            )
            .unwrap();
        let mut rows = statement.query([]).unwrap();
        let mut registers = Vec::new();
        while let Some(row) = rows.next().unwrap() {
            let id: Vec<u8> = row.get(2).unwrap();
            let entity: String = row.get(1).unwrap();
            let field: String = row.get(3).unwrap();
            let Some(key) = Key::stored(&entity, &id, &field).unwrap() else {
                continue;
            };
            assert_eq!(row.get::<_, String>(8).unwrap(), "lww");
            let profile: Vec<u8> = row.get(0).unwrap();
            let register = Register {
                class: MergeClass::LastWriterWins,
                stamp: omnileaf_sync_proto::Stamp {
                    hlc: row.get::<_, u64>(4).unwrap().into(),
                    node: row.get::<_, [u8; 16]>(5).unwrap().into(),
                },
                value: row.get(6).unwrap(),
            };
            let profile = ProfileId::try_from(profile.as_slice()).unwrap();
            registers.push(((profile, key), register, row.get(7).unwrap()));
        }
        registers
    }

    /// What is stored without the number each change got from its own device.
    pub(super) fn stored(&self) -> Vec<((ProfileId, Key), Register)> {
        self.registers()
            .into_iter()
            .map(|(place, register, _)| (place, register))
            .collect()
    }

    /// Sends this device's own changes numbered past the last the relay saw of it, which is all the relay takes from it.
    pub(super) fn push(&self, relay: &mut Relay) {
        let node = self.node();
        let seen = relay.seen.get(&node).copied().unwrap_or_default();
        for (place, register, seq) in self.own_changes(seen) {
            assert!(seq < self.next_seq());
            assert!(relay.seen.insert(node, seq).is_none_or(|last| last < seq));
            let merged = match relay.registers.remove(&place) {
                Some((kept, kept_seq)) => {
                    let merged = kept.clone().merge(register);
                    let seq = if merged == kept { kept_seq } else { seq };
                    (merged, seq)
                }
                None => (register, seq),
            };
            relay.registers.insert(place, merged);
        }
    }

    pub(super) fn pull(&self, relay: &Relay) {
        let mut local = LocalReplica::read(&self.transaction).unwrap();
        let mut is_changed = false;
        for ((profile, key), (register, seq)) in &relay.registers {
            local.stamp_at(register.stamp.hlc);
            is_changed |=
                register::upsert(&self.transaction, &key.address(*profile), register, *seq)
                    .unwrap();
        }
        local.save(&self.transaction).unwrap();
        if is_changed {
            projector::rebuild(&self.transaction).unwrap();
        }
    }
}

/// Every statement a connection runs from now on.
pub(super) fn statements_of(connection: &mut Connection) -> Receiver<String> {
    let (run, statements) = mpsc::channel();
    connection
        .trace_v2(
            TraceEventCodes::SQLITE_TRACE_PROFILE,
            Some(move |event: TraceEvent<'_>| {
                if let TraceEvent::Profile(statement, _) = event {
                    run.send(statement.sql().into_owned()).unwrap();
                }
            }),
        )
        .unwrap();
    statements
}

/// Has every device send what is its own, then take what the others sent.
pub(super) fn exchange(devices: &[Device<'_>], relay: &mut Relay) {
    for device in devices {
        device.push(relay);
    }
    for device in devices {
        device.pull(relay);
    }
}

fn file_of(folder: &str, volume: u32) -> PathBuf {
    Path::new(folder).join(format!("v{volume:02}.cbz"))
}

fn scanned(
    root: RootId,
    (folder, volume): (&str, u32),
    named_series: Option<NamedSeries>,
    at_ms: i64,
) -> ScannedBook {
    let seed = folder.bytes().map(u32::from).sum::<u32>();
    let title = format!("v{volume:02}");
    let naming = SeriesNaming {
        title: Sourced {
            value: folder.to_owned(),
            source: ValueSource::FolderName,
        },
        year: None,
    };
    let place = SeriesFolder {
        linked_folder: LINKED_NAME,
        location: Path::new(folder),
    };
    ScannedBook {
        series: NewSeries::folder(place, naming, at_ms).unwrap(),
        named_series,
        fingerprint: Fingerprint::pmf1([ImageEntry {
            crc32: seed,
            size: volume.into(),
        }])
        .unwrap(),
        added_at_ms: at_ms,
        page_count: 1,
        details: Some(BookDetails::default()),
        file: BookFile {
            root,
            location: file_of(folder, volume),
            size_bytes: 100,
            modified_at_ms: 0,
        },
        title,
        numbering: None,
        name_language: None,
    }
}
