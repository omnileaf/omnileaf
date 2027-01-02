//! What the Backups screens call: backing up now, saving a copy, choosing a backup and restoring it with a safety copy to undo it, Recent, and the folders a restore names.

#[cfg(target_os = "android")]
mod android;
#[cfg(any(target_os = "android", test))]
mod chosen;
#[cfg(test)]
#[cfg(target_os = "linux")]
mod held_file;
#[cfg(any(target_os = "android", test))]
mod noted;
pub(crate) mod notice_words;
#[cfg(any(target_os = "android", test))]
pub(crate) mod noticed;
#[cfg(any(target_os = "android", test))]
#[cfg_attr(
    not(any(target_os = "android", target_os = "linux")),
    expect(
        dead_code,
        reason = "used on Android, and tested where a file can be held open"
    )
)]
mod own_files;
#[cfg(any(target_os = "android", test))]
mod transfers;
pub(crate) mod work;

#[cfg(target_os = "android")]
pub(crate) use android::{
    back_up_after_choice, begin_backup, chosen_backups, expire_choices, settle_untold, transfers,
};
use omnileaf_backup_job::{
    BackUpNow, CoversLeftOutShown, FailureKind, FolderToLink, HistoryLeftOutShown, KeptBackup,
    LeftInHome, RecentBackup, RecentId,
};
use omnileaf_engine::{
    BackupFolder, BackupFolderKind, BackupRefusal, BackupSaveFailure, Library, LibraryBackup,
    LibraryError, RecordCounts, RestorePreview, Restored, describe_error,
};
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, State};

use crate::{ipc_error::IpcError, storage::StoragePlaces};

use work::{BackupWorkList, BackupWorks};

/// How saving a copy through the system's Save picker ended.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum SavedCopy {
    Cancelled,
    /// Saved, with the provider's and the folder's names when Android tells them.
    Saved {
        provider: Option<String>,
        folder: Option<String>,
    },
    Failed {
        failure: CopyFailure,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android saves a copy so far")
)]
pub(crate) enum CopyFailure {
    /// The copy could not be made or written, and any document begun for it was deleted.
    Unwritable,
    /// The picked file already holds something and cannot be replaced without risking it, so it was left as it is.
    NameTaken,
    /// The provider does not say whether the picked file holds something, so it was left as it is.
    PlaceRefused,
    /// Sealing the copy needs more memory than this device gives.
    NeedsMoreMemory,
    /// The library holds more than a backup may.
    TooLarge,
    PasswordEmpty,
    PasswordTooLong,
}

/// How choosing a backup to restore ended; a handle names the backup the restore then uses.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum ChosenBackup {
    Cancelled,
    /// Cancelled as its file was checked, before which any backup chosen earlier was let go of.
    GivenUp,
    Refused {
        refusal: Refusal,
    },
    NeedsPassword {
        handle: String,
    },
    Preview {
        handle: String,
        preview: RestorePreview,
    },
    SafetyCopy {
        handle: String,
        preview: RestorePreview,
    },
}

/// The backup taken from the ones an earlier install left in the home folder, with the day in its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HomeBackupChosen {
    /// The file it was read from, by which the page has it left out once its password shows it damaged.
    file: Option<String>,
    made_on: Option<String>,
    /// A newer one there could not be read, so this is not the newest.
    skipped_newer: bool,
    chosen: ChosenBackup,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Refusal {
    NotABackup,
    Damaged,
    FromNewerApp,
    /// The file's key derivation asks for more memory than this device gives.
    NeedsMoreMemory,
    /// The file could not be read from where it is, or is no longer there.
    Unreadable,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl ChosenBackup {
    fn handle(&self) -> Option<&str> {
        match self {
            Self::NeedsPassword { handle }
            | Self::Preview { handle, .. }
            | Self::SafetyCopy { handle, .. } => Some(handle),
            Self::Cancelled | Self::GivenUp | Self::Refused { .. } => None,
        }
    }
}

/// How opening a backup sealed with a password ended; every outcome but a preview, a refusal and an expired handle keeps the backup for another try.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum OpenedBackup {
    Preview {
        handle: String,
        preview: RestorePreview,
    },
    WrongPassword,
    PasswordEmpty,
    PasswordTooLong,
    NeedsMoreMemory,
    /// The backup itself failed once its password was right, and is let go of.
    Refused {
        refusal: Refusal,
    },
    Expired,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SafetyCopyId {
    id: RecentId,
    digest: String,
}

#[cfg(any(target_os = "android", test))]
fn read_checked_safety_copy(
    mut source: impl std::io::Read + std::io::Seek,
    kept: &KeptBackup,
    is_stopped: &dyn Fn() -> bool,
) -> Result<LibraryBackup, Refusal> {
    if !kept
        .matches_safety_copy(&mut source)
        .map_err(|_| Refusal::Unreadable)?
    {
        return Err(Refusal::Damaged);
    }
    source.rewind().map_err(|_| Refusal::Unreadable)?;
    LibraryBackup::read_unless(source, None, is_stopped).map_err(|error| refusal_of(&error))
}

/// How a restore ended; every outcome but a restore and a failure keeps the chosen backup for another try.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum RestoreOutcome {
    /// Restored, with the safety copy Undo restores and the folders the backup names that this library lacks.
    Restored {
        safety_copy: Option<SafetyCopyId>,
        folders_to_link: Vec<FolderToLink>,
        /// The oldest history the safety copy left out to stay within the format's limits, which Undo cannot bring back.
        history_left_out: Option<HistoryLeftOutShown>,
        /// The chosen covers the safety copy left out, which Undo cannot bring back.
        covers_left_out: Option<CoversLeftOutShown>,
    },
    Undone,
    BookOpen,
    /// The handle was let go of: another backup was chosen, the page reloaded or it went untouched too long.
    Expired,
    /// The safety copy could not be written, so nothing was restored.
    SafetyCopyNotKept {
        failure: FailureKind,
    },
    /// The restore rolled back and its safety copy was deleted; the backup must be chosen again.
    Failed,
}

