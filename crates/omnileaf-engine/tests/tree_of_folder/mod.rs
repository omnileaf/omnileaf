#![expect(
    dead_code,
    reason = "each test file reads, paces or changes only some of the tree, so the helpers it leaves out go unused there"
)]

use std::{
    fmt,
    fs::File,
    io,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant, SystemTime},
};

use omnileaf_engine::{AndroidTree, OpenTree, RootLocator, TreeUri};
use omnileaf_formats::{
    Details, Entry, FileVersion, LocalStorage, RefusedRead, Storage, StoredFile,
};
use omnileaf_testkit::{
    Deadline, GENERATED_LIBRARY_NAME, GeneratedLibrary, InFlight, SAMPLE_LIBRARY_NAME,
    write_generated_library, write_sample_library,
};

use tokio::{sync::oneshot, task::JoinHandle};

use crate::support::ScratchFolder;

const ARCHIVE_EXTENSION: &str = "cbz";
const TREE_URI: &str = "content://documents.test/tree/primary%3ADocuments%2FComics";
const TREE_LOCATION: &str = "Internal storage › Documents";
const A_PAIR: u64 = 2;

pub(crate) struct TreeOfFolder {
    pub(crate) scratch: ScratchFolder,
    library: WrittenLibrary,
    pacing: Pacing,
    opened: Mutex<Vec<PathBuf>>,
    open: InFlight,
    open_costs: OpenCosts,
    is_lost: AtomicBool,
    without_details: Mutex<Option<PathBuf>>,
    refuses_details_once: Mutex<Option<PathBuf>>,
    held_open: Mutex<Option<HeldOpen>>,
    observe_open: Mutex<Option<oneshot::Sender<StoredFile>>>,
    trees_made: AtomicU64,
    kept: Mutex<Vec<Weak<KeptTree>>>,
}

/// A tree the library keeps for reading, which the test can see let go.
pub(crate) struct KeptTree(Arc<TreeOfFolder>);

struct HeldOpen {
    reached: oneshot::Sender<()>,
    released: mpsc::Receiver<()>,
}

pub(crate) struct OpenHold {
    reached: oneshot::Receiver<()>,
    release: mpsc::Sender<()>,
}

impl OpenHold {
    pub(crate) async fn reached<Scanned: fmt::Debug>(&mut self, scan: &mut JoinHandle<Scanned>) {
        tokio::select! {
            reached = &mut self.reached => reached.unwrap(),
            ended = scan => panic!("the scan ended before its first open: {ended:?}"),
        }
    }

    pub(crate) fn release(self) {
        drop(self.release);
    }
}

#[derive(Default)]
pub(crate) struct OpenCosts {
    opens: AtomicU64,
    total_nanos: AtomicU64,
    worst_nanos: AtomicU64,
}

impl OpenCosts {
    fn record(&self, cost: Duration) {
        let nanos = u64::try_from(cost.as_nanos()).unwrap_or(u64::MAX);
        self.opens.fetch_add(1, Ordering::Relaxed);
        self.total_nanos.fetch_add(nanos, Ordering::Relaxed);
        self.worst_nanos.fetch_max(nanos, Ordering::Relaxed);
    }

    fn mean(&self) -> Duration {
        let opens = self.opens.load(Ordering::Relaxed).max(1);
        Duration::from_nanos(self.total_nanos.load(Ordering::Relaxed) / opens)
    }

    fn worst(&self) -> Duration {
        Duration::from_nanos(self.worst_nanos.load(Ordering::Relaxed))
    }
}

impl fmt::Display for OpenCosts {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "one open waited {:?} on average and {:?} at worst over {} opens, the warm-up pass included",
            self.mean(),
            self.worst(),
            self.opens.load(Ordering::Relaxed)
        )
    }
}

fn wait_out(latency: Duration) {
    let deadline = Instant::now() + latency;
    while Instant::now() < deadline {
        thread::yield_now();
    }
}

struct WrittenLibrary {
    name: &'static str,
    files: Vec<PathBuf>,
}

#[derive(Clone, Copy)]
pub(crate) enum Opening {
    Immediately,
    After(Duration),
    InCompanyWithin(Duration),
    TimingOutInCompanyWithin(Duration),
}

#[derive(Clone, Copy)]
enum Pacing {
    Immediately,
    After(Duration),
    UntilInCompany(Deadline),
    HoldingEachOpenForCompany(Duration),
}

