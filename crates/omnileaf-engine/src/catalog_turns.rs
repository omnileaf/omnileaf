use std::{future::pending, sync::Arc, time::Duration};

use omnileaf_formats::Storage;
use tokio::{
    sync::{Mutex, MutexGuard, OwnedMutexGuard, watch},
    time::sleep,
};

/// How long a scan may leave others waiting for the library while the app it reads from answers nothing.
const SILENCE_OTHERS_WAIT_FOR: Duration = Duration::from_secs(5);
const LOOK_AGAIN_AFTER: Duration = Duration::from_millis(250);

/// Lets one scan or removal at a time change the library, and tells the one whose turn it is whether others wait.
pub(crate) struct CatalogTurns {
    turn: Arc<Mutex<()>>,
    waiting: watch::Sender<usize>,
}

/// Counts as waiting for the library for as long as it lives.
pub(crate) struct WaitingForLibrary<'a>(&'a watch::Sender<usize>);

impl Default for CatalogTurns {
    fn default() -> Self {
        Self {
            turn: Arc::default(),
            waiting: watch::Sender::new(0),
        }
    }
}

impl CatalogTurns {
    pub(crate) async fn take(&self) -> MutexGuard<'_, ()> {
        let _waiting = self.waiting();
        self.turn.lock().await
    }

    pub(crate) async fn take_owned(&self) -> OwnedMutexGuard<()> {
        let _waiting = self.waiting();
        Arc::clone(&self.turn).lock_owned().await
    }

    pub(crate) fn try_take(&self) -> Option<MutexGuard<'_, ()>> {
        self.turn.try_lock().ok()
    }

    /// Lets everyone who waits go first, and makes no scan give way.
    pub(crate) async fn take_after_others(&self) -> MutexGuard<'_, ()> {
        let mut waiting = self.waiting.subscribe();
        let _ = waiting.wait_for(|waiting| *waiting == 0).await;
        self.turn.lock().await
    }

    pub(crate) fn waiting(&self) -> WaitingForLibrary<'_> {
        self.waiting
            .send_modify(|waiting| *waiting = waiting.saturating_add(1));
        WaitingForLibrary(&self.waiting)
    }

    /// Ends once others wait for the library and the app behind the storage has been silent for too long.
    pub(crate) async fn wanted_from_silent(&self, storage: &dyn Storage) {
        let mut waiting = self.waiting.subscribe();
        loop {
            if waiting.wait_for(|waiting| *waiting > 0).await.is_err() {
                return pending().await;
            }
            if storage.silent_for() >= Some(SILENCE_OTHERS_WAIT_FOR) {
                return;
            }
            sleep(LOOK_AGAIN_AFTER).await;
        }
    }
}

impl Drop for WaitingForLibrary<'_> {
    fn drop(&mut self) {
        self.0
            .send_modify(|waiting| *waiting = waiting.saturating_sub(1));
    }
}

#[cfg(test)]
mod tests {
    use std::{io, path::Path};

    use omnileaf_formats::{Details, Entry, StoredFile};
    use tokio::{task::yield_now, time::timeout};

    use super::*;

    const MOMENT: Duration = Duration::from_millis(50);

    /// The files of an app that answers nothing.
    #[derive(Debug)]
    struct SilentFiles;

    impl Storage for SilentFiles {
        fn entries(&self, _folder: &Path) -> io::Result<Vec<Entry>> {
            Err(io::ErrorKind::TimedOut.into())
        }

        fn details(&self, _path: &Path) -> io::Result<Details> {
            Err(io::ErrorKind::TimedOut.into())
        }

        fn open(&self, _file: &Path) -> io::Result<StoredFile> {
            Err(io::ErrorKind::TimedOut.into())
        }

        fn silent_for(&self) -> Option<Duration> {
            Some(SILENCE_OTHERS_WAIT_FOR)
        }
    }

    #[tokio::test]
    async fn a_repeat_goes_after_everyone_who_waits_even_those_who_came_later() {
        let turns = CatalogTurns::default();
        let order = std::sync::Mutex::new(Vec::new());
        let holding = turns.take().await;
        let asks = async |name| {
            let _turn = turns.take().await;
            order.lock().unwrap().push(name);
        };

        tokio::join!(
            asks("first"),
            async {
                let _turn = turns.take_after_others().await;
                order.lock().unwrap().push("repeat");
            },
            async {
                yield_now().await;
                asks("later").await;
            },
            async {
                timeout(MOMENT, std::future::pending::<()>())
                    .await
                    .unwrap_err();
                drop(holding);
            },
        );

        assert_eq!(*order.lock().unwrap(), ["first", "later", "repeat"]);
    }

    #[tokio::test]
    async fn a_repeat_that_waits_makes_no_silent_scan_give_way() {
        let turns = CatalogTurns::default();
        let _scanning = turns.take().await;

        tokio::select! {
            _turn = turns.take_after_others() => panic!("the scan holds the turn"),
            () = turns.wanted_from_silent(&SilentFiles) => panic!("the scan gave way"),
            () = sleep(MOMENT) => {}
        }
        let _waiting = turns.waiting();
        turns.wanted_from_silent(&SilentFiles).await;
    }
}
