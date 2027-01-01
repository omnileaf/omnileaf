mod android_importing;

pub use android_importing::AndroidImport;
use android_importing::FinishingScan;

use std::{
    collections::{BTreeMap, BTreeSet, btree_map},
    fs, io, mem,
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::{
        self, Arc, PoisonError,
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
    },
    time::Duration,
};

use omnileaf_db::{
    Config, Database,
    adult_content::{book_rating, set_adult_content},
    catalog::{
        AndroidTree, AppleBookmark, BookCopyCursor, BookFileId, BookFileToRemove, BookListing,
        BookToRead, Cover, LibraryRoot, MovesSoFar, NewRoot, PageDimensions, PageRequest, PageSize,
        PlaceInSeries, RelatedSeriesWanted, RootChoice, RootId, RootKind, RootLocator,
        SeriesFilter, SeriesFindings, SeriesOverview as StoredOverview, StandInKind as StoredKind,
        TreeUri, UnfinishedMoves, add_root, book_bookmarks, book_copy_after, book_file_root,
        book_to_read, bookmarked_roots, category_series_count, category_series_page,
        categoryless_series_count, categoryless_series_page, choose_root_again, cover_location,
        earlier_series, emptied_series_place, filter_choices as stored_filter_choices,
        folder_group_series_count, folder_group_series_page, folder_groups, folder_series_count,
        folder_series_page, hidden_series_count, home_root, in_one_read, library_root,
        library_roots, mark_root_available, mark_root_unavailable, missing_root_of_book,
        missing_root_of_series, missing_roots, note_root_looks_empty, number_library_stand_ins,
        number_stand_ins, page_dimensions, person_series, place_in_series, prune_stand_ins_soon,
        record_page_count, related_series, remember_root_share, remove_book_files,
        remove_books_without_files, remove_root, root_at_locator, root_book_count, root_files,
        root_share, root_was_replaced, section_series_ids, section_series_page, series_books,
        series_chapter_volumes, series_count, series_file_details, series_numberings,
        series_overview, series_page, series_people, series_place, series_sections_read,
        series_titles, series_volume, series_volumes_read, show_root_while_missing,
        shown_root_names, stand_in_numbers, store_page_dimensions, unread_books, up_next,
        visible_root_book_count, writer_series_count, writer_series_page, writerless_series_count,
        writerless_series_page, writers, written_reading_direction,
    },
    first_launch::{finish_first_launch, first_launch_finished},
    hidden_file_types::{hidden_file_types, hide_file_type, show_file_type},
    history::{
        book_reading_time, book_sessions, clear_history, days_in_a_row, hide_book_from_history,
        history_page, reading_since, reading_summary, reading_time_by_day, restore_book_to_history,
        restore_history, series_read,
    },
    library_listing::{library_listing, set_library_listing},
    library_tabs::{TabPlace, library_tabs, set_library_tabs},
    library_view::{library_view, set_library_view},
    rusqlite::Connection,
    store::{
        Changed, Clock, Store, Writer, bookmark_note, bookmark_notes, cover_picture,
        keeps_cover_picture, series_edits,
    },
};
use omnileaf_formats::Details;
use omnileaf_sync_proto::PictureName;
use tokio::{
    sync::{Mutex, MutexGuard, OwnedMutexGuard, broadcast, watch},
    task::spawn_blocking,
    time::{MissedTickBehavior, interval, timeout},
};

use crate::{
    AdultContent, AppLanguage, AskTreeStanding, BookCursor, BookFile, BookId, BookNumber,
    BookPlace, BookSessions, BooksRemoval, CategoryId, ChapterCursor, ChapterHitPage,
    ChapterVolume, ClearedBookmarks, CoversPerRowOutOfRange, CreatorSeries, DetailEdits,
    FileRemoval, FileType, FolderCursor, FolderGroupCursor, FolderGroupId, FolderGroupPage,
    FolderId, FolderPage, FolderRescan, FolderScan, FoundLibrary, HistoryCursor, HistoryMark,
    HistoryOf, HistoryPage, HistorySeries, HomeChoice, LibraryChanges, LibraryFilter,
    LibraryFilterChoices, LibraryFolder, LibraryFolderGroup, LibraryListing, LibrarySearch,
    LibrarySection, LibraryTab, LibraryView, LibraryWriter, LocalDay, LogStandIns, MissingFolder,
    Platform, ReadMark, ReadingDirection, ReadingSummary, ReadingWeek, RemovalPreview,
    RemovalReport, RemovalTarget, RescanOutcome, ResolvedBookmark, ScanProgress, SeriesBook,
    SeriesBookListing, SeriesBookPage, SeriesCursor, SeriesDetails, SeriesId, SeriesOverview,
    SeriesPage, SeriesVolume, ShareAddress, ShareLookup, StandInsAsked, StandInsFound,
    TreeStanding, UnreachableShare, UtcOffset, WriterCursor, WriterPage,
    adult_content::{AdultSeen, AdultView, Veil},
    android_imports::AndroidImports,
    bookmark_access::{AsRead, Reopened, note_bookmarks_opened},
    catalog_turns::CatalogTurns,
    describe_error,
    device_class::{IS_MOBILE, MEBIBYTE},
    file_disposal::{DisposalFailure, FileDisposal, FileFate},
    file_in_storage::{CoverAccess, FileInStorage},
    file_type::HiddenFileTypes,
    folder_scans::{self, FolderScans, ResultKept, ScanEnded, ScanId, ScanStarter},
    history::whole_seconds,
    late_books::LateBooks,
    library_book::kind_and_numbers,
    library_changes::CatalogWritten,
    library_folder::{FolderShown, folder_location, root_folder},
    library_layout::{Layout, folder_name},
    library_removal::{
        Expanded, RemovalRoot, RemovedBooks, expand, preview as removal_preview, removal_of,
    },
    library_search::{
        FoundDetail, FoundSeriesPage, ListedTitles, SearchedAt, SpellingSuggestion, StoredSearch,
        spelling_suggestion,
    },
    library_tabs::arranged,
    macos_share::share_address_in_mount_table,
    missing_folder::{MissingRoot, Places},
    moved_home::{move_home, settle_home},
    network_share::{CloudApp, unreachable_share_of},
    open_books::BookFileAt,
    opened_file::OpenedFiles,
    own_places::{OwnPlaces, PrivatePlaces, ReadersStorage},
    page_panels::PanelSessions,
    reading_pace::ReadingPaceSeen,
    reading_progress::{ReadingArrival, ReadingProgress, ReadingSaved},
    rescan::{CutShort, Refusal, Rescan, RescanWork, SeriesRenames, rescan},
    rescan_conditions::{RescanConditions, Storage},
    rescan_schedule::{Check, RescanSchedule},
    saturating_u32::saturating_u32,
    scan::{FirstScan, Unfinished, find_books_in, scan_until, walk},
    scan_counts::Uncounted,
    scan_target::{OpenRoot, Target},
    series_details::shown_details,
    series_overview::SeriesDetailSources,
    stand_ins::found,
    tree_standing::{BeingRead, TreeStandings},
    unfinished_scans::{UnfinishedScan, UnfinishedScans},
};

pub(crate) const DATABASE_FILE: &str = "library.sqlite";
pub(crate) const BACKUP_FOLDER: &str = "backups";
const FOLDERS_PER_PAGE: u16 = 50;
const WRITERS_PER_PAGE: u16 = 50;
const FOLDER_GROUPS_PER_PAGE: u16 = 50;
const SERIES_PER_PAGE: u16 = 50;
const CHAPTERS_PER_PAGE: u16 = 20;
const BOOKS_PER_PAGE: u16 = 100;
const RELATED_SERIES_SHOWN: usize = 12;
const SESSIONS_PER_PAGE: u16 = 50;
const CATALOG_WRITE_BACKLOG: usize = 16;
const SCHEDULE_CHECK_EVERY: Duration = Duration::from_mins(1);
const STORAGE_CHECK_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(target_vendor = "apple")]
const APPLE_PRIVATE_FOLDER: &str = "/private";
#[cfg(target_vendor = "apple")]
const APPLE_FOLDER_LINKED_TO_PRIVATE: &str = "var";
const MAPPED_DATABASE_BYTES: u32 = if IS_MOBILE {
    64 * MEBIBYTE
} else {
    256 * MEBIBYTE
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LibraryFolders {
    pub database: PathBuf,
    pub home: PathBuf,
    pub own: OwnPlaces,
}

impl LibraryFolders {
    #[must_use]
    pub fn with_own(self, own: OwnPlaces) -> Self {
        Self { own, ..self }
    }
}

impl From<PathBuf> for LibraryFolders {
    fn from(folder: PathBuf) -> Self {
        Self {
            database: folder.clone(),
            home: folder,
            own: OwnPlaces::default(),
        }
    }
}

pub type OpenTree = Arc<dyn Fn(&AndroidTree) -> Arc<dyn omnileaf_formats::Storage> + Send + Sync>;

/// Let go in the order listed, so whoever waits for the turn finds the other locks free.
struct RestoreGuards {
    _bookmarks: OwnedMutexGuard<()>,
    _catalog: OwnedMutexGuard<()>,
    _turn: crate::BackupTurn,
}

pub struct Library {
    pub(crate) store: Arc<Store>,
    reading: ReadingProgress,
    pub(crate) panel_sessions: Arc<PanelSessions>,
    pub(crate) reader_lifecycle: tokio::sync::Mutex<()>,
    pub(crate) recent_undo: crate::library_undo::RecentUndo,
    catalog_turns: CatalogTurns,
    unfinished_scans: UnfinishedScans,
    unfinished_moves: UnfinishedMoves,
    bookmark_change_lock: Arc<Mutex<()>>,
    schedule: sync::Mutex<RescanSchedule>,
    schedule_gate: watch::Sender<ScheduleGate>,
    learns_reading_speed: AtomicBool,
    screenshot_mode: AtomicBool,
    catalog_generation: AtomicU64,
    stand_ins_caught_up_at: AtomicU64,
    catalog_writes: broadcast::Sender<CatalogWritten>,
    folder_scans: FolderScans,
    android_imports: Arc<AndroidImports>,
    pub(crate) private_places: Arc<PrivatePlaces>,
    pub(crate) local_storage: Arc<dyn omnileaf_formats::Storage>,
    open_tree: Option<OpenTree>,
    keep_tree: Option<OpenTree>,
    tree_standings: TreeStandings,
    reading_trees: sync::Mutex<Vec<(AndroidTree, Arc<dyn omnileaf_formats::Storage>)>>,
    pub(crate) opened_files: OpenedFiles,
}

struct RescanRequest {
    removed_books: RemovedBooks,
    kept: ResultKept,
    series_renames: SeriesRenames,
    /// What the scan it finishes had left, of which it must leave less to be finished by itself in turn.
    left_before: Option<BooksLeft>,
    idle_repeats: u32,
    read_last: BTreeSet<PathBuf>,
}

/// Each asks a slow app for books not asked for yet and waits up to a minute for them, so a scan asks for no longer than ten minutes with nothing read.
const MOST_IDLE_REPEATS: u32 = 10;

impl RescanRequest {
    const UNASKED: Self = Self {
        removed_books: RemovedBooks::LeftOut,
        kept: ResultKept::Never,
        series_renames: SeriesRenames::Detect,
        left_before: None,
        idle_repeats: 0,
        read_last: BTreeSet::new(),
    };

    fn chosen_again() -> Self {
        Self {
            series_renames: SeriesRenames::Skip,
            ..Self::UNASKED
        }
    }

    fn bringing_back_under(folders: Vec<PathBuf>) -> Self {
        Self {
            removed_books: RemovedBooks::bringing_back_under(folders),
            ..Self::UNASKED
        }
    }

    fn bringing_all_back() -> Self {
        Self::bringing_back_under(vec![PathBuf::new()])
    }

    fn finishing(scan: UnfinishedScan) -> Self {
        Self {
            removed_books: scan.removed_books,
            kept: scan.kept,
            series_renames: scan.series_renames,
            left_before: Some(BooksLeft::of(scan.left, &scan.late)),
            idle_repeats: scan.idle_repeats,
            read_last: scan.late,
        }
    }

    /// Also does what a scan of the same folder left undone, whose repeat is no longer needed.
    fn taking_over(self, scan: Option<UnfinishedScan>) -> Self {
        let Some(scan) = scan else {
            return self;
        };
        Self {
            removed_books: self.removed_books.and(scan.removed_books),
            kept: self.kept.or(scan.kept),
            series_renames: match (self.series_renames, scan.series_renames) {
                (SeriesRenames::Detect, SeriesRenames::Detect) => SeriesRenames::Detect,
                _ => SeriesRenames::Skip,
            },
            left_before: self.left_before,
            idle_repeats: self.idle_repeats,
            read_last: scan.late,
        }
    }

    fn left_unfinished(&self, left: Left) -> Option<UnfinishedScan> {
        let left_now = BooksLeft::of(left.books, &left.late);
        let idle_repeats = match self.left_before {
            Some(before) if left_now >= before => return None,
            Some(before) if left_now.in_all() >= before.in_all() => {
                self.idle_repeats.saturating_add(1)
            }
            _ => 0,
        };
        (idle_repeats < MOST_IDLE_REPEATS).then(|| UnfinishedScan {
            removed_books: self.removed_books.clone(),
            kept: self.kept,
            series_renames: self.series_renames,
            left: left.books,
            idle_repeats,
            late: left.late,
            refused_by: left.refused_by,
        })
    }
}

/// How many books a scan left, fewer once it leaves fewer of the others or as many of them and fewer late ones.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct BooksLeft {
    others: u32,
    late: u32,
}

impl BooksLeft {
    fn of(others: u32, late: &BTreeSet<PathBuf>) -> Self {
        Self {
            others,
            late: saturating_u32(late.len()),
        }
    }

    const fn in_all(self) -> u32 {
        self.others.saturating_add(self.late)
    }
}

/// The books a scan left unread, and the storage to wait for when that refused to be read.
struct Left {
    books: u32,
    late: BTreeSet<PathBuf>,
    refused_by: Option<Arc<dyn omnileaf_formats::Storage>>,
}

impl Left {
    const fn unlisted(late: BTreeSet<PathBuf>) -> Self {
        Self::by_giving_way(u32::MAX, late)
    }

    const fn by_giving_way(books: u32, late: BTreeSet<PathBuf>) -> Self {
        Self {
            books,
            late,
            refused_by: None,
        }
    }
}

/// A folder's turn to be read, with the lock that lets no other scan run beside it.
struct Reading<'a> {
    turn: BeingRead<'a>,
    scanning: MutexGuard<'a, ()>,
}

struct RootFiles {
    storage: Arc<dyn omnileaf_formats::Storage>,
    folder: PathBuf,
}

impl RootFiles {
    fn nearest_folder(&self, folder: &Path) -> PathBuf {
        folder
            .ancestors()
            .find(|candidate| self.holds_folder(candidate))
            .unwrap_or_else(|| Path::new(""))
            .to_path_buf()
    }

    fn holds_folder(&self, folder: &Path) -> bool {
        matches!(
            self.storage.details(&self.folder.join(folder)),
            Ok(Details::Folder { .. })
        )
    }
}

fn open_root(
    local: &Arc<dyn omnileaf_formats::Storage>,
    open_tree: Option<&OpenTree>,
    locator: &RootLocator,
) -> Option<(Arc<dyn omnileaf_formats::Storage>, PathBuf)> {
    let storage = match locator {
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => Arc::clone(local),
        RootLocator::AndroidTree(tree) => open_tree?(tree),
    };
    Some((storage, root_folder(locator)))
}

#[derive(Clone, Copy, Default)]
struct ScheduleGate {
    is_on: bool,
    is_book_open: bool,
}

impl ScheduleGate {
    fn is_open(self) -> bool {
        self.is_on && !self.is_book_open
    }
}

