use std::{
    fs::File,
    io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::Ordering},
    time::Instant,
};

use omnileaf_backup_job::{
    BackUpNow, BackupPlace, FailureKind, FolderReply, FolderRequest, KeptBackup, LeftInHome,
    PRIVATE_FOLDER, RecentBackup, RecentId, RecentKind, RestoredFolders, backup_name,
};
use omnileaf_engine::{
    BackupMaking, BackupPassword, BackupRefusal, Library, LibraryBackup, LibraryError,
    RestorePreview, RestoreRefused, Restored,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, ipc::Channel};

use super::{
    ChosenBackup, CopyFailure, HomeBackupChosen, OpenedBackup, Refusal, RestoreOutcome,
    SafetyCopyId, SavedCopy, UndoOutcome,
    chosen::{Choice, Chosen, KEPT_FOR},
    copy_failure, holds_nothing, newest_that_opens, not_opened,
    noted::{self, Untold},
    own_files::{self, PickerStart, off_the_runtime},
    refusal_of,
    transfers::{Staged, Transfers, copy_of, read_unless_cancelled, unless_cancelled},
    work::{
        BackupSource, BackupStage, BackupWorkKind, BackupWorkOutcome, BackupWorks, Fetched,
        Previewed, Progress, Working, lists_automatic_runs,
    },
};
use crate::{
    automatic_backups::ask, ipc_error::IpcError, own_places::cache_folder, system_pickers::PICKERS,
};

const TRANSFERS: &str = "backup-transfers";
/// Larger than the largest file a backup's format allows, a sealed one with every chunk it may hold, so a reader refuses any file past it unread.
const LARGEST_BACKUP_BYTES: u64 = 300 * 1024 * 1024;

/// Locked before the list of backup work whenever both are needed, never while that list is.
type ChosenBackups = Mutex<Chosen<Arrived, SealedFile>>;

/// A backup read whole, with what its confirmation shows and where it was asked for from.
pub(crate) struct Arrived {
    backup: LibraryBackup,
    preview: RestorePreview,
    source: BackupSource,
}

/// A backup copied into the app's cache that waits for its password.
pub(crate) struct SealedFile {
    staged: Staged,
    source: BackupSource,
}

fn transfers_folder<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    Ok(cache_folder(app, None)?.join(TRANSFERS))
}

async fn stage<R: Runtime>(app: &AppHandle<R>) -> Result<Staged, IpcError> {
    let app = app.clone();
    off_the_runtime(move || {
        let folder = transfers_folder(&app).map_err(|error| IpcError::internal(&error))?;
        app.state::<Transfers>()
            .stage(&folder, &new_handle()?)
            .map_err(|error| IpcError::internal(&error))
    })
    .await
}

impl Staged {
    fn read(
        &self,
        password: Option<&BackupPassword>,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<LibraryBackup, LibraryError> {
        let file = File::open(self.path()).map_err(|error| LibraryError::FolderUnreadable {
            path: self.path().to_owned(),
            source: error,
        })?;
        LibraryBackup::read_unless(io::BufReader::new(file), password, is_stopped)
    }

    fn read_safety(
        &self,
        kept: &KeptBackup,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<LibraryBackup, Refusal> {
        let file = File::open(self.path()).map_err(|_| Refusal::Unreadable)?;
        super::read_checked_safety_copy(io::BufReader::new(file), kept, is_stopped)
    }
}

fn works<R: Runtime>(app: &AppHandle<R>) -> BackupWorks {
    app.state::<BackupWorks>().inner().clone()
}

/// Lets go of the backup previewed and every copied file nothing uses any more, as the page that chose it is reloaded or closed; one that arrived with no page to preview it is kept for the next. The folder is found off the UI thread, since finding it asks the Android side, which answers only on that thread.
pub(crate) fn expire_choices<R: Runtime>(app: &AppHandle<R>) {
    let works = app.try_state::<BackupWorks>();
    with_chosen(app, |chosen| {
        chosen.forget_unless(|handle| {
            works
                .as_ref()
                .is_some_and(|works| works.awaits_preview(handle))
        });
    });
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(folder) = transfers_folder(&app) {
            app.state::<Transfers>().sweep(&folder);
        }
    });
}

pub(crate) fn discard<R: Runtime>(app: &AppHandle<R>, handle: &str) {
    with_chosen(app, |chosen| chosen.forget(handle));
}

/// What the Android side says about who is asking and when, which a backup's header and name carry.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Making {
    made_at_ms: i64,
    utc_offset_minutes: i16,
    device: String,
}

impl Making {
    fn backup<R: Runtime>(&self, app: &AppHandle<R>) -> BackupMaking {
        BackupMaking {
            app_version: app.package_info().version.to_string(),
            device: self.device.clone(),
            made_at_ms: u64::try_from(self.made_at_ms).unwrap_or_default(),
            utc_offset_minutes: self.utc_offset_minutes,
            tells_counts: true,
        }
    }
}

