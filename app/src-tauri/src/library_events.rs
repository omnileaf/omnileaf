use omnileaf_engine::{
    BookId, Changed, FolderScanState, FolderScans, Library, LibraryChanges, SeriesId,
    changes_folder_count_visibility,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, async_runtime::JoinHandle};
use tauri_specta::Event;
use tokio::sync::{
    broadcast::{self, error::RecvError},
    watch,
};

use crate::{
    library_backup::work::{BackupWorkList, BackupWorks},
    page_events::PageEvents,
};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Type, Event)]
pub(crate) struct LibraryChanged;

#[derive(Clone, Serialize, Type, Event)]
pub(crate) struct FolderCountVisibilityChanged;

#[derive(Clone, Debug, Serialize, Type, Event)]
#[serde(transparent)]
pub(crate) struct FolderScanChanged(FolderScanState);

#[derive(Clone, Debug, Serialize, Type, Event)]
#[serde(transparent)]
pub(crate) struct FolderScansReplaced(Vec<FolderScanState>);

#[derive(Clone, Debug, Serialize, Type, Event)]
#[serde(transparent)]
pub(crate) struct BackupWorkChanged(BackupWorkList);

/// A folder was picked after the app had stopped waiting for one, so nothing came of it.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, Type, Event)]
pub(crate) struct FolderPickedTooLate;

