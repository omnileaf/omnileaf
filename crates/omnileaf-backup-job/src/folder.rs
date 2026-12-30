use std::{
    fmt,
    fs::{self, File, OpenOptions},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write},
    path::PathBuf,
};

use crate::{record::digest_of, saved_file::sync_folder};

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

    /// Whether the folder says for certain that it was deleted, rather than failing to answer as one on a card taken out or behind a provider that is offline does.
    fn no_longer_exists(&self) -> bool {
        false
    }

    fn names(&self) -> io::Result<Vec<String>> {
        Ok(self.files()?.into_iter().map(|file| file.name).collect())
    }

    /// Writes `bytes` as a new file, flushes it to storage, reads it back and compares, failing unless the file holds exactly those bytes.
    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()>;

    /// The first `limit` bytes of a file, or all of them when it holds fewer.
    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>>;

    /// What the first `limit` bytes of a file are, or all of them when it holds fewer, without holding them in memory where the folder can read a little at a time.
    fn contents(&self, name: &str, limit: u64) -> io::Result<Contents> {
        Ok(Contents::of(&self.read(name, limit)?))
    }

    /// Fails with [`NamedOtherwise`] when the folder gave the file a third name and would not give the first back.
    fn rename(&self, from: &str, to: &str) -> io::Result<()>;

    fn delete(&self, name: &str) -> io::Result<()>;

    /// Deletes a file only while it holds exactly `contents`, so another saved over it since it was read stays.
    fn delete_if_holds(&self, name: &str, contents: &Contents) -> io::Result<()> {
        if self.contents(name, contents.size.saturating_add(1))? == *contents {
            self.delete(name)
        } else {
            Err(io::Error::other("the file holds something else by now"))
        }
    }
}

/// The name a file has after a rename that gave it neither the name asked for nor its old one back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NamedOtherwise(pub String);

impl fmt::Display for NamedOtherwise {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("the folder gave the file another name")
    }
}

impl std::error::Error for NamedOtherwise {}

impl NamedOtherwise {
    pub(crate) fn told_by(error: &io::Error) -> Option<&str> {
        let told = error.get_ref()?.downcast_ref::<Self>()?;
        Some(&told.0)
    }
}

/// What tells a file's bytes from any others: how many there are, and their BLAKE3 digest in hex.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Contents {
    pub size: u64,
    pub digest: String,
}

impl Contents {
    pub(crate) fn of(bytes: &[u8]) -> Self {
        Self {
            size: bytes.len() as u64,
            digest: digest_of(bytes),
        }
    }

    /// Reads what Android's side says a file holds: its size, a slash and its digest.
    #[cfg_attr(
        not(any(target_os = "android", test)),
        expect(dead_code, reason = "only Android's side tells contents as text")
    )]
    pub(crate) fn parse(told: &str) -> io::Result<Self> {
        let unread = || io::Error::other("the folder told a file's contents without its size");
        let (size, digest) = told.split_once('/').ok_or_else(unread)?;
        Ok(Self {
            size: size.parse().map_err(|_| unread())?,
            digest: digest.to_owned(),
        })
    }

    /// Reads a file to its end a little at a time, so no copy of it is held in memory.
    fn read_from(file: impl Read) -> io::Result<Self> {
        let mut digest = blake3::Hasher::new();
        digest.update_reader(file)?;
        Ok(Self {
            size: digest.count(),
            digest: digest.finalize().to_hex().to_string(),
        })
    }
}

/// Reaches the folders picked on Android that backups go to.
pub trait HomeFolders {
    /// The Backups folder of the home folder at `tree`, made when missing; its listing fails when Android no longer lets the app reach it.
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_>;

    /// The folder at `tree` itself, chosen for backups alone; its listing fails when Android no longer lets the app reach it.
    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_>;
}

/// How much of a backup is read back at once, so no second copy of it is held in memory.
const COMPARED_AT_ONCE: usize = 64 * 1024;

fn holds_exactly(written: impl Read, mut bytes: &[u8]) -> io::Result<bool> {
    let mut written = BufReader::with_capacity(COMPARED_AT_ONCE, written);
    loop {
        let read = written.fill_buf()?;
        if read.is_empty() {
            return Ok(bytes.is_empty());
        }
        let Some(rest) = bytes.strip_prefix(read) else {
            return Ok(false);
        };
        bytes = rest;
        let compared = read.len();
        written.consume(compared);
    }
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
        if holds_exactly(file, bytes)? {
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

    fn contents(&self, name: &str, limit: u64) -> io::Result<Contents> {
        Contents::read_from(File::open(self.0.join(name))?.take(limit))
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        if self.0.join(to).exists() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::rename(self.0.join(from), self.0.join(to))?;
        drop(sync_folder(&self.0));
        Ok(())
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        fs::remove_file(self.0.join(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gives a file's bytes and notes the most it was asked for at once.
    struct Counted<'a> {
        bytes: &'a [u8],
        most_asked_for: &'a mut usize,
    }

    impl Read for Counted<'_> {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            *self.most_asked_for = buffer.len().max(*self.most_asked_for);
            self.bytes.read(buffer)
        }
    }

    fn whole_backup() -> Vec<u8> {
        (0..=u8::MAX).cycle().take(1024 * 1024 + 7).collect()
    }

    #[test]
    fn reads_a_backup_back_a_little_at_a_time() {
        let backup = whole_backup();
        let mut most_asked_for = 0;

        let is_whole = holds_exactly(
            Counted {
                bytes: &backup,
                most_asked_for: &mut most_asked_for,
            },
            &backup,
        );

        assert!(is_whole.unwrap());
        assert!(most_asked_for <= COMPARED_AT_ONCE, "{most_asked_for}");
    }

    #[test]
    fn reads_the_contents_android_s_side_tells() {
        let contents = Contents::of(&whole_backup());

        let told = format!("{}/{}", contents.size, contents.digest);

        assert_eq!(Contents::parse(&told).unwrap(), contents);
        assert!(Contents::parse(&contents.digest).is_err());
        assert!(Contents::parse(&format!("/{}", contents.digest)).is_err());
    }

    #[test]
    fn tells_what_a_backup_holds_a_little_at_a_time() {
        let backup = whole_backup();
        let mut most_asked_for = 0;

        let contents = Contents::read_from(Counted {
            bytes: &backup,
            most_asked_for: &mut most_asked_for,
        });

        assert_eq!(contents.unwrap(), Contents::of(&backup));
        assert!(most_asked_for <= COMPARED_AT_ONCE, "{most_asked_for}");
    }

    #[test]
    fn a_file_cut_padded_or_changed_is_not_the_backup_written() {
        let backup = whole_backup();
        let cut = &backup[..backup.len() - 1];
        let mut padded = backup.clone();
        padded.push(0);
        let mut changed = backup.clone();
        *changed.last_mut().unwrap() ^= 1;

        for held in [cut, &padded, &changed, &[]] {
            assert!(!holds_exactly(held, &backup).unwrap());
        }
    }
}