#[derive(Serialize)]
struct Answering {
    request: String,
}

#[derive(Deserialize)]
struct Answered {
    reply: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveRequest<'a> {
    path: &'a Path,
    name: &'a str,
    progress: Channel<Fetched>,
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum SaveReply {
    Saved {
        provider: Option<String>,
        folder: Option<String>,
    },
    Cancelled,
    NameTaken,
    PlaceRefused,
    Failed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChooseRequest {
    path: PathBuf,
    limit: u64,
    /// Where the picker starts: the folder chosen for backups, or the Backups folder of the home folder.
    start_tree: Option<String>,
    starts_in_chosen: bool,
    progress: Channel<Fetched>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadRequest {
    tree: String,
    is_chosen: bool,
    file: String,
    path: PathBuf,
    limit: u64,
    progress: Channel<Fetched>,
}

#[derive(Serialize)]
struct CancelRequest {
    path: PathBuf,
}

/// A channel the Android side tells how many bytes it has copied through, which `follow` hears; anything it cannot read is left out.
fn copying(follow: impl Fn(Fetched) + Send + Sync + 'static) -> Channel<Fetched> {
    Channel::new(move |told| {
        if let Ok(copied) = told.deserialize() {
            follow(copied);
        }
        Ok(())
    })
}

fn fetching(progress: &Progress) -> Channel<Fetched> {
    let progress = progress.clone();
    copying(move |fetched| progress.fetched(fetched))
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum CopyReply {
    Copied,
    Cancelled,
    TooLarge,
    Failed,
}

/// How a file was copied into the app's cache and that file, or nothing once the fetch was cancelled.
type CopiedFile = Option<(CopyReply, Staged)>;

/// Waits for the Android side's copy into `staged` unless the fetch is cancelled, when the Android side is told to stop waiting for the provider.
async fn copied<R: Runtime>(
    app: &AppHandle<R>,
    staged: Staged,
    progress: &Progress,
    copying: impl Future<Output = Result<CopyReply, IpcError>> + Send + 'static,
) -> Result<CopiedFile, IpcError> {
    let path = staged.path().to_owned();
    let app = app.clone();
    let stop = || async move {
        if let Err(error) = ask::<_, ()>(&app, "cancelFetch", CancelRequest { path }).await {
            tracing::warn!(?error, "cancel getting a backup");
        }
    };
    Ok(
        match unless_cancelled(staged, progress, copying, stop).await {
            Some((reply, staged)) => Some((reply?, staged)),
            None => None,
        },
    )
}

async fn folder_request<R: Runtime>(
    app: &AppHandle<R>,
    request: &FolderRequest,
) -> Result<FolderReply, IpcError> {
    let request = serde_json::to_string(request).map_err(|error| IpcError::internal(&error))?;
    let Answered { reply } = ask(app, "answer", Answering { request }).await?;
    Ok(serde_json::from_str(&reply).unwrap_or(FolderReply::Crashed))
}

async fn making<R: Runtime>(app: &AppHandle<R>) -> Result<Making, IpcError> {
    ask(app, "making", ()).await
}

pub(super) async fn back_up_now<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
) -> Result<BackUpNow, IpcError> {
    let working = begin_backup(app, BackupStage::Saving);
    let backed_up = write_backup(app, library).await;
    working.answered(backed_up, |outcome| BackupWorkOutcome::BackedUp { outcome })
}

/// Lists a backup as under way, for one that first waits or that no page asked for.
pub(crate) fn begin_backup<R: Runtime>(app: &AppHandle<R>, stage: BackupStage) -> Working {
    works(app).begin(BackupWorkKind::BackingUp, stage)
}

/// Backs up into a folder just chosen, with nobody waiting for its answer, since whichever page is open follows it as `working`.
pub(crate) fn back_up_after_choice<R: Runtime>(app: &AppHandle<R>, working: Working) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        working.reached(BackupStage::Saving);
        let backed_up = write_backup(&app, &app.state::<Library>()).await;
        if let Err(error) =
            working.answered(backed_up, |outcome| BackupWorkOutcome::BackedUp { outcome })
        {
            tracing::warn!(?error, "back up into the folder just chosen");
        }
    });
}

async fn write_backup<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
) -> Result<BackUpNow, IpcError> {
    library.save_reading().await?;
    Ok(
        match folder_request(app, &FolderRequest::BackUpNow).await? {
            FolderReply::BackedUp { outcome } => outcome,
            _ => BackUpNow::Failed {
                failure: FailureKind::Crashed,
            },
        },
    )
}

