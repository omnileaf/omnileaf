mod adult_content;
mod android_imports;
mod app_info;
mod app_language;
mod background_lane;
mod book_details;
mod book_names;
mod book_numbering;
mod book_numbers;
mod book_reader;
mod bookmark_access;
mod books_removal;
mod byte_budget;
mod catalog_turns;
mod chapter_volumes;
mod clock;
mod content_digests;
mod cover_choice;
mod cover_path;
mod cover_thumbnails;
mod crash_report;
mod decode_permits;
mod device_class;
mod dropped_files;
mod error_chain;
mod external_storage;
mod file_disposal;
mod file_in_storage;
mod file_stamp;
mod file_type;
mod folder_scans;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod folder_watch;
mod found_library;
mod history;
mod home_folder_setting;
mod home_move;
mod ipc_brand;
mod lane;
mod late_books;
mod library;
mod library_backup;
mod library_book;
mod library_category;
mod library_changes;
mod library_chapter_search;
mod library_folder;
mod library_folder_group;
mod library_labels;
mod library_layout;
mod library_listing;
mod library_removal;
mod library_search;
mod library_section;
mod library_series;
mod library_tabs;
mod library_undo;
mod library_view;
mod library_writer;
mod linux_share;
mod log_stand_ins;
mod macos_share;
mod missing_folder;
mod missing_volumes;
mod moved_home;
mod network_share;
mod open_books;
mod opened_book;
mod opened_file;
mod overlapped_reads;
mod own_places;
mod page_lane;
mod page_panels;
mod page_path;
mod page_sizes;
mod page_thumbnail_path;
mod pages;
mod panel_file_name;
mod per_app;
mod picked_picture;
mod placement;
mod problem_report;
mod project_link;
mod reading_pace;
mod reading_progress;
mod reading_session;
mod ready_book;
mod recent_log;
mod release_notes;
mod report_code;
mod rescan;
mod rescan_conditions;
mod rescan_plan;
mod rescan_replacement;
mod rescan_schedule;
mod rescan_staging;
mod resource;
mod resource_router;
mod saturating_u32;
mod saved_panels;
mod saved_report;
mod scan;
mod scan_counts;
mod scan_target;
mod series_details;
mod series_naming;
mod series_numbering;
mod series_overview;
mod series_volume;
mod settling;
mod side_borders;
mod skipped_types;
mod stand_ins;
mod storage_use;
mod tree_standing;
mod unfinished_scans;
mod unread_books;
mod unreadable_book;
mod utc_offset;
mod value_source;
mod version_details;
mod weighted_semaphore;
mod windows_share;

