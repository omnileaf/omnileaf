use std::{
    collections::BTreeMap,
    fmt,
    fs::{self, File},
    io::{self, Read, Write},
    os::{fd::AsRawFd, unix::net::UnixStream},
    path::PathBuf,
    sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant, SystemTime},
};

#[cfg(target_os = "android")]
use crate::direct_calls::HelperProcesses as PlatformHelper;
use omnileaf_formats::{RefusedRead, SERVED_READ_LIMIT, ServedFile, StoredFile};
use rustix::event::{PollFd, PollFlags, Timespec, poll};

use crate::questions::Questions;

/// Where Android mounts the files whose reads the app that opened them answers one by one.
const SERVED_UNDER: &str = "/mnt/appfuse/";

/// A stuck helper stays until its provider answers or ends, so no more than these may pile up.
const STUCK_HELPERS_AT_MOST: usize = 2;

/// Shared by every folder, since stuck helpers are counted for the whole app.
static READS: LazyLock<Arc<HelperReads>> =
    LazyLock::new(|| Arc::new(HelperReads::with(PlatformHelper)));

/// A socket takes no limit of nothing at all.
const SHORTEST_WAIT: Duration = Duration::from_millis(1);

/// As much as the kernel asks a provider for at once.
const READ_AT_ONCE: usize = 128 * 1024;

/// Reads files in processes apart from the app's own, which Android could not end or start again while a read in it is stuck.
pub(crate) trait Helper: fmt::Debug + Send + Sync {
    /// Hands `document` to the helper that reads the files of `app`, which answers over `answers` first with the file's size and time and then each read asked for.
    fn serve(&self, app: &str, document: &File, answers: &UnixStream) -> io::Result<()>;
    /// Lets the helper of `app` end, since no file handed to it is open any more.
    fn dismiss(&self, app: &str);
}

/// Stands in for Android's helper processes, which no other system has or needs.
#[cfg(not(target_os = "android"))]
#[derive(Debug)]
struct PlatformHelper;

#[cfg(not(target_os = "android"))]
impl Helper for PlatformHelper {
    fn serve(&self, _app: &str, _document: &File, _answers: &UnixStream) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn dismiss(&self, _app: &str) {}
}

/// Reads the files a provider serves read by read, and refuses at once while the provider leaves a read unanswered.
#[derive(Debug)]
struct HelperReads {
    helper: Box<dyn Helper>,
    served_under: PathBuf,
    limit: Duration,
    apps: Mutex<BTreeMap<String, AppReads>>,
    answered: Condvar,
}

/// The files one provider opened, told by its address which app answers their reads.
#[derive(Clone, Debug)]
pub(crate) struct ProviderFiles {
    app: String,
    reads: Arc<HelperReads>,
}

/// How many files of an app are open, how many reads of them wait for an answer, and the sockets of the reads given up on, each of which speaks up or closes once its read ends.
#[derive(Debug, Default)]
struct AppReads {
    open: usize,
    waiting: usize,
    stuck: Vec<UnixStream>,
}

/// Counts as one open file of its app for as long as it lives.
#[derive(Debug)]
struct OpenFile {
    reads: Arc<HelperReads>,
    app: String,
}

/// Counts as one read of an app that waits for its answer for as long as it lives.
#[derive(Debug)]
struct WaitingRead<'file> {
    file: &'file OpenFile,
    given_up_at: Instant,
}

#[derive(Debug)]
struct HelperFile {
    open: OpenFile,
    questions: Questions,
    answers: Option<UnixStream>,
    size: u64,
    modified: Option<SystemTime>,
}

impl ProviderFiles {
    pub(crate) fn of(address: &str) -> Self {
        Self {
            app: app_at(address).to_owned(),
            reads: Arc::clone(&READS),
        }
    }

    /// Tells from the descriptor's link alone, since asking the file itself anything would already wait for its provider.
    pub(crate) fn must_read(&self, document: &File) -> io::Result<bool> {
        let link = fs::read_link(format!("/proc/self/fd/{}", document.as_raw_fd()))?;
        Ok(link.starts_with(&self.reads.served_under))
    }

