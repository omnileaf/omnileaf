use omnileaf_system_bars::SystemBars;
use tauri::{AppHandle, Manager, State, Wry, ipc::Channel, plugin::mobile::PluginInvokeError};

use crate::ipc_error::IpcError;

#[derive(Debug, thiserror::Error)]
enum FollowError {
    #[error("the plugin that follows iOS's accessibility settings is not registered")]
    NotRegistered,
    #[error("follow iOS's {setting}")]
    Plugin {
        setting: &'static str,
        #[source]
        source: PluginInvokeError,
    },
}

pub(crate) async fn follow_bold_text(
    app: &AppHandle,
    on_change: Channel<bool>,
) -> Result<(), IpcError> {
    let followed = plugin(app)?.follow_bold_text(on_change).await;
    answered("Bold Text", followed)
}

pub(crate) async fn follow_reduced_transparency(
    app: &AppHandle,
    on_change: Channel<bool>,
) -> Result<(), IpcError> {
    let followed = plugin(app)?.follow_reduced_transparency(on_change).await;
    answered("Reduce Transparency", followed)
}

fn plugin(app: &AppHandle) -> Result<State<'_, SystemBars<Wry>>, IpcError> {
    app.try_state()
        .ok_or_else(|| IpcError::internal(&FollowError::NotRegistered))
}

fn answered(
    setting: &'static str,
    followed: Result<(), PluginInvokeError>,
) -> Result<(), IpcError> {
    followed.map_err(|source| IpcError::internal(&FollowError::Plugin { setting, source }))
}
