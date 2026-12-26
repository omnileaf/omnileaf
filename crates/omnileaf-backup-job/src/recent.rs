use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    AutomaticBackups, BackupPlace, BackupRecord, KeptBackup,
    folder::{BackupFolder, HomeFolders, PRIVATE_FOLDER, PathFolder},
};

/// A backup the Backups page lists under Recent, newest first.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecentBackup {
    pub id: RecentId,
    pub kind: RecentKind,
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub at_ms: i64,
    pub device: String,
}

/// Names a backup this device recorded writing, which is all a restore from Recent may ask to read.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecentId {
    pub place: BackupPlace,
    pub file: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum RecentKind {
    Automatic,
    BeforeRestoring,
}

/// This device's automatic backups in the folder backups go to now, at most the number kept, and every copy written before a restore there or inside the app, each still listed in its folder, with those a transfer brought inside the app until a run moves them; a file this device has no record of is never listed.
#[must_use]
pub fn recent(data_folder: &Path, homes: &dyn HomeFolders, device: &str) -> Vec<RecentBackup> {
    let record = BackupRecord::read(data_folder);
    let settings = AutomaticBackups::read(data_folder);
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    let private_names = private.names().unwrap_or_default();
    let home_tree = omnileaf_engine::read_home_tree(data_folder).ok().flatten();
    let home_names = home_tree
        .as_deref()
        .and_then(|tree| homes.backups_in(tree).names().ok());
    let fell_back = record
        .folder_problem
        .as_ref()
        .is_some_and(|problem| home_tree.as_deref() == Some(problem.tree.as_str()))
        || record
            .last_success
            .as_ref()
            .is_some_and(|backup| backup.place == BackupPlace::InsideApp);
    let current = match (&home_tree, &home_names) {
        (Some(tree), Some(names)) if !fell_back => {
            (BackupPlace::HomeBackups, Some(tree.as_str()), names)
        }
        _ => (BackupPlace::InsideApp, None, &private_names),
    };
    let is_listed = |kept: &KeptBackup| match kept.place {
        BackupPlace::InsideApp => private_names.contains(&kept.file),
        BackupPlace::HomeBackups => {
            kept.folder == home_tree
                && home_names
                    .as_ref()
                    .is_some_and(|names| names.contains(&kept.file))
        }
    };
    let mut automatic: Vec<&KeptBackup> = record
        .written_in(current.0, current.1)
        .filter(|kept| current.2.contains(&kept.file))
        .collect();
    if current.0 == BackupPlace::HomeBackups {
        let travelled = record
            .written_in(BackupPlace::InsideApp, None)
            .filter(|kept| kept.travelled && is_listed(kept));
        automatic.extend(travelled);
    }
    automatic.sort_unstable_by(|left, right| newest_first(left, right));
    automatic.truncate(settings.keep.count());
    let before_restore = record.before_restore.iter().filter(|kept| is_listed(kept));
    let mut listed: Vec<RecentBackup> = automatic
        .into_iter()
        .map(|kept| (kept, RecentKind::Automatic))
        .chain(before_restore.map(|kept| (kept, RecentKind::BeforeRestoring)))
        .map(|(kept, kind)| RecentBackup {
            id: RecentId {
                place: kept.place,
                file: kept.file.clone(),
            },
            kind,
            at_ms: kept.at_ms,
            device: kept.device.clone().unwrap_or_else(|| device.to_owned()),
        })
        .collect();
    listed.sort_by(|left, right| (right.at_ms, &right.id.file).cmp(&(left.at_ms, &left.id.file)));
    listed
}

/// The recorded backup `id` names, preferring one in the home folder backups go to now, so a restore from Recent reads only a file this device wrote.
#[must_use]
pub fn recorded(data_folder: &Path, id: &RecentId) -> Option<KeptBackup> {
    recorded_with_kind(data_folder, id).map(|(kept, _)| kept)
}

#[must_use]
pub fn recorded_with_kind(data_folder: &Path, id: &RecentId) -> Option<(KeptBackup, RecentKind)> {
    let record = BackupRecord::read(data_folder);
    let home_tree = omnileaf_engine::read_home_tree(data_folder).ok().flatten();
    let mut named = record
        .written
        .into_iter()
        .map(|kept| (kept, RecentKind::Automatic))
        .chain(
            record
                .before_restore
                .into_iter()
                .map(|kept| (kept, RecentKind::BeforeRestoring)),
        )
        .filter(|(kept, _)| kept.place == id.place && kept.file == id.file);
    let first = named.next()?;
    if first.0.folder.is_some() && first.0.folder == home_tree {
        return Some(first);
    }
    Some(
        named
            .find(|(kept, _)| kept.folder.is_some() && kept.folder == home_tree)
            .unwrap_or(first),
    )
}

/// Finds the same safety copy the successful restore named, even if another home now has the same filename.
#[must_use]
pub fn recorded_safety_copy(data_folder: &Path, id: &RecentId, digest: &str) -> Option<KeptBackup> {
    BackupRecord::read(data_folder)
        .before_restore
        .into_iter()
        .find(|kept| {
            kept.place == id.place && kept.file == id.file && kept.digest.as_deref() == Some(digest)
        })
}

fn newest_first(left: &KeptBackup, right: &KeptBackup) -> std::cmp::Ordering {
    (right.at_ms, &right.file).cmp(&(left.at_ms, &left.file))
}
