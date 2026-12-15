use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use tokio::sync::{Notify, watch};

use crate::{AndroidTree, FolderId, ScanId, TreeUri};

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

    pub(crate) fn is_stopping(&self) -> bool {
        *self.status.borrow() == ImportStatus::Stopping
    }
}

#[derive(Default)]
pub(crate) struct AndroidImports {
    pub(crate) admission: tokio::sync::Mutex<()>,
    imports: Mutex<BTreeMap<ScanId, Arc<Import>>>,
    changed: Notify,
}

impl AndroidImports {
    pub(crate) fn insert(&self, scan: ScanId, tree: AndroidTree) -> Arc<Import> {
        let import = Arc::new(Import {
            tree,
            status: watch::Sender::new(ImportStatus::Queued),
        });
        self.imports().insert(scan, Arc::clone(&import));
        import
    }

    pub(crate) fn get(&self, scan: ScanId) -> Option<Arc<Import>> {
        self.imports().get(&scan).cloned()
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
