#[cfg(unix)]
use std::time::Instant;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufReader, Read, Seek, SeekFrom},
    path::PathBuf,
    process,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

use omnileaf_formats::Limits;
#[cfg(unix)]
use rustix::{
    event::{PollFd, PollFlags, Timespec, poll},
    io::Errno,
};

/// How long another app may send nothing of a document before its copy is given up, the minute one step of a backup has.
const SILENCE_LIMIT: Duration = Duration::from_mins(1);

/// As much as a pipe holds, so a provider that is ahead is caught up with in one read.
const COPIED_AT_ONCE: usize = 64 * 1024;

static COPIES_MADE: AtomicU64 = AtomicU64::new(0);

/// Holds the copies of streamed documents a reader can seek in, each unlinked as soon as it is made.
#[derive(Debug)]
pub(crate) struct StreamedCopies {
    folder: PathBuf,
    limit: u64,
    silence: Duration,
}

/// A streamed document whose reads fail once its provider has sent nothing for as long as `silence`.
struct Heard {
    document: File,
    silence: Duration,
}

impl StreamedCopies {
    pub(crate) fn new(folder: PathBuf) -> Self {
        Self {
            folder,
            limit: Limits::default().max_total_bytes,
            silence: SILENCE_LIMIT,
        }
    }

    pub(crate) fn seekable(&self, document: File) -> io::Result<File> {
        if document.metadata().is_ok_and(|metadata| metadata.is_file()) {
            Ok(document)
        } else {
            self.copy(document)
        }
    }

    pub(crate) fn copy(&self, streamed: File) -> io::Result<File> {
        let mut copy = self.unnamed_copy()?;
        let heard = Heard {
            document: streamed,
            silence: self.silence,
        };
        let mut document =
            BufReader::with_capacity(COPIED_AT_ONCE, heard.take(self.limit.saturating_add(1)));
        let copied = io::copy(&mut document, &mut copy)?;
        if copied > self.limit {
            return Err(io::Error::new(
                io::ErrorKind::FileTooLarge,
                format!("streamed document is over {} bytes", self.limit),
            ));
        }
        copy.seek(SeekFrom::Start(0))?;
        Ok(copy)
    }

    fn unnamed_copy(&self) -> io::Result<File> {
        fs::create_dir_all(&self.folder)?;
        loop {
            let serial = COPIES_MADE.fetch_add(1, Ordering::Relaxed);
            let path = self.folder.join(format!("{}-{serial}", process::id()));
            let created = OpenOptions::new()
                .read(true)
                .write(true)
                .create_new(true)
                .open(&path);
            match created {
                Ok(copy) => {
                    fs::remove_file(&path)?;
                    return Ok(copy);
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
    }
}

impl Read for Heard {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        wait_to_hear(&self.document, self.silence)?;
        self.document.read(buffer)
    }
}

/// Waits until a read would no longer block, which the end of the document and a provider that died also bring about.
#[cfg(unix)]
fn wait_to_hear(document: &File, silence: Duration) -> io::Result<()> {
    let given_up = Instant::now() + silence;
    loop {
        let left = given_up.saturating_duration_since(Instant::now());
        let left = Timespec::try_from(left).map_err(io::Error::other)?;
        match poll(&mut [PollFd::new(document, PollFlags::IN)], Some(&left)) {
            Ok(0) => {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    format!("the document's provider sent nothing for {silence:?}"),
                ));
            }
            Ok(_) => return Ok(()),
            Err(Errno::INTR) => {}
            Err(error) => return Err(error.into()),
        }
    }
}

