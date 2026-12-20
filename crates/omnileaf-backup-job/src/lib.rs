/// The entry points the Android job calls through JNI.
#[cfg(target_os = "android")]
pub mod android;
mod folder;
mod names;
mod record;
mod run;
mod saved_file;
mod settings;
mod status;

pub use folder::{BackupFolder, FOLDER_STEPS, HomeFolders, PRIVATE_FOLDER, PathFolder};
pub use record::{
    BackupPlace, BackupRecord, FailureKind, FolderProblem, FolderProblemKind, HistoryLeftOut,
    KeptBackup, LastFailure, LastSuccess,
};
pub use run::{
    BackupRun, EngineTurn, Making, SharedTurn, back_up_if_due, home_folder_chosen, record_crash,
};
pub use settings::{AutomaticBackups, Every, Keep};
pub use status::{BackupStatus, HomeFolderProblem, LastBackup};

#[cfg(test)]
mod tests;
