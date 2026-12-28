use std::{fs, path::Path, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    BackupPlace, BackupRun, FailureKind, KeptBackup, LeftInHome, Making, RecentBackup, SharedTurn,
    back_up_now, drop_before_restore, folder::HomeFolders, keep_before_restore, left_in_home,
    recent, travelled::adopt_travelled,
};

/// What the app asks of the backup folders, which it reaches through the Android side since only that side can reach a folder picked on Android.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FolderRequest {
    BackUpNow,
    /// Keeps the backup written to `staged` as the copy made before a restore.
    KeepBeforeRestore {
        staged: PathBuf,
    },
    DropBeforeRestore {
        copy: KeptBackup,
    },
    Recent,
    /// Finds the newest backups an earlier install left in the home folder.
    LeftInHome,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FolderReply {
    BackedUp {
        outcome: BackUpNow,
    },
    Kept {
        copy: KeptBackup,
    },
    NotKept {
        failure: FailureKind,
    },
    Dropped,
    Recent {
        backups: Vec<RecentBackup>,
    },
    LeftInHome {
        backups: Vec<LeftInHome>,
    },
    /// The Android side or the engine stopped on an error of its own before answering.
    Crashed,
}

/// How "Back up now" ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BackUpNow {
    Written {
        place: BackupPlace,
    },
    /// The library holds nothing a restore would bring back beyond its home folder's name and its preferences.
    NothingToBackUp,
    /// A restore replaced the library while the backup of it was being written.
    Stopped,
    Failed {
        failure: FailureKind,
    },
}

impl From<BackupRun> for BackUpNow {
    fn from(run: BackupRun) -> Self {
        match run {
            BackupRun::Written(place) => Self::Written { place },
            BackupRun::NothingToBackUp => Self::NothingToBackUp,
            BackupRun::Overtaken => Self::Stopped,
            BackupRun::Failed(failure) => Self::Failed { failure },
            BackupRun::Off
            | BackupRun::NotDue
            | BackupRun::Busy
            | BackupRun::WaitsForUpgrade
            | BackupRun::NoLibrary
            | BackupRun::FromNewerApp
            | BackupRun::Unchanged => Self::Failed {
                failure: FailureKind::Unwritable,
            },
        }
    }
}

/// Answers one request about the backup folders of the library in `data_folder`.
pub fn answer(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    (folder_steps, turn): (&Mutex<()>, &impl SharedTurn),
    request: FolderRequest,
) -> FolderReply {
    match request {
        FolderRequest::BackUpNow => FolderReply::BackedUp {
            outcome: back_up_now(data_folder, homes, making, folder_steps, turn).into(),
        },
        FolderRequest::KeepBeforeRestore { staged } => {
            let kept = fs::read(&staged)
                .map_err(|_| FailureKind::Unwritable)
                .and_then(|bytes| {
                    keep_before_restore(data_folder, homes, making, folder_steps, &bytes)
                });
            match kept {
                Ok(copy) => FolderReply::Kept { copy },
                Err(failure) => FolderReply::NotKept { failure },
            }
        }
        FolderRequest::DropBeforeRestore { copy } => {
            drop_before_restore(data_folder, homes, folder_steps, &copy);
            FolderReply::Dropped
        }
        FolderRequest::Recent => {
            if let Ok(_folder_steps) = folder_steps.try_lock() {
                adopt_travelled(data_folder);
            }
            FolderReply::Recent {
                backups: recent(data_folder, homes, &making.device),
            }
        }
        FolderRequest::LeftInHome => FolderReply::LeftInHome {
            backups: left_in_home(data_folder, homes),
        },
    }
}