pub(super) async fn recent<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<RecentBackup>, IpcError> {
    match folder_request(app, &FolderRequest::Recent).await? {
        FolderReply::Recent { backups } => Ok(backups),
        _ => Err(IpcError::internal(&io::Error::other(
            "Android's side of backups did not list Recent",
        ))),
    }
}

/// The newest backups an earlier install left in the home folder's Backups folder.
pub(super) async fn left_in_home<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<Vec<LeftInHome>, IpcError> {
    match folder_request(app, &FolderRequest::LeftInHome).await? {
        FolderReply::LeftInHome { backups } => Ok(backups),
        _ => Err(IpcError::internal(&io::Error::other(
            "Android's side of backups did not look in the home folder",
        ))),
    }
}

/// Writes the library into the app's cache, sealed when a password is given, and hands it to the system's Save picker named as an automatic backup is, which deletes the document it began on any failure and an older backup only once the new one is whole beside it.
pub(super) async fn save_copy<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    password: Option<String>,
) -> Result<SavedCopy, IpcError> {
    let working = works(app).begin(BackupWorkKind::SavingCopy, BackupStage::Saving);
    let saved = write_copy(app, library, password, &working).await;
    working.answered(saved, |outcome| BackupWorkOutcome::CopySaved { outcome })
}

async fn write_copy<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    password: Option<String>,
    progress: &Progress,
) -> Result<SavedCopy, IpcError> {
    let failed = |failure| Ok(SavedCopy::Failed { failure });
    let password = match password.map(BackupPassword::for_save).transpose() {
        Ok(password) => password,
        Err(error) => return failed(copy_failure(&LibraryError::from(error))),
    };
    let making = making(app).await?;
    let bytes = match library
        .export_checked_copy(making.backup(app), password)
        .await
    {
        Ok(bytes) => bytes,
        Err(error) => return failed(copy_failure(&error)),
    };
    let Ok(staged) = stage(app).await?.written(bytes).await else {
        return failed(CopyFailure::Unwritable);
    };
    let name = backup_name(making.made_at_ms, making.utc_offset_minutes);
    progress.reached(BackupStage::Picking);
    let picked = progress.clone();
    let asking = ask(
        app,
        "saveCopy",
        SaveRequest {
            path: staged.path(),
            name: &name,
            progress: copying(move |_| {
                picked.reached(BackupStage::Saving);
            }),
        },
    );
    let reply = PICKERS
        .ask(asking, progress.left(BackupStage::Picking))
        .await?;
    Ok(match reply {
        SaveReply::Saved { provider, folder } => SavedCopy::Saved { provider, folder },
        SaveReply::Cancelled => SavedCopy::Cancelled,
        SaveReply::NameTaken => SavedCopy::Failed {
            failure: CopyFailure::NameTaken,
        },
        SaveReply::PlaceRefused => SavedCopy::Failed {
            failure: CopyFailure::PlaceRefused,
        },
        SaveReply::Failed => SavedCopy::Failed {
            failure: CopyFailure::Unwritable,
        },
    })
}

/// Opens the system's Open picker in the home folder's Backups folder, copies the chosen file into the app's cache once and reads it from there.
pub(super) async fn choose<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
) -> Result<ChosenBackup, IpcError> {
    let working = getting_file(app, BackupSource::File, BackupStage::Picking);
    let chosen = pick(app, library, database_folder, &working).await;
    working.arrived(
        chosen,
        |chosen| BackupWorkOutcome::Chosen { chosen },
        |handle| is_held(app, handle),
    )
}

fn getting_file<R: Runtime>(
    app: &AppHandle<R>,
    source: BackupSource,
    stage: BackupStage,
) -> Working {
    works(app).begin(BackupWorkKind::GettingFile { source }, stage)
}

async fn pick<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    progress: &Progress,
) -> Result<ChosenBackup, IpcError> {
    let staged = stage(app).await?;
    let PickerStart { tree, is_chosen } = own_files::picker_start(database_folder).await;
    let request = ChooseRequest {
        path: staged.path().to_owned(),
        limit: LARGEST_BACKUP_BYTES,
        start_tree: tree,
        starts_in_chosen: is_chosen,
        progress: fetching(progress),
    };
    let (asked, picking) = (app.clone(), progress.clone());
    let copying = async move {
        let asking = ask(&asked, "chooseBackup", request);
        PICKERS
            .ask(asking, picking.left(BackupStage::Picking))
            .await
    };
    let copy = copied(app, staged, progress, copying).await?;
    let from = (BackupSource::File, None);
    chosen_from(app, library, (copy, progress), from).await
}

