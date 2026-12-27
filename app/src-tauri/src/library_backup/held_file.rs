//! Files that keep whoever reads or writes them waiting, as storage that answers late does, and a runtime with one worker to tell whether anything else waits with them.

use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::PathBuf,
    sync::mpsc,
    thread,
    time::Duration,
};

use omnileaf_testkit::{Deadline, GENEROUS_WAIT};
use rustix::fs::{CWD, Mode, OFlags, fcntl_setfl, mkfifoat};
use tokio::runtime::{Builder, Runtime};

pub(super) struct OneWorker(Runtime);

pub(super) struct Answer<T>(mpsc::Receiver<T>);

pub(super) struct HeldFile {
    path: PathBuf,
}

pub(super) struct HeldReader(File);

pub(super) struct HeldWriter(File);

impl OneWorker {
    pub(super) fn new() -> Self {
        let runtime = Builder::new_multi_thread()
            .worker_threads(1)
            .enable_all()
            .build();
        Self(runtime.unwrap())
    }

    pub(super) fn run<T: Send + 'static>(
        &self,
        work: impl Future<Output = T> + Send + 'static,
    ) -> Answer<T> {
        let (answer, answered) = mpsc::channel();
        self.0.spawn(async move { drop(answer.send(work.await)) });
        Answer(answered)
    }

    pub(super) fn block_on<T>(&self, work: impl Future<Output = T>) -> T {
        self.0.block_on(work)
    }

    /// Whether the worker takes other work now.
    pub(super) fn is_free(&self) -> bool {
        self.run(async {}).wait().is_some()
    }
}

impl<T> Answer<T> {
    pub(super) fn wait(&self) -> Option<T> {
        self.0.recv_timeout(GENEROUS_WAIT).ok()
    }
}

impl HeldFile {
    pub(super) fn at(path: PathBuf) -> Self {
        mkfifoat(CWD, &path, Mode::RUSR | Mode::WUSR).unwrap();
        Self { path }
    }

    /// Waits until somebody reads the file, which holds nobody who asks for it later.
    pub(super) fn until_read(self) -> HeldReader {
        let reader = until(|| self.opened(OpenOptions::new().write(true)));
        fs::remove_file(&self.path).unwrap();
        HeldReader(reader)
    }

    /// Waits until somebody has begun to write more into the file than it takes unread.
    pub(super) fn until_written(&self) -> HeldWriter {
        let mut file = self.opened(OpenOptions::new().read(true)).unwrap();
        until(|| matches!((&file).read(&mut [0]), Ok(1)).then_some(()));
        fcntl_setfl(&mut file, OFlags::empty()).unwrap();
        HeldWriter(file)
    }

    fn opened(&self, options: &mut OpenOptions) -> Option<File> {
        let at_once = i32::try_from(OFlags::NONBLOCK.bits()).unwrap();
        options.custom_flags(at_once).open(&self.path).ok()
    }
}

impl HeldReader {
    pub(super) fn answer(mut self, bytes: &[u8]) {
        self.0.write_all(bytes).unwrap();
    }
}

impl HeldWriter {
    /// Lets the writer finish, answering how many bytes it wrote.
    pub(super) fn take_all(mut self) -> usize {
        let mut rest = Vec::new();
        self.0.read_to_end(&mut rest).unwrap() + 1
    }
}

fn until<T>(attempt: impl Fn() -> Option<T>) -> T {
    let deadline = Deadline::after(GENEROUS_WAIT);
    loop {
        if let Some(done) = attempt() {
            return done;
        }
        assert!(!deadline.has_passed(), "nobody asked for the held file");
        thread::sleep(Duration::from_millis(1));
    }
}