    pub(crate) fn open(&self, document: &File, questions: &Questions) -> io::Result<StoredFile> {
        self.reads.open(&self.app, document, questions)
    }

    pub(crate) fn refuses_reads(&self) -> bool {
        refuse_while_stuck(&mut self.reads.apps(), &self.app).is_err()
    }
}

/// The part of a `content://` address that names the app behind it.
fn app_at(address: &str) -> &str {
    let after_scheme = address.split_once("://").map_or(address, |(_, rest)| rest);
    after_scheme.split('/').next().unwrap_or(after_scheme)
}

impl AppReads {
    fn may_be_stuck(&self) -> bool {
        self.waiting > 0 || !self.stuck.is_empty()
    }

    fn is_stuck(&mut self) -> bool {
        self.stuck.retain(is_silent);
        !self.stuck.is_empty()
    }
}

impl HelperReads {
    fn with(helper: impl Helper + 'static) -> Self {
        Self {
            helper: Box::new(helper),
            served_under: PathBuf::from(SERVED_UNDER),
            limit: SERVED_READ_LIMIT,
            apps: Mutex::default(),
            answered: Condvar::new(),
        }
    }

    fn open(
        self: &Arc<Self>,
        app: &str,
        document: &File,
        questions: &Questions,
    ) -> io::Result<StoredFile> {
        let open = self.admit(app)?;
        let (answers, theirs) = UnixStream::pair()?;
        let mut file = HelperFile {
            open,
            questions: questions.clone(),
            answers: Some(answers),
            size: 0,
            modified: None,
        };
        let [size, modified] = file.answered(|answers| {
            self.helper.serve(app, document, &theirs)?;
            drop(theirs);
            count_answered(answers)?;
            Ok([number(answers)?, number(answers)?])
        })?;
        file.size = size;
        file.modified = SystemTime::UNIX_EPOCH.checked_add(Duration::from_secs(modified));
        Ok(StoredFile::served(Box::new(file)))
    }

    fn apps(&self) -> MutexGuard<'_, BTreeMap<String, AppReads>> {
        self.apps.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn admit(self: &Arc<Self>, app: &str) -> io::Result<OpenFile> {
        let mut apps = self.apps();
        refuse_while_stuck(&mut apps, app)?;
        apps.entry(app.to_owned()).or_default().open += 1;
        Ok(OpenFile {
            reads: Arc::clone(self),
            app: app.to_owned(),
        })
    }
}

impl OpenFile {
    /// Waits while two other apps have reads to answer, since both may be stuck and no third may be, for no longer than an answer itself may take.
    fn wait_to_read(&self) -> io::Result<WaitingRead<'_>> {
        let given_up_at = Instant::now() + self.reads.limit;
        let mut apps = self.reads.apps();
        loop {
            refuse_while_stuck(&mut apps, &self.app)?;
            let others = apps
                .iter()
                .filter(|(app, reads)| **app != self.app && reads.may_be_stuck())
                .count();
            if others < STUCK_HELPERS_AT_MOST {
                break;
            }
            let left = given_up_at.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(refused("other apps still have reads to answer"));
            }
            (apps, _) = self
                .reads
                .answered
                .wait_timeout(apps, left)
                .unwrap_or_else(PoisonError::into_inner);
        }
        apps.entry(self.app.clone()).or_default().waiting += 1;
        Ok(WaitingRead {
            file: self,
            given_up_at,
        })
    }

    fn note_stuck(&self, answers: UnixStream) {
        if let Some(app) = self.reads.apps().get_mut(&self.app) {
            app.stuck.push(answers);
        }
    }
}

impl Drop for OpenFile {
    fn drop(&mut self) {
        let mut apps = self.reads.apps();
        let Some(app) = apps.get_mut(&self.app) else {
            return;
        };
        app.open -= 1;
        if app.open > 0 {
            return;
        }
        if !app.is_stuck() {
            apps.remove(&self.app);
        }
        self.reads.helper.dismiss(&self.app);
    }
}

