//! One system picker at a time: Android hands an answer to the picker opened last, so of two open at once one would never hear its own.

use std::{future::poll_fn, pin::pin, task::Poll, time::Duration};

use tokio::{sync::Mutex, time::timeout};

/// Long enough for anyone browsing a picker; after it, one whose answer was lost with a rebuilt activity no longer keeps the next from opening.
const PICKER_BOUND: Duration = Duration::from_mins(10);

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

    /// Opens a picker with `asking` once no other is open and answers as it does, giving up its turn as soon as something is `picked`, or nothing when the picker never answers.
    pub(super) async fn ask<Answer>(
        &self,
        asking: impl Future<Output = Answer>,
        picked: impl Future<Output = ()>,
    ) -> Option<Answer> {
        let turn = self.turn.lock().await;
        let mut asking = pin!(asking);
        let mut picked = pin!(picked);
        let heard = timeout(
            PICKER_BOUND,
            poll_fn(|context| match asking.as_mut().poll(context) {
                Poll::Ready(answer) => Poll::Ready(Some(answer)),
                Poll::Pending => picked.as_mut().poll(context).map(|()| None),
            }),
        )
        .await;
        drop(turn);
        match heard {
            Ok(Some(answer)) => Some(answer),
            Ok(None) => Some(asking.await),
            Err(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::future::{pending, ready};

    use tokio::sync::oneshot;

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
        assert_eq!(first.await, Some(Ok("first")));
        assert_eq!(
            pickers.ask(ready("second"), pending()).await,
            Some("second")
        );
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
        assert_eq!(second, Some("second"));
        assert_eq!(first.await, Some(Ok("first")));
    }

    #[tokio::test(start_paused = true)]
    async fn a_picker_whose_answer_never_comes_gives_up_its_turn() {
        let pickers = Pickers::new();

        let lost = timeout(2 * PICKER_BOUND, pickers.ask(pending::<()>(), pending())).await;

        assert_eq!(lost, Ok(None));
        assert_eq!(pickers.ask(ready("next"), pending()).await, Some("next"));
    }
}
