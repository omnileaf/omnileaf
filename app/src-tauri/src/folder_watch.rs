use std::sync::Arc;

use omnileaf_engine::{FolderWatchSwitch, Library, LibraryFolders};
use tauri::{AppHandle, Manager, async_runtime::JoinHandle};

pub(crate) struct FolderWatching {
    switch: Arc<FolderWatchSwitch>,
    _task: JoinHandle<()>,
}

impl FolderWatching {
    pub(crate) fn start(app: &AppHandle, folders: LibraryFolders) -> Self {
        let app = app.clone();
        let switch = Arc::new(FolderWatchSwitch::off());
        let watching = Arc::clone(&switch);
        Self {
            switch,
            _task: tauri::async_runtime::spawn(async move {
                let library = app.state::<Library>();
                library
                    .watch_folders(&folders, &watching)
                    .await
                    .rescan_on_change()
                    .await;
            }),
        }
    }

    pub(crate) fn turn(&self, is_on: bool) {
        self.switch.turn(is_on);
    }
}
