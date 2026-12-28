use std::{
    fmt,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError},
    time::{Duration, SystemTime},
};

use crate::{
    Details, FileVersion, FormatError, RefusedRead,
    error::read_failed,
    unpacking_turns::{SERVED_UNPACKING, UnpackingTurn},
};

/// How long the app behind a served file may take to answer one read, as long as it may fall silent while it streams a document.
pub const SERVED_READ_LIMIT: Duration = Duration::from_mins(1);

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
    Local(Arc<Local>),
    Served(Arc<Served>),
}

/// A file whose last failed read is noted, since a decoder may pass it off as damage.
#[derive(Debug)]
struct Local {
    file: File,
    failed: Mutex<Option<Lost>>,
    #[cfg(any(test, feature = "worn-out-files"))]
    wear: Option<Arc<dyn Wear>>,
}

/// Decides which reads of a local file fail in a test, as on a worn-out card.
#[cfg(any(test, feature = "worn-out-files"))]
pub trait Wear: fmt::Debug + Send + Sync {
    fn read(&self, bytes: std::ops::Range<u64>) -> io::Result<()>;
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

/// A failed read, which every later read of a served file repeats, since a decoder may pass it off as damage.
#[derive(Debug)]
struct Lost {
    kind: io::ErrorKind,
    message: String,
    is_refused: bool,
}

impl From<File> for StoredFile {
    fn from(file: File) -> Self {
        Self(Source::Local(Arc::new(Local {
            file,
            failed: Mutex::default(),
            #[cfg(any(test, feature = "worn-out-files"))]
            wear: None,
        })))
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

    /// Whether the last use of it met a failed read, after which reads may go on failing until the file is opened again.
    #[must_use]
    pub fn is_lost(&self) -> bool {
        match &self.0 {
            Source::Local(local) => local.failed().is_some(),
            Source::Served(served) => served.lost.get().is_some(),
        }
    }

    pub fn size(&self) -> io::Result<u64> {
        match &self.0 {
            Source::Local(local) => Ok(local.file.metadata()?.len()),
            Source::Served(served) => Ok(served.reading().file.size()),
        }
    }

    pub fn details(&self) -> io::Result<Details> {
        Ok(match &self.0 {
            Source::Local(local) => {
                let metadata = local.file.metadata()?;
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
            Source::Local(local) => FileVersion::from_open_file(&local.file),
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

    /// Reads the file and tells a failed read apart from the damage a decoder may have taken it for.
    pub(crate) fn telling_failed_reads<T>(
        &self,
        path: &Path,
        read: impl FnOnce() -> Result<T, FormatError>,
    ) -> Result<T, FormatError> {
        let Source::Local(local) = &self.0 else {
            return self.unless_lost(path, read());
        };
        *local.failed() = None;
        read().map_err(|error| match &*local.failed() {
            Some(failed) => read_failed(path)(failed.error()),
            None => error,
        })
    }
}

impl From<&io::Error> for Lost {
    fn from(error: &io::Error) -> Self {
        Self {
            kind: error.kind(),
            message: error.to_string(),
            is_refused: RefusedRead::caused(error),
        }
    }
}

impl Local {
    fn failed(&self) -> MutexGuard<'_, Option<Lost>> {
        self.failed.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn read(&self, buffer: &mut [u8]) -> io::Result<usize> {
        self.read_from_disk(buffer).inspect_err(|error| {
            if error.kind() != io::ErrorKind::Interrupted {
                *self.failed() = Some(error.into());
            }
        })
    }

    #[cfg(not(any(test, feature = "worn-out-files")))]
    fn read_from_disk(&self, buffer: &mut [u8]) -> io::Result<usize> {
        (&self.file).read(buffer)
    }

    #[cfg(any(test, feature = "worn-out-files"))]
    fn read_from_disk(&self, buffer: &mut [u8]) -> io::Result<usize> {
        let start = (&self.file).stream_position()?;
        let count = (&self.file).read(buffer)?;
        if let Some(wear) = &self.wear {
            wear.read(start..start.saturating_add(count as u64))?;
        }
        Ok(count)
    }
}

impl Lost {
    fn error(&self) -> io::Error {
        if self.is_refused {
            return RefusedRead::error(self.message.clone());
        }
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
                self.lost.get_or_init(|| error.into());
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
            Source::Local(local) => local.read(buffer),
            Source::Served(served) => served.read(buffer),
        }
    }
}

impl Seek for StoredFile {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        match &self.0 {
            Source::Local(local) => (&local.file).seek(to),
            Source::Served(served) => served.seek(to),
        }
    }
}

#[cfg(any(test, feature = "worn-out-files"))]
impl StoredFile {
    #[must_use]
    pub fn worn_out(file: File, wear: Arc<dyn Wear>) -> Self {
        Self(Source::Local(Arc::new(Local {
            file,
            failed: Mutex::default(),
            wear: Some(wear),
        })))
    }
}

#[cfg(test)]
mod tests {
    use std::{ops::Range, path::PathBuf, sync::Arc};

    use omnileaf_testkit::{
        ArchiveEntry, Compression, Packing, ScratchFolder, cb7, cbz, incompressible_bytes,
    };

    use super::*;
    use crate::{Book, Entry, Limits, LocalStorage, Storage, open_book_in, salvage_book_in};

    const INPUT_OUTPUT_ERROR: i32 = 5;
    /// More than a reader takes in at once, so that some reads miss the bytes no read gets.
    const PAGE_BYTES: usize = 70_000;
    const PAGES: u64 = 3;
    const PLACES_TRIED: usize = 40;

    /// Opens books from a card worn out at the bytes in the range.
    #[derive(Clone, Debug)]
    struct WornOutCard(Range<u64>);

    impl Wear for WornOutCard {
        fn read(&self, bytes: Range<u64>) -> io::Result<()> {
            if bytes.start < self.0.end && bytes.end > self.0.start {
                return Err(io::Error::from_raw_os_error(INPUT_OUTPUT_ERROR));
            }
            Ok(())
        }
    }

    impl Storage for WornOutCard {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            LocalStorage.entries(folder)
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            LocalStorage.details(path)
        }

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
            Ok(StoredFile::worn_out(
                File::open(file)?,
                Arc::new(self.clone()),
            ))
        }
    }

    fn books() -> Vec<(&'static str, Vec<u8>)> {
        let mut entries: Vec<ArchiveEntry> = (0..PAGES)
            .map(|page| ArchiveEntry {
                name: format!("{page}.png"),
                bytes: incompressible_bytes(page, PAGE_BYTES),
            })
            .collect();
        entries.push(ArchiveEntry {
            name: "ComicInfo.xml".to_owned(),
            bytes: b"<ComicInfo><Series>Sample Series 01</Series></ComicInfo>".to_vec(),
        });
        vec![
            ("stored", cbz(&entries, Compression::Stored).unwrap()),
            ("deflated", cbz(&entries, Compression::Deflated).unwrap()),
            ("solid 7z", cb7(&entries, Packing::Solid).unwrap()),
            ("7z", cb7(&entries, Packing::PerEntry).unwrap()),
        ]
    }

    fn open(path: &Path, unreadable: Range<u64>) -> Result<Book, FormatError> {
        open_book_in(Arc::new(WornOutCard(unreadable)), path, &Limits::default())
    }

    /// Every failure met while reading all of the book.
    fn failures(book: &mut Book) -> Vec<FormatError> {
        let details = book.comic_info().err();
        let pages = (0..book.pages().len()).filter_map(|page| book.read_page(page).err());
        details
            .into_iter()
            .chain(pages.collect::<Vec<_>>())
            .collect()
    }

    fn written(folder: &ScratchFolder, name: &str, book: &[u8]) -> PathBuf {
        folder.write(name, book)
    }

    #[test]
    fn never_takes_bytes_no_read_gets_for_damage() {
        let folder = ScratchFolder::new("worn-out-card");
        for (name, book) in books() {
            let path = written(&folder, name, &book);
            let mut failed = 0;
            for place in (0..book.len()).step_by(book.len() / PLACES_TRIED) {
                let place = place as u64;

                let failures = match open(&path, place..place + 1) {
                    Ok(mut opened) => failures(&mut opened),
                    Err(failure) => vec![failure],
                };

                failed += failures.len();
                assert!(
                    failures.iter().all(FormatError::is_failed_read),
                    "{name} unreadable at {place}: {failures:?}"
                );
            }
            assert!(failed > 0, "no read of {name} failed");
        }
    }

    #[test]
    fn opens_with_the_pages_it_gets_when_no_read_gets_its_index() {
        let folder = ScratchFolder::new("unread-index");
        let (name, book) = books().swap_remove(0);
        let path = written(&folder, name, &book);
        let end = book.len() as u64;
        let storage: Arc<dyn Storage> = Arc::new(WornOutCard(end - 1..end));

        let opened = salvage_book_in(&storage, &path, &Limits::default()).unwrap();

        assert_eq!(opened.pages().len() as u64, PAGES);
    }

    #[test]
    fn never_takes_damage_for_a_failed_read() {
        let folder = ScratchFolder::new("damaged-books");
        for (name, mut book) in books() {
            let middle = book.len() / 2;
            book[middle] ^= 0xff;
            let path = written(&folder, name, &book);

            let failures = failures(&mut open(&path, 0..0).unwrap());

            assert!(!failures.is_empty(), "{name} read whole");
            assert!(
                !failures.iter().any(FormatError::is_failed_read),
                "{name}: {failures:?}"
            );
        }
    }

    /// A file its storage turns every read of down.
    #[derive(Debug)]
    struct TurnedDown;

    impl ServedFile for TurnedDown {
        fn provider(&self) -> &'static str {
            "shelf.test"
        }

        fn size(&self) -> u64 {
            1
        }

        fn modified(&self) -> Option<SystemTime> {
            None
        }

        fn read_at(&mut self, _offset: u64, _buffer: &mut [u8]) -> io::Result<usize> {
            Err(RefusedRead::error("an earlier read is unanswered".into()))
        }
    }

    #[test]
    fn tells_a_refused_read_again_as_refused() {
        let mut file = StoredFile::served(Box::new(TurnedDown));

        let reads = [(); 2].map(|()| file.read(&mut [0]).unwrap_err());

        assert!(reads.iter().all(RefusedRead::caused), "{reads:?}");
    }

    #[test]
    fn is_lost_from_a_failed_read_until_the_next_use_that_works() {
        let folder = ScratchFolder::new("lost-local-file");
        let (name, book) = books().swap_remove(0);
        let path = written(&folder, name, &book);
        let past_all_that_opening_reads = 2 * PAGE_BYTES as u64 - 2_000;
        let unreadable = past_all_that_opening_reads..past_all_that_opening_reads + 1;
        let mut opened = open(&path, unreadable).unwrap();
        let is_lost = |book: &Book| book.file().unwrap().is_lost();
        let before = is_lost(&opened);

        opened.read_page(1).unwrap_err();
        let after_a_failure = is_lost(&opened);
        opened.read_page(2).unwrap();

        assert_eq!(
            [before, after_a_failure, is_lost(&opened)],
            [false, true, false]
        );
    }
}
