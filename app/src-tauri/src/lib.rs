#[cfg(target_os = "android")]
mod android_folder_import;
mod android_setting;
mod app_lock;
mod app_updates;
mod automatic_backups;
mod back_navigation;
mod back_swipe;
mod commands;
#[cfg(test)]
mod content_policy;
mod cover_picture;
mod crash_reporting;
mod default_viewer;
mod document_handover;
#[cfg(all(desktop, feature = "e2e"))]
mod e2e;
mod file_trash;
#[cfg(any(target_os = "ios", test))]
mod files_app;
mod files_to_open;
#[cfg(target_os = "ios")]
mod folder_access;
#[cfg(any(target_os = "linux", test))]
mod folder_chooser;
mod folder_picker;
mod folder_share;
mod folder_storage;
#[cfg(desktop)]
mod folder_watch;
mod full_screen;
#[cfg(any(target_os = "android", test))]
mod grant_gate;
mod home_folder;
mod icon_actions;
#[cfg(target_os = "ios")]
mod ios_accessibility;
mod ipc_error;
mod library_backup;
mod library_events;
mod library_problem;
mod main_window;
mod notifications;
mod omni_protocol;
mod open_with;
mod own_places;
mod page_events;
mod panel_export;
mod power_mode;
mod problem_reporting;
mod put_away;
#[cfg(any(all(target_os = "android", not(debug_assertions)), test))]
mod release_log;
#[cfg(test)]
#[path = "../build/release_notes.rs"]
mod release_notes;
#[cfg(target_os = "android")]
mod report_downloads;
mod report_relay;
mod report_sending;
mod restored_route;
mod runtime_config;
mod scheduled_rescans;
mod screen_orientation;
mod screen_reader;
mod share_sign_in;
mod shown_folder;
mod storage;
mod system_app_language;
mod system_bars;
mod system_bold_text;
mod system_clock;
mod system_contrast;
mod system_font_scale;
#[cfg(any(target_os = "android", test))]
mod system_pickers;
mod system_reduced_motion;
mod system_reduced_transparency;
mod system_settings;
mod system_sign_in;
mod tls_provider;
mod touch_feedback;
mod tray;
#[cfg(target_os = "android")]
mod tree_storage;
mod update_notices;
mod version_details;
mod volume_keys;
mod wallpaper_colours;
mod whats_new;
mod window_backdrop;

use std::{error::Error, path::Path};

#[cfg(desktop)]
use omnileaf_engine::HomeFolderSetting;
use omnileaf_engine::{
    Core, HomeArrival, Library, LibraryFolders, RecentLog, ResourceRouter, SystemClock,
    WindowBackdrop, describe_error,
};
use tauri::{AppHandle, Manager};
use tracing_subscriber::{Layer, layer::SubscriberExt, util::SubscriberInitExt};

use crate::{
    library_events::LibraryChangesForwarding,
    library_problem::{LibraryAtLaunch, LibraryProblem, Opening},
    own_places::{cache_folder, data_folder, own_places},
    runtime_config::RuntimeConfig,
    scheduled_rescans::ScheduledRescans,
    storage::StoragePlaces,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
#[expect(
    clippy::expect_used,
    reason = "without its runtime the app has nothing to fall back to"
)]
pub fn run() {
    tls_provider::install_default();
    let recent_log = RecentLog::default();
    tracing_subscriber::registry()
        .with(console_log())
        .with(recent_log.clone())
        .init();
    let config = RuntimeConfig::from_environment();
    let window_backdrop = window_backdrop::of_this_system();
    let commands = commands::builder();
    #[cfg(not(all(windows, feature = "e2e")))]
    let invoke_handler = commands.invoke_handler();
    #[cfg(all(windows, feature = "e2e"))]
    let invoke_handler = e2e::with_test_hooks(commands.invoke_handler());
    let app = panel_export::manage(tauri::Builder::default());
    #[cfg(all(desktop, not(feature = "e2e")))]
    let app = app.plugin(files_to_open::single_instance());
    #[cfg(all(desktop, feature = "e2e"))]
    let app = if e2e::wants_single_instance() {
        app.plugin(files_to_open::single_instance())
    } else {
        app
    };
    let app = app
        .manage(recent_log)
        .manage(problem_reporting::ShownProblemReport::default())
        .manage(home_folder::ChosenHome::default())
        .manage(files_to_open::FilesToOpen::default())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .invoke_handler(invoke_handler)
        .register_asynchronous_uri_scheme_protocol(omni_protocol::SCHEME, omni_protocol::answer)
        .setup(move |app| {
            commands.mount_events(app);
            panel_export::expire_previews(app.handle().clone());
            app.manage(LibraryAtLaunch::from(open_or_say_why(
                app.handle(),
                &config?,
            )));
            let window_backdrop = main_window::open(app, window_backdrop)?;
            app.manage(core_of_this_build(window_backdrop));
            app.manage(whats_new::bundled_notes()?);
            crash_reporting::install(app.handle());
            report_relay::install(app.handle());
            files_to_open::request(app.handle(), std::env::args().skip(1));
            Ok(())
        });
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_dialog::init());
    let app = main_window::with_undo_lifetime(app);
    #[cfg(target_os = "macos")]
    let app = app
        .manage(full_screen::FullScreenWatch::default())
        .on_window_event(full_screen::keep_keys_on_leaving);
    #[cfg(target_os = "android")]
    let app = with_android_plugins(app);
    #[cfg(target_os = "ios")]
    let app = app
        .plugin(omnileaf_folder_access::init())
        .plugin(omnileaf_system_bars::init())
        .plugin(omnileaf_edge_swipe::init())
        .plugin(omnileaf_icon_actions::init())
        .plugin(omnileaf_screen_orientation::init());
    #[cfg(all(desktop, feature = "e2e"))]
    let app = app
        .manage(e2e::PickedFolder::from_environment())
        .manage(e2e::CrashReportFolder::from_environment())
        .plugin(e2e::hiding_driver_errors());
    #[cfg(feature = "e2e")]
    let app = app.plugin(tauri_plugin_wdio_webdriver::init());
    app.build(tauri::generate_context!())
        .expect("start the Tauri runtime")
        .run(|app, event| {
            put_away::save_when_put_away(app, &event);
            #[cfg(target_os = "macos")]
            files_to_open::request_when_opened(app, &event);
        });
}

