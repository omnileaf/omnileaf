use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
};

use serde::{Serialize, de::DeserializeOwned};

/// Reads a small file this crate saved, treating one that is missing or unreadable as never saved.
pub(crate) fn read_or_default<T: DeserializeOwned + Default>(path: &Path) -> T {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Saves through a temporary file renamed over the old one, so a crash leaves either the old file or the new one whole.
pub(crate) fn save<T: Serialize>(path: &Path, value: &T) -> io::Result<()> {
    let bytes = serde_json::to_vec(value).map_err(io::Error::other)?;
    let mut unsaved = path.as_os_str().to_owned();
    unsaved.push(".partial");
    let mut file = File::create(&unsaved)?;
    file.write_all(&bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&unsaved, path)
}

/// Writes a folder's entries to the disk, so a file just renamed into it is still there after a power cut; only a Unix folder can be opened for it.
pub(crate) fn sync_folder(folder: &Path) -> io::Result<()> {
    if cfg!(unix) {
        File::open(folder)?.sync_all()
    } else {
        Ok(())
    }
}
