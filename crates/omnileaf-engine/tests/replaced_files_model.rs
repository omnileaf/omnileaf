//! Random changes to two linked folders, checked after every rescan against what each file holds.
#![cfg(unix)]
#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "each case changes the files of its own scratch folders, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "the model writes archives only, so the other kinds of book go unused"
)]
mod books;
mod numbered_shelf;
mod support;
mod tree_of_folder;

use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::PathBuf,
    sync::LazyLock,
};

use books::write_book;
use numbered_shelf::{NumberedShelf, Reading, volume};
use omnileaf_engine::FileChanges;
use omnileaf_sync_proto::BookId;
use proptest::prelude::*;
use support::ScratchFolder;

const SLOTS: u32 = 5;
const FIRST_FILLER_BOOK: u64 = 100;
const FILLERS: u64 = 29;
const FIRST_NEW_BOOK: u64 = 1_000;
const EVERYDAY_CASES: u32 = 4;
const MOST_STEPS: usize = 14;

type Slot = (usize, u32);

/// The books that only fill a batch, drawn once for every case.
static FILLER_BOOKS: LazyLock<Vec<Vec<u8>>> = LazyLock::new(|| {
    let folder = ScratchFolder::new("replaced-model-fillers");
    let path = folder.path().join("filler.cbz");
    (0..FILLERS)
        .map(|number| {
            write_book(&path, FIRST_FILLER_BOOK + number);
            fs::read(&path).unwrap()
        })
        .collect()
});

fn filler(number: usize) -> String {
    format!("Sample Series 00/v{number:02}.cbz")
}

/// A new first volume, put in where the others moved up, with one of those locked or not.
#[derive(Clone, Copy, Debug)]
struct Filled {
    locked: Option<u32>,
}

#[derive(Clone, Copy, Debug)]
enum Step {
    PutNew(Slot),
    PutNewTwice(Slot, Slot),
    PutBack(Slot, prop::sample::Index),
    Move(Slot, Slot),
    Swap(Slot, Slot),
    Copy(Slot, Slot),
    ShiftDown(usize),
    ShiftUp(usize, Option<Filled>),
    Remove(Slot),
    Touch(Slot),
    Lock(Slot),
    UnlockAll,
    Read(Slot),
    Rescan(usize),
    CutOff(usize, u32),
    AddAgain(usize),
}

fn slot() -> impl Strategy<Value = Slot> {
    (0..2_usize, 1..=SLOTS)
}

fn step() -> impl Strategy<Value = Step> {
    let folder = 0..2_usize;
    prop_oneof![
        3 => slot().prop_map(Step::PutNew),
        2 => (slot(), slot()).prop_map(|(one, other)| Step::PutNewTwice(one, other)),
        1 => (slot(), any::<prop::sample::Index>()).prop_map(|(at, book)| Step::PutBack(at, book)),
        3 => (slot(), slot()).prop_map(|(from, to)| Step::Move(from, to)),
        2 => (slot(), slot()).prop_map(|(one, other)| Step::Swap(one, other)),
        2 => (slot(), slot()).prop_map(|(from, to)| Step::Copy(from, to)),
        2 => folder.clone().prop_map(Step::ShiftDown),
        4 => (folder.clone(), prop::option::weighted(0.8, prop::option::of(2..=SLOTS)))
            .prop_map(|(folder, filled)| Step::ShiftUp(folder, filled.map(|locked| Filled { locked }))),
        1 => slot().prop_map(Step::Remove),
        1 => slot().prop_map(Step::Touch),
        2 => slot().prop_map(Step::Lock),
        1 => Just(Step::UnlockAll),
        5 => slot().prop_map(Step::Read),
        5 => folder.clone().prop_map(Step::Rescan),
        3 => (folder.clone(), 1..=33_u32).prop_map(|(folder, files)| Step::CutOff(folder, files)),
        1 => folder.prop_map(Step::AddAgain),
    ]
}

#[derive(Clone, Copy)]
struct Held {
    number: u64,
    is_locked: bool,
}

struct Model {
    shelf: NumberedShelf,
    files: BTreeMap<Slot, Held>,
    ids: BTreeMap<u64, BookId>,
    readings: BTreeMap<BookId, Reading>,
    ever_stored: BTreeSet<BookId>,
    next_new: u64,
}