impl WaitingRead<'_> {
    fn limit(&self, answers: &UnixStream) -> io::Result<()> {
        let left = self.given_up_at.saturating_duration_since(Instant::now());
        let left = Some(left.max(SHORTEST_WAIT));
        answers.set_read_timeout(left)?;
        answers.set_write_timeout(left)
    }
}

impl Drop for WaitingRead<'_> {
    fn drop(&mut self) {
        let reads = &self.file.reads;
        if let Some(app) = reads.apps().get_mut(&self.file.app) {
            app.waiting -= 1;
        }
        reads.answered.notify_all();
    }
}

impl HelperFile {
    fn answered<T>(&mut self, ask: impl FnOnce(&mut UnixStream) -> io::Result<T>) -> io::Result<T> {
        let questions = self.questions.clone();
        questions.ask(|| self.answered_in_time(ask))
    }

    /// Gives the file up after an answer that failed or never came, since one that comes late would be taken for the next.
    fn answered_in_time<T>(
        &mut self,
        ask: impl FnOnce(&mut UnixStream) -> io::Result<T>,
    ) -> io::Result<T> {
        let waiting = self.open.wait_to_read()?;
        let mut answers = self
            .answers
            .take()
            .ok_or_else(|| unread(&"a read before this one failed"))?;
        match waiting.limit(&answers).and_then(|()| ask(&mut answers)) {
            Ok(answer) => {
                self.answers = Some(answers);
                Ok(answer)
            }
            Err(error) => {
                if error.kind() == io::ErrorKind::WouldBlock {
                    self.open.note_stuck(answers);
                }
                Err(unread(&error))
            }
        }
    }
}

impl ServedFile for HelperFile {
    fn provider(&self) -> &str {
        &self.open.app
    }

    fn size(&self) -> u64 {
        self.size
    }

    fn modified(&self) -> Option<SystemTime> {
        self.modified
    }

    fn read_at(&mut self, offset: u64, buffer: &mut [u8]) -> io::Result<usize> {
        let wanted = buffer.len().min(READ_AT_ONCE);
        let is_before_the_end = offset < self.size;
        self.answered(|answers| {
            let mut question = [0; 12];
            let (start, length) = question.split_at_mut(8);
            start.copy_from_slice(&offset.to_be_bytes());
            length.copy_from_slice(&u32::try_from(wanted).unwrap_or(u32::MAX).to_be_bytes());
            answers.write_all(&question)?;
            let count = count_answered(answers)?;
            let read = buffer
                .get_mut(..count)
                .filter(|_| count <= wanted)
                .ok_or_else(|| io::Error::other(format!("{count} bytes came of {wanted}")))?;
            if read.is_empty() && wanted > 0 && is_before_the_end {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            answers.read_exact(read)?;
            Ok(count)
        })
    }
}

/// Reads how many bytes follow, which a helper whose read failed answers with the error's number below zero.
fn count_answered(answers: &mut UnixStream) -> io::Result<usize> {
    let mut count = [0; 4];
    answers.read_exact(&mut count)?;
    let count = i32::from_be_bytes(count);
    usize::try_from(count).map_err(|_| io::Error::from_raw_os_error(count.saturating_neg()))
}

fn number(answers: &mut UnixStream) -> io::Result<u64> {
    let mut number = [0; 8];
    answers.read_exact(&mut number)?;
    Ok(u64::from_be_bytes(number))
}

fn refuse_while_stuck(apps: &mut BTreeMap<String, AppReads>, app: &str) -> io::Result<()> {
    apps.retain(|_, reads| reads.is_stuck() || reads.open > 0);
    let is_stuck = |reads: &AppReads| !reads.stuck.is_empty();
    let stuck_helpers = apps.values().filter(|reads| is_stuck(reads)).count();
    if stuck_helpers >= STUCK_HELPERS_AT_MOST || apps.get(app).is_some_and(is_stuck) {
        return Err(refused("an earlier read is still unanswered"));
    }
    Ok(())
}

fn is_silent(answers: &UnixStream) -> bool {
    let at_once = Timespec::default();
    matches!(
        poll(&mut [PollFd::new(answers, PollFlags::IN)], Some(&at_once)),
        Ok(0)
    )
}

/// Every way a provider fails to serve a file reads as having taken too long, since the file itself may be whole and the next try may work.
fn unread(cause: &dyn fmt::Display) -> io::Error {
    io::Error::new(
        io::ErrorKind::TimedOut,
        format!("the document's provider didn't let it be read: {cause}"),
    )
}

fn refused(cause: &str) -> io::Error {
    RefusedRead::error(format!(
        "the document's provider wasn't asked for it: {cause}"
    ))
}

#[cfg(test)]
pub(crate) mod tests {
    use std::{
        collections::BTreeSet,
        io::{Seek, SeekFrom},
        os::unix::fs::{FileExt, MetadataExt},
        path::Path,
        sync::Condvar,
        thread,
        time::Instant,
    };

