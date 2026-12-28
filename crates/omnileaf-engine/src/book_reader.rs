use std::{
    collections::BTreeSet,
    num::NonZeroUsize,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering},
    },
};

use omnileaf_db::catalog::{BookDetails, BookFile, NewSeries, ScannedBook, SeriesFolder};
use omnileaf_formats::{Book, Details, FormatError, Limits, RecognisedBook, recognise_book_in};
use omnileaf_sync_proto::Fingerprint;
use tokio::{sync::oneshot, task::spawn_blocking};

use crate::{
    LibraryError,
    book_details::read_details,
    book_numbering::FileNumbers,
    byte_budget::ByteBudget,
    decode_permits::DecodePermits,
    device_class::{IS_MOBILE, MEBIBYTE},
    file_stamp::{FileStamp, page_bytes},
    library_layout::{FoundBook, folder_name},
    overlapped_reads::{Company, Overlap, Overlapped, read_at_most},
    placement::{Placement, place_book},
    saturating_u32::saturating_u32,
    scan_target::Target,
    series_naming::series_named_in_files,
    unreadable_book::{UnreadableBook, warn_unreadable},
};

pub(crate) const BOOKS_PER_BATCH: usize = 32;
/// Each open through Android's storage access framework waits on a round trip to the documents provider, so a scan reads this many books at once to overlap those waits.
const BOOKS_READ_AT_ONCE: NonZeroUsize = NonZeroUsize::MIN.saturating_add(7);
/// Android copies a document its provider can only stream into the cache before it is read, so a phone keeps at most this many listed bytes of books open at once.
const BOOK_BYTES_OPEN_AT_ONCE: u64 = (if IS_MOBILE {
    1024
} else {
    MEBIBYTES_THAT_NEVER_LIMIT_A_DESKTOP
}) * MEBIBYTE as u64;
const MEBIBYTES_THAT_NEVER_LIMIT_A_DESKTOP: u64 = 64 * 1024;
const ONE_AT_A_TIME: NonZeroUsize = NonZeroUsize::MIN;
/// One time-out may be the fault of that file alone.
const TIME_OUTS_THAT_MAY_BE_SILENCE: usize = 2;
/// One archive at a time, since a phone's OS ends an app holding too much memory while an archive's index and comic details are decoded.
const ARCHIVES_PARSED_AT_ONCE: usize = 1;

fn is_timed_out(book: &Result<ScannedBook, UnreadableBook>) -> bool {
    book.as_ref().is_err_and(UnreadableBook::has_timed_out)
}

fn is_not_reached(book: &Result<ScannedBook, UnreadableBook>) -> bool {
    matches!(book, Err(UnreadableBook::NotReached))
}

#[derive(Clone)]
pub(crate) struct BookReader {
    target: Target,
    decodes: Arc<DecodePermits>,
    bytes: Arc<ByteBudget>,
    has_timed_out: Arc<AtomicBool>,
    silence: Arc<Silence>,
    refusals: Arc<Refusals>,
    read_last: Arc<BTreeSet<PathBuf>>,
}

/// The books a storage turned down because it still waits for an earlier read, which it answers once that read has ended.
#[derive(Default)]
struct Refusals {
    has_refused: AtomicBool,
    not_reached: AtomicU32,
    late: Mutex<BTreeSet<PathBuf>>,
}

impl Refusals {
    fn late(&self) -> MutexGuard<'_, BTreeSet<PathBuf>> {
        self.late.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Tells a storage that has fallen silent from one with a few files that never come.
#[derive(Default)]
struct Silence {
    time_outs_in_a_row: AtomicUsize,
    has_fallen: AtomicBool,
}

impl Silence {
    fn has_fallen(&self) -> bool {
        self.has_fallen.load(Ordering::Relaxed)
    }

    fn note(&self, is_timed_out: bool, still_answers: impl FnOnce() -> bool) {
        if !is_timed_out {
            self.time_outs_in_a_row.store(0, Ordering::Relaxed);
            return;
        }
        let before = self.time_outs_in_a_row.fetch_add(1, Ordering::Relaxed);
        if before.saturating_add(1) < TIME_OUTS_THAT_MAY_BE_SILENCE {
            return;
        }
        self.time_outs_in_a_row.store(0, Ordering::Relaxed);
        if !still_answers() {
            self.has_fallen.store(true, Ordering::Relaxed);
        }
    }
}

impl BookReader {
    pub(crate) fn new(target: Target) -> Self {
        Self::sharing(
            target,
            Arc::new(DecodePermits::new(ARCHIVES_PARSED_AT_ONCE)),
            Arc::new(ByteBudget::new(BOOK_BYTES_OPEN_AT_ONCE)),
        )
    }

    fn sharing(target: Target, decodes: Arc<DecodePermits>, bytes: Arc<ByteBudget>) -> Self {
        Self {
            target,
            decodes,
            bytes,
            has_timed_out: Arc::new(AtomicBool::new(false)),
            silence: Arc::default(),
            refusals: Arc::default(),
            read_last: Arc::default(),
        }
    }