#[cfg(target_os = "android")]
fn with_android_plugins(app: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let app = app
        .plugin(omnileaf_folder_access::init())
        .plugin(system_bars::plugin())
        .plugin(touch_feedback::android::plugin())
        .plugin(power_mode::plugin())
        .plugin(android_setting::plugin::<
            system_contrast::SystemContrastSetting,
        >())
        .plugin(system_app_language::plugin())
        .plugin(android_setting::plugin::<system_bold_text::SystemBoldText>())
        .plugin(android_setting::plugin::<system_font_scale::SystemFontScale>())
        .plugin(android_setting::plugin::<
            system_reduced_motion::SystemReducedMotion,
        >())
        .plugin(system_clock::plugin())
        .plugin(wallpaper_colours::plugin())
        .plugin(back_navigation::plugin())
        .plugin(screen_orientation::plugin())
        .plugin(app_lock::plugin())
        .plugin(system_settings::plugin())
        .plugin(report_downloads::plugin())
        .plugin(panel_export::plugin())
        .plugin(cover_picture::plugin())
        .plugin(icon_actions::plugin())
        .plugin(volume_keys::plugin())
        .plugin(open_with::plugin())
        .plugin(restored_route::plugin())
        .plugin(automatic_backups::plugin())
        .plugin(notifications::plugin())
        .manage(library_backup::chosen_backups())
        .manage(library_backup::transfers());
    if cfg!(feature = "update-check") {
        app.plugin(app_updates::plugin())
            .plugin(update_notices::plugin())
    } else {
        app
    }
}

/// Android sends a release build's standard output to logcat, which other apps and bug reports can read.
#[cfg(all(target_os = "android", not(debug_assertions)))]
fn console_log<S: tracing::Subscriber>() -> impl Layer<S> {
    release_log::ReleaseLog::new(std::io::stdout)
}

#[cfg(not(all(target_os = "android", not(debug_assertions))))]
fn console_log<S>() -> impl Layer<S>
where
    S: tracing::Subscriber + for<'span> tracing_subscriber::registry::LookupSpan<'span>,
{
    tracing_subscriber::fmt::layer().with_filter(tracing_subscriber::filter::LevelFilter::INFO)
}

fn open_or_say_why(app: &AppHandle, config: &RuntimeConfig) -> Opening {
    let data_dir = config.data_dir.as_deref();
    match library_folders(app, data_dir) {
        Ok((folders, home_arrival)) => Opening {
            problem: open_library(app, &folders, data_dir)
                .err()
                .map(|error| logged_problem(error.as_ref())),
            home_arrival,
        },
        Err(error) => Opening::failed(logged_problem(error.as_ref())),
    }
}

