//! One system picker at a time: Android hands an answer to the picker opened last, so of two open at once one would never hear its own.

use std::{future::poll_fn, pin::pin, task::Poll, time::Duration};

use tokio::sync::Mutex;

use crate::grant_gate::answer_within;

/// The one turn every picker the app opens takes, whichever part of the app asks.
#[cfg(target_os = "android")]
pub(crate) static PICKERS: Pickers = Pickers::new();

/// Whose turn it is to have a picker open.
pub(crate) struct Pickers {
    turn: Mutex<()>,
}

impl Pickers {
    pub(crate) const fn new() -> Self {
        Self {
            turn: Mutex::const_new(()),
        }
    }

    /// Opens a picker with `asking` once no other is open and answers as it does, giving up its turn as soon as something is `picked`; however long a picker stays open, it keeps its turn, since its answer still comes.
    pub(crate) async fn ask<Answer>(
        &self,
        asking: impl Future<Output = Answer>,
        picked: impl Future<Output = ()>,
    ) -> Answer {
        let turn = self.turn.lock().await;
        let mut asking = pin!(asking);
        let mut picked = pin!(picked);
        let heard = poll_fn(|context| match asking.as_mut().poll(context) {
            Poll::Ready(answer) => Poll::Ready(Some(answer)),
            Poll::Pending => picked.as_mut().poll(context).map(|()| None),
        })
        .await;
        drop(turn);
        match heard {
            Some(answer) => answer,
            None => asking.await,
        }
    }

    /// Opens a picker with `asking` once no other is open and answers as it does, or not at all once it has been open for `bound`; it keeps its turn until its answer comes even then, and `late` gets that answer.
    pub(crate) async fn ask_within<Answer: Send + 'static>(
        &'static self,
        bound: Duration,
        asking: impl Future<Output = Answer> + Send + 'static,
        late: impl FnOnce(Answer) + Send + 'static,
    ) -> Option<Answer> {
        let turn = self.turn.lock().await;
        let in_turn = async move {
            let answer = asking.await;
            drop(turn);
            answer
        };
        answer_within(bound, in_turn, late).await
    }
}

#[cfg(test)]
mod tests {
    use std::{
        future::{pending, ready},
        sync::atomic::{AtomicBool, Ordering},
    };

    use tokio::{sync::oneshot, time::timeout};

    use super::*;

    async fn is_waiting(work: impl Future) -> bool {
        let mut work = pin!(work);
        poll_fn(|context| Poll::Ready(work.as_mut().poll(context).is_pending())).await
    }

    #[tokio::test]
    async fn a_second_picker_waits_for_the_first_to_be_answered() {
        let pickers = Pickers::new();
        let (answer, answered) = oneshot::channel();
        let mut first = pin!(pickers.ask(answered, pending()));
        let first_is_open = is_waiting(first.as_mut()).await;

        let second_waits = is_waiting(pickers.ask(ready("second"), pending())).await;
        answer.send("first").unwrap();

        assert!(first_is_open);
        assert!(second_waits);
        assert_eq!(first.await, Ok("first"));
        assert_eq!(pickers.ask(ready("second"), pending()).await, "second");
    }

    #[tokio::test]
    async fn a_second_picker_opens_while_what_the_first_picked_is_still_copied() {
        let pickers = Pickers::new();
        let (answer, answered) = oneshot::channel();
        let (pick, picked) = oneshot::channel();
        let mut first = pin!(pickers.ask(answered, async { picked.await.unwrap() }));
        let waited_before = {
            is_waiting(first.as_mut()).await
                && is_waiting(pickers.ask(ready("second"), pending())).await
        };

        pick.send(()).unwrap();
        let still_copies = is_waiting(first.as_mut()).await;
        let second = pickers.ask(ready("second"), pending()).await;
        answer.send("first").unwrap();

        assert!(waited_before);
        assert!(still_copies);
        assert_eq!(second, "second");
        assert_eq!(first.await, Ok("first"));
    }

    #[tokio::test(start_paused = true)]
    async fn a_picker_left_open_for_an_hour_keeps_its_turn_and_each_gets_its_own_answer() {
        let pickers = Pickers::new();
        let (answer, answered) = oneshot::channel();
        let (second_answer, second_answered) = oneshot::channel();
        let mut first = pin!(pickers.ask(answered, pending()));
        let mut second = pin!(pickers.ask(second_answered, pending()));

        let an_hour = Duration::from_hours(1);
        let first_is_open = timeout(an_hour, first.as_mut()).await.is_err();
        let second_waits = timeout(an_hour, second.as_mut()).await.is_err();
        second_answer.send("second").unwrap();
        let still_waits = is_waiting(second.as_mut()).await;
        answer.send("first").unwrap();

        assert!(first_is_open);
        assert!(second_waits);
        assert!(still_waits);
        assert_eq!(first.await, Ok("first"));
        assert_eq!(second.await, Ok("second"));
    }

    const BOUND: Duration = Duration::from_mins(10);

    #[tokio::test(start_paused = true)]
    async fn a_bounded_picker_opens_only_in_its_turn_and_its_time_counts_from_then() {
        static PICKERS: Pickers = Pickers::new();
        static IS_OPEN: AtomicBool = AtomicBool::new(false);
        let (answer, answered) = oneshot::channel();
        let mut first = pin!(PICKERS.ask(answered, pending()));
        let first_is_open = is_waiting(first.as_mut()).await;
        let asking = async {
            IS_OPEN.store(true, Ordering::SeqCst);
            tokio::time::sleep(BOUND / 2).await;
            "second"
        };
        let mut second = pin!(PICKERS.ask_within(BOUND, asking, |_| ()));

        let second_waits = timeout(BOUND * 2, second.as_mut()).await.is_err();
        let opened_early = IS_OPEN.load(Ordering::SeqCst);
        answer.send("first").unwrap();

        assert!(first_is_open);
        assert!(second_waits);
        assert!(!opened_early);
        assert_eq!(first.await, Ok("first"));
        assert_eq!(second.await, Some("second"));
    }

    #[tokio::test(start_paused = true)]
    async fn a_picker_open_past_its_bound_keeps_its_turn_until_its_late_answer() {
        static PICKERS: Pickers = Pickers::new();
        let (answer, answered) = oneshot::channel();
        let (late, gets_late) = oneshot::channel();

        let in_time = PICKERS
            .ask_within(BOUND, answered, move |answer| late.send(answer).unwrap())
            .await;
        let mut next = pin!(PICKERS.ask(ready("next"), pending()));
        let next_waits = is_waiting(next.as_mut()).await;
        answer.send("tree").unwrap();

        assert_eq!(in_time, None);
        assert!(next_waits);
        assert_eq!(gets_late.await.unwrap(), Ok("tree"));
        assert_eq!(next.await, "next");
    }
}
