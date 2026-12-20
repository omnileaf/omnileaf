use std::{
    fs::{self, File, OpenOptions},
    io,
    path::PathBuf,
};

/// Held by the one run that may write into the backup folders, so two writers never interleave there.
pub static FOLDER_STEPS: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The app's own folder that backups go to when the home folder is inside the app or its Backups folder cannot be reached.
pub const PRIVATE_FOLDER: &str = "backups";

/// A folder backups are written into, by name only, since a folder picked on Android has no path; a step the folder refuses for good fails with `io::ErrorKind::Unsupported`.
pub trait BackupFolder {
    /// The names in the folder, failing when the folder can't be reached.
    fn names(&self) -> io::Result<Vec<String>>;

    /// Creates a file open for reading and writing, so it can be read back once written.
    fn create(&self, name: &str) -> io::Result<File>;

    fn rename(&self, from: &str, to: &str) -> io::Result<()>;

    fn delete(&self, name: &str) -> io::Result<()>;
}

/// Reaches the Backups folder inside a home folder picked on Android.
pub trait HomeFolders {
    /// The Backups folder of the home folder at `tree`, made when missing; its listing fails when Android no longer lets the app reach it.
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_>;
}

/// A folder on the device's own file system.
pub struct PathFolder(pub PathBuf);

impl BackupFolder for PathFolder {
    fn names(&self) -> io::Result<Vec<String>> {
        fs::create_dir_all(&self.0)?;
        fs::read_dir(&self.0)?
            .map(|entry| Ok(entry?.file_name().to_string_lossy().into_owned()))
            .collect()
    }

    fn create(&self, name: &str) -> io::Result<File> {
        fs::create_dir_all(&self.0)?;
        OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .open(self.0.join(name))
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        if self.0.join(to).exists() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::rename(self.0.join(from), self.0.join(to))
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        fs::remove_file(self.0.join(name))
    }
}