impl Pacing {
    fn of(opening: Opening) -> Self {
        match opening {
            Opening::Immediately => Self::Immediately,
            Opening::After(latency) => Self::After(latency),
            Opening::InCompanyWithin(longest) => Self::UntilInCompany(Deadline::after(longest)),
            Opening::TimingOutInCompanyWithin(longest) => Self::HoldingEachOpenForCompany(longest),
        }
    }
}

impl TreeOfFolder {
    pub(crate) fn new(name: &str) -> Arc<Self> {
        Self::opening(name, Opening::Immediately)
    }

    pub(crate) fn opening(name: &str, opening: Opening) -> Arc<Self> {
        let scratch = ScratchFolder::new(name);
        let library = WrittenLibrary {
            name: SAMPLE_LIBRARY_NAME,
            files: write_sample_library(scratch.path()).unwrap(),
        };
        Self::holding(scratch, library, opening)
    }

    pub(crate) fn generated(name: &str, library: GeneratedLibrary, opening: Opening) -> Arc<Self> {
        let scratch = ScratchFolder::new(name);
        let library = WrittenLibrary {
            name: GENERATED_LIBRARY_NAME,
            files: write_generated_library(scratch.path(), library).unwrap(),
        };
        Self::holding(scratch, library, opening)
    }

    pub(crate) fn written_by(
        name: &str,
        write: impl FnOnce(&Path) -> Vec<PathBuf>,
        opening: Opening,
    ) -> Arc<Self> {
        let scratch = ScratchFolder::new(name);
        let library = WrittenLibrary {
            name: GENERATED_LIBRARY_NAME,
            files: write(&scratch.path().join(GENERATED_LIBRARY_NAME)),
        };
        Self::holding(scratch, library, opening)
    }

    fn holding(scratch: ScratchFolder, library: WrittenLibrary, opening: Opening) -> Arc<Self> {
        Arc::new(Self {
            scratch,
            library,
            pacing: Pacing::of(opening),
            opened: Mutex::new(Vec::new()),
            open: InFlight::new(),
            open_costs: OpenCosts::default(),
            is_lost: AtomicBool::new(false),
            without_details: Mutex::new(None),
            refuses_details_once: Mutex::new(None),
            held_open: Mutex::new(None),
            observe_open: Mutex::new(None),
            trees_made: AtomicU64::new(0),
            kept: Mutex::default(),
        })
    }

    pub(crate) fn over(scratch: ScratchFolder, name: &'static str) -> Arc<Self> {
        let library = WrittenLibrary {
            name,
            files: Vec::new(),
        };
        Self::holding(scratch, library, Opening::Immediately)
    }

    pub(crate) fn locator(&self) -> RootLocator {
        RootLocator::AndroidTree(
            AndroidTree::new(
                TreeUri::parse(TREE_URI.to_owned()).unwrap(),
                self.library.name.to_owned(),
                TREE_LOCATION.to_owned(),
            )
            .unwrap(),
        )
    }

    pub(crate) fn hold_the_next_open(&self) -> OpenHold {
        let (reached, has_reached) = oneshot::channel();
        let (release, released) = mpsc::channel();
        *self.held_open.lock().unwrap() = Some(HeldOpen { reached, released });
        OpenHold {
            reached: has_reached,
            release,
        }
    }

    pub(crate) fn observe_the_next_open(&self) -> oneshot::Receiver<StoredFile> {
        let (opened, file) = oneshot::channel();
        *self.observe_open.lock().unwrap() = Some(opened);
        file
    }

    pub(crate) fn lose_access(&self) {
        self.is_lost.store(true, Ordering::SeqCst);
    }

    pub(crate) fn regain_access(&self) {
        self.is_lost.store(false, Ordering::SeqCst);
    }

    /// Fails every request for the details of one file, or of none, as a share does that stops answering for it.
    pub(crate) fn give_no_details_of(&self, file: Option<PathBuf>) {
        *self.without_details.lock().unwrap() = file;
    }

    /// Refuses the next request for the details of the file, as an app does while an earlier read is unanswered.
    pub(crate) fn refuse_details_once(&self, file: PathBuf) {
        *self.refuses_details_once.lock().unwrap() = Some(file);
    }

    pub(crate) fn has_refused_details(&self) -> bool {
        self.refuses_details_once.lock().unwrap().is_none()
    }

    pub(crate) fn change_every_archive(&self, modified: SystemTime) {
        for archive in self
            .library
            .files
            .iter()
            .filter(|file| file.extension().is_some_and(|ext| ext == ARCHIVE_EXTENSION))
        {
            File::options()
                .write(true)
                .open(self.scratch.path().join(archive))
                .unwrap()
                .set_modified(modified)
                .unwrap();
        }
    }