    /// Counts books that came late before, which are read after all others, as unreadable rather than left once they are refused.
    pub(crate) fn reading_last(self, late: BTreeSet<PathBuf>) -> Self {
        Self {
            read_last: Arc::new(late),
            ..self
        }
    }

    /// Reads as many of the books as the folder answers for, after which [`Self::check_silence`] tells whether it fell silent.
    pub(crate) async fn read(
        &self,
        batch: Vec<FoundBook>,
    ) -> Result<Vec<Result<ScannedBook, UnreadableBook>>, LibraryError> {
        self.read_until(batch, || false).await
    }

    /// Fails once the folder has fallen silent or refuses reads, with `unread` more books of it left to read.
    pub(crate) fn check_silence(&self, unread: u32) -> Result<(), LibraryError> {
        if self.silence.has_fallen() {
            return Err(LibraryError::FolderFellSilent {
                path: self.target.folder.clone(),
                unread,
            });
        }
        let not_reached = self.refusals.not_reached.load(Ordering::Relaxed);
        let left = unread
            .saturating_sub(saturating_u32(self.read_last.len()))
            .saturating_add(not_reached);
        if self.has_refused() && left > 0 {
            return Err(LibraryError::FolderReadsRefused {
                path: self.target.folder.clone(),
                unread,
                left,
                late: self.refusals.late().clone(),
            });
        }
        Ok(())
    }

    /// Begins no other book once nobody waits for them any more.
    pub(crate) async fn read_until(
        &self,
        batch: Vec<FoundBook>,
        should_stop: impl Fn() -> bool + Sync + Send + 'static,
    ) -> Result<Vec<Result<ScannedBook, UnreadableBook>>, LibraryError> {
        let reader = self.clone();
        let (waits, is_waited_for) = oneshot::channel::<()>();
        let read = spawn_blocking(move || {
            reader.read_each_until(&batch, &|| should_stop() || waits.is_closed())
        })
        .await?;
        drop(is_waited_for);
        read
    }

    #[cfg(test)]
    fn read_each(&self, batch: &[FoundBook]) -> Vec<Result<ScannedBook, UnreadableBook>> {
        self.read_each_until(batch, &|| false).unwrap()
    }

    fn read_each_until(
        &self,
        batch: &[FoundBook],
        should_stop: &(impl Fn() -> bool + Sync),
    ) -> Result<Vec<Result<ScannedBook, UnreadableBook>>, LibraryError> {
        let is_over = || should_stop() || self.silence.has_fallen() || self.has_refused();
        let overlap = Overlap {
            at_once: self.books_read_at_once(),
            is_slow: is_timed_out,
            should_stop: &is_over,
        };
        let Overlapped {
            mut read,
            in_company,
        } = read_at_most(batch, &overlap, |found, company| match company {
            Company::Others => self.read_found_book(found),
            Company::None => self.read_alone(found),
        });
        self.read_again_what_timed_out(batch, &mut read, in_company, &is_over);
        if should_stop() {
            return Err(LibraryError::AndroidImportCancelled);
        }
        for (found, book) in batch.iter().zip(&read) {
            if let Err(error) = book
                && !error.is_hidden()
            {
                warn_unreadable(found, error);
            }
            if is_timed_out(book) {
                self.refusals.late().insert(found.path.clone());
            }
        }
        if self.silence.has_fallen() {
            tracing::warn!(folder = %self.target.folder.display(), "stop reading a folder that answers nothing any more");
            read.resize_with(batch.len(), || Err(UnreadableBook::NotReached));
        }
        if self.has_refused() {
            tracing::warn!(folder = %self.target.folder.display(), "stop reading a folder until an earlier read is answered");
            read.resize_with(batch.len(), || Err(UnreadableBook::NotReached));
            let not_reached = batch
                .iter()
                .zip(&read)
                .filter(|(found, book)| {
                    is_not_reached(book) && !self.read_last.contains(&found.path)
                })
                .count();
            self.refusals
                .not_reached
                .fetch_add(saturating_u32(not_reached), Ordering::Relaxed);
        }
        Ok(read)
    }

    fn has_refused(&self) -> bool {
        self.refusals.has_refused.load(Ordering::Relaxed)
    }

    fn books_read_at_once(&self) -> NonZeroUsize {
        if self.has_timed_out.load(Ordering::Relaxed) {
            ONE_AT_A_TIME
        } else {
            BOOKS_READ_AT_ONCE
        }
    }