#[cfg(target_os = "android")]
pub(crate) fn tell_folder_picked_too_late(app: &AppHandle) {
    if let Err(error) = FolderPickedTooLate.emit(app) {
        tracing::warn!(%error, "tell the interface a folder was picked too late");
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ScansTold {
    One(FolderScanState),
    All(Vec<FolderScanState>),
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Type, Event)]
pub(crate) struct ReadingSaved {
    book: BookId,
    series: SeriesId,
}

pub(crate) struct LibraryChangesForwarding {
    _changes: JoinHandle<()>,
    _saves: JoinHandle<()>,
    _scans: JoinHandle<()>,
    _scan_replacements: JoinHandle<()>,
    _count_visibility: JoinHandle<()>,
    _backup_work: JoinHandle<()>,
    #[cfg(target_os = "android")]
    _backup_notices: JoinHandle<()>,
}

impl LibraryChangesForwarding {
    pub(crate) fn start(app: AppHandle, library: &Library, works: &BackupWorks) -> Self {
        let changes = library.changes();
        let saves = library.reading_saved();
        let scans = library.folder_scans().clone();
        let visibility = library.subscribe();
        let profiles = library.subscribe_to_profile_changes();
        let page = PageEvents::to(app);
        Self {
            _changes: tauri::async_runtime::spawn(forward(page.clone(), changes)),
            _saves: tauri::async_runtime::spawn(forward_saves(page.clone(), saves)),
            _scans: tauri::async_runtime::spawn(forward_scans(page.clone(), scans.clone())),
            _scan_replacements: tauri::async_runtime::spawn(forward_scan_replacements(
                page.clone(),
                scans,
            )),
            _backup_work: tauri::async_runtime::spawn(forward_backup_work(
                page.clone(),
                works.subscribe(),
            )),
            #[cfg(target_os = "android")]
            _backup_notices: tauri::async_runtime::spawn(
                crate::library_backup::noticed::tell_android(works.subscribe()),
            ),
            _count_visibility: tauri::async_runtime::spawn(forward_count_visibility(
                page, visibility, profiles,
            )),
        }
    }
}

async fn forward_count_visibility(
    page: PageEvents,
    mut updates: broadcast::Receiver<Changed>,
    mut profiles: watch::Receiver<()>,
) {
    loop {
        let should_refresh = tokio::select! {
            received = updates.recv() => match received {
                Ok(change) => changes_folder_count_visibility(&change),
                Err(RecvError::Lagged(_)) => true,
                Err(RecvError::Closed) => return,
            },
            switched = profiles.changed() => {
                if switched.is_err() {
                    return;
                }
                true
            }
        };
        if should_refresh {
            log_untold_visibility(page.tell(FolderCountVisibilityChanged).await);
        }
    }
}

pub(crate) fn tell_folder_count_visibility(app: &AppHandle) {
    log_untold_visibility(FolderCountVisibilityChanged.emit(app));
}

fn log_untold_visibility(told: tauri::Result<()>) {
    if let Err(error) = told {
        tracing::warn!(%error, "tell the interface which folder books are visible");
    }
}

async fn forward(page: PageEvents, mut changes: LibraryChanges) {
    while changes.next().await.is_some() {
        if let Err(error) = page.tell(LibraryChanged).await {
            tracing::warn!(%error, "tell the interface the library changed");
        }
    }
}

async fn forward_saves(
    page: PageEvents,
    mut saves: broadcast::Receiver<omnileaf_engine::ReadingSaved>,
) {
    loop {
        let emitted = match saves.recv().await {
            Ok(omnileaf_engine::ReadingSaved { book, series }) => {
                page.tell(ReadingSaved { book, series }).await
            }
            Err(RecvError::Lagged(missed)) => {
                tracing::debug!(missed, "fell behind the pages reading saved");
                page.tell(LibraryChanged).await
            }
            Err(RecvError::Closed) => return,
        };
        if let Err(error) = emitted {
            tracing::warn!(%error, "tell the interface a page reading reached was saved");
        }
    }
}

async fn forward_backup_work(page: PageEvents, mut works: watch::Receiver<BackupWorkList>) {
    while works.changed().await.is_ok() {
        let list = works.borrow_and_update().clone();
        if let Err(error) = page.tell(BackupWorkChanged(list)).await {
            tracing::warn!(%error, "tell the interface how the backup work is going");
        }
    }
}

async fn forward_scans(page: PageEvents, scans: FolderScans) {
    let mut told = scans.subscribe();
    while let Some(next) = scans_told(told.recv().await, &scans) {
        let emitted = match next {
            ScansTold::One(state) => page.tell(FolderScanChanged(state)).await,
            ScansTold::All(states) => page.tell(FolderScansReplaced(states)).await,
        };
        if let Err(error) = emitted {
            tracing::warn!(%error, "tell the interface how the folders' scans are going");
        }
    }
}

async fn forward_scan_replacements(page: PageEvents, scans: FolderScans) {
    let mut replaced = scans.subscribe_replaced();
    while let Some(states) = scans_replaced(&replaced.recv().await, &scans) {
        if let Err(error) = page.tell(FolderScansReplaced(states)).await {
            tracing::warn!(%error, "tell the interface every folder scan again");
        }
    }
}

fn scans_replaced(
    received: &Result<(), RecvError>,
    scans: &FolderScans,
) -> Option<Vec<FolderScanState>> {
    match received {
        Ok(()) | Err(RecvError::Lagged(_)) => Some(scans.current()),
        Err(RecvError::Closed) => None,
    }
}

fn scans_told(
    received: Result<FolderScanState, RecvError>,
    scans: &FolderScans,
) -> Option<ScansTold> {
    match received {
        Ok(state) => Some(ScansTold::One(scans.state_told(state))),
        Err(RecvError::Lagged(missed)) => {
            tracing::debug!(missed, "fell behind the folder scans");
            Some(ScansTold::All(scans.current()))
        }
        Err(RecvError::Closed) => None,
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_engine::{FolderScans, Library, ScanStep, ScanTask};
    use omnileaf_testkit::{ScratchFolder, write_sample_library};
    use tokio::sync::broadcast::error::RecvError;

    use super::{ScansTold, scans_replaced, scans_told};

    #[tokio::test]
    async fn drops_the_count_from_an_event_queued_before_screenshot_mode() {
        let home = ScratchFolder::new("queued-scan-home");
        let books = ScratchFolder::new("queued-scan-books");
        write_sample_library(books.path()).unwrap();
        let library = Library::open(home.path().to_path_buf(), omnileaf_engine::SystemClock)
            .await
            .unwrap();
        let scans = library.folder_scans();
        let mut updates = scans.subscribe();
        library
            .add_folder(books.path().to_path_buf())
            .await
            .unwrap();
        library.set_screenshot_mode(true);
        let event = std::iter::from_fn(|| updates.try_recv().ok())
            .find(|event| {
                matches!(
                    event.task,
                    ScanTask::Adding {
                        step: ScanStep::Finished { .. },
                        ..
                    }
                )
            })
            .unwrap();

        let told = scans_told(Ok(event), scans);

        assert!(matches!(
            told,
            Some(ScansTold::One(state))
                if matches!(&state.task, ScanTask::Adding { step: ScanStep::Finished { result }, .. } if result.books.is_none())
        ));
    }

    #[test]
    fn tells_every_current_scan_at_once_after_falling_behind() {
        let scans = FolderScans::default();

        let told = scans_told(Err(RecvError::Lagged(3)), &scans);

        assert_eq!(told, Some(ScansTold::All(Vec::new())));
    }

    #[test]
    fn stops_once_the_scans_are_gone() {
        let scans = FolderScans::default();

        let told = scans_told(Err(RecvError::Closed), &scans);

        assert_eq!(told, None);
    }

    #[test]
    fn tells_every_current_scan_once_they_are_replaced_or_missed() {
        let scans = FolderScans::default();

        let told =
            [Ok(()), Err(RecvError::Lagged(1))].map(|received| scans_replaced(&received, &scans));

        assert_eq!(told, [Some(Vec::new()), Some(Vec::new())]);
    }

    #[test]
    fn stops_telling_replacements_once_the_scans_are_gone() {
        let scans = FolderScans::default();

        assert_eq!(scans_replaced(&Err(RecvError::Closed), &scans), None);
    }
}
