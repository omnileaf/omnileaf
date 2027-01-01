use tauri::{AppHandle, ipc::Channel};

use crate::ipc_error::IpcError;

#[cfg(target_os = "ios")]
pub(crate) async fn watch(app: &AppHandle, on_change: Channel<bool>) -> Result<(), IpcError> {
    crate::ios_accessibility::follow_reduced_transparency(app, on_change).await
}

#[cfg(not(target_os = "ios"))]
#[expect(
    clippy::unused_async,
    reason = "only iOS waits for its settings to be followed"
)]
pub(crate) async fn watch(_app: &AppHandle, _on_change: Channel<bool>) -> Result<(), IpcError> {
    Ok(())
}