    use omnileaf_testkit::{GENEROUS_WAIT, ScratchFolder, wait_until};

    use super::*;

    const SHELF: &str = "content://shelf.test/tree/books";
    const ATTIC: &str = "content://attic.test/tree/books";
    const CELLAR: &str = "content://cellar.test/tree/books";
    const MOMENT: Duration = Duration::from_millis(50);
    const EIO: i32 = 5;

    /// Reads as Android's helper does, on a thread of its own for each file, and stalls, fails or ends on demand.
    #[derive(Clone, Debug, Default)]
    pub(crate) struct ThreadHelper(Arc<(Mutex<Orders>, Condvar)>);

    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    enum Answer {
        #[default]
        Bytes,
        Error,
        NoBytes,
        OneByteTooMany,
    }

    #[derive(Debug, Default)]
    struct Orders {
        stalled: BTreeSet<String>,
        answers_after: Option<(u64, Duration)>,
        answer: Answer,
        ends: bool,
        cannot_start: bool,
        served: usize,
        dismissed: Vec<String>,
    }

    impl ThreadHelper {
        fn order(&self, change: impl FnOnce(&mut Orders)) {
            change(&mut self.0.0.lock().unwrap());
            self.0.1.notify_all();
        }

        pub(crate) fn stall(&self, address: &str) {
            self.order(|orders| {
                orders.stalled.insert(app_at(address).to_owned());
            });
        }

        pub(crate) fn free(&self, address: &str) {
            self.order(|orders| {
                orders.stalled.remove(app_at(address));
            });
        }

        /// Answers for that file only after so long, each time it is asked for it.
        #[cfg(target_os = "linux")]
        pub(crate) fn answer_late_for(&self, file: &File, after: Duration) {
            let inode = file.metadata().unwrap().ino();
            self.order(|orders| orders.answers_after = Some((inode, after)));
        }

        fn served(&self) -> usize {
            self.0.0.lock().unwrap().served
        }

        fn answer_reads(&self, app: &str, document: &File, mut answers: UnixStream) {
            let metadata = document.metadata().unwrap();
            let late = self.0.0.lock().unwrap().answers_after;
            if let Some((_, after)) = late.filter(|(inode, _)| *inode == metadata.ino()) {
                thread::sleep(after);
            }
            let mut opening = 0_i32.to_be_bytes().to_vec();
            opening.extend(metadata.len().to_be_bytes());
            opening.extend(7_u64.to_be_bytes());
            if !self.may_answer(app) || answers.write_all(&opening).is_err() {
                return;
            }
            let mut question = [0; 12];
            while answers.read_exact(&mut question).is_ok() {
                let (start, length) = question.split_at(8);
                let start = u64::from_be_bytes(start.try_into().unwrap());
                let length = u32::from_be_bytes(length.try_into().unwrap());
                if !self.may_answer(app) {
                    return;
                }
                let mut answer = vec![0; 5 + usize::try_from(length).unwrap()];
                let whole = answer.len() - 1;
                let count = document.read_at(&mut answer[4..whole], start).unwrap();
                let (said, count) = match self.0.0.lock().unwrap().answer {
                    Answer::Bytes => (count.try_into().unwrap(), count),
                    Answer::Error => (-EIO, 0),
                    Answer::NoBytes => (0, 0),
                    Answer::OneByteTooMany => ((count + 1).try_into().unwrap(), count + 1),
                };
                answer[..4].copy_from_slice(&said.to_be_bytes());
                answer.truncate(4 + count);
                let _ = answers.write_all(&answer);
            }
        }

