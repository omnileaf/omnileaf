use std::{
    io,
    num::NonZeroUsize,
    panic::{self, AssertUnwindSafe},
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
    thread::{self, JoinHandle},
};

use tokio::sync::oneshot;

pub(crate) type Job = Box<dyn FnOnce() + Send>;

pub(crate) trait JobQueue: Default + Send + 'static {
    fn next(&mut self) -> Option<Job>;
}

pub(crate) struct Lane<Q: JobQueue> {
    name: String,
    crew: NonZeroUsize,
    shared: Arc<Shared<Q>>,
    workers: Mutex<Vec<JoinHandle<()>>>,
}

struct Shared<Q> {
    state: Mutex<State<Q>>,
    job_added: Condvar,
}

struct State<Q> {
    queue: Q,
    is_closing: bool,
    /// Counts how often the workers were relieved, so each knows whether it still belongs here.
    shift: u32,
    relieved_at_work: usize,
}

/// The lane stopped before the job ran, because the app is closing.
#[derive(Debug, thiserror::Error)]
#[error("run a job on a lane that has stopped")]
pub struct LaneStopped;

impl<Q: JobQueue> Lane<Q> {
    pub(crate) fn start(name: &str, workers: NonZeroUsize) -> io::Result<Self> {
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                queue: Q::default(),
                is_closing: false,
                shift: 0,
                relieved_at_work: 0,
            }),
            job_added: Condvar::new(),
        });
        let lane = Self {
            name: name.to_owned(),
            crew: workers,
            shared,
            workers: Mutex::default(),
        };
        let crew = lane.start_crew(0)?;
        *lane.workers() = crew;
        Ok(lane)
    }

    fn start_crew(&self, shift: u32) -> io::Result<Vec<JoinHandle<()>>> {
        (0..self.crew.get())
            .map(|_| {
                let shared = Arc::clone(&self.shared);
                thread::Builder::new()
                    .name(self.name.clone())
                    .spawn(move || shared.work(shift))
            })
            .collect()
    }

    /// Has fresh workers take what is queued, those at work ending with the job in hand, unless some relieved before are still at theirs.
    pub(crate) fn relieve(&self, note: impl FnOnce(&mut Q)) -> bool {
        let mut workers = self.workers();
        let mut state = self.shared.state();
        if state.relieved_at_work > 0 {
            return false;
        }
        let shift = state.shift.wrapping_add(1);
        let fresh = match self.start_crew(shift) {
            Ok(fresh) => fresh,
            Err(error) => {
                tracing::warn!(%error, "leave a busy lane to the worker it has");
                return false;
            }
        };
        state.shift = shift;
        state.relieved_at_work = self.crew.get();
        note(&mut state.queue);
        drop(state);
        self.shared.job_added.notify_all();
        workers.retain(|worker| !worker.is_finished());
        workers.extend(fresh);
        true
    }

    fn workers(&self) -> MutexGuard<'_, Vec<JoinHandle<()>>> {
        self.workers.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Changes what is queued, waking the workers to take it.
    pub(crate) fn queue<R>(&self, change: impl FnOnce(&mut Q) -> R) -> R {
        let changed = change(&mut self.shared.state().queue);
        self.shared.job_added.notify_all();
        changed
    }
}

impl<Q: JobQueue> Drop for Lane<Q> {
    /// Lets each worker finish the job in hand and drops the rest unrun, so their callers hear the lane stopped.
    fn drop(&mut self) {
        self.shared.state().is_closing = true;
        self.shared.job_added.notify_all();
        for worker in std::mem::take(&mut *self.workers()) {
            if worker.join().is_err() {
                tracing::error!("a lane worker stopped by panicking");
            }
        }
    }
}

impl<Q: JobQueue> Shared<Q> {
    fn state(&self) -> MutexGuard<'_, State<Q>> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn next_job(&self, shift: u32) -> Option<Job> {
        let mut state = self.state();
        loop {
            if state.shift != shift {
                state.relieved_at_work = state.relieved_at_work.saturating_sub(1);
                return None;
            }
            if state.is_closing {
                return None;
            }
            if let Some(job) = state.queue.next() {
                return Some(job);
            }
            state = self
                .job_added
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    fn work(&self, shift: u32) {
        while let Some(job) = self.next_job(shift) {
            if panic::catch_unwind(AssertUnwindSafe(job)).is_err() {
                tracing::error!("a job on a lane panicked");
            }
        }
    }
}

/// A job that hands its result to the returned future, and never runs once nobody waits for it.
pub(crate) fn answered<T, F>(
    job: F,
) -> (
    Job,
    impl Future<Output = Result<T, LaneStopped>> + use<T, F>,
)
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    let (sender, receiver) = oneshot::channel::<T>();
    let job: Job = Box::new(move || {
        if sender.is_closed() {
            return;
        }
        if sender.send(job()).is_err() {
            tracing::trace!("the caller stopped waiting while its job ran");
        }
    });
    (job, async move { receiver.await.map_err(|_| LaneStopped) })
}
