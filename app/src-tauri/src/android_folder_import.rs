use std::{
    collections::BTreeMap,
    io,
    path::Path,
    sync::PoisonError,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use crate::{
    commands::off_the_runtime,
    grant_gate::{GrantGate, Picking},
    home_folder::ChosenHome,
    ipc_error::IpcError,
    storage::StoragePlaces,
    system_pickers::PICKERS,
};
use omnileaf_backup_job::{ChosenFolder, FolderToLink};
use omnileaf_engine::{
    Library, RootLocator, ScanId, TreeUri, describe_error, home_tree_location, read_home_tree,
};
use omnileaf_folder_access::{FolderAccess, LinkedBefore, grants_to_release};
use tauri::{AppHandle, Manager, Wry, async_runtime};

/// Long enough for anyone browsing the picker; after it, a picker whose answer was lost with a rebuilt activity no longer blocks the next pick.
const PICKER_BOUND: Duration = Duration::from_mins(10);

#[derive(Default)]
pub(crate) struct AndroidFolderImports {
    gate: GrantGate,
    trees: std::sync::Mutex<BTreeMap<ScanId, TreeUri>>,
}

impl AndroidFolderImports {
    /// Android shows one system folder picker at a time, so a second request while one is open is refused.
    pub(crate) async fn pick(&self) -> Result<Picking, IpcError> {
        self.gate.pick().await.ok_or_else(|| {
            IpcError::internal(&io::Error::new(
                io::ErrorKind::ResourceBusy,
                "a folder selection is already in progress",
            ))
        })
    }

    fn remember(&self, scan: ScanId, tree: TreeUri) {
        self.trees
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(scan, tree);
    }

    fn forget(&self, scan: ScanId) -> Option<TreeUri> {
        self.trees
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&scan)
    }
}

/// Opens the picker in its turn among every picker of the app, waits for its answer within [`PICKER_BOUND`], and gives back the access of a tree that answers later.
pub(crate) async fn picked<T: Send + 'static>(
    app: &AppHandle,
    pick: impl FnOnce() -> Result<Option<T>, IpcError> + Send + 'static,
    tree_of: fn(&T) -> Option<&TreeUri>,
) -> Result<Option<T>, IpcError> {
    let late_app = app.clone();
    let answered = PICKERS
        .ask_within(PICKER_BOUND, off_the_runtime(pick), move |late| {
            if let Ok(Some(late)) = late
                && let Some(tree) = tree_of(&late)
            {
                release_if_unused(&late_app, tree.clone());
            }
        })
        .await;
    answered.unwrap_or(Ok(None))
}

pub(crate) fn tree_of_locator(locator: &RootLocator) -> Option<&TreeUri> {
    match locator {
        RootLocator::AndroidTree(tree) => Some(tree.uri()),
        RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => None,
    }
}

pub(crate) async fn add(
    app: &AppHandle,
    linked_before: Option<FolderToLink>,
) -> Result<Option<ScanId>, IpcError> {
    let imports = app.state::<AndroidFolderImports>();
    let _picking = imports.pick().await?;
    let access = access(app);
    let picked = picked(
        app,
        move || {
            access
                .pick_tree(linked_before.as_ref().map(|folder| LinkedBefore {
                    name: &folder.name,
                    place: &folder.place,
                }))
                .map_err(|error| IpcError::internal(&error))
        },
        |tree| Some(tree.uri()),
    )
    .await?;
    let Some(tree) = picked else {
        return Ok(None);
    };
    let uri = tree.uri().clone();
    let work = match app.state::<Library>().queue_android_import(tree).await {
        Ok(work) => work,
        Err(error) => {
            release_while_held(app, &uri).await;
            return Err(error.into());
        }
    };
    let scan = work.id();
    imports.remember(scan, uri.clone());
    let app = app.clone();
    async_runtime::spawn(async move {
        if let Err(error) = app.state::<Library>().run_android_import(work).await {
            tracing::warn!(error = %describe_error(&error), "clean up an Android folder import");
        }
        release_if_unused(&app, uri);
    });
    Ok(Some(scan))
}

pub(crate) async fn cancel(app: &AppHandle, scan: ScanId) -> Result<(), IpcError> {
    app.state::<Library>().cancel_android_import(scan).await?;
    if let Some(tree) = app.state::<AndroidFolderImports>().forget(scan) {
        release_if_unused(app, tree);
    }
    Ok(())
}