#[derive(Debug, thiserror::Error)]
pub enum LibraryError {
    #[error("create the library folder {}", path.display())]
    CreateFolder {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("read folder {}", path.display())]
    FolderUnreadable {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("read on in folder {}, which answers nothing any more, with {unread} books left", path.display())]
    FolderFellSilent { path: PathBuf, unread: u32 },
    #[error("read on in folder {}, whose storage still waits for an earlier read, with {left} books left", path.display())]
    FolderReadsRefused {
        path: PathBuf,
        unread: u32,
        left: u32,
        late: BTreeSet<PathBuf>,
    },
    #[error("library folder {id} isn't in the library")]
    FolderNotFound { id: FolderId },
    #[error("series {id} isn't in the library")]
    SeriesNotFound { id: SeriesId },
    #[error("show a series by a page that has changed or left it since it was listed")]
    CoverPageGone,
    #[error("save a detail submission whose editor or revision is no longer available")]
    DetailSubmissionUnavailable,
    #[error("remove tags from series {id}, whose tags changed since the editor read them")]
    TagsChanged { id: SeriesId },
    #[error("keep a bookmark note without NUL characters")]
    BookmarkNoteContainsNul,
    #[error("keep a bookmark note on a page within the backup format limit")]
    BookmarkNotePageOutOfRange,
    #[error("change bookmarks for a library that has been replaced")]
    BookmarkChangeUnavailable,
    #[error("access a bookmark note while Screenshot mode is on")]
    BookmarkNotesUnavailable,
    #[error("book {id} isn't in the library")]
    BookNotFound { id: BookId },
    #[error("hide the files like book {id}, whose type the library reads")]
    FileTypeRead { id: BookId },
    #[error("hide {file_type} files, a type the library reads and so keeps")]
    ReadTypeKept { file_type: FileType },
    #[error("move library folder {id} to a folder the library already reads")]
    FolderAlreadyInLibrary { id: FolderId },
    #[error("queue an Android folder already being imported")]
    AndroidImportAlreadyQueued,
    #[error("the Android folder import was cancelled")]
    AndroidImportCancelled,
    #[error("remove library folder {id}, the home folder the library always keeps")]
    HomeFolderKept { id: FolderId },
    #[error("search for {chars} characters, more than the {max} a search reads")]
    SearchTooLong { chars: usize, max: u16 },
    #[error("continue a list from a page cursor given out for another list or listing")]
    CursorForAnotherList,
    #[error("reach the library database")]
    Database(#[source] omnileaf_db::Error),
    #[error("read the library view this device stored")]
    StoredView(#[source] CoversPerRowOutOfRange),
    #[error("run blocking library work")]
    Interrupted(#[from] tokio::task::JoinError),
    #[error("reach the task that saves reading progress, which has stopped")]
    ReadingStopped,
}

impl LibraryError {
    #[must_use]
    pub const fn is_book_open(&self) -> bool {
        matches!(
            self,
            Self::Database(omnileaf_db::Error::PortableBackupReaderOpen)
        )
    }

    /// Which length or emptiness limit a name or text broke, so each can be told apart from a database failure.
    #[must_use]
    pub const fn name_limit(&self) -> Option<NameLimit> {
        match self {
            Self::Database(omnileaf_db::Error::NameTooLong) => Some(NameLimit::NameTooLong),
            Self::Database(omnileaf_db::Error::NameEmpty) => Some(NameLimit::NameEmpty),
            Self::Database(
                omnileaf_db::Error::TextTooLong | omnileaf_db::Error::BookmarkNoteTooLong,
            ) => Some(NameLimit::TextTooLong),
            _ => None,
        }
    }

    #[must_use]
    pub fn was_written_by_a_newer_version(&self) -> bool {
        matches!(self, Self::Database(omnileaf_db::Error::NewerSchema { .. }))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NameLimit {
    NameTooLong,
    NameEmpty,
    /// A summary, or a list of people or tags, past its length limit.
    TextTooLong,
}

struct LinkedRoot {
    id: RootId,
    replaced: bool,
    kind: RootKind,
    is_new: bool,
}

pub(crate) struct BookToOpen {
    pub(crate) found: BookToRead,
    pub(crate) place: PlaceInSeries,
    pub(crate) earlier_series: Vec<omnileaf_sync_proto::SeriesId>,
}

pub(crate) fn veil_of(connection: &Connection, book: BookId) -> Result<Veil, omnileaf_db::Error> {
    let Some(rating) = book_rating(connection, book.0)? else {
        return Ok(Veil::Absent);
    };
    Ok(AdultSeen::stored_setting(connection)?.veil(rating))
}

impl Library {
    /// Writes a backup into `out` once the page being read is saved, so the backup holds it.
    pub async fn export_backup<W: std::io::Write + Send + 'static>(
        &self,
        making: crate::BackupMaking,
        out: W,
    ) -> Result<crate::ExportedBackup<W>, LibraryError> {
        self.reading.save_now().await?;
        let _turn = crate::library_backup::take_backup_turn().await;
        Ok(self.store.export_backup(making, out).await?)
    }

    /// Writes a backup sealed with a password, as `export_backup` does, for a copy that leaves the device.
    pub async fn export_sealed_backup<W: std::io::Write + Send + 'static>(
        &self,
        making: crate::BackupMaking,
        password: impl std::borrow::Borrow<crate::BackupPassword> + Send + Sync + 'static,
        out: W,
    ) -> Result<crate::ExportedBackup<W>, LibraryError> {
        self.reading.save_now().await?;
        let _turn = crate::library_backup::take_backup_turn().await;
        Ok(self
            .store
            .export_sealed_backup(making, password, out)
            .await?)
    }

    /// Waits for a backup being written to finish, so a restore never fails because a job was backing up.
    pub async fn restore_backup(&self, backup: crate::LibraryBackup) -> Result<(), LibraryError> {
        let guards = self.restore_guards().await;
        if self.schedule_gate.borrow().is_book_open {
            return Err(omnileaf_db::Error::PortableBackupReaderOpen.into());
        }
        self.replace_with(backup, guards).await
    }

    /// Restores `backup`, failing only when the library was left as it was: whatever goes wrong after the commit is logged instead.
    async fn replace_with(
        &self,
        backup: crate::LibraryBackup,
        guards: RestoreGuards,
    ) -> Result<(), LibraryError> {
        crate::library_backup::note_restore_begun();
        let committed = Arc::new(AtomicBool::new(false));
        let noted = Arc::clone(&committed);
        let note = self.backup_committed(&backup, guards, move || {
            noted.store(true, Ordering::SeqCst);
        });
        if let Err(error) = self.reading.restore_backup(backup.0, note).await {
            if !committed.load(Ordering::SeqCst) {
                return Err(error);
            }
            tracing::warn!(error = %crate::describe_error(&error), "report a restore that committed");
        }
        self.note_catalog_written();
        Ok(())
    }

    /// The id of the last marked restore this library went through on this device, which tells whether one the app never saw end did.
    pub async fn last_marked_restore(&self) -> Result<Option<crate::RestoreId>, LibraryError> {
        Ok(self.store.last_marked_restore().await?)
    }

    /// Writes a backup of the library as it is, hands it to `keep` and only once that kept it restores `backup` over it, all in one turn, so the safety copy is exactly the library the restore replaced.
    pub async fn restore_backup_keeping<K, E, Kept>(
        &self,
        backup: crate::LibraryBackup,
        making: crate::BackupMaking,
        keep: impl FnOnce(crate::SafetyCopy) -> Kept,
    ) -> Result<crate::Restored<K>, crate::RestoreRefused<K, E>>
    where
        Kept: Future<Output = Result<K, E>>,
    {
        self.restore_backup_keeping_sessions(backup, making, None, keep)
            .await
    }

    /// Restores as `restore_backup_keeping` does, its safety copy keeping only the newest `most_sessions` sessions when given, fewer than the format allows.
    pub(crate) async fn restore_backup_keeping_sessions<K, E, Kept>(
        &self,
        backup: crate::LibraryBackup,
        making: crate::BackupMaking,
        most_sessions: Option<usize>,
        keep: impl FnOnce(crate::SafetyCopy) -> Kept,
    ) -> Result<crate::Restored<K>, crate::RestoreRefused<K, E>>
    where
        Kept: Future<Output = Result<K, E>>,
    {
        use crate::RestoreRefused as Refused;
        if let Err(error) = self.reading.save_now().await {
            return Err(Refused::NotExported(error, Box::new(backup)));
        }
        let guards = self.restore_guards().await;
        let is_reading = match self.reading.is_reading().await {
            Ok(is_reading) => is_reading,
            Err(error) => return Err(Refused::NotExported(error, Box::new(backup))),
        };
        if is_reading || self.schedule_gate.borrow().is_book_open {
            return Err(Refused::BookOpen(Box::new(backup)));
        }
        let safety_copy = match self.export_safety_copy(making, most_sessions).await {
            Ok(exported) => crate::SafetyCopy {
                bytes: exported.out,
                history_left_out: exported.history_left_out,
                covers_left_out: exported.covers_left_out,
            },
            Err(error) => return Err(Refused::NotExported(error.into(), Box::new(backup))),
        };
        let history_left_out = safety_copy.history_left_out;
        let covers_left_out = safety_copy.covers_left_out;
        if let Err(error) = crate::library_backup::checked_backup(&safety_copy.bytes, None) {
            return Err(Refused::NotExported(error, Box::new(backup)));
        }
        let kept = match keep(safety_copy).await {
            Ok(kept) => kept,
            Err(error) => return Err(Refused::NotKept(error, Box::new(backup))),
        };
        let folders = backup.folders().to_vec();
        if let Err(error) = self.replace_with(backup, guards).await {
            return Err(Refused::Failed(error, kept));
        }
        Ok(crate::Restored {
            kept,
            folders,
            history_left_out,
            covers_left_out,
        })
    }

    async fn restore_guards(&self) -> RestoreGuards {
        RestoreGuards {
            _turn: crate::library_backup::take_backup_turn().await,
            _catalog: self.catalog_turns.take_owned().await,
            _bookmarks: Arc::clone(&self.bookmark_change_lock).lock_owned().await,
        }
    }

    fn backup_committed(
        &self,
        backup: &crate::LibraryBackup,
        guards: RestoreGuards,
        note: impl FnOnce() + Send + 'static,
    ) -> impl FnOnce() + Send + 'static {
        let hides_adult = backup.0.hides_adult();
        let scans = self.folder_scans.clone();
        let end_undo = self.recent_undo.end_session_on_commit();
        move || {
            let _guards = guards;
            note();
            end_undo();
            scans.adult_hiding_set(hides_adult);
        }
    }

    async fn export_safety_copy(
        &self,
        making: crate::BackupMaking,
        most_sessions: Option<usize>,
    ) -> Result<crate::ExportedBackup<Vec<u8>>, omnileaf_db::Error> {
        match most_sessions {
            Some(most) => {
                self.store
                    .export_backup_keeping_sessions(making, Vec::new(), most)
                    .await
            }
            None => self.store.export_backup(making, Vec::new()).await,
        }
    }

    /// Writes a copy of the library for the person to keep, sealed when a password is given, and reads it back whole with that password, so a copy that would not restore is never handed on.
    pub async fn export_checked_copy(
        &self,
        making: crate::BackupMaking,
        password: Option<crate::BackupPassword>,
    ) -> Result<Vec<u8>, LibraryError> {
        let password = password.map(std::sync::Arc::new);
        let bytes = match &password {
            Some(password) => {
                self.export_sealed_backup(making, std::sync::Arc::clone(password), Vec::new())
                    .await?
                    .out
            }
            None => self.export_backup(making, Vec::new()).await?.out,
        };
        crate::library_backup::checked_backup(&bytes, password.as_deref())?;
        Ok(bytes)
    }

    /// Saves the page reading reached without ending the reading, so a backup read from the library's file holds it.
    pub async fn save_reading(&self) -> Result<(), LibraryError> {
        self.reading.save_now().await
    }

    /// The preview of a backup as this device may tell it, with no count while 18+ series are left out here or were hidden in the backup.
    pub async fn restore_preview(
        &self,
        backup: &crate::LibraryBackup,
    ) -> Result<crate::RestorePreview, LibraryError> {
        let tells_counts = self.tells_counts().await?;
        let newest = self.store.newest_reading_at_ms().await?;
        Ok(backup.restore_preview(tells_counts, newest))
    }

    /// Whether a count may be told, which it may not while Hide or Screenshot mode leaves 18+ series out, since any count could tell that some are there.
    pub async fn tells_counts(&self) -> Result<bool, LibraryError> {
        Ok(!self.adult_view().await?.leaves_out_adult_series())
    }

    /// The linked folders among `folders` that no folder of this library matches by name and place, so a card can ask for them to be linked again.
    pub async fn folders_to_link(
        &self,
        folders: &[crate::BackupFolder],
    ) -> Result<Vec<crate::BackupFolder>, LibraryError> {
        let linked = self.store.folder_hints().await?;
        let mut matches = BTreeMap::<_, usize>::new();
        for here in &linked {
            *matches
                .entry((here.name.as_str(), here.place.as_str()))
                .or_default() += 1;
        }
        Ok(folders
            .iter()
            .filter(|folder| folder.kind == crate::BackupFolderKind::Linked)
            .filter(|folder| {
                let Some(remaining) =
                    matches.get_mut(&(folder.name.as_str(), folder.place.as_str()))
                else {
                    return true;
                };
                if *remaining == 0 {
                    return true;
                }
                *remaining -= 1;
                false
            })
            .cloned()
            .collect())
    }

    #[tracing::instrument(skip_all)]
    pub async fn open(
        folders: impl Into<LibraryFolders>,
        clock: impl Clock,
    ) -> Result<Self, LibraryError> {
        let LibraryFolders {
            database,
            home,
            own,
        } = folders.into();
        let config = Config {
            path: database.join(DATABASE_FILE),
            backup_dir: home.join(BACKUP_FOLDER),
            mmap_size_bytes: MAPPED_DATABASE_BYTES,
        };
        let folders = [database, home.clone()];
        let (database, private_places) = spawn_blocking(move || {
            for folder in folders {
                fs::create_dir_all(&folder).map_err(|source| LibraryError::CreateFolder {
                    path: folder,
                    source,
                })?;
            }
            Ok::<_, LibraryError>((Database::open(&config)?, Arc::new(own.private_resolved())))
        })
        .await??;
        let store = Arc::new(Store::new(database, clock));
        let library = Self {
            reading: ReadingProgress::start(Arc::clone(&store)),
            panel_sessions: Arc::default(),
            reader_lifecycle: tokio::sync::Mutex::default(),
            recent_undo: crate::library_undo::RecentUndo::default(),
            store,
            catalog_turns: CatalogTurns::default(),
            unfinished_scans: UnfinishedScans::default(),
            unfinished_moves: UnfinishedMoves::default(),
            bookmark_change_lock: Arc::new(Mutex::new(())),
            schedule: sync::Mutex::default(),
            schedule_gate: watch::Sender::new(ScheduleGate::default()),
            learns_reading_speed: AtomicBool::new(true),
            screenshot_mode: AtomicBool::new(false),
            catalog_generation: AtomicU64::new(0),
            stand_ins_caught_up_at: AtomicU64::new(u64::MAX),
            catalog_writes: broadcast::Sender::new(CATALOG_WRITE_BACKLOG),
            folder_scans: FolderScans::default(),
            android_imports: Arc::default(),
            local_storage: Arc::new(ReadersStorage(Arc::clone(&private_places))),
            private_places,
            open_tree: None,
            keep_tree: None,
            tree_standings: TreeStandings::default(),
            reading_trees: sync::Mutex::default(),
            opened_files: OpenedFiles::default(),
        };
        library.set_home(home).await?;
        library.store.database().write(prune_stand_ins_soon).await?;
        let adult = library.adult_content().await?;
        library.folder_scans.adult_hiding_set(adult.hides_adult());
        Ok(library)
    }

    #[must_use]
    pub fn reading_trees_with(self, open: OpenTree) -> Self {
        Self {
            open_tree: Some(open),
            ..self
        }
    }

    /// Opens the trees the library keeps for reading, which may trust what they listed once for longer than a scan's tree does.
    #[must_use]
    pub fn keeping_trees_with(self, keep: OpenTree) -> Self {
        Self {
            keep_tree: Some(keep),
            ..self
        }
    }

    /// Asks after a tree that can't be read, so its problem names what became of it.
    #[must_use]
    pub fn asking_after_trees_with(self, ask: AskTreeStanding) -> Self {
        Self {
            tree_standings: TreeStandings::asking_with(ask),
            ..self
        }
    }

    #[tracing::instrument(skip_all)]
    pub async fn choose_home_tree(&self, tree: &AndroidTree) -> Result<HomeChoice, LibraryError> {
        self.readable_tree(tree).await?;
        let home = self.store.database().read(home_root).await?;
        Ok(match home.map(|home| home.locator) {
            Some(RootLocator::AndroidTree(current)) if current.uri() == tree.uri() => {
                HomeChoice::Current
            }
            _ => HomeChoice::Empty,
        })
    }

    #[tracing::instrument(skip_all)]
    pub async fn move_home_to_tree(&self, tree: AndroidTree) -> Result<FolderId, LibraryError> {
        self.readable_tree(&tree).await?;
        let _scanning = self.catalog_turns.take().await;
        let added_at_ms = self.now_ms();
        let home = RootLocator::AndroidTree(tree);
        let id = self
            .store
            .database()
            .write(move |transaction| {
                let id = move_home(transaction, &home, added_at_ms)?;
                mark_root_available(transaction, id)?;
                Ok(id)
            })
            .await?;
        self.note_catalog_written();
        Ok(FolderId(id))
    }

    async fn readable_tree(&self, tree: &AndroidTree) -> Result<(), LibraryError> {
        let locator = RootLocator::AndroidTree(tree.clone());
        let Some(files) = self.files_of(&locator) else {
            return Err(LibraryError::FolderUnreadable {
                path: root_folder(&locator),
                source: io::ErrorKind::Unsupported.into(),
            });
        };
        let folder = files.folder.clone();
        spawn_blocking(move || files.storage.entries(&files.folder))
            .await?
            .map_err(|source| LibraryError::FolderUnreadable {
                path: folder,
                source,
            })?;
        Ok(())
    }

    pub async fn add_folder(
        &self,
        folder: impl Into<RootLocator>,
    ) -> Result<FolderScan, LibraryError> {
        let (_, added) = self.add_folder_kept(folder.into(), ScanStarter::App).await;
        Ok(self.counts_told(added?))
    }

    pub(crate) async fn add_dropped_folder(
        &self,
        folder: PathBuf,
    ) -> Result<FolderScan, LibraryError> {
        let (_, added) = self
            .add_folder_kept(folder.into(), ScanStarter::DroppedFolder)
            .await;
        Ok(self.counts_told(added?))
    }

    pub async fn add_folder_followed(
        &self,
        folder: impl Into<RootLocator>,
        kept: ResultKept,
    ) -> ScanEnded {
        let (scan, added) = self
            .add_folder_kept(folder.into(), ScanStarter::Page(kept))
            .await;
        ScanEnded::of(scan, &added)
    }

    async fn add_folder_kept(
        &self,
        folder: RootLocator,
        starter: ScanStarter,
    ) -> (ScanId, Result<FolderScan, LibraryError>) {
        let scan = self.folder_scans.start(starter.adding(), starter.kept());
        let id = scan.id();
        let read = folder.clone();
        let added =
            Box::pin(self.read_added_folder(folder, starter, |progress| scan.step(&progress)))
                .await;
        self.let_reading_tree_go(&read);
        scan.added(&added);
        (id, added)
    }

    #[tracing::instrument(skip_all, fields(folder))]
    async fn read_added_folder(
        &self,
        folder: RootLocator,
        starter: ScanStarter,
        mut on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<FolderScan, LibraryError> {
        let locator = self.folder_to_read(folder).await?;
        let folder = root_folder(&locator);
        tracing::Span::current().record("folder", tracing::field::display(folder.display()));
        let Some(files) = self.files_of(&locator) else {
            return Err(LibraryError::FolderUnreadable {
                path: folder,
                source: io::ErrorKind::Unsupported.into(),
            });
        };
        let _scanning = self.catalog_turns.take().await;
        on_progress(ScanProgress::Adding {
            name: folder_name(&folder),
            location: folder_location(&locator),
        });
        on_progress(ScanProgress::Finding { found: 0 });
        let standing_before = self.standing_before_scan(&locator).await;
        let storage = Arc::clone(&files.storage);
        let finding = find_books_in(
            Arc::clone(&storage),
            files.folder.clone(),
            self.saved_panels().await?,
            &mut on_progress,
        );
        let layout = self
            .unless_wanted_from_silent(&storage, finding)
            .await
            .unwrap_or_else(|| {
                Err(LibraryError::FolderUnreadable {
                    path: files.folder.clone(),
                    source: io::ErrorKind::TimedOut.into(),
                })
            })?;
        let LinkedRoot {
            id: root,
            replaced,
            kind,
            is_new,
        } = self.link(locator.clone()).await?;
        let offers_order = !matches!(starter, ScanStarter::DroppedFolder) || is_new;
        let linked = (kind == RootKind::Linked && offers_order).then_some(FolderId(root));
        let target = self.target(root, RootKind::Linked, files).await?;
        if replaced || !is_new {
            let result = self
                .rescan_folder_added_again(target, layout, on_progress)
                .await?;
            let changes = match (result.cut_short, result.outcome) {
                (Some(cut_short), _) => {
                    self.note_cut_short(root, &cut_short, None).await?;
                    Some(crate::FileChanges {
                        unreadable_books: Some(cut_short.unread()),
                        ..crate::FileChanges::default()
                    })
                }
                (None, outcome) => {
                    self.note_availability(root, &locator, None, standing_before, &outcome)
                        .await?;
                    match outcome {
                        RescanOutcome::Rescanned(changes) => Some(changes),
                        RescanOutcome::Unreachable | RescanOutcome::FoundEmpty => None,
                    }
                }
            };
            self.note_catalog_written();
            let (changes, series, books) = if let Some(changes) = changes {
                let (series, books) = self
                    .store
                    .database()
                    .read(move |connection| {
                        Ok((
                            folder_series_count(connection, root, &SeriesFilter::NONE)?,
                            root_book_count(connection, root)?,
                        ))
                    })
                    .await?;
                (changes, series, books)
            } else {
                (crate::FileChanges::default(), 0, 0)
            };
            return Ok(FolderScan {
                folder: linked,
                name: folder_name(&folder),
                series: Some(series),
                books: Some(books),
                unreadable_books: changes.unreadable_books,
                unsupported_books: changes.unsupported_books,
                unreadable_folders: changes.unreadable_folders,
                skipped_types: result.skipped_types,
            });
        }
        let found = self
            .scan_unless_wanted(target, layout, starter.kept(), || false, on_progress)
            .await?;
        Ok(FolderScan {
            folder: linked,
            ..found
        })
    }

    pub async fn folders(&self, after: Option<FolderCursor>) -> Result<FolderPage, LibraryError> {
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(FOLDERS_PER_PAGE)?,
        };
        let page = self
            .store
            .database()
            .read(move |connection| library_roots(connection, &request))
            .await?;
        Ok(FolderPage {
            folders: page.items.into_iter().map(LibraryFolder::from).collect(),
            next: page.next.map(FolderCursor),
        })
    }

    /// The numbers Screenshot mode shows for the names asked about: every name the library holds is numbered first, in one batch per kind whenever the catalog has changed, and a name it does not hold is numbered in the batch that asks for it.
    pub async fn stand_in_numbers(
        &self,
        asked: Vec<StandInsAsked>,
    ) -> Result<Vec<StandInsFound>, LibraryError> {
        let generation = self.catalog_generation.load(Ordering::Acquire);
        let is_caught_up = self.stand_ins_caught_up_at.load(Ordering::Acquire) == generation;
        let found = self
            .store
            .database()
            .write(move |transaction| {
                if !is_caught_up {
                    number_library_stand_ins(transaction, &StoredKind::HELD_BY_THE_LIBRARY)?;
                }
                asked
                    .into_iter()
                    .map(|asked| {
                        number_stand_ins(transaction, asked.kind.into(), &asked.names)?;
                        let numbered =
                            stand_in_numbers(transaction, asked.kind.into(), &asked.names)?;
                        Ok(found(asked.kind, numbered))
                    })
                    .collect::<Result<Vec<_>, omnileaf_db::Error>>()
            })
            .await?;
        self.stand_ins_caught_up_at
            .store(generation, Ordering::Release);
        Ok(found)
    }

    /// Stand-ins for the names a report's log lines can hold: the library's series and its folders.
    pub async fn log_stand_ins(&self) -> Result<LogStandIns, LibraryError> {
        let (series, folders) = self
            .store
            .database()
            .write(|transaction| {
                number_library_stand_ins(transaction, &[StoredKind::Series, StoredKind::Folder])?;
                let titles = series_titles(transaction)?;
                let ids: Vec<String> = titles.iter().map(|series| series.id.to_string()).collect();
                let series_numbers = stand_in_numbers(transaction, StoredKind::Series, &ids)?;
                let roots = shown_root_names(transaction)?;
                let folder_numbers = stand_in_numbers(transaction, StoredKind::Folder, &roots)?;
                let series = titles
                    .into_iter()
                    .zip(ids)
                    .filter_map(|(series, id)| {
                        series_numbers
                            .iter()
                            .find(|numbered| numbered.name == id)
                            .map(|numbered| (numbered.number, series.title))
                    })
                    .collect::<Vec<_>>();
                let folders = folder_numbers
                    .into_iter()
                    .map(|numbered| (numbered.number, numbered.name))
                    .collect::<Vec<_>>();
                Ok((series, folders))
            })
            .await?;
        Ok(LogStandIns::new(series, folders))
    }

    pub async fn series(
        &self,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((series_page(connection, &listing, &request)?, adult))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    /// Where a series stands among those a section lists, or would if the filter let it through; absent for one the library no longer knows.
    pub async fn place_in_section(
        &self,
        section: LibrarySection,
        series: SeriesId,
        listing: LibraryListing,
    ) -> Result<Option<u32>, LibraryError> {
        let Some(section) = section.stored() else {
            return Ok(None);
        };
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                series_place(connection, &section, &listing, series.0)
            })
            .await?)
    }

