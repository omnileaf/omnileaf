use std::{collections::BTreeSet, io, sync::Arc};

use omnileaf_db::catalog::{
    AndroidTree, RootKind, RootLocator, TreeUri, library_root, remove_root, root_at_tree,
    root_trees,
};
use tokio::sync::MutexGuard;

use super::{Library, LibraryError, LinkedRoot};
use crate::{
    FolderId, FolderScan, ImportStep, ResultKept, ScanId, ScanProgress, ScanTask,
    android_imports::{AndroidImports, Import, ImportStatus},
    folder_scans::{FolderBeingAdded, ScanHandle},
    library_folder::root_folder,
    scan::walk_until,
};

pub struct AndroidImport {
    scan: ScanHandle,
    reservation: ImportReservation,
}

struct ImportReservation {
    scan: ScanId,
    import: Arc<Import>,
    imports: Arc<AndroidImports>,
}

impl Drop for ImportReservation {
    fn drop(&mut self) {
        if self
            .import
            .change(ImportStatus::Queued, ImportStatus::Ended)
        {
            self.imports.retire(self.scan);
        }
    }
}

impl AndroidImport {
    #[must_use]
    pub fn id(&self) -> ScanId {
        self.scan.id()
    }
}

impl Library {
    pub async fn queue_android_import(
        &self,
        tree: AndroidTree,
    ) -> Result<AndroidImport, LibraryError> {
        let _admitting = self.android_imports.admission.lock().await;
        self.check_tree_not_linked(tree.uri()).await?;
        if self.android_imports.uses(tree.uri()) {
            return Err(LibraryError::AndroidImportAlreadyQueued);
        }
        let being_added = FolderBeingAdded {
            name: tree.name().to_owned(),
            location: crate::home_tree_location(&tree),
        };
        let scan = self.folder_scans.start(
            ScanTask::Importing {
                being_added,
                folder: None,
                step: ImportStep::Queued,
            },
            ResultKept::UntilForgotten,
        );
        let reservation = ImportReservation {
            scan: scan.id(),
            import: self.android_imports.insert(scan.id(), tree),
            imports: Arc::clone(&self.android_imports),
        };
        Ok(AndroidImport { scan, reservation })
    }

    pub async fn android_trees_in_use(&self) -> Result<BTreeSet<TreeUri>, LibraryError> {
        let mut trees = self.android_imports.trees();
        trees.extend(self.store.database().read(root_trees).await?);
        Ok(trees)
    }

    pub async fn uses_android_tree(&self, tree: &TreeUri) -> Result<bool, LibraryError> {
        Ok(self.android_imports.uses(tree) || self.linked_android_tree(tree).await?.is_some())
    }

    async fn linked_android_tree(&self, tree: &TreeUri) -> Result<Option<FolderId>, LibraryError> {
        let tree = tree.clone();
        let root = self
            .store
            .database()
            .read(move |connection| root_at_tree(connection, &tree))
            .await?;
        Ok(root.map(FolderId))
    }

    async fn check_tree_not_linked(&self, tree: &TreeUri) -> Result<(), LibraryError> {
        if let Some(id) = self.linked_android_tree(tree).await? {
            return Err(LibraryError::FolderAlreadyInLibrary { id });
        }
        Ok(())
    }

    pub async fn run_android_import(&self, work: AndroidImport) -> Result<(), LibraryError> {
        let AndroidImport { scan, reservation } = work;
        let import = &reservation.import;
        let scanning = self.begin_android_import(scan.id(), import).await;
        let Some(_scanning) = scanning else {
            scan.cancelled();
            return Ok(());
        };

        scan.step(&ScanProgress::Finding { found: 0 });
        let mut linked = None;
        let result = self.read_android_import(import, &scan, &mut linked).await;
        if let (Ok(_), Some(folder)) = (&result, linked)
            && import.change(ImportStatus::Active, ImportStatus::Linked(folder))
        {
            self.android_imports.note_filed(import);
            if self.unfinished_scans.holds(folder) {
                scan.cancelled();
            } else {
                scan.imported(&result);
            }
            return Ok(());
        }
        self.discard_android_import(scan, import, linked, result)
            .await
    }

