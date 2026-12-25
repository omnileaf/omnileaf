use std::{io, path::Path};

use serde::{Deserialize, Serialize};

use crate::{
    BackupPlace, BackupRecord, KeptBackup,
    folder::{BackupFolder, FOLDER_STEPS, HomeFolders},
    saved_file,
    this_install::{file_of_this_install, this_install},
};

const CHOSEN_FOLDER_FILE: &str = "backups-folder.json";
const EXTERNAL_STORAGE_TREES: &str = "content://com.android.externalstorage.documents/tree/";
const BACKUPS_IN_A_TREE: &str = "%2FBackups";

/// The folder the person chose for backups alone, kept apart from the library's folders and on this install only, since no transfer carries the access Android gave to it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChosenFolder {
    pub tree: String,
    /// Its name and where it is, as "Internal storage › Documents › Backups".
    pub location: String,
}

impl ChosenFolder {
    /// The folder chosen, or none while backups go to the home folder's Backups folder as they do without a choice.
    #[must_use]
    pub fn read(data_folder: &Path) -> Option<Self> {
        saved_file::read_or_default(&file_of_this_install(data_folder, CHOSEN_FOLDER_FILE))
    }

    fn save(chosen: Option<&Self>, data_folder: &Path) -> io::Result<()> {
        let folder = this_install(data_folder);
        std::fs::create_dir_all(&folder)?;
        saved_file::save(&folder.join(CHOSEN_FOLDER_FILE), &chosen)
    }
}

/// The folder outside the app that backups go to: the one chosen for them, or else the home folder's Backups folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Destination {
    pub(crate) place: BackupPlace,
    pub(crate) tree: String,
}

impl Destination {
    pub(crate) fn of(data_folder: &Path, home_tree: Option<String>) -> Option<Self> {
        ChosenFolder::read(data_folder)
            .map(|chosen| Self::chosen(chosen.tree))
            .or_else(|| home_tree.map(Self::in_home))
    }

    pub(crate) fn read(data_folder: &Path) -> Option<Self> {
        Self::of(
            data_folder,
            omnileaf_engine::read_home_tree(data_folder).ok().flatten(),
        )
    }

    fn in_home(tree: String) -> Self {
        Self {
            place: BackupPlace::HomeBackups,
            tree,
        }
    }

    fn chosen(tree: String) -> Self {
        Self {
            place: BackupPlace::ChosenFolder,
            tree,
        }
    }

    /// Whether `kept` was written there.
    pub(crate) fn holds(&self, kept: &KeptBackup) -> bool {
        kept.place == self.place && kept.folder.as_deref() == Some(self.tree.as_str())
    }

    pub(crate) fn reach<'homes>(
        &self,
        homes: &'homes dyn HomeFolders,
    ) -> Option<Box<dyn BackupFolder + 'homes>> {
        reach(homes, self.place, Some(&self.tree))
    }
}

/// Whether two addresses name one folder. Beside equal ones, only the device's own storage has such a pair, since its addresses spell out their path: the Backups folder of a home folder, reached through the home folder or picked itself.
pub(crate) fn is_same_folder(
    one: (BackupPlace, Option<&str>),
    other: (BackupPlace, Option<&str>),
) -> bool {
    one == other || is_home_of(one, other) || is_home_of(other, one)
}

fn is_home_of(home: (BackupPlace, Option<&str>), chosen: (BackupPlace, Option<&str>)) -> bool {
    match (home, chosen) {
        ((BackupPlace::HomeBackups, Some(home)), (BackupPlace::ChosenFolder, Some(chosen))) => {
            home.starts_with(EXTERNAL_STORAGE_TREES)
                && chosen.strip_suffix(BACKUPS_IN_A_TREE) == Some(home)
        }
        _ => false,
    }
}

/// The folder a backup recorded at `place` and `tree` is in, or none for one inside the app.
pub(crate) fn reach<'homes>(
    homes: &'homes dyn HomeFolders,
    place: BackupPlace,
    tree: Option<&str>,
) -> Option<Box<dyn BackupFolder + 'homes>> {
    match (place, tree) {
        (BackupPlace::HomeBackups, Some(tree)) => Some(homes.backups_in(tree)),
        (BackupPlace::ChosenFolder, Some(tree)) => Some(homes.chosen(tree)),
        (BackupPlace::HomeBackups | BackupPlace::ChosenFolder, None)
        | (BackupPlace::InsideApp, _) => None,
    }
}

/// Sends backups to `picked` from the next run on, or back to the home folder's Backups folder when the home folder itself was picked, and forgets why they could not go where they went before; what earlier folders hold stays there, untouched and uncounted.
pub fn choose_folder(data_folder: &Path, picked: ChosenFolder) -> io::Result<()> {
    let _folder_steps = FOLDER_STEPS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let home = omnileaf_engine::read_home_tree(data_folder).ok().flatten();
    let chosen = (home.as_deref() != Some(picked.tree.as_str())).then_some(picked);
    ChosenFolder::save(chosen.as_ref(), data_folder)?;
    let now = Destination::of(data_folder, home);
    let mut record = BackupRecord::read(data_folder);
    record.folder_problem = None;
    if let Some(now) = now {
        record.readdress(&now);
    }
    record.save(data_folder)
}
