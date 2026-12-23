use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};

use omnileaf_backup_job::{
    BackUpNow, FailureKind, FolderReply, FolderRequest, KeptBackup, LeftInHome, PRIVATE_FOLDER,
    RecentBackup, RecentId, RecentKind, RestoredFolders, backup_name, recorded_safety_copy,
    recorded_with_kind,
};
use omnileaf_engine::{
    BackupMaking, BackupPassword, BackupRefusal, Library, LibraryBackup, LibraryError,
    RestoreRefused, read_home_tree,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use super::{
    ChosenBackup, CopyFailure, OpenedBackup, Refusal, RestoreOutcome, SafetyCopyId, SavedCopy,
    UndoOutcome,
    chosen::{Choice, Chosen, KEPT_FOR},
    copy_failure, holds_nothing, kept_for_another_try, refusal_of,
};
use crate::{automatic_backups::ask, ipc_error::IpcError, own_places::cache_folder};

const TRANSFERS: &str = "backup-transfers";
/// Larger than the largest file a backup's format allows, a sealed one with every chunk it may hold, so a reader refuses any file past it unread.
const LARGEST_BACKUP_BYTES: u64 = 300 * 1024 * 1024;

type ChosenBackups = Mutex<Chosen<LibraryBackup, Staged>>;

/// A file copied into the app's cache for one step, deleted when dropped.
pub(crate) struct Staged(PathBuf);

impl Drop for Staged {
    fn drop(&mut self) {
        drop(fs::remove_file(&self.0));
    }
}

impl Staged {
    fn new<R: Runtime>(app: &AppHandle<R>) -> Result<Self, IpcError> {
        let folder = cache_folder(app, None)
            .map_err(|error| IpcError::internal(&error))?
            .join(TRANSFERS);
        fs::create_dir_all(&folder).map_err(|error| IpcError::internal(&error))?;
        Ok(Self(folder.join(new_handle()?)))
    }

    fn read(&self, password: Option<&BackupPassword>) -> Result<LibraryBackup, LibraryError> {
        let file = File::open(&self.0).map_err(|error| LibraryError::FolderUnreadable {
            path: self.0.clone(),
            source: error,
        })?;
        let file = io::BufReader::new(file);
        match password {
            Some(password) => LibraryBackup::read_with_password(file, password),
            None => LibraryBackup::read(file),
        }
    }
    fn read_safety(&self, kept: &KeptBackup) -> Result<LibraryBackup, Refusal> {
        let file = File::open(&self.0).map_err(|_| Refusal::Unreadable)?;
        super::read_checked_safety_copy(io::BufReader::new(file), kept)
    }
}

/// Lets go of the chosen backup and every copied file, as the page that chose it is reloaded or closed; the folder is found off the UI thread, since finding it asks the Android side, which answers only on that thread.
pub(crate) fn expire_choices<R: Runtime>(app: &AppHandle<R>) {
    if let Some(chosen) = app.try_state::<ChosenBackups>()
        && let Ok(mut chosen) = chosen.lock()
    {
        chosen.forget_all();
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(cache) = cache_folder(&app, None) {
            drop(fs::remove_dir_all(cache.join(TRANSFERS)));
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
struct ChooseRequest<'a> {
    path: &'a Path,
    limit: u64,
    start_tree: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadRequest<'a> {
    tree: &'a str,
    file: &'a str,
    path: &'a Path,
    limit: u64,
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum CopyReply {
    Copied,
    Cancelled,
    TooLarge,
    Failed,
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

/// The newest backup an earlier install left in the home folder's Backups folder.
pub(super) async fn left_in_home<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<Option<LeftInHome>, IpcError> {
    match folder_request(app, &FolderRequest::LeftInHome).await? {
        FolderReply::LeftInHome { backup } => Ok(backup),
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
    let staged = Staged::new(app)?;
    if fs::write(&staged.0, bytes).is_err() {
        return failed(CopyFailure::Unwritable);
    }
    let name = backup_name(making.made_at_ms, making.utc_offset_minutes);
    let reply = ask(
        app,
        "saveCopy",
        SaveRequest {
            path: &staged.0,
            name: &name,
        },
    )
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
    let staged = Staged::new(app)?;
    let start_tree = read_home_tree(database_folder).ok().flatten();
    let copied: CopyReply = ask(
        app,
        "chooseBackup",
        ChooseRequest {
            path: &staged.0,
            limit: LARGEST_BACKUP_BYTES,
            start_tree,
        },
    )
    .await?;
    chosen_from(app, library, (copied, staged), None).await
}

/// Reads a backup Recent lists, which this device recorded writing, the way a chosen file is read.
pub(super) async fn choose_recent<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    database_folder: &Path,
    id: &RecentId,
) -> Result<ChosenBackup, IpcError> {
    let Some((kept, kind)) = recorded_with_kind(database_folder, id) else {
        return Ok(ChosenBackup::Refused {
            refusal: Refusal::Unreadable,
        });
    };
    let (copied, staged) = copy_recorded(app, database_folder, &kept).await?;
    let trusted = (kind == RecentKind::BeforeRestoring && kept.digest.is_some()).then_some(kept);
    chosen_from(app, library, (copied, staged), trusted).await
}

/// Reads the newest backup an earlier install left in the home folder, the way a chosen file is read.
pub(super) async fn choose_home_backup<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
) -> Result<ChosenBackup, IpcError> {
    let Some(left) = left_in_home(app).await? else {
        return Ok(ChosenBackup::Refused {
            refusal: Refusal::Unreadable,
        });
    };
    let staged = Staged::new(app)?;
    let copied = copy_from_home(app, &left.tree, &left.file, &staged).await?;
    chosen_from(app, library, (copied, staged), None).await
}

async fn copy_from_home<R: Runtime>(
    app: &AppHandle<R>,
    tree: &str,
    file: &str,
    staged: &Staged,
) -> Result<CopyReply, IpcError> {
    ask(
        app,
        "readBackup",
        ReadRequest {
            tree,
            file,
            path: &staged.0,
            limit: LARGEST_BACKUP_BYTES,
        },
    )
    .await
}

async fn copy_recorded<R: Runtime>(
    app: &AppHandle<R>,
    database_folder: &Path,
    kept: &KeptBackup,
) -> Result<(CopyReply, Staged), IpcError> {
    let staged = Staged::new(app)?;
    let copied = if let Some(tree) = kept.folder.as_deref() {
        copy_from_home(app, tree, &kept.file, &staged).await?
    } else {
        let file = database_folder.join(PRIVATE_FOLDER).join(&kept.file);
        if fs::copy(file, &staged.0).is_ok() {
            CopyReply::Copied
        } else {
            CopyReply::Failed
        }
    };
    Ok((copied, staged))
}

enum CopiedBackup {
    Opened(LibraryBackup),
    SafetyCopy(LibraryBackup),
    Sealed,
    Refused(Refusal),
}

/// Reads a copied backup and holds it, letting go of any chosen before first, so two are never in memory at once.
async fn chosen_from<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    (copied, staged): (CopyReply, Staged),
    trusted: Option<KeptBackup>,
) -> Result<ChosenBackup, IpcError> {
    let refused = |refusal| Ok(ChosenBackup::Refused { refusal });
    match copied {
        CopyReply::Copied => {}
        CopyReply::Cancelled => return Ok(ChosenBackup::Cancelled),
        CopyReply::TooLarge => return refused(Refusal::NotABackup),
        CopyReply::Failed => return refused(Refusal::Unreadable),
    }
    with_chosen(app, Chosen::forget_all);
    let (read, staged) = tauri::async_runtime::spawn_blocking(move || {
        let read = match trusted {
            Some(kept) => match staged.read_safety(&kept) {
                Ok(backup) => CopiedBackup::SafetyCopy(backup),
                Err(refusal) => CopiedBackup::Refused(refusal),
            },
            None => match staged.read(None) {
                Ok(backup) => CopiedBackup::Opened(backup),
                Err(error) if error.backup_refusal() == Some(BackupRefusal::NeedsPassword) => {
                    CopiedBackup::Sealed
                }
                Err(error) => CopiedBackup::Refused(refusal_of(&error)),
            },
        };
        (read, staged)
    })
    .await
    .map_err(|error| IpcError::internal(&error))?;
    let handle = new_handle()?;
    match read {
        CopiedBackup::Opened(backup) => {
            let preview = library.restore_preview(&backup).await?;
            hold(app, handle.clone(), Choice::Opened(backup));
            Ok(ChosenBackup::Preview { handle, preview })
        }
        CopiedBackup::SafetyCopy(backup) => {
            let preview = library.restore_preview(&backup).await?;
            hold(app, handle.clone(), Choice::SafetyCopy(backup));
            Ok(ChosenBackup::SafetyCopy { handle, preview })
        }
        CopiedBackup::Sealed => {
            hold(app, handle.clone(), Choice::Sealed(staged));
            Ok(ChosenBackup::NeedsPassword { handle })
        }
        CopiedBackup::Refused(refusal) => refused(refusal),
    }
}

pub(super) async fn open_sealed<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    handle: String,
    password: String,
) -> Result<OpenedBackup, IpcError> {
    let Some(choice) = take(app, &handle) else {
        return Ok(OpenedBackup::Expired);
    };
    let staged = match choice {
        Choice::Opened(backup) => {
            let preview = library.restore_preview(&backup).await;
            put_back(app, handle.clone(), Choice::Opened(backup));
            return Ok(OpenedBackup::Preview {
                handle,
                preview: preview?,
            });
        }
        safety @ Choice::SafetyCopy(_) => {
            put_back(app, handle, safety);
            return Ok(OpenedBackup::Expired);
        }
        Choice::Sealed(staged) => staged,
    };
    let password = match BackupPassword::new(password) {
        Ok(password) => password,
        Err(error) => {
            put_back(app, handle, Choice::Sealed(staged));
            return Ok(
                kept_for_another_try(&LibraryError::from(error)).unwrap_or(OpenedBackup::Damaged)
            );
        }
    };
    let (read, staged) =
        tauri::async_runtime::spawn_blocking(move || (staged.read(Some(&password)), staged))
            .await
            .map_err(|error| IpcError::internal(&error))?;
    match read {
        Ok(backup) => {
            drop(staged);
            let preview = library.restore_preview(&backup).await;
            put_back(app, handle.clone(), Choice::Opened(backup));
            Ok(OpenedBackup::Preview {
                handle,
                preview: preview?,
            })
        }
        Err(error) => Ok(match kept_for_another_try(&error) {
            Some(outcome) => {
                put_back(app, handle, Choice::Sealed(staged));
                outcome
            }
            None => OpenedBackup::Damaged,
        }),
    }
}

/// Restores the chosen backup after writing a safety copy of the library where automatic backups go, deleting that copy again when the restore fails; the first launch keeps none of a library still holding nothing.
pub(super) async fn restore<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    handle: String,
) -> Result<RestoreOutcome, IpcError> {
    let backup = match take(app, &handle) {
        Some(Choice::Opened(backup)) => backup,
        Some(Choice::SafetyCopy(backup)) => {
            return Ok(match undo_parsed(app, library, backup).await {
                UndoOutcome::Undone => RestoreOutcome::Undone,
                UndoOutcome::BookOpen => RestoreOutcome::BookOpen,
                UndoOutcome::Failed => RestoreOutcome::Failed,
            });
        }
        Some(sealed @ Choice::Sealed(_)) => {
            put_back(app, handle, sealed);
            return Ok(RestoreOutcome::Expired);
        }
        None => return Ok(RestoreOutcome::Expired),
    };
    let making = match making(app).await {
        Ok(making) => making,
        Err(error) => {
            put_back(app, handle, Choice::Opened(backup));
            return Err(error);
        }
    };
    let is_first_launch = !library.first_launch_finished().await.unwrap_or(true);
    let restored = library
        .restore_backup_keeping(backup, making.backup(app), |copy| async move {
            if is_first_launch && holds_nothing(&copy) {
                return Ok(None);
            }
            keep_safety_copy(app, copy).await.map(Some)
        })
        .await;
    let kept_back =
        |backup: Box<LibraryBackup>| put_back(app, handle.clone(), Choice::Opened(*backup));
    match restored {
        Ok(restored) => {
            let places = app.state::<crate::storage::StoragePlaces>();
            Ok(super::restored_outcome(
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
            .await)
        }
        Err(RestoreRefused::BookOpen(backup)) => {
            kept_back(backup);
            Ok(RestoreOutcome::BookOpen)
        }
        Err(RestoreRefused::NotExported(error, backup)) => {
            tracing::warn!(error = %omnileaf_engine::describe_error(&error), "read the library for a safety copy");
            kept_back(backup);
            Ok(RestoreOutcome::SafetyCopyNotKept {
                failure: FailureKind::Unwritable,
            })
        }
        Err(RestoreRefused::NotKept(failure, backup)) => {
            kept_back(backup);
            Ok(RestoreOutcome::SafetyCopyNotKept { failure })
        }
        Err(RestoreRefused::Failed(error, copy)) => {
            tracing::warn!(error = %omnileaf_engine::describe_error(&error), "restore a backup");
            if let Some(copy) = copy {
                drop(folder_request(app, &FolderRequest::DropBeforeRestore { copy }).await);
            }
            Ok(RestoreOutcome::Failed)
        }
    }
}

async fn keep_safety_copy<R: Runtime>(
    app: &AppHandle<R>,
    copy: Vec<u8>,
) -> Result<KeptBackup, FailureKind> {
    let staged = Staged::new(app).map_err(|_| FailureKind::Unwritable)?;
    fs::write(&staged.0, copy).map_err(|error| {
        if error.kind() == io::ErrorKind::StorageFull {
            FailureKind::OutOfSpace
        } else {
            FailureKind::Unwritable
        }
    })?;
    let request = FolderRequest::KeepBeforeRestore {
        staged: staged.0.clone(),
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
    let Some(kept) = recorded_safety_copy(database_folder, &safety_copy.id, &safety_copy.digest)
    else {
        return Ok(UndoOutcome::Failed);
    };
    let (copied, staged) = copy_recorded(app, database_folder, &kept).await?;
    if !matches!(copied, CopyReply::Copied) {
        return Ok(UndoOutcome::Failed);
    }
    let read = tauri::async_runtime::spawn_blocking(move || staged.read_safety(&kept))
        .await
        .map_err(|error| IpcError::internal(&error))?;
    let Ok(backup) = read else {
        return Ok(UndoOutcome::Failed);
    };
    Ok(undo_parsed(app, library, backup).await)
}

async fn undo_parsed<R: Runtime>(
    app: &AppHandle<R>,
    library: &Library,
    backup: LibraryBackup,
) -> UndoOutcome {
    match library.restore_backup(backup).await {
        Ok(()) => {
            drop(
                app.state::<crate::storage::StoragePlaces>()
                    .change_restored_folders(|stored| *stored = RestoredFolders::default())
                    .await,
            );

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
    act: impl FnOnce(&mut Chosen<LibraryBackup, Staged>) -> T,
) -> Option<T> {
    let chosen = app.try_state::<ChosenBackups>()?;
    let mut chosen = chosen.lock().ok()?;
    Some(act(&mut chosen))
}

fn take<R: Runtime>(app: &AppHandle<R>, handle: &str) -> Option<Choice<LibraryBackup, Staged>> {
    with_chosen(app, |chosen| chosen.take(handle, Instant::now())).flatten()
}

/// Holds a backup taken for a step that changed nothing again, and lets go of it once it goes untouched for as long as one is kept.
fn put_back<R: Runtime>(app: &AppHandle<R>, handle: String, choice: Choice<LibraryBackup, Staged>) {
    with_chosen(app, |chosen| {
        chosen.put_back(handle, choice, Instant::now());
    });
    expire_later(app);
}

/// Holds a chosen backup and lets go of it once it has gone untouched for as long as one is kept, so its memory and copied file never outlive the preview.
fn hold<R: Runtime>(app: &AppHandle<R>, handle: String, choice: Choice<LibraryBackup, Staged>) {
    with_chosen(app, |chosen| chosen.hold(handle, choice, Instant::now()));
    expire_later(app);
}

fn expire_later<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(KEPT_FOR).await;
        with_chosen(&app, |chosen| chosen.forget_stale(Instant::now()));
    });
}

/// The store the commands hold their one chosen backup in.
pub(crate) fn chosen_backups() -> ChosenBackups {
    Mutex::default()
}