/// Reads a backup Recent lists, which this device recorded writing, the way a chosen file is read.
pub(super) async fn choose_recent<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    id: &RecentId,
) -> Result<ChosenBackup, IpcError> {
    let source = BackupSource::Recent { id: id.clone() };
    let working = getting_file(app, source, BackupStage::GettingFile);
    let chosen = read_recent(app, library, database_folder, (id, &working)).await;
    working.arrived(
        chosen,
        |chosen| BackupWorkOutcome::Chosen { chosen },
        |handle| is_held(app, handle),
    )
}

async fn read_recent<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    (id, progress): (&RecentId, &Progress),
) -> Result<ChosenBackup, IpcError> {
    let Some((kept, kind)) = own_files::recorded(database_folder, id).await else {
        return Ok(ChosenBackup::Refused {
            refusal: Refusal::Unreadable,
        });
    };
    let copy = copy_recorded(app, database_folder, &kept, progress).await?;
    let trusted = (kind == RecentKind::BeforeRestoring && kept.digest.is_some()).then_some(kept);
    let source = BackupSource::Recent { id: id.clone() };
    chosen_from(app, library, (copy, progress), (source, trusted)).await
}

/// Reads the newest backup an earlier install left in the home folder that opens, the way a chosen file is read.
pub(super) async fn choose_home_backup<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    unreadable: &[String],
) -> Result<HomeBackupChosen, IpcError> {
    let working = getting_file(
        app,
        BackupSource::Home { older_day: None },
        BackupStage::GettingFile,
    );
    let chosen = read_newest_at_home(app, library, unreadable, &working).await;
    working.arrived(
        chosen,
        |home| BackupWorkOutcome::ChosenAtHome { home },
        |handle| is_held(app, handle),
    )
}

async fn read_newest_at_home<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    unreadable: &[String],
    progress: &Progress,
) -> Result<HomeBackupChosen, IpcError> {
    let left = left_in_home(app).await?;
    newest_that_opens(left, unreadable, |left, older_day| async move {
        let staged = stage(app).await?;
        progress.reached(BackupStage::GettingFile);
        let place = (BackupPlace::HomeBackups, left.tree, left.file);
        let copy = copy_from_folder(app, place, staged, progress).await?;
        let source = BackupSource::Home { older_day };
        chosen_from(app, library, (copy, progress), (source, None)).await
    })
    .await
}

async fn copy_from_folder<R: Runtime>(
    app: &AppHandle<R>,
    (place, tree, file): (BackupPlace, String, String),
    staged: Staged,
    progress: &Progress,
) -> Result<CopiedFile, IpcError> {
    let request = ReadRequest {
        tree,
        is_chosen: place == BackupPlace::ChosenFolder,
        file,
        path: staged.path().to_owned(),
        limit: LARGEST_BACKUP_BYTES,
        progress: fetching(progress),
    };
    let asked = app.clone();
    let copying = async move { ask(&asked, "readBackup", request).await };
    copied(app, staged, progress, copying).await
}

async fn copy_recorded<R: Runtime>(
    app: &AppHandle<R>,
    database_folder: &Path,
    kept: &KeptBackup,
    progress: &Progress,
) -> Result<CopiedFile, IpcError> {
    let staged = stage(app).await?;
    if let Some(tree) = kept.folder.clone() {
        let place = (kept.place, tree, kept.file.clone());
        return copy_from_folder(app, place, staged, progress).await;
    }
    let file = database_folder.join(PRIVATE_FOLDER).join(&kept.file);
    let copy = copy_of(file, staged, progress).await;
    Ok(copy.map(|(is_copied, staged)| {
        let reply = if is_copied {
            CopyReply::Copied
        } else {
            CopyReply::Failed
        };
        (reply, staged)
    }))
}

enum CopiedBackup {
    Opened(LibraryBackup),
    SafetyCopy(LibraryBackup),
    Sealed,
    Refused(Refusal),
}