impl Model {
    async fn new() -> Self {
        let mut shelf = NumberedShelf::new("replaced-model", SLOTS).await;
        shelf
            .link_another(&[
                (&volume(1), 1),
                (&volume(2), 2),
                (&volume(3), 11),
                (&volume(4), 12),
                (&filler(0), FIRST_FILLER_BOOK + FILLERS),
            ])
            .await;
        for (number, bytes) in FILLER_BOOKS.iter().enumerate() {
            shelf.put_bytes(&shelf.path(&filler(number)), bytes);
        }
        let held = |number| Held {
            number,
            is_locked: false,
        };
        let mut files: BTreeMap<_, _> = (1..=SLOTS)
            .map(|slot| ((0, slot), held(u64::from(slot))))
            .collect();
        files
            .extend([(1, 1), (2, 2), (3, 11), (4, 12)].map(|(slot, book)| ((1, slot), held(book))));
        let mut model = Self {
            shelf,
            files,
            ids: BTreeMap::new(),
            readings: BTreeMap::new(),
            ever_stored: BTreeSet::new(),
            next_new: FIRST_NEW_BOOK,
        };
        model.rescan(0).await;
        model.rescan(1).await;
        model
    }

    fn path(&self, (folder, slot): Slot) -> PathBuf {
        self.shelf.path_in(folder, &volume(slot))
    }

    fn id(&mut self, number: u64) -> BookId {
        let Self { shelf, ids, .. } = self;
        *ids.entry(number).or_insert_with(|| shelf.book(number))
    }

    fn put(&mut self, at: Slot, number: u64) {
        self.shelf.put(&self.path(at), number);
        self.files.insert(
            at,
            Held {
                number,
                is_locked: false,
            },
        );
    }

    fn put_new(&mut self, at: Slot) {
        self.next_new += 1;
        self.put(at, self.next_new);
    }

    /// Moves files all at once, over whatever the places they go to held.
    fn move_all(&mut self, moves: &[(Slot, Slot)]) {
        let taken: Vec<_> = moves
            .iter()
            .filter_map(|&(from, to)| {
                let held = self.files.remove(&from)?;
                let aside = self.path(from).with_extension("aside");
                fs::rename(self.path(from), &aside).unwrap();
                Some((aside, to, held))
            })
            .collect();
        for (aside, to, held) in taken {
            fs::rename(aside, self.path(to)).unwrap();
            self.files.insert(to, held);
        }
    }

    async fn take(&mut self, step: Step) {
        match step {
            Step::PutNew(at) => self.put_new(at),
            Step::PutNewTwice(one, other) => {
                self.put_new(one);
                self.put(other, self.next_new);
            }
            Step::PutBack(at, book) => {
                let known: Vec<u64> = self
                    .ids
                    .keys()
                    .copied()
                    .filter(|book| *book < FIRST_FILLER_BOOK || *book >= FIRST_NEW_BOOK)
                    .collect();
                self.put(at, *book.get(&known));
            }
            Step::Move(from, to) => self.move_all(&[(from, to)]),
            Step::Swap(one, other) if one != other => self.move_all(&[(one, other), (other, one)]),
            Step::Swap(..) => {}
            Step::Copy(from, to) => {
                if let Some(held) = self.files.get(&from).copied()
                    && from != to
                {
                    self.put(to, held.number);
                }
            }
            Step::ShiftDown(folder) => {
                self.remove((folder, 1));
                let moves: Vec<_> = (2..=SLOTS)
                    .map(|slot| ((folder, slot), (folder, slot - 1)))
                    .collect();
                self.move_all(&moves);
            }
            Step::ShiftUp(folder, filled) => {
                self.remove((folder, SLOTS));
                let moves: Vec<_> = (1..SLOTS)
                    .map(|slot| ((folder, slot), (folder, slot + 1)))
                    .collect();
                self.move_all(&moves);
                if let Some(Filled { locked }) = filled {
                    self.put_new((folder, 1));
                    if let Some(slot) = locked {
                        self.lock((folder, slot));
                    }
                }
            }
            Step::Remove(at) => self.remove(at),
            Step::Touch(at) => {
                if self.files.get(&at).is_some_and(|held| !held.is_locked) {
                    self.shelf.touch(&self.path(at));
                }
            }
            Step::Lock(at) => self.lock(at),
            Step::UnlockAll => self.unlock_all(),
            Step::Read(at) => self.read(at).await,
            Step::Rescan(folder) => {
                self.rescan(folder).await;
            }
            Step::CutOff(folder, files) => self.cut_off(folder, files).await,
            Step::AddAgain(folder) => {
                let path = self.shelf.folders[folder].path.clone();
                let due = self.due_reading(folder);
                self.shelf.library.add_folder(path).await.unwrap();
                self.check(folder);
                self.check_handed_over(&due);
                self.check_rows(folder);
                self.check_names();
            }
        }
    }

