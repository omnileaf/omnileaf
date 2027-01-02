use tauri::{AppHandle, ipc::Channel};

use crate::ipc_error::IpcError;

#[cfg(not(target_os = "ios"))]
pub(crate) enum SystemBoldText {}

#[cfg(not(target_os = "ios"))]
impl crate::android_setting::AndroidSetting for SystemBoldText {
    type Value = bool;
    const PLUGIN_NAME: &'static str = "system-bold-text";
    const ANDROID_PLUGIN_CLASS: &'static str = "SystemBoldTextPlugin";
    const NAME: &'static str = "Bold text";
}

#[cfg(target_os = "ios")]
pub(crate) async fn watch(app: &AppHandle, on_change: Channel<bool>) -> Result<(), IpcError> {
    crate::ios_accessibility::follow_bold_text(app, on_change).await
}

#[cfg(not(target_os = "ios"))]
pub(crate) async fn watch(app: &AppHandle, on_change: Channel<bool>) -> Result<(), IpcError> {
    crate::android_setting::watch::<SystemBoldText>(app, on_change).await
}