    /// Android gives up on each open after a set time, so a documents provider that serves one open at a time times out the others it was asked for at once.
    fn read_again_what_timed_out(
        &self,
        batch: &[FoundBook],
        read: &mut [Result<ScannedBook, UnreadableBook>],
        in_company: usize,
        should_stop: &impl Fn() -> bool,
    ) {
        for (found, book) in batch.iter().zip(read).take(in_company) {
            if should_stop() {
                return;
            }
            if is_timed_out(book) {
                self.has_timed_out.store(true, Ordering::Relaxed);
                let again = self.read_alone(found);
                if !is_not_reached(&again) {
                    *book = again;
                }
            }
        }
    }

    fn read_alone(&self, found: &FoundBook) -> Result<ScannedBook, UnreadableBook> {
        let book = self.read_found_book(found);
        self.silence.note(is_timed_out(&book), || {
            self.target.storage.still_answers(&self.target.folder)
        });
        book
    }

    fn read_found_book(&self, found: &FoundBook) -> Result<ScannedBook, UnreadableBook> {
        self.scan_found_book(found).map_err(|error| {
            if !error.is_refused() {
                return error;
            }
            self.refusals.has_refused.store(true, Ordering::Relaxed);
            UnreadableBook::NotReached
        })
    }

    fn scan_found_book(&self, found: &FoundBook) -> Result<ScannedBook, UnreadableBook> {
        let target = &self.target;
        let location = found.path.strip_prefix(&target.folder)?.to_path_buf();
        let linked_folder = folder_name(&target.folder);
        let unopened = |source| UnreadableBook::opening(&location, &target.hidden, source);
        let ParsedBook {
            recognised_details,
            fingerprint,
            page_count,
            page_bytes,
            details,
        } = self.recognise_and_parse(found, unopened)?;
        let written = details.clone().unwrap_or_default();
        let Placement {
            series,
            title,
            numbering,
            language,
        } = place_book(&location, &linked_folder, FileNumbers::of(&written));
        let stamp = FileStamp::of(recognised_details, || Ok(page_bytes))?;
        Ok(ScannedBook {
            named_series: series_named_in_files(&written, target.added_at_ms)?,
            series: NewSeries::folder(
                SeriesFolder {
                    linked_folder: &linked_folder,
                    location: &series.location,
                },
                series.naming,
                target.added_at_ms,
            )?,
            fingerprint,
            title,
            added_at_ms: target.added_at_ms,
            page_count,
            details,
            file: BookFile {
                root: target.root,
                location,
                size_bytes: stamp.size_bytes,
                modified_at_ms: stamp.modified_at_ms,
            },
            numbering: Some(numbering),
            name_language: language,
        })
    }

    fn recognise_and_parse(
        &self,
        found: &FoundBook,
        unopened: impl Fn(FormatError) -> UnreadableBook + Copy,
    ) -> Result<ParsedBook, UnreadableBook> {
        let _bytes = self.bytes.hold_for(found.form);
        let recognised = recognise_book_in(&self.target.storage, &found.path).map_err(unopened)?;
        self.parse(recognised, unopened)
    }