    fn remove(&mut self, at: Slot) {
        if self.files.remove(&at).is_some() {
            fs::remove_file(self.path(at)).unwrap();
        }
    }

    fn lock(&mut self, at: Slot) {
        if let Some(held) = self.files.get_mut(&at) {
            held.is_locked = true;
            NumberedShelf::lock(&self.path(at));
        }
    }

    fn unlock_all(&mut self) {
        for (at, held) in &mut self.files {
            held.is_locked = false;
            NumberedShelf::unlock(&self.shelf.path_in(at.0, &volume(at.1)));
        }
    }

    async fn read(&mut self, at: Slot) {
        let Some(held) = self.files.get(&at).copied() else {
            return;
        };
        let book = self.id(held.number);
        if self.ever_stored.contains(&book) {
            self.shelf.read(held.number).await;
            self.readings.insert(book, Reading::of(book));
        }
    }

    async fn rescan(&mut self, folder: usize) -> FileChanges {
        let due = self.due_reading(folder);
        let changes = self.shelf.rescan_of(folder).await;
        self.check(folder);
        self.check_handed_over(&due);
        self.check_rows(folder);
        self.check_names();
        changes
    }

    async fn cut_off(&mut self, folder: usize, files: u32) {
        if folder == 0 {
            for number in 0..FILLER_BOOKS.len() {
                self.shelf.touch(&self.shelf.path(&filler(number)));
            }
        }
        self.shelf
            .is_dropped_once_files_are_read(folder, files)
            .await;
        self.check(folder);
    }

    /// Checks that every reading stays with its book, and that only a book new to the library took one over, from a book the library knows of no file of.
    fn check(&mut self, folder: usize) {
        let found = self.shelf.readings();
        for (book, reading) in &self.readings {
            assert_eq!(found.get(book), Some(reading), "the reading of {book}");
        }
        let on_disk: Vec<(Slot, BookId)> = self
            .files
            .clone()
            .into_iter()
            .map(|(at, held)| (at, self.id(held.number)))
            .collect();
        let other = 1 - folder;
        let rows = self.shelf.stored(other);
        for (book, reading) in &found {
            if self.readings.contains_key(book) {
                continue;
            }
            assert!(
                !self.ever_stored.contains(book),
                "{book} took {reading:?} although the library held it before"
            );
            let is_explained = self.readings.iter().any(|(former, left)| {
                left == reading
                    && !on_disk.iter().any(|&((place, slot), held)| {
                        held == *former
                            && (place == folder || rows.get(&volume(slot)) == Some(former))
                    })
            });
            assert!(
                is_explained,
                "{book} took {reading:?} from a book still there"
            );
        }
        self.readings = found;
        for folder in 0..2 {
            self.ever_stored
                .extend(self.shelf.stored(folder).into_values());
        }
    }

    /// The books new to the library that a whole rescan of the folder must hand reading to, each put over the last file of a book that was read while every file there can be read.
    fn due_reading(&mut self, folder: usize) -> Vec<BookId> {
        let files: Vec<(u32, Held)> = self
            .files
            .iter()
            .filter(|((place, _), _)| *place == folder)
            .map(|((_, slot), held)| (*slot, *held))
            .collect();
        if files.iter().any(|(_, held)| held.is_locked) {
            return Vec::new();
        }
        let on_disk: Vec<(u32, BookId)> = files
            .into_iter()
            .map(|(slot, held)| (slot, self.id(held.number)))
            .collect();
        let rows = self.shelf.stored(folder);
        let elsewhere = self.shelf.stored(1 - folder);
        on_disk
            .iter()
            .filter(|(slot, book)| {
                !self.ever_stored.contains(book)
                    && rows.get(&volume(*slot)).is_some_and(|former| {
                        self.readings.contains_key(former)
                            && on_disk.iter().all(|(_, held)| held != former)
                            && elsewhere.values().all(|held| held != former)
                    })
            })
            .map(|(_, book)| *book)
            .collect()
    }

