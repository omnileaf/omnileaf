use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

use omnileaf_db::catalog::BookFileId;
use omnileaf_formats::FileVersion;
use serde::Deserialize;
use specta::Type;
use tokio::sync::watch;

use crate::{
    BookId, PageCrop, PagePath,
    lane::{Job, JobQueue},
    open_books::OpenBook,
    page_sizes::{PageSizes, SizeWindow},
    pages::{PreparedPage, WrittenDirection},
};

#[derive(Default)]
pub(crate) struct NextBookJob(pub(crate) Option<Job>);

impl JobQueue for NextBookJob {
    fn next(&mut self) -> Option<Job> {
        self.0.take()
    }
}

pub(crate) struct PreparedBook {
    pub(crate) file: BookFileId,
    pub(crate) path: PathBuf,
    pub(crate) version: FileVersion,
    pub(crate) opened: OpenBook,
    pub(crate) sizes: PageSizes,
    pub(crate) probed: Option<SizeWindow>,
    pub(crate) direction: WrittenDirection,
    pub(crate) first_page: PagePath,
    pub(crate) first_served: Option<PreparedPage>,
}

enum Readiness {
    Queued,
    Reading,
    Ready(Box<PreparedBook>),
    Unready,
}

impl Readiness {
    const fn is_settled(&self) -> bool {
        matches!(self, Self::Ready(_) | Self::Unready)
    }
}

#[derive(Clone)]
pub(crate) struct Readying {
    book: BookId,
    is_dropped: Arc<AtomicBool>,
    readiness: Arc<watch::Sender<Readiness>>,
}

pub(crate) struct Settling(watch::Receiver<Readiness>);

pub(crate) struct Preparation<'a> {
    slot: &'a ReadyBook,
    pub(crate) readied: Readying,
}

impl Drop for Preparation<'_> {
    fn drop(&mut self) {
        self.slot.cancel_unsettled(&self.readied);
    }
}

struct UnrunJob(Readying);

/// Why a book is made ready, since one only looked at may never be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ReadyCause {
    SeriesShown,
    UpNext,
}

#[derive(Clone, Copy)]
pub struct ReadyBookRequest {
    pub book: BookId,
    pub crop: PageCrop,
    pub cause: ReadyCause,
    pub generation: u64,
}

#[derive(Default)]
pub(crate) struct ReadyBook(Mutex<Requests>);

#[derive(Default)]
struct Requests {
    generation: Option<u64>,
    current: Option<Readying>,
}

impl Readying {
    fn new(book: BookId) -> Self {
        Self {
            book,
            is_dropped: Arc::default(),
            readiness: Arc::new(watch::Sender::new(Readiness::Queued)),
        }
    }

    pub(crate) fn settling(&self) -> Settling {
        Settling(self.readiness.subscribe())
    }

    pub(crate) fn is_dropped(&self) -> bool {
        self.is_dropped.load(Ordering::Acquire)
    }

    pub(crate) fn settling_job(
        &self,
        prepare: impl FnOnce(&Self) -> Option<PreparedBook> + Send + 'static,
    ) -> Job {
        let unrun = UnrunJob(self.clone());
        Box::new(move || {
            let readying = &unrun.0;
            if readying.begin() {
                readying.settle(prepare(readying));
            }
        })
    }

    fn begin(&self) -> bool {
        self.readiness.send_if_modified(|readiness| {
            let begins = matches!(readiness, Readiness::Queued) && !self.is_dropped();
            if begins {
                *readiness = Readiness::Reading;
            }
            begins
        })
    }

    fn settle(&self, prepared: Option<PreparedBook>) {
        self.readiness.send_if_modified(|readiness| {
            let settles = matches!(readiness, Readiness::Reading) && !self.is_dropped();
            if settles {
                *readiness =
                    prepared.map_or(Readiness::Unready, |book| Readiness::Ready(Box::new(book)));
            }
            settles
        });
    }

    pub(crate) fn give_up(&self) {
        self.readiness.send_if_modified(|readiness| {
            let gives_up = !readiness.is_settled();
            if gives_up {
                *readiness = Readiness::Unready;
            }
            gives_up
        });
    }

    fn abandon(&self) {
        self.is_dropped.store(true, Ordering::Release);
        self.readiness.send_replace(Readiness::Unready);
    }

    fn take_prepared(&self) -> Option<PreparedBook> {
        self.is_dropped.store(true, Ordering::Release);
        match self.readiness.send_replace(Readiness::Unready) {
            Readiness::Ready(prepared) => Some(*prepared),
            Readiness::Queued | Readiness::Reading | Readiness::Unready => None,
        }
    }
}

impl Settling {
    /// Answers whether the book was made ready.
    pub(crate) async fn settled(mut self) -> bool {
        self.0
            .wait_for(Readiness::is_settled)
            .await
            .is_ok_and(|readiness| matches!(*readiness, Readiness::Ready(_)))
    }
}

impl Drop for UnrunJob {
    fn drop(&mut self) {
        self.0.give_up();
    }
}

impl ReadyBook {
    pub(crate) fn begin(&self, request: ReadyBookRequest) -> Option<Preparation<'_>> {
        let mut requests = self.requests();
        if requests
            .generation
            .is_some_and(|last| last >= request.generation)
        {
            return None;
        }
        requests.generation = Some(request.generation);
        let readied = Readying::new(request.book);
        if let Some(replaced) = requests.current.replace(readied.clone()) {
            replaced.abandon();
        }
        Some(Preparation {
            slot: self,
            readied,
        })
    }

    pub(crate) fn take(&self, book: BookId) -> Option<PreparedBook> {
        let readied = self.requests().current.take()?;
        let prepared = readied.take_prepared();
        prepared.filter(|_| readied.book == book)
    }

    pub(crate) fn cancel_all(&self) {
        if let Some(readied) = self.requests().current.take() {
            readied.abandon();
        }
    }

    fn cancel_unsettled(&self, readied: &Readying) {
        let mut requests = self.requests();
        let cancelled = requests.current.take_if(|current| {
            Arc::ptr_eq(&current.readiness, &readied.readiness)
                && !current.readiness.borrow().is_settled()
        });
        if let Some(readied) = cancelled {
            readied.abandon();
        }
    }

    pub(crate) fn drop_generation(&self, generation: u64) {
        let mut requests = self.requests();
        if requests.generation.is_some_and(|last| last > generation) {
            return;
        }
        requests.generation = Some(generation);
        if let Some(dropped) = requests.current.take() {
            dropped.abandon();
        }
    }

    fn requests(&self) -> MutexGuard<'_, Requests> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