    fn parse(
        &self,
        recognised: RecognisedBook,
        unopened: impl FnOnce(FormatError) -> UnreadableBook,
    ) -> Result<ParsedBook, UnreadableBook> {
        let _permit = recognised.is_archive().then(|| self.decodes.hold());
        let path = recognised.path().to_path_buf();
        let recognised_details = recognised.details();
        let mut book = recognised.open(&Limits::default()).map_err(unopened)?;
        ParsedBook::of(&mut book, &path, recognised_details)
    }
}

struct ParsedBook {
    recognised_details: Details,
    fingerprint: Fingerprint,
    page_count: u32,
    page_bytes: u64,
    details: Option<BookDetails>,
}

impl ParsedBook {
    fn of(
        book: &mut Book,
        path: &Path,
        recognised_details: Details,
    ) -> Result<Self, UnreadableBook> {
        Ok(Self {
            recognised_details,
            fingerprint: book.fingerprint()?,
            page_count: saturating_u32(book.pages().len()),
            page_bytes: page_bytes(book),
            details: read_details(book, path)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::{
        fs, io, mem,
        path::PathBuf,
        sync::{
            Mutex,
            atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
            mpsc,
        },
        thread,
        time::Duration,
    };

    use omnileaf_db::catalog::RootKind;
    use omnileaf_formats::{Entry, LocalStorage, Storage, StoredFile};
    use omnileaf_testkit::{
        Deadline, GENERATED_LIBRARY_NAME, GENEROUS_WAIT, GeneratedLibrary, InFlight, PageShape,
        ScratchFolder, page_png, wait_until, write_generated_library,
    };

    use crate::{file_type::HiddenFileTypes, library_layout::BookForm};

    use super::*;

    const ONE_ARCHIVE: GeneratedLibrary = GeneratedLibrary {
        series: 1,
        books_per_series: 1,
        pages_per_book: 1,
    };
    const PAGE_SEED: u64 = 7;
    const LONG_ENOUGH_TO_PARSE: Duration = Duration::from_millis(300);
    const BYTES_ADDED_SINCE_RECOGNISED: u64 = 1;
    const TEST_BYTE_BUDGET: u64 = 1 << 20;
    const ARCHIVES: GeneratedLibrary = GeneratedLibrary {
        series: 1,
        books_per_series: 8,
        pages_per_book: 1,
    };
    const TWO_BATCHES: GeneratedLibrary = GeneratedLibrary {
        series: 2,
        books_per_series: 8,
        pages_per_book: 1,
    };
    const BOOKS_PER_TEST_BATCH: usize = 8;
    const IMAGE_FOLDER_BOOKS: usize = 8;
    const LISTED_BYTES: u64 = 100;
    const BOOKS_THE_BUDGET_HOLDS: u64 = 2;
    const A_PAIR: u64 = 2;
    const A_THIRD_OPEN: u64 = BOOKS_THE_BUDGET_HOLDS + 1;
    const FIRST_WAVE: u64 = BOOKS_READ_AT_ONCE.get() as u64;
    const NO_OPENS: u64 = 0;
    const WAIT_FOR_A_PEER: Duration = Duration::from_millis(50);
    const ONE_BYTE: u64 = 1;
    const WAIT_FOR_A_SECOND_OPEN: Duration = Duration::from_millis(100);
    const UNLISTED_FILES: usize = 4;
    const WAIT_FOR_A_THIRD_OPEN: Duration = Duration::from_millis(300);

    #[derive(Debug)]
    struct Rooted(PathBuf);

    impl Rooted {
        fn in_scratch(scratch: &ScratchFolder) -> Self {
            Self(scratch.path().to_path_buf())
        }
    }

    impl Storage for Rooted {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            LocalStorage.entries(&self.0.join(folder))
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            LocalStorage.details(&self.0.join(path))
        }

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
            LocalStorage.open(&self.0.join(file))
        }
    }

    #[derive(Clone, Copy, Debug)]
    enum Pacing {
        Immediately,
        UntilMostAtOnce { at_once: u64, deadline: Deadline },
        HoldingEachOpenForMostAtOnce { at_once: u64, longest: Duration },
        HoldingEachOpenForCompany { longest: Duration },
    }

    #[derive(Debug)]
    struct Opened {
        path: PathBuf,
        in_flight_at_entry: u64,
        after_a_timeout: bool,
    }

    #[derive(Debug)]
    struct PacedStorage {
        rooted: Rooted,
        pacing: Mutex<Pacing>,
        opens_that_time_out: u64,
        opens_started: AtomicU64,
        is_hanging: AtomicBool,
        has_timed_out: AtomicBool,
        in_flight: InFlight,
        opened: Mutex<Vec<Opened>>,
    }

    impl PacedStorage {
        fn unpaced(scratch: &ScratchFolder) -> Arc<Self> {
            Self::new(scratch, Pacing::Immediately, NO_OPENS)
        }

        fn waiting_for(scratch: &ScratchFolder, at_once: u64) -> Arc<Self> {
            let deadline = Deadline::after(GENEROUS_WAIT);
            Self::new(
                scratch,
                Pacing::UntilMostAtOnce { at_once, deadline },
                NO_OPENS,
            )
        }

        fn holding_each_open(
            scratch: &ScratchFolder,
            at_once: u64,
            longest: Duration,
        ) -> Arc<Self> {
            let pacing = Pacing::HoldingEachOpenForMostAtOnce { at_once, longest };
            Self::new(scratch, pacing, NO_OPENS)
        }

        fn timing_out_the_first(scratch: &ScratchFolder, opens: u64) -> Arc<Self> {
            let pacing = Pacing::UntilMostAtOnce {
                at_once: opens,
                deadline: Deadline::after(GENEROUS_WAIT),
            };
            Self::new(scratch, pacing, opens)
        }

        fn new(scratch: &ScratchFolder, pacing: Pacing, opens_that_time_out: u64) -> Arc<Self> {
            Arc::new(Self {
                rooted: Rooted::in_scratch(scratch),
                pacing: Mutex::new(pacing),
                opens_that_time_out,
                opens_started: AtomicU64::new(0),
                is_hanging: AtomicBool::new(false),
                has_timed_out: AtomicBool::new(false),
                in_flight: InFlight::new(),
                opened: Mutex::new(Vec::new()),
            })
        }

        fn pace(&self, pacing: Pacing) {
            *self.pacing.lock().unwrap() = pacing;
        }

        fn hang(&self) {
            self.is_hanging.store(true, Ordering::SeqCst);
        }

        fn most_open_at_once(&self) -> u64 {
            self.in_flight.most_at_once()
        }

        fn has_opened(&self) -> bool {
            !self.opened.lock().unwrap().is_empty()
        }

        fn take_opened(&self) -> Vec<Opened> {
            mem::take(&mut self.opened.lock().unwrap())
        }

        fn wait_to_open(&self) {
            let pacing = *self.pacing.lock().unwrap();
            match pacing {
                Pacing::Immediately => {}
                Pacing::UntilMostAtOnce { at_once, deadline } => {
                    self.in_flight
                        .wait_until_most_at_once_reaches(at_once, deadline);
                }
                Pacing::HoldingEachOpenForMostAtOnce { at_once, longest } => {
                    self.in_flight
                        .wait_until_most_at_once_reaches(at_once, Deadline::after(longest));
                }
                Pacing::HoldingEachOpenForCompany { longest } => {
                    self.in_flight.wait_for_company(Deadline::after(longest));
                }
            }
        }
    }

    impl Storage for PacedStorage {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            self.rooted.entries(folder)
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            self.rooted.details(path)
        }

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
            let after_a_timeout = self.has_timed_out.load(Ordering::SeqCst);
            let entered = self.in_flight.enter();
            let position = self.opens_started.fetch_add(1, Ordering::SeqCst);
            self.opened.lock().unwrap().push(Opened {
                path: file.to_path_buf(),
                in_flight_at_entry: entered.in_flight_at_entry(),
                after_a_timeout,
            });
            self.wait_to_open();
            if self.is_hanging.load(Ordering::SeqCst) || position < self.opens_that_time_out {
                self.has_timed_out.store(true, Ordering::SeqCst);
                Err(io::ErrorKind::TimedOut.into())
            } else {
                self.rooted.open(file)
            }
        }
    }