/// Only Unix systems hand documents over as streams.
#[cfg(not(unix))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "the Unix function it stands in for gives up"
)]
fn wait_to_hear(_document: &File, _silence: Duration) -> io::Result<()> {
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    #![expect(
        clippy::unwrap_used,
        reason = "each test builds its own scratch files, so a failed set-up should stop it"
    )]

    use std::{
        io::{PipeWriter, Write},
        os::fd::OwnedFd,
        thread,
    };

    use omnileaf_testkit::ScratchFolder;

    use super::*;

    const BOOK: &[u8] = b"book";

    fn streamed(bytes: &'static [u8]) -> File {
        let (reader, mut writer) = io::pipe().unwrap();
        thread::spawn(move || {
            let _ = writer.write_all(bytes);
        });
        File::from(OwnedFd::from(reader))
    }

    /// A provider that sent the start of a document and then neither more of it nor its end.
    fn stalled(start: &[u8]) -> (File, PipeWriter) {
        let (reader, mut writer) = io::pipe().unwrap();
        writer.write_all(start).unwrap();
        (File::from(OwnedFd::from(reader)), writer)
    }

    fn giving_up_after(silence: Duration, folder: &ScratchFolder) -> StreamedCopies {
        StreamedCopies {
            silence,
            ..StreamedCopies::new(folder.path().to_path_buf())
        }
    }

    fn read_all(mut file: File) -> Vec<u8> {
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn copies_a_streamed_document_into_a_file_it_can_seek() {
        let folder = ScratchFolder::new("streamed-copies");
        let copies = StreamedCopies::new(folder.path().to_path_buf());

        let mut file = copies.seekable(streamed(BOOK)).unwrap();
        file.seek(SeekFrom::Start(1)).unwrap();

        assert_eq!(read_all(file), b"ook");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }

    #[test]
    fn copies_a_streamed_document_past_a_copy_left_behind() {
        let folder = ScratchFolder::new("left-behind-copies");
        let copies = StreamedCopies::new(folder.path().to_path_buf());
        let left_behind = format!("{}-{}", process::id(), COPIES_MADE.load(Ordering::SeqCst));
        folder.write(&left_behind, b"");

        let file = copies.seekable(streamed(BOOK)).unwrap();

        assert_eq!(read_all(file), BOOK);
    }

    #[test]
    fn refuses_a_streamed_document_larger_than_the_limit() {
        let folder = ScratchFolder::new("limited-copies");
        let copies = StreamedCopies {
            limit: 3,
            ..StreamedCopies::new(folder.path().to_path_buf())
        };

        let refused = copies.seekable(streamed(BOOK));

        assert_eq!(refused.unwrap_err().kind(), io::ErrorKind::FileTooLarge);
    }

    #[test]
    fn gives_up_on_a_document_its_provider_stopped_sending() {
        let folder = ScratchFolder::new("stalled-copies");
        let copies = giving_up_after(Duration::from_millis(50), &folder);
        let (document, mut provider) = stalled(b"bo");

        let given_up = copies.seekable(document);

        assert_eq!(given_up.unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(
            provider.write_all(b"ok").unwrap_err().kind(),
            io::ErrorKind::BrokenPipe
        );
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }

    #[test]
    fn copies_a_document_that_comes_after_one_it_gave_up_on() {
        let folder = ScratchFolder::new("copies-after-a-stall");
        let copies = giving_up_after(Duration::from_millis(500), &folder);
        let (document, _provider) = stalled(b"bo");
        copies.seekable(document).unwrap_err();

        let file = copies.seekable(streamed(BOOK)).unwrap();

        assert_eq!(read_all(file), BOOK);
    }

    #[test]
    fn waits_for_a_document_that_keeps_coming_longer_than_the_silence_it_allows() {
        let folder = ScratchFolder::new("slow-copies");
        let copies = giving_up_after(Duration::from_secs(1), &folder);
        let (document, mut provider) = stalled(b"");
        thread::spawn(move || {
            for byte in 0..6 {
                thread::sleep(Duration::from_millis(250));
                provider.write_all(&[byte]).unwrap();
            }
        });

        let file = copies.seekable(document).unwrap();

        assert_eq!(read_all(file), [0, 1, 2, 3, 4, 5]);
    }

    #[test]
    fn leaves_a_document_that_is_already_a_file_alone() {
        let folder = ScratchFolder::new("seekable-copies");
        let book = File::open(folder.write("a.cbz", BOOK)).unwrap();
        let copies = StreamedCopies::new(folder.path().join("copies"));

        let file = copies.seekable(book).unwrap();

        assert_eq!(read_all(file), BOOK);
        assert!(!folder.path().join("copies").exists());
    }
}
