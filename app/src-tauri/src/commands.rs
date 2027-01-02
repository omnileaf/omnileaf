use std::{path::PathBuf, sync::Arc};

use omnileaf_edge_swipe::{BackSwipe, SwipeEdge};
#[cfg(debug_assertions)]
use omnileaf_engine::BuildProfile;
use omnileaf_engine::{
    AdultContent, AppInfo, AppLanguage, BookCursor, BookFile, BookId, BookNumber, BookPlace,
    BookSessions, BooksRemoval, CategoryId, CategoryRename, ChapterCursor, ChapterHitPage,
    ChapterVolume, ClearedBookmarks, Core, CoverChoice, CoverPages, CoversPerRow, CreatorSeries,
    DetailEditId, DetailEdits, DetailSubmission, DropMode, DropOutcome, DropSummary, FileFate,
    FileToRead, FileType, FolderCursor, FolderGroupCursor, FolderGroupId, FolderGroupPage,
    FolderId, FolderPage, FolderRescan, FolderScan, FolderScanState, FolderShown, FoundDetail,
    FoundLibrary, FoundSeriesPage, HistoryCursor, HistoryMark, HistoryOf, HistoryPage,
    HistorySeries, HomeArrival, InterfaceError, LabelChanges, LastSeen, Library, LibraryCategory,
    LibraryError, LibraryFilter, LibraryFilterChoices, LibraryListing, LibrarySearch,
    LibrarySection, LibraryTab, LibraryTag, LibraryUndoId, LibraryUndoOutcome, LibraryView,
    ListedTitles, LocalDay, MissingFolder, OpenedBook, PageCrop, PagePanels, PagePanelsRequest,
    PagePath, PickedPicturePath, ProbedFormat, ProblemReportPreview, ProjectLink, ReadMark,
    ReadingArrival, ReadingSummary, ReadingWeek, ReadyBookRequest, ReadyCause, ReleaseNotes,
    RemovalPreview, RemovalReport, RemovalTarget, ReportCode, ReportTime, ResourceRouter,
    ResultKept, RootLocator, SavedProblemReport, ScanEnded, ScanId, SeriesBookListing,
    SeriesBookPage, SeriesCursor, SeriesDetails, SeriesId, SeriesLabels, SeriesOverview,
    SeriesPage, SeriesShown, SeriesVolume, ShownOnDisk, SpellingSuggestion, StandInsAsked,
    StandInsFound, StorageUse, UndoableCategoryRename, UtcOffset, WhatsNew, WhatsNewNotice,
    WriterCursor, WriterPage,
};
use omnileaf_icon_actions::IconAction;
use omnileaf_panel_export::{Opening, PanelPreviews};
use tauri::{AppHandle, Manager, State, WebviewWindow, Window, Wry, ipc::Channel};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use tauri_specta::{Builder, Commands, collect_commands, collect_events};

#[cfg(debug_assertions)]
use crate::crash_reporting::developer_crashes;
use crate::{
    android_setting,
    app_lock::{self, AppLock, AppLockTurning, LockAfter, LockWords},
    app_updates::{self, CheckedForUpdates, UpdateStatus},
    automatic_backups::BackupsFolderPick,
    back_navigation, back_swipe,
    cover_picture::{self, CoverPicturePick},
    crash_reporting::{CrashReportOffer, CrashReporting},
    default_viewer::{self, DefaultViewer},
    document_handover,
    file_trash::SystemTrash,
    files_to_open::{FileOpenRequested, FilesToOpen},
    folder_picker::{pick_folder, pick_folder_near},
    folder_share::SystemShares,
    full_screen::{self, FullScreenChange},
    home_folder::{self, ChosenHome, ChosenHomeFolder, HomeMoved},
    icon_actions::{self, IconActionsMenu},
    ipc_error::IpcError,
    library_events::{
        BackupWorkChanged, FolderCountVisibilityChanged, FolderPickedTooLate, FolderScanChanged,
        FolderScansReplaced, LibraryChanged, ReadingSaved, tell_folder_count_visibility,
    },
    library_problem::{LibraryAtLaunch, LibraryProblem},
    open_with,
    problem_reporting::{self, ShownProblemReport},
    report_sending::{self, ProblemReportStatus, SentProblemReport, SentReportKey},
    restored_route,
    screen_orientation::{self, ScreenOrientation},
    screen_reader,
    share_sign_in::{self, SignInOutcome},
    storage::StoragePlaces,
    system_app_language::{self, SystemAppLanguage},
    system_bars::{self, AndroidAppearance, SystemBarsAppearance, Theme, ThemePreference},
    system_bold_text,
    system_clock::{self, SystemClock},
    system_contrast::{SystemContrast, SystemContrastSetting},
    system_font_scale::{SystemFontScale, TextZoomPercent},
    system_reduced_motion::SystemReducedMotion,
    system_reduced_transparency, system_settings, system_sign_in,
    tray::{TrayItemChosen, TrayMenu},
    update_notices::{self, UpdateNoticeTurning, UpdateNoticeWords, UpdateNotices},
    version_details,
    volume_keys::{self, VolumeKeyTurn},
    wallpaper_colours::{self, AccentColours, WallpaperColours},
};

macro_rules! app_commands {
    ($($development_only:ident),*) => {
        collect_commands![
            app_info,
            crate::touch_feedback::play_touch_feedback,
            whats_new,
            whats_new_notice,
            library_problem,
            home_arrival,
            add_library_folder,
            cancel_library_folder_import,
            link_library_folder,
            add_opened_book_folder,
            match_system_bars,
            match_android_appearance,
            remembered_theme,
            follow_back_history,
            watch_back_swipes,
            allow_back_swipe,
            watch_system_contrast,
            system_app_language,
            saved_route,
            opening_page_shown,
            system_clock,
            app_lock,
            app_lock_covering,
            turn_app_lock_on,
            turn_app_lock_off,
            remember_app_lock_words,
            choose_lock_after,
            update_status,
            check_for_updates,
            check_for_updates_if_due,
            set_automatic_update_check,
            snooze_update,
            skip_update,
            open_release_page,
            update_notices,
            turn_update_notices_on,
            turn_update_notices_off,
            remember_update_notice_words,
            watch_system_bold_text,
            watch_system_reduced_transparency,
            watch_system_reduced_motion,
            watch_system_font_scale,
            wallpaper_colours,
            accent_colours,
            capture_volume_keys,
            release_volume_keys,
            library_folders,
            library_series,
            library_series_count,
            library_series_place,
            library_series_through,
            library_series_ids,
            library_categories,
            library_filter_choices,
            series_labels,
            label_series,
            keeps_detail_edits,
            series_details,
            edit_series_details,
            begin_detail_edit,
            edit_series_details_undoable,
            change_series_cover,
            cover_pages,
            pick_cover_picture,
            forget_cover_picture,
            library_tags,
            rename_library_tag,
            rename_library_tag_undoable,
            remove_library_tag,
            rename_library_category,
            rename_library_category_undoable,
            remove_library_category,
            category_series,
            category_series_count,
            categoryless_series,
            categoryless_series_count,
            folder_series,
            folder_series_count,
            folder_groups,
            folder_group_series,
            folder_group_series_count,
            library_writers,
            writer_series,
            writer_series_count,
            writer_series_counts,
            folder_series_counts,
            writerless_series,
            writerless_series_count,
            library_search,
            library_search_chapters,
            library_search_count,
            series_overview,
            series_books,
            series_volume,
        series_chapter_volumes,
            creator_series,
            bookmark_pages,
            clear_bookmarks,
            bookmark_note,
            set_bookmark_note,
            add_bookmarks_undoable,
            undo_bookmark_addition,
            remove_bookmarks_undoable,
            clear_bookmarks_undoable,
            book_place,
            hide_files_like,
            hide_file_type,
            show_file_type,
            hidden_file_types,
            book_file,
            mark_books,
            mark_books_undoable,
            undo_library_change,
            dismiss_library_undo,
            mark_series_read,
            open_book,
            ready_book,
            list_book_folder,
            page_panels,
            page_came_too_late,
            crate::panel_export::panel_export_capabilities,
            crate::panel_export::preview_panel_export::<tauri::Wry>,
            crate::panel_export::discard_panel_export,
            crate::panel_export::save_panel_export::<tauri::Wry>,
            crate::panel_export::share_panel_export::<tauri::Wry>,
            drop_ready_book,
            file_to_open,
            queue_document_to_open,
            watch_open_with,
            inspect_drop,
            drop_files,
            cropped_page_paths,
            reading_restored,
            turned_past_end,
            page_shown,
            close_book,
            reading_history,
            remove_from_history,
            restore_to_history,
            clear_history,
            restore_history,
            reading_week,
            book_sessions,
            history_series,
            reading_time_between,
            book_read_time,
            reading_summary,
            orient_screen,
            screen_orientation_supported,
            change_full_screen,
            library_listing,
            set_library_listing,
            library_view,
            set_library_view,
            library_adult_content,
            set_library_adult_content,
            library_tabs,
            set_library_tabs,
            library_spelling_suggestion,
            missing_library_folders,
            waiting_library_folders,
            series_missing_folder,
            book_missing_folder,
            library_hidden_series_count,
            show_missing_library_folder,
            relocate_library_folder,
            sign_in_to_library_folder,
            show_series_in_folder,
            show_book_in_folder,
            show_library_folder_in_file_manager,
            remove_library_folder,
            preview_removal,
            remove_from_library,
            library_folder_book_count,
            library_folder_visible_book_count,
            rescan_library_folder,
            rescan_library_folders,
            library_folder_scans,
            forget_folder_scans,
            remove_books_of_emptied_folder,
            found_library,
            choose_home_folder,
            use_found_library,
            move_home_folder,
            first_launch_finished,
            finish_first_launch,
            set_app_language,
            set_scheduled_rescans,
            set_book_open,
            set_learns_reading_speed,
            set_screenshot_mode::<tauri::Wry>,
            get_screenshot_mode,
            stand_in_numbers,
            copy_version_details,
            open_project_link,
            problem_report,
            shown_problem_report,
            copy_problem_report,
            send_problem_report,
            problem_report_statuses,
            copy_problem_report_code,
            open_problem_report_issue,
            capture_problem_report_screenshot,
            discard_problem_report_screenshot,
            save_problem_report,
            save_problem_report_with_screenshot,
            show_saved_problem_report,
            offer_saved_crash_report,
            offer_interface_error_report,
            send_crash_report,
            copy_crash_report,
            decline_crash_report,
            check_storage,
            automatic_backups,
            change_automatic_backups,
            choose_backups_folder,
            crate::library_backup::backup_work,
            crate::library_backup::take_backup_result,
            crate::library_backup::cancel_backup_fetch,
            crate::library_backup::notice_words::remember_backup_notice_words,
            crate::notifications::notification_access,
            crate::notifications::ask_for_notifications,
            crate::library_backup::back_up_now,
            crate::library_backup::save_backup_copy,
            crate::library_backup::choose_backup,
            crate::library_backup::choose_recent_backup,
            crate::library_backup::open_sealed_backup,
            crate::library_backup::discard_chosen_backup,
            crate::library_backup::restore_backup,
            crate::library_backup::undo_restore,
            crate::library_backup::home_backup_made_on,
            crate::library_backup::choose_home_backup,
            crate::library_backup::recent_backups,
            crate::library_backup::folders_to_link,
            crate::library_backup::put_off_linking_folders,
            crate::library_backup::give_up_linking_folder,
            clear_cached_pages,
            clear_covers,
            show_tray_menu,
            show_icon_actions,
            watch_icon_actions,
            open_system_settings,
            open_colour_settings,
            open_accessibility_settings,
            screen_reader_is_running,
            comic_files_default_viewer,
            make_omnileaf_the_comic_viewer,
            $($development_only),*
        ]
    };
}

