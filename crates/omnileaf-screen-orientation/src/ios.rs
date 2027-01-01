use serde::{Deserialize, Serialize};
use tauri::{
    Manager, Runtime,
    plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
};

use crate::ScreenOrientation;

tauri::ios_plugin_binding!(init_plugin_screen_orientation);

const PLUGIN_NAME: &str = "screen-orientation";

pub struct Screen<R: Runtime>(PluginHandle<R>);

#[derive(Serialize)]
struct Turning {
    orientation: ScreenOrientation,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Support {
    supports_manual_orientation: bool,
}

#[must_use]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(PLUGIN_NAME)
        .setup(|app, api| {
            app.manage(Screen(
                api.register_ios_plugin(init_plugin_screen_orientation)?,
            ));
            Ok(())
        })
        .build()
}

impl<R: Runtime> Screen<R> {
    pub async fn turn(&self, orientation: ScreenOrientation) -> Result<(), PluginInvokeError> {
        self.0
            .run_mobile_plugin_async("turn", Turning { orientation })
            .await
    }

    pub async fn supports_manual_orientation(&self) -> Result<bool, PluginInvokeError> {
        let support: Support = self.0.run_mobile_plugin_async("supported", ()).await?;
        Ok(support.supports_manual_orientation)
    }
}