    /// The ids of the series a section lists through the filter, without those not connected, in no order a reader chose.
    #[tracing::instrument(skip_all)]
    pub async fn section_series_ids(
        &self,
        section: LibrarySection,
        filter: LibraryFilter,
    ) -> Result<Vec<SeriesId>, LibraryError> {
        let Some(section) = section.stored() else {
            return Ok(Vec::new());
        };
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        let ids = self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                section_series_ids(connection, &section, &filter)
            })
            .await?;
        Ok(ids.into_iter().map(SeriesId).collect())
    }

    /// The first `rows` series a section lists, in one page.
    pub async fn section_through(
        &self,
        section: LibrarySection,
        rows: u32,
        listing: LibraryListing,
    ) -> Result<SeriesPage, LibraryError> {
        let Some(section) = section.stored() else {
            return Ok(SeriesPage {
                series: Vec::new(),
                next: None,
            });
        };
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: None,
            size: PageSize::through(rows),
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    section_series_page(connection, &section, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn folder_series(
        &self,
        folder: FolderId,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    folder_series_page(connection, folder.0, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn folder_series_count(
        &self,
        folder: FolderId,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                folder_series_count(connection, folder.0, &filter)
            })
            .await?)
    }

    pub async fn folder_groups(
        &self,
        after: Option<FolderGroupCursor>,
    ) -> Result<FolderGroupPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(FOLDER_GROUPS_PER_PAGE)?,
        };
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let page = folder_groups(connection, &request, adult_seen.hiding(connection)?)?;
                let mut folder_names = BTreeMap::new();
                let mut groups = Vec::with_capacity(page.items.len());
                for summary in page.items {
                    let folder_name = match folder_names.entry(summary.group.root) {
                        btree_map::Entry::Occupied(entry) => entry.into_mut(),
                        btree_map::Entry::Vacant(entry) => {
                            let locator = library_root(connection, summary.group.root)?.locator;
                            entry.insert(folder_name(&root_folder(&locator)))
                        }
                    };
                    groups.push(LibraryFolderGroup::new(summary, folder_name.clone()));
                }
                Ok(FolderGroupPage {
                    groups,
                    next: page.next.map(FolderGroupCursor),
                })
            })
            .await?)
    }

    pub async fn folder_group_series(
        &self,
        group: FolderGroupId,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    folder_group_series_page(connection, &group.0, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn folder_group_series_count(
        &self,
        group: FolderGroupId,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                folder_group_series_count(connection, &group.0, &filter)
            })
            .await?)
    }

    pub async fn writers(&self, after: Option<WriterCursor>) -> Result<WriterPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(WRITERS_PER_PAGE)?,
        };
        let page = self
            .store
            .database()
            .read(move |connection| writers(connection, &request, adult_seen.hiding(connection)?))
            .await?;
        Ok(WriterPage {
            writers: page.items.into_iter().map(LibraryWriter::from).collect(),
            next: page.next.map(WriterCursor),
        })
    }

    pub async fn writer_series(
        &self,
        writer: String,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    writer_series_page(connection, &writer, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn writer_series_count(
        &self,
        writer: String,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                writer_series_count(connection, &writer, &filter)
            })
            .await?)
    }

    /// Counts the series each of the writers has in the library through the filter, in the order asked, in one read.
    pub async fn writer_series_counts(
        &self,
        writers: Vec<String>,
        filter: LibraryFilter,
    ) -> Result<Vec<u32>, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                writers
                    .iter()
                    .map(|writer| writer_series_count(connection, writer, &filter))
                    .collect()
            })
            .await?)
    }

    /// Counts the series each of the folders holds through the filter, in the order asked, in one read.
    pub async fn folder_series_counts(
        &self,
        folders: Vec<FolderId>,
        filter: LibraryFilter,
    ) -> Result<Vec<u32>, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                folders
                    .iter()
                    .map(|folder| folder_series_count(connection, folder.0, &filter))
                    .collect()
            })
            .await?)
    }

    pub async fn writerless_series(
        &self,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    writerless_series_page(connection, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn writerless_series_count(
        &self,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                writerless_series_count(connection, &filter)
            })
            .await?)
    }

    pub async fn folder_book_count(&self, id: FolderId) -> Result<u32, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| root_book_count(connection, id.0))
            .await?)
    }

    pub async fn folder_visible_book_count(&self, id: FolderId) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                visible_root_book_count(connection, id.0, adult_seen.hiding(connection)?)
            })
            .await?)
    }

    pub async fn filter_choices(&self) -> Result<LibraryFilterChoices, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let (stored, adult, knows_speed) = self
            .store
            .database()
            .read(move |connection| {
                let view = adult_seen.view(connection)?;
                let knows_speed = pace_seen.known(connection)?.is_some();
                Ok((
                    stored_filter_choices(connection, view.hiding())?,
                    view,
                    knows_speed,
                ))
            })
            .await?;
        Ok(LibraryFilterChoices::new(stored, adult, knows_speed))
    }

    pub async fn category_series(
        &self,
        category: CategoryId,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let Some(category) = category.stored() else {
            return Ok(SeriesPage {
                series: Vec::new(),
                next: None,
            });
        };
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    category_series_page(connection, category, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn categoryless_series(
        &self,
        listing: LibraryListing,
        after: Option<SeriesCursor>,
    ) -> Result<SeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        let page = self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &listing.filter.smart)?;
                let listing = listing.at(now_ms, adult, seconds_per_page);
                Ok((
                    categoryless_series_page(connection, &listing, &request)?,
                    adult,
                ))
            })
            .await?;
        Ok(SeriesPage::new(page.0, page.1.setting()))
    }

    pub async fn categoryless_series_count(
        &self,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                categoryless_series_count(connection, &filter)
            })
            .await?)
    }

    pub async fn category_series_count(
        &self,
        category: CategoryId,
        filter: LibraryFilter,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let Some(category) = category.stored() else {
            return Ok(0);
        };
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                category_series_count(connection, category, &filter)
            })
            .await?)
    }

    pub async fn series_count(&self, filter: LibraryFilter) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &filter.smart)?;
                let filter = filter.at(now_ms, adult_seen.view(connection)?, seconds_per_page);
                series_count(connection, &filter)
            })
            .await?)
    }

    pub async fn search(
        &self,
        search: LibrarySearch,
        after: Option<SeriesCursor>,
        detail: FoundDetail,
    ) -> Result<FoundSeriesPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SERIES_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &search.filter.smart)?;
                let search = StoredSearch::parse(&search, now_ms, adult, seconds_per_page)?;
                in_one_read(connection, |connection| {
                    let page = search.page(connection, &request, detail)?;
                    let findings = match detail {
                        FoundDetail::Reasons => search.findings(connection, &page.items)?,
                        FoundDetail::TitlesOnly => {
                            vec![SeriesFindings::default(); page.items.len()]
                        }
                    };
                    Ok(FoundSeriesPage::new(page, findings, adult.setting()))
                })
            })
            .await?)
    }

    pub async fn search_chapters(
        &self,
        search: LibrarySearch,
        after: Option<ChapterCursor>,
    ) -> Result<ChapterHitPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(CHAPTERS_PER_PAGE)?,
        };
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &search.filter.smart)?;
                StoredSearch::parse(&search, now_ms, adult, seconds_per_page)?.chapters(
                    connection,
                    &request,
                    adult.setting(),
                )
            })
            .await?)
    }

    pub async fn spelling_suggestion(
        &self,
        search: LibrarySearch,
        listed: ListedTitles,
    ) -> Result<Option<SpellingSuggestion>, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let seconds_per_page = pace_seen.needed_by(connection, &search.filter.smart)?;
                spelling_suggestion(
                    connection,
                    &search,
                    listed,
                    adult_seen.view(connection)?,
                    SearchedAt {
                        now_ms,
                        seconds_per_page,
                    },
                )
            })
            .await?)
    }

    pub async fn search_count(&self, search: LibrarySearch) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let pace_seen = self.pace_seen();
        let now_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let adult = adult_seen.view(connection)?;
                let seconds_per_page = pace_seen.needed_by(connection, &search.filter.smart)?;
                StoredSearch::parse(&search, now_ms, adult, seconds_per_page)?.count(connection)
            })
            .await?)
    }

    pub async fn series_overview(&self, id: SeriesId) -> Result<SeriesOverview, LibraryError> {
        self.save_reading_before_reading().await;
        let series = id.0;
        let adult = self.adult_view().await?;
        let related_wanted = RelatedSeriesWanted {
            limit: RELATED_SERIES_SHOWN,
            leaves_out_adult: adult.leaves_out_adult_series(),
            counts_age_ratings: adult.setting().counts_age_ratings,
        };
        let found = self
            .store
            .database()
            .read(move |connection| {
                let snapshot = connection.unchecked_transaction()?;
                let connection = &snapshot;
                let Some(overview) = series_overview(connection, series)? else {
                    return Ok(None);
                };
                let files = series_file_details(connection, series)?;
                let edits = series_edits(connection, series)?;
                let sources = SeriesDetailSources::of(&overview, &files, &edits);
                let mut details = shown_details(files, series_people(connection, series)?, &edits);
                details.tags =
                    omnileaf_db::catalog::merge_series_tags(connection, series, details.tags)?;
                Ok(Some((
                    overview,
                    up_next(connection, series)?,
                    details,
                    sources,
                    series_numberings(connection, series)?,
                    series_volumes_read(connection, series)?,
                    series_sections_read(connection, series)?,
                    earlier_series(connection, series)?,
                    related_series(connection, series, related_wanted)?,
                )))
            })
            .await?;
        let (overview, up_next, details, sources, placed, read, sections_read, earlier, related) =
            found.ok_or(LibraryError::SeriesNotFound { id })?;
        let seconds_per_page = self.seconds_per_page().await?;
        let up_next = up_next.map(|book| SeriesBook::at(book, self.now_ms()));
        Ok(SeriesOverview::new(overview, up_next, seconds_per_page)
            .described_by(details, sources)
            .numbered_by(&placed)
            .with_volumes_read(read)
            .with_sections_read(&sections_read)
            .taken_over_from(earlier)
            .related_to(related, adult.setting()))
    }

    /// The chapters filed in one volume of a series, absent for a series or volume the library doesn't show.
    pub async fn series_volume(
        &self,
        id: SeriesId,
        volume: BookNumber,
    ) -> Result<Option<SeriesVolume>, LibraryError> {
        let series = id.0;
        let found = self
            .store
            .database()
            .read(move |connection| series_volume(connection, series, volume.in_catalog()))
            .await?;
        Ok(found.map(|found| SeriesVolume::new(volume, found, self.now_ms())))
    }

    pub async fn series_chapter_volumes(
        &self,
        id: SeriesId,
    ) -> Result<Vec<ChapterVolume>, LibraryError> {
        let series = id.0;
        let counted = self
            .store
            .database()
            .read(move |connection| series_chapter_volumes(connection, series))
            .await?;
        Ok(counted.into_iter().map(ChapterVolume::from).collect())
    }

    /// Whether the library keeps edits over the files' details, which the interface offers Edit details by.
    pub const fn keeps_detail_edits(&self) -> bool {
        true
    }

    #[tracing::instrument(skip_all, fields(%id))]
    pub async fn edit_series_details(
        &self,
        id: SeriesId,
        edits: DetailEdits,
    ) -> Result<(), LibraryError> {
        let holds_books = self
            .store
            .database()
            .read(move |connection| Ok(overview_with_books(connection, id)?.is_some()))
            .await?;
        if !holds_books {
            return Err(LibraryError::SeriesNotFound { id });
        }
        let series = id.0;
        let edits = edits.stored();
        Ok(self
            .store
            .write(move |writer| writer.edit_series(series, edits))
            .await?)
    }

    pub async fn series_details(&self, id: SeriesId) -> Result<SeriesDetails, LibraryError> {
        let series = id.0;
        let (overview, details, edits) = self
            .store
            .database()
            .read(move |connection| {
                let Some(overview) = overview_with_books(connection, id)? else {
                    return Ok(None);
                };
                Ok(Some((
                    overview,
                    series_file_details(connection, series)?,
                    series_edits(connection, series)?,
                )))
            })
            .await?
            .ok_or(LibraryError::SeriesNotFound { id })?;
        Ok(SeriesDetails::from_files(overview, details, edits))
    }

    /// Lists the series in the library that name `creator`, with what they did on each.
    pub async fn creator_series(
        &self,
        creator: String,
    ) -> Result<Vec<CreatorSeries>, LibraryError> {
        let adult_seen = self.adult_seen();
        let found = self
            .store
            .database()
            .read(move |connection| {
                person_series(connection, &creator, adult_seen.hiding(connection)?)
            })
            .await?;
        Ok(found.into_iter().map(CreatorSeries::from).collect())
    }

    /// Lists a series' books as `listing` asks, giving a series missing from the library no books.
    pub async fn series_books(
        &self,
        id: SeriesId,
        listing: SeriesBookListing,
        after: Option<BookCursor>,
    ) -> Result<SeriesBookPage, LibraryError> {
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(BOOKS_PER_PAGE)?,
        };
        let listing = listing.in_catalog();
        let page = self
            .store
            .database()
            .read(move |connection| series_books(connection, id.0, listing, &request))
            .await?;
        Ok(SeriesBookPage::at(page, self.now_ms()))
    }

    /// Lists the reading sessions `of` asks for whose books are still in the library, the latest started first, each with the time read on its day.
    pub async fn history(
        &self,
        after: Option<HistoryCursor>,
        of: HistoryOf,
    ) -> Result<HistoryPage, LibraryError> {
        let adult_seen = self.adult_seen();
        let request = PageRequest {
            after: after.map(|cursor| cursor.0),
            size: PageSize::try_from(SESSIONS_PER_PAGE)?,
        };
        let (page, read_ms_by_day) = self
            .store
            .database()
            .read(move |connection| {
                let page = history_page(
                    connection,
                    &of.into(),
                    &request,
                    adult_seen.hiding(connection)?,
                )?;
                let days = page.items.iter().map(|entry| entry.local_day);
                let read_ms_by_day = match (days.clone().min(), days.max()) {
                    (Some(first), Some(last)) => reading_time_by_day(
                        connection,
                        first..=last,
                        adult_seen.hiding(connection)?,
                    )?,
                    _ => BTreeMap::new(),
                };
                Ok((page, read_ms_by_day))
            })
            .await?;
        Ok(HistoryPage::new(page, &read_ms_by_day))
    }

    /// Takes a book off History until it's read again, returning what Undo puts back.
    #[tracing::instrument(skip_all, fields(%book))]
    pub async fn remove_from_history(
        &self,
        book: BookId,
    ) -> Result<Option<HistoryMark>, LibraryError> {
        let at_ms = self.now_ms();
        let before = self
            .store
            .database()
            .write(move |transaction| hide_book_from_history(transaction, book.0, at_ms))
            .await?;
        Ok(before.map(HistoryMark))
    }

    pub async fn restore_to_history(
        &self,
        book: BookId,
        mark: Option<HistoryMark>,
    ) -> Result<(), LibraryError> {
        let mark = mark.map(|HistoryMark(at_ms)| at_ms);
        Ok(self
            .store
            .database()
            .write(move |transaction| restore_book_to_history(transaction, book.0, mark))
            .await?)
    }

    /// Takes everything read so far off History, keeping every session for the reading times, and returns what Undo puts back.
    #[tracing::instrument(skip_all)]
    pub async fn clear_history(&self) -> Result<Option<HistoryMark>, LibraryError> {
        let at_ms = self.now_ms();
        let before = self
            .store
            .database()
            .write(move |transaction| clear_history(transaction, at_ms))
            .await?;
        Ok(before.map(HistoryMark))
    }

    pub async fn restore_history(&self, mark: Option<HistoryMark>) -> Result<(), LibraryError> {
        let mark = mark.map(|HistoryMark(at_ms)| at_ms);
        Ok(self
            .store
            .database()
            .write(move |transaction| restore_history(transaction, mark))
            .await?)
    }

    /// What was read from the start of `week_start` on, and the days read in a row up to `today`, in the local time each session started at.
    pub async fn reading_week(
        &self,
        week_start: LocalDay,
        today: LocalDay,
    ) -> Result<ReadingWeek, LibraryError> {
        let adult_seen = self.adult_seen();
        let (since, days_in_a_row) = self
            .store
            .database()
            .read(move |connection| {
                Ok((
                    reading_since(connection, week_start.0, adult_seen.hiding(connection)?)?,
                    days_in_a_row(connection, today.0, adult_seen.hiding(connection)?)?,
                ))
            })
            .await?;
        Ok(ReadingWeek {
            read_seconds: whole_seconds(since.read_ms),
            books_opened: since.books_opened,
            books_finished: since.books_finished,
            days_in_a_row,
        })
    }

    /// Adds up `book`'s reading sessions, giving none for a book never read.
    pub async fn book_sessions(&self, book: BookId) -> Result<Option<BookSessions>, LibraryError> {
        let adult_seen = self.adult_seen();
        let summed = self
            .store
            .database()
            .read(move |connection| {
                book_sessions(connection, book.0, adult_seen.hiding(connection)?)
            })
            .await?;
        Ok(summed.map(BookSessions::from))
    }

    /// The series in the library with any reading, in title order.
    pub async fn history_series(&self) -> Result<Vec<HistorySeries>, LibraryError> {
        let adult_seen = self.adult_seen();
        let series = self
            .store
            .database()
            .read(move |connection| series_read(connection, adult_seen.hiding(connection)?))
            .await?;
        Ok(series
            .into_iter()
            .map(|(id, title)| HistorySeries {
                id: SeriesId(id),
                title,
            })
            .collect())
    }

    /// Seconds spent reading `book` over all its sessions, once any reading not yet saved is.
    pub async fn book_read_time(&self, book: BookId) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        self.save_reading_before_reading().await;
        let read_ms = self
            .store
            .database()
            .read(move |connection| {
                book_reading_time(connection, book.0, adult_seen.hiding(connection)?)
            })
            .await?;
        Ok(whole_seconds(read_ms))
    }

    /// Sums up `book`'s reading for the summary at its end, once any reading not yet saved is, giving none for a book never read.
    pub async fn reading_summary(
        &self,
        book: BookId,
    ) -> Result<Option<ReadingSummary>, LibraryError> {
        let adult_seen = self.adult_seen();
        self.save_reading_before_reading().await;
        let summed = self
            .store
            .database()
            .read(move |connection| {
                reading_summary(connection, book.0, adult_seen.hiding(connection)?)
            })
            .await?;
        Ok(summed.map(ReadingSummary::from))
    }

    /// Seconds read from the start of `first_day` to the end of `last_day`, in the local time each session started at.
    pub async fn reading_time_between(
        &self,
        first_day: LocalDay,
        last_day: LocalDay,
    ) -> Result<u32, LibraryError> {
        let adult_seen = self.adult_seen();
        let days = first_day.0..=last_day.0;
        let read_ms_by_day = self
            .store
            .database()
            .read(move |connection| {
                reading_time_by_day(connection, days, adult_seen.hiding(connection)?)
            })
            .await?;
        let read_ms = read_ms_by_day
            .values()
            .fold(0_i64, |sum, &read_ms| sum.saturating_add(read_ms));
        Ok(whole_seconds(read_ms))
    }

    /// Marks the books read, or unread and on no page, in one write, once any reading not yet saved is, so that save never undoes the mark.
    #[tracing::instrument(skip_all, fields(books = books.len(), ?mark))]
    pub async fn mark_books(&self, books: Vec<BookId>, mark: ReadMark) -> Result<(), LibraryError> {
        let is_read = match mark {
            ReadMark::Read => true,
            ReadMark::Unread => false,
        };
        self.reading.save_now().await?;
        Ok(self
            .store
            .write(move |writer| {
                books
                    .iter()
                    .try_for_each(|book| writer.mark_book(book.0, is_read))
            })
            .await?)
    }

    #[tracing::instrument(skip_all, fields(books = books.len(), ?mark))]
    pub async fn mark_books_undoable(
        &self,
        books: Vec<BookId>,
        mark: ReadMark,
    ) -> Result<Option<crate::LibraryUndoId>, LibraryError> {
        let session = self.recent_undo.session();
        self.reading.save_now().await?;
        let books: Vec<_> = books.into_iter().map(|book| book.0).collect();
        let is_read = matches!(mark, ReadMark::Read);
        let change = self
            .store
            .write(move |writer| writer.mark_books_undoable(&books, is_read))
            .await?;
        if change.is_empty() {
            return Ok(None);
        }
        Ok(Some(self.recent_undo.keep(change, session).await))
    }

    #[tracing::instrument(skip_all)]
    pub async fn undo_library_change(
        &self,
        id: crate::LibraryUndoId,
    ) -> Result<crate::LibraryUndoOutcome, LibraryError> {
        let bookmarks = Arc::clone(&self.bookmark_change_lock).lock_owned().await;
        self.recent_undo
            .restore(&self.store, &self.reading, (id, bookmarks))
            .await
    }

    pub fn end_undo_session(&self) {
        self.recent_undo.end_session();
    }

    pub async fn dismiss_library_undo(&self, id: crate::LibraryUndoId) {
        self.recent_undo.dismiss(id).await;
    }

    /// Bookmarks the pages of the book, or takes the bookmarks off them, in one write.
    #[tracing::instrument(skip_all, fields(%book, pages = pages.len(), is_bookmarked))]
    pub async fn bookmark_pages(
        &self,
        book: BookId,
        pages: Vec<u32>,
        is_bookmarked: bool,
    ) -> Result<(), LibraryError> {
        self.write_bookmarks(move |writer| {
            pages
                .iter()
                .try_for_each(|&page| writer.set_bookmark(book.0, page, is_bookmarked))
        })
        .await
    }

    /// Takes every bookmark off the books in one write, giving the pages it cleared in each book that had any, in the order asked.
    #[tracing::instrument(skip_all, fields(books = books.len()))]
    pub async fn clear_bookmarks(
        &self,
        books: Vec<BookId>,
    ) -> Result<Vec<ClearedBookmarks>, LibraryError> {
        self.write_bookmarks(move |writer| {
            let held = bookmarks_to_clear(writer, books)?;
            for entry in &held {
                for &page in &entry.pages {
                    writer.set_bookmark(entry.book.0, page, false)?;
                }
            }
            Ok(held)
        })
        .await
    }

    #[tracing::instrument(skip_all, fields(%book, page))]
    pub async fn set_bookmark_note(
        &self,
        book: BookId,
        page: u32,
        text: String,
    ) -> Result<(), LibraryError> {
        let bookmarks = self.bookmark_change().await?;
        if self.screenshot_mode() {
            return Err(LibraryError::BookmarkNotesUnavailable);
        }
        Ok(self
            .store
            .write_then(
                move |writer| writer.set_bookmark_note(book.0, page, &text),
                move |()| drop(bookmarks),
            )
            .await?)
    }

    #[tracing::instrument(skip_all, fields(%book, page))]
    pub async fn bookmark_note(
        &self,
        book: BookId,
        page: u32,
    ) -> Result<Option<crate::BookmarkNote>, LibraryError> {
        if self.screenshot_mode() {
            return Err(LibraryError::BookmarkNotesUnavailable);
        }
        let note = self
            .store
            .database()
            .read(move |connection| bookmark_note(connection, book.0, page))
            .await?;
        if self.screenshot_mode() {
            return Err(LibraryError::BookmarkNotesUnavailable);
        }
        Ok(note)
    }

    #[tracing::instrument(skip_all, fields(%book))]
    pub async fn bookmark_notes(
        &self,
        book: BookId,
    ) -> Result<Vec<(u32, crate::BookmarkNote)>, LibraryError> {
        if self.screenshot_mode() {
            return Ok(Vec::new());
        }
        let notes = self
            .store
            .database()
            .read(move |connection| bookmark_notes(connection, book.0))
            .await?;
        Ok(if self.screenshot_mode() {
            Vec::new()
        } else {
            notes
        })
    }

    #[tracing::instrument(skip_all, fields(books = targets.len()))]
    pub async fn add_bookmarks_undoable(
        &self,
        targets: Vec<ClearedBookmarks>,
    ) -> Result<(Vec<ClearedBookmarks>, Option<crate::LibraryUndoId>), LibraryError> {
        let bookmarks = self.bookmark_change().await?;
        self.recent_undo
            .save_bookmark_change(&self.store, bookmarks, move |writer| {
                let (added, undo) = writer.add_bookmarks_undoable(
                    targets
                        .iter()
                        .flat_map(|entry| entry.pages.iter().map(|&page| (entry.book.0, page))),
                )?;
                Ok((group_bookmark_pages(added), undo))
            })
            .await
    }

    #[tracing::instrument(skip_all)]
    pub async fn undo_bookmark_addition(
        &self,
        id: crate::LibraryUndoId,
    ) -> Result<Vec<ClearedBookmarks>, LibraryError> {
        let bookmarks = Arc::clone(&self.bookmark_change_lock).lock_owned().await;
        let removed = self
            .recent_undo
            .undo_bookmark_addition(&self.store, id, bookmarks)
            .await?;
        Ok(group_bookmark_pages(removed))
    }

    #[tracing::instrument(skip_all, fields(%book, pages = pages.len()))]
    pub async fn remove_bookmarks_undoable(
        &self,
        book: BookId,
        pages: Vec<u32>,
    ) -> Result<(Vec<ClearedBookmarks>, Option<crate::LibraryUndoId>), LibraryError> {
        let bookmarks = self.bookmark_change().await?;
        self.recent_undo
            .save_bookmark_change(&self.store, bookmarks, move |writer| {
                let (removed, undo) = writer
                    .remove_bookmarks_undoable(pages.into_iter().map(|page| (book.0, page)))?;
                Ok((group_bookmark_pages(removed), undo))
            })
            .await
    }

    #[tracing::instrument(skip_all, fields(books = books.len()))]
    pub async fn clear_bookmarks_undoable(
        &self,
        books: Vec<BookId>,
    ) -> Result<(Vec<ClearedBookmarks>, Option<crate::LibraryUndoId>), LibraryError> {
        let bookmarks = self.bookmark_change().await?;
        self.recent_undo
            .save_bookmark_change(&self.store, bookmarks, move |writer| {
                let held = bookmarks_to_clear(writer, books)?;
                let (removed, undo) =
                    writer
                        .remove_bookmarks_undoable(held.iter().flat_map(|entry| {
                            entry.pages.iter().map(|&page| (entry.book.0, page))
                        }))?;
                Ok((group_bookmark_pages(removed), undo))
            })
            .await
    }

    async fn bookmark_change(&self) -> Result<OwnedMutexGuard<()>, LibraryError> {
        let session = self.recent_undo.session();
        let bookmarks = Arc::clone(&self.bookmark_change_lock).lock_owned().await;
        if session != self.recent_undo.session() {
            return Err(LibraryError::BookmarkChangeUnavailable);
        }
        Ok(bookmarks)
    }

    async fn write_bookmarks<T: Send + 'static>(
        &self,
        write: impl FnOnce(&mut Writer<'_>) -> Result<T, omnileaf_db::Error> + Send + 'static,
    ) -> Result<T, LibraryError> {
        let bookmarks = self.bookmark_change().await?;
        Ok(self
            .store
            .write_then(write, move |_| drop(bookmarks))
            .await?)
    }

    pub(crate) async fn bookmarked_pages(&self, book: BookId) -> Result<Vec<u32>, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| book_bookmarks(connection, book.0))
            .await?)
    }

    pub async fn mark_series_read(
        &self,
        series: Vec<SeriesId>,
    ) -> Result<Option<crate::LibraryUndoId>, LibraryError> {
        let unread = self
            .store
            .database()
            .read(move |connection| {
                series
                    .iter()
                    .map(|one| unread_books(connection, one.0))
                    .collect::<Result<Vec<_>, _>>()
            })
            .await?;
        let books = unread.into_iter().flatten().map(BookId).collect();
        self.mark_books_undoable(books, ReadMark::Read).await
    }

    /// Saves the page reached in the book read before, then the pages the reader shows in this one after the page it opened on.
    #[tracing::instrument(skip_all, fields(%book, page))]
    pub async fn reading_restored(
        &self,
        book: BookId,
        page: u32,
        utc_offset: UtcOffset,
        arrival: ReadingArrival,
    ) -> Result<(), LibraryError> {
        self.reading.restored(book, page, utc_offset, arrival).await
    }

    pub async fn turned_past_end(&self, book: BookId) -> Result<(), LibraryError> {
        self.reading.turned_past_end(book).await
    }

    /// Saves the page within a moment, unless the reader hasn't restored the book yet or has closed it.
    pub async fn page_shown(
        &self,
        book: BookId,
        page: u32,
        utc_offset: UtcOffset,
    ) -> Result<(), LibraryError> {
        self.reading.shown(book, page, utc_offset).await
    }

    /// Saves the page the reader showed last in the book, and nothing it shows in it from then on.
    #[tracing::instrument(skip_all, fields(%book))]
    pub async fn close_book(&self, book: BookId) -> Result<(), LibraryError> {
        self.finish_opening(book, None).await
    }

    /// Closes the matching reader opening and saves its last shown page.
    pub async fn close_book_opening(
        &self,
        book: BookId,
        generation: u32,
    ) -> Result<(), LibraryError> {
        self.finish_opening(book, Some(generation)).await
    }

    async fn finish_opening(
        &self,
        book: BookId,
        generation: Option<u32>,
    ) -> Result<(), LibraryError> {
        let _lifecycle = self.reader_lifecycle.lock().await;
        if self.panel_sessions.close(book, generation) {
            self.reading.closed(book).await?;
        }
        Ok(())
    }

    /// Saves at once the page the reader showed last and ends its reading session, as the app is put away.
    #[tracing::instrument(skip_all)]
    pub async fn put_away(&self) -> Result<(), LibraryError> {
        self.reading.put_away().await
    }

    pub(crate) async fn seconds_per_page(&self) -> Result<Option<u32>, LibraryError> {
        let pace_seen = self.pace_seen();
        Ok(self
            .store
            .database()
            .read(move |connection| pace_seen.known(connection))
            .await?)
    }

    /// Saves the page reached in the book read now, and keeps `book`'s length for when the reader restores it.
    pub(crate) async fn start_reading(
        &self,
        book: BookId,
        page_count: usize,
    ) -> Result<(), LibraryError> {
        self.reading.opened(book, page_count).await
    }

    /// Saves the page reached in the book read now, so what is read next shows it, and reads on without it should the save fail, which the save warns of itself.
    async fn save_reading_before_reading(&self) {
        if let Err(error) = self.reading.save_now().await {
            tracing::debug!(error = %describe_error(&error), "save the page reached before reading the library");
        }
    }

    #[must_use]
    pub fn reading_saved(&self) -> broadcast::Receiver<ReadingSaved> {
        self.reading.subscribe()
    }

    pub async fn listing(&self) -> Result<LibraryListing, LibraryError> {
        let stored = self.store.database().read(library_listing).await?;
        Ok(stored.map_or_else(LibraryListing::default, LibraryListing::from))
    }

    #[tracing::instrument(skip_all)]
    pub async fn set_listing(&self, listing: LibraryListing) -> Result<(), LibraryError> {
        let stored = listing.at(self.now_ms(), AdultView::default(), None);
        Ok(self
            .store
            .database()
            .write(move |transaction| set_library_listing(transaction, &stored))
            .await?)
    }

    pub async fn view(&self) -> Result<LibraryView, LibraryError> {
        let stored = self.store.database().read(library_view).await?;
        stored.map_or_else(
            || Ok(LibraryView::default_on(Platform::CURRENT)),
            |view| LibraryView::try_from(view).map_err(LibraryError::StoredView),
        )
    }

    #[tracing::instrument(skip_all)]
    pub async fn set_view(&self, view: LibraryView) -> Result<(), LibraryError> {
        let stored = view.into();
        Ok(self
            .store
            .database()
            .write(move |transaction| set_library_view(transaction, &stored))
            .await?)
    }

    pub async fn tabs(&self) -> Result<Vec<LibraryTab>, LibraryError> {
        let stored = self.store.database().read(library_tabs).await?;
        Ok(arranged(stored.into_iter().map(LibraryTab::from)))
    }

    #[tracing::instrument(skip_all)]
    pub async fn set_tabs(&self, tabs: Vec<LibraryTab>) -> Result<(), LibraryError> {
        let stored: Vec<TabPlace> = arranged(tabs).into_iter().map(TabPlace::from).collect();
        Ok(self
            .store
            .database()
            .write(move |transaction| set_library_tabs(transaction, &stored))
            .await?)
    }

    pub async fn hide_files_like(&self, book: BookId) -> Result<FileType, LibraryError> {
        let found = self
            .book_to_read(book)
            .await?
            .ok_or(LibraryError::BookNotFound { id: book })?;
        let file_type = FileType::of(&found.location)
            .filter(FileType::can_be_hidden)
            .ok_or(LibraryError::FileTypeRead { id: book })?;
        self.keep_hidden(file_type.clone()).await?;
        Ok(file_type)
    }

    pub async fn hide_file_type(&self, file_type: FileType) -> Result<(), LibraryError> {
        if !file_type.can_be_hidden() {
            return Err(LibraryError::ReadTypeKept { file_type });
        }
        self.keep_hidden(file_type).await
    }

    async fn keep_hidden(&self, file_type: FileType) -> Result<(), LibraryError> {
        Ok(self
            .store
            .database()
            .write(move |transaction| hide_file_type(transaction, file_type.as_str()))
            .await?)
    }

    pub async fn show_file_type(&self, file_type: FileType) -> Result<(), LibraryError> {
        Ok(self
            .store
            .database()
            .write(move |transaction| show_file_type(transaction, file_type.as_str()))
            .await?)
    }

    /// In the order of their names.
    pub async fn hidden_types(&self) -> Result<Vec<FileType>, LibraryError> {
        let stored = self.store.database().read(hidden_file_types).await?;
        Ok(stored.into_iter().filter_map(listed_file_type).collect())
    }

    async fn hidden_file_types(&self) -> Result<HiddenFileTypes, LibraryError> {
        Ok(self.hidden_types().await?.into_iter().collect())
    }

    pub(crate) fn pace_seen(&self) -> ReadingPaceSeen {
        ReadingPaceSeen::while_learning_is(self.learns_reading_speed.load(Ordering::Relaxed))
    }

    pub(crate) fn adult_seen(&self) -> AdultSeen {
        AdultSeen::while_screenshot_mode_is(self.screenshot_mode())
    }

    pub fn set_screenshot_mode(&self, is_on: bool) {
        let was_on = self.screenshot_mode.swap(is_on, Ordering::Relaxed);
        if was_on != is_on {
            self.note_catalog_written();
        }
        self.folder_scans.screenshot_mode_turned(is_on);
    }

    #[must_use]
    pub fn screenshot_mode(&self) -> bool {
        self.screenshot_mode.load(Ordering::Relaxed)
    }

    async fn adult_view(&self) -> Result<AdultView, LibraryError> {
        let adult_seen = self.adult_seen();
        Ok(self
            .store
            .database()
            .read(move |connection| adult_seen.view(connection))
            .await?)
    }

    pub async fn adult_content(&self) -> Result<AdultContent, LibraryError> {
        Ok(self
            .store
            .database()
            .read(AdultSeen::stored_setting)
            .await?)
    }

    pub async fn veil(&self, book: BookId) -> Result<Veil, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| veil_of(connection, book))
            .await?)
    }

    /// Runs `look` after every write, before that write's caller hears of it, until it breaks off or another look takes its place. What it is handed answers how far a book is veiled by then, or None when that cannot be read.
    pub fn watch_veils(
        &self,
        mut look: impl FnMut(&dyn Fn(BookId) -> Option<Veil>) -> ControlFlow<()> + Send + 'static,
    ) {
        self.store
            .database()
            .watch_commits(move |connection| look(&|book| veil_of(connection, book).ok()));
    }

    #[tracing::instrument(skip_all)]
    pub async fn set_adult_content(&self, content: AdultContent) -> Result<(), LibraryError> {
        let stored = content.into();
        let scans = self.folder_scans.clone();
        let changed = self
            .store
            .database()
            .write_then(
                move |transaction| {
                    let was = AdultSeen::stored_setting(transaction)?;
                    set_adult_content(transaction, &stored)?;
                    Ok(was != content)
                },
                move |_| scans.adult_hiding_set(content.hides_adult()),
            )
            .await?;
        if changed {
            self.note_catalog_written();
        }
        Ok(())
    }

    pub(crate) fn counts_told<T: Uncounted>(&self, told: T) -> T {
        told.told(self.folder_scans.leaves_counts_out())
    }

    pub(crate) async fn cover_access(&self, cover: Cover) -> Result<CoverAccess, LibraryError> {
        let location = self
            .store
            .database()
            .read(move |connection| cover_location(connection, &cover))
            .await?;
        Ok(match location {
            Some(location) => CoverAccess::Current(
                location
                    .verified
                    .then(|| self.file_in(&location.root, &location.path))
                    .flatten(),
            ),
            None => CoverAccess::Stale,
        })
    }

    pub(crate) async fn keeps_cover_picture(
        &self,
        picture: PictureName,
    ) -> Result<bool, LibraryError> {
        let keeps = move |connection: &Connection| keeps_cover_picture(connection, picture);
        Ok(self.store.database().read(keeps).await?)
    }

    pub(crate) async fn cover_picture(
        &self,
        picture: PictureName,
    ) -> Result<Option<Vec<u8>>, LibraryError> {
        let read = move |connection: &Connection| cover_picture(connection, picture);
        Ok(self.store.database().read(read).await?)
    }

    pub(crate) async fn next_cover_copy(
        &self,
        cover: Cover,
        mut after: Option<BookCopyCursor>,
    ) -> Result<Option<(BookCopyCursor, FileInStorage)>, LibraryError> {
        loop {
            let Some(copy) = self
                .store
                .database()
                .read(move |connection| book_copy_after(connection, cover.book, after))
                .await?
            else {
                return Ok(None);
            };
            let cursor = copy.copy_cursor();
            after = Some(cursor);
            if copy.file == cover.file && !copy.needs_verification {
                continue;
            }
            if let Some(file) = self.book_file(&copy) {
                return Ok(Some((cursor, file)));
            }
        }
    }

    pub(crate) fn book_file(&self, book: &BookToRead) -> Option<FileInStorage> {
        if book.file == BookFileId::UNSTORED {
            return self.opened_file_in_storage(book.id);
        }
        self.file_in(&book.root, &book.location)
    }

    pub(crate) async fn book_to_read(
        &self,
        book: BookId,
    ) -> Result<Option<BookToRead>, LibraryError> {
        if let Some(found) = self.stored_book_to_read(book.0).await? {
            return Ok(Some(found));
        }
        Ok(self.opened_file_to_read(book.0).await)
    }

    pub(crate) async fn panel_page_copy(
        &self,
        file: BookFileAt,
        copy: BookFileId,
    ) -> Result<Option<(FileInStorage, bool)>, LibraryError> {
        if copy == BookFileId::UNSTORED {
            return Ok((file.rev == 0)
                .then(|| self.opened_file_in_storage(file.book))
                .flatten()
                .map(|source| (source, true)));
        }
        let cover = Cover {
            book: file.book,
            file: copy,
            rev: file.rev,
        };
        let location = self
            .store
            .database()
            .read(move |connection| cover_location(connection, &cover))
            .await?;
        Ok(location.and_then(|location| {
            self.file_in(&location.root, &location.path)
                .map(|source| (source, !location.verified))
        }))
    }

    pub(crate) async fn stored_book_to_read(
        &self,
        book: omnileaf_sync_proto::BookId,
    ) -> Result<Option<BookToRead>, LibraryError> {
        let found = self
            .store
            .database()
            .read(move |connection| book_to_read(connection, book))
            .await?;
        self.verify_book_copy(found).await
    }

    async fn verify_book_copy(
        &self,
        mut found: Option<BookToRead>,
    ) -> Result<Option<BookToRead>, LibraryError> {
        while let Some(copy) = found {
            if !copy.needs_verification {
                return Ok(Some(copy));
            }
            let book = copy.id;
            if let Some(file) = self.book_file(&copy)
                && spawn_blocking(move || file.may_hold(book)).await?
            {
                return Ok(Some(copy));
            }
            let after = Some(copy.copy_cursor());
            found = self
                .store
                .database()
                .read(move |connection| book_copy_after(connection, book, after))
                .await?;
        }
        Ok(None)
    }

    pub async fn folder_shown(&self, id: FolderId) -> Result<FolderShown, LibraryError> {
        let root = self
            .store
            .database()
            .read(move |connection| library_root(connection, id.0))
            .await?;
        Ok(FolderShown::from(root.locator))
    }

    /// The folder holding the copy of a series' first book that showing the series opens, or the folder it was emptied from.
    pub async fn series_folder(&self, id: SeriesId) -> Result<Option<FolderId>, LibraryError> {
        match self.series_place(id).await? {
            Some(SeriesPlace::Book(book)) => self.folder_of_file(book.file).await,
            Some(SeriesPlace::Emptied(_)) => Ok(self
                .store
                .database()
                .read(move |connection| emptied_series_place(connection, id.0))
                .await?
                .map(|place| FolderId(place.root))),
            None => Ok(None),
        }
    }

    /// The folder holding the copy of a book that showing its file opens.
    pub async fn book_folder(&self, id: BookId) -> Result<Option<FolderId>, LibraryError> {
        match self.stored_book_to_read(id.0).await? {
            Some(book) => self.folder_of_file(book.file).await,
            None => Ok(None),
        }
    }

    async fn folder_of_file(&self, file: BookFileId) -> Result<Option<FolderId>, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| book_file_root(connection, file))
            .await?
            .map(FolderId))
    }

    pub async fn series_shown(&self, id: SeriesId) -> Result<Option<SeriesShown>, LibraryError> {
        Ok(self.series_place(id).await?.map(SeriesPlace::shown))
    }

    async fn series_place(&self, id: SeriesId) -> Result<Option<SeriesPlace>, LibraryError> {
        let stored = self
            .store
            .database()
            .read(move |connection| {
                if let Some(book) = first_book_to_read(connection, id)? {
                    return Ok(Some(SeriesPlace::Book(book)));
                }
                Ok(emptied_folder(connection, id)?.map(SeriesPlace::Emptied))
            })
            .await?;
        Ok(match stored {
            Some(SeriesPlace::Book(book)) => self
                .verify_book_copy(Some(book))
                .await?
                .map(SeriesPlace::Book),
            Some(SeriesPlace::Emptied(emptied)) => Some(SeriesPlace::Emptied(
                self.nearest_folder_left(emptied).await?,
            )),
            None => None,
        })
    }

    async fn nearest_folder_left(
        &self,
        emptied: EmptiedFolder,
    ) -> Result<EmptiedFolder, LibraryError> {
        let Some(files) = self.files_of(&emptied.root) else {
            return Ok(emptied);
        };
        let EmptiedFolder { root, folder } = emptied;
        let folder = spawn_blocking(move || files.nearest_folder(&folder)).await?;
        Ok(EmptiedFolder { root, folder })
    }

    /// The file of a book, to show in its folder; none for a book the library lacks, or one in a folder only Android's documents provider can read.
    pub async fn book_in_folder(&self, book: BookId) -> Result<Option<PathBuf>, LibraryError> {
        Ok(self
            .stored_book_to_read(book.0)
            .await?
            .as_ref()
            .and_then(file_to_show))
    }

    /// The Android tree a book is in and its folder inside that tree; none for a book the library lacks or one not in an Android tree.
    pub async fn book_in_android_tree(
        &self,
        book: BookId,
    ) -> Result<Option<ShownInTree>, LibraryError> {
        Ok(self
            .stored_book_to_read(book.0)
            .await?
            .and_then(shown_in_tree))
    }

    pub async fn book_file_name(&self, book: BookId) -> Result<Option<BookFile>, LibraryError> {
        Ok(self
            .book_to_read(book)
            .await?
            .and_then(|found| BookFile::of(&found.location)))
    }

    /// None for a book missing from the library.
    pub async fn book_place(&self, book: BookId) -> Result<Option<BookPlace>, LibraryError> {
        let Some(found) = self.book_to_read(book).await? else {
            return Ok(None);
        };
        let series = found.series;
        let earlier = self
            .store
            .database()
            .read(move |connection| earlier_series(connection, series))
            .await?;
        let (kind, numbers) = kind_and_numbers(found.numbering);
        Ok(Some(BookPlace {
            id: BookId(found.id),
            title: found.title,
            kind,
            numbers,
            series: SeriesId(series),
            earlier_series: earlier.into_iter().map(SeriesId).collect(),
            series_number: found.series_number,
            series_title: found.series_title,
            is_in_library: found.file != BookFileId::UNSTORED,
        }))
    }

    pub(crate) async fn is_book_not_connected(&self, book: BookId) -> Result<bool, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| missing_root_of_book(connection, book.0))
            .await?
            .is_some())
    }

    pub(crate) async fn book_to_open(
        &self,
        book: BookId,
    ) -> Result<Option<BookToOpen>, LibraryError> {
        let unsaved = match self.reading.save_before_opening(book).await {
            Ok(unsaved) => unsaved,
            Err(error) => {
                tracing::warn!(error = %describe_error(&error), "save the page reached before opening a book");
                None
            }
        };
        let to_open = self
            .store
            .database()
            .read(move |connection| {
                let Some(found) = book_to_read(connection, book.0)? else {
                    return Ok(None);
                };
                let Some(place) = place_in_series(connection, book.0)? else {
                    return Ok(None);
                };
                let earlier_series = earlier_series(connection, found.series)?;
                Ok(Some(BookToOpen {
                    found,
                    place,
                    earlier_series,
                }))
            })
            .await?;
        let to_open = match to_open {
            Some(to_open) => self
                .verify_book_copy(Some(to_open.found))
                .await?
                .map(|found| BookToOpen { found, ..to_open }),
            None => None,
        };
        let to_open = match to_open {
            Some(found) => Some(found),
            None => self.external_book_to_open(book.0).await,
        };
        Ok(to_open.map(|mut to_open| {
            if let Some(unsaved) = unsaved {
                to_open.found.reading = unsaved.stored();
            }
            to_open
        }))
    }

    pub(crate) async fn next_book_to_open(
        &self,
        previous: &BookToOpen,
    ) -> Result<Option<BookToOpen>, LibraryError> {
        if previous.found.file == BookFileId::UNSTORED {
            return Ok(None);
        }
        let book = previous.found.id;
        let after = Some(previous.found.copy_cursor());
        let copy = self
            .store
            .database()
            .read(move |connection| book_copy_after(connection, book, after))
            .await?;
        if let Some(found) = self.verify_book_copy(copy).await? {
            return Ok(Some(BookToOpen {
                found,
                place: previous.place.clone(),
                earlier_series: previous.earlier_series.clone(),
            }));
        }
        Ok(self.external_book_to_open(book).await)
    }

    pub(crate) async fn external_book_to_open(
        &self,
        book: omnileaf_sync_proto::BookId,
    ) -> Option<BookToOpen> {
        self.opened_file_to_read(book)
            .await
            .map(|found| BookToOpen {
                found,
                place: PlaceInSeries {
                    position: 1,
                    previous: None,
                    next: None,
                },
                earlier_series: Vec::new(),
            })
    }

    /// The direction the book gave when its details were last read.
    pub(crate) async fn written_reading_direction(
        &self,
        id: BookId,
    ) -> Result<Option<ReadingDirection>, LibraryError> {
        let read = self
            .store
            .database()
            .read(move |connection| written_reading_direction(connection, id.0));
        Ok(read.await?.map(Into::into))
    }

    pub(crate) async fn page_dimensions(
        &self,
        file: BookFileId,
        rev: u32,
    ) -> Result<Option<Vec<Option<PageDimensions>>>, LibraryError> {
        Ok(self
            .store
            .database()
            .read(move |connection| page_dimensions(connection, file, rev))
            .await?)
    }

    pub(crate) async fn record_page_count(
        &self,
        book: BookId,
        page_count: usize,
    ) -> Result<(), LibraryError> {
        let page_count = saturating_u32(page_count);
        Ok(self
            .store
            .database()
            .write(move |transaction| record_page_count(transaction, book.0, page_count))
            .await?)
    }

    pub(crate) async fn store_page_dimensions(
        &self,
        file: BookFileId,
        rev: u32,
        pages: Vec<Option<PageDimensions>>,
    ) -> Result<(), LibraryError> {
        if file == BookFileId::UNSTORED {
            return Ok(());
        }
        Ok(self
            .store
            .database()
            .write(move |transaction| store_page_dimensions(transaction, file, rev, &pages))
            .await?)
    }

    pub async fn missing_folders(
        &self,
        shares: &impl ShareLookup,
    ) -> Result<Vec<MissingFolder>, LibraryError> {
        let places = self.places(shares);
        let mut missing = Vec::new();
        for root in self.missing_roots().await? {
            missing.extend(root.into_missing_folder(&places).await);
        }
        Ok(missing)
    }

    /// Names each folder that waits to be read again, once, for the app to rescan.
    pub async fn waiting_folders(&self) -> Result<Vec<FolderId>, LibraryError> {
        let mut waiting = Vec::new();
        for root in self.missing_roots().await? {
            waiting.extend(root.into_newly_waiting(&self.tree_standings).await);
        }
        Ok(waiting.into_iter().map(FolderId).collect())
    }

    async fn missing_roots(&self) -> Result<Vec<MissingRoot>, LibraryError> {
        let adult_seen = self.adult_seen();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let leaves_out_adult = adult_seen.view(connection)?.leaves_out_adult_series();
                missing_roots(connection)?
                    .into_iter()
                    .map(|root| MissingRoot::read(connection, root, leaves_out_adult))
                    .collect::<Result<Vec<_>, _>>()
            })
            .await?)
    }

    pub async fn missing_folder_of_series(
        &self,
        series: SeriesId,
        shares: &impl ShareLookup,
    ) -> Result<Option<MissingFolder>, LibraryError> {
        self.missing_folder_holding(
            move |connection| missing_root_of_series(connection, series.0),
            shares,
        )
        .await
    }

    pub async fn missing_folder_of_book(
        &self,
        book: BookId,
        shares: &impl ShareLookup,
    ) -> Result<Option<MissingFolder>, LibraryError> {
        self.missing_folder_holding(
            move |connection| missing_root_of_book(connection, book.0),
            shares,
        )
        .await
    }

    fn places<'a, Shares: ShareLookup>(&'a self, shares: &'a Shares) -> Places<'a, Shares> {
        Places {
            shares,
            trees: &self.tree_standings,
        }
    }

    async fn missing_folder_holding(
        &self,
        missing_root: impl FnOnce(&Connection) -> Result<Option<LibraryRoot>, omnileaf_db::Error>
        + Send
        + 'static,
        shares: &impl ShareLookup,
    ) -> Result<Option<MissingFolder>, LibraryError> {
        let adult_seen = self.adult_seen();
        let root = self
            .store
            .database()
            .read(move |connection| {
                let leaves_out_adult = adult_seen.view(connection)?.leaves_out_adult_series();
                missing_root(connection)?
                    .map(|root| MissingRoot::read(connection, root, leaves_out_adult))
                    .transpose()
            })
            .await?;
        Ok(match root {
            Some(root) => root.into_missing_folder(&self.places(shares)).await,
            None => None,
        })
    }

    #[tracing::instrument(skip_all)]
    pub async fn remember_shares_in(&self, mount_table: String) -> Result<(), LibraryError> {
        let folders = self.listed_folders().await?;
        let shares = spawn_blocking(move || {
            folders
                .into_iter()
                .filter_map(|(id, folder)| {
                    let folder = folder?;
                    folder.try_exists().unwrap_or(false).then(|| {
                        let address = share_address_in_mount_table(&mount_table, &folder);
                        (id.0, address)
                    })
                })
                .collect::<Vec<_>>()
        })
        .await?;
        Ok(self
            .store
            .database()
            .write(move |transaction| {
                shares.iter().try_for_each(|(id, address)| {
                    remember_root_share(
                        transaction,
                        *id,
                        address.as_ref().map(ShareAddress::as_str),
                    )
                })
            })
            .await?)
    }

    pub async fn unreachable_share(
        &self,
        id: FolderId,
        shares: &impl ShareLookup,
    ) -> Result<Option<UnreachableShare>, LibraryError> {
        let (root, remembered) = self
            .store
            .database()
            .read(move |connection| {
                Ok::<_, omnileaf_db::Error>((
                    library_root(connection, id.0)?,
                    root_share(connection, id.0)?,
                ))
            })
            .await?;
        Ok(match root.locator.local_path() {
            Some(folder) => {
                unreachable_share_of(folder, remembered.map(ShareAddress::new), shares).await
            }
            None => None,
        })
    }

    pub async fn folder_tree(&self, id: FolderId) -> Result<Option<TreeUri>, LibraryError> {
        let root = self
            .store
            .database()
            .read(move |connection| library_root(connection, id.0))
            .await?;
        Ok(match root.locator {
            RootLocator::AndroidTree(tree) => Some(tree.uri().clone()),
            RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => None,
        })
    }

    pub async fn hidden_series_count(&self) -> Result<Option<u32>, LibraryError> {
        let adult_seen = self.adult_seen();
        Ok(self
            .store
            .database()
            .read(move |connection| {
                let leaves_out_adult = adult_seen.view(connection)?.leaves_out_adult_series();
                (!leaves_out_adult)
                    .then(|| hidden_series_count(connection, None))
                    .transpose()
            })
            .await?)
    }

    #[tracing::instrument(skip_all, fields(folder = %id, is_shown))]
    pub async fn show_missing_folder(
        &self,
        id: FolderId,
        is_shown: bool,
    ) -> Result<(), LibraryError> {
        self.store
            .database()
            .write(move |transaction| show_root_while_missing(transaction, id.0, is_shown))
            .await?;
        self.note_catalog_written();
        Ok(())
    }

    /// Points a missing folder at the place it moved to, then reads it there.
    #[tracing::instrument(skip_all, fields(folder = %id))]
    pub async fn relocate_folder(
        &self,
        id: FolderId,
        folder: impl Into<RootLocator>,
    ) -> Result<FolderRescan, LibraryError> {
        let turn = self.tree_standings.reading(id.0);
        let locator = self.folder_to_read(folder.into()).await?;
        let reading = self.reading_in(turn).await;
        let chosen = self
            .store
            .database()
            .write(move |transaction| choose_root_again(transaction, id.0, locator))
            .await?;
        let rescan = match chosen {
            RootChoice::Same => RescanRequest::UNASKED,
            RootChoice::Substituted => RescanRequest::chosen_again(),
            RootChoice::AlreadyLinked => return Err(LibraryError::FolderAlreadyInLibrary { id }),
        };
        self.tree_standings.forget_failed_scan(id.0);
        self.note_catalog_written();
        let rescanned = self.rescan_while_scanning(id, reading, rescan).await.1;
        Ok(self.counts_told(rescanned?))
    }

    #[tracing::instrument(skip_all, fields(folder = %id))]
    pub async fn remove_folder(&self, id: FolderId) -> Result<(), LibraryError> {
        let being_added = self.begin_removing_untold(id);
        let _scanning = self.catalog_turns.take().await;
        let being_added = being_added.or_else(|| self.begin_removing_untold(id));
        self.remove_folder_while_scanning(id).await?;
        if let Some(being_added) = being_added {
            being_added.has_left();
        }
        Ok(())
    }

    async fn remove_folder_while_scanning(&self, id: FolderId) -> Result<(), LibraryError> {
        let database = self.store.database();
        let root = database
            .read(move |connection| library_root(connection, id.0))
            .await?;
        database
            .write(move |transaction| remove_root(transaction, id.0))
            .await?;
        self.let_reading_tree_go(&root.locator);
        self.unfinished_scans.forget(id);
        self.unfinished_moves.forget(id.0);
        self.android_imports.forget_link(id);
        self.note_catalog_written();
        Ok(())
    }

    #[tracing::instrument(skip_all, fields(targets = targets.len()))]
    pub async fn preview_removal(
        &self,
        targets: &[RemovalTarget],
    ) -> Result<RemovalPreview, LibraryError> {
        let targets = targets.to_vec();
        Ok(self
            .store
            .database()
            .read(move |connection| removal_preview(connection, &targets))
            .await?)
    }

    #[tracing::instrument(skip_all, fields(targets = targets.len()))]
    pub async fn remove_from_library(
        &self,
        targets: &[RemovalTarget],
        fate: FileFate<'_, impl FileDisposal>,
    ) -> Result<RemovalReport, LibraryError> {
        let _scanning = self.catalog_turns.take().await;
        let targets = targets.to_vec();
        let Expanded { books, series_held } = self
            .store
            .database()
            .read(move |connection| expand(connection, &targets))
            .await?;
        let to_remove = books.clone();
        let removed = self
            .store
            .write(move |writer| writer.remove_books_from_library(&to_remove))
            .await?;
        self.unfinished_scans.leave_out(&books);
        self.note_catalog_written();
        let files = match fate {
            FileFate::Keep => Vec::new(),
            FileFate::Dispose(disposal) => self.dispose_files(removed.files, disposal).await,
        };
        Ok(RemovalReport {
            removed_series: series_held,
            removed_books: saturating_u32(removed.books),
            files,
        })
    }

    #[tracing::instrument(skip_all, fields(folder = %id))]
    pub async fn rescan_folder(&self, id: FolderId) -> Result<FolderRescan, LibraryError> {
        let turn = self.tree_standings.reading(id.0);
        Ok(self.counts_told(self.rescan_folder_counted(id, turn).await?))
    }

    async fn rescan_folder_counted(
        &self,
        id: FolderId,
        turn: BeingRead<'_>,
    ) -> Result<FolderRescan, LibraryError> {
        let reading = self.reading_in(turn).await;
        self.rescan_while_scanning(id, reading, RescanRequest::UNASKED)
            .await
            .1
    }

    async fn reading_in<'a>(&'a self, turn: BeingRead<'a>) -> Reading<'a> {
        Reading {
            turn,
            scanning: self.catalog_turns.take().await,
        }
    }

    #[tracing::instrument(skip_all, fields(folder = %id))]
    pub async fn rescan_folder_followed(&self, id: FolderId, kept: ResultKept) -> ScanEnded {
        let reading = self.reading_in(self.tree_standings.reading(id.0)).await;
        let how = RescanRequest {
            kept,
            ..RescanRequest::UNASKED
        };
        let (scan, rescanned) = self.rescan_while_scanning(id, reading, how).await;
        ScanEnded::of(scan, &rescanned)
    }

    pub(crate) async fn rescan_folder_bringing_back_removed_books(
        &self,
        id: FolderId,
        copied: Vec<PathBuf>,
    ) -> Result<FolderRescan, LibraryError> {
        let reading = self.reading_in(self.tree_standings.reading(id.0)).await;
        let how = RescanRequest::bringing_back_under(copied);
        self.rescan_while_scanning(id, reading, how).await.1
    }

    #[tracing::instrument(skip_all)]
    pub async fn rescan_due_folders(
        &self,
        conditions: &impl RescanConditions,
        before_rescanning: impl Future<Output = ()>,
    ) -> Result<Vec<FolderRescan>, LibraryError> {
        let folders = self.listed_folders().await?;
        let ids: Vec<FolderId> = folders.keys().copied().collect();
        let check = Check {
            at_ms: self.store.clock().now_unix_ms(),
            power: conditions.power_mode().await,
        };
        let needing_storage = self.schedule().needing_storage(&ids, check);
        let mut first_seen_on = BTreeMap::new();
        for id in needing_storage {
            if let Some(Some(path)) = folders.get(&id) {
                first_seen_on.insert(id, storage_within_limit(conditions, path).await);
            }
        }
        let due = self.schedule().due(&ids, check, |id| {
            first_seen_on.get(&id).copied().unwrap_or(Storage::Local)
        });
        if due.is_empty() {
            return Ok(Vec::new());
        }
        before_rescanning.await;
        let mut rescans = Vec::new();
        for id in due {
            if !self.schedule_gate.borrow().is_open() {
                tracing::debug!(
                    "leave the folders whose turn came while scheduled rescans are held"
                );
                break;
            }
            let Some(scanning) = self.catalog_turns.try_take() else {
                tracing::debug!("leave the folders whose turn came until no other scan runs");
                break;
            };
            let reading = Reading {
                turn: self.tree_standings.reading(id.0),
                scanning,
            };
            let (_, rescan) = self
                .rescan_while_scanning(id, reading, RescanRequest::UNASKED)
                .await;
            match unless_removed(rescan) {
                Ok(Some(rescan)) => {
                    self.note_scheduled_rescan(conditions, &folders, &rescan)
                        .await;
                    rescans.push(rescan);
                }
                Ok(None) => {}
                Err(error) => {
                    tracing::warn!(folder = %id, error = %describe_error(&error), "rescan a folder whose turn came");
                    self.schedule().missed(id, self.store.clock().now_unix_ms());
                }
            }
        }
        Ok(rescans)
    }

    pub fn set_scheduled_rescans(&self, is_on: bool) {
        self.schedule_gate
            .send_if_modified(|gate| mem::replace(&mut gate.is_on, is_on) != is_on);
    }

    pub fn set_learns_reading_speed(&self, is_on: bool) {
        self.learns_reading_speed.store(is_on, Ordering::Relaxed);
    }

    pub fn set_book_open(&self, is_open: bool) {
        self.schedule_gate
            .send_if_modified(|gate| mem::replace(&mut gate.is_book_open, is_open) != is_open);
    }

    /// Also finishes the scans that gave way to other work, whether or not folders are rescanned on a schedule.
    pub async fn rescan_on_schedule<F: Future<Output = ()>>(
        &self,
        conditions: &impl RescanConditions,
        before_rescanning: impl FnMut() -> F,
    ) {
        tokio::join!(
            self.rescan_folders_as_they_come_due(conditions, before_rescanning),
            self.finish_scans_that_gave_way(),
        );
    }

    /// Reads such a folder again as soon as its app answers, nobody waits for the library and no book is open.
    async fn finish_scans_that_gave_way(&self) {
        let mut schedule_gate = self.schedule_gate.subscribe();
        loop {
            self.unfinished_scans.wait_for_ready().await;
            if schedule_gate
                .wait_for(|gate| !gate.is_book_open)
                .await
                .is_err()
            {
                return;
            }
            let scanning = self.catalog_turns.take_after_others().await;
            if schedule_gate.borrow().is_book_open {
                continue;
            }
            let Some((id, unfinished)) = self.unfinished_scans.take_ready() else {
                continue;
            };
            let reading = Reading {
                turn: self.tree_standings.reading(id.0),
                scanning,
            };
            let how = RescanRequest::finishing(unfinished);
            let (_, rescan) = self.rescan_while_scanning(id, reading, how).await;
            if let Err(error) = unless_removed(rescan) {
                tracing::warn!(folder = %id, error = %describe_error(&error), "finish the scan of a folder that gave way");
            }
        }
    }

    async fn rescan_folders_as_they_come_due<F: Future<Output = ()>>(
        &self,
        conditions: &impl RescanConditions,
        mut before_rescanning: impl FnMut() -> F,
    ) {
        let mut schedule_gate = self.schedule_gate.subscribe();
        let mut checks = interval(SCHEDULE_CHECK_EVERY);
        checks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            if schedule_gate.wait_for(|gate| gate.is_open()).await.is_err() {
                return;
            }
            tokio::select! {
                biased;
                _ = schedule_gate.changed() => continue,
                _ = checks.tick() => {}
            }
            if let Err(error) = self
                .rescan_due_folders(conditions, before_rescanning())
                .await
            {
                tracing::warn!(error = %describe_error(&error), "rescan the folders whose turn came");
            }
        }
    }

    async fn rescan_while_scanning(
        &self,
        id: FolderId,
        reading: Reading<'_>,
        how: RescanRequest,
    ) -> (ScanId, Result<FolderRescan, LibraryError>) {
        let Reading {
            turn,
            scanning: _scanning,
        } = reading;
        let finishing = FinishingScan(self, id);
        let how = how.taking_over(self.unfinished_scans.take(id));
        let scan = self
            .folder_scans
            .start(folder_scans::rescanning(id), how.kept);
        let scan_id = scan.id();
        let rescanned = Box::pin(self.rescan_root(id, turn, &how, |progress| {
            scan.step(&progress);
            self.step_untold_import(id, &progress);
        }))
        .await;
        self.end_untold_import(finishing).await;
        if rescanned.is_ok() && self.unfinished_scans.leaves_result_to_repeat(id) {
            scan.left_to_its_repeat();
        } else {
            scan.rescanned(&rescanned);
        }
        (scan_id, rescanned)
    }

    async fn rescan_root(
        &self,
        id: FolderId,
        turn: BeingRead<'_>,
        how: &RescanRequest,
        mut on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<FolderRescan, LibraryError> {
        let root = self
            .store
            .database()
            .read(move |connection| library_root(connection, id.0))
            .await?;
        let name = folder_name(&root_folder(&root.locator));
        on_progress(ScanProgress::Finding { found: 0 });
        let standing_before = self.standing_before_scan(&root.locator).await;
        let rescan = if let Some(files) = self.files_of(&root.locator) {
            self.rescan_files(root.id, unplugging_kind(&root), files, how, on_progress)
                .await?
        } else {
            tracing::warn!("keep the books of a folder this device can't open");
            RescanOutcome::Unreachable.into()
        };
        self.note_unread(id, &rescan);
        self.let_reading_tree_go(&root.locator);
        let is_told = if let Some(cut_short) = &rescan.cut_short {
            self.note_cut_short(root.id, cut_short, root.unavailable_since_ms)
                .await?
        } else {
            self.note_availability(
                root.id,
                &root.locator,
                root.unavailable_since_ms,
                standing_before,
                &rescan.outcome,
            )
            .await?
        };
        drop(turn);
        if is_told {
            self.note_catalog_written();
        }
        Ok(FolderRescan {
            id,
            name,
            outcome: rescan.outcome,
            skipped_types: rescan.skipped_types,
        })
    }

    async fn rescan_files(
        &self,
        root: RootId,
        kind: RootKind,
        files: RootFiles,
        how: &RescanRequest,
        mut on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<Rescan, LibraryError> {
        let walking = walk(
            Arc::clone(&files.storage),
            files.folder.clone(),
            self.saved_panels().await?,
            &mut on_progress,
        );
        let Some(walked) = self
            .unless_wanted_from_silent(&files.storage, walking)
            .await
        else {
            let left = Left::unlisted(how.read_last.clone());
            self.leave_to_others(FolderId(root), how, left);
            return Ok(Rescan {
                cut_short: Some(CutShort::BeforeListing),
                ..RescanOutcome::Unreachable.into()
            });
        };
        match walked? {
            Ok(layout) => {
                let target = self.target(root, kind, files).await?;
                let rescanned = self
                    .rescan_unless_wanted(target, layout, how, on_progress)
                    .await?;
                let has_lost_books = matches!(
                    &rescanned.outcome,
                    RescanOutcome::Rescanned(changes)
                        if changes.removed.is_some_and(|removed| removed > 0)
                );
                if has_lost_books || rescanned.has_named_books {
                    self.note_catalog_written();
                }
                Ok(rescanned)
            }
            Err(error) => {
                tracing::warn!(%error, "keep the books of a folder the rescan can't read");
                Ok(RescanOutcome::Unreachable.into())
            }
        }
    }

    /// Reads a folder just added, whose books come back even when they had been removed before.
    async fn scan_unless_wanted(
        &self,
        target: Target,
        layout: Layout,
        kept: ResultKept,
        should_stop: impl Fn() -> bool + Clone + Sync + Send + 'static,
        on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<FolderScan, LibraryError> {
        let (id, storage) = (FolderId(target.root), Arc::clone(&target.storage));
        let FirstScan {
            found,
            unfinished,
            has_read_all,
        } = Box::pin(scan_until(
            &self.store,
            target,
            layout,
            &self.unfinished_moves.of(id.0),
            should_stop,
            self.catalog_turns.wanted_from_silent(&*storage),
            self.noting_writes(on_progress),
        ))
        .await?;
        if has_read_all {
            self.unfinished_moves.forget(id.0);
        }
        let how = RescanRequest {
            kept,
            ..RescanRequest::bringing_all_back()
        };
        match unfinished {
            Some(Unfinished::GaveWay { left }) => {
                self.leave_to_others(id, &how, Left::by_giving_way(left, BTreeSet::new()));
            }
            Some(Unfinished::Refused(refusal)) => {
                self.leave_until_answered(id, &how, refusal, storage);
            }
            None => {}
        }
        Ok(found)
    }

    async fn rescan_folder_added_again(
        &self,
        target: Target,
        layout: Layout,
        mut on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<Rescan, LibraryError> {
        let id = FolderId(target.root);
        let finishing = FinishingScan(self, id);
        let how = RescanRequest::bringing_all_back().taking_over(self.unfinished_scans.take(id));
        let rescanned = self
            .rescan_unless_wanted(target, layout, &how, |progress| {
                self.step_untold_import(id, &progress);
                on_progress(progress);
            })
            .await;
        if let Ok(rescan) = &rescanned {
            self.note_unread(id, rescan);
        }
        self.end_untold_import(finishing).await;
        rescanned
    }

    /// Reads a folder again, going on from where the books of each series went in a scan of it that stopped before its end.
    async fn rescan_unless_wanted(
        &self,
        target: Target,
        layout: Layout,
        how: &RescanRequest,
        on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<Rescan, LibraryError> {
        let root = target.root;
        let moves = self.unfinished_moves.of(root);
        let rescanned = self
            .rescan_going_on_from(moves, target, layout, how, on_progress)
            .await?;
        if matches!(rescanned.outcome, RescanOutcome::Rescanned(_)) {
            self.unfinished_moves.forget(root);
        }
        Ok(rescanned)
    }

    async fn rescan_going_on_from(
        &self,
        moves: MovesSoFar,
        target: Target,
        layout: Layout,
        how: &RescanRequest,
        on_progress: impl FnMut(ScanProgress) + Send,
    ) -> Result<Rescan, LibraryError> {
        let (id, storage) = (FolderId(target.root), Arc::clone(&target.storage));
        let late = LateBooks::met_before(how.read_last.clone());
        let mut unread = 0;
        let mut on_progress = self.noting_writes(on_progress);
        let unreadable = Arc::<AtomicU32>::default();
        let rescanning = Box::pin(rescan(
            &self.store,
            target,
            layout,
            RescanWork {
                removed_books: &how.removed_books,
                series_renames: how.series_renames,
                late: late.clone(),
                moves,
                unreadable: Arc::clone(&unreadable),
            },
            |progress| {
                if let ScanProgress::Reading { scanned, total } = progress {
                    unread = total.saturating_sub(scanned);
                }
                on_progress(progress);
            },
        ));
        if let Some(rescanned) = self.unless_wanted_from_silent(&storage, rescanning).await {
            if let Ok(Rescan {
                cut_short:
                    Some(CutShort::AfterListing {
                        refusal: Some(refusal),
                        ..
                    }),
                ..
            }) = &rescanned
            {
                self.leave_until_answered(id, how, refusal.clone(), storage);
            }
            return rescanned;
        }
        self.store.database().settle_volume_counts().await?;
        let others = unread.saturating_sub(late.count_left_to_last());
        let left = Left::by_giving_way(others, late.not_read());
        self.leave_to_others(id, how, left);
        Ok(Rescan {
            cut_short: Some(CutShort::AfterListing {
                unread: unread.saturating_add(unreadable.load(Ordering::Relaxed)),
                refusal: None,
            }),
            ..RescanOutcome::Unreachable.into()
        })
    }

    /// Does the work unless others wait for the library while the app behind the storage it reads from is silent.
    async fn unless_wanted_from_silent<T>(
        &self,
        storage: &Arc<dyn omnileaf_formats::Storage>,
        work: impl Future<Output = T>,
    ) -> Option<T> {
        tokio::select! {
            biased;
            done = work => Some(done),
            () = self.catalog_turns.wanted_from_silent(&**storage) => None,
        }
    }

    fn leave_to_others(&self, id: FolderId, how: &RescanRequest, left: Left) {
        tracing::warn!(folder = %id, "stop reading a folder whose app is silent, since others wait for the library");
        self.leave_unfinished(id, how, left);
    }

    fn leave_until_answered(
        &self,
        id: FolderId,
        how: &RescanRequest,
        refusal: Refusal,
        storage: Arc<dyn omnileaf_formats::Storage>,
    ) {
        let left = Left {
            books: refusal.left,
            late: refusal.late,
            refused_by: Some(storage),
        };
        self.leave_unfinished(id, how, left);
    }

    fn leave_unfinished(&self, id: FolderId, how: &RescanRequest, left: Left) {
        if let Some(unfinished) = how.left_unfinished(left) {
            self.unfinished_scans.note(id, unfinished);
        }
    }

    #[tracing::instrument(skip_all, fields(folder = %id))]
    pub async fn remove_books_of_emptied_folder(
        &self,
        id: FolderId,
    ) -> Result<BooksRemoval, LibraryError> {
        let _scanning = self.catalog_turns.take().await;
        let database = self.store.database();
        let root = database
            .read(move |connection| library_root(connection, id.0))
            .await?;
        let Some(files) = self.files_of(&root.locator) else {
            return Ok(BooksRemoval::Kept);
        };
        if root.kind != RootKind::Linked {
            return Ok(BooksRemoval::Kept);
        }
        let saved = self.saved_panels().await?;
        let walking = walk(Arc::clone(&files.storage), files.folder, saved, |_| {});
        let walked = self
            .unless_wanted_from_silent(&files.storage, walking)
            .await;
        let Some(walked) = walked else {
            return Ok(BooksRemoval::Kept);
        };
        match walked? {
            Ok(layout) if layout.is_empty() => {}
            Ok(_) => {
                database
                    .write(move |transaction| mark_root_available(transaction, root.id))
                    .await?;
                self.note_catalog_written();
                return Ok(BooksRemoval::Kept);
            }
            Err(_) => return Ok(BooksRemoval::Kept),
        }
        let removed = database
            .write(move |transaction| {
                let locations: Vec<PathBuf> = root_files(transaction, root.id)?
                    .into_iter()
                    .map(|file| file.location)
                    .collect();
                let held = remove_book_files(transaction, root.id, &locations)?;
                let removed = remove_books_without_files(transaction, &held)?;
                mark_root_available(transaction, root.id)?;
                Ok(removed)
            })
            .await?;
        self.note_catalog_written();
        Ok(BooksRemoval::Removed {
            books: saturating_u32(removed),
        })
    }

    #[tracing::instrument(skip_all)]
    pub async fn restore_folder_access<E: Send + 'static>(
        &self,
        mut resolve: impl FnMut(&AppleBookmark) -> Result<ResolvedBookmark, E> + Send + 'static,
    ) -> Result<Vec<(FolderId, E)>, LibraryError> {
        let bookmarked = self.store.database().read(bookmarked_roots).await?;
        if bookmarked.is_empty() {
            return Ok(Vec::new());
        }
        let resolved = spawn_blocking(move || {
            bookmarked
                .into_iter()
                .map(|root| {
                    let outcome = resolve(&root.bookmark).map(|resolved| ResolvedBookmark {
                        path: canonical_folder(resolved.path),
                        ..resolved
                    });
                    (root, outcome)
                })
                .collect::<Vec<_>>()
        })
        .await?;
        let mut unopened = Vec::new();
        let mut unreachable = Vec::new();
        let mut reopened = Vec::new();
        for (root, outcome) in resolved {
            match outcome {
                Ok(resolved) => reopened.push(Reopened::of(root, resolved)),
                Err(error) => {
                    unreachable.push(AsRead::of(&root));
                    unopened.push((FolderId(root.id), error));
                }
            }
        }
        self.note_reopened(unreachable, reopened).await?;
        Ok(unopened)
    }

    async fn note_reopened(
        &self,
        unreachable: Vec<AsRead>,
        reopened: Vec<Reopened>,
    ) -> Result<(), LibraryError> {
        let since_ms = self.now_ms();
        let _scanning = self.catalog_turns.take().await;
        let changed = self
            .store
            .database()
            .write(move |transaction| {
                note_bookmarks_opened(transaction, &unreachable, &reopened, since_ms)
            })
            .await?;
        if changed {
            self.note_catalog_written();
        }
        Ok(())
    }

    #[tracing::instrument(skip_all)]
    pub async fn rescan_folders(&self) -> Result<Vec<FolderRescan>, LibraryError> {
        let filings = self.android_imports.filings();
        let mut rescans = Vec::new();
        let turns: Vec<_> = self
            .folder_ids()
            .await?
            .into_iter()
            .map(|id| (id, self.tree_standings.reading(id.0)))
            .collect();
        for (id, turn) in turns {
            if self.android_imports.is_filing_or_filed_since(id, filings) {
                continue;
            }
            rescans.extend(unless_removed(self.rescan_folder_counted(id, turn).await)?);
        }
        Ok(self.counts_told(rescans))
    }

    async fn folder_ids(&self) -> Result<Vec<FolderId>, LibraryError> {
        let folders = self.listed_folders().await?;
        Ok(folders.into_keys().collect())
    }

    async fn note_scheduled_rescan(
        &self,
        conditions: &impl RescanConditions,
        folders: &BTreeMap<FolderId, Option<PathBuf>>,
        rescan: &FolderRescan,
    ) {
        match &rescan.outcome {
            RescanOutcome::Rescanned(_) => {
                let storage = match folders.get(&rescan.id) {
                    Some(Some(path)) => storage_within_limit(conditions, path).await,
                    Some(None) | None => Storage::Local,
                };
                self.schedule()
                    .read(rescan.id, storage, self.store.clock().now_unix_ms());
            }
            RescanOutcome::Unreachable | RescanOutcome::FoundEmpty => {
                self.schedule()
                    .missed(rescan.id, self.store.clock().now_unix_ms());
            }
        }
    }

    async fn listed_folders(&self) -> Result<BTreeMap<FolderId, Option<PathBuf>>, LibraryError> {
        let mut folders = BTreeMap::new();
        let mut after = None;
        loop {
            let request = PageRequest {
                after,
                size: PageSize::try_from(FOLDERS_PER_PAGE)?,
            };
            let page = self
                .store
                .database()
                .read(move |connection| library_roots(connection, &request))
                .await?;
            folders.extend(page.items.into_iter().map(|root| {
                (
                    FolderId(root.id),
                    root.locator.local_path().map(Path::to_path_buf),
                )
            }));
            match page.next {
                Some(next) => after = Some(next),
                None => return Ok(folders),
            }
        }
    }

    #[tracing::instrument(skip_all, fields(%language))]
    pub async fn set_language(&self, language: AppLanguage) -> Result<(), LibraryError> {
        Ok(self.store.sort_titles_for(language.0).await?)
    }

    #[must_use]
    pub fn subscribe(&self) -> broadcast::Receiver<Changed> {
        self.store.subscribe()
    }

    #[must_use]
    pub fn subscribe_to_profile_changes(&self) -> watch::Receiver<()> {
        self.store.subscribe_to_profile_changes()
    }

    #[must_use]
    pub fn folder_scans(&self) -> &FolderScans {
        &self.folder_scans
    }

    #[must_use]
    pub fn changes(&self) -> LibraryChanges {
        LibraryChanges {
            catalog: self.catalog_writes.subscribe(),
            synced: self.store.subscribe(),
        }
    }

    #[must_use]
    pub fn home_choice_told(&self, choice: HomeChoice) -> HomeChoice {
        self.counts_told(choice)
    }

    pub fn found_library(&self) -> Option<FoundLibrary> {
        let _ = &self.store;
        None
    }

    pub async fn first_launch_finished(&self) -> Result<bool, LibraryError> {
        Ok(self.store.database().read(first_launch_finished).await?)
    }

    #[tracing::instrument(skip_all)]
    pub async fn finish_first_launch(&self) -> Result<(), LibraryError> {
        let finished_at_ms = self.now_ms();
        Ok(self
            .store
            .database()
            .write(move |transaction| finish_first_launch(transaction, finished_at_ms))
            .await?)
    }

    async fn set_home(&self, home: PathBuf) -> Result<(), LibraryError> {
        let home = canonical_folder(home);
        let added_at_ms = self.now_ms();
        let private_places = Arc::clone(&self.private_places);
        self.store
            .database()
            .write(move |transaction| {
                private_places.forget_listed(transaction)?;
                settle_home(transaction, &home, added_at_ms)?;
                private_places.forget_listed(transaction)
            })
            .await?;
        Ok(())
    }

    async fn folder_to_read(&self, picked: RootLocator) -> Result<RootLocator, LibraryError> {
        let picked = canonical_locator(picked);
        let Some(home) = self.store.database().read(home_root).await? else {
            return Ok(picked);
        };
        let (folder, home_folder) = (root_folder(&picked), root_folder(&home.locator));
        let is_inside_home = folder != home_folder && folder.starts_with(&home_folder);
        if !is_inside_home {
            return Ok(picked);
        }
        let Some(files) = self.files_of(&picked) else {
            return Ok(picked);
        };
        let folder = files.folder.clone();
        spawn_blocking(move || files.storage.entries(&files.folder))
            .await?
            .map_err(|source| LibraryError::FolderUnreadable {
                path: folder,
                source,
            })?;
        Ok(home.locator)
    }

    async fn link(&self, locator: RootLocator) -> Result<LinkedRoot, LibraryError> {
        let root = NewRoot {
            kind: RootKind::Linked,
            locator,
            added_at_ms: self.now_ms(),
        };
        Ok(self
            .store
            .database()
            .write(move |transaction| {
                let is_new = root_at_locator(transaction, &root.locator)?.is_none();
                let id = add_root(transaction, &root)?;
                mark_root_available(transaction, id)?;
                Ok(LinkedRoot {
                    id,
                    replaced: root_was_replaced(transaction, id)?,
                    kind: library_root(transaction, id)?.kind,
                    is_new,
                })
            })
            .await?)
    }

    async fn standing_before_scan(&self, locator: &RootLocator) -> Option<TreeStanding> {
        match locator {
            RootLocator::AndroidTree(tree) => self.tree_standings.before_scan(tree).await,
            RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => None,
        }
    }

    /// Takes a folder that was listed as there, however little of it was read, and never one as missing.
    async fn note_cut_short(
        &self,
        root: RootId,
        cut_short: &CutShort,
        unavailable_since_ms: Option<i64>,
    ) -> Result<bool, LibraryError> {
        match cut_short {
            CutShort::BeforeListing => Ok(false),
            CutShort::AfterListing { .. } => self.note_there(root, unavailable_since_ms).await,
        }
    }

    async fn note_there(
        &self,
        root: RootId,
        unavailable_since_ms: Option<i64>,
    ) -> Result<bool, LibraryError> {
        self.tree_standings.forget_failed_scan(root);
        if unavailable_since_ms.is_none() {
            return Ok(false);
        }
        self.store
            .database()
            .write(move |transaction| mark_root_available(transaction, root))
            .await?;
        Ok(true)
    }

    /// Says whether readers of the library are to be told that what it holds of the folder changed.
    async fn note_availability(
        &self,
        root: RootId,
        locator: &RootLocator,
        unavailable_since_ms: Option<i64>,
        standing_before: Option<TreeStanding>,
        outcome: &RescanOutcome,
    ) -> Result<bool, LibraryError> {
        if matches!(outcome, RescanOutcome::Rescanned(_)) {
            return self.note_there(root, unavailable_since_ms).await;
        }
        let has_another_cause = if let (
            RescanOutcome::Unreachable,
            RootLocator::AndroidTree(tree),
        ) = (outcome, locator)
        {
            self.tree_standings
                .note_failed_scan(root, tree, standing_before)
                .await
        } else {
            self.tree_standings.forget_failed_scan(root);
            false
        };
        let since_ms = self.now_ms();
        let looks_empty = matches!(outcome, RescanOutcome::FoundEmpty);
        let is_new = unavailable_since_ms.is_none();
        let changed = self
            .store
            .database()
            .write(move |transaction| {
                if is_new {
                    mark_root_unavailable(transaction, root, since_ms)?;
                }
                note_root_looks_empty(transaction, root, looks_empty)
            })
            .await?;
        Ok(is_new || changed || has_another_cause)
    }

    fn noting_writes<'a>(
        &'a self,
        mut on_progress: impl FnMut(ScanProgress) + Send + 'a,
    ) -> impl FnMut(ScanProgress) + Send + 'a {
        move |progress| {
            if matches!(progress, ScanProgress::Reading { scanned, .. } if scanned > 0) {
                self.note_catalog_written();
            }
            on_progress(progress);
        }
    }

    fn note_catalog_written(&self) {
        self.catalog_generation.fetch_add(1, Ordering::AcqRel);
        if self.catalog_writes.send(CatalogWritten).is_err() {
            tracing::trace!("no one is listening for library changes");
        }
    }

    async fn dispose_files(
        &self,
        files: Vec<BookFileToRemove>,
        disposal: &impl FileDisposal,
    ) -> Vec<FileRemoval> {
        let mut roots: BTreeMap<RootId, RemovalRoot> = BTreeMap::new();
        let mut removals = Vec::with_capacity(files.len());
        for file in &files {
            let root = match roots.entry(file.root_id) {
                btree_map::Entry::Occupied(known) => known.into_mut(),
                btree_map::Entry::Vacant(unchecked) => {
                    unchecked.insert(self.removal_root_of(&file.root).await)
                }
            };
            removals.push(removal_of(file, root, disposal).await);
        }
        removals
    }

    async fn removal_root_of(&self, locator: &RootLocator) -> RemovalRoot {
        match self.files_of(locator) {
            Some(RootFiles { storage, folder }) => RemovalRoot::opened(storage, folder).await,
            None => RemovalRoot::closed(DisposalFailure::Unsupported),
        }
    }

    fn file_in(&self, locator: &RootLocator, location: &Path) -> Option<FileInStorage> {
        let storage = match locator {
            RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => {
                Arc::clone(&self.local_storage)
            }
            RootLocator::AndroidTree(tree) => self.reading_tree(tree)?,
        };
        Some(FileInStorage {
            storage,
            path: root_folder(locator).join(location),
            app: CloudApp::behind(locator),
        })
    }

    fn let_reading_tree_go(&self, locator: &RootLocator) {
        if let RootLocator::AndroidTree(tree) = locator {
            self.reading_trees
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .retain(|(kept, _)| kept.uri() != tree.uri());
        }
    }

    fn reading_tree(&self, tree: &AndroidTree) -> Option<Arc<dyn omnileaf_formats::Storage>> {
        let mut kept = self
            .reading_trees
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some((_, storage)) = kept.iter().find(|(kept, _)| kept == tree) {
            return Some(Arc::clone(storage));
        }
        let storage = self.keep_tree.as_ref().or(self.open_tree.as_ref())?(tree);
        kept.retain(|(kept, _)| kept.uri() != tree.uri());
        kept.push((tree.clone(), Arc::clone(&storage)));
        Some(storage)
    }

    fn files_of(&self, locator: &RootLocator) -> Option<RootFiles> {
        let (storage, folder) = open_root(&self.local_storage, self.open_tree.as_ref(), locator)?;
        Some(RootFiles { storage, folder })
    }

    pub(crate) fn root_opener(&self) -> OpenRoot {
        let local = Arc::clone(&self.local_storage);
        let open_tree = self.open_tree.clone();
        Arc::new(move |locator| open_root(&local, open_tree.as_ref(), locator))
    }

    async fn target(
        &self,
        root: RootId,
        kind: RootKind,
        files: RootFiles,
    ) -> Result<Target, LibraryError> {
        Ok(Target {
            root,
            kind,
            storage: files.storage,
            folder: files.folder,
            hidden: self.hidden_file_types().await?,
            added_at_ms: self.now_ms(),
            open_root: self.root_opener(),
        })
    }

    fn schedule(&self) -> sync::MutexGuard<'_, RescanSchedule> {
        self.schedule.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn now_ms(&self) -> i64 {
        i64::try_from(self.store.clock().now_unix_ms()).unwrap_or(i64::MAX)
    }
}

fn group_bookmark_pages(places: Vec<(omnileaf_sync_proto::BookId, u32)>) -> Vec<ClearedBookmarks> {
    let mut by_book = BTreeMap::<_, Vec<_>>::new();
    let mut book_order = Vec::new();
    for (book, page) in places {
        let pages = by_book.entry(book).or_insert_with(|| {
            book_order.push(book);
            Vec::new()
        });
        pages.push(page);
    }
    book_order
        .into_iter()
        .filter_map(|book| {
            by_book.remove(&book).map(|pages| ClearedBookmarks {
                book: BookId(book),
                pages,
            })
        })
        .collect()
}

fn bookmarks_to_clear(
    writer: &Writer<'_>,
    books: Vec<BookId>,
) -> Result<Vec<ClearedBookmarks>, omnileaf_db::Error> {
    let mut asked = std::collections::HashSet::new();
    let mut held = Vec::new();
    for book in books.into_iter().filter(|book| asked.insert(*book)) {
        let pages = writer.bookmarked_pages(book.0)?;
        if !pages.is_empty() {
            held.push(ClearedBookmarks { book, pages });
        }
    }
    Ok(held)
}

/// An Android tree can be revoked or unmounted whichever folder it is, so a home tree that lists empty is read like a linked folder that lost its drive.
fn unplugging_kind(root: &LibraryRoot) -> RootKind {
    match root.locator {
        RootLocator::AndroidTree(_) => RootKind::Linked,
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => root.kind,
    }
}

/// A network share that went away can leave the question of where a folder is stored unanswered, so no answer in time counts as local.
async fn storage_within_limit(conditions: &impl RescanConditions, folder: &Path) -> Storage {
    timeout(STORAGE_CHECK_TIMEOUT, conditions.storage_of(folder))
        .await
        .unwrap_or_else(|_| {
            tracing::warn!(folder = %folder.display(), "find where a folder is stored in time");
            Storage::Local
        })
}

fn listed_file_type(stored: String) -> Option<FileType> {
    FileType::try_from(stored)
        .inspect_err(|error| tracing::warn!(%error, "list a hidden file type"))
        .ok()
}

fn canonical_locator(locator: RootLocator) -> RootLocator {
    match locator {
        RootLocator::Path(path) => RootLocator::Path(canonical_folder(path)),
        RootLocator::AppleBookmark { path, bookmark } => RootLocator::AppleBookmark {
            path: canonical_folder(path),
            bookmark,
        },
        android @ RootLocator::AndroidTree(_) => android,
    }
}

/// Spells a folder reached through Apple's `/private` links, such as `/private/var`, the way the shorter link does.
#[cfg(target_vendor = "apple")]
fn canonical_folder(folder: PathBuf) -> PathBuf {
    match folder.strip_prefix(APPLE_PRIVATE_FOLDER) {
        Ok(linked) if linked.starts_with(APPLE_FOLDER_LINKED_TO_PRIVATE) => {
            Path::new("/").join(linked)
        }
        _ => folder,
    }
}

#[cfg(not(target_vendor = "apple"))]
fn canonical_folder(folder: PathBuf) -> PathBuf {
    folder
}

fn unless_removed(
    rescan: Result<FolderRescan, LibraryError>,
) -> Result<Option<FolderRescan>, LibraryError> {
    match rescan {
        Ok(rescan) => Ok(Some(rescan)),
        Err(LibraryError::FolderNotFound { id }) => {
            tracing::debug!(folder = %id, "skip a folder removed since the rescan listed it");
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

impl From<omnileaf_db::Error> for LibraryError {
    fn from(error: omnileaf_db::Error) -> Self {
        match error {
            omnileaf_db::Error::UnknownRoot { id } => Self::FolderNotFound { id: FolderId(id) },
            omnileaf_db::Error::HomeRoot { id } => Self::HomeFolderKept { id: FolderId(id) },
            omnileaf_db::Error::SearchTooLong { chars, max } => Self::SearchTooLong { chars, max },
            omnileaf_db::Error::CursorForAnotherList => Self::CursorForAnotherList,
            omnileaf_db::Error::BookmarkNoteContainsNul => Self::BookmarkNoteContainsNul,
            omnileaf_db::Error::BookmarkNotePageOutOfRange => Self::BookmarkNotePageOutOfRange,
            omnileaf_db::Error::TagsChanged { series } => Self::TagsChanged {
                id: SeriesId(series),
            },
            other => Self::Database(other),
        }
    }
}

fn overview_with_books(
    connection: &Connection,
    id: SeriesId,
) -> Result<Option<StoredOverview>, omnileaf_db::Error> {
    Ok(series_overview(connection, id.0)?.filter(StoredOverview::holds_books))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShownInTree {
    pub tree: AndroidTree,
    pub folder: PathBuf,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ShownOnDisk {
    File(PathBuf),
    Folder(PathBuf),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SeriesShown {
    Tree(ShownInTree),
    Disk(ShownOnDisk),
}

enum SeriesPlace {
    Book(BookToRead),
    Emptied(EmptiedFolder),
}

impl SeriesPlace {
    fn shown(self) -> SeriesShown {
        match self {
            Self::Book(book) => match book.root {
                RootLocator::AndroidTree(tree) => SeriesShown::Tree(ShownInTree {
                    tree,
                    folder: folder_holding(&book.location),
                }),
                root @ (RootLocator::Path(_) | RootLocator::AppleBookmark { .. }) => {
                    SeriesShown::Disk(ShownOnDisk::File(root_folder(&root).join(&book.location)))
                }
            },
            Self::Emptied(EmptiedFolder { root, folder }) => match root {
                RootLocator::AndroidTree(tree) => SeriesShown::Tree(ShownInTree { tree, folder }),
                root @ (RootLocator::Path(_) | RootLocator::AppleBookmark { .. }) => {
                    SeriesShown::Disk(ShownOnDisk::Folder(root_folder(&root).join(folder)))
                }
            },
        }
    }
}

struct EmptiedFolder {
    root: RootLocator,
    folder: PathBuf,
}

fn first_book_to_read(
    connection: &Connection,
    id: SeriesId,
) -> Result<Option<BookToRead>, omnileaf_db::Error> {
    let request = PageRequest {
        after: None,
        size: PageSize::try_from(1)?,
    };
    let page = series_books(connection, id.0, BookListing::IN_ORDER, &request)?;
    page.items
        .first()
        .map_or(Ok(None), |book| book_to_read(connection, book.id))
}

fn emptied_folder(
    connection: &Connection,
    id: SeriesId,
) -> Result<Option<EmptiedFolder>, omnileaf_db::Error> {
    let Some(place) = emptied_series_place(connection, id.0)? else {
        return Ok(None);
    };
    Ok(Some(EmptiedFolder {
        root: library_root(connection, place.root)?.locator,
        folder: place.folder,
    }))
}

fn shown_in_tree(found: BookToRead) -> Option<ShownInTree> {
    match found.root {
        RootLocator::AndroidTree(tree) => Some(ShownInTree {
            tree,
            folder: folder_holding(&found.location),
        }),
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => None,
    }
}

fn folder_holding(location: &Path) -> PathBuf {
    location.parent().map(Path::to_path_buf).unwrap_or_default()
}

fn file_to_show(book: &BookToRead) -> Option<PathBuf> {
    match book.root {
        RootLocator::AndroidTree(_) => None,
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => {
            Some(root_folder(&book.root).join(&book.location))
        }
    }
}

#[cfg(test)]
mod repeat_tests {
    use super::{Left, MOST_IDLE_REPEATS, PathBuf, RescanRequest};

    const BOOKS: u32 = 100;

    /// How many repeats in a row a folder gets when each scan leaves what `left_by` tells of the scans before it.
    fn repeats(left_by: impl Fn(u32) -> Left) -> u32 {
        let mut scan = RescanRequest::UNASKED;
        let mut repeats = 0;
        while let Some(unfinished) = scan.left_unfinished(left_by(repeats)) {
            scan = RescanRequest::finishing(unfinished);
            repeats += 1;
        }
        repeats
    }

    fn left_after(books_read: u32, late: u32) -> Left {
        Left {
            books: BOOKS.saturating_sub(books_read + late),
            late: (0..late)
                .map(|book| PathBuf::from(book.to_string()))
                .collect(),
            refused_by: None,
        }
    }

    #[test]
    fn a_folder_whose_every_book_comes_late_is_repeated_only_so_often() {
        assert_eq!(repeats(|scan| left_after(0, scan + 1)), MOST_IDLE_REPEATS);
    }

    #[test]
    fn a_folder_of_which_each_repeat_reads_a_book_is_repeated_until_none_is_left() {
        let scans_until_none_is_left = BOOKS / 2 + 1;

        assert_eq!(
            repeats(|scan| left_after(scan, scan + 1)),
            scans_until_none_is_left
        );
    }

    #[test]
    fn a_folder_that_leaves_as_many_books_as_before_is_not_repeated_again() {
        assert_eq!(repeats(|_| left_after(0, 1)), 1);
    }
}

#[cfg(test)]
mod backup_turn_tests {
    use std::{
        cell::RefCell,
        future::{Future, poll_fn, ready},
        sync::mpsc,
        task::Poll,
        time::Duration,
    };

    use omnileaf_testkit::ScratchFolder;

    use super::Library;
    use crate::{
        BackupMaking, BookId, LibraryBackup, SystemClock, read_backup_snapshot, take_backup_turn,
    };

    fn block_writer(library: &Library) -> mpsc::Sender<()> {
        let (release, held) = mpsc::channel();
        let queued = library.store.database().write(move |_| {
            let _released = held.recv();
            Ok(())
        });
        drop(queued);
        release
    }

    enum RestoreCase {
        DirectCommit,
        SafetyCopyCommit,
        SafetyCopyRollback,
    }

    async fn cancel_restore_while_writer_is_blocked(case: RestoreCase) {
        const WAIT_LIMIT: Duration = Duration::from_secs(10);
        let keeping = !matches!(case, RestoreCase::DirectCommit);
        let fails = matches!(case, RestoreCase::SafetyCopyRollback);
        let folder = ScratchFolder::new("cancelled-restore-turn");
        let library = Library::open(folder.path().to_path_buf(), SystemClock)
            .await
            .unwrap();
        let making = || BackupMaking {
            app_version: "1".to_owned(),
            device: "Sample device".to_owned(),
            made_at_ms: 0,
            utc_offset_minutes: 0,
            tells_counts: false,
        };
        let incoming = library.export_backup(making(), Vec::new()).await.unwrap();
        let backup = LibraryBackup::parse(&incoming.out).unwrap();
        let book = BookId::try_from("0190a3e4-0000-8000-8000-000000000001".to_owned()).unwrap();
        library
            .set_bookmark_note(book, 0, "Original".to_owned())
            .await
            .unwrap();
        let before = read_backup_snapshot(folder.path()).unwrap().digest();
        if fails {
            library
                .store
                .database()
                .write(|transaction| {
                    transaction.execute_batch(
                        "CREATE TRIGGER fail_restore BEFORE DELETE ON book_bookmark_note
                     BEGIN SELECT RAISE(ABORT, 'test restore failure'); END",
                    )?;
                    Ok(())
                })
                .await
                .unwrap();
        }

        let release = RefCell::new((!keeping).then(|| block_writer(&library)));
        let mut restore = Box::pin(async {
            if keeping {
                library
                    .restore_backup_keeping(backup, making(), |_| {
                        release.replace(Some(block_writer(&library)));
                        ready(Ok::<_, ()>(()))
                    })
                    .await
                    .unwrap();
            } else {
                library.restore_backup(backup).await.unwrap();
            }
        });
        tokio::time::timeout(
            WAIT_LIMIT,
            poll_fn(|cx| {
                assert!(restore.as_mut().poll(cx).is_pending());
                if release.borrow().is_some() && library.catalog_turns.try_take().is_none() {
                    Poll::Ready(())
                } else {
                    Poll::Pending
                }
            }),
        )
        .await
        .unwrap();
        drop(restore);
        assert!(library.catalog_turns.try_take().is_none());

        let mut backup_job = Box::pin(take_backup_turn());
        assert!(
            poll_fn(|cx| Poll::Ready(backup_job.as_mut().poll(cx)))
                .await
                .is_pending()
        );

        release.into_inner().unwrap().send(()).unwrap();
        let _turn = tokio::time::timeout(WAIT_LIMIT, backup_job).await.unwrap();
        let after = read_backup_snapshot(folder.path()).unwrap().digest();
        assert_eq!(before == after, fails);
        assert_eq!(
            library
                .bookmark_note(book, 0)
                .await
                .unwrap()
                .as_ref()
                .map(crate::BookmarkNote::as_str),
            fails.then_some("Original")
        );
        assert!(library.bookmark_change_lock.try_lock().is_ok());
    }

    #[tokio::test]
    async fn cancelled_plain_restore_holds_the_backup_turn_until_the_writer_commits() {
        cancel_restore_while_writer_is_blocked(RestoreCase::DirectCommit).await;
    }

    #[tokio::test]
    async fn cancelled_restore_with_a_safety_copy_holds_the_backup_turn_until_commit() {
        cancel_restore_while_writer_is_blocked(RestoreCase::SafetyCopyCommit).await;
    }

    #[tokio::test]
    async fn cancelled_restore_releases_the_backup_turn_on_writer_failure() {
        cancel_restore_while_writer_is_blocked(RestoreCase::SafetyCopyRollback).await;
    }
}