        /// Holds a read for as long as its app is stalled, then tells whether the helper still lives to answer it.
        fn may_answer(&self, app: &str) -> bool {
            let (orders, changed) = &*self.0;
            let orders = changed
                .wait_while(orders.lock().unwrap(), |orders| {
                    orders.stalled.contains(app) && !orders.ends
                })
                .unwrap();
            !orders.ends
        }
    }

    impl Helper for ThreadHelper {
        fn serve(&self, app: &str, document: &File, answers: &UnixStream) -> io::Result<()> {
            let mut orders = self.0.0.lock().unwrap();
            if orders.cannot_start {
                return Err(io::Error::other("no helper"));
            }
            orders.served += 1;
            let (helper, app) = (self.clone(), app.to_owned());
            let (document, answers) = (document.try_clone()?, answers.try_clone()?);
            thread::spawn(move || helper.answer_reads(&app, &document, answers));
            Ok(())
        }

        fn dismiss(&self, app: &str) {
            self.order(|orders| orders.dismissed.push(app.to_owned()));
        }
    }

    impl ProviderFiles {
        /// The files under `served_under` stand for those Android mounts for a provider that answers their reads.
        pub(crate) fn read_by(
            helper: &ThreadHelper,
            served_under: &Path,
            address: &str,
            limit: Duration,
        ) -> Self {
            Self {
                app: app_at(address).to_owned(),
                reads: Arc::new(HelperReads {
                    served_under: served_under.to_path_buf(),
                    limit,
                    ..HelperReads::with(helper.clone())
                }),
            }
        }

        pub(crate) fn of_app(&self, address: &str) -> Self {
            Self {
                app: app_at(address).to_owned(),
                reads: Arc::clone(&self.reads),
            }
        }
    }

    struct Shelf {
        folder: ScratchFolder,
        helper: ThreadHelper,
        files: ProviderFiles,
        book: Vec<u8>,
    }

    impl Shelf {
        fn giving_up_after(limit: Duration) -> Self {
            let folder = ScratchFolder::new("helper-reads");
            let helper = ThreadHelper::default();
            let book: Vec<u8> = (0..=u8::MAX).cycle().take(READ_AT_ONCE * 2 + 9).collect();
            folder.write("book.cbz", &book);
            Self {
                files: ProviderFiles::read_by(&helper, folder.path(), SHELF, limit),
                folder,
                helper,
                book,
            }
        }

        fn document(&self) -> File {
            File::open(self.folder.path().join("book.cbz")).unwrap()
        }

        fn open(&self) -> io::Result<StoredFile> {
            self.files.open(&self.document(), &Questions::default())
        }

        fn open_from(&self, address: &str) -> io::Result<StoredFile> {
            let files = self.files.of_app(address);
            files.open(&self.document(), &Questions::default())
        }
    }

    fn bytes_from(file: &mut StoredFile, start: SeekFrom) -> io::Result<Vec<u8>> {
        file.seek(start)?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        Ok(bytes)
    }

    fn is_given_up<T>(read: io::Result<T>) -> bool {
        read.is_err_and(|error| error.kind() == io::ErrorKind::TimedOut)
    }

    #[test]
    fn reads_a_document_through_the_helper_up_to_its_end() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let mut file = shelf.open().unwrap();