    fn on_device(&self, path: &Path) -> io::Result<PathBuf> {
        if self.is_lost.load(Ordering::SeqCst) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let inside = path
            .strip_prefix(self.library.name)
            .map_err(|_| io::Error::from(io::ErrorKind::NotFound))?;
        Ok(self.scratch.path().join(self.library.name).join(inside))
    }

    pub(crate) fn take_opened(&self) -> Vec<PathBuf> {
        std::mem::take(&mut self.opened.lock().unwrap())
    }

    pub(crate) fn open_costs(&self) -> &OpenCosts {
        &self.open_costs
    }

    pub(crate) fn take_most_open_at_once(&self) -> u64 {
        self.open.take_most_at_once()
    }

    pub(crate) fn opener(self: &Arc<Self>) -> OpenTree {
        let tree = Arc::clone(self);
        Arc::new(move |_| {
            tree.trees_made.fetch_add(1, Ordering::SeqCst);
            Arc::clone(&tree) as Arc<dyn Storage>
        })
    }

    pub(crate) fn keeper(self: &Arc<Self>) -> OpenTree {
        let tree = Arc::clone(self);
        Arc::new(move |_| {
            let kept = Arc::new(KeptTree(Arc::clone(&tree)));
            tree.kept.lock().unwrap().push(Arc::downgrade(&kept));
            kept as Arc<dyn Storage>
        })
    }

    pub(crate) fn kept_trees(&self) -> (usize, usize) {
        let kept = self.kept.lock().unwrap();
        let alive = kept.iter().filter(|tree| tree.strong_count() > 0).count();
        (kept.len(), alive)
    }

    pub(crate) fn take_trees_made(&self) -> u64 {
        self.trees_made.swap(0, Ordering::SeqCst)
    }

    fn wait_to_open(&self) -> io::Result<()> {
        let held = self.held_open.lock().unwrap().take();
        if let Some(held) = held {
            held.reached.send(()).unwrap();
            let _ = held.released.recv();
        }
        match self.pacing {
            Pacing::Immediately => Ok(()),
            Pacing::After(latency) => {
                wait_out(latency);
                Ok(())
            }
            Pacing::UntilInCompany(deadline) => {
                self.open.wait_until_most_at_once_reaches(A_PAIR, deadline);
                Ok(())
            }
            Pacing::HoldingEachOpenForCompany(longest) => {
                self.open.wait_for_company(Deadline::after(longest));
                if self.open.has_company() {
                    Err(io::ErrorKind::TimedOut.into())
                } else {
                    Ok(())
                }
            }
        }
    }
}

impl fmt::Debug for TreeOfFolder {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("TreeOfFolder")
            .finish_non_exhaustive()
    }
}

impl Storage for TreeOfFolder {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        LocalStorage.entries(&self.on_device(folder)?)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        if self.without_details.lock().unwrap().as_deref() == Some(path) {
            return Err(io::ErrorKind::TimedOut.into());
        }
        let refuses_once = &mut *self.refuses_details_once.lock().unwrap();
        if refuses_once.take_if(|refused| refused == path).is_some() {
            return Err(RefusedRead::error("an earlier read is unanswered".into()));
        }
        LocalStorage.details(&self.on_device(path)?)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        LocalStorage.file_version(&self.on_device(path)?)
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        self.opened.lock().unwrap().push(file.to_path_buf());
        let _open = self.open.enter();
        let waiting = Instant::now();
        let waited = self.wait_to_open();
        self.open_costs.record(waiting.elapsed());
        let opened = waited
            .and_then(|()| self.on_device(file))
            .and_then(|on_device| LocalStorage.open(&on_device))?;
        if let Some(observe) = self.observe_open.lock().unwrap().take() {
            observe.send(opened.clone()).unwrap();
        }
        Ok(opened)
    }
}

impl fmt::Debug for KeptTree {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_struct("KeptTree").finish_non_exhaustive()
    }
}

impl Storage for KeptTree {
    fn entries(&self, folder: &Path) -> io::Result<Vec<Entry>> {
        self.0.entries(folder)
    }

    fn details(&self, path: &Path) -> io::Result<Details> {
        self.0.details(path)
    }

    fn file_version(&self, path: &Path) -> io::Result<Option<FileVersion>> {
        self.0.file_version(path)
    }

    fn open(&self, file: &Path) -> io::Result<StoredFile> {
        self.0.open(file)
    }
}
