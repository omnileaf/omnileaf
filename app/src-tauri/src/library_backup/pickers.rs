//! One system picker at a time: Android hands an answer to the picker opened last, so of two open at once one would never hear its own.

use std::{future::poll_fn, pin::pin, task::Poll};

use tokio::sync::Mutex;

/// Whose turn it is to have a picker open.
pub(super) struct Pickers {
    turn: Mutex<()>,
}

impl Pickers {
    pub(super) const fn new() -> Self {
        Self {
            turn: Mutex::const_new(()),
        }
    }

    /// Opens a picker with `asking` once no other is open and answers as it does, giving up its turn as soon as something is `picked`; however long a picker stays open, it keeps its turn, since its answer still comes.
    pub(super) async fn ask<Answer>(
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
}

#[cfg(test)]
mod tests {
    use std::{
        future::{pending, ready},
        time::Duration,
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
}
