use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::saved_file;

const RESTORED_FOLDERS_FILE: &str = "restored-folders.json";

/// The linked folders the last restored backup named, kept on this device until the next restore, and whether the person put off linking them; a library never restored has no such file.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RestoredFolders {
    /// This library came from a backup, until that restore is undone.
    pub restored: bool,
    pub folders: Vec<FolderToLink>,
    pub put_off: bool,
}

/// A folder a restored backup names by its name and where it was, never by its path or grant.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderToLink {
    pub name: String,
    pub place: String,
}

impl RestoredFolders {
    #[must_use]
    pub fn read(data_folder: &Path) -> Self {
        saved_file::read_or_default(&data_folder.join(RESTORED_FOLDERS_FILE))
    }

    /// What a restore just made leaves, its folders asked for even if linking was put off before.
    #[must_use]
    pub const fn named(folders: Vec<FolderToLink>) -> Self {
        Self {
            restored: true,
            folders,
            put_off: false,
        }
    }

    /// Replaces what an earlier restore left with the folders of the one just made, asked for again even if linking was put off before.
    pub fn restored(data_folder: &Path, folders: Vec<FolderToLink>) -> std::io::Result<()> {
        Self::named(folders).save(data_folder)
    }

    /// Remembers that the person chose not to link the folders now.
    pub fn put_off(data_folder: &Path) -> std::io::Result<()> {
        Self {
            put_off: true,
            ..Self::read(data_folder)
        }
        .save(data_folder)
    }

    pub fn save(&self, data_folder: &Path) -> std::io::Result<()> {
        saved_file::save(&data_folder.join(RESTORED_FOLDERS_FILE), self)
    }
}
