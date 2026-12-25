use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    path::PathBuf,
};

/// Held by the one run that may write into the backup folders, so two writers never interleave there.
pub static FOLDER_STEPS: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The app's own folder that backups go to when the home folder is inside the app or its Backups folder cannot be reached.
pub const PRIVATE_FOLDER: &str = "backups";

/// What Android's side lists in place of a folder's size.
const FOLDER_SIZE: &str = "folder";

/// A file, or a folder, as the folder that holds it lists it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedFile {
    pub name: String,
    /// Absent when the folder tells no size.
    pub size: Option<u64>,
    pub is_folder: bool,
}

impl ListedFile {
    /// Reads a file as Android's side lists it: its size, empty when unknown, or `folder`, then a slash and its name.
    pub fn parse(listed: &str) -> io::Result<Self> {
        let (size, name) = listed
            .split_once('/')
            .ok_or_else(|| io::Error::other("the folder listed a file without its size"))?;
        Ok(Self {
            name: name.to_owned(),
            size: size.parse().ok(),
            is_folder: size == FOLDER_SIZE,
        })
    }
}

/// A folder backups are written into, by name only, since a folder picked on Android has no path; a step the folder refuses for good fails with `io::ErrorKind::Unsupported`.
pub trait BackupFolder {
    /// The files in the folder, failing when the folder can't be reached.
    fn files(&self) -> io::Result<Vec<ListedFile>>;

    fn names(&self) -> io::Result<Vec<String>> {
        Ok(self.files()?.into_iter().map(|file| file.name).collect())
    }

    /// Writes `bytes` as a new file, flushes it to storage, reads it back and compares, failing unless the file holds exactly those bytes.
    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()>;

    /// The first `limit` bytes of a file, or all of them when it holds fewer.
    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>>;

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
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        fs::create_dir_all(&self.0)?;
        fs::read_dir(&self.0)?
            .map(|entry| {
                let entry = entry?;
                let details = entry.metadata().ok();
                Ok(ListedFile {
                    name: entry.file_name().to_string_lossy().into_owned(),
                    is_folder: details.as_ref().is_some_and(fs::Metadata::is_dir),
                    size: details.map(|details| details.len()),
                })
            })
            .collect()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        fs::create_dir_all(&self.0)?;
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .open(self.0.join(name))?;
        file.write_all(bytes)?;
        file.sync_all()?;
        file.seek(SeekFrom::Start(0))?;
        let mut read_back = Vec::with_capacity(bytes.len());
        file.read_to_end(&mut read_back)?;
        if read_back == bytes {
            Ok(())
        } else {
            Err(io::Error::other(
                "the file read back differs from what was written",
            ))
        }
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        File::open(self.0.join(name))?
            .take(limit)
            .read_to_end(&mut bytes)?;
        Ok(bytes)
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