        let whole = bytes_from(&mut file, SeekFrom::Start(0)).unwrap();
        let tail = bytes_from(&mut file, SeekFrom::End(-3)).unwrap();
        let past_the_end = bytes_from(&mut file, SeekFrom::End(1)).unwrap();

        assert!(whole == shelf.book, "the helper read other bytes");
        assert_eq!(tail, shelf.book[shelf.book.len() - 3..]);
        assert!(past_the_end.is_empty());
        assert_eq!(file.size().unwrap(), shelf.book.len() as u64);
    }

    #[test]
    fn leaves_to_the_helper_only_what_android_mounts_for_a_provider() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let elsewhere = ScratchFolder::new("helper-reads-elsewhere");
        let local = File::open(elsewhere.write("book.cbz", b"book")).unwrap();
        let (streamed, _provider) = io::pipe().unwrap();
        let streamed = File::from(std::os::fd::OwnedFd::from(streamed));

        let must_read = [shelf.document(), local, streamed]
            .map(|document| shelf.files.must_read(&document).unwrap());

        assert_eq!(must_read, [true, false, false]);
    }

    #[test]
    fn gives_up_on_a_read_and_refuses_the_app_at_once_until_it_answers() {
        let shelf = Shelf::giving_up_after(MOMENT);
        let mut file = shelf.open().unwrap();
        let mut other = shelf.open().unwrap();
        shelf.helper.stall(SHELF);

        assert!(is_given_up(bytes_from(&mut file, SeekFrom::Start(0))));

        let served = shelf.helper.served();
        assert!(is_given_up(shelf.open()));
        assert!(is_given_up(bytes_from(&mut other, SeekFrom::Start(0))));
        assert_eq!(shelf.helper.served(), served);
        shelf.helper.free(SHELF);
        assert!(wait_until(GENEROUS_WAIT, || shelf.open().is_ok()));
    }

    #[test]
    fn tells_a_read_it_refuses_from_the_one_it_gave_up_on() {
        let shelf = Shelf::giving_up_after(MOMENT);
        shelf.helper.stall(SHELF);

        let given_up = shelf.open().unwrap_err();
        let refused = shelf.open().unwrap_err();

        assert_eq!(
            [&given_up, &refused].map(RefusedRead::caused),
            [false, true]
        );
        assert!(shelf.files.refuses_reads());
        assert!(!shelf.files.of_app(ATTIC).refuses_reads());
        shelf.helper.free(SHELF);
        assert!(wait_until(GENEROUS_WAIT, || !shelf.files.refuses_reads()));
    }

    #[test]
    fn gives_up_on_a_document_whose_very_size_never_comes() {
        let shelf = Shelf::giving_up_after(MOMENT);
        shelf.helper.stall(SHELF);

        assert!(is_given_up(shelf.open()));
    }

    #[test]
    fn leaves_two_helpers_stuck_and_no_third() {
        let shelf = Shelf::giving_up_after(MOMENT);
        let mut healthy = shelf.open_from(CELLAR).unwrap();
        for stalled in [SHELF, ATTIC] {
            shelf.helper.stall(stalled);
            assert!(is_given_up(shelf.open_from(stalled)));
            drop(shelf.open_from(CELLAR));
        }

        let served = shelf.helper.served();
        let refused = [
            is_given_up(shelf.open_from(CELLAR)),
            is_given_up(bytes_from(&mut healthy, SeekFrom::Start(0))),
        ];

        assert_eq!(refused, [true; 2]);
        assert_eq!(shelf.helper.served(), served);
        shelf.helper.free(ATTIC);
        assert!(wait_until(GENEROUS_WAIT, || shelf
            .open_from(CELLAR)
            .is_ok()));
    }

    #[test]
    fn leaves_two_helpers_stuck_when_three_apps_fall_silent_at_once() {
        let shelf = Shelf::giving_up_after(MOMENT);
        for app in [SHELF, ATTIC, CELLAR] {
            shelf.helper.stall(app);
        }

        let given_up = thread::scope(|scope| {
            [SHELF, ATTIC, CELLAR]
                .map(|app| scope.spawn(|| is_given_up(shelf.open_from(app))))
                .map(|opening| opening.join().unwrap())
        });

        assert_eq!(given_up, [true; 3]);
        assert_eq!(shelf.helper.served(), STUCK_HELPERS_AT_MOST);
    }

    #[test]
    fn reads_from_a_third_app_once_one_of_two_waited_for_answers() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        shelf.helper.stall(SHELF);
        shelf.helper.stall(ATTIC);
        let (cellar, questions) = (shelf.files.of_app(CELLAR), Questions::default());

        thread::scope(|scope| {
            for app in [SHELF, ATTIC] {
                scope.spawn(|| shelf.open_from(app));
            }
            assert!(wait_until(GENEROUS_WAIT, || shelf.helper.served() == 2));
            let third = scope.spawn(|| cellar.open(&shelf.document(), &questions).is_ok());
            assert!(wait_until(GENEROUS_WAIT, || third.is_finished()
                || questions.silent_for() >= Some(MOMENT)));

            shelf.helper.free(ATTIC);

            let is_read = third.join().unwrap();
            shelf.helper.free(SHELF);
            assert!(is_read);
        });
    }

    #[test]
    fn fails_one_read_when_the_helper_dies_and_starts_afresh() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let mut file = shelf.open().unwrap();
        shelf.helper.order(|orders| orders.ends = true);
        let started = Instant::now();

        assert!(is_given_up(bytes_from(&mut file, SeekFrom::Start(0))));

        assert!(started.elapsed() < GENEROUS_WAIT);
        shelf.helper.order(|orders| orders.ends = false);
        assert!(bytes_from(&mut shelf.open().unwrap(), SeekFrom::Start(0)).is_ok());
    }

    #[test]
    fn hears_at_once_that_the_helper_died_as_it_opened_a_file() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        shelf.helper.order(|orders| orders.ends = true);
        let started = Instant::now();

        assert!(is_given_up(shelf.open()));

        assert!(started.elapsed() < GENEROUS_WAIT);
    }

    #[test]
    fn asks_to_try_again_when_the_provider_fails_a_read() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let mut file = shelf.open().unwrap();
        shelf.helper.order(|orders| orders.answer = Answer::Error);

        assert!(is_given_up(bytes_from(&mut file, SeekFrom::Start(0))));

        shelf.helper.order(|orders| orders.answer = Answer::Bytes);
        assert!(shelf.open().is_ok());
    }

    #[test]
    fn asks_to_try_again_when_no_bytes_come_before_the_end() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let mut file = shelf.open().unwrap();
        shelf.helper.order(|orders| orders.answer = Answer::NoBytes);

        assert!(is_given_up(bytes_from(&mut file, SeekFrom::Start(0))));
    }

    #[test]
    fn asks_to_try_again_when_more_bytes_come_than_were_asked_for() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let mut file = shelf.open().unwrap();
        shelf
            .helper
            .order(|orders| orders.answer = Answer::OneByteTooMany);

        assert!(is_given_up(file.read(&mut vec![0; 2 * READ_AT_ONCE])));
    }

    #[test]
    fn asks_to_try_again_when_no_helper_starts() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        shelf.helper.order(|orders| orders.cannot_start = true);

        assert!(is_given_up(shelf.open()));
    }

    #[test]
    fn lets_a_helper_go_with_the_last_file_of_its_app() {
        let shelf = Shelf::giving_up_after(GENEROUS_WAIT);
        let files = [SHELF, SHELF, ATTIC].map(|address| shelf.open_from(address).unwrap());
        let dismissed = || shelf.helper.0.0.lock().unwrap().dismissed.clone();
        let [first, second, _attic] = files;

        drop(first);
        assert!(dismissed().is_empty());
        drop(second);

        assert_eq!(dismissed(), ["shelf.test"]);
    }
}
