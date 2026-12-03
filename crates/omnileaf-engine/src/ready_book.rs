use std::{
    ops::Range,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

use omnileaf_db::catalog::BookFileId;
use omnileaf_formats::Details;
use tokio::sync::watch;

use crate::{
    BookId, PagePath, ReadingDirection,
    lane::{Job, JobQueue},
    open_books::OpenBook,
    page_sizes::PageSizes,
    pages::ServedPage,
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
    pub(crate) details: Details,
    pub(crate) opened: OpenBook,
    pub(crate) sizes: PageSizes,
    pub(crate) probed: Option<Range<usize>>,
    pub(crate) direction: Option<ReadingDirection>,
    pub(crate) first_page: PagePath,
    pub(crate) first_served: Arc<ServedPage>,
}

enum Readiness {
    Queued,
    Reading,
    Ready(PreparedBook),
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

#[derive(Default)]
pub(crate) struct ReadyBook(Mutex<Option<Readying>>);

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
                *readiness = prepared.map_or(Readiness::Unready, Readiness::Ready);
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
            Readiness::Ready(prepared) => Some(prepared),
            Readiness::Queued | Readiness::Reading | Readiness::Unready => None,
        }
    }
}

impl Settling {
    pub(crate) async fn settled(mut self) {
        if self.0.wait_for(Readiness::is_settled).await.is_err() {
            tracing::trace!("a book stopped being made ready as the app closed");
        }
    }
}

impl Drop for UnrunJob {
    fn drop(&mut self) {
        self.0.give_up();
    }
}

impl ReadyBook {
    pub(crate) fn begin(&self, book: BookId) -> Preparation<'_> {
        let readied = Readying::new(book);
        if let Some(replaced) = self.slot().replace(readied.clone()) {
            replaced.abandon();
        }
        Preparation {
            slot: self,
            readied,
        }
    }

    pub(crate) fn take(&self, book: BookId) -> Option<PreparedBook> {
        let readied = self.slot().take()?;
        let prepared = readied.take_prepared();
        prepared.filter(|_| readied.book == book)
    }

    pub(crate) fn cancel_all(&self) {
        if let Some(readied) = self.slot().take() {
            readied.abandon();
        }
    }

    fn cancel_unsettled(&self, readied: &Readying) {
        let mut slot = self.slot();
        let cancelled = slot.take_if(|current| {
            Arc::ptr_eq(&current.readiness, &readied.readiness)
                && !current.readiness.borrow().is_settled()
        });
        if let Some(readied) = cancelled {
            readied.abandon();
        }
    }

    pub(crate) fn drop_if_readying(&self, book: BookId) -> bool {
        let mut slot = self.slot();
        let Some(dropped) = slot.take_if(|readying| readying.book == book) else {
            return false;
        };
        drop(slot);
        dropped.abandon();
        true
    }

    fn slot(&self) -> MutexGuard<'_, Option<Readying>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
