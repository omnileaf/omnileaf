use std::sync::{Mutex, PoisonError};
#[cfg(not(target_os = "android"))]
use std::{io, path::PathBuf};

use omnileaf_engine::{
    Core, Library, LocalDay, LogStandIns, ProblemReport, ProblemReportPreview, RecentLog,
    ReportCode, SavedPlace, SavedProblemReport,
};
use omnileaf_relay_proto::StatusKey;
use tauri::{AppHandle, Manager};

use crate::{ipc_error::IpcError, version_details};

#[derive(Debug, Default)]
pub(crate) struct ShownProblemReport {
    shown: Mutex<Option<ProblemReport>>,
    #[cfg(not(target_os = "android"))]
    saved: Mutex<Option<PathBuf>>,
    status_key: Mutex<Option<KeyedCode>>,
}

#[derive(Debug)]
struct KeyedCode {
    code: ReportCode,
    key: StatusKey,
}

impl ShownProblemReport {
    pub(crate) fn show(&self, report: ProblemReport) -> ProblemReportPreview {
        let preview = report.preview();
        *self.shown.lock().unwrap_or_else(PoisonError::into_inner) = Some(report);
        preview
    }

    /// The report already on screen, so returning to it keeps its code and log instead of gathering a new one.
    pub(crate) fn shown_preview(&self) -> Option<ProblemReportPreview> {
        self.shown().map(|report| report.preview())
    }

