use omnileaf_engine::{BookId, FolderScanState, FolderScans, Library, LibraryChanges, SeriesId};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, async_runtime::JoinHandle};
use tauri_specta::Event;
use tokio::sync::broadcast::{self, error::RecvError};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Type, Event)]
pub(crate) struct LibraryChanged;

#[derive(Clone, Debug, Serialize, Type, Event)]
#[serde(transparent)]
pub(crate) struct FolderScanChanged(FolderScanState);

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Type, Event)]
pub(crate) struct ReadingSaved {
    book: BookId,
    series: SeriesId,
}

pub(crate) struct LibraryChangesForwarding {
    _changes: JoinHandle<()>,
    _saves: JoinHandle<()>,
    _scans: JoinHandle<()>,
}

impl LibraryChangesForwarding {
    pub(crate) fn start(app: AppHandle, library: &Library) -> Self {
        let changes = library.changes();
        let saves = library.reading_saved();
        let scans = library.folder_scans().clone();
        Self {
            _changes: tauri::async_runtime::spawn(forward(app.clone(), changes)),
            _saves: tauri::async_runtime::spawn(forward_saves(app.clone(), saves)),
            _scans: tauri::async_runtime::spawn(forward_scans(app, scans)),
        }
    }
}

async fn forward(app: AppHandle, mut changes: LibraryChanges) {
    while changes.next().await.is_some() {
        if let Err(error) = LibraryChanged.emit(&app) {
            tracing::warn!(%error, "tell the interface the library changed");
        }
    }
}

async fn forward_saves(
    app: AppHandle,
    mut saves: broadcast::Receiver<omnileaf_engine::ReadingSaved>,
) {
    loop {
        let emitted = match saves.recv().await {
            Ok(omnileaf_engine::ReadingSaved { book, series }) => {
                ReadingSaved { book, series }.emit(&app)
            }
            Err(RecvError::Lagged(missed)) => {
                tracing::debug!(missed, "fell behind the pages reading saved");
                LibraryChanged.emit(&app)
            }
            Err(RecvError::Closed) => return,
        };
        if let Err(error) = emitted {
            tracing::warn!(%error, "tell the interface a page reading reached was saved");
        }
    }
}

async fn forward_scans(app: AppHandle, scans: FolderScans) {
    let mut told = scans.subscribe();
    loop {
        let states = match told.recv().await {
            Ok(state) => vec![state],
            Err(RecvError::Lagged(missed)) => {
                tracing::debug!(missed, "fell behind the folder scans");
                scans.current()
            }
            Err(RecvError::Closed) => return,
        };
        for state in states {
            if let Err(error) = FolderScanChanged(state).emit(&app) {
                tracing::warn!(%error, "tell the interface how a folder's scan is going");
            }
        }
    }
}
