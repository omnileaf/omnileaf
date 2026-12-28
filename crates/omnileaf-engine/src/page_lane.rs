use std::{cmp::Reverse, collections::VecDeque, io, num::NonZeroUsize};

use tokio::sync::oneshot;

use crate::{
    PagePath,
    lane::{Job, JobQueue, Lane, LaneStopped, answered},
    open_books::BookFileAt,
};

/// Room for every page the reader keeps around the one it shows, so only pages it left well behind are dropped.
pub(crate) const ASKED_PAGES_WAITING: usize = 8;

/// Reads pages on threads of its own, a page someone waits for before any page read ahead.
pub(crate) struct PageLane(Lane<ByUrgency>);

#[derive(Default)]
pub(crate) struct ByUrgency {
    interactive: VecDeque<BookJob>,
    asked_pages: VecDeque<AskedPage>,
    prefetch: VecDeque<BookJob>,
    size_reads: VecDeque<BookJob>,
    /// The book the job taken last is for, which on a lane of one worker is the one it reads now.
    in_hand: Option<BookFileAt>,
}

struct BookJob {
    book: BookFileAt,
    job: Job,
}

struct AskedPage {
    path: PagePath,
    answer: Box<dyn FnOnce(Fate) + Send>,
}

enum Fate {
    Read,
    Superseded,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum AskedPageError {
    #[error("wait for a page on the page lane")]
    Stopped(#[from] LaneStopped),
    #[error("read a page that more recently asked for pages pushed out of the queue")]
    Superseded,
}

impl JobQueue for ByUrgency {
    fn next(&mut self) -> Option<Job> {
        let next = self
            .interactive
            .pop_front()
            .or_else(|| self.asked_pages.pop_front().map(AskedPage::into_job))
            .or_else(|| self.prefetch.pop_front())
            .or_else(|| self.size_reads.pop_front());
        self.in_hand = next.as_ref().map(|next| next.book);
        next.map(|next| next.job)
    }
}

impl AskedPage {
    const fn book(&self) -> BookFileAt {
        BookFileAt {
            book: self.path.book,
            rev: self.path.rev,
        }
    }

    fn into_job(self) -> BookJob {
        BookJob {
            book: self.book(),
            job: Box::new(move || (self.answer)(Fate::Read)),
        }
    }
}

impl ByUrgency {
    /// Queues the page, handing back the page waiting furthest from it, the oldest of those as far, when it no longer fits.
    fn ask(&mut self, page: AskedPage) -> Option<AskedPage> {
        let newest = page.path;
        self.asked_pages.push_back(page);
        if self.asked_pages.len() <= ASKED_PAGES_WAITING {
            return None;
        }
        let (furthest, _) = self
            .asked_pages
            .iter()
            .enumerate()
            .max_by_key(|(position, asked)| (distance(asked.path, newest), Reverse(*position)))?;
        self.asked_pages.remove(furthest)
    }

    fn take_other_pages(&mut self, book: BookFileAt) -> VecDeque<AskedPage> {
        let (kept, others) = self
            .asked_pages
            .drain(..)
            .partition(|asked| asked.book() == book);
        self.asked_pages = kept;
        others
    }

    fn take_other_jobs(&mut self, book: BookFileAt) -> Vec<BookJob> {
        let mut others = Vec::new();
        for jobs in [
            &mut self.interactive,
            &mut self.prefetch,
            &mut self.size_reads,
        ] {
            let (kept, left): (VecDeque<_>, VecDeque<_>) =
                jobs.drain(..).partition(|queued| queued.book == book);
            *jobs = kept;
            others.extend(left);
        }
        others
    }
}

/// How many pages apart two pages are, a page of another book or revision counting as furthest of all.
fn distance(page: PagePath, from: PagePath) -> u32 {
    if page.book == from.book && page.rev == from.rev {
        page.index.abs_diff(from.index)
    } else {
        u32::MAX
    }
}

impl PageLane {
    pub(crate) fn start(name: &str, workers: NonZeroUsize) -> io::Result<Self> {
        Lane::start(name, workers).map(Self)
    }

    /// Queues the job behind every other job someone waits for, never running it if the caller stops waiting before its turn.
    pub(crate) fn run<T, F>(
        &self,
        book: BookFileAt,
        job: F,
    ) -> impl Future<Output = Result<T, LaneStopped>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce() -> T + Send + 'static,
    {
        let (job, answer) = answered(job);
        self.0
            .queue(|queue| queue.interactive.push_back(BookJob { book, job }));
        answer
    }

    /// Queues the reading of a page behind the pages asked for before it, dropping the one furthest from it once more than [`ASKED_PAGES_WAITING`] wait.
    pub(crate) fn read_page<T, F>(
        &self,
        path: PagePath,
        read: F,
    ) -> impl Future<Output = Result<T, AskedPageError>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce() -> T + Send + 'static,
    {
        let (sender, receiver) = oneshot::channel();
        let answer: Box<dyn FnOnce(Fate) + Send> = Box::new(move |fate| {
            if sender.is_closed() {
                return;
            }
            let answer = match fate {
                Fate::Read => Ok(read()),
                Fate::Superseded => Err(AskedPageError::Superseded),
            };
            if sender.send(answer).is_err() {
                tracing::trace!("the caller stopped waiting while its page was read");
            }
        });
        if let Some(superseded) = self.0.queue(|queue| queue.ask(AskedPage { path, answer })) {
            (superseded.answer)(Fate::Superseded);
        }
        async move { receiver.await.map_err(|_| LaneStopped)? }
    }

    /// Answers every page still waiting that isn't of `book` as superseded, so a book just opened never waits behind the one closed.
    pub(crate) fn supersede_other_books(&self, book: BookFileAt) {
        for asked in self.0.queue(|queue| queue.take_other_pages(book)) {
            (asked.answer)(Fate::Superseded);
        }
    }

    /// Leaves every other book for this one, which a fresh worker reads while the one at work still waits for another's page, and says whether the book is read at once rather than behind it.
    pub(crate) fn turn_to(&self, book: BookFileAt) -> bool {
        self.supersede_other_books(book);
        let (left, is_busy) = self.0.queue(|queue| {
            (
                queue.take_other_jobs(book),
                queue.in_hand.is_some_and(|in_hand| in_hand != book),
            )
        });
        drop(left);
        !is_busy || self.0.relieve(|queue| queue.in_hand = None)
    }

    /// Reads nothing ahead any more.
    pub(crate) fn stop_reading_ahead(&self) {
        drop(self.0.queue(|queue| std::mem::take(&mut queue.prefetch)));
    }

    /// Queues the reading of page sizes behind everything else, never replaced by later reading ahead.
    pub(crate) fn read_sizes(&self, book: BookFileAt, jobs: Vec<Job>) {
        let jobs = jobs.into_iter().map(|job| BookJob { book, job });
        self.0.queue(|queue| queue.size_reads.extend(jobs));
    }

    /// Replaces the reading ahead still waiting with `jobs`, so it always follows the page read last.
    pub(crate) fn prefetch(&self, book: BookFileAt, jobs: Vec<Job>) {
        let jobs = jobs.into_iter().map(|job| BookJob { book, job }).collect();
        drop(
            self.0
                .queue(|queue| std::mem::replace(&mut queue.prefetch, jobs)),
        );
    }
}

#[cfg(test)]
mod tests {
    use std::{
        sync::{Arc, Mutex, mpsc},
        time::Duration,
    };

    use omnileaf_sync_proto::{BookId, Fingerprint, ImageEntry};

    use super::*;
    use crate::PageCrop;

    const ONE_WORKER: NonZeroUsize = NonZeroUsize::MIN;
    const WAIT: Duration = Duration::from_secs(10);

    type Ran = Arc<Mutex<Vec<&'static str>>>;

    fn occupy(
        lane: &PageLane,
    ) -> (
        mpsc::Sender<()>,
        impl Future<Output = Result<(), LaneStopped>> + use<>,
    ) {
        occupy_with(lane, file_of(1))
    }

    fn occupy_with(
        lane: &PageLane,
        book: BookFileAt,
    ) -> (
        mpsc::Sender<()>,
        impl Future<Output = Result<(), LaneStopped>> + use<>,
    ) {
        let (release, released) = mpsc::channel::<()>();
        let (started, has_started) = mpsc::channel();
        let occupied = lane.run(book, move || {
            started.send(()).unwrap();
            let _ = released.recv();
        });
        has_started.recv_timeout(WAIT).unwrap();
        (release, occupied)
    }

    fn book(crc32: u32) -> BookId {
        BookId::local(&Fingerprint::pmf1([ImageEntry { crc32, size: 1 }]).unwrap())
    }

    fn file_of(crc32: u32) -> BookFileAt {
        BookFileAt {
            book: book(crc32),
            rev: 1,
        }
    }

    fn page_of(book: BookId, index: u32) -> PagePath {
        PagePath {
            book,
            rev: 1,
            index,
            crop: PageCrop::Whole,
        }
    }

    fn noting(ran: &Ran, name: &'static str) -> impl FnOnce() + Send + 'static {
        let ran = Arc::clone(ran);
        move || ran.lock().unwrap().push(name)
    }

    fn prefetching(ran: &Ran, names: &[&'static str]) -> Vec<Job> {
        names
            .iter()
            .map(|name| -> Job { Box::new(noting(ran, name)) })
            .collect()
    }

    fn prefetching_until_done(ran: &Ran, names: &[&'static str]) -> (Vec<Job>, mpsc::Receiver<()>) {
        let (done, finished) = mpsc::channel();
        let mut jobs = prefetching(ran, names);
        jobs.push(Box::new(move || done.send(()).unwrap()));
        (jobs, finished)
    }

    #[tokio::test]
    async fn reads_a_page_someone_waits_for_before_the_pages_read_ahead() {
        let lane = PageLane::start("page-lane-urgency", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let ran = Ran::default();
        let (ahead, finished) = prefetching_until_done(&ran, &["ahead 1", "ahead 2"]);
        lane.prefetch(file_of(1), ahead);
        let first = lane.run(file_of(1), noting(&ran, "asked 1"));
        let second = lane.run(file_of(1), noting(&ran, "asked 2"));

        drop(release);

        first.await.unwrap();
        second.await.unwrap();
        finished.recv_timeout(WAIT).unwrap();
        assert_eq!(
            *ran.lock().unwrap(),
            ["asked 1", "asked 2", "ahead 1", "ahead 2"]
        );
    }

    #[tokio::test]
    async fn reads_only_the_pages_asked_for_last_when_a_burst_of_them_waits() {
        let lane = PageLane::start("page-lane-burst", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let read = Arc::new(Mutex::new(Vec::new()));
        let shown = book(1);
        let burst: Vec<_> = (0..50)
            .map(|page| {
                let read = Arc::clone(&read);
                lane.read_page(page_of(shown, page), move || {
                    read.lock().unwrap().push(page);
                })
            })
            .collect();
        let newest = {
            let read = Arc::clone(&read);
            lane.read_page(page_of(shown, 50), move || read.lock().unwrap().push(50))
        };

        drop(release);

        newest.await.unwrap();
        let mut superseded = 0;
        for asked in burst {
            if let Err(AskedPageError::Superseded) = asked.await {
                superseded += 1;
            }
        }
        let kept = 51 - u32::try_from(ASKED_PAGES_WAITING).unwrap();
        assert_eq!(*read.lock().unwrap(), (kept..=50).collect::<Vec<_>>());
        assert_eq!(superseded, usize::try_from(kept).unwrap());
    }

    #[tokio::test]
    async fn drops_the_page_furthest_from_the_one_asked_for_last_when_too_many_wait() {
        let lane = PageLane::start("page-lane-furthest", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let shown = book(1);
        let read = Arc::new(Mutex::new(Vec::new()));
        let asked: Vec<_> = [3, 20, 21, 22, 23, 24, 25, 26, 4]
            .into_iter()
            .map(|page| {
                let read = Arc::clone(&read);
                (
                    page,
                    lane.read_page(page_of(shown, page), move || {
                        read.lock().unwrap().push(page);
                    }),
                )
            })
            .collect();

        drop(release);

        let mut superseded = Vec::new();
        for (page, answer) in asked {
            if let Err(AskedPageError::Superseded) = answer.await {
                superseded.push(page);
            }
        }
        assert_eq!(superseded, [26]);
        assert_eq!(*read.lock().unwrap(), [3, 20, 21, 22, 23, 24, 25, 4]);
    }

    #[tokio::test]
    async fn answers_the_pages_still_asked_for_of_another_book_as_superseded_once_a_book_opens() {
        let lane = PageLane::start("page-lane-other-book", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let ran = Ran::default();
        let closed = lane.read_page(page_of(book(1), 7), noting(&ran, "closed book"));
        let opened = lane.read_page(page_of(book(2), 0), noting(&ran, "opened book"));

        lane.supersede_other_books(file_of(2));

        drop(release);
        assert!(matches!(closed.await, Err(AskedPageError::Superseded)));
        opened.await.unwrap();
        assert_eq!(*ran.lock().unwrap(), ["opened book"]);
    }

    #[tokio::test]
    async fn reads_a_page_asked_for_before_the_pages_read_ahead() {
        let lane = PageLane::start("page-lane-asked", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let ran = Ran::default();
        let (ahead, finished) = prefetching_until_done(&ran, &["ahead 1"]);
        lane.prefetch(file_of(1), ahead);
        let asked = lane.read_page(page_of(book(1), 0), noting(&ran, "asked"));

        drop(release);

        asked.await.unwrap();
        finished.recv_timeout(WAIT).unwrap();
        assert_eq!(*ran.lock().unwrap(), ["asked", "ahead 1"]);
    }

    #[tokio::test]
    async fn drops_the_reading_ahead_a_later_page_replaced() {
        let lane = PageLane::start("page-lane-replaced", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);
        let ran = Ran::default();
        lane.prefetch(file_of(1), prefetching(&ran, &["page 2", "page 3"]));
        let (later, finished) = prefetching_until_done(&ran, &["page 6", "page 7"]);

        lane.prefetch(file_of(1), later);

        drop(release);
        finished.recv_timeout(WAIT).unwrap();
        assert_eq!(*ran.lock().unwrap(), ["page 6", "page 7"]);
    }

    #[tokio::test]
    async fn turning_to_a_book_leaves_a_busy_worker_behind_and_drops_what_waited_of_others() {
        let lane = PageLane::start("page-lane-turned", ONE_WORKER).unwrap();
        let (_first, _occupied) = occupy(&lane);
        let ran = Ran::default();
        let left = lane.run(file_of(2), noting(&ran, "left book"));

        assert!(lane.turn_to(file_of(3)));

        lane.run(file_of(3), noting(&ran, "opened book"))
            .await
            .unwrap();
        assert!(left.await.is_err());
        assert_eq!(*ran.lock().unwrap(), ["opened book"]);
    }

    #[tokio::test]
    async fn leaves_no_more_than_one_busy_worker_behind() {
        let lane = PageLane::start("page-lane-left-behind", ONE_WORKER).unwrap();
        let (first, first_ended) = occupy(&lane);
        assert!(lane.turn_to(file_of(2)));
        let (_second, _occupied) = occupy_with(&lane, file_of(2));

        assert!(!lane.turn_to(file_of(3)));

        drop(first);
        first_ended.await.unwrap();
        while !lane.turn_to(file_of(3)) {
            tokio::task::yield_now().await;
        }
        lane.run(file_of(3), || ()).await.unwrap();
    }

    #[tokio::test]
    async fn turning_to_the_book_a_worker_is_busy_with_leaves_it_at_work() {
        let lane = PageLane::start("page-lane-same-book", ONE_WORKER).unwrap();
        let (release, _occupied) = occupy(&lane);

        assert!(lane.turn_to(file_of(1)));

        let next = lane.run(file_of(1), || ());
        let mut next = std::pin::pin!(next);
        let waits = tokio::time::timeout(Duration::from_millis(50), &mut next).await;
        assert!(waits.is_err());
        drop(release);
        next.await.unwrap();
    }
}
