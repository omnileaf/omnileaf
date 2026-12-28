use std::{collections::BTreeSet, path::Path, sync::PoisonError};

use crate::{
    BackupRecord, KeptBackup, RestoreNote,
    chosen_folder::{Choice, Meant},
    folder::FOLDER_STEPS,
};

/// The picked folders whose access backups need while the app is open: the one chosen for them, those an unfinished file waits in, and those that hold a copy an Undo may still read. None when the choice can no longer be read, since any folder may then be the one.
#[must_use]
pub fn trees_in_use(data_folder: &Path) -> Option<BTreeSet<String>> {
    let copies = BackupRecord::read(data_folder).before_restore;
    used_with(data_folder, copies)
}

/// The picked folders whose access backups need as the app starts, when only a restore nobody has been told of yet can still be undone.
#[must_use]
pub fn trees_in_use_at_launch(data_folder: &Path) -> Option<BTreeSet<String>> {
    let copies = RestoreNote::read(data_folder).map(|note| note.own_copies(data_folder));
    used_with(data_folder, copies.unwrap_or_default())
}

fn used_with(data_folder: &Path, copies: Vec<KeptBackup>) -> Option<BTreeSet<String>> {
    let chosen = match Choice::read(data_folder) {
        Choice::Folder(chosen) => Some(chosen.tree),
        Choice::Home => None,
        Choice::Lost => return None,
    };
    let holding = BackupRecord::read(data_folder)
        .unfinished
        .into_iter()
        .chain(copies)
        .filter_map(|kept| kept.folder);
    Some(holding.chain(chosen).collect())
}

/// Forgets the files begun in folders outside `granted`, the ones Android still lets the app reach, since no later run could delete them there; the folder backups go to now may be chosen again, so what waits there is kept.
pub fn forget_begun_out_of_reach(data_folder: &Path, granted: &[String]) {
    let _folder_steps = FOLDER_STEPS.lock().unwrap_or_else(PoisonError::into_inner);
    let meant = Meant::read(data_folder);
    let is_reachable = |tree: &String| {
        granted.contains(tree) || meant.folder().is_some_and(|now| now.tree == *tree)
    };
    let mut record = BackupRecord::read(data_folder);
    let begun = record.unfinished.len();
    record
        .unfinished
        .retain(|kept| kept.folder.as_ref().is_none_or(is_reachable));
    if record.unfinished.len() < begun {
        drop(record.save(data_folder));
    }
}