    fn check_handed_over(&self, due: &[BookId]) {
        for book in due {
            assert!(
                self.readings.contains_key(book),
                "{book} took nothing from the book it replaced"
            );
        }
    }

    /// Checks that each file which can be read is stored as the book it holds, and that no file gone is stored.
    fn check_rows(&mut self, folder: usize) {
        let rows = self.shelf.stored(folder);
        let expected: Vec<(String, Held)> = self
            .files
            .iter()
            .filter(|((place, _), _)| *place == folder)
            .map(|((_, slot), held)| (volume(*slot), *held))
            .collect();
        for (location, held) in &expected {
            if !held.is_locked {
                assert_eq!(
                    rows.get(location),
                    Some(&self.id(held.number)),
                    "{location}"
                );
            }
        }
        let present: BTreeSet<&String> = expected.iter().map(|(location, _)| location).collect();
        for location in rows.keys() {
            assert!(
                present.contains(location) || location.starts_with("Sample Series 00"),
                "{location} is gone"
            );
        }
    }

    /// Checks that every book is named and filed after a file it has, as every rescan that ran to its end leaves it.
    fn check_names(&self) {
        assert_eq!(self.shelf.not_named_after_a_file(), []);
    }

    async fn settle(&mut self) {
        self.unlock_all();
        for _ in 0..2 {
            for folder in 0..2 {
                self.rescan(folder).await;
            }
        }
        for folder in 0..2 {
            assert_eq!(self.rescan(folder).await, FileChanges::default());
        }
    }
}

fn hold(steps: &[Step]) {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let mut model = Model::new().await;
            for step in steps {
                model.take(*step).await;
            }
            model.settle().await;
        });
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(EVERYDAY_CASES))]
    /// Excepts a book moved to the other folder that no rescan has found there yet, which may still give its reading to a new one in its old place.
    #[test]
    fn invariant_no_change_to_two_folders_gives_reading_to_a_book_it_was_not_left_in(
        steps in prop::collection::vec(step(), 4..MOST_STEPS)
    ) {
        hold(&steps);
    }
}

#[test]
fn holds_when_the_only_file_of_a_read_book_is_replaced() {
    hold(&[Step::Read((0, 3)), Step::PutNew((0, 3)), Step::Rescan(0)]);
}

#[test]
fn holds_when_the_volume_moved_up_by_a_new_first_one_is_locked() {
    hold(&[
        Step::Remove((1, 1)),
        Step::Rescan(1),
        Step::Read((0, 1)),
        Step::ShiftUp(0, Some(Filled { locked: Some(2) })),
        Step::Rescan(0),
    ]);
}

#[test]
fn holds_when_a_file_whose_copy_was_once_seen_is_replaced_twice() {
    hold(&[
        Step::Read((0, 3)),
        Step::Copy((0, 3), (0, 5)),
        Step::Rescan(0),
        Step::Remove((0, 5)),
        Step::Rescan(0),
        Step::PutNew((0, 3)),
        Step::Rescan(0),
        Step::PutNew((0, 3)),
        Step::Rescan(0),
    ]);
}

#[test]
fn holds_when_a_new_book_arrives_at_two_places_at_once() {
    hold(&[
        Step::Read((0, 3)),
        Step::PutNewTwice((0, 3), (0, 5)),
        Step::Rescan(0),
    ]);
}

#[test]
fn holds_when_the_volumes_after_a_deleted_one_are_overwritten_one_at_a_time() {
    let mut steps = vec![Step::Remove((0, 1))];
    for slot in 2..=SLOTS {
        steps.extend([Step::Copy((0, slot), (0, slot - 1)), Step::Rescan(0)]);
    }
    hold(&steps);
}

#[test]
fn holds_when_the_file_a_book_is_named_after_goes_from_one_of_two_folders() {
    hold(&[
        Step::Remove((0, 1)),
        Step::PutNew((0, 2)),
        Step::CutOff(0, 1),
        Step::Rescan(0),
    ]);
}

proptest! {
    #[test]
    #[ignore = "takes minutes in debug at its 256 cases; run with --ignored"]
    fn invariant_no_change_to_two_folders_gives_reading_away_in_many_cases(
        steps in prop::collection::vec(step(), 4..2 * MOST_STEPS)
    ) {
        hold(&steps);
    }
}