/// Reads a copied backup and holds it unless the work is cancelled by then, letting go of any chosen before first, so two are never in memory at once.
async fn chosen_from<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    (copy, progress): (CopiedFile, &Progress),
    (source, trusted): (BackupSource, Option<KeptBackup>),
) -> Result<ChosenBackup, IpcError> {
    let refused = |refusal| Ok(ChosenBackup::Refused { refusal });
    let Some((copied, staged)) = copy else {
        return Ok(ChosenBackup::Cancelled);
    };
    match copied {
        CopyReply::Copied => {}
        CopyReply::Cancelled => return Ok(ChosenBackup::Cancelled),
        CopyReply::TooLarge => return refused(Refusal::NotABackup),
        CopyReply::Failed => return refused(Refusal::Unreadable),
    }
    with_chosen(app, Chosen::forget_all);
    forget_let_go(app);
    let read = read_unless_cancelled(staged, progress, move |staged, is_stopped| match trusted {
        Some(kept) => match staged.read_safety(&kept, is_stopped) {
            Ok(backup) => CopiedBackup::SafetyCopy(backup),
            Err(refusal) => CopiedBackup::Refused(refusal),
        },
        None => match staged.read(None, is_stopped) {
            Ok(backup) => CopiedBackup::Opened(backup),
            Err(error) if error.backup_refusal() == Some(BackupRefusal::NeedsPassword) => {
                CopiedBackup::Sealed
            }
            Err(error) => CopiedBackup::Refused(refusal_of(&error)),
        },
    })
    .await
    .map_err(|error| IpcError::internal(&error))?;
    let Some((read, staged)) = read else {
        return Ok(ChosenBackup::GivenUp);
    };
    let handle = new_handle()?;
    match read {
        CopiedBackup::Opened(backup) => {
            let preview = library.restore_preview(&backup).await?;
            let arrived = Arrived {
                backup,
                preview: preview.clone(),
                source,
            };
            hold(app, handle.clone(), Choice::Opened(arrived));
            Ok(ChosenBackup::Preview { handle, preview })
        }
        CopiedBackup::SafetyCopy(backup) => {
            let preview = library.restore_preview(&backup).await?;
            let arrived = Arrived {
                backup,
                preview: preview.clone(),
                source,
            };
            hold(app, handle.clone(), Choice::SafetyCopy(arrived));
            Ok(ChosenBackup::SafetyCopy { handle, preview })
        }
        CopiedBackup::Sealed => {
            let sealed = SealedFile { staged, source };
            hold(app, handle.clone(), Choice::Sealed(sealed));
            Ok(ChosenBackup::NeedsPassword { handle })
        }
        CopiedBackup::Refused(refusal) => refused(refusal),
    }
}

/// Opens the sealed backup `handle` names with its password, unless it is let go of meanwhile, which ends the reading and holds nothing.
pub(super) async fn open_sealed<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    handle: String,
    password: String,
) -> Result<OpenedBackup, IpcError> {
    let Some((choice, is_let_go)) =
        with_chosen(app, |chosen| chosen.take_to_open(&handle, Instant::now())).flatten()
    else {
        return Ok(OpenedBackup::Expired);
    };
    let hold_again = |choice: Choice<Arrived, SealedFile>| {
        with_chosen(app, |chosen| {
            chosen.put_back_tried(handle.clone(), choice, &is_let_go, Instant::now());
        });
        expire_later(app);
    };
    let SealedFile { staged, source } = match choice {
        Choice::Opened(arrived) => {
            let preview = library.restore_preview(&arrived.backup).await;
            hold_again(Choice::Opened(arrived));
            return Ok(OpenedBackup::Preview {
                handle,
                preview: preview?,
            });
        }
        safety @ Choice::SafetyCopy(_) => {
            hold_again(safety);
            return Ok(OpenedBackup::Expired);
        }
        Choice::Sealed(sealed) => sealed,
    };
    let password = match BackupPassword::new(password) {
        Ok(password) => password,
        Err(error) => {
            hold_again(Choice::Sealed(SealedFile { staged, source }));
            return Ok(not_opened(&LibraryError::from(error)));
        }
    };
    let was_let_go = Arc::clone(&is_let_go);
    let (read, staged) = tauri::async_runtime::spawn_blocking(move || {
        let is_stopped = || was_let_go.load(Ordering::Relaxed);
        (staged.read(Some(&password), &is_stopped), staged)
    })
    .await
    .map_err(|error| IpcError::internal(&error))?;
    match read {
        Ok(backup) => {
            drop(staged);
            let preview = library.restore_preview(&backup).await?;
            let arrived = Arrived {
                backup,
                preview: preview.clone(),
                source,
            };
            hold_again(Choice::Opened(arrived));
            Ok(OpenedBackup::Preview { handle, preview })
        }
        Err(error) => {
            let ended = not_opened(&error);
            if !matches!(ended, OpenedBackup::Refused { .. }) {
                hold_again(Choice::Sealed(SealedFile { staged, source }));
            }
            Ok(ended)
        }
    }
}

