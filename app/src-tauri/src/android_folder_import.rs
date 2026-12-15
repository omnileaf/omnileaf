use std::{collections::BTreeMap, io};

use omnileaf_engine::{Library, ScanId, TreeUri, describe_error};
use omnileaf_folder_access::FolderAccess;
use tauri::{AppHandle, Manager, Wry, async_runtime};
use tokio::sync::{Mutex, MutexGuard};

use crate::{commands::off_the_runtime, home_folder::ChosenHome, ipc_error::IpcError};

#[derive(Default)]
pub(crate) struct AndroidFolderImports(Mutex<PickedTrees>);

#[derive(Default)]
pub(crate) struct PickedTrees {
    grants: BTreeMap<ScanId, AddedGrant>,
    tasks: Vec<async_runtime::JoinHandle<()>>,
}

struct AddedGrant {
    tree: TreeUri,
    flags: u32,
}

impl PickedTrees {
    fn keep_grant(&mut self, scan: ScanId, mut grant: AddedGrant) {
        let former = self
            .grants
            .iter()
            .find_map(|(id, kept)| (kept.tree == grant.tree).then_some(*id));
        if let Some(former) = former.and_then(|id| self.grants.remove(&id)) {
            grant.flags |= former.flags;
        }
        if grant.flags != 0 {
            self.grants.insert(scan, grant);
        }
    }

    async fn release_idle(&mut self, app: &AppHandle, scan: ScanId) -> Result<(), IpcError> {
        let Some(grant) = self.grants.get(&scan) else {
            return Ok(());
        };
        if grant.is_used(app).await? {
            return Ok(());
        }
        grant.release(app).await?;
        self.grants.remove(&scan);
        Ok(())
    }
}

impl AddedGrant {
    async fn is_used(&self, app: &AppHandle) -> Result<bool, IpcError> {
        let is_chosen_home = app
            .state::<ChosenHome>()
            .tree()
            .is_some_and(|home| home.uri() == &self.tree);
        Ok(is_chosen_home || app.state::<Library>().uses_android_tree(&self.tree).await?)
    }

    async fn release(&self, app: &AppHandle) -> Result<(), IpcError> {
        if self.flags == 0 {
            return Ok(());
        }
        let access = access(app);
        let tree = self.tree.clone();
        let flags = self.flags;
        off_the_runtime(move || {
            access
                .release_added_grant(&tree, flags)
                .map_err(|error| IpcError::internal(&error))
        })
        .await
    }
}

impl AndroidFolderImports {
    pub(crate) fn pick(&self) -> Result<MutexGuard<'_, PickedTrees>, IpcError> {
        self.0.try_lock().map_err(|_| {
            IpcError::internal(&io::Error::new(
                io::ErrorKind::ResourceBusy,
                "a folder selection is already in progress",
            ))
        })
    }
}

pub(crate) async fn add(app: &AppHandle) -> Result<Option<ScanId>, IpcError> {
    let imports = app.state::<AndroidFolderImports>();
    let mut picking = imports.pick()?;
    let access = access(app);
    let picked = off_the_runtime(move || {
        access
            .pick_tree_for_import()
            .map_err(|error| IpcError::internal(&error))
    })
    .await?;
    let Some((tree, flags)) = picked else {
        return Ok(None);
    };
    let grant = AddedGrant {
        tree: tree.uri().clone(),
        flags,
    };
    let work = match app.state::<Library>().queue_android_import(tree).await {
        Ok(work) => work,
        Err(error) => {
            if !grant.is_used(app).await? {
                grant.release(app).await?;
            }
            return Err(error.into());
        }
    };
    let scan = work.id();
    picking.keep_grant(scan, grant);
    let app = app.clone();
    picking.tasks.retain(|task| !task.inner().is_finished());
    picking.tasks.push(async_runtime::spawn(async move {
        if let Err(error) = app.state::<Library>().run_android_import(work).await {
            tracing::warn!(error = %describe_error(&error), "clean up an Android folder import");
        }
        let imports = app.state::<AndroidFolderImports>();
        if let Err(error) = imports.0.lock().await.release_idle(&app, scan).await {
            tracing::warn!(?error, "release an unused Android folder grant");
        }
    }));
    Ok(Some(scan))
}

pub(crate) async fn cancel(app: &AppHandle, scan: ScanId) -> Result<(), IpcError> {
    app.state::<Library>().cancel_android_import(scan).await?;
    let imports = app.state::<AndroidFolderImports>();
    imports.0.lock().await.release_idle(app, scan).await
}

fn access(app: &AppHandle) -> FolderAccess<Wry> {
    app.state::<FolderAccess<Wry>>().inner().clone()
}