    fn shown(&self) -> Option<ProblemReport> {
        self.shown
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    #[cfg(not(target_os = "android"))]
    fn last_saved(&self) -> Result<PathBuf, IpcError> {
        self.saved
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
            .ok_or_else(|| {
                IpcError::file_manager_unavailable(&io::Error::new(
                    io::ErrorKind::NotFound,
                    "no problem report has been saved",
                ))
            })
    }

    pub(crate) fn status_key_for(&self, code: &ReportCode) -> Result<StatusKey, IpcError> {
        let mut held = self
            .status_key
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(keyed) = held.as_ref().filter(|keyed| keyed.code == *code) {
            return Ok(keyed.key.clone());
        }
        let mut key = [0; 32];
        getrandom::fill(&mut key).map_err(|error| IpcError::internal(&error))?;
        let key = StatusKey::from_bytes(key);
        *held = Some(KeyedCode {
            code: code.clone(),
            key: key.clone(),
        });
        Ok(key)
    }

    #[cfg(not(target_os = "android"))]
    fn remember_saved(&self, path: PathBuf) {
        *self.saved.lock().unwrap_or_else(PoisonError::into_inner) = Some(path);
    }
}

pub(crate) async fn gather(app: &AppHandle) -> Result<ProblemReport, IpcError> {
    let stand_ins = match app.try_state::<Library>() {
        Some(library) => library.log_stand_ins().await?,
        None => LogStandIns::default(),
    };
    let app_info = app.state::<Core>().app_info().clone();
    let details = tauri::async_runtime::spawn_blocking(move || version_details::current(app_info))
        .await
        .map_err(|error| IpcError::internal(&error))?;
    let log = stand_ins.clean_log(&app.state::<RecentLog>().lines());
    Ok(ProblemReport::new(random_code()?, details, log))
}

pub(crate) async fn shown_or_gathered(app: &AppHandle) -> Result<ProblemReport, IpcError> {
    match app.state::<ShownProblemReport>().shown() {
        Some(report) => Ok(report),
        None => gather(app).await,
    }
}

#[cfg(not(target_os = "android"))]
pub(crate) fn save(
    app: &AppHandle,
    report: &ProblemReport,
    today: LocalDay,
    screenshot_id: Option<&str>,
) -> Result<SavedProblemReport, IpcError> {
    if screenshot_id.is_some() {
        return Err(screenshot_unavailable());
    }
    let (folder, place) = report_folder(app).map_err(|error| IpcError::report_not_saved(&error))?;
    let path = report
        .save_in(&folder, today)
        .map_err(|error| IpcError::report_not_saved(&error))?;
    let file = file_name_of(&path);
    app.state::<ShownProblemReport>().remember_saved(path);
    Ok(SavedProblemReport { place, file })
}

#[cfg(target_os = "android")]
pub(crate) fn save(
    app: &AppHandle,
    report: &ProblemReport,
    today: LocalDay,
    screenshot_id: Option<&str>,
) -> Result<SavedProblemReport, IpcError> {
    const DOWNLOADS: &str = "Downloads";
    let file = crate::report_downloads::save(
        app,
        &report.file_name_on(today),
        &report.to_string(),
        &report.code().to_string(),
        screenshot_id,
    )
    .map_err(|error| IpcError::report_not_saved(&error))?;
    Ok(SavedProblemReport {
        place: SavedPlace::Folder {
            folder: DOWNLOADS.to_owned(),
        },
        file,
    })
}

#[cfg(not(target_os = "android"))]
pub(crate) fn show_saved(app: &AppHandle) -> Result<(), IpcError> {
    use tauri_plugin_opener::OpenerExt;

    let saved = app.state::<ShownProblemReport>().last_saved()?;
    app.opener()
        .reveal_item_in_dir(saved)
        .map_err(|error| IpcError::file_manager_unavailable(&error))
}

/// Android has no reveal for a file in Downloads, so it opens the Downloads view that lists it.
#[cfg(target_os = "android")]
pub(crate) fn show_saved(app: &AppHandle) -> Result<(), IpcError> {
    crate::report_downloads::show(app).map_err(|error| IpcError::file_manager_unavailable(&error))
}

#[cfg(not(target_os = "android"))]
fn file_name_of(path: &std::path::Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(desktop)]
fn report_folder(app: &AppHandle) -> io::Result<(PathBuf, SavedPlace)> {
    let folder = app.path().download_dir().map_err(io::Error::other)?;
    let home = app.path().home_dir().ok();
    let shown =
        omnileaf_engine::folder_shown(&folder, home.as_deref(), omnileaf_engine::Platform::CURRENT);
    Ok((folder, SavedPlace::Folder { folder: shown }))
}

/// The Files app shows the app's documents folder as On My iPhone › Omnileaf.
#[cfg(target_os = "ios")]
fn report_folder(app: &AppHandle) -> io::Result<(PathBuf, SavedPlace)> {
    const REPORTS_FOLDER: &str = "Reports";
    let folder = app
        .path()
        .document_dir()
        .map_err(io::Error::other)?
        .join(REPORTS_FOLDER);
    std::fs::create_dir_all(&folder)?;
    Ok((folder, SavedPlace::AppFiles))
}

pub(crate) fn screenshot_unavailable() -> IpcError {
    IpcError::internal(&std::io::Error::other("report screenshot is unavailable"))
}

fn random_code() -> Result<ReportCode, IpcError> {
    let mut random = [0; 5];
    getrandom::fill(&mut random).map_err(|error| IpcError::internal(&error))?;
    Ok(ReportCode::from_random(random))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(code: [u8; 5]) -> ProblemReport {
        ProblemReport::new(
            ReportCode::from_random(code),
            crate::version_details::current(omnileaf_engine::AppInfo {
                version: env!("CARGO_PKG_VERSION").to_owned(),
                platform: omnileaf_engine::Platform::Android,
                source_code: "repo.example.org/omnileaf".to_owned(),
                is_development_build: true,
                window_backdrop: omnileaf_engine::WindowBackdrop::None,
                checks_for_updates: false,
            }),
            LogStandIns::default().clean_log(&["INFO a line".to_owned()]),
        )
    }

    #[test]
    fn has_no_report_to_return_to_before_one_is_shown() {
        assert_eq!(ShownProblemReport::default().shown_preview(), None);
    }

    #[test]
    fn returns_to_the_report_last_shown_with_its_code() {
        let shown = ShownProblemReport::default();
        let first = shown.show(report([1, 2, 3, 4, 5]));

        assert_eq!(shown.shown_preview(), Some(first));
    }

    #[test]
    fn keeps_one_status_key_for_a_report_sent_again() {
        let shown = ShownProblemReport::default();
        let code = ReportCode::from_random([1, 2, 3, 4, 5]);

        let first = shown.status_key_for(&code).unwrap();
        let again = shown.status_key_for(&code).unwrap();

        assert_eq!(first, again);
    }

    #[test]
    fn gives_each_report_its_own_status_key() {
        let shown = ShownProblemReport::default();

        let first = shown
            .status_key_for(&ReportCode::from_random([1, 2, 3, 4, 5]))
            .unwrap();
        let second = shown
            .status_key_for(&ReportCode::from_random([5, 4, 3, 2, 1]))
            .unwrap();

        assert_ne!(first, second);
    }
}