impl From<UndoOutcome> for RestoreOutcome {
    fn from(undone: UndoOutcome) -> Self {
        match undone {
            UndoOutcome::Undone => Self::Undone,
            UndoOutcome::BookOpen => Self::BookOpen,
            UndoOutcome::Failed => Self::Failed,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum UndoOutcome {
    Undone,
    BookOpen,
    /// Nothing changed, and the safety copy stays in Recent.
    Failed,
}

/// The folders the last restored backup named that this library still lacks, for the card that asks for them to be linked again.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FoldersToLink {
    /// This library came from a backup, until that restore is undone.
    pub(crate) restored: bool,
    pub(crate) folders: Vec<FolderToLink>,
    pub(crate) put_off: bool,
}

/// Every piece of backup work under way, with the results nobody was told of yet.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
pub(crate) fn backup_work(works: State<'_, BackupWorks>) -> BackupWorkList {
    works.current()
}

/// Takes the result of a piece of work that ended, answering whether it was still there to take, so only one page ever tells it.
#[tauri::command]
#[specta::specta]
pub(crate) async fn take_backup_result(
    works: State<'_, BackupWorks>,
    places: State<'_, StoragePlaces>,
    id: u32,
) -> Result<bool, IpcError> {
    let taken = works.take(id);
    #[cfg(target_os = "android")]
    if let Some(mark) = taken.as_ref().and_then(work::BackupWork::told_mark) {
        noted::forget(&places.database_folder, mark).await;
    }
    #[cfg(not(target_os = "android"))]
    let _ = places;
    Ok(taken.is_some())
}

/// Stops getting a file somebody chose, answering whether it still could be; once the file is being checked it goes on.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
pub(crate) fn cancel_backup_fetch(works: State<'_, BackupWorks>, id: u32) -> bool {
    works.cancel(id)
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn back_up_now(
    app: AppHandle,
    library: State<'_, Library>,
) -> Result<BackUpNow, IpcError> {
    #[cfg(target_os = "android")]
    return android::back_up_now(&app, &library).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn save_backup_copy(
    app: AppHandle,
    library: State<'_, Library>,
    password: Option<String>,
) -> Result<SavedCopy, IpcError> {
    #[cfg(target_os = "android")]
    return android::save_copy(&app, &library, password).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, password);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn choose_backup(
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
) -> Result<ChosenBackup, IpcError> {
    #[cfg(target_os = "android")]
    return android::choose(&app, &library, &places.database_folder).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, places);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn choose_recent_backup(
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
    id: RecentId,
) -> Result<ChosenBackup, IpcError> {
    #[cfg(target_os = "android")]
    return android::choose_recent(&app, &library, &places.database_folder, &id).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, places, id);
        Err(IpcError::backups_unavailable())
    }
}

/// The day, as `2026-12-20`, of the newest backup an earlier install left in the home folder, when there is one.
#[tauri::command]
#[specta::specta]
pub(crate) async fn home_backup_made_on(app: AppHandle) -> Result<Option<String>, IpcError> {
    #[cfg(target_os = "android")]
    return Ok(android::left_in_home(&app)
        .await?
        .into_iter()
        .next()
        .map(|left| left.made_on));
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err(IpcError::backups_unavailable())
    }
}

/// Chooses the newest backup an earlier install left in the home folder that reads as one, as picking its file would, or answers why the newest was refused when none of those tried does; `unreadable` names the files the page found damaged with their password, which are left out.
#[tauri::command]
#[specta::specta]
pub(crate) async fn choose_home_backup(
    app: AppHandle,
    library: State<'_, Library>,
    unreadable: Vec<String>,
) -> Result<HomeBackupChosen, IpcError> {
    #[cfg(target_os = "android")]
    return android::choose_home_backup(&app, &library, &unreadable).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, unreadable);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn open_sealed_backup(
    app: AppHandle,
    library: State<'_, Library>,
    handle: String,
    password: String,
) -> Result<OpenedBackup, IpcError> {
    #[cfg(target_os = "android")]
    return android::open_sealed(&app, &library, handle, password).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, handle, password);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
#[cfg_attr(
    target_os = "android",
    expect(
        clippy::needless_pass_by_value,
        reason = "Tauri hands command arguments over by value"
    )
)]
pub(crate) fn discard_chosen_backup(app: AppHandle, handle: String) {
    #[cfg(target_os = "android")]
    android::discard(&app, &handle);
    #[cfg(not(target_os = "android"))]
    let _ = (app, handle);
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn restore_backup(
    app: AppHandle,
    library: State<'_, Library>,
    handle: String,
) -> Result<RestoreOutcome, IpcError> {
    #[cfg(target_os = "android")]
    return android::restore(&app, &library, handle).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, handle);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn undo_restore(
    app: AppHandle,
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
    safety_copy: SafetyCopyId,
) -> Result<UndoOutcome, IpcError> {
    #[cfg(target_os = "android")]
    return android::undo(&app, &library, &places.database_folder, &safety_copy).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, library, places, safety_copy);
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn recent_backups(app: AppHandle) -> Result<Vec<RecentBackup>, IpcError> {
    #[cfg(target_os = "android")]
    return android::recent(&app).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err(IpcError::backups_unavailable())
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn folders_to_link(
    library: State<'_, Library>,
    places: State<'_, StoragePlaces>,
) -> Result<FoldersToLink, IpcError> {
    let restored = places.restored_folders();
    Ok(FoldersToLink {
        restored: restored.restored,
        folders: still_to_link(&library, restored.folders).await?,
        put_off: restored.put_off,
    })
}

async fn still_to_link(
    library: &Library,
    named: Vec<FolderToLink>,
) -> Result<Vec<FolderToLink>, LibraryError> {
    let named: Vec<BackupFolder> = named.into_iter().map(linked).collect();
    let missing = library.folders_to_link(&named).await?;
    Ok(missing.into_iter().map(to_link).collect())
}

/// Removes a linked folder with `remove`, after which a backup that named it no longer asks for it, whether or not that could be saved.
pub(crate) async fn removing_a_linked_folder(
    library: &Library,
    places: &StoragePlaces,
    remove: impl Future<Output = Result<(), LibraryError>>,
) -> Result<(), LibraryError> {
    let named = places.restored_folders().folders;
    if named.is_empty() {
        return remove.await;
    }
    let before = still_to_link(library, named.clone()).await?;
    remove.await?;
    let given_up = match still_to_link(library, named).await {
        Ok(now) => places
            .change_restored_folders(move |stored| stored.give_up_removed(&before, &now))
            .await
            .map_err(|error| describe_error(&error)),
        Err(error) => Err(describe_error(&error)),
    };
    if let Err(error) = given_up {
        tracing::warn!(error = %error, "stop asking for a folder removed from the library");
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn put_off_linking_folders(
    places: State<'_, StoragePlaces>,
) -> Result<(), IpcError> {
    places
        .change_restored_folders(|folders| folders.put_off = true)
        .await
        .map_err(|error| IpcError::internal(&error))
}

/// Stops asking for a folder a restored backup named.
#[tauri::command]
#[specta::specta]
pub(crate) async fn give_up_linking_folder(
    places: State<'_, StoragePlaces>,
    folder: FolderToLink,
) -> Result<(), IpcError> {
    places
        .change_restored_folders(move |folders| folders.give_up(&folder))
        .await
        .map_err(|error| IpcError::internal(&error))
}

fn linked(folder: FolderToLink) -> BackupFolder {
    BackupFolder {
        kind: BackupFolderKind::Linked,
        name: folder.name,
        place: folder.place,
    }
}

fn to_link(folder: BackupFolder) -> FolderToLink {
    FolderToLink {
        name: folder.name,
        place: folder.place,
    }
}

/// The linked folders a restored backup names, which alone the card asks for: the home folder is chosen on its own.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
fn linked_folders(folders: Vec<BackupFolder>) -> Vec<FolderToLink> {
    folders
        .into_iter()
        .filter(|folder| folder.kind == BackupFolderKind::Linked)
        .map(to_link)
        .collect()
}

/// What the page is told once a restore committed: nothing after the commit may turn it into a failure, so the folders fall back to every one the backup names, the count of history left out to none, and remembering the folders to nothing.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
async fn restored_outcome<Remembered, Filtered>(
    restored: Restored<Option<KeptBackup>>,
    remember: impl FnOnce(Vec<FolderToLink>) -> Remembered,
    filter: impl FnOnce(Vec<BackupFolder>) -> Filtered,
    tells_counts: impl Future<Output = Result<bool, LibraryError>>,
) -> RestoreOutcome
where
    Remembered: Future<Output = std::io::Result<()>>,
    Filtered: Future<Output = Result<Vec<BackupFolder>, LibraryError>>,
{
    let folders = linked_folders(restored.folders);
    if let Err(error) = remember(folders.clone()).await {
        tracing::warn!(error = %describe_error(&error), "remember the folders a restore named");
    }
    let named = folders.iter().cloned().map(linked).collect();
    let folders_to_link = match filter(named).await {
        Ok(missing) => missing.into_iter().map(to_link).collect(),
        Err(error) => {
            tracing::warn!(error = %describe_error(&error), "match a restore's folders with the library's");
            folders
        }
    };
    let tells_counts = tells_counts.await.unwrap_or(false);
    RestoreOutcome::Restored {
        safety_copy: restored.kept.and_then(|kept| {
            Some(SafetyCopyId {
                id: RecentId {
                    place: kept.place,
                    file: kept.file,
                },
                digest: kept.digest?,
            })
        }),
        folders_to_link,
        history_left_out: restored
            .history_left_out
            .map(|left_out| HistoryLeftOutShown {
                sessions: tells_counts.then_some(left_out.sessions),
                kept_from_ms: left_out.kept_from_ms,
            }),
        covers_left_out: CoversLeftOutShown::of(restored.covers_left_out, tells_counts),
    }
}

/// Opens the backups left in the home folder but for the files named in `unreadable`, the newest first and three at most since each is copied whole, passing over those that are damaged or cannot be read; a password asked for is an answer, and so is a backup from a newer app, since updating brings back more than an older backup would.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
async fn newest_that_opens<Opening>(
    left: Vec<LeftInHome>,
    unreadable: &[String],
    open: impl Fn(LeftInHome, Option<String>) -> Opening,
) -> Result<HomeBackupChosen, IpcError>
where
    Opening: Future<Output = Result<ChosenBackup, IpcError>>,
{
    const MOST_TRIED: usize = 3;
    let mut newest_refused = None;
    let mut skipped_newer = false;
    let mut tried = 0;
    for backup in left {
        if unreadable.contains(&backup.file) {
            skipped_newer = true;
            continue;
        }
        if tried == MOST_TRIED {
            break;
        }
        tried += 1;
        let file = Some(backup.file.clone());
        let made_on = Some(backup.made_on.clone());
        let older_day = made_on.clone().filter(|_| skipped_newer);
        let chosen = open(backup, older_day).await?;
        let is_passed_over = matches!(
            chosen,
            ChosenBackup::Refused { refusal } if refusal != Refusal::FromNewerApp
        );
        let answer = HomeBackupChosen {
            file,
            made_on,
            skipped_newer,
            chosen,
        };
        if !is_passed_over {
            return Ok(answer);
        }
        skipped_newer = true;
        newest_refused.get_or_insert(answer);
    }
    Ok(newest_refused.unwrap_or(HomeBackupChosen {
        file: None,
        made_on: None,
        skipped_newer: false,
        chosen: ChosenBackup::Refused {
            refusal: Refusal::Unreadable,
        },
    }))
}

/// Whether the library a restore is about to replace holds nothing of the person's, as its safety copy's own counts tell, so the first launch keeps no copy of it; Library preferences have no count and are not looked at, since the backup's are what the person asked for.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
fn holds_nothing(safety_copy: &[u8]) -> bool {
    let header = LibraryBackup::header(safety_copy).ok().flatten();
    header
        .and_then(|header| header.counts)
        .is_some_and(|counts| {
            RecordCounts {
                folders: 0,
                ..counts
            } == RecordCounts::default()
        })
}

/// Why a file could not be read as a backup, a password aside, which the caller asks for on its own.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
fn refusal_of(error: &LibraryError) -> Refusal {
    match error.backup_refusal() {
        Some(BackupRefusal::NotABackup) => Refusal::NotABackup,
        Some(BackupRefusal::FromNewerApp) => Refusal::FromNewerApp,
        Some(BackupRefusal::NeedsMoreMemory) => Refusal::NeedsMoreMemory,
        Some(
            BackupRefusal::Damaged
            | BackupRefusal::NeedsPassword
            | BackupRefusal::WrongPassword
            | BackupRefusal::PasswordEmpty
            | BackupRefusal::PasswordTooLong,
        ) => Refusal::Damaged,
        Some(BackupRefusal::Stopped) | None => Refusal::Unreadable,
    }
}

/// Why a password did not open a sealed backup: the password itself, a passing want of memory, or a refusal of the file, which is then let go of.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restores a backup so far")
)]
fn not_opened(error: &LibraryError) -> OpenedBackup {
    match error.backup_refusal() {
        Some(BackupRefusal::WrongPassword) => OpenedBackup::WrongPassword,
        Some(BackupRefusal::PasswordEmpty) => OpenedBackup::PasswordEmpty,
        Some(BackupRefusal::PasswordTooLong) => OpenedBackup::PasswordTooLong,
        Some(BackupRefusal::NeedsMoreMemory) => OpenedBackup::NeedsMoreMemory,
        Some(BackupRefusal::Stopped) => OpenedBackup::Expired,
        Some(
            BackupRefusal::NotABackup
            | BackupRefusal::Damaged
            | BackupRefusal::FromNewerApp
            | BackupRefusal::NeedsPassword,
        )
        | None => OpenedBackup::Refused {
            refusal: refusal_of(error),
        },
    }
}

/// Why sealing or writing a copy failed.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android saves a copy so far")
)]
fn copy_failure(error: &LibraryError) -> CopyFailure {
    match error.backup_save_failure() {
        Some(BackupSaveFailure::NeedsMoreMemory) => CopyFailure::NeedsMoreMemory,
        Some(BackupSaveFailure::TooLarge) => CopyFailure::TooLarge,
        Some(BackupSaveFailure::PasswordEmpty) => CopyFailure::PasswordEmpty,
        Some(BackupSaveFailure::PasswordTooLong) => CopyFailure::PasswordTooLong,
        None => CopyFailure::Unwritable,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(error: omnileaf_db::Error) -> LibraryError {
        LibraryError::from(error)
    }

    #[tokio::test]
    async fn a_chosen_safety_copy_is_consumed_as_previewed_after_the_document_changes() {
        use chosen::{Choice, Chosen};
        use omnileaf_backup_job::{BackupFolder, HomeFolders, Making, PRIVATE_FOLDER, PathFolder};
        use omnileaf_engine::{BackupMaking, SystemClock};
        use omnileaf_testkit::ScratchFolder;
        use std::{
            fs::{self, File},
            sync::Mutex,
            time::Instant,
        };

        struct Home(PathFolder);
        impl HomeFolders for Home {
            fn backups_in(&self, _tree: &str) -> Box<dyn BackupFolder + '_> {
                Box::new(PathFolder(self.0.0.clone()))
            }

            fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
                self.backups_in(tree)
            }
        }

        let data = ScratchFolder::new("verified-safety-copy");
        let library = Library::open(data.path().to_path_buf(), SystemClock)
            .await
            .unwrap();
        let making = |made_at_ms| BackupMaking {
            app_version: "0.1.0".into(),
            device: "Test Phone".into(),
            made_at_ms,
            utc_offset_minutes: 0,
            tells_counts: true,
        };
        let original = library
            .export_backup(making(100), Vec::new())
            .await
            .unwrap()
            .out;
        let replacement = library
            .export_backup(making(200), Vec::new())
            .await
            .unwrap()
            .out;
        let kept = omnileaf_backup_job::keep_before_restore(
            data.path(),
            &Home(PathFolder(data.path().join("Backups"))),
            &Making {
                app_version: "0.1.0".into(),
                device: "Test Phone".into(),
                now_ms: 100,
                utc_offset_minutes: 0,
            },
            &Mutex::new(()),
            &original,
        )
        .unwrap();
        let path = data.path().join(PRIVATE_FOLDER).join(&kept.file);
        let parsed =
            read_checked_safety_copy(File::open(&path).unwrap(), &kept, &|| false).unwrap();
        let mut chosen = Chosen::<_, ()>::default();
        let now = Instant::now();
        chosen.hold("confirmed".into(), Choice::SafetyCopy(parsed), now);

        fs::write(&path, replacement).unwrap();
        assert!(read_checked_safety_copy(File::open(&path).unwrap(), &kept, &|| false).is_err());
        let Some(Choice::SafetyCopy(held)) = chosen.take("confirmed", now) else {
            panic!("the validated safety copy must be bound to its handle");
        };
        let preview = held.preview();
        library.restore_backup(held).await.unwrap();

        assert_eq!(preview.made_at_ms, Some(100));
        assert!(chosen.take("confirmed", now).is_none());
    }

    #[test]
    fn tells_each_refusal_of_a_chosen_file_apart() {
        let refusals = [
            omnileaf_db::Error::NotABackup,
            omnileaf_db::Error::BackupDamaged,
            omnileaf_db::Error::BackupFromNewerApp { format: 3 },
            omnileaf_db::Error::BackupNeedsMoreMemory,
            omnileaf_db::Error::CursorForAnotherList,
        ]
        .map(|error| refusal_of(&of(error)));

        assert_eq!(
            refusals,
            [
                Refusal::NotABackup,
                Refusal::Damaged,
                Refusal::FromNewerApp,
                Refusal::NeedsMoreMemory,
                Refusal::Unreadable,
            ]
        );
    }

    #[test]
    fn keeps_a_sealed_backup_for_another_password_and_tells_why_the_file_itself_failed() {
        let kept = [
            omnileaf_db::Error::BackupWrongPassword,
            omnileaf_db::Error::BackupPasswordEmpty,
            omnileaf_db::Error::BackupPasswordTooLong,
            omnileaf_db::Error::BackupNeedsMoreMemory,
        ]
        .map(|error| not_opened(&of(error)));
        let refused = [
            omnileaf_db::Error::BackupDamaged,
            omnileaf_db::Error::BackupFromNewerApp { format: 9 },
            omnileaf_db::Error::BackupRead(std::io::Error::other("the copy is gone")),
        ]
        .map(|error| not_opened(&of(error)));

        assert_eq!(
            kept,
            [
                OpenedBackup::WrongPassword,
                OpenedBackup::PasswordEmpty,
                OpenedBackup::PasswordTooLong,
                OpenedBackup::NeedsMoreMemory,
            ]
        );
        assert_eq!(
            refused,
            [Refusal::Damaged, Refusal::FromNewerApp, Refusal::Unreadable]
                .map(|refusal| OpenedBackup::Refused { refusal })
        );
    }

    #[test]
    fn tells_why_a_copy_was_not_saved() {
        let failures = [
            omnileaf_db::Error::PortableBackupNeedsMoreMemory,
            omnileaf_db::Error::BackupPasswordEmpty,
            omnileaf_db::Error::BackupPasswordTooLong,
            omnileaf_db::Error::PortableBackupTooLarge,
            omnileaf_db::Error::PortableBackupUnwritable,
        ]
        .map(|error| copy_failure(&of(error)));

        assert_eq!(
            failures,
            [
                CopyFailure::NeedsMoreMemory,
                CopyFailure::PasswordEmpty,
                CopyFailure::PasswordTooLong,
                CopyFailure::TooLarge,
                CopyFailure::Unwritable,
            ]
        );
    }

    #[test]
    fn asks_only_for_the_linked_folders_a_backup_names() {
        let folder = |kind, name: &str| BackupFolder {
            kind,
            name: name.into(),
            place: "Internal storage".into(),
        };

        let asked = linked_folders(vec![
            folder(BackupFolderKind::Home, "Omnileaf"),
            folder(BackupFolderKind::Linked, "Comics"),
        ]);

        assert_eq!(
            asked,
            [FolderToLink {
                name: "Comics".into(),
                place: "Internal storage".into(),
            }]
        );
    }

    fn restored(
        history_left_out: Option<omnileaf_engine::HistoryLeftOut>,
    ) -> Restored<Option<KeptBackup>> {
        let folder = |kind, name: &str| BackupFolder {
            kind,
            name: name.into(),
            place: "Internal storage".into(),
        };
        Restored {
            kept: Some(KeptBackup {
                place: omnileaf_backup_job::BackupPlace::InsideApp,
                folder: None,
                file: "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup".into(),
                at_ms: 1,
                device: None,
                size: None,
                digest: Some("test safety copy digest".to_owned()),
                travelled: false,
                begun_ms: None,
            }),
            folders: vec![
                folder(BackupFolderKind::Home, "Omnileaf"),
                folder(BackupFolderKind::Linked, "Comics"),
                folder(BackupFolderKind::Linked, "Manga"),
            ],
            history_left_out,
            covers_left_out: 0,
        }
    }

    fn named(names: &[&str]) -> Vec<FolderToLink> {
        names
            .iter()
            .map(|name| FolderToLink {
                name: (*name).into(),
                place: "Internal storage".into(),
            })
            .collect()
    }

    fn failure() -> LibraryError {
        of(omnileaf_db::Error::CursorForAnotherList)
    }

    async fn outcome_with(remembered: bool, filtered: bool, tells: Option<bool>) -> RestoreOutcome {
        let left_out = omnileaf_engine::HistoryLeftOut {
            sessions: 12,
            kept_from_ms: Some(5),
        };
        restored_outcome(
            Restored {
                covers_left_out: 4,
                ..restored(Some(left_out))
            },
            |_| async move {
                if remembered {
                    Ok(())
                } else {
                    Err(std::io::Error::other("the folders were not remembered"))
                }
            },
            |named| async move {
                if filtered {
                    Ok(named
                        .into_iter()
                        .filter(|folder| folder.name == "Manga")
                        .collect())
                } else {
                    Err(failure())
                }
            },
            async move { tells.ok_or_else(failure) },
        )
        .await
    }

    type Parts = (
        RecentId,
        Vec<FolderToLink>,
        Option<u64>,
        Option<i64>,
        Option<CoversLeftOutShown>,
    );

    fn parts(outcome: RestoreOutcome) -> Parts {
        match outcome {
            RestoreOutcome::Restored {
                safety_copy,
                folders_to_link,
                history_left_out,
                covers_left_out,
            } => (
                safety_copy.unwrap().id,
                folders_to_link,
                history_left_out.and_then(|left_out| left_out.sessions),
                history_left_out.and_then(|left_out| left_out.kept_from_ms),
                covers_left_out,
            ),
            other => panic!("a committed restore must stay restored, not {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_committed_restore_tells_its_safety_copy_folders_and_what_was_left_out() {
        let (copy, folders, sessions, kept_from, covers) =
            parts(outcome_with(true, true, Some(true)).await);

        assert_eq!(
            copy.file,
            "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup"
        );
        assert_eq!(folders, named(&["Manga"]));
        assert_eq!((sessions, kept_from), (Some(12), Some(5)));
        assert_eq!(covers, Some(CoversLeftOutShown { series: Some(4) }));
    }

    #[tokio::test]
    async fn no_step_after_the_commit_turns_a_restore_into_a_failure() {
        let unremembered = parts(outcome_with(false, true, Some(true)).await);
        let unfiltered = parts(outcome_with(true, false, Some(true)).await);
        let uncounted = parts(outcome_with(true, true, None).await);
        let withheld = parts(outcome_with(true, true, Some(false)).await);

        assert_eq!(unremembered.1, named(&["Manga"]));
        assert_eq!(unfiltered.1, named(&["Comics", "Manga"]));
        assert_eq!((uncounted.2, uncounted.3), (None, Some(5)));
        assert_eq!((withheld.2, withheld.3), (None, Some(5)));
        assert_eq!(withheld.4, Some(CoversLeftOutShown { series: None }));
        for (copy, ..) in [unremembered, unfiltered, uncounted, withheld] {
            assert_eq!(
                copy.file,
                "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup"
            );
        }
    }

    #[tokio::test]
    async fn a_restore_that_kept_no_safety_copy_offers_none_to_undo_with() {
        let outcome = restored_outcome(
            Restored {
                kept: None,
                ..restored(None)
            },
            |_| async { Ok(()) },
            |named| async { Ok(named) },
            async { Ok(true) },
        )
        .await;

        assert_eq!(
            outcome,
            RestoreOutcome::Restored {
                safety_copy: None,
                folders_to_link: named(&["Comics", "Manga"]),
                history_left_out: None,
                covers_left_out: None,
            }
        );
    }

    #[tokio::test]
    async fn only_a_library_without_anything_of_the_person_s_holds_nothing() {
        let data = omnileaf_testkit::ScratchFolder::new("holds-nothing");
        let library = Library::open(data.path().to_path_buf(), omnileaf_engine::SystemClock)
            .await
            .unwrap();
        let copy = async |tells_counts| {
            let making = omnileaf_engine::BackupMaking {
                tells_counts,
                ..counted()
            };
            library.export_backup(making, Vec::new()).await.unwrap().out
        };
        let new = copy(true).await;
        let uncounted = copy(false).await;
        let restored = LibraryBackup::parse(include_bytes!(
            "../../../crates/omnileaf-db/tests/fixtures/library-backup-v2.omnileaf-backup"
        ));
        library.restore_backup(restored.unwrap()).await.unwrap();
        let used = copy(true).await;

        assert_eq!(
            [
                holds_nothing(&new),
                holds_nothing(&uncounted),
                holds_nothing(&used),
                holds_nothing(b"not a backup"),
            ],
            [true, false, false, false]
        );
    }

    #[tokio::test]
    async fn a_library_with_nothing_but_a_chosen_cover_holds_something() {
        let data = omnileaf_testkit::ScratchFolder::new("holds-a-cover");
        let page = omnileaf_testkit::page_png(7, 0, omnileaf_testkit::PageShape::Portrait).unwrap();
        data.write("library/Sample Series 01/v01/001.png", &page);
        let library = Library::open(data.path().join("home"), omnileaf_engine::SystemClock)
            .await
            .unwrap();
        library
            .add_folder(data.path().join("library"))
            .await
            .unwrap();
        let router = omnileaf_engine::ResourceRouter::open(&data.path().join("cache")).unwrap();
        let listed = library
            .series(omnileaf_engine::LibraryListing::default(), None)
            .await
            .unwrap();
        let picture = router
            .hold_cover_picture(router.begin_cover_pick(), std::io::Cursor::new(page))
            .await
            .unwrap();
        let before = library.export_backup(counted(), Vec::new()).await.unwrap();
        router
            .change_series_cover(
                &library,
                listed.series[0].id,
                omnileaf_engine::CoverChoice::Picture {
                    picture: picture.path,
                    placement: omnileaf_engine::CoverPlacement {
                        left: 0,
                        top: 0,
                        width: 900_000,
                    },
                },
            )
            .await
            .unwrap();

        let after = library.export_backup(counted(), Vec::new()).await.unwrap();

        assert!(holds_nothing(&before.out));
        assert!(!holds_nothing(&after.out));
    }

    fn counted() -> omnileaf_engine::BackupMaking {
        omnileaf_engine::BackupMaking {
            app_version: "0.1.0".into(),
            device: "Test Phone".into(),
            made_at_ms: 1,
            utc_offset_minutes: 0,
            tells_counts: true,
        }
    }

    fn left(days: &[&str]) -> Vec<LeftInHome> {
        days.iter()
            .map(|day| LeftInHome {
                tree: "content://documents.test/tree/home".into(),
                file: file_of(day),
                made_on: (*day).to_owned(),
            })
            .collect()
    }

    fn file_of(day: &str) -> String {
        format!("omnileaf-{day}-0900.omnileaf-backup")
    }

    async fn opened(days: &[&str], answers: &[(&str, ChosenBackup)]) -> (HomeBackupChosen, usize) {
        opened_but_for(&[], days, answers).await
    }

    async fn opened_but_for(
        unreadable: &[&str],
        days: &[&str],
        answers: &[(&str, ChosenBackup)],
    ) -> (HomeBackupChosen, usize) {
        let tried = std::cell::Cell::new(0);
        let unreadable: Vec<_> = unreadable.iter().map(|day| file_of(day)).collect();
        let chosen = newest_that_opens(left(days), &unreadable, async |backup: LeftInHome, _| {
            tried.set(tried.get() + 1);
            Ok(answers
                .iter()
                .find(|(day, _)| *day == backup.made_on)
                .map(|(_, answer)| answer.clone())
                .unwrap())
        })
        .await
        .unwrap();
        (chosen, tried.get())
    }

    fn refused(refusal: Refusal) -> ChosenBackup {
        ChosenBackup::Refused { refusal }
    }

    #[tokio::test]
    async fn an_older_backup_at_home_opens_when_the_newer_ones_are_refused() {
        let sealed = ChosenBackup::NeedsPassword {
            handle: "sealed".into(),
        };
        let (chosen, tried) = opened(
            &["2026-10-12", "2026-10-11", "2026-10-10"],
            &[
                ("2026-10-12", refused(Refusal::Damaged)),
                ("2026-10-11", sealed.clone()),
                ("2026-10-10", refused(Refusal::NotABackup)),
            ],
        )
        .await;

        assert_eq!(
            (chosen, tried),
            (
                HomeBackupChosen {
                    file: Some(file_of("2026-10-11")),
                    made_on: Some("2026-10-11".into()),
                    skipped_newer: true,
                    chosen: sealed,
                },
                2
            )
        );
    }

    #[tokio::test]
    async fn a_backup_at_home_is_opened_with_its_day_only_once_a_newer_one_was_refused() {
        let days = std::cell::RefCell::new(Vec::new());

        newest_that_opens(
            left(&["2026-10-12", "2026-10-11"]),
            &[],
            async |_, older_day: Option<String>| {
                days.borrow_mut().push(older_day);
                Ok(refused(Refusal::Damaged))
            },
        )
        .await
        .unwrap();

        assert_eq!(days.into_inner(), [None, Some("2026-10-11".to_owned())]);
    }

    #[tokio::test]
    async fn a_backup_at_home_from_a_newer_app_is_never_passed_over_for_older_reading() {
        let older = ChosenBackup::NeedsPassword {
            handle: "older".into(),
        };
        let (newest, tried) = opened(
            &["2026-10-12", "2026-10-11"],
            &[
                ("2026-10-12", refused(Refusal::FromNewerApp)),
                ("2026-10-11", older.clone()),
            ],
        )
        .await;
        let (second, tried_to_second) = opened(
            &["2026-10-12", "2026-10-11", "2026-10-10"],
            &[
                ("2026-10-12", refused(Refusal::Damaged)),
                ("2026-10-11", refused(Refusal::FromNewerApp)),
                ("2026-10-10", older),
            ],
        )
        .await;

        assert_eq!(newest.chosen, refused(Refusal::FromNewerApp));
        assert_eq!(second.chosen, refused(Refusal::FromNewerApp));
        assert_eq!((tried, tried_to_second), (1, 2));
    }

    #[tokio::test]
    async fn backups_at_home_that_all_fail_answer_why_the_newest_did() {
        let (chosen, tried) = opened(
            &["2026-10-12", "2026-10-11"],
            &[
                ("2026-10-12", refused(Refusal::NotABackup)),
                ("2026-10-11", refused(Refusal::Damaged)),
            ],
        )
        .await;
        let (none_left, _) = opened(&[], &[]).await;

        assert_eq!(chosen.chosen, refused(Refusal::NotABackup));
        assert_eq!(chosen.made_on.as_deref(), Some("2026-10-12"));
        assert_eq!(tried, 2);
        assert_eq!(none_left.chosen, refused(Refusal::Unreadable));
    }

    #[tokio::test]
    async fn a_backup_at_home_found_damaged_by_its_password_is_left_out_unopened() {
        let sealed = ChosenBackup::NeedsPassword {
            handle: "sealed".into(),
        };
        let days = ["2026-10-12", "2026-10-11"];
        let answers = [("2026-10-11", sealed.clone())];

        let (chosen, tried) = opened_but_for(&["2026-10-12"], &days, &answers).await;

        assert_eq!(
            (chosen, tried),
            (
                HomeBackupChosen {
                    file: Some(file_of("2026-10-11")),
                    made_on: Some("2026-10-11".into()),
                    skipped_newer: true,
                    chosen: sealed,
                },
                1
            )
        );
    }

    #[tokio::test]
    async fn a_backup_at_home_after_one_left_out_is_opened_with_its_day() {
        let days = std::cell::RefCell::new(Vec::new());

        newest_that_opens(
            left(&["2026-10-12", "2026-10-11"]),
            &[file_of("2026-10-12")],
            async |_, older_day: Option<String>| {
                days.borrow_mut().push(older_day);
                Ok(refused(Refusal::Damaged))
            },
        )
        .await
        .unwrap();

        assert_eq!(days.into_inner(), [Some("2026-10-11".to_owned())]);
    }

    #[tokio::test]
    async fn backups_at_home_all_left_out_answer_as_an_empty_folder_does() {
        let days = ["2026-10-12", "2026-10-11"];

        let all_left_out = opened_but_for(&days, &days, &[]).await;

        assert_eq!(all_left_out, opened(&[], &[]).await);
        assert_eq!(all_left_out.0.chosen, refused(Refusal::Unreadable));
    }

    #[tokio::test]
    async fn at_most_three_backups_at_home_are_opened_besides_the_ones_left_out() {
        let days = [
            "2026-10-14",
            "2026-10-13",
            "2026-10-12",
            "2026-10-11",
            "2026-10-10",
        ];
        let answers = days.map(|day| (day, refused(Refusal::Damaged)));

        let (_, tried) = opened(&days, &answers).await;
        let (_, tried_besides) = opened_but_for(&["2026-10-14"], &days, &answers).await;
        let (last, _) = opened_but_for(&days[..4], &days, &answers).await;

        assert_eq!((tried, tried_besides), (3, 3));
        assert_eq!(last.file, Some(file_of("2026-10-10")));
    }

    #[test]
    fn outcomes_reach_the_interface_tagged_by_kind() {
        let restored = RestoreOutcome::Restored {
            safety_copy: Some(SafetyCopyId {
                id: RecentId {
                    place: omnileaf_backup_job::BackupPlace::HomeBackups,
                    file: "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup".to_owned(),
                },
                digest: "fixture digest".to_owned(),
            }),
            folders_to_link: Vec::new(),
            history_left_out: None,
            covers_left_out: None,
        };

        assert_eq!(
            serde_json::to_value(&restored).unwrap(),
            serde_json::json!({
                "kind": "restored",
                "safetyCopy": {
                    "id": {
                        "place": "homeBackups",
                        "file": "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup",
                    },
                    "digest": "fixture digest",
                },
                "foldersToLink": [],
                "historyLeftOut": null,
                "coversLeftOut": null,
            })
        );
        assert_eq!(
            serde_json::to_value(SavedCopy::Saved {
                provider: Some("Drive".into()),
                folder: None,
            })
            .unwrap(),
            serde_json::json!({ "kind": "saved", "provider": "Drive", "folder": null })
        );
    }
}