/// Restores the chosen backup after writing a safety copy of the library where automatic backups go, deleting that copy again when the restore fails; the first launch keeps none of a library still holding nothing. An error of the app's own is answered with what the library's mark tells.
pub(super) async fn restore<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    handle: String,
) -> Result<RestoreOutcome, IpcError> {
    let database_folder = &app.state::<crate::storage::StoragePlaces>().database_folder;
    match take(app, &handle) {
        Some(Choice::Opened(arrived)) => {
            let is_first_launch = !library.first_launch_finished().await.unwrap_or(true);
            let kind = BackupWorkKind::Restoring {
                source: arrived.source.clone(),
                previewed: Some(Previewed {
                    handle: handle.clone(),
                    preview: arrived.preview.clone(),
                }),
            };
            let stage = if is_first_launch {
                BackupStage::Restoring
            } else {
                BackupStage::KeepingCopy
            };
            let working = works(app).begin(kind, stage);
            let restoring = Box::pin(restore_arrived(
                app,
                library,
                (handle, arrived),
                (is_first_launch, &working),
            ));
            let answer = match noted::run(library, database_folder, &working, restoring).await {
                Ok(outcome) => Ok(outcome),
                Err(stopped) => settle_stopped(app, library, stopped)
                    .await
                    .map(BackupWorkOutcome::restore_answer),
            };
            working.answered(answer, |outcome| BackupWorkOutcome::RestoreEnded {
                outcome,
            })
        }
        Some(Choice::SafetyCopy(arrived)) => {
            let kind = BackupWorkKind::Undoing {
                previewed: Some(Previewed {
                    handle,
                    preview: arrived.preview,
                }),
            };
            let working = works(app).begin(kind, BackupStage::Restoring);
            let undoing = Box::pin(undo_parsed(app, library, arrived.backup, &working));
            let answer = match noted::run(library, database_folder, &working, undoing).await {
                Ok(undone) => Ok(undone.into()),
                Err(stopped) => settle_stopped(app, library, stopped)
                    .await
                    .map(BackupWorkOutcome::restore_answer),
            };
            working.answered(answer, |outcome| BackupWorkOutcome::RestoreEnded {
                outcome,
            })
        }
        Some(sealed @ Choice::Sealed(_)) => {
            put_back(app, handle, sealed);
            Ok(RestoreOutcome::Expired)
        }
        None => Ok(RestoreOutcome::Expired),
    }
}

async fn restore_arrived<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    (handle, arrived): (String, Arrived),
    (is_first_launch, progress): (bool, &Progress),
) -> RestoreOutcome {
    let Arrived {
        backup,
        preview,
        source,
    } = arrived;
    let kept_back = |backup: LibraryBackup| {
        let arrived = Arrived {
            backup,
            preview: preview.clone(),
            source: source.clone(),
        };
        put_back(app, handle.clone(), Choice::Opened(arrived));
    };
    let Ok(making) = making(app).await else {
        kept_back(backup);
        return RestoreOutcome::SafetyCopyNotKept {
            failure: FailureKind::Crashed,
        };
    };
    let places = app.state::<crate::storage::StoragePlaces>();
    let restored = noted::restore(
        library,
        &places.database_folder,
        progress,
        (backup, making.backup(app)),
        source.older_day().map(str::to_owned),
        |copy| async move {
            if is_first_launch && holds_nothing(&copy.bytes) {
                return Ok(None);
            }
            progress.reached(BackupStage::KeepingCopy);
            keep_safety_copy(app, copy.bytes).await.map(Some)
        },
    )
    .await;
    match restored {
        Ok(restored) => tell_restored(app, library, restored).await,
        Err(RestoreRefused::BookOpen(backup)) => {
            kept_back(*backup);
            RestoreOutcome::BookOpen
        }
        Err(RestoreRefused::NotExported(error, backup)) => {
            tracing::warn!(error = %omnileaf_engine::describe_error(&error), "read the library for a safety copy");
            kept_back(*backup);
            RestoreOutcome::SafetyCopyNotKept {
                failure: FailureKind::Unwritable,
            }
        }
        Err(RestoreRefused::NotKept(failure, backup)) => {
            kept_back(*backup);
            RestoreOutcome::SafetyCopyNotKept { failure }
        }
        Err(RestoreRefused::Failed(error, copy)) => {
            tracing::warn!(error = %omnileaf_engine::describe_error(&error), "restore a backup");
            drop_unused(app, copy.into_iter().collect()).await;
            RestoreOutcome::Failed
        }
    }
}

/// Remembers the folders a restore named and says how it ended.
async fn tell_restored<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    restored: Restored<Option<KeptBackup>>,
) -> RestoreOutcome {
    let places = app.state::<crate::storage::StoragePlaces>();
    super::restored_outcome(
        restored,
        |named| async {
            places
                .change_restored_folders(move |stored| {
                    *stored = RestoredFolders::named(named);
                })
                .await
        },
        |named| async move { library.folders_to_link(&named).await },
        library.tells_counts(),
    )
    .await
}

async fn forget_restored_folders<R: Runtime>(app: &AppHandle<R>) {
    drop(
        app.state::<crate::storage::StoragePlaces>()
            .change_restored_folders(|stored| *stored = RestoredFolders::default())
            .await,
    );
}