fn logged_problem(error: &(dyn Error + 'static)) -> LibraryProblem {
    tracing::error!(error = %describe_error(error), "open the library");
    LibraryProblem::of(error)
}

/// Tries again what an earlier screen was told had failed, since Android keeps the app running once its screen closes.
pub(crate) async fn open_again(app: AppHandle) -> Opening {
    let opening =
        tauri::async_runtime::spawn_blocking(move || match RuntimeConfig::from_environment() {
            Ok(config) => open_or_say_why(&app, &config),
            Err(error) => Opening::failed(LibraryProblem::of(&error)),
        });
    opening.await.unwrap_or_else(|error| {
        tracing::error!(error = %describe_error(&error), "open the library again");
        Opening::failed(LibraryProblem::CouldNotOpen)
    })
}

/// Gives a later screen its covers and pages when only they failed at launch.
pub(crate) async fn open_missing_covers(app: AppHandle) {
    let opening = async || {
        let covers_app = app.clone();
        let opening = tauri::async_runtime::spawn_blocking(move || {
            if let Ok(config) = RuntimeConfig::from_environment() {
                open_covers_and_pages(&covers_app, config.data_dir.as_deref());
            }
        });
        if let Err(error) = opening.await {
            tracing::error!(error = %describe_error(&error), "start the covers and pages again");
        }
    };
    app.state::<LibraryAtLaunch>()
        .open_missing_covers(|| app.try_state::<ResourceRouter>().is_some(), opening)
        .await;
}

fn open_library(
    app: &AppHandle,
    folders: &LibraryFolders,
    data_dir: Option<&Path>,
) -> Result<(), Box<dyn Error>> {
    app.manage(StoragePlaces::new(folders.database.clone()));
    let library = tauri::async_runtime::block_on(Library::open(folders.clone(), SystemClock))?;
    #[cfg(target_os = "android")]
    let library = tree_storage::read_trees(app, library, data_dir);
    let works = library_backup::work::BackupWorks::default();
    app.manage(LibraryChangesForwarding::start(
        app.clone(),
        &library,
        &works,
    ));
    #[cfg(target_os = "android")]
    tauri::async_runtime::block_on(library_backup::settle_untold(app, &library, &works));
    app.manage(works);
    app.manage(library);
    panel_export::watch_left_over_shares(app.clone());
    automatic_backups::opened(app);
    #[cfg(target_os = "android")]
    app.manage(android_folder_import::AndroidFolderImports::default());
    #[cfg(target_os = "android")]
    android_folder_import::release_unused_at_launch(app.clone());
    app.manage(ScheduledRescans::start(app.clone()));
    #[cfg(desktop)]
    app.manage(folder_watch::FolderWatching::start(app, folders.clone()));
    #[cfg(target_os = "ios")]
    folder_access::reopen_picked_folders_in_background(app.clone());
    #[cfg(target_os = "macos")]
    folder_share::remember_shares_in_background(app.clone());
    open_covers_and_pages(app, data_dir);
    Ok(())
}

#[cfg(desktop)]
fn library_folders(
    app: &AppHandle,
    data_dir: Option<&Path>,
) -> Result<(LibraryFolders, Option<HomeArrival>), Box<dyn Error>> {
    let setting = HomeFolderSetting::in_folder(data_folder(app, data_dir)?);
    app.manage(setting.clone());
    let launch = tauri::async_runtime::block_on(setting.home_at_launch())?;
    let own = own_places(app, data_dir, &launch.home)?;
    let folders = LibraryFolders::from(launch.home).with_own(own);
    Ok((folders, launch.arrival))
}

/// On iOS the Files app shows the documents folder as On My iPhone › Omnileaf, so the database stays out of it.
#[cfg(mobile)]
fn library_folders(
    app: &AppHandle,
    data_dir: Option<&Path>,
) -> Result<(LibraryFolders, Option<HomeArrival>), Box<dyn Error>> {
    let database = data_folder(app, data_dir)?;
    #[cfg(target_os = "ios")]
    let home = match data_dir {
        Some(data_dir) => data_dir.to_path_buf(),
        None => own_places::documents_folder(app)?,
    };
    #[cfg(target_os = "android")]
    let home = database.clone();
    let own = own_places(app, data_dir, &home)?;
    Ok((
        LibraryFolders {
            database,
            home,
            own,
        },
        None,
    ))
}

fn open_covers_and_pages(app: &AppHandle, data_dir: Option<&Path>) {
    match open_resources(app, data_dir) {
        Ok(covers) => {
            app.manage(covers);
        }
        Err(error) => {
            tracing::error!(error = %describe_error(error.as_ref()), "start the covers and pages, which won't show");
        }
    }
}

fn open_resources(
    app: &AppHandle,
    data_dir: Option<&Path>,
) -> Result<ResourceRouter, Box<dyn Error>> {
    Ok(ResourceRouter::open(&cache_folder(app, data_dir)?)?)
}

fn core_of_this_build(window_backdrop: WindowBackdrop) -> Core {
    let core = Core::new().with_window_backdrop(window_backdrop);
    if cfg!(feature = "update-check") {
        core.with_update_check()
    } else {
        core
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_engine::WindowBackdrop;

    use super::core_of_this_build;

    #[test]
    fn checks_for_updates_only_in_a_build_with_the_update_check() {
        let core = core_of_this_build(WindowBackdrop::None);

        let checks_for_updates = core.app_info().checks_for_updates;

        assert_eq!(checks_for_updates, cfg!(feature = "update-check"));
    }

    #[test]
    fn keeps_the_window_backdrop_it_was_given() {
        let core = core_of_this_build(WindowBackdrop::Mica);

        let window_backdrop = core.app_info().window_backdrop;

        assert_eq!(window_backdrop, WindowBackdrop::Mica);
    }
}
