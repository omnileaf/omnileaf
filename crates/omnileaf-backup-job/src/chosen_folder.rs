use std::{
    fs, io,
    path::Path,
    sync::{Mutex, PoisonError, TryLockError},
};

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
        match Choice::read(data_folder) {
            Choice::Folder(chosen) => Some(chosen),
            Choice::Home | Choice::Lost => None,
        }
    }

    fn save(chosen: Option<&Self>, data_folder: &Path) -> io::Result<()> {
        let folder = this_install(data_folder);
        std::fs::create_dir_all(&folder)?;
        saved_file::save(&folder.join(CHOSEN_FOLDER_FILE), &chosen)
    }
}

/// What the person chose for backups, as saved.
pub(crate) enum Choice {
    /// The home folder's Backups folder, as without a choice.
    Home,
    Folder(ChosenFolder),
    /// A folder was chosen, but the file that names it can no longer be read.
    Lost,
}

impl Choice {
    pub(crate) fn read(data_folder: &Path) -> Self {
        match fs::read(file_of_this_install(data_folder, CHOSEN_FOLDER_FILE)) {
            Ok(saved) => match serde_json::from_slice(&saved) {
                Ok(Some(chosen)) => Self::Folder(chosen),
                Ok(None) => Self::Home,
                Err(_) => Self::Lost,
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => Self::Home,
            Err(_) => Self::Lost,
        }
    }
}

/// Where backups are meant to go now.
pub(crate) enum Meant {
    Folder(Destination),
    /// The home folder is inside the app, or there is none.
    InsideApp,
    /// The folder chosen is not known any more, so backups stay inside the app and never go where nobody chose.
    ChoiceLost,
}

impl Meant {
    pub(crate) fn of(data_folder: &Path, home_tree: Option<String>) -> Self {
        match (Choice::read(data_folder), home_tree) {
            (Choice::Folder(chosen), _) => Self::Folder(Destination {
                place: BackupPlace::ChosenFolder,
                tree: chosen.tree,
                location: Some(chosen.location),
            }),
            (Choice::Lost, _) => Self::ChoiceLost,
            (Choice::Home, Some(tree)) => Self::Folder(Destination {
                place: BackupPlace::HomeBackups,
                tree,
                location: None,
            }),
            (Choice::Home, None) => Self::InsideApp,
        }
    }

    pub(crate) fn read(data_folder: &Path) -> Self {
        Self::of(
            data_folder,
            omnileaf_engine::read_home_tree(data_folder).ok().flatten(),
        )
    }

    pub(crate) const fn folder(&self) -> Option<&Destination> {
        match self {
            Self::Folder(destination) => Some(destination),
            Self::InsideApp | Self::ChoiceLost => None,
        }
    }
}

/// The folder outside the app that backups go to: the one chosen for them, or else the home folder's Backups folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Destination {
    pub(crate) place: BackupPlace,
    pub(crate) tree: String,
    /// Where a chosen folder is, as the page tells it.
    pub(crate) location: Option<String>,
}

impl Destination {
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

/// Sends backups to `picked` from the next run on, which is due at once, or back to the home folder's Backups folder when the home folder itself was picked, and forgets why they could not go where they went before; what earlier folders hold stays there, untouched and uncounted. Once the choice is saved nothing here fails, since the next run mends a record that could not follow it. A run under way is let finish first, `waits` called before waiting for it.
pub fn choose_folder(
    data_folder: &Path,
    picked: ChosenFolder,
    waits: impl FnOnce(),
) -> io::Result<()> {
    choose_folder_between_runs(data_folder, picked, &FOLDER_STEPS, waits)
}

/// Saves the choice while no run holds `folder_steps`, calling `waits` before waiting for one that does.
pub(crate) fn choose_folder_between_runs(
    data_folder: &Path,
    picked: ChosenFolder,
    folder_steps: &Mutex<()>,
    waits: impl FnOnce(),
) -> io::Result<()> {
    let _folder_steps = match folder_steps.try_lock() {
        Ok(held) => held,
        Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(TryLockError::WouldBlock) => {
            waits();
            folder_steps.lock().unwrap_or_else(PoisonError::into_inner)
        }
    };
    let home = omnileaf_engine::read_home_tree(data_folder).ok().flatten();
    let chosen = (home.as_deref() != Some(picked.tree.as_str())).then_some(picked);
    ChosenFolder::save(chosen.as_ref(), data_folder)?;
    let mut record = BackupRecord::read(data_folder);
    record.folder_problem = None;
    record.make_due();
    if let Meant::Folder(now) = Meant::of(data_folder, home) {
        record.readdress(&now);
    }
    drop(record.save(data_folder));
    Ok(())
}
