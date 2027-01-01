use std::fs::File;

use tauri::{Window, Wry};
use tauri_plugin_dialog::{DialogExt, FilePath};

use super::Answer;
use crate::ipc_error::IpcError;

const PICTURES: [&str; 4] = ["jpg", "jpeg", "png", "webp"];

pub(super) async fn pick(window: &Window<Wry>) -> Result<Answer<File>, IpcError> {
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || pick_blocking(&window))
        .await
        .map_err(|error| IpcError::internal(&error))?
}

fn pick_blocking(window: &Window<Wry>) -> Result<Answer<File>, IpcError> {
    #[cfg(target_os = "linux")]
    crate::folder_chooser::require_installed_folder_chooser()?;
    let picked = window
        .dialog()
        .file()
        .set_parent(window)
        .add_filter("JPEG, PNG, WebP", &PICTURES)
        .blocking_pick_file()
        .map(FilePath::into_path)
        .transpose()
        .map_err(|error| IpcError::internal(&error))?;
    let Some(path) = picked else {
        return Ok(Answer::Cancelled);
    };
    Ok(File::open(path).map_or_else(
        |error| {
            tracing::warn!(kind = %error.kind(), "open a file picked for a cover");
            Answer::CannotBeOpened
        },
        Answer::Opened,
    ))
}
