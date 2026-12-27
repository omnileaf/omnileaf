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
