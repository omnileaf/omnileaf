#[cfg(target_os = "android")]
pub(crate) use android::{plugin, watch};
use serde::Serialize;

#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android registers a plugin for each setting")
)]
pub(crate) trait AndroidSetting: 'static {
    type Value: Serialize + Clone + Send + Sync + 'static;
    const PLUGIN_NAME: &'static str;
    const ANDROID_PLUGIN_CLASS: &'static str;
    const NAME: &'static str;
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "only Android waits for its settings to be watched"
)]
pub(crate) async fn watch<Setting: AndroidSetting>(
    _app: &tauri::AppHandle,
    _on_change: tauri::ipc::Channel<Setting::Value>,
) -> Result<(), crate::ipc_error::IpcError> {
    Ok(())
}

#[cfg(target_os = "android")]
mod android {
    use std::marker::PhantomData;

    use serde::Serialize;
    use tauri::{
        AppHandle, Manager, Wry,
        ipc::Channel,
        plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
    };

    use super::AndroidSetting;
    use crate::ipc_error::IpcError;

    const ANDROID_PACKAGE: &str = "app.omnileaf";
    const WATCH: &str = "watch";

    struct Registered<Setting>(PluginHandle<Wry>, PhantomData<fn() -> Setting>);

    #[derive(Debug, thiserror::Error)]
    enum WatchError {
        #[error("the plugin that watches Android's {0} is not registered")]
        NotRegistered(&'static str),
        #[error("watch Android's {setting}")]
        Plugin {
            setting: &'static str,
            #[source]
            source: PluginInvokeError,
        },
    }

    #[derive(Serialize)]
    struct Watching<Value: Serialize + Clone + Send + Sync + 'static> {
        channel: Channel<Value>,
    }

    pub(crate) fn plugin<Setting: AndroidSetting>() -> TauriPlugin<Wry> {
        Builder::new(Setting::PLUGIN_NAME)
            .setup(|app, api| {
                let handle =
                    api.register_android_plugin(ANDROID_PACKAGE, Setting::ANDROID_PLUGIN_CLASS)?;
                app.manage(Registered::<Setting>(handle, PhantomData));
                Ok(())
            })
            .build()
    }

    pub(crate) async fn watch<Setting: AndroidSetting>(
        app: &AppHandle,
        on_change: Channel<Setting::Value>,
    ) -> Result<(), IpcError> {
        ask_to_watch::<Setting>(app, on_change)
            .await
            .map_err(|error| IpcError::internal(&error))
    }

    async fn ask_to_watch<Setting: AndroidSetting>(
        app: &AppHandle,
        on_change: Channel<Setting::Value>,
    ) -> Result<(), WatchError> {
        app.try_state::<Registered<Setting>>()
            .ok_or(WatchError::NotRegistered(Setting::NAME))?
            .0
            .run_mobile_plugin_async::<()>(WATCH, Watching { channel: on_change })
            .await
            .map_err(|source| WatchError::Plugin {
                setting: Setting::NAME,
                source,
            })?;
        Ok(())
    }
}