pub use adult_content::{AdultContent, AdultTreatment, Veil};
pub use app_info::{AppInfo, Platform, WindowBackdrop};
pub use app_language::AppLanguage;
pub use book_numbers::{BookKind, BookNumber, BookSection, NumberRange};
pub use bookmark_access::ResolvedBookmark;
pub use books_removal::BooksRemoval;
pub use chapter_volumes::ChapterVolume;
pub use clock::SystemClock;
pub use cover_choice::{CoverChoice, CoverPage, CoverPages, CoverPlacement, SeriesCoverError};
pub use cover_path::{CoverPath, MalformedCoverPath, path_for_logs};
pub use crash_report::{
    CrashOrigin, CrashReport, CrashReportError, CrashReportFile, CrashReportId, CrashReportOffers,
    CrashedApp, InterfaceError, PanicDetails, SourceLocation, UnsavedCrashReport, contain_panic,
    is_panic_contained,
};
pub use dropped_files::{
    DropError, DropMode, DropOutcome, DropSummary, RefusalReason, RefusedDrop,
};
pub use error_chain::{describe_error, has_timed_out};
pub use external_storage::{storage_by_device, storage_in_mountinfo, storage_of_windows_path};
pub use file_disposal::{Disposal, DisposalFailure, FileDisposal, FileFate, NoDisposal};
pub use file_type::FileType;
pub use folder_scans::{
    FolderBeingAdded, FolderScanState, FolderScans, ImportStep, ResultKept, ScanCount, ScanEnded,
    ScanFailure, ScanId, ScanStep, ScanTask, StartedBy,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use folder_watch::{FolderWatch, FolderWatchSwitch};
pub use found_library::{FoundLibrary, found_library_in};
pub use history::{
    BookSessions, HistoryCursor, HistoryEntry, HistoryMark, HistoryOf, HistoryPage, HistorySeries,
    LocalDay, ReadTo, ReadingDay, ReadingSummary, ReadingWeek,
};
pub use home_folder_setting::{
    HomeArrival, HomeAtLaunch, HomeChoice, HomeFolderError, HomeFolderSetting,
};
pub use lane::LaneStopped;
pub use library::{
    AndroidImport, Library, LibraryError, LibraryFolders, NameLimit, OpenTree, SeriesShown,
    ShownInTree, ShownOnDisk,
};
pub use library_backup::{
    BackupFolder, BackupFolderKind, BackupHeader, BackupHolds, BackupMaking, BackupPassword,
    BackupRefusal, BackupSaveFailure, BackupSnapshot, BackupTurn, ExportedBackup, HistoryLeftOut,
    LibraryBackup, LibraryBackupPreview, RecordCounts, RestoreId, RestorePreview, RestoreRefused,
    Restored, SafetyCopy, read_backup_snapshot, read_home_tree, restores_begun, take_backup_turn,
    take_backup_turn_blocking, try_take_backup_turn,
};
pub use library_book::{
    BookCursor, BookFileState, BookId, BookReading, BooksShown, ClearedBookmarks, ReadMark,
    SeriesBook, SeriesBookListing, SeriesBookPage,
};
pub use library_category::{CategoryId, CategoryRename, LibraryCategory, UndoableCategoryRename};
pub use library_changes::{
    LIBRARY_CHANGES_GATHERED_FOR, LibraryChanged, LibraryChanges, changes_folder_count_visibility,
};
pub use library_chapter_search::{ChapterCursor, ChapterHit, ChapterHitPage, ChapterTitleSource};
pub use library_folder::{
    FolderCursor, FolderId, FolderKind, FolderPage, FolderShown, LibraryFolder, home_location,
    home_tree_location,
};
pub use library_folder_group::{
    FolderGroupCursor, FolderGroupId, FolderGroupPage, LibraryFolderGroup,
};
pub use library_labels::{
    CategoryHeld, LabelChanges, LabelTagSources, LibraryTag, SeriesLabels, TagHeld,
};
pub use library_listing::{
    Inclusion, LibraryFilter, LibraryFilterChoices, LibraryListing, LibrarySort, LibrarySortBy,
    SeriesFormat, SmartFilter, SortDirection,
};
pub use library_removal::{
    FileOutcome, FileRemoval, RemovalFailure, RemovalPreview, RemovalReport, RemovalTarget,
};
pub use library_search::{
    FoundDetail, FoundSeries, FoundSeriesPage, LibrarySearch, ListedTitles, ReadingPlace,
    SeriesMatch, SpellingSuggestion,
};
pub use library_section::LibrarySection;
pub use library_series::{LibrarySeries, SeriesCursor, SeriesId, SeriesPage};
pub use library_tabs::{LibraryTab, LibraryTabId};
pub use library_undo::{LibraryUndoId, LibraryUndoOutcome};
pub use library_view::{
    CoversPerRow, CoversPerRowCount, CoversPerRowOutOfRange, CoversPerRowRange, CoversPerRowRanges,
    DesktopCoversPerRow, LibraryDisplay, LibraryGrouping, LibraryView, OnCovers, PhoneCoversPerRow,
    TabletCoversPerRow,
};
pub use library_writer::{LibraryWriter, WriterCursor, WriterPage};
pub use linux_share::{MountTables, unreachable_linux_share};
pub use log_stand_ins::{CleanedLog, LogStandIns};
pub use missing_folder::{FolderProblem, MissingFolder};
pub use network_share::{NetworkShare, ShareAddress, ShareLookup, ShareSignIn, UnreachableShare};
pub use omnileaf_db::catalog::{AndroidTree, AppleBookmark, RootLocator, TreeUri};
pub use omnileaf_db::saved_panels::SavedPanel;
pub use omnileaf_db::store::{BookmarkNote, Changed, Clock};
pub use omnileaf_imaging::{
    CropTurn, ImagingError, PageFormat, PanelCrop, PanelCropError, PanelPng, PanelRect,
    Size as PanelCropSize,
};
pub use opened_book::{
    BookDamage, BookFile, BookPage, BookPlace, DamageCause, OpenedBook, PageDimensions,
    ProbedFormat, ReadingDirection, SeriesNeighbour,
};
pub use opened_file::{FileToRead, OpenFileError};
pub use own_places::OwnPlaces;
pub use page_panels::{
    PagePanelCropError, PagePanelCropRequest, PagePanelRect, PagePanels, PagePanelsError,
    PagePanelsRequest,
};
pub use page_path::{MalformedPagePath, PageCrop, PagePath};
pub use page_thumbnail_path::{MalformedPageThumbnailPath, PageThumbnailPath};
pub use pages::OpenBookError;
pub use panel_file_name::PLAIN_PANEL_FILE_NAME;
pub use picked_picture::{
    CoverPick, MAX_PICKED_PICTURE_BYTES, MalformedPickedPicturePath, PickedPicture,
    PickedPicturePath,
};
pub use problem_report::{ProblemReport, ProblemReportPreview};
pub use project_link::ProjectLink;
pub use reading_progress::{ReadingArrival, ReadingSaved};
pub use reading_session::READING_SAVE_DELAY;
pub use ready_book::{ReadyBookRequest, ReadyCause};
pub use recent_log::RecentLog;
pub use release_notes::{
    ChangeEntry, ChangeKind, LastSeen, ReleaseNotes, ReleaseNotesError, VersionNotes, WhatsNew,
    WhatsNewNotice,
};
pub use report_code::{NotAReportCode, ReportCode};
pub use rescan::{FileChanges, FolderRescan, RescanOutcome};
pub use rescan_conditions::{
    EXTERNAL_RESCAN_EVERY, PowerMode, RESCAN_EVERY, RescanConditions, Storage,
};
pub use resource::Resource;
pub use resource_router::{ResourceRouter, ResourceRouterError};
pub use saved_report::{ReportTime, SavedPlace, SavedProblemReport, SecondOfDay, folder_shown};
pub use scan::FolderScan;
pub(crate) use scan::ScanProgress;
pub use series_details::{
    DetailEditId, DetailEdits, DetailField, DetailSubmission, EditedPeople, EditedSummary,
    EditedTags, EditedTitle, SeriesDetails, SeriesPerson, SourcedLanguage, SourcedYear,
};
pub use series_numbering::{NumberRangeSummary, SeriesNumbering};
pub use series_overview::{
    CreatorSeries, CreditRole, RelatedReason, RelatedSeries, SeriesConnection, SeriesCreator,
    SeriesDetailSource, SeriesDetailSources, SeriesOverview, SeriesSection, VolumesRead,
};
pub use series_volume::SeriesVolume;
pub use skipped_types::SkippedType;
pub use stand_ins::{NumberedName, StandInKind, StandInsAsked, StandInsFound};
pub use storage_use::{CacheSizes, LOW_SPACE_BYTES, StorageUse, VolumeSpace, database_bytes};
pub use tree_standing::{AskTreeStanding, TreeStanding};
pub use utc_offset::{UtcOffset, UtcOffsetOutOfRange};
pub use value_source::ValueSource;
pub use version_details::{BuildProfile, VersionDetails};
pub use windows_share::unreachable_windows_share;

#[derive(Debug)]
pub struct Core {
    app_info: AppInfo,
}

impl Core {
    #[must_use]
    pub fn new() -> Self {
        Self {
            app_info: AppInfo {
                version: env!("CARGO_PKG_VERSION").to_owned(),
                platform: Platform::CURRENT,
                source_code: ProjectLink::SourceCode.address().to_owned(),
                is_development_build: BuildProfile::CURRENT == BuildProfile::Debug,
                window_backdrop: WindowBackdrop::None,
                checks_for_updates: false,
            },
        }
    }

    #[must_use]
    pub fn with_window_backdrop(self, window_backdrop: WindowBackdrop) -> Self {
        Self {
            app_info: AppInfo {
                window_backdrop,
                ..self.app_info
            },
        }
    }

    #[must_use]
    pub fn with_update_check(self) -> Self {
        Self {
            app_info: AppInfo {
                checks_for_updates: true,
                ..self.app_info
            },
        }
    }

    #[must_use]
    pub fn app_info(&self) -> &AppInfo {
        &self.app_info
    }
}

impl Default for Core {
    fn default() -> Self {
        Self::new()
    }
}
