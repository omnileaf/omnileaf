use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{BackupRecord, HomeFolders, names::named_minute};

/// A backup an earlier install left in the home folder's Backups folder, by the name the app gave it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftInHome {
    pub tree: String,
    pub file: String,
    /// The day in its name, as `2026-12-20`.
    pub made_on: String,
}

/// The newest backup in the home folder's Backups folder that this install did not write, told by names alone so no file is read.
#[must_use]
pub fn left_in_home(data_folder: &Path, homes: &dyn HomeFolders) -> Option<LeftInHome> {
    let tree = omnileaf_engine::read_home_tree(data_folder)
        .ok()
        .flatten()?;
    let names = homes.backups_in(&tree).names().ok()?;
    let record = BackupRecord::read(data_folder);
    let (minute, file) = names
        .into_iter()
        .filter(|name| !record.wrote(&tree, name))
        .filter_map(|name| Some((named_minute(&name)?, name)))
        .max()?;
    Some(LeftInHome {
        tree,
        file,
        made_on: minute.day,
    })
}