    fn archives_of(scratch: &ScratchFolder, library: GeneratedLibrary) -> Vec<FoundBook> {
        write_generated_library(scratch.path(), library)
            .unwrap()
            .into_iter()
            .map(|path| found_file(scratch, path))
            .collect()
    }

    fn found_file(scratch: &ScratchFolder, path: PathBuf) -> FoundBook {
        let size = fs::metadata(scratch.path().join(&path)).unwrap().len();
        FoundBook {
            path,
            form: BookForm::of_file_listed_as(size),
        }
    }

    fn listed_bytes(book: &FoundBook) -> u64 {
        let BookForm::File { listed_bytes } = book.form else {
            panic!("the test lists its book with a size");
        };
        listed_bytes.get()
    }

    fn archives(scratch: &ScratchFolder) -> Vec<FoundBook> {
        archives_of(scratch, ARCHIVES)
    }

    #[derive(Debug)]
    struct ChangingSinceRecognised {
        rooted: Rooted,
        lookups: AtomicUsize,
    }

    impl Storage for ChangingSinceRecognised {
        fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
            self.rooted.entries(folder)
        }

        fn details(&self, path: &Path) -> io::Result<Details> {
            let details = self.rooted.details(path)?;
            Ok(
                match (self.lookups.fetch_add(1, Ordering::SeqCst), details) {
                    (0, details) | (_, details @ Details::Folder { .. }) => details,
                    (_, Details::File { size, modified }) => Details::File {
                        size: size + BYTES_ADDED_SINCE_RECOGNISED,
                        modified,
                    },
                },
            )
        }