pub(crate) fn builder() -> Builder<Wry> {
    Builder::new()
        .commands(registered_commands())
        .events(collect_events![
            BackupWorkChanged,
            FileOpenRequested,
            FolderCountVisibilityChanged,
            FolderPickedTooLate,
            FolderScanChanged,
            FolderScansReplaced,
            LibraryChanged,
            ReadingSaved,
            TrayItemChosen
        ])
        .constant("COVERS_PER_ROW", CoversPerRow::RANGES)
        .constant("DEFAULT_LIBRARY_VIEW", LibraryView::default())
        .constant("DEFAULT_LIBRARY_LISTING", LibraryListing::default())
        .constant("SEARCH_MAX_CHARS", LibrarySearch::MAX_CHARS)
}

#[cfg(debug_assertions)]
fn registered_commands() -> Commands<Wry> {
    app_commands![panic_in_core, crash_and_quit]
}

#[cfg(not(debug_assertions))]
fn registered_commands() -> Commands<Wry> {
    app_commands![]
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn app_info(core: State<'_, Core>) -> AppInfo {
    core.app_info().clone()
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn whats_new(core: State<'_, Core>, notes: State<'_, ReleaseNotes>) -> WhatsNew {
    notes.for_installed(&core.app_info().version)
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn whats_new_notice(
    core: State<'_, Core>,
    notes: State<'_, ReleaseNotes>,
    last_seen: LastSeen,
) -> WhatsNewNotice {
    notes.notice_for(&core.app_info().version, &last_seen)
}

#[tauri::command]
#[specta::specta]
async fn library_problem(app: AppHandle) -> Option<LibraryProblem> {
    let launch = app.state::<LibraryAtLaunch>();
    let problem = launch
        .problem_for_a_page(|| crate::open_again(app.clone()))
        .await;
    if problem.is_none() {
        crate::open_missing_covers(app.clone()).await;
    }
    problem
}

#[tauri::command]
#[specta::specta]
async fn home_arrival(app: AppHandle) -> Option<HomeArrival> {
    app.state::<LibraryAtLaunch>().home_arrival().await
}

#[derive(serde::Serialize, specta::Type)]
#[serde(untagged)]
enum AddedFolder {
    #[cfg_attr(
        not(target_os = "android"),
        expect(
            dead_code,
            reason = "Android starts the import after the picker returns"
        )
    )]
    ImportStarted { scan: ScanId },
    #[cfg_attr(
        target_os = "android",
        expect(dead_code, reason = "other platforms reply once their scan ends")
    )]
    ScanEnded(ScanEnded),
}

#[tauri::command]
#[specta::specta]
async fn add_library_folder(
    window: Window,
    library: State<'_, Library>,
    kept: ResultKept,
    linked_before: Option<omnileaf_backup_job::FolderToLink>,
) -> Result<Option<AddedFolder>, IpcError> {
    #[cfg(target_os = "android")]
    {
        let _ = (library, kept);
        let picked = crate::android_folder_import::add(window.app_handle(), linked_before).await?;
        Ok(picked.map(|scan| AddedFolder::ImportStarted { scan }))
    }
    #[cfg(not(target_os = "android"))]
    {
        drop(linked_before);
        let picked = off_the_runtime(move || pick_folder(&window)).await?;
        let Some(folder) = picked else {
            return Ok(None);
        };
        let added = library.add_folder_followed(folder, kept).await;
        #[cfg(target_os = "macos")]
        crate::folder_share::remember_shares(&library).await;
        Ok(Some(AddedFolder::ScanEnded(added)))
    }
}