/// Asks for a folder for backups alone, starting where they go now, and keeps its access apart from the library's folders; answers whether one was picked, with the access of the one before given back unless something else uses it.
pub(crate) async fn choose_backups_folder(
    app: &AppHandle,
    database_folder: &Path,
) -> Result<bool, IpcError> {
    let imports = app.state::<AndroidFolderImports>();
    let _picking = imports.pick().await?;
    let before = ChosenFolder::read(database_folder).and_then(|chosen| tree_uri(chosen.tree));
    let near = before.clone().or_else(|| {
        read_home_tree(database_folder)
            .ok()
            .flatten()
            .and_then(tree_uri)
    });
    let access = access(app);
    let picked = picked(
        app,
        move || {
            access
                .pick_folder_near(near.as_ref())
                .map_err(|error| IpcError::internal(&error))
        },
        tree_of_locator,
    )
    .await?;
    let Some(RootLocator::AndroidTree(tree)) = picked else {
        return Ok(false);
    };
    let chosen = ChosenFolder {
        tree: tree.uri().as_str().to_owned(),
        location: home_tree_location(&tree),
    };
    let folder = database_folder.to_owned();
    let kept = off_the_runtime(move || {
        omnileaf_backup_job::choose_folder(&folder, chosen)
            .map_err(|error| IpcError::internal(&error))
    })
    .await;
    for unused in before.into_iter().chain([tree.uri().clone()]) {
        release_if_unused(app, unused);
    }
    kept.map(|()| true)
}

fn tree_uri(tree: String) -> Option<TreeUri> {
    TreeUri::parse(tree).ok()
}

/// Gives back a tree's access in the background once no pick is open, so no command waits on a picker.
pub(crate) fn release_if_unused(app: &AppHandle, tree: TreeUri) {
    let releasing = app.clone();
    async_runtime::spawn(
        app.state::<AndroidFolderImports>()
            .gate
            .after_picks(async move { release_while_held(&releasing, &tree).await }),
    );
}

async fn release_while_held(app: &AppHandle, tree: &TreeUri) {
    let released = match is_used(app, tree).await {
        Ok(true) => Ok(()),
        Ok(false) => release(app, tree.clone()).await,
        Err(error) => Err(error),
    };
    if let Err(error) = released {
        tracing::warn!(?error, "release an unused Android folder grant");
    }
}

pub(crate) fn release_unused_at_launch(app: AppHandle) {
    let gate = app.state::<AndroidFolderImports>().gate.clone();
    async_runtime::spawn(gate.after_picks(async move {
        if let Err(error) = sweep(&app).await {
            tracing::warn!(?error, "release Android folder grants no folder uses");
        }
    }));
}

async fn sweep(app: &AppHandle) -> Result<(), IpcError> {
    let listed_at_ms = now_ms();
    let access = access(app);
    let persisted = off_the_runtime(move || {
        access
            .persisted_grants()
            .map_err(|error| IpcError::internal(&error))
    })
    .await?;
    let kept: Option<Vec<TreeUri>> = match app.state::<Library>().android_trees_in_use().await {
        Ok(mut kept) => {
            kept.extend(chosen_home_tree(app));
            kept.extend(backups_tree(app));
            Some(kept.into_iter().collect())
        }
        Err(error) => {
            tracing::warn!(error = %describe_error(&error), "list the folders that use Android access");
            None
        }
    };
    let unused = grants_to_release(&persisted, kept.as_deref(), listed_at_ms);
    let released = unused.len();
    for tree in unused {
        release(app, tree).await?;
    }
    tracing::info!(
        persisted = persisted.len(),
        released,
        "give back Android folder access no folder uses"
    );
    Ok(())
}

async fn is_used(app: &AppHandle, tree: &TreeUri) -> Result<bool, IpcError> {
    Ok(chosen_home_tree(app).as_ref() == Some(tree)
        || backups_tree(app).as_ref() == Some(tree)
        || app.state::<Library>().uses_android_tree(tree).await?)
}

fn chosen_home_tree(app: &AppHandle) -> Option<TreeUri> {
    app.state::<ChosenHome>()
        .tree()
        .map(|home| home.uri().clone())
}

/// The folder chosen for backups alone, whose access no library folder accounts for.
fn backups_tree(app: &AppHandle) -> Option<TreeUri> {
    ChosenFolder::read(&app.state::<StoragePlaces>().database_folder)
        .and_then(|chosen| tree_uri(chosen.tree))
}

async fn release(app: &AppHandle, tree: TreeUri) -> Result<(), IpcError> {
    let access = access(app);
    off_the_runtime(move || {
        access
            .release_grant(&tree)
            .map_err(|error| IpcError::internal(&error))
    })
    .await
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

fn access(app: &AppHandle) -> FolderAccess<Wry> {
    app.state::<FolderAccess<Wry>>().inner().clone()
}
