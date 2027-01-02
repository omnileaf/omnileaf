use std::{future::pending, io};

use omnileaf_folder_access::{DocumentUri, FolderAccess};
use omnileaf_formats::StoredFile;
use serde::Deserialize;
use tauri::{
    AppHandle, Manager, Runtime, Window, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

use super::Answer;
use crate::{
    document_handover::HandedDocumentCopies, ipc_error::IpcError, system_pickers::PICKERS,
};

struct CoverPicturePlugin<R: Runtime>(PluginHandle<R>);

pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("cover-picture")
        .setup(|app, api| {
            app.manage(CoverPicturePlugin(
                api.register_android_plugin("app.omnileaf", "CoverPicturePlugin")?,
            ));
            Ok(())
        })
        .build()
}

/// The address of the picture picked, absent when none was.
#[derive(Deserialize)]
struct Picked {
    uri: Option<String>,
}

pub(super) async fn pick(window: &Window<Wry>) -> Result<Answer<StoredFile>, IpcError> {
    let app = window.app_handle();
    let plugin = app.state::<CoverPicturePlugin<Wry>>();
    let asking = plugin
        .0
        .run_mobile_plugin_async::<Picked>("pickCoverPicture", ());
    let picked = PICKERS
        .ask(asking, pending())
        .await
        .map_err(|error| IpcError::internal(&error))?;
    let Some(uri) = picked.uri else {
        return Ok(Answer::Cancelled);
    };
    let opened = opened(app, uri).await?;
    Ok(opened.map_or_else(
        |error| {
            tracing::warn!(kind = %error.kind(), "open a picture picked for a cover");
            Answer::CannotBeOpened
        },
        Answer::Opened,
    ))
}

/// The picture as an open file, which no name leads to, since its provider may only stream it.
async fn opened(app: &AppHandle<Wry>, uri: String) -> Result<io::Result<StoredFile>, IpcError> {
    let access = app.state::<FolderAccess<Wry>>().inner().clone();
    let copies = app
        .try_state::<HandedDocumentCopies>()
        .ok_or_else(|| IpcError::internal(&io::Error::from(io::ErrorKind::NotFound)))?
        .of_pictures();
    tauri::async_runtime::spawn_blocking(move || {
        let document = access.open_handed_document(&DocumentUri::parse(uri)?, copies)?;
        let (storage, path) = document.into_storage();
        storage.open(&path)
    })
    .await
    .map_err(|error| IpcError::internal(&error))
}
