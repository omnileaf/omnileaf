use std::{
    ops::Range,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

use tokio::sync::watch;

use crate::{
    BookId, PagePath, ReadingDirection,
    lane::Job,
    open_books::{BookFileAt, OpenBook},
    page_sizes::PageSizes,
    pages::ServedPage,
};

pub(crate) struct PreparedBook {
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

struct UnrunJob(Readying);

#[derive(Default)]
pub(crate) struct ReadyBook(Mutex<Option<Readying>>);

impl Readying {
    pub(crate) fn new(book: BookId) -> Self {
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

    pub(crate) async fn prepared_unless_still_queued(
        self,
        file: BookFileAt,
    ) -> Option<PreparedBook> {
        self.give_up_if_queued();
        self.settling().settled().await;
        match self.readiness.send_replace(Readiness::Unready) {
            Readiness::Ready(prepared) if prepared.opened.file == file => Some(prepared),
            Readiness::Ready(_) | Readiness::Queued | Readiness::Reading | Readiness::Unready => {
                None
            }
        }
    }

    fn give_up_if_queued(&self) {
        self.readiness.send_if_modified(|readiness| {
            let is_queued = matches!(readiness, Readiness::Queued);
            if is_queued {
                *readiness = Readiness::Unready;
            }
            is_queued
        });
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
    pub(crate) fn replace(&self, readying: Readying) {
        if let Some(replaced) = self.slot().replace(readying) {
            replaced.abandon();
        }
    }

    pub(crate) fn is_readying(&self, book: BookId) -> Option<Settling> {
        self.slot()
            .as_ref()
            .filter(|readying| readying.book == book)
            .map(Readying::settling)
    }

    pub(crate) fn take_dropping_others(&self, book: BookId) -> Option<Readying> {
        let readying = self.slot().take()?;
        if readying.book == book {
            return Some(readying);
        }
        readying.abandon();
        None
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
