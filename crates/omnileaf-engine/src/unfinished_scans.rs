use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::Arc,
    time::Duration,
};

use omnileaf_formats::Storage;
use omnileaf_sync_proto::BookId;
use tokio::{sync::watch, time::sleep};

use crate::{FolderId, ResultKept, library_removal::RemovedBooks, rescan::SeriesRenames};

const LOOK_AGAIN_AFTER: Duration = Duration::from_secs(1);

/// The folders whose scan stopped because others waited for the library while their app was silent, or because the app refused reads, until something reads them again.
pub(crate) struct UnfinishedScans(watch::Sender<BTreeMap<FolderId, UnfinishedScan>>);

/// What the scan did beside reading, which the one that finishes it does too.
#[derive(Clone)]
pub(crate) struct UnfinishedScan {
    pub(crate) removed_books: RemovedBooks,
    pub(crate) kept: ResultKept,
    pub(crate) series_renames: SeriesRenames,
    pub(crate) left: u32,
    /// How many repeats in a row, up to the scan that left it, read nothing.
    pub(crate) idle_repeats: u32,
    pub(crate) late: BTreeSet<PathBuf>,
    pub(crate) refused_by: Option<Arc<dyn Storage>>,
}

impl UnfinishedScan {
    fn is_ready(&self) -> bool {
        self.refused_by
            .as_ref()
            .is_none_or(|storage| !storage.refuses_reads())
    }

    /// An app may refuse reads for good, so a reader who asked for the result hears it without waiting for the repeat.
    fn leaves_result_to_repeat(&self) -> bool {
        self.refused_by.is_none() || self.kept == ResultKept::Never
    }
}

impl Default for UnfinishedScans {
    fn default() -> Self {
        Self(watch::Sender::new(BTreeMap::new()))
    }
}

impl UnfinishedScans {
    pub(crate) fn note(&self, id: FolderId, scan: UnfinishedScan) {
        self.0.send_modify(|scans| {
            scans.insert(id, scan);
        });
    }

    pub(crate) fn forget(&self, id: FolderId) {
        drop(self.take(id));
    }

    pub(crate) fn take(&self, id: FolderId) -> Option<UnfinishedScan> {
        let mut taken = None;
        self.0.send_if_modified(|scans| {
            taken = scans.remove(&id);
            taken.is_some()
        });
        taken
    }

    /// Keeps books removed from the library out of it when the scans are finished.
    pub(crate) fn leave_out(&self, removed: &[BookId]) {
        self.0.send_if_modified(|scans| {
            for scan in scans.values_mut() {
                scan.removed_books.leave_out(removed);
            }
            false
        });
    }

    /// Whether a scan of the folder stopped for others, so that its repeat waits for no answer of the app.
    pub(crate) fn gave_way(&self, id: FolderId) -> bool {
        let scans = self.0.borrow();
        scans.get(&id).is_some_and(|scan| scan.refused_by.is_none())
    }

    pub(crate) fn leaves_result_to_repeat(&self, id: FolderId) -> bool {
        let scans = self.0.borrow();
        scans
            .get(&id)
            .is_some_and(UnfinishedScan::leaves_result_to_repeat)
    }

    /// Waits for a scan whose app, if it refused to be read, no longer does.
    pub(crate) async fn wait_for_ready(&self) {
        let mut scans = self.0.subscribe();
        loop {
            let _ = scans.wait_for(|scans| !scans.is_empty()).await;
            if self.0.borrow().values().any(UnfinishedScan::is_ready) {
                return;
            }
            sleep(LOOK_AGAIN_AFTER).await;
        }
    }

    pub(crate) fn take_ready(&self) -> Option<(FolderId, UnfinishedScan)> {
        let mut ready = None;
        self.0.send_if_modified(|scans| {
            ready = scans.extract_if(.., |_, scan| scan.is_ready()).next();
            false
        });
        ready
    }
}