/// Finds how a restore or an Undo ended that the app was closed in or before telling of, so its result is listed before any page asks: a library that was replaced is told as it would have been then. One that changed nothing is listed once the copy written for it is deleted, which is asked of the Android side and so cannot hold up the launch.
pub(crate) async fn settle_untold(app: &AppHandle, library: &Library, works: &BackupWorks) {
    omnileaf_backup_job::follow_automatic_runs(lists_automatic_runs(works.clone()));
    let noting = noted::NOTING.lock().await;
    let places = app.state::<crate::storage::StoragePlaces>();
    let Some((mark, untold)) = noted::untold(library, &places.database_folder).await else {
        return;
    };
    let kind = match &untold {
        Untold::Restored { older_day, .. } => BackupWorkKind::Restoring {
            source: BackupSource::noted(older_day.clone()),
            previewed: None,
        },
        Untold::RestoreNotFinished { .. } | Untold::RestoreFailed { .. } => {
            BackupWorkKind::Restoring {
                source: BackupSource::File,
                previewed: None,
            }
        }
        Untold::Undone | Untold::UndoNotFinished | Untold::UndoFailed => {
            BackupWorkKind::Undoing { previewed: None }
        }
    };
    let works = works.clone();
    let list = move |outcome| works.settled_at_launch(kind, mark, outcome);
    let (unused_copies, outcome) = match untold {
        Untold::RestoreNotFinished { unused_copies } => {
            (unused_copies, BackupWorkOutcome::NotFinished)
        }
        Untold::RestoreFailed { unused_copies } => (unused_copies, RESTORE_FAILED),
        untold => {
            list(settled(app, library, untold).await);
            return;
        }
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _noting = noting;
        let are_dropped = drop_unused(&app, unused_copies).await;
        list(outcome.once_dropped(are_dropped, false));
    });
}

/// Says how a restore or an Undo ended whose command stopped on an error of the app's own, or answers an error while that can't be settled, which leaves its note for the next launch.
async fn settle_stopped<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    stopped: Option<Untold>,
) -> Result<BackupWorkOutcome, IpcError> {
    let outcome = match stopped {
        Some(untold) => settled(app, library, untold).await,
        None => BackupWorkOutcome::Broke,
    };
    match outcome {
        BackupWorkOutcome::Broke => Err(IpcError::internal(&io::Error::other(
            "a restore stopped before its end could be settled",
        ))),
        outcome => Ok(outcome),
    }
}

const RESTORE_FAILED: BackupWorkOutcome = BackupWorkOutcome::RestoreEnded {
    outcome: RestoreOutcome::Failed,
};

/// Does what is left of a restore or an Undo that nobody was told the end of and says how it ended.
async fn settled<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    untold: Untold,
) -> BackupWorkOutcome {
    match untold {
        Untold::Restored { restored, .. } => BackupWorkOutcome::RestoreEnded {
            outcome: tell_restored(app, library, restored).await,
        },
        Untold::Undone => {
            forget_restored_folders(app).await;
            BackupWorkOutcome::UndoEnded {
                outcome: UndoOutcome::Undone,
            }
        }
        Untold::RestoreNotFinished { unused_copies } => {
            BackupWorkOutcome::NotFinished.once_dropped(drop_unused(app, unused_copies).await, true)
        }
        Untold::RestoreFailed { unused_copies } => {
            RESTORE_FAILED.once_dropped(drop_unused(app, unused_copies).await, true)
        }
        Untold::UndoNotFinished => BackupWorkOutcome::NotFinished,
        Untold::UndoFailed => BackupWorkOutcome::UndoEnded {
            outcome: UndoOutcome::Failed,
        },
    }
}

/// Deletes the copies written for a restore that changed nothing, which would undo nothing, answering whether each was let go of.
async fn drop_unused<R: Runtime>(app: &AppHandle<R>, unused_copies: Vec<KeptBackup>) -> bool {
    for copy in unused_copies {
        let dropped = folder_request(app, &FolderRequest::DropBeforeRestore { copy }).await;
        if !matches!(dropped, Ok(FolderReply::Dropped)) {
            tracing::warn!("delete the copy written for a restore that changed nothing");
            return false;
        }
    }
    true
}

async fn keep_safety_copy<R: Runtime>(
    app: &AppHandle<R>,
    copy: Vec<u8>,
) -> Result<KeptBackup, FailureKind> {
    let staged = stage(app).await.map_err(|_| FailureKind::Unwritable)?;
    let staged = staged.written(copy).await.map_err(|error| {
        if error.kind() == io::ErrorKind::StorageFull {
            FailureKind::OutOfSpace
        } else {
            FailureKind::Unwritable
        }
    })?;
    let request = FolderRequest::KeepBeforeRestore {
        staged: staged.path().to_owned(),
    };
    match folder_request(app, &request).await {
        Ok(FolderReply::Kept { copy }) => Ok(copy),
        Ok(FolderReply::NotKept { failure }) => Err(failure),
        Ok(_) => Err(FailureKind::Crashed),
        Err(_) => Err(FailureKind::Unwritable),
    }
}

