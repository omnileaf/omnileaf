use std::{future::Future, sync::Arc, time::Duration};

use tokio::sync::{Mutex, OwnedMutexGuard};

/// Android persists a picked tree's access before the app has filed its folder, so access is released only while no pick sits between the two.
#[derive(Clone, Default)]
pub(crate) struct GrantGate {
    picker: Arc<Mutex<()>>,
    grants: Arc<Mutex<()>>,
}

pub(crate) struct Picking {
    _picker: OwnedMutexGuard<()>,
    _grants: OwnedMutexGuard<()>,
}

impl GrantGate {
    pub(crate) async fn pick(&self) -> Option<Picking> {
        let picker = Arc::clone(&self.picker).try_lock_owned().ok()?;
        let grants = Arc::clone(&self.grants).lock_owned().await;
        Some(Picking {
            _picker: picker,
            _grants: grants,
        })
    }

    pub(crate) fn after_picks<T>(
        &self,
        release: impl Future<Output = T> + Send + 'static,
    ) -> impl Future<Output = T> + Send + 'static {
        let grants = Arc::clone(&self.grants);
        async move {
            let _releasing = grants.lock_owned().await;
            release.await
        }
    }
}

/// Android can rebuild the activity while its folder picker is open, and the picker's answer then never comes, so a pick waits only so long and hands a late answer on.
pub(crate) async fn answer_within<T: Send + 'static>(
    bound: Duration,
    answer: impl Future<Output = T> + Send + 'static,
    late: impl FnOnce(T) + Send + 'static,
) -> Option<T> {
    let mut answer = Box::pin(answer);
    if let Ok(answered) = tokio::time::timeout(bound, &mut answer).await {
        return Some(answered);
    }
    tokio::spawn(async move { late(answer.await) });
    None
}

#[cfg(test)]
mod tests {
    use std::{
        future::pending,
        pin::pin,
        sync::atomic::{AtomicBool, Ordering},
        task::Poll,
    };

    use tokio::sync::oneshot;

    use super::*;

    const BOUND: Duration = Duration::from_mins(10);

    async fn is_waiting<T>(work: impl Future<Output = T>) -> bool {
        let mut work = pin!(work);
        std::future::poll_fn(|cx| Poll::Ready(work.as_mut().poll(cx).is_pending())).await
    }

    #[tokio::test]
    async fn refuses_a_second_pick_while_one_is_open() {
        let gate = GrantGate::default();
        let _open = gate.pick().await;

        assert!(gate.pick().await.is_none());
    }

    #[tokio::test]
    async fn answers_at_once_while_a_pick_is_open_and_releases_once_the_pick_ends() {
        let gate = GrantGate::default();
        let open = gate.pick().await;
        let released = Arc::new(AtomicBool::new(false));

        let release = tokio::spawn(gate.after_picks({
            let released = Arc::clone(&released);
            async move { released.store(true, Ordering::SeqCst) }
        }));
        tokio::task::yield_now().await;
        let released_while_open = released.load(Ordering::SeqCst);
        drop(open);
        release.await.unwrap();

        assert!(!released_while_open);
        assert!(released.load(Ordering::SeqCst));
    }

    #[tokio::test]
    async fn lets_a_pick_wait_out_a_release_rather_than_refusing_it() {
        let gate = GrantGate::default();
        let (started, has_started) = oneshot::channel();
        let (finish, finished) = oneshot::channel::<()>();
        let release = tokio::spawn(gate.after_picks(async move {
            started.send(()).unwrap();
            finished.await.unwrap();
        }));
        has_started.await.unwrap();

        let waits_while_releasing = is_waiting(gate.pick()).await;
        finish.send(()).unwrap();
        release.await.unwrap();

        assert!(waits_while_releasing);
        assert!(gate.pick().await.is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn frees_the_next_pick_when_the_picker_never_answers() {
        let gate = GrantGate::default();
        let open = gate.pick().await;

        let answered = answer_within(BOUND, pending::<()>(), |()| ()).await;
        drop(open);

        assert!(answered.is_none());
        assert!(gate.pick().await.is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn hands_on_an_answer_that_comes_after_the_bound() {
        let (answer, answered) = oneshot::channel::<&str>();
        let (late, gets_late) = oneshot::channel();

        let in_time = answer_within(BOUND, answered, move |answer| {
            late.send(answer.unwrap()).unwrap();
        })
        .await;
        answer.send("tree").unwrap();

        assert!(in_time.is_none());
        assert_eq!(gets_late.await.unwrap(), "tree");
    }
}
