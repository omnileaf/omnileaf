/// The entry points the Android job calls through JNI.
#[cfg(target_os = "android")]
pub mod android;
mod automatic_runs;
mod chosen_folder;
mod folder;
mod left_in_home;
mod names;
mod recent;
mod record;
mod request;
mod restore_note;
mod restored_folders;
mod run;
mod saved_file;
mod settings;
mod status;
mod this_install;
mod travelled;
mod trees_in_use;

pub use automatic_runs::{AutomaticRun, back_up_if_due_telling, follow_automatic_runs};
pub use chosen_folder::{ChosenFolder, choose_folder};
pub use folder::{
    BackupFolder, Contents, FOLDER_STEPS, HomeFolders, ListedFile, NamedOtherwise, PRIVATE_FOLDER,
    PathFolder,
};
pub use left_in_home::{LeftInHome, left_in_home};
pub use names::backup_name;
pub use recent::{
    RecentBackup, RecentId, RecentKind, recent, recorded, recorded_safety_copy, recorded_with_kind,
};
pub use record::{
    BackupPlace, BackupRecord, FailureKind, FolderProblem, FolderProblemKind, HistoryLeftOut,
    KeptBackup, LastFailure, LastSuccess,
};
pub use request::{BackUpNow, FolderReply, FolderRequest, answer};
pub use restore_note::{NotedEnding, Replacing, RestoreMark, RestoreNote};
pub use restored_folders::{FolderToLink, RestoredFolders};
pub use run::{
    BackupRun, EngineTurn, Making, SharedTurn, back_up_if_due, back_up_now, drop_before_restore,
    home_folder_chosen, keep_before_restore, record_crash,
};
pub use settings::{AutomaticBackups, BackupSettingsChange, Every, Keep};
pub use status::{
    BackupStatus, CoversLeftOutShown, HistoryLeftOutShown, HomeFolderProblem, LastBackup,
    failing_since_ms,
};
pub use trees_in_use::{forget_begun_out_of_reach, trees_in_use, trees_in_use_at_launch};

#[cfg(test)]
mod tests;
