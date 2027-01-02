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

use omnileaf_formats::{FileVersion, Limits, StoredFile};
#[cfg(unix)]
use rustix::{
    event::{PollFd, PollFlags, Timespec, poll},
    io::Errno,
};

use crate::{helper_reads::ProviderFiles, questions::Questions};

/// How long a provider may take to send the first byte, since a cloud app may hand its stream over at once and download the whole book before it writes to it.
const FIRST_BYTE_LIMIT: Duration = Duration::from_mins(5);

/// How long a provider that has begun to send may then send nothing before its copy is given up, the minute one step of a backup has.
const SILENCE_LIMIT: Duration = Duration::from_mins(1);

/// As much as a pipe holds, so a provider that is ahead is caught up with in one read.
const COPIED_AT_ONCE: usize = 64 * 1024;

static COPIES_MADE: AtomicU64 = AtomicU64::new(0);

/// Makes documents fit to seek in, each copy of a streamed one unlinked as soon as it is made.
#[derive(Debug)]
pub(crate) struct StreamedCopies {
    provider: ProviderFiles,
    questions: Questions,
    folder: PathBuf,
    limit: u64,
    first_byte: Duration,
    silence: Duration,
}

/// A streamed document whose reads fail once its provider has sent nothing for as long as `patience`, which is `silence` after the first byte.
struct Heard {
    document: File,
    questions: Questions,
    patience: Duration,
    silence: Duration,
}

impl StreamedCopies {
    pub(crate) fn new(provider: ProviderFiles, folder: PathBuf) -> Self {
        Self {
            provider,
            questions: Questions::default(),
            folder,
            limit: Limits::default().max_total_bytes,
            first_byte: FIRST_BYTE_LIMIT,
            silence: SILENCE_LIMIT,
        }
    }

    /// Copies nothing larger than `most_bytes`, the limit of a book otherwise.
    #[cfg(any(target_os = "android", target_os = "linux"))]
    pub(crate) fn limited_to(self, most_bytes: u64) -> Self {
        Self {
            limit: most_bytes,
            ..self
        }
    }

    /// Everything asked of the provider, which its other calls are to be asked through too.
    pub(crate) fn questions(&self) -> &Questions {
        &self.questions
    }

    /// Whether the documents whose reads the provider answers would be refused now.
    pub(crate) fn refuses_reads(&self) -> bool {
        self.provider.refuses_reads()
    }

    pub(crate) fn seekable(&self, document: File) -> io::Result<StoredFile> {
        if self.provider.must_read(&document)? {
            self.provider.open(&document, &self.questions)
        } else if document.metadata().is_ok_and(|metadata| metadata.is_file()) {
            Ok(document.into())
        } else {
            self.copy_heard(document).map(StoredFile::from)
        }
    }

    /// Returns no version for a document the provider answers the reads of, which may not even be asked its size here.
    pub(crate) fn version(&self, document: &File) -> io::Result<Option<FileVersion>> {
        if self.provider.must_read(document)? {
            Ok(None)
        } else {
            FileVersion::from_open_file(document)
        }
    }

    #[cfg(any(target_os = "android", target_os = "linux"))]
    pub(crate) fn copy(&self, document: File) -> io::Result<File> {
        if self.provider.must_read(&document)? {
            self.copy_of(self.provider.open(&document, &self.questions)?)
        } else {
            self.copy_heard(document)
        }
    }

    fn copy_heard(&self, document: File) -> io::Result<File> {
        self.copy_of(Heard {
            document,
            questions: self.questions.clone(),
            patience: self.first_byte,
            silence: self.silence,
        })
    }

    fn copy_of(&self, document: impl Read) -> io::Result<File> {
        let mut copy = self.unnamed_copy()?;
        let mut document =
            BufReader::with_capacity(COPIED_AT_ONCE, document.take(self.limit.saturating_add(1)));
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
        self.questions.ask(|| {
            wait_to_hear(&self.document, self.patience)?;
            self.patience = self.silence;
            self.document.read(buffer)
        })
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
        path::Path,
        thread,
    };

    use omnileaf_testkit::{GENEROUS_WAIT, ScratchFolder, wait_until};

    use super::*;

    const PROVIDER: &str = "content://documents.test/tree/shelf";
    const BOOK: &[u8] = b"book";
    const MOMENT: Duration = Duration::from_millis(50);
    const A_WHILE: Duration = Duration::from_secs(5);
    const AGES: Duration = Duration::from_hours(1);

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

    /// A provider that sent all of a document and hung up before anyone read it.
    fn sent(document: &[u8]) -> File {
        stalled(document).0
    }

    fn copies_in(folder: &Path) -> StreamedCopies {
        StreamedCopies::new(ProviderFiles::of(PROVIDER), folder.to_path_buf())
    }

    fn waiting_for(first_byte: Duration, next: Duration, folder: &ScratchFolder) -> StreamedCopies {
        StreamedCopies {
            first_byte,
            silence: next,
            ..copies_in(folder.path())
        }
    }

    fn heard(document: File, first_byte: Duration, next: Duration) -> Heard {
        Heard {
            document,
            questions: Questions::default(),
            patience: first_byte,
            silence: next,
        }
    }

