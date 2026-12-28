use serde::{Deserialize, Serialize};
use specta::Type;

#[cfg(target_os = "android")]
pub(crate) use android::{orient, plugin, supported};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ScreenOrientation {
    FollowDevice,
    /// Upright on phones and turning with the device on tablets, as the rest of the app is laid out.
    PortraitOnPhones,
    Portrait,
    Landscape,
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "only Android waits for its activity to turn the screen"
)]
pub(crate) async fn orient(
    _app: &tauri::AppHandle,
    orientation: ScreenOrientation,
) -> Result<(), crate::ipc_error::IpcError> {
    match orientation {
        ScreenOrientation::FollowDevice | ScreenOrientation::PortraitOnPhones => Ok(()),
        ScreenOrientation::Portrait | ScreenOrientation::Landscape => {
            Err(crate::ipc_error::IpcError::internal(&std::io::Error::new(
                std::io::ErrorKind::Unsupported,
                "screen orientation preferences are unavailable on this platform",
            )))
        }
    }
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "only Android queries its activity for orientation support"
)]
pub(crate) async fn supported(_app: &tauri::AppHandle) -> Result<bool, crate::ipc_error::IpcError> {
    Ok(false)
}

#[cfg(target_os = "android")]
mod android {
    use serde::{Deserialize, Serialize};
    use tauri::{
        AppHandle, Manager, Wry,
        plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
    };

    use super::ScreenOrientation;
    use crate::ipc_error::IpcError;

    const PLUGIN_NAME: &str = "screen-orientation";
    const ANDROID_PACKAGE: &str = "app.omnileaf";
    const ANDROID_PLUGIN_CLASS: &str = "ScreenOrientationPlugin";
    const TURN: &str = "turn";

    struct Screen(PluginHandle<Wry>);

    #[derive(Serialize)]
    struct Turning {
        orientation: ScreenOrientation,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Support {
        supports_manual_orientation: bool,
    }

    #[derive(Debug, thiserror::Error)]
    enum ScreenOrientationError {
        #[error("the screen orientation plugin is not registered")]
        NotRegistered,
        #[error("turn the screen")]
        Turn(#[source] PluginInvokeError),
        #[error("read screen orientation support")]
        Support(#[source] PluginInvokeError),
    }

    pub(crate) fn plugin() -> TauriPlugin<Wry> {
        Builder::new(PLUGIN_NAME)
            .setup(|app, api| {
                let handle = api.register_android_plugin(ANDROID_PACKAGE, ANDROID_PLUGIN_CLASS)?;
                app.manage(Screen(handle));
                Ok(())
            })
            .build()
    }

    pub(crate) async fn orient(
        app: &AppHandle,
        orientation: ScreenOrientation,
    ) -> Result<(), IpcError> {
        let screen = screen(app)?;
        screen
            .0
            .run_mobile_plugin_async(TURN, Turning { orientation })
            .await
            .map_err(|error| IpcError::internal(&ScreenOrientationError::Turn(error)))
    }

    pub(crate) async fn supported(app: &AppHandle) -> Result<bool, IpcError> {
        let support: Support = screen(app)?
            .0
            .run_mobile_plugin_async("supported", ())
            .await
            .map_err(|error| IpcError::internal(&ScreenOrientationError::Support(error)))?;
        Ok(support.supports_manual_orientation)
    }

    fn screen(app: &AppHandle) -> Result<tauri::State<'_, Screen>, IpcError> {
        app.try_state::<Screen>()
            .ok_or_else(|| IpcError::internal(&ScreenOrientationError::NotRegistered))
    }
}

#[cfg(test)]
mod tests {
    use super::ScreenOrientation;

    #[test]
    fn reader_and_app_policies_have_distinct_android_command_values() {
        for (orientation, value) in [
            (ScreenOrientation::FollowDevice, "followDevice"),
            (ScreenOrientation::PortraitOnPhones, "portraitOnPhones"),
            (ScreenOrientation::Portrait, "portrait"),
            (ScreenOrientation::Landscape, "landscape"),
        ] {
            assert_eq!(serde_json::to_value(orientation).unwrap(), value);
        }
    }
}
