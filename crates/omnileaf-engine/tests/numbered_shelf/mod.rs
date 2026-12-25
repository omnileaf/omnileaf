#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "the shelf holds fixtures in a scratch library, so a failed set-up should stop the test"
)]
#![allow(
    dead_code,
    reason = "each test file changes the shelf in only some of the ways, so the helpers it leaves out go unused there"
)]

use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, SystemTime},
};

use omnileaf_db::{
    Config, Database,
    catalog::{
        BookListing, PageRequest, PageSize, RootKind, SeriesListing, SeriesOrder, SeriesSort,
        library_roots, root_files, series_books, series_page,
    },
    rusqlite::Connection,
    store::{Store, Writer, bookmark_notes, reading_state},
};
use omnileaf_engine::{
    FileChanges, FolderId, Library, LibraryError, RescanOutcome, RootLocator, ScanCount, ScanStep,
    ScanTask,
};
use omnileaf_formats::fingerprint_book;
use omnileaf_sync_proto::BookId;

use crate::{
    books::write_book,
    support::{FixedClock, ScratchFolder},
    tree_of_folder::TreeOfFolder,
};

const DATABASE_FILE: &str = "library.sqlite";
const FIRST_STAMP: u64 = 1_800_000_001;
const BETWEEN_STAMPS: u64 = 10;
const READ_PAGE: u32 = 1;
pub(crate) const TREE: &str = "Comics";
pub(crate) const SERIES: &str = "Sample Series 01";

/// What a reader left in a book, whose note names the book it was written in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Reading {
    pub(crate) page: Option<u32>,
    pub(crate) furthest: Option<u32>,
    pub(crate) is_read: Option<bool>,
    pub(crate) notes: Vec<(u32, String)>,
}

impl Reading {
    pub(crate) fn of(book: BookId) -> Self {
        Self {
            page: Some(READ_PAGE),
            furthest: Some(READ_PAGE),
            is_read: Some(true),
            notes: vec![(READ_PAGE, book.to_string())],
        }
    }
}

/// How a rescan ends before its last batch is recorded.
#[derive(Clone, Copy, Debug)]
pub(crate) enum CutOff {
    Dropped,
    RefusedOver(BookId),
}

/// A book's row, with where each of its files is and whether that file gives it its name and series.
struct ListedBook {
    title: String,
    series: i64,
    files: BTreeMap<PathBuf, bool>,
}

/// Unix stores a path as its raw bytes.
#[cfg(unix)]
fn stored_path(bytes: Vec<u8>) -> PathBuf {
    String::from_utf8(bytes).unwrap().into()
}

/// Windows stores a path as little-endian UTF-16 units.
#[cfg(windows)]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Unix takes the stored bytes over without copying, so both platforms share one signature"
)]
fn stored_path(bytes: Vec<u8>) -> PathBuf {
    let (units, _) = bytes.as_chunks::<2>();
    let units: Vec<u16> = units.iter().map(|unit| u16::from_le_bytes(*unit)).collect();
    String::from_utf16(&units).unwrap().into()
}

pub(crate) struct LinkedFolder {
    pub(crate) path: PathBuf,
    pub(crate) id: FolderId,
    _scratch: Option<ScratchFolder>,
}

/// Folders of numbered volumes, linked to a library of their own, whose files a test renames, replaces and locks.
pub(crate) struct NumberedShelf {
    pub(crate) library: Library,
    home: ScratchFolder,
    pub(crate) folders: Vec<LinkedFolder>,
    stamps: AtomicU64,
    name: String,
}

fn write_volumes(folder: &Path, count: u32) {
    for number in 1..=count {
        write_book(&folder.join(volume(number)), u64::from(number));
    }
}

pub(crate) fn volume(number: u32) -> String {
    format!("{SERIES}/v{number:02}.cbz")
}

impl NumberedShelf {
    /// Links a folder whose first series holds that many volumes, each the book of its own number.
    pub(crate) async fn new(name: &str, volumes: u32) -> Self {
        let mut shelf = Self::empty(name, None).await;
        let folder = ScratchFolder::new(&format!("{name}-comics"));
        write_volumes(folder.path(), volumes);
        let path = folder.path().to_path_buf();
        shelf.link(path.clone().into(), path, Some(folder)).await;
        shelf
    }

    /// Links a folder of that many volumes which the library reads through the tree given, as it does on Android.
    pub(crate) async fn in_a_tree(name: &str, volumes: u32, tree: &Arc<TreeOfFolder>) -> Self {
        let mut shelf = Self::empty(name, Some(tree)).await;
        let path = tree.scratch.path().join(TREE);
        write_volumes(&path, volumes);
        shelf.link(tree.locator(), path, None).await;
        shelf
    }

