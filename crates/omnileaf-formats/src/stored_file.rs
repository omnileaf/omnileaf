use std::{
    fmt,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError},
    time::SystemTime,
};

use crate::{
    Details, FileVersion, FormatError,
    error::read_failed,
    unpacking_turns::{SERVED_UNPACKING, UnpackingTurn},
};

/// A file this process never reads itself, since a read its provider doesn't answer would hold the thread for good.
pub trait ServedFile: fmt::Debug + Send {
    /// Names the app that answers the reads, which may fall silent without the others.
    fn provider(&self) -> &str;
    fn size(&self) -> u64;
    fn modified(&self) -> Option<SystemTime>;
    /// Reads as `pread` does, so nothing read before the end means the file ends there.
    fn read_at(&mut self, offset: u64, buffer: &mut [u8]) -> io::Result<usize>;
}

/// A file a storage opened, whose clones share one position as the clones of a `File` do.
#[derive(Clone, Debug)]
pub struct StoredFile(Source);

#[derive(Clone, Debug)]
enum Source {
    Local(Arc<File>),
    Served(Arc<Served>),
}

#[derive(Debug)]
struct Served {
    provider: Arc<str>,
    reading: Mutex<Reading>,
    lost: OnceLock<Lost>,
}

#[derive(Debug)]
struct Reading {
    file: Box<dyn ServedFile>,
    position: u64,
}

/// The first failed read of a served file, which every later read repeats, since a decoder may pass a failed read off as damage.
#[derive(Debug)]
struct Lost {
    kind: io::ErrorKind,
    message: String,
}

impl From<File> for StoredFile {
    fn from(file: File) -> Self {
        Self(Source::Local(Arc::new(file)))
    }
}

impl StoredFile {
    #[must_use]
    pub fn served(file: Box<dyn ServedFile>) -> Self {
        Self(Source::Served(Arc::new(Served {
            provider: Arc::from(file.provider()),
            reading: Mutex::new(Reading { file, position: 0 }),
            lost: OnceLock::new(),
        })))
    }

    #[must_use]
    pub fn is_served(&self) -> bool {
        matches!(self.0, Source::Served(_))
    }

    /// Whether a read of it failed, after which every read does until the file is opened again.
    #[must_use]
    pub fn is_lost(&self) -> bool {
        matches!(&self.0, Source::Served(served) if served.lost.get().is_some())
    }

    pub fn size(&self) -> io::Result<u64> {
        match &self.0 {
            Source::Local(file) => Ok(file.metadata()?.len()),
            Source::Served(served) => Ok(served.reading().file.size()),
        }
    }

    pub fn details(&self) -> io::Result<Details> {
        Ok(match &self.0 {
            Source::Local(file) => {
                let metadata = file.metadata()?;
                Details::File {
                    size: metadata.len(),
                    modified: metadata.modified().ok(),
                }
            }
            Source::Served(served) => {
                let file = &served.reading().file;
                Details::File {
                    size: file.size(),
                    modified: file.modified(),
                }
            }
        })
    }

    /// Returns no version for a served file, which its provider numbers afresh each time it opens it.
    pub(crate) fn version(&self) -> io::Result<Option<FileVersion>> {
        match &self.0 {
            Source::Local(file) => FileVersion::from_open_file(file),
            Source::Served(_) => Ok(None),
        }
    }

    /// Waits for the turn to unpack a solid archive among those served files hold, none for a file read here.
    pub(crate) fn unpacking_turn(&self) -> Option<UnpackingTurn> {
        match &self.0 {
            Source::Local(_) => None,
            Source::Served(served) => Some(SERVED_UNPACKING.wait_for(&served.provider)),
        }
    }

    /// Answers with the read that failed in place of what a decoder made of the bytes it didn't get.
    pub(crate) fn unless_lost<T>(
        &self,
        path: &Path,
        outcome: Result<T, FormatError>,
    ) -> Result<T, FormatError> {
        let Source::Served(served) = &self.0 else {
            return outcome;
        };
        match served.lost.get() {
            Some(lost) => Err(read_failed(path)(lost.error())),
            None => outcome,
        }
    }
}

impl Lost {
    fn error(&self) -> io::Error {
        io::Error::new(self.kind, self.message.clone())
    }
}

impl Served {
    fn reading(&self) -> MutexGuard<'_, Reading> {
        self.reading.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn read(&self, buffer: &mut [u8]) -> io::Result<usize> {
        let mut reading = self.reading();
        if let Some(lost) = self.lost.get() {
            return Err(lost.error());
        }
        let position = reading.position;
        let count = reading
            .file
            .read_at(position, buffer)
            .inspect_err(|error| {
                self.lost.get_or_init(|| Lost {
                    kind: error.kind(),
                    message: error.to_string(),
                });
            })?;
        reading.position = position.saturating_add(count as u64);
        Ok(count)
    }

    fn seek(&self, to: SeekFrom) -> io::Result<u64> {
        let mut reading = self.reading();
        let moved = match to {
            SeekFrom::Start(offset) => Some(offset),
            SeekFrom::End(offset) => reading.file.size().checked_add_signed(offset),
            SeekFrom::Current(offset) => reading.position.checked_add_signed(offset),
        };
        reading.position = moved.ok_or(io::ErrorKind::InvalidInput)?;
        Ok(reading.position)
    }
}

impl Read for StoredFile {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        match &self.0 {
            Source::Local(file) => (&mut &**file).read(buffer),
            Source::Served(served) => served.read(buffer),
        }
    }
}

impl Seek for StoredFile {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        match &self.0 {
            Source::Local(file) => (&mut &**file).seek(to),
            Source::Served(served) => served.seek(to),
        }
    }
}
