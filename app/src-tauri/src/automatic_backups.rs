//! Automatic backups as the page reads and changes them, and on Android the triggers that ask the background job's runner to back up when one is due.

use std::{
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

#[cfg(target_os = "android")]
pub(crate) use android::{ask, back_up_if_due, opened, plugin};
use omnileaf_backup_job::{BackupSettingsChange, BackupStatus};
use omnileaf_engine::Library;
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Runtime};

use crate::ipc_error::IpcError;

#[cfg(not(target_os = "android"))]
pub(crate) const fn opened<R: Runtime>(_app: &AppHandle<R>) {}

/// The status as the page may show it, with no count while one could tell that hidden 18+ series are there.
pub(crate) async fn status(
    library: &Library,
    database_folder: PathBuf,
) -> Result<BackupStatus, IpcError> {
    let status = tauri::async_runtime::spawn_blocking(move || {
        BackupStatus::read(&database_folder, now_ms())
    })
    .await
    .map_err(|error| IpcError::internal(&error))?;
    Ok(if library.tells_counts().await? {
        status
    } else {
        status.without_counts()
    })
}

/// How asking for a folder for backups alone ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum BackupsFolderPick {
    Cancelled,
    /// Backups go there from now on, and one is already on its way.
    Chosen,
    /// Android lets the app only read the folder, so backups go where they went.
    ReadOnly,
}

static CHANGE_SETTINGS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Saves the choices, which a backup under way leaves for the next, and on Android schedules or cancels the job to match them.
pub(crate) async fn change<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: PathBuf,
    settings: BackupSettingsChange,
) -> Result<BackupStatus, IpcError> {
    let _change = CHANGE_SETTINGS.lock().await;
    let folder = database_folder.clone();
    tauri::async_runtime::spawn_blocking(move || settings.save(&folder))
        .await
        .map_err(|error| IpcError::internal(&error))?
        .map_err(|error| IpcError::internal(&error))?;
    #[cfg(target_os = "android")]
    android::sync_job(app).await;
    #[cfg(not(target_os = "android"))]
    let _ = app;
    status(library, database_folder).await
}

/// Forgets why backups could not go to the home folder once one is chosen, even the same one again, so the next backup tries it.
pub(crate) async fn home_folder_chosen(database_folder: PathBuf) {
    let forgotten = tauri::async_runtime::spawn_blocking(move || {
        omnileaf_backup_job::home_folder_chosen(&database_folder)
    })
    .await;
    if let Ok(Err(error)) = forgotten {
        tracing::warn!(error = %error, "forget the backup folder's problem after choosing a home folder");
    }
}

pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|since| i64::try_from(since.as_millis()).ok())
        .unwrap_or_default()
}

#[cfg(target_os = "android")]
mod android {
    use omnileaf_engine::describe_error;
    use serde::{Serialize, de::DeserializeOwned};
    use tauri::{
        AppHandle, Manager, RunEvent, Runtime, WindowEvent,
        plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
        webview::PageLoadEvent,
    };

    use crate::ipc_error::IpcError;

    const PLUGIN_NAME: &str = "automatic-backups";
    const ANDROID_PACKAGE: &str = "app.omnileaf";
    const ANDROID_PLUGIN_CLASS: &str = "BackupsPlugin";
    const SYNC_JOB: &str = "syncJob";
    const BACK_UP_IF_DUE: &str = "backUpIfDue";
    const MAIN_WINDOW: &str = "main";

    struct BackupsPlugin<R: Runtime>(PluginHandle<R>);

    #[derive(Debug, thiserror::Error)]
    enum BackupsPluginError {
        #[error("the automatic backups plugin is not registered")]
        NotRegistered,
        #[error("call the automatic backups plugin")]
        Call(#[from] PluginInvokeError),
    }

    pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
        Builder::new(PLUGIN_NAME)
            .setup(|app, api| {
                let handle = api.register_android_plugin(ANDROID_PACKAGE, ANDROID_PLUGIN_CLASS)?;
                app.manage(BackupsPlugin(handle));
                Ok(())
            })
            .on_page_load(|webview, payload| {
                if webview.label() == MAIN_WINDOW && payload.event() == PageLoadEvent::Started {
                    crate::library_backup::expire_choices(webview.app_handle());
                }
            })
            .on_event(|app, event| {
                if matches!(event, RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if label == MAIN_WINDOW)
                {
                    crate::library_backup::expire_choices(app);
                }
            })
            .build()
    }

    /// Asks the Android side one thing and reads its answer, telling the interface backups are unavailable when it can't be asked.
    pub(crate) async fn ask<R: Runtime, T: DeserializeOwned>(
        app: &AppHandle<R>,
        command: &str,
        args: impl Serialize,
    ) -> Result<T, IpcError> {
        let plugin = app.try_state::<BackupsPlugin<R>>().ok_or_else(|| {
            IpcError::backups_unavailable_after(&BackupsPluginError::NotRegistered)
        })?;
        plugin
            .0
            .run_mobile_plugin_async::<T>(command, args)
            .await
            .map_err(|error| IpcError::backups_unavailable_after(&BackupsPluginError::Call(error)))
    }

    /// Schedules the job again, since a force stop deletes it, and backs up when one is due, once the library is open and upgraded.
    pub(crate) fn opened<R: Runtime>(app: &AppHandle<R>) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            sync_job(&app).await;
            back_up_if_due(&app).await;
        });
    }

    pub(crate) async fn sync_job<R: Runtime>(app: &AppHandle<R>) {
        warn_unless_called(
            call(app, SYNC_JOB).await,
            "schedule the automatic backup job",
        );
    }

    /// Asks the runner to back up on its own thread when one is due, as the app is opened or put away.
    pub(crate) async fn back_up_if_due<R: Runtime>(app: &AppHandle<R>) {
        warn_unless_called(
            call(app, BACK_UP_IF_DUE).await,
            "ask for an automatic backup",
        );
    }

    async fn call<R: Runtime>(app: &AppHandle<R>, command: &str) -> Result<(), BackupsPluginError> {
        app.try_state::<BackupsPlugin<R>>()
            .ok_or(BackupsPluginError::NotRegistered)?
            .0
            .run_mobile_plugin_async::<()>(command, ())
            .await?;
        Ok(())
    }

    fn warn_unless_called(called: Result<(), BackupsPluginError>, what: &str) {
        if let Err(error) = called {
            tracing::warn!(error = %describe_error(&error), "{what}");
        }
    }
}
