//! Whether the system lets the app show notifications, which every feature that shows some asks for once and together.

#[cfg(target_os = "android")]
use android::{ask, read};
#[cfg(target_os = "android")]
pub(crate) use android::{plugin, remember_backup_words};
#[cfg(not(target_os = "android"))]
use elsewhere::{ask, read};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;

use crate::ipc_error::IpcError;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum NotificationAccess {
    Allowed,
    NotAsked,
    NotAllowed,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android's side answers how it stands")
)]
#[derive(Debug, Deserialize)]
struct Standing {
    access: NotificationAccess,
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn notification_access(app: AppHandle) -> Result<NotificationAccess, IpcError> {
    read(&app).await
}

/// Opens the system's own prompt where it has not been answered, and says how that left things.
#[tauri::command]
#[specta::specta]
pub(crate) async fn ask_for_notifications(app: AppHandle) -> Result<NotificationAccess, IpcError> {
    ask(&app).await
}

#[cfg(not(target_os = "android"))]
mod elsewhere {
    use tauri::{AppHandle, Runtime};

    use super::NotificationAccess;
    use crate::ipc_error::IpcError;

    pub(crate) async fn read<R: Runtime>(
        _app: &AppHandle<R>,
    ) -> Result<NotificationAccess, IpcError> {
        Ok(NotificationAccess::NotAsked)
    }

    pub(crate) async fn ask<R: Runtime>(
        _app: &AppHandle<R>,
    ) -> Result<NotificationAccess, IpcError> {
        Ok(NotificationAccess::NotAsked)
    }
}

#[cfg(target_os = "android")]
mod android {
    use std::time::Duration;

    use serde::{Serialize, de::DeserializeOwned};
    use tauri::{
        AppHandle, Manager, Wry,
        plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
    };

    use super::{NotificationAccess, Standing};
    use crate::ipc_error::IpcError;

    const PLUGIN_NAME: &str = "notifications";
    const ANDROID_PACKAGE: &str = "app.omnileaf";
    const ANDROID_PLUGIN_CLASS: &str = "NotificationsPlugin";
    const ACCESS: &str = "access";
    const ASK: &str = "ask";
    const REMEMBER_BACKUP_WORDS: &str = "rememberBackupWords";
    const ANSWER_TIMEOUT: Duration = Duration::from_secs(2);

    struct NotificationsPlugin(PluginHandle<Wry>);

    #[derive(Debug, thiserror::Error)]
    enum NotificationsError {
        #[error("the notifications plugin is not registered")]
        NotRegistered,
        #[error("ask Android about notifications")]
        Plugin(#[from] PluginInvokeError),
        #[error("Android took too long to answer about notifications")]
        TimedOut,
    }

    pub(crate) fn plugin() -> TauriPlugin<Wry> {
        Builder::new(PLUGIN_NAME)
            .setup(|app, api| {
                let handle = api.register_android_plugin(ANDROID_PACKAGE, ANDROID_PLUGIN_CLASS)?;
                app.manage(NotificationsPlugin(handle));
                Ok(())
            })
            .build()
    }

    pub(super) async fn read(app: &AppHandle) -> Result<NotificationAccess, IpcError> {
        answered_soon::<Standing>(call(app, ACCESS, ()))
            .await
            .map(|standing| standing.access)
    }

    /// Waits for as long as the person takes to answer.
    pub(super) async fn ask(app: &AppHandle) -> Result<NotificationAccess, IpcError> {
        call::<Standing>(app, ASK, ())
            .await
            .map(|standing| standing.access)
            .map_err(|error| IpcError::internal(&error))
    }

    pub(crate) async fn remember_backup_words(
        app: &AppHandle,
        words: impl Serialize,
    ) -> Result<(), IpcError> {
        call(app, REMEMBER_BACKUP_WORDS, words)
            .await
            .map_err(|error| IpcError::internal(&error))
    }

    async fn answered_soon<Answer>(
        answering: impl Future<Output = Result<Answer, NotificationsError>>,
    ) -> Result<Answer, IpcError> {
        tokio::time::timeout(ANSWER_TIMEOUT, answering)
            .await
            .unwrap_or(Err(NotificationsError::TimedOut))
            .map_err(|error| IpcError::internal(&error))
    }

    async fn call<Answer: DeserializeOwned>(
        app: &AppHandle,
        command: &str,
        sent: impl Serialize,
    ) -> Result<Answer, NotificationsError> {
        let plugin = app
            .try_state::<NotificationsPlugin>()
            .ok_or(NotificationsError::NotRegistered)?;
        Ok(plugin.0.run_mobile_plugin_async(command, sent).await?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_way_android_says_notifications_stand() {
        let standings = ["allowed", "notAsked", "notAllowed"]
            .map(|access| serde_json::json!({ "access": access }))
            .map(|sent| serde_json::from_value::<Standing>(sent).unwrap().access);

        assert_eq!(
            standings,
            [
                NotificationAccess::Allowed,
                NotificationAccess::NotAsked,
                NotificationAccess::NotAllowed
            ]
        );
    }
}