    async fn begin_android_import(
        &self,
        scan: ScanId,
        import: &Import,
    ) -> Option<MutexGuard<'_, ()>> {
        let mut changed = import.status.subscribe();
        self.android_imports.wait_turn(scan, import).await;
        if *changed.borrow() != ImportStatus::Queued {
            return None;
        }
        let scanning = tokio::select! {
            biased;
            _ = changed.changed() => return None,
            scanning = self.catalog_turns.take() => scanning,
        };
        if !import.change(ImportStatus::Queued, ImportStatus::Active) {
            return None;
        }
        self.android_imports.changed();
        Some(scanning)
    }

    async fn read_android_import(
        &self,
        import: &Arc<Import>,
        scan: &ScanHandle,
        linked: &mut Option<FolderId>,
    ) -> Result<FolderScan, LibraryError> {
        self.check_tree_not_linked(import.tree.uri()).await?;
        let locator = RootLocator::AndroidTree(import.tree.clone());
        let path = root_folder(&locator);
        let files = self
            .files_of(&locator)
            .ok_or_else(|| LibraryError::FolderUnreadable {
                path: path.clone(),
                source: io::ErrorKind::Unsupported.into(),
            })?;
        let reading = Arc::clone(import);
        let storage = Arc::clone(&files.storage);
        let walking = walk_until(
            Arc::clone(&storage),
            files.folder.clone(),
            move || reading.is_stopping(),
            |progress| scan.step(&progress),
        );
        let walked = self.unless_wanted_from_silent(&storage, walking).await;
        if import.is_stopping() {
            return Err(LibraryError::AndroidImportCancelled);
        }
        let layout = walked
            .unwrap_or_else(|| Ok(Err(io::ErrorKind::TimedOut.into())))?
            .map_err(|source| LibraryError::FolderUnreadable { path, source })?;

        let LinkedRoot { id: root, kind, .. } = self.link(locator).await?;
        let folder = FolderId(root);
        *linked = Some(folder);
        let _ = import.folder.set(folder);
        scan.linked(folder);
        let target = self.target(root, RootKind::Linked, files).await?;
        let reading = Arc::clone(import);
        let found = self
            .scan_unless_wanted(
                target,
                layout,
                ResultKept::UntilForgotten,
                move || reading.is_stopping(),
                |progress| scan.step(&progress),
            )
            .await?;
        Ok(FolderScan {
            folder: (kind == RootKind::Linked).then_some(folder),
            ..found
        })
    }

    async fn discard_android_import(
        &self,
        scan: ScanHandle,
        import: &Import,
        linked: Option<FolderId>,
        result: Result<FolderScan, LibraryError>,
    ) -> Result<(), LibraryError> {
        if let Some(folder) = linked
            && let Err(error) = self.unlink_import_folder(folder, import).await
        {
            import.status.send_replace(ImportStatus::Linked(folder));
            scan.imported(&Err(LibraryError::AndroidImportCancelled));
            return Err(error);
        }
        let before = import.status.send_replace(ImportStatus::Ended);
        self.android_imports.retire(scan.id());
        if before == ImportStatus::Stopping {
            scan.cancelled();
        } else {
            scan.imported(&result);
        }
        Ok(())
    }

    pub async fn cancel_android_import(&self, scan: ScanId) -> Result<(), LibraryError> {
        let import = {
            let _admitting = self.android_imports.admission.lock().await;
            self.android_imports.get(scan)
        };
        let Some(import) = import else {
            return Ok(());
        };
        let _waiting = self.catalog_turns.waiting();
        let mut changed = import.status.subscribe();
        loop {
            let status = *changed.borrow_and_update();
            match status {
                ImportStatus::Queued => {
                    if import.change(status, ImportStatus::Ended) {
                        self.folder_scans.cancel_import(scan);
                        self.android_imports.retire(scan);
                        return Ok(());
                    }
                }
                ImportStatus::Active => {
                    import.change(status, ImportStatus::Stopping);
                }
                ImportStatus::Stopping | ImportStatus::Removing(_) => {
                    if changed.changed().await.is_err() {
                        return Ok(());
                    }
                }
                ImportStatus::Linked(folder) => {
                    if import.change(status, ImportStatus::Removing(folder)) {
                        return self.remove_finished_import(scan, folder, &import).await;
                    }
                }
                ImportStatus::Ended => return Ok(()),
            }
        }
    }

    async fn remove_finished_import(
        &self,
        scan: ScanId,
        folder: FolderId,
        import: &Import,
    ) -> Result<(), LibraryError> {
        let _scanning = self.catalog_turns.take().await;
        if let Err(error) = self.unlink_import_folder(folder, import).await {
            import.status.send_replace(ImportStatus::Linked(folder));
            return Err(error);
        }
        self.folder_scans.cancel_import(scan);
        import.status.send_replace(ImportStatus::Ended);
        self.android_imports.retire(scan);
        Ok(())
    }

    async fn unlink_import_folder(
        &self,
        folder: FolderId,
        import: &Import,
    ) -> Result<(), LibraryError> {
        let tree = import.tree.uri().clone();
        self.store
            .database()
            .write(move |transaction| {
                if root_at_tree(transaction, &tree)? == Some(folder.0)
                    && library_root(transaction, folder.0)?.kind == RootKind::Linked
                {
                    remove_root(transaction, folder.0)?;
                }
                Ok(())
            })
            .await?;
        self.unfinished_scans.forget(folder);
        self.unfinished_moves.forget(folder.0);
        self.note_catalog_written();
        Ok(())
    }
}