/// Restores the safety copy a restore wrote, exactly as it was, without writing another.
pub(super) async fn undo<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    safety_copy: &SafetyCopyId,
) -> Result<UndoOutcome, IpcError> {
    let kind = BackupWorkKind::Undoing { previewed: None };
    let working = works(app).begin(kind, BackupStage::GettingFile);
    let undoing = Box::pin(read_and_undo(
        app,
        library,
        database_folder,
        (safety_copy, &working),
    ));
    let answer = match noted::run(library, database_folder, &working, undoing).await {
        Ok(undone) => Ok(undone),
        Err(stopped) => settle_stopped(app, library, stopped)
            .await
            .map(|outcome| outcome.undo_answer()),
    };
    working.answered(answer, |outcome| BackupWorkOutcome::UndoEnded { outcome })
}

/// Answers failed whatever goes wrong before the library is touched, since nothing changed then.
async fn read_and_undo<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    (safety_copy, progress): (&SafetyCopyId, &Progress),
) -> UndoOutcome {
    let Some(kept) = own_files::recorded_safety_copy(database_folder, safety_copy).await else {
        return UndoOutcome::Failed;
    };
    let Ok(Some((CopyReply::Copied, staged))) =
        copy_recorded(app, database_folder, &kept, progress).await
    else {
        return UndoOutcome::Failed;
    };
    let read =
        tauri::async_runtime::spawn_blocking(move || staged.read_safety(&kept, &|| false)).await;
    let Ok(Ok(backup)) = read else {
        return UndoOutcome::Failed;
    };
    undo_parsed(app, library, backup, progress).await
}

async fn undo_parsed<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    backup: LibraryBackup,
    progress: &Progress,
) -> UndoOutcome {
    let places = app.state::<crate::storage::StoragePlaces>();
    match noted::undo(library, &places.database_folder, progress, backup).await {
        Ok(()) => {
            forget_restored_folders(app).await;
            UndoOutcome::Undone
        }
        Err(error) if error.is_book_open() => UndoOutcome::BookOpen,
        Err(error) => {
            tracing::warn!(error = %omnileaf_engine::describe_error(&error), "undo a restore");
            UndoOutcome::Failed
        }
    }
}

fn new_handle() -> Result<String, IpcError> {
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|error| IpcError::internal(&error))?;
    Ok(format!("{:032x}", u128::from_be_bytes(random)))
}

fn with_chosen<R: Runtime, T>(
    app: &AppHandle<R>,
    act: impl FnOnce(&mut Chosen<Arrived, SealedFile>) -> T,
) -> Option<T> {
    let chosen = app.try_state::<ChosenBackups>()?;
    let mut chosen = chosen.lock().ok()?;
    Some(act(&mut chosen))
}

fn take<R: Runtime>(app: &AppHandle<R>, handle: &str) -> Option<Choice<Arrived, SealedFile>> {
    with_chosen(app, |chosen| chosen.take(handle, Instant::now())).flatten()
}

/// Holds a backup taken for a step that changed nothing again, and lets go of it once it goes untouched for as long as one is kept.
fn put_back<R: Runtime>(app: &AppHandle<R>, handle: String, choice: Choice<Arrived, SealedFile>) {
    with_chosen(app, |chosen| {
        chosen.put_back(handle, choice, Instant::now());
    });
    expire_later(app);
}

/// Holds a chosen backup and lets go of it once it has gone untouched for as long as one is kept, so its memory and copied file never outlive the preview.
fn hold<R: Runtime>(app: &AppHandle<R>, handle: String, choice: Choice<Arrived, SealedFile>) {
    with_chosen(app, |chosen| chosen.hold(handle, choice, Instant::now()));
    expire_later(app);
}

fn expire_later<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(KEPT_FOR).await;
        with_chosen(&app, |chosen| chosen.forget_stale(Instant::now()));
        forget_let_go(&app);
    });
}

/// Forgets the result of getting a backup that is no longer held, whose preview could restore nothing.
fn forget_let_go<R: Runtime>(app: &AppHandle<R>) {
    works(app).forget_let_go(|handle| is_held(app, handle));
}

fn is_held<R: Runtime>(app: &AppHandle<R>, handle: &str) -> bool {
    with_chosen(app, |chosen| chosen.holds(handle)).unwrap_or(false)
}

/// The store the commands hold their one chosen backup in.
pub(crate) fn chosen_backups() -> ChosenBackups {
    Mutex::default()
}

/// The files backup work has in the app's cache.
pub(crate) fn transfers() -> Transfers {
    Transfers::default()
}