#[tauri::command]
#[specta::specta]
async fn cancel_library_folder_import(app: AppHandle, scan: ScanId) -> Result<(), IpcError> {
    #[cfg(target_os = "android")]
    crate::android_folder_import::cancel(&app, scan).await?;
    #[cfg(not(target_os = "android"))]
    let _ = (app, scan);
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn link_library_folder(
    library: State<'_, Library>,
    folder: PathBuf,
    kept: ResultKept,
) -> Result<ScanEnded, IpcError> {
    Ok(library.add_folder_followed(folder, kept).await)
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn library_folder_scans(library: State<'_, Library>) -> Vec<FolderScanState> {
    library.folder_scans().current()
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn forget_folder_scans(library: State<'_, Library>, forgotten: Vec<ScanId>) {
    library.folder_scans().forget(&forgotten);
}

#[tauri::command]
#[specta::specta]
async fn add_opened_book_folder(
    library: State<'_, Library>,
    book: BookId,
) -> Result<FolderScan, IpcError> {
    Ok(library.add_opened_book_folder(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn rescan_library_folder(
    #[cfg_attr(
        not(target_os = "ios"),
        expect(unused_variables, reason = "only iOS reopens picked folders")
    )]
    app: AppHandle,
    library: State<'_, Library>,
    id: FolderId,
    kept: ResultKept,
) -> Result<ScanEnded, IpcError> {
    #[cfg(target_os = "ios")]
    crate::folder_access::reopen_picked_folders(&app, &library).await?;
    Ok(library.rescan_folder_followed(id, kept).await)
}

#[tauri::command]
#[specta::specta]
async fn relocate_library_folder(
    window: Window,
    library: State<'_, Library>,
    id: FolderId,
) -> Result<Option<FolderRescan>, IpcError> {
    #[cfg(target_os = "android")]
    let app = window.app_handle().clone();
    #[cfg(target_os = "android")]
    let imports = app.state::<crate::android_folder_import::AndroidFolderImports>();
    #[cfg(target_os = "android")]
    let _picking = imports.pick().await?;
    let lost = library.folder_tree(id).await?;
    #[cfg(not(target_os = "android"))]
    let picked = off_the_runtime(move || pick_folder_near(&window, lost.as_ref())).await?;
    #[cfg(target_os = "android")]
    let picked = crate::android_folder_import::picked(
        &app,
        move || pick_folder_near(&window, lost.as_ref()),
        crate::android_folder_import::tree_of_locator,
    )
    .await?;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let relocated = library.relocate_folder(id, folder).await?;
    #[cfg(target_os = "macos")]
    crate::folder_share::remember_shares(&library).await;
    Ok(Some(relocated))
}

#[tauri::command]
#[specta::specta]
async fn sign_in_to_library_folder(
    window: WebviewWindow,
    library: State<'_, Library>,
    id: FolderId,
) -> Result<SignInOutcome, IpcError> {
    let share = library.unreachable_share(id, &SystemShares).await?;
    Ok(share_sign_in::sign_in(
        share,
        async |address| system_sign_in::ask(&window, address).await,
        async || !matches!(library.unreachable_share(id, &SystemShares).await, Ok(None)),
    )
    .await)
}

#[tauri::command]
#[specta::specta]
async fn missing_library_folders(
    library: State<'_, Library>,
) -> Result<Vec<MissingFolder>, IpcError> {
    Ok(library.missing_folders(&SystemShares).await?)
}

/// Names each folder left out of the missing ones because it only waits to be read again, once, for the app to rescan.
#[tauri::command]
#[specta::specta]
async fn waiting_library_folders(library: State<'_, Library>) -> Result<Vec<FolderId>, IpcError> {
    Ok(library.waiting_folders().await?)
}

#[tauri::command]
#[specta::specta]
async fn series_missing_folder(
    library: State<'_, Library>,
    id: SeriesId,
) -> Result<Option<MissingFolder>, IpcError> {
    Ok(library.missing_folder_of_series(id, &SystemShares).await?)
}

#[tauri::command]
#[specta::specta]
async fn book_missing_folder(
    library: State<'_, Library>,
    id: BookId,
) -> Result<Option<MissingFolder>, IpcError> {
    Ok(library.missing_folder_of_book(id, &SystemShares).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_hidden_series_count(library: State<'_, Library>) -> Result<Option<u32>, IpcError> {
    Ok(library.hidden_series_count().await?)
}

#[tauri::command]
#[specta::specta]
async fn show_missing_library_folder(
    library: State<'_, Library>,
    id: FolderId,
    is_shown: bool,
) -> Result<(), IpcError> {
    Ok(library.show_missing_folder(id, is_shown).await?)
}

#[tauri::command]
#[specta::specta]
async fn rescan_library_folders(
    #[cfg_attr(
        not(target_os = "ios"),
        expect(unused_variables, reason = "only iOS reopens picked folders")
    )]
    app: AppHandle,
    library: State<'_, Library>,
) -> Result<Vec<FolderRescan>, IpcError> {
    #[cfg(target_os = "ios")]
    crate::folder_access::reopen_picked_folders(&app, &library).await?;
    Ok(library.rescan_folders().await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_books_of_emptied_folder(
    #[cfg_attr(
        not(target_os = "ios"),
        expect(unused_variables, reason = "only iOS reopens picked folders")
    )]
    app: AppHandle,
    library: State<'_, Library>,
    id: FolderId,
) -> Result<BooksRemoval, IpcError> {
    #[cfg(target_os = "ios")]
    crate::folder_access::reopen_picked_folders(&app, &library).await?;
    Ok(library.remove_books_of_emptied_folder(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn match_system_bars(
    app: AppHandle,
    theme: Theme,
    preference: ThemePreference,
    status_theme: Option<Theme>,
) -> Result<(), IpcError> {
    system_bars::match_theme(
        &app,
        SystemBarsAppearance::legacy(theme, preference, status_theme),
    )
    .await
}

#[tauri::command]
#[specta::specta]
async fn match_android_appearance(
    app: AppHandle,
    appearance: AndroidAppearance,
) -> Result<(), IpcError> {
    system_bars::match_theme(&app, appearance.into()).await
}

#[tauri::command]
#[specta::specta]
async fn remembered_theme(app: AppHandle) -> Result<Option<ThemePreference>, IpcError> {
    system_bars::remembered_preference(&app).await
}

#[tauri::command]
#[specta::specta]
async fn follow_back_history(app: AppHandle, can_go_back: bool) -> Result<(), IpcError> {
    back_navigation::follow_history(&app, can_go_back).await
}

#[tauri::command]
#[specta::specta]
async fn watch_back_swipes(app: AppHandle, on_swipe: Channel<BackSwipe>) -> Result<(), IpcError> {
    back_swipe::watch(&app, on_swipe).await
}

#[tauri::command]
#[specta::specta]
async fn allow_back_swipe(app: AppHandle, edge: Option<SwipeEdge>) -> Result<(), IpcError> {
    back_swipe::allow(&app, edge).await
}

#[tauri::command]
#[specta::specta]
async fn watch_system_contrast(
    app: AppHandle,
    on_change: Channel<SystemContrast>,
) -> Result<(), IpcError> {
    android_setting::watch::<SystemContrastSetting>(&app, on_change).await
}

#[tauri::command]
#[specta::specta]
async fn system_app_language(app: AppHandle) -> Result<SystemAppLanguage, IpcError> {
    system_app_language::read(&app).await
}

#[tauri::command]
#[specta::specta]
async fn saved_route(app: AppHandle) -> Result<Option<String>, IpcError> {
    restored_route::saved_route(&app).await
}

#[tauri::command]
#[specta::specta]
async fn opening_page_shown(app: AppHandle) -> Result<(), IpcError> {
    restored_route::opening_page_shown(&app).await
}

#[tauri::command]
#[specta::specta]
async fn system_clock(app: AppHandle) -> Result<SystemClock, IpcError> {
    system_clock::read(&app).await
}

#[tauri::command]
#[specta::specta]
async fn app_lock(app: AppHandle) -> Result<AppLock, IpcError> {
    app_lock::read(&app).await
}

/// Whether the lock screen hides the page, which the page cannot tell by itself.
#[tauri::command]
#[specta::specta]
async fn app_lock_covering(app: AppHandle) -> Result<bool, IpcError> {
    app_lock::is_covering(&app).await
}

#[tauri::command]
#[specta::specta]
async fn turn_app_lock_on(
    app: AppHandle,
    prompt_title: String,
) -> Result<AppLockTurning, IpcError> {
    app_lock::turn_on(&app, &prompt_title).await
}

#[tauri::command]
#[specta::specta]
async fn remember_app_lock_words(app: AppHandle, words: LockWords) -> Result<(), IpcError> {
    app_lock::remember_words(&app, words).await
}

#[tauri::command]
#[specta::specta]
async fn turn_app_lock_off(app: AppHandle) -> Result<(), IpcError> {
    app_lock::turn_off(&app).await
}

#[tauri::command]
#[specta::specta]
async fn choose_lock_after(app: AppHandle, lock_after: LockAfter) -> Result<(), IpcError> {
    app_lock::choose_lock_after(&app, lock_after).await
}

#[tauri::command]
#[specta::specta]
async fn update_status(app: AppHandle) -> Result<UpdateStatus, IpcError> {
    app_updates::status(&app).await
}

#[tauri::command]
#[specta::specta]
async fn check_for_updates(app: AppHandle) -> Result<CheckedForUpdates, IpcError> {
    app_updates::check(&app).await
}

#[tauri::command]
#[specta::specta]
async fn check_for_updates_if_due(app: AppHandle) -> Result<CheckedForUpdates, IpcError> {
    app_updates::check_if_due(&app).await
}

#[tauri::command]
#[specta::specta]
async fn set_automatic_update_check(app: AppHandle, is_on: bool) -> Result<UpdateStatus, IpcError> {
    app_updates::set_automatic(&app, is_on).await
}

#[tauri::command]
#[specta::specta]
async fn snooze_update(app: AppHandle, version: String) -> Result<UpdateStatus, IpcError> {
    app_updates::snooze(&app, &version).await
}

#[tauri::command]
#[specta::specta]
async fn skip_update(app: AppHandle, version: String) -> Result<UpdateStatus, IpcError> {
    app_updates::skip(&app, &version).await
}

#[tauri::command]
#[specta::specta]
async fn open_release_page(app: AppHandle) -> Result<(), IpcError> {
    app_updates::open_release_page(&app).await
}

#[tauri::command]
#[specta::specta]
async fn update_notices(app: AppHandle) -> Result<UpdateNotices, IpcError> {
    update_notices::read(&app).await
}

#[tauri::command]
#[specta::specta]
async fn turn_update_notices_on(app: AppHandle) -> Result<UpdateNoticeTurning, IpcError> {
    update_notices::turn_on(&app).await
}

#[tauri::command]
#[specta::specta]
async fn turn_update_notices_off(app: AppHandle) -> Result<(), IpcError> {
    update_notices::turn_off(&app).await
}

#[tauri::command]
#[specta::specta]
async fn remember_update_notice_words(
    app: AppHandle,
    words: UpdateNoticeWords,
) -> Result<(), IpcError> {
    update_notices::remember_words(&app, words).await
}

#[tauri::command]
#[specta::specta]
async fn watch_system_bold_text(app: AppHandle, on_change: Channel<bool>) -> Result<(), IpcError> {
    system_bold_text::watch(&app, on_change).await
}

#[tauri::command]
#[specta::specta]
async fn watch_system_reduced_transparency(
    app: AppHandle,
    on_change: Channel<bool>,
) -> Result<(), IpcError> {
    system_reduced_transparency::watch(&app, on_change).await
}

#[tauri::command]
#[specta::specta]
async fn watch_system_reduced_motion(
    app: AppHandle,
    on_change: Channel<bool>,
) -> Result<(), IpcError> {
    android_setting::watch::<SystemReducedMotion>(&app, on_change).await
}

#[tauri::command]
#[specta::specta]
async fn watch_system_font_scale(
    app: AppHandle,
    on_change: Channel<TextZoomPercent>,
) -> Result<(), IpcError> {
    android_setting::watch::<SystemFontScale>(&app, on_change).await
}

#[tauri::command]
#[specta::specta]
async fn wallpaper_colours(app: AppHandle) -> Result<Option<WallpaperColours>, IpcError> {
    wallpaper_colours::read(&app).await
}

#[tauri::command]
#[specta::specta]
fn accent_colours() -> Option<AccentColours> {
    wallpaper_colours::read_accent()
}

#[tauri::command]
#[specta::specta]
async fn capture_volume_keys(
    app: AppHandle,
    on_turn: Channel<VolumeKeyTurn>,
) -> Result<(), IpcError> {
    volume_keys::capture(&app, on_turn).await
}

#[tauri::command]
#[specta::specta]
async fn release_volume_keys(app: AppHandle) -> Result<(), IpcError> {
    volume_keys::release(&app).await
}

#[tauri::command]
#[specta::specta]
async fn library_folders(
    library: State<'_, Library>,
    after: Option<FolderCursor>,
) -> Result<FolderPage, IpcError> {
    Ok(library.folders(after).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_series(
    library: State<'_, Library>,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.series(listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_series_place(
    library: State<'_, Library>,
    section: LibrarySection,
    series: SeriesId,
    listing: LibraryListing,
) -> Result<Option<u32>, IpcError> {
    Ok(library.place_in_section(section, series, listing).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_series_through(
    library: State<'_, Library>,
    section: LibrarySection,
    rows: u32,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.section_through(section, rows, listing).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_series_ids(
    library: State<'_, Library>,
    section: LibrarySection,
    filter: LibraryFilter,
) -> Result<Vec<SeriesId>, IpcError> {
    Ok(library.section_series_ids(section, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_series_count(
    library: State<'_, Library>,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.series_count(filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_categories(library: State<'_, Library>) -> Result<Vec<LibraryCategory>, IpcError> {
    Ok(library.categories().await?)
}

#[tauri::command]
#[specta::specta]
async fn series_labels(
    library: State<'_, Library>,
    series: Vec<SeriesId>,
) -> Result<SeriesLabels, IpcError> {
    Ok(library.series_labels(series).await?)
}

#[tauri::command]
#[specta::specta]
async fn label_series(
    library: State<'_, Library>,
    series: Vec<SeriesId>,
    changes: LabelChanges,
) -> Result<(), IpcError> {
    Ok(library.label_series(series, changes).await?)
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn keeps_detail_edits(library: State<'_, Library>) -> bool {
    library.keeps_detail_edits()
}

#[tauri::command]
#[specta::specta]
async fn series_details(
    library: State<'_, Library>,
    series: SeriesId,
) -> Result<SeriesDetails, IpcError> {
    Ok(library.series_details(series).await?)
}

#[tauri::command]
#[specta::specta]
async fn edit_series_details(
    library: State<'_, Library>,
    series: SeriesId,
    edits: DetailEdits,
) -> Result<(), IpcError> {
    Ok(library.edit_series_details(series, edits).await?)
}

#[tauri::command]
#[specta::specta]
async fn begin_detail_edit(
    library: State<'_, Library>,
    series: SeriesId,
) -> Result<DetailEditId, IpcError> {
    Ok(library.begin_detail_edit(series).await?)
}

#[tauri::command]
#[specta::specta]
async fn edit_series_details_undoable(
    app: AppHandle,
    library: State<'_, Library>,
    series: SeriesId,
    submission: DetailSubmission,
) -> Result<Option<LibraryUndoId>, IpcError> {
    let covers = app.try_state::<ResourceRouter>();
    Ok(library
        .edit_series_details_undoable(covers.as_deref(), series, submission)
        .await?)
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn change_series_cover(
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    series: SeriesId,
    cover: CoverChoice,
) -> Result<Option<LibraryUndoId>, IpcError> {
    Ok(router.change_series_cover(&library, series, cover).await?)
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn cover_pages(
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    book: BookId,
) -> Result<CoverPages, IpcError> {
    Ok(router.cover_pages(&library, book).await?)
}

#[tauri::command]
#[specta::specta]
async fn pick_cover_picture(
    window: Window,
    router: State<'_, ResourceRouter>,
) -> Result<CoverPicturePick, IpcError> {
    cover_picture::pick(&window, &router).await
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
pub(crate) fn forget_cover_picture(router: State<'_, ResourceRouter>, picture: PickedPicturePath) {
    router.forget_cover_picture(picture);
}

#[tauri::command]
#[specta::specta]
async fn library_tags(library: State<'_, Library>) -> Result<Vec<LibraryTag>, IpcError> {
    Ok(library.tags().await?)
}

#[tauri::command]
#[specta::specta]
async fn rename_library_tag(
    library: State<'_, Library>,
    tag: String,
    to: String,
) -> Result<(), IpcError> {
    Ok(library.rename_library_tag(tag, to).await?)
}

#[tauri::command]
#[specta::specta]
async fn rename_library_tag_undoable(
    library: State<'_, Library>,
    tag: String,
    to: String,
) -> Result<Option<LibraryUndoId>, IpcError> {
    Ok(library.rename_library_tag_undoable(tag, to).await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_library_tag(
    library: State<'_, Library>,
    tag: String,
) -> Result<Option<Vec<SeriesId>>, IpcError> {
    Ok(library.remove_library_tag(tag).await?)
}

#[tauri::command]
#[specta::specta]
async fn rename_library_category(
    library: State<'_, Library>,
    category: CategoryId,
    to: String,
) -> Result<CategoryRename, IpcError> {
    Ok(library.rename_library_category(category, to).await?)
}

#[tauri::command]
#[specta::specta]
async fn rename_library_category_undoable(
    library: State<'_, Library>,
    category: CategoryId,
    to: String,
) -> Result<UndoableCategoryRename, IpcError> {
    Ok(library
        .rename_library_category_undoable(category, to)
        .await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_library_category(
    library: State<'_, Library>,
    category: CategoryId,
) -> Result<(), IpcError> {
    Ok(library.remove_library_category(category).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_filter_choices(
    library: State<'_, Library>,
) -> Result<LibraryFilterChoices, IpcError> {
    Ok(library.filter_choices().await?)
}

#[tauri::command]
#[specta::specta]
async fn category_series(
    library: State<'_, Library>,
    category: CategoryId,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.category_series(category, listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn category_series_count(
    library: State<'_, Library>,
    category: CategoryId,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.category_series_count(category, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn categoryless_series(
    library: State<'_, Library>,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.categoryless_series(listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn categoryless_series_count(
    library: State<'_, Library>,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.categoryless_series_count(filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_series(
    library: State<'_, Library>,
    folder: FolderId,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.folder_series(folder, listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_series_count(
    library: State<'_, Library>,
    folder: FolderId,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.folder_series_count(folder, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_series_counts(
    library: State<'_, Library>,
    folders: Vec<FolderId>,
    filter: LibraryFilter,
) -> Result<Vec<u32>, IpcError> {
    Ok(library.folder_series_counts(folders, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_groups(
    library: State<'_, Library>,
    after: Option<FolderGroupCursor>,
) -> Result<FolderGroupPage, IpcError> {
    Ok(library.folder_groups(after).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_group_series(
    library: State<'_, Library>,
    group: FolderGroupId,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.folder_group_series(group, listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn folder_group_series_count(
    library: State<'_, Library>,
    group: FolderGroupId,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.folder_group_series_count(group, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_writers(
    library: State<'_, Library>,
    after: Option<WriterCursor>,
) -> Result<WriterPage, IpcError> {
    Ok(library.writers(after).await?)
}

#[tauri::command]
#[specta::specta]
async fn writer_series(
    library: State<'_, Library>,
    writer: String,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.writer_series(writer, listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn writer_series_counts(
    library: State<'_, Library>,
    writers: Vec<String>,
    filter: LibraryFilter,
) -> Result<Vec<u32>, IpcError> {
    Ok(library.writer_series_counts(writers, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn writer_series_count(
    library: State<'_, Library>,
    writer: String,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.writer_series_count(writer, filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn writerless_series(
    library: State<'_, Library>,
    after: Option<SeriesCursor>,
    listing: LibraryListing,
) -> Result<SeriesPage, IpcError> {
    Ok(library.writerless_series(listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn writerless_series_count(
    library: State<'_, Library>,
    filter: LibraryFilter,
) -> Result<u32, IpcError> {
    Ok(library.writerless_series_count(filter).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_search(
    library: State<'_, Library>,
    after: Option<SeriesCursor>,
    search: LibrarySearch,
    detail: FoundDetail,
) -> Result<FoundSeriesPage, IpcError> {
    Ok(library.search(search, after, detail).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_search_chapters(
    library: State<'_, Library>,
    search: LibrarySearch,
    after: Option<ChapterCursor>,
) -> Result<ChapterHitPage, IpcError> {
    Ok(library.search_chapters(search, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_search_count(
    library: State<'_, Library>,
    search: LibrarySearch,
) -> Result<u32, IpcError> {
    Ok(library.search_count(search).await?)
}

#[tauri::command]
#[specta::specta]
async fn series_overview(
    library: State<'_, Library>,
    id: SeriesId,
) -> Result<SeriesOverview, IpcError> {
    Ok(library.series_overview(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn series_books(
    library: State<'_, Library>,
    id: SeriesId,
    listing: SeriesBookListing,
    after: Option<BookCursor>,
) -> Result<SeriesBookPage, IpcError> {
    Ok(library.series_books(id, listing, after).await?)
}

#[tauri::command]
#[specta::specta]
async fn series_chapter_volumes(
    library: State<'_, Library>,
    id: SeriesId,
) -> Result<Vec<ChapterVolume>, IpcError> {
    Ok(library.series_chapter_volumes(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn series_volume(
    library: State<'_, Library>,
    id: SeriesId,
    volume: BookNumber,
) -> Result<Option<SeriesVolume>, IpcError> {
    Ok(library.series_volume(id, volume).await?)
}

#[tauri::command]
#[specta::specta]
async fn creator_series(
    library: State<'_, Library>,
    creator: String,
) -> Result<Vec<CreatorSeries>, IpcError> {
    Ok(library.creator_series(creator).await?)
}

#[tauri::command]
#[specta::specta]
async fn bookmark_pages(
    library: State<'_, Library>,
    book: BookId,
    pages: Vec<u32>,
    is_bookmarked: bool,
) -> Result<(), IpcError> {
    Ok(library.bookmark_pages(book, pages, is_bookmarked).await?)
}

#[tauri::command]
#[specta::specta]
async fn clear_bookmarks(
    library: State<'_, Library>,
    books: Vec<BookId>,
) -> Result<Vec<ClearedBookmarks>, IpcError> {
    Ok(library.clear_bookmarks(books).await?)
}

#[tauri::command]
#[specta::specta]
async fn bookmark_note(
    library: State<'_, Library>,
    book: BookId,
    page: u32,
) -> Result<Option<String>, IpcError> {
    Ok(library
        .bookmark_note(book, page)
        .await?
        .map(|note| note.as_str().to_owned()))
}

#[tauri::command]
#[specta::specta]
async fn set_bookmark_note(
    library: State<'_, Library>,
    book: BookId,
    page: u32,
    text: String,
) -> Result<(), IpcError> {
    Ok(library.set_bookmark_note(book, page, text).await?)
}

#[derive(serde::Serialize, specta::Type)]
struct AddedBookmarksUndo {
    added: Vec<ClearedBookmarks>,
    undo: Option<LibraryUndoId>,
}

#[tauri::command]
#[specta::specta]
async fn add_bookmarks_undoable(
    library: State<'_, Library>,
    bookmarks: Vec<ClearedBookmarks>,
) -> Result<AddedBookmarksUndo, IpcError> {
    let (added, undo) = library.add_bookmarks_undoable(bookmarks).await?;
    Ok(AddedBookmarksUndo { added, undo })
}

#[derive(serde::Serialize, specta::Type)]
struct UndoneBookmarkAddition {
    removed: Vec<ClearedBookmarks>,
}

#[tauri::command]
#[specta::specta]
async fn undo_bookmark_addition(
    library: State<'_, Library>,
    id: LibraryUndoId,
) -> Result<UndoneBookmarkAddition, IpcError> {
    Ok(UndoneBookmarkAddition {
        removed: library.undo_bookmark_addition(id).await?,
    })
}

#[tauri::command]
#[specta::specta]
async fn remove_bookmarks_undoable(
    library: State<'_, Library>,
    book: BookId,
    pages: Vec<u32>,
) -> Result<ClearedBookmarksUndo, IpcError> {
    let (cleared, undo) = library.remove_bookmarks_undoable(book, pages).await?;
    Ok(ClearedBookmarksUndo { cleared, undo })
}

#[derive(serde::Serialize, specta::Type)]
struct ClearedBookmarksUndo {
    cleared: Vec<ClearedBookmarks>,
    undo: Option<LibraryUndoId>,
}

#[tauri::command]
#[specta::specta]
async fn clear_bookmarks_undoable(
    library: State<'_, Library>,
    books: Vec<BookId>,
) -> Result<ClearedBookmarksUndo, IpcError> {
    let (cleared, undo) = library.clear_bookmarks_undoable(books).await?;
    Ok(ClearedBookmarksUndo { cleared, undo })
}

#[tauri::command]
#[specta::specta]
async fn book_place(
    library: State<'_, Library>,
    book: BookId,
) -> Result<Option<BookPlace>, IpcError> {
    Ok(library.book_place(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn hide_files_like(library: State<'_, Library>, book: BookId) -> Result<FileType, IpcError> {
    Ok(library.hide_files_like(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn hide_file_type(library: State<'_, Library>, file_type: FileType) -> Result<(), IpcError> {
    Ok(library.hide_file_type(file_type).await?)
}

#[tauri::command]
#[specta::specta]
async fn show_file_type(library: State<'_, Library>, file_type: FileType) -> Result<(), IpcError> {
    Ok(library.show_file_type(file_type).await?)
}

#[tauri::command]
#[specta::specta]
async fn hidden_file_types(library: State<'_, Library>) -> Result<Vec<FileType>, IpcError> {
    Ok(library.hidden_types().await?)
}

#[tauri::command]
#[specta::specta]
async fn book_file(
    library: State<'_, Library>,
    book: BookId,
) -> Result<Option<BookFile>, IpcError> {
    Ok(library.book_file_name(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn mark_books(
    library: State<'_, Library>,
    books: Vec<BookId>,
    mark: ReadMark,
) -> Result<(), IpcError> {
    Ok(library.mark_books(books, mark).await?)
}

#[tauri::command]
#[specta::specta]
async fn mark_books_undoable(
    library: State<'_, Library>,
    books: Vec<BookId>,
    mark: ReadMark,
) -> Result<Option<LibraryUndoId>, IpcError> {
    Ok(library.mark_books_undoable(books, mark).await?)
}

#[tauri::command]
#[specta::specta]
async fn undo_library_change(
    library: State<'_, Library>,
    id: LibraryUndoId,
) -> Result<LibraryUndoOutcome, IpcError> {
    Ok(library.undo_library_change(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn dismiss_library_undo(
    library: State<'_, Library>,
    id: LibraryUndoId,
) -> Result<(), IpcError> {
    library.dismiss_library_undo(id).await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn mark_series_read(
    library: State<'_, Library>,
    series: Vec<SeriesId>,
) -> Result<Option<LibraryUndoId>, IpcError> {
    Ok(library.mark_series_read(series).await?)
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn open_book(
    previews: State<'_, Arc<PanelPreviews>>,
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    id: BookId,
    undecodable: Vec<ProbedFormat>,
) -> Result<OpenedBook, IpcError> {
    previews.revoke();
    Ok(router.open_book(&library, id, undecodable).await?)
}

#[tauri::command]
#[specta::specta]
async fn page_panels(
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    request: PagePanelsRequest,
) -> Result<Option<PagePanels>, IpcError> {
    router
        .page_panels(&library, request)
        .await
        .map_err(|error| IpcError::internal(&error))
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn page_came_too_late(router: State<'_, ResourceRouter>, path: PagePath) -> bool {
    router.page_came_too_late(path)
}

#[tauri::command]
#[specta::specta]
async fn ready_book(
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    id: BookId,
    crop: PageCrop,
    cause: ReadyCause,
    generation: String,
) -> Result<bool, IpcError> {
    let generation = generation
        .parse()
        .map_err(|error| IpcError::internal(&error))?;
    let is_ready = router
        .ready_book(
            &library,
            ReadyBookRequest {
                book: id,
                crop,
                cause,
                generation,
            },
        )
        .await;
    Ok(is_ready)
}

#[tauri::command]
#[specta::specta]
async fn list_book_folder(
    library: State<'_, Library>,
    router: State<'_, ResourceRouter>,
    id: BookId,
) -> Result<(), IpcError> {
    router.list_folder_of(&library, id).await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn drop_ready_book(router: State<'_, ResourceRouter>, generation: String) {
    if let Ok(generation) = generation.parse().inspect_err(|error| {
        tracing::debug!(%error, "drop a ready book without a valid generation");
    }) {
        router.drop_ready_book(generation);
    }
}

#[tauri::command]
#[specta::specta]
async fn file_to_open(
    library: State<'_, Library>,
    files: State<'_, FilesToOpen>,
) -> Result<Option<FileToRead>, IpcError> {
    let Some(file) = files.next() else {
        return Ok(None);
    };
    Ok(Some(file.open(&library).await?))
}

#[tauri::command]
#[specta::specta]
async fn watch_open_with(app: AppHandle, on_handed: Channel<String>) -> Result<(), IpcError> {
    open_with::watch(&app, on_handed).await
}

#[tauri::command]
#[specta::specta]
async fn queue_document_to_open(app: AppHandle, uri: String) -> Result<(), IpcError> {
    document_handover::queue(&app, uri).await
}

#[tauri::command]
#[specta::specta]
async fn inspect_drop(
    library: State<'_, Library>,
    paths: Vec<String>,
) -> Result<DropSummary, IpcError> {
    Ok(library
        .inspect_drop(paths.into_iter().map(PathBuf::from).collect())
        .await?)
}

#[tauri::command]
#[specta::specta]
async fn drop_files(
    library: State<'_, Library>,
    paths: Vec<String>,
    mode: DropMode,
) -> Result<DropOutcome, IpcError> {
    Ok(library
        .drop_files(paths.into_iter().map(PathBuf::from).collect(), mode)
        .await?)
}

#[tauri::command]
#[specta::specta]
fn cropped_page_paths(paths: Vec<PagePath>, crop: PageCrop) -> Vec<PagePath> {
    paths.into_iter().map(|path| path.cropped(crop)).collect()
}

#[tauri::command]
#[specta::specta]
async fn reading_restored(
    library: State<'_, Library>,
    id: BookId,
    page: u32,
    utc_offset: UtcOffset,
    arrival: ReadingArrival,
) -> Result<(), IpcError> {
    Ok(library
        .reading_restored(id, page, utc_offset, arrival)
        .await?)
}

#[tauri::command]
#[specta::specta]
async fn turned_past_end(library: State<'_, Library>, id: BookId) -> Result<(), IpcError> {
    Ok(library.turned_past_end(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn page_shown(
    library: State<'_, Library>,
    id: BookId,
    page: u32,
    utc_offset: UtcOffset,
) -> Result<(), IpcError> {
    Ok(library.page_shown(id, page, utc_offset).await?)
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn close_book(
    previews: State<'_, Arc<PanelPreviews>>,
    library: State<'_, Library>,
    id: BookId,
    generation: u32,
) -> Result<(), IpcError> {
    let opening = Opening {
        book: id,
        generation,
    };
    previews.closed(opening);
    let closed = library.close_book_opening(id, generation).await;
    previews.closed(opening);
    Ok(closed?)
}

#[tauri::command]
#[specta::specta]
async fn reading_history(
    library: State<'_, Library>,
    after: Option<HistoryCursor>,
    of: HistoryOf,
) -> Result<HistoryPage, IpcError> {
    Ok(library.history(after, of).await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_from_history(
    library: State<'_, Library>,
    book: BookId,
) -> Result<Option<HistoryMark>, IpcError> {
    Ok(library.remove_from_history(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn restore_to_history(
    library: State<'_, Library>,
    book: BookId,
    mark: Option<HistoryMark>,
) -> Result<(), IpcError> {
    Ok(library.restore_to_history(book, mark).await?)
}

#[tauri::command]
#[specta::specta]
async fn clear_history(library: State<'_, Library>) -> Result<Option<HistoryMark>, IpcError> {
    Ok(library.clear_history().await?)
}

#[tauri::command]
#[specta::specta]
async fn restore_history(
    library: State<'_, Library>,
    mark: Option<HistoryMark>,
) -> Result<(), IpcError> {
    Ok(library.restore_history(mark).await?)
}

#[tauri::command]
#[specta::specta]
async fn reading_week(
    library: State<'_, Library>,
    week_start: LocalDay,
    today: LocalDay,
) -> Result<ReadingWeek, IpcError> {
    Ok(library.reading_week(week_start, today).await?)
}

#[tauri::command]
#[specta::specta]
async fn reading_time_between(
    library: State<'_, Library>,
    first_day: LocalDay,
    last_day: LocalDay,
) -> Result<u32, IpcError> {
    Ok(library.reading_time_between(first_day, last_day).await?)
}

#[tauri::command]
#[specta::specta]
async fn book_sessions(
    library: State<'_, Library>,
    id: BookId,
) -> Result<Option<BookSessions>, IpcError> {
    Ok(library.book_sessions(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn history_series(library: State<'_, Library>) -> Result<Vec<HistorySeries>, IpcError> {
    Ok(library.history_series().await?)
}

#[tauri::command]
#[specta::specta]
async fn book_read_time(library: State<'_, Library>, id: BookId) -> Result<u32, IpcError> {
    Ok(library.book_read_time(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn reading_summary(
    library: State<'_, Library>,
    id: BookId,
) -> Result<Option<ReadingSummary>, IpcError> {
    Ok(library.reading_summary(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn orient_screen(app: AppHandle, orientation: ScreenOrientation) -> Result<(), IpcError> {
    screen_orientation::orient(&app, orientation).await
}

#[tauri::command]
#[specta::specta]
async fn screen_orientation_supported(app: AppHandle) -> Result<bool, IpcError> {
    screen_orientation::supported(&app).await
}

#[tauri::command(async)]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn change_full_screen(window: WebviewWindow, change: FullScreenChange) -> Result<bool, IpcError> {
    full_screen::change(&window, change)
}

#[tauri::command]
#[specta::specta]
async fn library_listing(library: State<'_, Library>) -> Result<LibraryListing, IpcError> {
    Ok(library.listing().await?)
}

#[tauri::command]
#[specta::specta]
async fn set_library_listing(
    library: State<'_, Library>,
    listing: LibraryListing,
) -> Result<(), IpcError> {
    Ok(library.set_listing(listing).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_view(library: State<'_, Library>) -> Result<LibraryView, IpcError> {
    Ok(library.view().await?)
}

#[tauri::command]
#[specta::specta]
async fn set_library_view(library: State<'_, Library>, view: LibraryView) -> Result<(), IpcError> {
    Ok(library.set_view(view).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_adult_content(library: State<'_, Library>) -> Result<AdultContent, IpcError> {
    Ok(library.adult_content().await?)
}

#[tauri::command]
#[specta::specta]
async fn set_library_adult_content(
    app: AppHandle,
    library: State<'_, Library>,
    content: AdultContent,
) -> Result<(), IpcError> {
    library.set_adult_content(content).await?;
    tell_folder_count_visibility(&app);
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn library_spelling_suggestion(
    library: State<'_, Library>,
    search: LibrarySearch,
    listed: ListedTitles,
) -> Result<Option<SpellingSuggestion>, IpcError> {
    Ok(library.spelling_suggestion(search, listed).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_tabs(library: State<'_, Library>) -> Result<Vec<LibraryTab>, IpcError> {
    Ok(library.tabs().await?)
}

#[tauri::command]
#[specta::specta]
async fn set_library_tabs(
    library: State<'_, Library>,
    tabs: Vec<LibraryTab>,
) -> Result<(), IpcError> {
    Ok(library.set_tabs(tabs).await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_library_folder(
    #[cfg_attr(
        not(target_os = "android"),
        expect(unused_variables, reason = "only Android hands back a folder's access")
    )]
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
    id: FolderId,
) -> Result<(), IpcError> {
    #[cfg(target_os = "android")]
    let tree = library.folder_tree(id).await?;
    crate::library_backup::removing_a_linked_folder(&library, &places, library.remove_folder(id))
        .await?;
    #[cfg(target_os = "android")]
    if let Some(tree) = tree {
        crate::android_folder_import::release_if_unused(&app, tree);
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn preview_removal(
    library: State<'_, Library>,
    targets: Vec<RemovalTarget>,
) -> Result<RemovalPreview, IpcError> {
    Ok(library.preview_removal(&targets).await?)
}

#[tauri::command]
#[specta::specta]
async fn remove_from_library(
    #[cfg_attr(
        not(target_os = "ios"),
        expect(unused_variables, reason = "only iOS reopens picked folders")
    )]
    app: AppHandle,
    library: State<'_, Library>,
    targets: Vec<RemovalTarget>,
    delete_files: bool,
) -> Result<RemovalReport, IpcError> {
    #[cfg(target_os = "ios")]
    if delete_files {
        crate::folder_access::reopen_picked_folders(&app, &library).await?;
    }
    let report = if delete_files {
        library
            .remove_from_library(&targets, FileFate::Dispose(&SystemTrash))
            .await?
    } else {
        library
            .remove_from_library(&targets, FileFate::keep())
            .await?
    };
    Ok(report)
}

#[tauri::command]
#[specta::specta]
async fn library_folder_book_count(
    library: State<'_, Library>,
    id: FolderId,
) -> Result<u32, IpcError> {
    Ok(library.folder_book_count(id).await?)
}

#[tauri::command]
#[specta::specta]
async fn library_folder_visible_book_count(
    library: State<'_, Library>,
    id: FolderId,
) -> Result<u32, IpcError> {
    Ok(library.folder_visible_book_count(id).await?)
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn found_library(library: State<'_, Library>) -> Option<FoundLibrary> {
    library.found_library()
}

#[tauri::command]
#[specta::specta]
async fn choose_home_folder(
    window: Window,
    app: AppHandle,
    library: State<'_, Library>,
) -> Result<Option<ChosenHomeFolder>, IpcError> {
    #[cfg(target_os = "android")]
    let imports = app.state::<crate::android_folder_import::AndroidFolderImports>();
    #[cfg(target_os = "android")]
    let _picking = imports.pick().await?;
    let setting = home_folder::setting(&app);
    if setting.is_none() && !cfg!(target_os = "android") {
        return Ok(None);
    }
    #[cfg(not(target_os = "android"))]
    let picked = off_the_runtime(move || pick_folder(&window)).await?;
    #[cfg(target_os = "android")]
    let picked = crate::android_folder_import::picked(
        &app,
        move || pick_folder(&window),
        crate::android_folder_import::tree_of_locator,
    )
    .await?;
    match (picked, setting) {
        (Some(RootLocator::Path(folder)), Some(setting)) => {
            let choice = library.home_choice_told(setting.choose(&folder).await?);
            let chosen = ChosenHomeFolder::new(&folder, choice);
            app.state::<ChosenHome>().remember(folder);
            Ok(Some(chosen))
        }
        (Some(RootLocator::AndroidTree(tree)), _) => {
            home_folder::choose_tree(&library, &app.state::<ChosenHome>(), tree)
                .await
                .map(Some)
        }
        _ => Ok(None),
    }
}

#[tauri::command]
#[specta::specta]
async fn use_found_library(app: AppHandle) -> Result<(), IpcError> {
    let (setting, chosen) = home_folder::chosen(&app)?;
    setting.use_library_in(&chosen).await?;
    app.request_restart();
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn move_home_folder(
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
) -> Result<HomeMoved, IpcError> {
    #[cfg(target_os = "android")]
    let imports = app.state::<crate::android_folder_import::AndroidFolderImports>();
    #[cfg(target_os = "android")]
    let _picking = imports.pick().await?;
    if app.state::<ChosenHome>().tree().is_some() {
        let moved = home_folder::move_to_chosen_tree(&library, &app.state::<ChosenHome>()).await?;
        crate::automatic_backups::home_folder_chosen(places.database_folder.clone()).await;
        return Ok(moved);
    }
    let (setting, chosen) = home_folder::chosen(&app)?;
    setting.move_to(&chosen).await?;
    crate::automatic_backups::home_folder_chosen(places.database_folder.clone()).await;
    app.request_restart();
    Ok(HomeMoved::Restarting)
}

#[tauri::command]
#[specta::specta]
async fn first_launch_finished(library: State<'_, Library>) -> Result<bool, IpcError> {
    Ok(library.first_launch_finished().await?)
}

#[tauri::command]
#[specta::specta]
async fn copy_version_details(app: AppHandle) -> Result<(), IpcError> {
    tauri::async_runtime::spawn_blocking(move || copy_details(&app))
        .await
        .map_err(|error| IpcError::internal(&error))?
}

fn copy_details(app: &AppHandle) -> Result<(), IpcError> {
    let details = version_details::current(app.state::<Core>().app_info().clone());
    app.clipboard()
        .write_text(details.to_string())
        .map_err(|error| IpcError::clipboard_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn finish_first_launch(library: State<'_, Library>) -> Result<(), IpcError> {
    Ok(library.finish_first_launch().await?)
}

#[tauri::command]
#[specta::specta]
async fn set_app_language(
    library: State<'_, Library>,
    language: AppLanguage,
) -> Result<(), IpcError> {
    Ok(library.set_language(language).await?)
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn set_scheduled_rescans(
    #[cfg_attr(
        mobile,
        expect(unused_variables, reason = "only the desktop watches folders")
    )]
    app: AppHandle,
    library: State<'_, Library>,
    is_on: bool,
) {
    library.set_scheduled_rescans(is_on);
    #[cfg(desktop)]
    if let Some(watching) = app.try_state::<crate::folder_watch::FolderWatching>() {
        watching.turn(is_on);
    }
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn set_book_open(library: State<'_, Library>, is_open: bool) {
    library.set_book_open(is_open);
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn set_learns_reading_speed(library: State<'_, Library>, is_on: bool) {
    library.set_learns_reading_speed(is_on);
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
pub(crate) fn set_screenshot_mode<R: tauri::Runtime>(
    app: AppHandle<R>,
    library: State<'_, Library>,
    previews: State<'_, Arc<PanelPreviews>>,
    on: bool,
) {
    if on {
        previews.hide_while(|| library.set_screenshot_mode(on));
        crate::panel_export::end_shares(&app);
    } else {
        library.set_screenshot_mode(on);
    }
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn get_screenshot_mode(library: State<'_, Library>) -> bool {
    library.screenshot_mode()
}

#[tauri::command]
#[specta::specta]
async fn stand_in_numbers(
    library: State<'_, Library>,
    asked: Vec<StandInsAsked>,
) -> Result<Vec<StandInsFound>, IpcError> {
    Ok(library.stand_in_numbers(asked).await?)
}

#[tauri::command]
#[specta::specta]
async fn open_project_link(app: AppHandle, link: ProjectLink) -> Result<(), IpcError> {
    app.opener()
        .open_url(link.url(), None::<&str>)
        .map_err(|error| IpcError::browser_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn problem_report(app: AppHandle) -> Result<ProblemReportPreview, IpcError> {
    let report = problem_reporting::gather(&app).await?;
    Ok(app.state::<ShownProblemReport>().show(report))
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
fn shown_problem_report(shown: State<'_, ShownProblemReport>) -> Option<ProblemReportPreview> {
    shown.shown_preview()
}

#[tauri::command]
#[specta::specta]
async fn copy_problem_report(app: AppHandle) -> Result<(), IpcError> {
    let report = problem_reporting::shown_or_gathered(&app).await?;
    off_the_runtime(move || {
        app.clipboard()
            .write_text(report.to_string())
            .map_err(|error| IpcError::clipboard_unavailable(&error))
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn send_problem_report(
    app: AppHandle,
    reply_to: Option<String>,
) -> Result<SentProblemReport, IpcError> {
    report_sending::send(&app, reply_to).await
}

#[tauri::command]
#[specta::specta]
async fn problem_report_statuses(
    app: AppHandle,
    reports: Vec<SentReportKey>,
) -> Result<Vec<ProblemReportStatus>, IpcError> {
    report_sending::statuses(&app, reports).await
}

#[tauri::command]
#[specta::specta]
async fn copy_problem_report_code(app: AppHandle, code: ReportCode) -> Result<(), IpcError> {
    off_the_runtime(move || {
        app.clipboard()
            .write_text(code.to_string())
            .map_err(|error| IpcError::clipboard_unavailable(&error))
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn capture_problem_report_screenshot(app: AppHandle, id: String) -> Result<String, IpcError> {
    #[cfg(target_os = "android")]
    {
        if !app
            .try_state::<Library>()
            .is_some_and(|library| library.screenshot_mode())
        {
            return Err(problem_reporting::screenshot_unavailable());
        }
        let previews = app.state::<Arc<PanelPreviews>>();
        let _capture = previews.begin_capture();
        let report = problem_reporting::shown_or_gathered(&app).await?;
        crate::report_downloads::capture(&app, &id, &report.code().to_string())
            .await
            .map_err(|error| IpcError::internal(&error))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, id);
        Err(problem_reporting::screenshot_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
async fn discard_problem_report_screenshot(app: AppHandle, id: String) -> Result<(), IpcError> {
    #[cfg(target_os = "android")]
    {
        crate::report_downloads::discard(&app, &id)
            .await
            .map_err(|error| IpcError::internal(&error))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, id);
        Ok(())
    }
}

#[tauri::command]
#[specta::specta]
async fn save_problem_report(
    app: AppHandle,
    at: ReportTime,
) -> Result<SavedProblemReport, IpcError> {
    save_report_to_file(app, at, None).await
}

#[tauri::command]
#[specta::specta]
async fn save_problem_report_with_screenshot(
    app: AppHandle,
    at: ReportTime,
    screenshot_id: String,
) -> Result<SavedProblemReport, IpcError> {
    save_report_to_file(app, at, Some(screenshot_id)).await
}

async fn save_report_to_file(
    app: AppHandle,
    at: ReportTime,
    screenshot_id: Option<String>,
) -> Result<SavedProblemReport, IpcError> {
    let report = problem_reporting::shown_or_gathered(&app).await?;
    off_the_runtime(move || problem_reporting::save(&app, &report, at, screenshot_id.as_deref()))
        .await
}

#[tauri::command]
#[specta::specta]
async fn show_saved_problem_report(app: AppHandle) -> Result<(), IpcError> {
    off_the_runtime(move || problem_reporting::show_saved(&app)).await
}

#[tauri::command]
#[specta::specta]
async fn open_problem_report_issue(app: AppHandle) -> Result<(), IpcError> {
    let report = problem_reporting::shown_or_gathered(&app).await?;
    app.opener()
        .open_url(report.new_issue_url(), None::<&str>)
        .map_err(|error| IpcError::browser_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
#[cfg_attr(
    mobile,
    expect(
        clippy::unnecessary_wraps,
        reason = "only the desktop's tray can fail to show"
    )
)]
fn show_tray_menu(
    #[cfg_attr(
        mobile,
        expect(unused_variables, reason = "only the desktop has a tray")
    )]
    app: AppHandle,
    #[cfg_attr(
        mobile,
        expect(unused_variables, reason = "only the desktop has a tray")
    )]
    menu: TrayMenu,
) -> Result<(), IpcError> {
    #[cfg(desktop)]
    crate::tray::show(&app, &menu).map_err(|error| {
        tracing::warn!(%error, "show the tray menu");
        IpcError::internal(&error)
    })?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn show_icon_actions(app: AppHandle, menu: IconActionsMenu) -> Result<(), IpcError> {
    icon_actions::show(&app, &menu).await
}

#[tauri::command]
#[specta::specta]
async fn watch_icon_actions(
    app: AppHandle,
    on_chosen: Channel<IconAction>,
) -> Result<(), IpcError> {
    icon_actions::watch(&app, on_chosen).await
}

#[tauri::command]
#[specta::specta]
async fn open_system_settings(app: AppHandle) -> Result<(), IpcError> {
    system_settings::open(&app).map_err(|error| IpcError::system_settings_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn comic_files_default_viewer() -> Result<DefaultViewer, IpcError> {
    default_viewer::current()
        .await
        .map_err(|error| IpcError::default_viewer_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn make_omnileaf_the_comic_viewer(app: AppHandle) -> Result<(), IpcError> {
    default_viewer::make_default(&app)
        .await
        .map_err(|error| IpcError::default_viewer_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn screen_reader_is_running(app: AppHandle) -> bool {
    #[cfg(target_os = "android")]
    {
        screen_reader::is_running(&app).await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        screen_reader::is_running().await
    }
}

#[tauri::command]
#[specta::specta]
async fn open_colour_settings(app: AppHandle) -> Result<(), IpcError> {
    system_settings::open_colours(&app)
        .map_err(|error| IpcError::system_settings_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn open_accessibility_settings(app: AppHandle) -> Result<(), IpcError> {
    system_settings::open_accessibility(&app)
        .map_err(|error| IpcError::system_settings_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn show_series_in_folder(
    app: AppHandle,
    library: State<'_, Library>,
    series: SeriesId,
) -> Result<Option<FolderId>, IpcError> {
    let Some(shown) = library.series_shown(series).await? else {
        return Err(LibraryError::SeriesNotFound { id: series }.into());
    };
    match shown {
        SeriesShown::Tree(in_tree) => show_tree_folder(&app, &in_tree).await,
        SeriesShown::Disk(ShownOnDisk::File(file)) => show_in_file_manager(&app, &file),
        SeriesShown::Disk(ShownOnDisk::Folder(folder)) => open_in_file_manager(&app, &folder),
    }?;
    Ok(library.series_folder(series).await?)
}

#[tauri::command]
#[specta::specta]
async fn show_book_in_folder(
    app: AppHandle,
    library: State<'_, Library>,
    book: BookId,
) -> Result<Option<FolderId>, IpcError> {
    if let Some(shown) = library.book_in_android_tree(book).await? {
        show_tree_folder(&app, &shown).await?;
    } else {
        let Some(file) = library.book_in_folder(book).await? else {
            return Err(LibraryError::BookNotFound { id: book }.into());
        };
        show_in_file_manager(&app, &file)?;
    }
    Ok(library.book_folder(book).await?)
}

#[tauri::command]
#[specta::specta]
async fn show_library_folder_in_file_manager(
    app: AppHandle,
    library: State<'_, Library>,
    id: FolderId,
) -> Result<(), IpcError> {
    match library.folder_shown(id).await? {
        FolderShown::Tree(tree) => show_tree_top(&app, tree).await,
        FolderShown::Disk(folder) => {
            off_the_runtime(move || {
                crate::shown_folder::open_existing_folder(folder, |folder| {
                    open_in_file_manager(&app, folder)
                })
            })
            .await
        }
    }
}

#[cfg(target_os = "android")]
async fn show_tree_top(
    app: &AppHandle,
    tree: omnileaf_engine::AndroidTree,
) -> Result<(), IpcError> {
    use omnileaf_folder_access::FolderAccess;

    let access = app.state::<FolderAccess<tauri::Wry>>().inner().clone();
    off_the_runtime(move || {
        access
            .show_folder(tree.uri(), None)
            .map_err(|error| IpcError::file_manager_unavailable(&std::io::Error::other(error)))
    })
    .await
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "it stands in for the Android version, which awaits"
)]
async fn show_tree_top(
    _app: &AppHandle,
    _tree: omnileaf_engine::AndroidTree,
) -> Result<(), IpcError> {
    Err(IpcError::file_manager_unavailable(&std::io::Error::other(
        "no Android tree on this platform",
    )))
}

#[cfg(target_os = "android")]
async fn show_tree_folder(
    app: &AppHandle,
    shown: &omnileaf_engine::ShownInTree,
) -> Result<(), IpcError> {
    use omnileaf_folder_access::{DocumentTree, FolderAccess};

    let access = app.state::<FolderAccess<tauri::Wry>>().inner().clone();
    let shown = shown.clone();
    off_the_runtime(move || {
        let copies = std::env::temp_dir();
        let tree = DocumentTree::new(access.clone(), &shown.tree, copies);
        let folder = tree
            .folder_id_in_tree(&shown.folder)
            .map_err(|error| IpcError::file_manager_unavailable(&error))?;
        access
            .show_folder(shown.tree.uri(), folder.as_ref())
            .map_err(|error| IpcError::file_manager_unavailable(&std::io::Error::other(error)))
    })
    .await
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "it stands in for the Android version, which awaits"
)]
async fn show_tree_folder(
    _app: &AppHandle,
    _shown: &omnileaf_engine::ShownInTree,
) -> Result<(), IpcError> {
    Err(IpcError::file_manager_unavailable(&std::io::Error::other(
        "no Android tree on this platform",
    )))
}

#[cfg(target_os = "ios")]
fn show_in_file_manager(app: &AppHandle, file: &std::path::Path) -> Result<(), IpcError> {
    let url = crate::files_app::containing_folder_url(file).ok_or_else(|| {
        IpcError::file_manager_unavailable(&std::io::Error::other("the file has no folder"))
    })?;
    open_in_files(app, url)
}

#[cfg(target_os = "ios")]
fn open_in_file_manager(app: &AppHandle, folder: &std::path::Path) -> Result<(), IpcError> {
    let url = crate::files_app::folder_url(folder).ok_or_else(|| {
        IpcError::file_manager_unavailable(&std::io::Error::other("the folder has no link"))
    })?;
    open_in_files(app, url)
}

#[cfg(target_os = "ios")]
fn open_in_files(app: &AppHandle, url: String) -> Result<(), IpcError> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| IpcError::file_manager_unavailable(&error))
}

#[cfg(not(target_os = "ios"))]
fn show_in_file_manager(app: &AppHandle, file: &std::path::Path) -> Result<(), IpcError> {
    app.opener()
        .reveal_item_in_dir(file)
        .map_err(|error| IpcError::file_manager_unavailable(&error))
}

#[cfg(not(target_os = "ios"))]
fn open_in_file_manager(app: &AppHandle, folder: &std::path::Path) -> Result<(), IpcError> {
    let folder = folder.to_str().ok_or_else(|| {
        IpcError::file_manager_unavailable(&std::io::Error::other("the folder's path is not text"))
    })?;
    app.opener()
        .open_path(folder, None::<&str>)
        .map_err(|error| IpcError::file_manager_unavailable(&error))
}

#[tauri::command]
#[specta::specta]
async fn offer_saved_crash_report(app: AppHandle) -> Result<Option<CrashReportOffer>, IpcError> {
    off_the_runtime(move || app.state::<CrashReporting>().offer_saved()).await
}

#[tauri::command]
#[specta::specta]
async fn offer_interface_error_report(
    app: AppHandle,
    error: InterfaceError,
) -> Result<CrashReportOffer, IpcError> {
    off_the_runtime(move || Ok(app.state::<CrashReporting>().offer_interface_error(&error))).await
}

#[tauri::command]
#[specta::specta]
async fn send_crash_report(app: AppHandle) -> Result<(), IpcError> {
    off_the_runtime(move || {
        let reporting = app.state::<CrashReporting>();
        let report = reporting.offered()?;
        app.opener()
            .open_url(report.new_issue_url(), None::<&str>)
            .map_err(|error| IpcError::browser_unavailable(&error))?;
        reporting.settle_sent();
        Ok(())
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn copy_crash_report(app: AppHandle) -> Result<(), IpcError> {
    off_the_runtime(move || {
        let report = app.state::<CrashReporting>().offered()?;
        app.clipboard()
            .write_text(report.to_string())
            .map_err(|error| IpcError::clipboard_unavailable(&error))
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn decline_crash_report(app: AppHandle) -> Result<(), IpcError> {
    off_the_runtime(move || app.state::<CrashReporting>().settle()).await
}

#[cfg(debug_assertions)]
#[tauri::command]
#[specta::specta]
async fn panic_in_core() -> Result<(), IpcError> {
    off_the_runtime(|| developer_crashes::panic_in_core(BuildProfile::CURRENT)).await
}

#[cfg(debug_assertions)]
#[tauri::command]
#[specta::specta]
async fn crash_and_quit() -> Result<(), IpcError> {
    off_the_runtime(|| {
        developer_crashes::crash_and_quit(BuildProfile::CURRENT).map(|quit| match quit {})
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn automatic_backups(
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
) -> Result<omnileaf_backup_job::BackupStatus, IpcError> {
    crate::automatic_backups::status(&library, places.database_folder.clone()).await
}

#[tauri::command]
#[specta::specta]
async fn change_automatic_backups(
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
    settings: omnileaf_backup_job::BackupSettingsChange,
) -> Result<omnileaf_backup_job::BackupStatus, IpcError> {
    crate::automatic_backups::change(&app, &library, places.database_folder.clone(), settings).await
}

/// Asks for a folder for backups alone, keeps it and backs up into it at once.
#[tauri::command]
#[specta::specta]
async fn choose_backups_folder(
    app: AppHandle,
    places: State<'_, StoragePlaces>,
) -> Result<BackupsFolderPick, IpcError> {
    #[cfg(target_os = "android")]
    {
        crate::android_folder_import::choose_backups_folder(&app, &places.database_folder).await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, places);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
async fn check_storage(
    resources: State<'_, ResourceRouter>,
    places: State<'_, StoragePlaces>,
) -> Result<StorageUse, IpcError> {
    places
        .use_after_making_room(&resources)
        .await
        .map_err(|error| IpcError::internal(&error))
}

#[tauri::command]
#[specta::specta]
async fn clear_cached_pages(resources: State<'_, ResourceRouter>) -> Result<(), IpcError> {
    resources.clear_cached_pages().await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
async fn clear_covers(resources: State<'_, ResourceRouter>) -> Result<(), IpcError> {
    resources.clear_covers().await;
    Ok(())
}

pub(crate) async fn off_the_runtime<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, IpcError> + Send + 'static,
) -> Result<T, IpcError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| IpcError::internal(&error))?
}

#[cfg(test)]
mod tests {
    use std::{env, fs, process};

    use specta_typescript::Typescript;

    use super::builder;

    const COMMITTED_BINDINGS: &str =
        concat!(env!("CARGO_MANIFEST_DIR"), "/../src/lib/ipc/bindings.ts");
    const UPDATE_REQUEST: &str = "UPDATE_BINDINGS";

    fn generated_bindings() -> String {
        let path = env::temp_dir().join(format!("omnileaf-bindings-{}.ts", process::id()));
        builder().export(Typescript::default(), &path).unwrap();
        let bindings = fs::read_to_string(&path).unwrap();
        fs::remove_file(&path).unwrap();
        bindings
    }

    #[tokio::test]
    async fn bookmark_note_ipc_validates_the_page_and_masks_reads() {
        use omnileaf_testkit::ScratchFolder;
        use serde_json::{Value, json};
        use tauri::{
            Manager, WebviewUrl, WebviewWindowBuilder,
            http::HeaderMap,
            ipc::{CallbackFn, InvokeBody},
            test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets},
            webview::InvokeRequest,
        };

        use super::{
            Library, add_bookmarks_undoable, bookmark_note, clear_bookmarks_undoable,
            remove_bookmarks_undoable, set_bookmark_note, undo_bookmark_addition,
            undo_library_change,
        };
        let folder = ScratchFolder::new("bookmark-note-ipc");
        let library = Library::open(folder.path().to_path_buf(), omnileaf_engine::SystemClock)
            .await
            .unwrap();
        let app = mock_builder()
            .manage(library)
            .invoke_handler(tauri::generate_handler![
                bookmark_note,
                set_bookmark_note,
                add_bookmarks_undoable,
                undo_bookmark_addition,
                remove_bookmarks_undoable,
                clear_bookmarks_undoable,
                undo_library_change
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
            .build()
            .unwrap();
        let invoke = |command: &str, args: Value| {
            get_ipc_response(
                &webview,
                InvokeRequest {
                    cmd: command.to_owned(),
                    callback: CallbackFn(0),
                    error: CallbackFn(1),
                    url: if cfg!(any(windows, target_os = "android")) {
                        "http://tauri.localhost"
                    } else {
                        "tauri://localhost"
                    }
                    .parse()
                    .unwrap(),
                    body: InvokeBody::Json(args),
                    headers: HeaderMap::new(),
                    invoke_key: INVOKE_KEY.to_owned(),
                },
            )
        };
        let book = "0190a3e4-0000-8000-8000-000000000001";
        let position = json!({ "book": book, "page": 2 });
        for page in [json!(-1), json!(2.5), json!(4_294_967_296_u64)] {
            assert!(
                invoke(
                    "set_bookmark_note",
                    json!({ "book": book, "page": page, "text": "Example" })
                )
                .is_err()
            );
        }
        let invalid = invoke(
            "set_bookmark_note",
            json!({ "book": book, "page": 2, "text": "Invalid\0" }),
        )
        .unwrap_err();
        assert_eq!(invalid["code"], "bookmarkNoteContainsNul");
        invoke(
            "set_bookmark_note",
            json!({ "book": book, "page": 2, "text": " Example " }),
        )
        .unwrap();
        assert_eq!(
            invoke("bookmark_note", position.clone())
                .unwrap()
                .deserialize::<Value>()
                .unwrap(),
            "Example"
        );

        check_bookmark_receipts(book, |command, args| {
            invoke(command, args)
                .unwrap()
                .deserialize::<Value>()
                .unwrap()
        });

        app.state::<Library>().set_screenshot_mode(true);

        let refused = invoke("bookmark_note", position).unwrap_err();
        assert_eq!(refused["code"], "bookmarkNotesUnavailable");
    }

    fn check_bookmark_receipts(
        book: &str,
        invoke: impl Fn(&str, serde_json::Value) -> serde_json::Value,
    ) {
        use serde_json::{Value, json};

        let position = json!({ "book": book, "page": 2 });
        let removed = invoke(
            "remove_bookmarks_undoable",
            json!({ "book": book, "pages": [4, 2, 2] }),
        );
        assert_eq!(removed["cleared"], json!([{ "book": book, "pages": [2] }]));
        assert!(removed["undo"].is_u64());
        assert_eq!(invoke("bookmark_note", position.clone()), Value::Null);
        assert_eq!(
            invoke(
                "remove_bookmarks_undoable",
                json!({ "book": book, "pages": [4, 2] })
            ),
            json!({ "cleared": [], "undo": null })
        );
        assert_eq!(
            invoke("undo_library_change", json!({ "id": removed["undo"] })),
            "restored"
        );
        assert_eq!(invoke("bookmark_note", position.clone()), "Example");

        let cleared = invoke("clear_bookmarks_undoable", json!({ "books": [book] }));
        assert_eq!(cleared["cleared"], json!([{ "book": book, "pages": [2] }]));
        assert!(cleared["undo"].is_u64());
        assert_eq!(invoke("bookmark_note", position.clone()), Value::Null);
        assert_eq!(
            invoke("undo_library_change", json!({ "id": cleared["undo"] })),
            "restored"
        );
        assert_eq!(invoke("bookmark_note", position), "Example");
        check_addition_receipt(book, invoke);
    }

    fn check_addition_receipt(
        book: &str,
        invoke: impl Fn(&str, serde_json::Value) -> serde_json::Value,
    ) {
        use serde_json::json;

        let added = invoke(
            "add_bookmarks_undoable",
            json!({ "bookmarks": [{ "book": book, "pages": [2, 3, 4] }] }),
        );
        assert_eq!(added["added"], json!([{ "book": book, "pages": [3, 4] }]));
        assert!(added["undo"].is_u64());
        invoke(
            "set_bookmark_note",
            json!({ "book": book, "page": 3, "text": "New note" }),
        );
        assert_eq!(
            invoke("undo_bookmark_addition", json!({ "id": added["undo"] })),
            json!({ "removed": [{ "book": book, "pages": [4] }] }),
        );
        assert_eq!(
            invoke("bookmark_note", json!({ "book": book, "page": 3 })),
            "New note"
        );
        assert_eq!(
            invoke("undo_bookmark_addition", json!({ "id": added["undo"] })),
            json!({ "removed": [] })
        );
    }

    #[test]
    fn committed_bindings_match_the_commands() {
        let generated = generated_bindings();

        if env::var_os(UPDATE_REQUEST).is_some() {
            fs::write(COMMITTED_BINDINGS, &generated).unwrap();
        }
        let committed = fs::read_to_string(COMMITTED_BINDINGS).unwrap_or_default();

        assert!(
            committed == generated,
            "the TypeScript bindings are out of date; run `cargo xtask bindings`"
        );
    }
}
