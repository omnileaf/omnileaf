use std::collections::BTreeMap;

use tokio::sync::watch;

use crate::{FolderId, ResultKept, library_removal::RemovedBooks, rescan::SeriesRenames};

/// The folders whose scan stopped because others waited for the library while their app was silent, until something reads them again.
pub(crate) struct UnfinishedScans(watch::Sender<BTreeMap<FolderId, UnfinishedScan>>);

/// What the scan did beside reading, which the one that finishes it does too.
#[derive(Clone)]
pub(crate) struct UnfinishedScan {
    pub(crate) removed_books: RemovedBooks,
    pub(crate) kept: ResultKept,
    pub(crate) series_renames: SeriesRenames,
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
        self.0.send_if_modified(|scans| scans.remove(&id).is_some());
    }

    pub(crate) fn holds(&self, id: FolderId) -> bool {
        self.0.borrow().contains_key(&id)
    }

    pub(crate) async fn wait_for_one(&self) {
        let _ = self.0.subscribe().wait_for(|scans| !scans.is_empty()).await;
    }

    pub(crate) fn take_first(&self) -> Option<(FolderId, UnfinishedScan)> {
        let mut first = None;
        self.0.send_if_modified(|scans| {
            first = scans.pop_first();
            false
        });
        first
    }
}
