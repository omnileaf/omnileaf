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

/// How many of the newest are worth opening when the ones before are refused, since each is copied whole first.
const MOST_TRIED: usize = 3;

/// The newest backups in the home folder's Backups folder that this install did not write, the newest first, told by names alone so no file is read.
#[must_use]
pub fn left_in_home(data_folder: &Path, homes: &dyn HomeFolders) -> Vec<LeftInHome> {
    let Some(tree) = omnileaf_engine::read_home_tree(data_folder).ok().flatten() else {
        return Vec::new();
    };
    let listed = homes.backups_in(&tree).files().unwrap_or_default();
    let record = BackupRecord::read(data_folder);
    let mut left: Vec<_> = listed
        .into_iter()
        .filter(|file| !file.is_folder && !record.wrote(&tree, &file.name))
        .filter_map(|file| Some((named_minute(&file.name)?, file.name)))
        .collect();
    left.sort_unstable_by(|earlier, later| later.cmp(earlier));
    left.truncate(MOST_TRIED);
    left.into_iter()
        .map(|(minute, file)| LeftInHome {
            tree: tree.clone(),
            file,
            made_on: minute.day,
        })
        .collect()
}