    fn one_byte(document: &mut Heard) -> io::Result<u8> {
        let mut byte = [0];
        document.read_exact(&mut byte)?;
        Ok(byte[0])
    }

    /// Sends the byte only after the reader had time to begin waiting for it.
    fn send_late(mut provider: PipeWriter, byte: u8) {
        thread::spawn(move || {
            thread::sleep(MOMENT);
            let _ = provider.write_all(&[byte]);
        });
    }

    fn read_all(mut file: impl Read) -> Vec<u8> {
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn copies_a_streamed_document_into_a_file_it_can_seek() {
        let folder = ScratchFolder::new("streamed-copies");
        let copies = copies_in(folder.path());

        let mut file = copies.seekable(streamed(BOOK)).unwrap();
        file.seek(SeekFrom::Start(1)).unwrap();

        assert_eq!(read_all(file), b"ook");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }

    #[test]
    fn copies_a_streamed_document_past_a_copy_left_behind() {
        let folder = ScratchFolder::new("left-behind-copies");
        let copies = copies_in(folder.path());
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
            ..copies_in(folder.path())
        };

        let refused = copies.seekable(streamed(BOOK));

        assert_eq!(refused.unwrap_err().kind(), io::ErrorKind::FileTooLarge);
    }

    #[test]
    fn gives_up_on_a_document_its_provider_stopped_sending() {
        let folder = ScratchFolder::new("stalled-copies");
        let copies = waiting_for(A_WHILE, MOMENT, &folder);
        let (document, mut provider) = stalled(b"bo");
        let started = Instant::now();

        let given_up = copies.seekable(document);

        assert!(started.elapsed() < A_WHILE);
        assert_eq!(given_up.unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(
            provider.write_all(b"ok").unwrap_err().kind(),
            io::ErrorKind::BrokenPipe
        );
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }

    #[test]
    fn gives_up_on_a_document_its_provider_never_began_to_send() {
        let folder = ScratchFolder::new("copies-never-begun");
        let copies = waiting_for(MOMENT, A_WHILE, &folder);
        let (document, _provider) = stalled(b"");
        let started = Instant::now();

        let given_up = copies.seekable(document);

        assert!(started.elapsed() < A_WHILE);
        assert_eq!(given_up.unwrap_err().kind(), io::ErrorKind::TimedOut);
    }

    #[test]
    fn is_silent_while_a_document_it_copies_stops_coming() {
        let folder = ScratchFolder::new("silent-copies");
        let copies = waiting_for(AGES, AGES, &folder);
        let (document, provider) = stalled(b"bo");

        thread::scope(|scope| {
            let copying = scope.spawn(|| copies.seekable(document));
            assert!(wait_until(GENEROUS_WAIT, || {
                copies.questions().silent_for() > Some(MOMENT)
            }));
            drop(provider);
            copying.join().unwrap().unwrap();
        });

        assert_eq!(copies.questions().silent_for(), None);
    }

    #[test]
    fn copies_a_document_that_comes_after_one_it_gave_up_on() {
        let folder = ScratchFolder::new("copies-after-a-stall");
        let copies = waiting_for(MOMENT, MOMENT, &folder);
        let (document, _provider) = stalled(b"bo");
        copies.seekable(document).unwrap_err();

        let file = copies.seekable(sent(BOOK)).unwrap();

        assert_eq!(read_all(file), BOOK);
    }

    #[test]
    fn waits_longer_for_the_first_byte_than_for_the_next() {
        let (document, provider) = stalled(b"");
        let mut document = heard(document, AGES, Duration::ZERO);
        send_late(provider, 1);

        assert_eq!(one_byte(&mut document).unwrap(), 1);
    }

    #[test]
    fn waits_for_a_later_byte_as_long_as_the_silence_it_allows() {
        let (document, provider) = stalled(&[1]);
        let mut document = heard(document, Duration::ZERO, AGES);
        one_byte(&mut document).unwrap();
        send_late(provider, 2);

        assert_eq!(one_byte(&mut document).unwrap(), 2);
    }

    #[test]
    fn waits_for_a_document_that_keeps_coming_longer_than_the_silence_it_allows() {
        let folder = ScratchFolder::new("slow-copies");
        let copies = waiting_for(AGES, Duration::from_secs(3), &folder);
        let (document, mut provider) = stalled(&[0]);
        thread::spawn(move || {
            for byte in 1..5 {
                thread::sleep(Duration::from_millis(900));
                provider.write_all(&[byte]).unwrap();
            }
        });

        let file = copies.seekable(document).unwrap();

        assert_eq!(read_all(file), [0, 1, 2, 3, 4]);
    }

    #[test]
    fn leaves_a_document_that_is_already_a_file_alone() {
        let folder = ScratchFolder::new("seekable-copies");
        let book = File::open(folder.write("a.cbz", BOOK)).unwrap();
        let copies = copies_in(&folder.path().join("copies"));

        let file = copies.seekable(book).unwrap();

        assert_eq!(read_all(file), BOOK);
        assert!(!folder.path().join("copies").exists());
    }
}