    async fn empty(name: &str, tree: Option<&Arc<TreeOfFolder>>) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        Self {
            library: match tree {
                Some(tree) => library.reading_trees_with(tree.opener()),
                None => library,
            },
            home,
            folders: Vec::new(),
            stamps: AtomicU64::new(FIRST_STAMP),
            name: name.to_owned(),
        }
    }

    /// Links another folder, holding the book of each number at its location.
    pub(crate) async fn link_another(&mut self, books: &[(&str, u64)]) {
        let folder = ScratchFolder::new(&format!("{}-comics-{}", self.name, self.folders.len()));
        for (location, number) in books {
            write_book(&folder.path().join(location), *number);
        }
        let path = folder.path().to_path_buf();
        self.link(path.clone().into(), path, Some(folder)).await;
    }

    async fn link(&mut self, locator: RootLocator, path: PathBuf, scratch: Option<ScratchFolder>) {
        self.library.add_folder(locator).await.unwrap();
        let id = self
            .library
            .folders(None)
            .await
            .unwrap()
            .folders
            .last()
            .unwrap()
            .id;
        self.folders.push(LinkedFolder {
            path,
            id,
            _scratch: scratch,
        });
    }

    pub(crate) fn path(&self, location: &str) -> PathBuf {
        self.path_in(0, location)
    }

    pub(crate) fn path_in(&self, folder: usize, location: &str) -> PathBuf {
        self.folders[folder].path.join(location)
    }

    /// The ID of the book of that number, whether or not a file holds it.
    pub(crate) fn book(&self, number: u64) -> BookId {
        let path = self.home.path().join("known-book.cbz");
        write_book(&path, number);
        let book = BookId::local(&fingerprint_book(&path).unwrap());
        fs::remove_file(&path).unwrap();
        book
    }

    /// Puts the book of that number at a path in one step, as a file synced in from elsewhere arrives.
    pub(crate) fn put(&self, path: &Path, number: u64) {
        let arriving = path.with_extension("arriving");
        write_book(&arriving, number);
        fs::rename(&arriving, path).unwrap();
        self.touch(path);
    }

    pub(crate) fn put_bytes(&self, path: &Path, bytes: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
        self.touch(path);
    }

    /// Renames volumes all at once, so that a name may be both left and taken.
    pub(crate) fn rename(&self, renames: &[(u32, u32)]) {
        let aside = |from: u32| self.path(&volume(from)).with_extension("aside");
        for &(from, _) in renames {
            fs::rename(self.path(&volume(from)), aside(from)).unwrap();
        }
        for &(from, to) in renames {
            let path = self.path(&volume(to));
            fs::rename(aside(from), &path).unwrap();
            self.touch(&path);
        }
    }

    pub(crate) fn touch(&self, path: &Path) {
        let stamp = self.stamps.fetch_add(BETWEEN_STAMPS, Ordering::SeqCst);
        fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(stamp))
            .unwrap();
    }

    pub(crate) fn remove(&self, number: u32) {
        fs::remove_file(self.path(&volume(number))).unwrap();
    }

    #[cfg(unix)]
    pub(crate) fn lock(path: &Path) {
        set_mode(path, 0o000);
    }

    #[cfg(unix)]
    pub(crate) fn unlock(path: &Path) {
        set_mode(path, if path.is_dir() { 0o755 } else { 0o644 });
    }

    pub(crate) async fn read(&self, number: u64) {
        let book = self.book(number);
        self.write(move |writer| {
            writer.set_position(book, READ_PAGE)?;
            writer.raise_furthest(book, READ_PAGE)?;
            writer.set_read(book, true)?;
            writer.set_bookmark_note(book, READ_PAGE, &book.to_string())
        })
        .await;
    }

    pub(crate) async fn write(
        &self,
        job: impl FnOnce(&mut Writer<'_>) -> Result<(), omnileaf_db::Error> + Send + 'static,
    ) {
        let config = Config {
            path: self.home.path().join(DATABASE_FILE),
            backup_dir: self.home.path().join("backups"),
            mmap_size_bytes: 0,
        };
        Store::new(Database::open(&config).unwrap(), FixedClock)
            .write(job)
            .await
            .unwrap();
    }

    pub(crate) async fn rescan(&self) -> FileChanges {
        self.rescan_of(0).await
    }

    pub(crate) async fn rescan_of(&self, folder: usize) -> FileChanges {
        let rescan = self
            .library
            .rescan_folder(self.folders[folder].id)
            .await
            .unwrap();
        match rescan.outcome {
            RescanOutcome::Rescanned(changes) => changes,
            outcome @ (RescanOutcome::Unreachable | RescanOutcome::FoundEmpty) => {
                panic!("the folder was not rescanned: {outcome:?}")
            }
        }
    }

    /// Rescans and tells how many files that took a look into.
    pub(crate) async fn files_read_by_a_rescan(&self) -> u32 {
        let mut told = self.library.folder_scans().subscribe();
        self.rescan().await;
        std::iter::from_fn(|| told.try_recv().ok())
            .find_map(|state| files_read(&state.task))
            .unwrap()
            .1
    }

    pub(crate) async fn rescan_cut_off(&self, folder: usize, cut_off: CutOff) {
        match cut_off {
            CutOff::Dropped => self.drop_a_rescan_after_a_batch(folder).await,
            CutOff::RefusedOver(book) => {
                assert!(self.rescan_refused_over(folder, book).await.is_err());
            }
        }
    }

    async fn drop_a_rescan_after_a_batch(&self, folder: usize) {
        assert!(
            self.is_dropped_once_files_are_read(folder, 1).await,
            "the rescan ended before it was dropped"
        );
    }

    /// Drops a rescan once it has looked into that many files, unless it ends before, and waits for what it was writing.
    pub(crate) async fn is_dropped_once_files_are_read(&self, folder: usize, files: u32) -> bool {
        let mut told = self.library.folder_scans().subscribe();
        let mut rescan = Box::pin(self.library.rescan_folder(self.folders[folder].id));
        let is_dropped = loop {
            tokio::select! {
                biased;
                state = told.recv() => {
                    if files_read(&state.unwrap().task).is_some_and(|(scanned, _)| scanned >= files) {
                        break true;
                    }
                }
                ended = &mut rescan => {
                    ended.unwrap();
                    break false;
                }
            }
        };
        drop(rescan);
        self.library.stand_in_numbers(Vec::new()).await.unwrap();
        is_dropped
    }

    /// Rescans while the database refuses to change any file's row that names the book.
    pub(crate) async fn rescan_refused_over(
        &self,
        folder: usize,
        book: BookId,
    ) -> Result<(), LibraryError> {
        let refused = hex(book);
        self.connection()
            .execute_batch(&format!(
                "CREATE TRIGGER refused BEFORE UPDATE ON book_file WHEN old.book_id = x'{refused}'
                 BEGIN SELECT RAISE(ABORT, 'refused'); END;"
            ))
            .unwrap();
        let rescanned = self.library.rescan_folder(self.folders[folder].id).await;
        self.connection()
            .execute_batch("DROP TRIGGER refused")
            .unwrap();
        rescanned.map(|_| ())
    }

    /// Has the reader turn a page of a book at the moment a rescan stores another one in its file.
    pub(crate) fn turn_a_page_once_its_file_is_replaced(&self, old: BookId, new: BookId) {
        self.connection()
            .execute_batch(&format!(
                "CREATE TRIGGER turned AFTER UPDATE ON book_file
                 WHEN old.book_id = x'{0}' AND new.book_id = x'{1}'
                 BEGIN INSERT INTO book_state (book_id, position_page) VALUES (x'{0}', {READ_PAGE}); END;",
                hex(old),
                hex(new)
            ))
            .unwrap();
    }

    pub(crate) fn connection(&self) -> Connection {
        Connection::open(self.home.path().join(DATABASE_FILE)).unwrap()
    }

    /// The book each file of a folder is stored as, by location.
    pub(crate) fn stored(&self, folder: usize) -> BTreeMap<String, BookId> {
        let connection = self.connection();
        let root = library_roots(&connection, &whole_page())
            .unwrap()
            .items
            .into_iter()
            .filter(|root| root.kind == RootKind::Linked)
            .nth(folder)
            .unwrap();
        root_files(&connection, root.id)
            .unwrap()
            .into_iter()
            .map(|file| {
                let location = file.location.to_str().unwrap().replace('\\', "/");
                (location, file.book)
            })
            .collect()
    }

    /// The books each series lists, under the names it lists them by.
    pub(crate) fn listed(&self) -> BTreeMap<String, Vec<(String, BookId)>> {
        let connection = self.connection();
        series_page(
            &connection,
            &SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title)),
            &whole_page(),
        )
        .unwrap()
        .items
        .into_iter()
        .map(|series| {
            let books = series_books(&connection, series.id, BookListing::IN_ORDER, &whole_page())
                .unwrap()
                .items
                .into_iter()
                .map(|book| (book.title, book.id))
                .collect();
            (series.title, books)
        })
        .collect()
    }

    /// Has the database refuse to rename any book or move it to another series, until allowed again.
    pub(crate) fn refuse_to_rename(&self) {
        self.connection()
            .execute_batch(
                "CREATE TRIGGER unnamed BEFORE UPDATE OF title, series_local_id ON book
                 BEGIN SELECT RAISE(ABORT, 'refused'); END;",
            )
            .unwrap();
    }

    pub(crate) fn allow_to_rename(&self) {
        self.connection()
            .execute_batch("DROP TRIGGER unnamed")
            .unwrap();
    }

    /// The books listed under a name or in a series that none of their files gives them, with the files they have.
    pub(crate) fn not_named_after_a_file(&self) -> Vec<(String, Vec<PathBuf>)> {
        let connection = self.connection();
        let mut books: BTreeMap<BookId, ListedBook> = BTreeMap::new();
        let mut statement = connection
            .prepare(
                "SELECT book.id, book.title, book.series_local_id, file.location,
                     folder.location, folder.series_local_id
                 FROM book JOIN book_file AS file ON file.book_id = book.id
                 LEFT JOIN series_folder AS folder ON folder.root_id = file.root_id",
            )
            .unwrap();
        let mut rows = statement.query([]).unwrap();
        while let Some(row) = rows.next().unwrap() {
            let id: [u8; 16] = row.get(0).unwrap();
            let book = books
                .entry(BookId::try_from(id.as_slice()).unwrap())
                .or_insert_with(|| ListedBook {
                    title: row.get(1).unwrap(),
                    series: row.get(2).unwrap(),
                    files: BTreeMap::new(),
                });
            let file = stored_path(row.get(3).unwrap());
            let folder: Option<Vec<u8>> = row.get(4).unwrap();
            let is_named_after = folder.is_some_and(|folder| {
                file.starts_with(stored_path(folder))
                    && row.get::<_, i64>(5).unwrap() == book.series
                    && file.file_stem().unwrap() == book.title.as_str()
            });
            *book.files.entry(file).or_default() |= is_named_after;
        }
        books
            .into_values()
            .filter(|book| !book.files.values().any(|is_named_after| *is_named_after))
            .map(|book| (book.title, book.files.into_keys().collect()))
            .collect()
    }

    /// What was read of every book the library knows any reading of, whether or not a file still holds it.
    pub(crate) fn readings(&self) -> BTreeMap<BookId, Reading> {
        let connection = self.connection();
        let started: Vec<[u8; 16]> = connection
            .prepare("SELECT book_id FROM book_state UNION SELECT book_id FROM book_bookmark")
            .unwrap()
            .query_map([], |row| row.get::<_, [u8; 16]>(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        started
            .into_iter()
            .map(|book| {
                let book = BookId::try_from(book.as_slice()).unwrap();
                let state = reading_state(&connection, book).unwrap();
                let notes = bookmark_notes(&connection, book)
                    .unwrap()
                    .into_iter()
                    .map(|(page, note)| (page, note.as_str().to_owned()))
                    .collect();
                let reading = Reading {
                    page: state.and_then(|state| state.position_page),
                    furthest: state.and_then(|state| state.furthest_page),
                    is_read: state.and_then(|state| state.is_read),
                    notes,
                };
                (book, reading)
            })
            .collect()
    }

    /// Checks that each book named, and no other, holds the reading a person left in it.
    #[track_caller]
    pub(crate) fn assert_read_only(&self, numbers: &[u64]) {
        let expected = numbers
            .iter()
            .map(|number| (self.book(*number), Reading::of(self.book(*number))))
            .collect();
        assert_eq!(self.readings(), expected);
    }

    #[track_caller]
    pub(crate) fn assert_volumes(&self, expected: &[(u32, u64)]) {
        let expected: BTreeMap<String, BookId> = expected
            .iter()
            .map(|(file, number)| (volume(*file), self.book(*number)))
            .collect();
        assert_eq!(self.stored(0), expected);
    }
}

fn hex(book: BookId) -> String {
    format!("{:032x}", u128::from_be_bytes(*book.as_bytes()))
}

fn files_read(task: &ScanTask) -> Option<(u32, u32)> {
    match task {
        ScanTask::Rescanning {
            step:
                ScanStep::Running {
                    count:
                        ScanCount::Reading {
                            scanned: Some(scanned),
                            total: Some(total),
                        },
                },
            ..
        } => Some((*scanned, *total)),
        ScanTask::Rescanning { .. } | ScanTask::Adding { .. } | ScanTask::Importing { .. } => None,
    }
}

fn whole_page() -> PageRequest {
    PageRequest {
        after: None,
        size: PageSize::try_from(PageSize::MAX).unwrap(),
    }
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}
