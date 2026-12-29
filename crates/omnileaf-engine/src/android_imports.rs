use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc, Mutex, MutexGuard, OnceLock, PoisonError,
        atomic::{AtomicU64, Ordering},
    },
};

use tokio::sync::{Notify, watch};

use crate::{AndroidTree, FolderId, FolderScan, ScanId, TreeUri};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ImportStatus {
    Queued,
    Active,
    Stopping,
    Removing(FolderId),
    Linked(FolderId),
    Ended,
}

pub(crate) struct Import {
    pub(crate) tree: AndroidTree,
    pub(crate) status: watch::Sender<ImportStatus>,
    pub(crate) folder: OnceLock<FolderId>,
    filed_as: AtomicU64,
    /// What an import that gave way has brought so far, until its end is told.
    untold: Mutex<Option<Untold>>,
}

pub(crate) struct Untold {
    pub(crate) found: FolderScan,
    /// Whether no scan goes on with the folder, so that only its removal holds the end back.
    pub(crate) has_ended: bool,
}

impl Import {
    pub(crate) fn change(&self, from: ImportStatus, to: ImportStatus) -> bool {
        self.status.send_if_modified(|status| {
            if *status != from {
                return false;
            }
            *status = to;
            true
        })
    }

    pub(crate) fn untold(&self) -> MutexGuard<'_, Option<Untold>> {
        self.untold.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn is_stopping(&self) -> bool {
        *self.status.borrow() == ImportStatus::Stopping
    }
}

#[derive(Default)]
pub(crate) struct AndroidImports {
    pub(crate) admission: tokio::sync::Mutex<()>,
    imports: Mutex<BTreeMap<ScanId, Arc<Import>>>,
    changed: Notify,
    filed: AtomicU64,
}

impl AndroidImports {
    pub(crate) fn insert(&self, scan: ScanId, tree: AndroidTree) -> Arc<Import> {
        let import = Arc::new(Import {
            tree,
            status: watch::Sender::new(ImportStatus::Queued),
            folder: OnceLock::new(),
            filed_as: AtomicU64::new(0),
            untold: Mutex::default(),
        });
        self.imports().insert(scan, Arc::clone(&import));
        import
    }

    pub(crate) fn get(&self, scan: ScanId) -> Option<Arc<Import>> {
        self.imports().get(&scan).cloned()
    }

    /// The import of the folder whose end is still to be told, since its scan gave way.
    pub(crate) fn untold_in(&self, folder: FolderId) -> Option<(ScanId, Arc<Import>)> {
        self.imports()
            .iter()
            .find(|(_, import)| import.folder.get() == Some(&folder) && import.untold().is_some())
            .map(|(scan, import)| (*scan, Arc::clone(import)))
    }

    /// Keeps an import whose end is still to be told from being told as added while its folder goes.
    pub(crate) fn begin_removing_untold(&self, folder: FolderId) -> Option<(ScanId, Arc<Import>)> {
        self.untold_in(folder).filter(|(_, import)| {
            import.change(ImportStatus::Linked(folder), ImportStatus::Removing(folder))
        })
    }

    pub(crate) fn uses(&self, tree: &TreeUri) -> bool {
        self.imports().values().any(|import| {
            import.tree.uri() == tree
                && matches!(
                    *import.status.borrow(),
                    ImportStatus::Queued
                        | ImportStatus::Active
                        | ImportStatus::Stopping
                        | ImportStatus::Removing(_)
                )
        })
    }

    pub(crate) fn trees(&self) -> BTreeSet<TreeUri> {
        self.imports()
            .values()
            .filter(|import| *import.status.borrow() != ImportStatus::Ended)
            .map(|import| import.tree.uri().clone())
            .collect()
    }

    pub(crate) fn filings(&self) -> u64 {
        self.filed.load(Ordering::SeqCst)
    }

    pub(crate) fn note_filed(&self, import: &Import) {
        let filing = self.filed.fetch_add(1, Ordering::SeqCst) + 1;
        import.filed_as.store(filing, Ordering::SeqCst);
    }

    pub(crate) fn is_filing_or_filed_since(&self, folder: FolderId, filings: u64) -> bool {
        self.imports().values().any(|import| {
            import.folder.get() == Some(&folder)
                && match *import.status.borrow() {
                    ImportStatus::Active | ImportStatus::Stopping => true,
                    ImportStatus::Linked(_) => import.filed_as.load(Ordering::SeqCst) > filings,
                    ImportStatus::Queued | ImportStatus::Removing(_) | ImportStatus::Ended => false,
                }
        })
    }

    pub(crate) async fn wait_turn(&self, scan: ScanId, import: &Import) {
        loop {
            let changed = self.changed.notified();
            if *import.status.borrow() != ImportStatus::Queued || self.is_first_waiting(scan) {
                return;
            }
            changed.await;
        }
    }

    fn is_first_waiting(&self, scan: ScanId) -> bool {
        self.imports()
            .iter()
            .find(|(_, import)| *import.status.borrow() == ImportStatus::Queued)
            .is_some_and(|(first, _)| *first == scan)
    }

    pub(crate) fn changed(&self) {
        self.changed.notify_waiters();
    }

    pub(crate) fn retire(&self, scan: ScanId) {
        self.imports().remove(&scan);
        self.changed();
    }

    pub(crate) fn forget_link(&self, folder: FolderId) {
        self.imports()
            .retain(|_, import| *import.status.borrow() != ImportStatus::Linked(folder));
    }

    fn imports(&self) -> MutexGuard<'_, BTreeMap<ScanId, Arc<Import>>> {
        self.imports.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