        fn open(&self, file: &Path) -> io::Result<StoredFile> {
            self.rooted.open(file)
        }
    }

    fn target_over(storage: Arc<dyn Storage>) -> Target {
        Target {
            root: "1".parse().unwrap(),
            kind: RootKind::Linked,
            storage,
            folder: PathBuf::from(GENERATED_LIBRARY_NAME),
            hidden: HiddenFileTypes::default(),
            added_at_ms: 0,
            open_root: Arc::new(|_| None),
        }
    }

    fn one_archive(scratch: &ScratchFolder) -> FoundBook {
        let written = write_generated_library(scratch.path(), ONE_ARCHIVE).unwrap();
        let path = written.into_iter().next().unwrap();
        found_file(scratch, path)
    }

    fn image_folder(scratch: &ScratchFolder, chapter: usize) -> FoundBook {
        let book = Path::new(GENERATED_LIBRARY_NAME)
            .join("Sample Series 001")
            .join(format!("Chapter {chapter:02}"));
        let page = page_png(PAGE_SEED, 0, PageShape::Portrait).unwrap();
        fs::create_dir_all(scratch.path().join(&book)).unwrap();
        fs::write(scratch.path().join(&book).join("001.png"), page).unwrap();
        FoundBook {
            path: book,
            form: BookForm::FolderOfImages,
        }
    }

    fn budgeted_reader(storage: Arc<dyn Storage>, bytes: &Arc<ByteBudget>) -> BookReader {
        BookReader::sharing(
            target_over(storage),
            Arc::new(DecodePermits::new(ARCHIVES_PARSED_AT_ONCE)),
            Arc::clone(bytes),
        )
    }

    #[test]
    fn takes_a_book_s_listed_bytes_from_the_budget_before_opening_it() {
        let scratch = ScratchFolder::new("scan-bytes-before-open");
        let book = one_archive(&scratch);
        let storage = PacedStorage::unpaced(&scratch);
        let bytes = Arc::new(ByteBudget::new(listed_bytes(&book)));
        let reader = budgeted_reader(storage.clone(), &bytes);
        let held = bytes.hold_for(book.form);
        let (done, finished) = mpsc::channel();

        thread::spawn(move || done.send(reader.read_each(&[book])).unwrap());

        let opened_while_held = wait_until(LONG_ENOUGH_TO_PARSE, || storage.has_opened());
        drop(held);
        let read = finished.recv_timeout(GENEROUS_WAIT).unwrap();
        assert!(!opened_while_held);
        assert!(read.iter().all(Result::is_ok), "{read:?}");
    }

    #[test]
    fn reads_a_book_listed_larger_than_the_whole_byte_budget() {
        let scratch = ScratchFolder::new("scan-bytes-oversized");
        let book = one_archive(&scratch);
        let bytes = Arc::new(ByteBudget::new(listed_bytes(&book) - 1));
        let reader = budgeted_reader(PacedStorage::unpaced(&scratch), &bytes);
        let (done, finished) = mpsc::channel();

        thread::spawn(move || done.send(reader.read_each(&[book])).unwrap());

        let read = finished.recv_timeout(GENEROUS_WAIT).unwrap();
        assert!(read.iter().all(Result::is_ok), "{read:?}");
    }

    #[test]
    fn opens_archives_at_once_on_one_permit() {
        let scratch = ScratchFolder::new("scan-archives-in-company");
        let books = archives(&scratch);
        let storage = PacedStorage::waiting_for(&scratch, A_PAIR);
        let reader = BookReader::sharing(
            target_over(storage.clone()),
            Arc::new(DecodePermits::new(1)),
            Arc::new(ByteBudget::new(TEST_BYTE_BUDGET)),
        );

        let read = reader.read_each(&books);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        assert!(storage.most_open_at_once() > 1);
    }

    #[test]
    fn opens_folders_of_images_at_once_on_one_permit() {
        let scratch = ScratchFolder::new("scan-folders-in-company");
        let books: Vec<FoundBook> = (1..=IMAGE_FOLDER_BOOKS)
            .map(|chapter| image_folder(&scratch, chapter))
            .collect();
        let storage = PacedStorage::waiting_for(&scratch, A_PAIR);
        let reader = BookReader::sharing(
            target_over(storage.clone()),
            Arc::new(DecodePermits::new(1)),
            Arc::new(ByteBudget::new(TEST_BYTE_BUDGET)),
        );

        let read = reader.read_each(&books);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        assert!(storage.most_open_at_once() > 1);
    }

    #[tokio::test]
    async fn begins_no_other_book_once_nobody_waits_for_them() {
        let scratch = ScratchFolder::new("scan-left-behind");
        let books = archives_of(&scratch, TWO_BATCHES);
        let storage = PacedStorage::holding_each_open(&scratch, u64::MAX, Duration::from_secs(1));
        let reader = BookReader::new(target_over(storage.clone()));

        {
            let mut reading = Box::pin(reader.read(books));
            while storage.most_open_at_once() < FIRST_WAVE {
                let read = tokio::time::timeout(Duration::from_millis(10), &mut reading).await;
                assert!(read.is_err());
            }
        }
        drop(reader);

        assert!(wait_until(GENEROUS_WAIT, || Arc::strong_count(&storage) == 1));
        assert_eq!(storage.take_opened().len(), 8);
    }

    fn archives_with_a_set_listed_size(scratch: &ScratchFolder) -> Vec<FoundBook> {
        archives(scratch)
            .into_iter()
            .map(|book| FoundBook {
                form: BookForm::of_file_listed_as(LISTED_BYTES),
                ..book
            })
            .collect()
    }

    #[test]
    fn opens_as_many_books_at_once_as_its_budget_holds() {
        let scratch = ScratchFolder::new("scan-bytes-overlap");
        let books = archives_with_a_set_listed_size(&scratch);
        let storage = PacedStorage::waiting_for(&scratch, BOOKS_THE_BUDGET_HOLDS);
        let reader = budgeted_reader(
            storage.clone(),
            &Arc::new(ByteBudget::new(LISTED_BYTES * BOOKS_THE_BUDGET_HOLDS)),
        );

        let read = reader.read_each(&books);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        assert_eq!(storage.most_open_at_once(), BOOKS_THE_BUDGET_HOLDS);
    }

    #[test]
    fn opens_no_more_listed_bytes_at_once_than_its_budget_holds() {
        let scratch = ScratchFolder::new("scan-bytes-in-company");
        let books = archives_with_a_set_listed_size(&scratch);
        let storage =
            PacedStorage::holding_each_open(&scratch, A_THIRD_OPEN, WAIT_FOR_A_THIRD_OPEN);
        let reader = budgeted_reader(
            storage.clone(),
            &Arc::new(ByteBudget::new(LISTED_BYTES * BOOKS_THE_BUDGET_HOLDS)),
        );

        let read = reader.read_each(&books);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        assert!(storage.most_open_at_once() <= BOOKS_THE_BUDGET_HOLDS);
    }

    fn reader_after_a_timeout_in_company(
        scratch: &ScratchFolder,
    ) -> (Arc<PacedStorage>, BookReader, Vec<FoundBook>) {
        let books = archives_of(scratch, TWO_BATCHES);
        let (first, second) = books.split_at(BOOKS_PER_TEST_BATCH);
        let storage = PacedStorage::timing_out_the_first(scratch, FIRST_WAVE);
        let reader = BookReader::sharing(
            target_over(storage.clone()),
            Arc::new(DecodePermits::new(1)),
            Arc::new(ByteBudget::new(TEST_BYTE_BUDGET)),
        );
        let read = reader.read_each(first);
        assert!(read.iter().all(Result::is_ok), "{read:?}");
        storage.take_opened();
        storage.pace(Pacing::HoldingEachOpenForCompany {
            longest: WAIT_FOR_A_PEER,
        });
        (storage, reader, second.to_vec())
    }

    #[test]
    fn reads_one_book_at_a_time_once_an_open_has_timed_out() {
        let scratch = ScratchFolder::new("scan-one-at-a-time-after-timeout");
        let (storage, reader, second) = reader_after_a_timeout_in_company(&scratch);

        let read = reader.read_each(&second);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        let most_open_at_once = storage
            .take_opened()
            .into_iter()
            .map(|opened| opened.in_flight_at_entry)
            .max();
        assert_eq!(most_open_at_once, Some(1));
    }

    #[test]
    fn opens_each_book_once_when_the_provider_hangs_after_an_open_has_timed_out() {
        let scratch = ScratchFolder::new("scan-hung-after-timeout");
        let (storage, reader, second) = reader_after_a_timeout_in_company(&scratch);
        storage.hang();

        let read = reader.read_each(&second);

        assert!(
            read.iter()
                .all(|book| book.as_ref().is_err_and(UnreadableBook::has_timed_out)),
            "{read:?}"
        );
        let mut opened: Vec<PathBuf> = storage
            .take_opened()
            .into_iter()
            .map(|opened| opened.path)
            .collect();
        opened.sort();
        let mut books: Vec<PathBuf> = second.into_iter().map(|book| book.path).collect();
        books.sort();
        assert_eq!(opened, books);
    }

    #[test]
    fn opens_every_book_after_the_first_timeout_alone_within_one_batch() {
        let scratch = ScratchFolder::new("scan-alone-after-timeout-in-a-batch");
        let books = archives_of(&scratch, TWO_BATCHES);
        let storage = PacedStorage::timing_out_the_first(&scratch, FIRST_WAVE);
        let reader = BookReader::new(target_over(storage.clone()));

        let read = reader.read_each(&books);

        assert!(read.iter().all(Result::is_ok), "{read:?}");
        let overlapped_after_a_timeout: Vec<PathBuf> = storage
            .take_opened()
            .into_iter()
            .filter(|opened| opened.after_a_timeout && opened.in_flight_at_entry > 1)
            .map(|opened| opened.path)
            .collect();
        assert_eq!(overlapped_after_a_timeout, Vec::<PathBuf>::new());
    }

    #[test]
    fn keeps_the_books_of_a_batch_in_order_when_an_open_times_out() {
        let scratch = ScratchFolder::new("scan-order-after-timeout-in-a-batch");
        let books = archives_of(&scratch, TWO_BATCHES);
        let storage = PacedStorage::timing_out_the_first(&scratch, FIRST_WAVE);
        let reader = BookReader::new(target_over(storage));

        let read = reader.read_each(&books);

        let read_locations: Vec<PathBuf> = read
            .into_iter()
            .map(|book| book.unwrap().file.location)
            .collect();
        let book_locations: Vec<PathBuf> = books
            .iter()
            .map(|book| {
                book.path
                    .strip_prefix(GENERATED_LIBRARY_NAME)
                    .unwrap()
                    .to_path_buf()
            })
            .collect();
        assert_eq!(read_locations, book_locations);
    }

    #[test]
    fn opens_a_lone_book_once_when_its_open_times_out() {
        let scratch = ScratchFolder::new("scan-lone-book-times-out");
        let book = one_archive(&scratch);
        let storage = PacedStorage::unpaced(&scratch);
        storage.hang();
        let reader = BookReader::new(target_over(storage.clone()));

        let read = reader.read_each(&[book]);

        assert!(
            read.iter()
                .all(|book| book.as_ref().is_err_and(UnreadableBook::has_timed_out)),
            "{read:?}"
        );
        assert_eq!(storage.take_opened().len(), 1);
    }

    #[test]
    fn opens_files_of_unlisted_size_one_at_a_time_while_folders_of_images_overlap() {
        let scratch = ScratchFolder::new("scan-unlisted-sizes");
        let unlisted: Vec<FoundBook> = archives(&scratch)
            .into_iter()
            .take(UNLISTED_FILES)
            .map(|book| FoundBook {
                form: BookForm::FileOfUnlistedSize,
                ..book
            })
            .collect();
        let folders: Vec<FoundBook> = (1..=IMAGE_FOLDER_BOOKS)
            .map(|chapter| image_folder(&scratch, chapter))
            .collect();
        let bytes = Arc::new(ByteBudget::new(ONE_BYTE));
        let file_opens = PacedStorage::holding_each_open(&scratch, A_PAIR, WAIT_FOR_A_SECOND_OPEN);
        let folder_opens = PacedStorage::waiting_for(&scratch, A_PAIR);

        let read_files = budgeted_reader(file_opens.clone(), &bytes).read_each(&unlisted);
        let read_folders = budgeted_reader(folder_opens.clone(), &bytes).read_each(&folders);

        assert!(read_files.iter().all(Result::is_ok), "{read_files:?}");
        assert!(read_folders.iter().all(Result::is_ok), "{read_folders:?}");
        assert_eq!(file_opens.most_open_at_once(), 1);
        assert!(folder_opens.most_open_at_once() > 1);
    }

    #[test]
    fn stamps_a_book_with_the_size_its_storage_gave_when_the_book_was_recognised() {
        let scratch = ScratchFolder::new("scan-stamp-at-recognition");
        let book = one_archive(&scratch);
        let size = fs::metadata(scratch.path().join(&book.path)).unwrap().len();
        let reader = BookReader::new(target_over(Arc::new(ChangingSinceRecognised {
            rooted: Rooted::in_scratch(&scratch),
            lookups: AtomicUsize::new(0),
        })));

        let read = reader.read_each(&[book]);

        let [Ok(scanned)] = read.as_slice() else {
            panic!("{read:?}");
        };
        assert_eq!(scanned.file.size_bytes, size);
    }

    #[test]
    fn reads_a_folder_of_images_while_every_decode_permit_is_held() {
        let scratch = ScratchFolder::new("scan-folder-without-permit");
        let book = image_folder(&scratch, 1);
        let decodes = Arc::new(DecodePermits::new(1));
        let reader = BookReader::sharing(
            target_over(PacedStorage::unpaced(&scratch)),
            Arc::clone(&decodes),
            Arc::new(ByteBudget::new(TEST_BYTE_BUDGET)),
        );
        let held = decodes.hold();
        let (done, finished) = mpsc::channel();

        thread::scope(|scope| {
            scope.spawn(|| done.send(reader.read_each(&[book])).unwrap());

            let read_while_held = finished.recv_timeout(GENEROUS_WAIT).ok();
            drop(held);

            let read = read_while_held.unwrap_or_else(|| panic!("waited on a decode permit"));
            assert!(read.iter().all(Result::is_ok), "{read:?}");
        });
    }

    #[test]
    fn opens_an_archive_before_its_decode_permit_and_parses_it_while_holding_one() {
        let scratch = ScratchFolder::new("scan-archive-permit-scope");
        let book = one_archive(&scratch);
        let storage = PacedStorage::unpaced(&scratch);
        let decodes = Arc::new(DecodePermits::new(1));
        let reader = BookReader::sharing(
            target_over(storage.clone()),
            Arc::clone(&decodes),
            Arc::new(ByteBudget::new(TEST_BYTE_BUDGET)),
        );
        let held = decodes.hold();
        let (done, finished) = mpsc::channel();

        thread::scope(|scope| {
            scope.spawn(|| done.send(reader.read_each(&[book])).unwrap());

            let has_opened = wait_until(GENEROUS_WAIT, || storage.has_opened());
            let read_while_held = finished.recv_timeout(LONG_ENOUGH_TO_PARSE).ok();
            drop(held);

            assert!(has_opened);
            assert!(read_while_held.is_none(), "{read_while_held:?}");
            let read = finished.recv_timeout(GENEROUS_WAIT).unwrap();
            assert!(read.iter().all(Result::is_ok), "{read:?}");
        });
    }

    #[test]
    fn refuses_a_book_found_outside_the_folder_it_scans() {
        let target = Target {
            root: "1".parse().unwrap(),
            kind: RootKind::Linked,
            storage: Arc::new(LocalStorage),
            folder: PathBuf::from("/media/Sample Library"),
            hidden: HiddenFileTypes::default(),
            added_at_ms: 0,
            open_root: Arc::new(|_| None),
        };
        let found = FoundBook {
            path: PathBuf::from("/media/Elsewhere/v01.cbz"),
            form: BookForm::FileOfUnlistedSize,
        };

        let read = BookReader::new(target).read_found_book(&found);

        assert!(matches!(read, Err(UnreadableBook::OutsideFolder(_))));
    }
}
