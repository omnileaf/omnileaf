use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
};

const PLUGIN_NAME: &str = "report-downloads";
const ANDROID_PACKAGE: &str = "app.omnileaf";
const ANDROID_PLUGIN_CLASS: &str = "ReportDownloadsPlugin";
const SAVE_TO_DOWNLOADS: &str = "saveToDownloads";
const CAPTURE_REPORT_FRAME: &str = "captureReportFrame";
const DISCARD_REPORT_FRAME: &str = "discardReportFrame";
const SHOW_DOWNLOADS: &str = "showDownloads";

struct ReportDownloadsPlugin<R: Runtime>(PluginHandle<R>);

#[derive(Debug, thiserror::Error)]
pub(crate) enum ReportDownloadsError {
    #[error("the report downloads plugin is not registered")]
    NotRegistered,
    #[error("ask Android to save the report to Downloads")]
    Save(#[source] PluginInvokeError),
    #[error("ask Android to capture the masked report")]
    Capture(#[source] PluginInvokeError),
    #[error("ask Android to discard the report screenshot")]
    Discard(#[source] PluginInvokeError),
    #[error("ask Android to show Downloads")]
    Show(#[source] PluginInvokeError),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveRequest<'a> {
    name: &'a str,
    text: &'a str,
    report: &'a str,
    screenshot_id: Option<&'a str>,
}

#[derive(Serialize)]
struct CaptureRequest<'a> {
    id: &'a str,
    report: &'a str,
}

#[derive(Serialize)]
struct DiscardRequest<'a> {
    id: &'a str,
}

#[derive(Deserialize)]
struct Captured {
    png: String,
}

#[derive(Deserialize)]
struct Saved {
    name: String,
}

pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(PLUGIN_NAME)
        .setup(|app, api| {
            let handle = api.register_android_plugin(ANDROID_PACKAGE, ANDROID_PLUGIN_CLASS)?;
            app.manage(ReportDownloadsPlugin(handle));
            Ok(())
        })
        .build()
}

/// Android keeps the name it gave the file, which differs from `name` when Downloads already held one.
pub(crate) fn save<R: Runtime>(
    app: &AppHandle<R>,
    name: &str,
    text: &str,
    report: &str,
    screenshot_id: Option<&str>,
) -> Result<String, ReportDownloadsError> {
    let plugin = app
        .try_state::<ReportDownloadsPlugin<R>>()
        .ok_or(ReportDownloadsError::NotRegistered)?;
    let saved: Saved = plugin
        .0
        .run_mobile_plugin(
            SAVE_TO_DOWNLOADS,
            SaveRequest {
                name,
                text,
                report,
                screenshot_id,
            },
        )
        .map_err(ReportDownloadsError::Save)?;
    Ok(saved.name)
}

pub(crate) async fn capture<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    report: &str,
) -> Result<String, ReportDownloadsError> {
    let plugin = app
        .try_state::<ReportDownloadsPlugin<R>>()
        .ok_or(ReportDownloadsError::NotRegistered)?;
    let captured: Captured = plugin
        .0
        .run_mobile_plugin_async(CAPTURE_REPORT_FRAME, CaptureRequest { id, report })
        .await
        .map_err(ReportDownloadsError::Capture)?;
    Ok(captured.png)
}

pub(crate) async fn discard<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
) -> Result<(), ReportDownloadsError> {
    let plugin = app
        .try_state::<ReportDownloadsPlugin<R>>()
        .ok_or(ReportDownloadsError::NotRegistered)?;
    plugin
        .0
        .run_mobile_plugin_async(DISCARD_REPORT_FRAME, DiscardRequest { id })
        .await
        .map_err(ReportDownloadsError::Discard)
}

pub(crate) fn show<R: Runtime>(app: &AppHandle<R>) -> Result<(), ReportDownloadsError> {
    let plugin = app
        .try_state::<ReportDownloadsPlugin<R>>()
        .ok_or(ReportDownloadsError::NotRegistered)?;
    plugin
        .0
        .run_mobile_plugin(SHOW_DOWNLOADS, ())
        .map_err(ReportDownloadsError::Show)
}
