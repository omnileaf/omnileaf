use std::{
    collections::BTreeMap,
    sync::{Mutex, MutexGuard, PoisonError},
};

use omnileaf_db::catalog::{MovesSoFar, SeriesMoves};

use crate::FolderId;

/// Where the books of each series went in scans that stopped before their end, for the next scan of the same folder to go on from, since what was set on a series goes along only once all its books left it.
#[derive(Default)]
pub(crate) struct UnfinishedMoves(Mutex<BTreeMap<FolderId, MovesSoFar>>);

impl UnfinishedMoves {
    pub(crate) fn take(&self, id: FolderId) -> MovesSoFar {
        self.folders().remove(&id).unwrap_or_default()
    }

    pub(crate) fn keep(&self, id: FolderId, moves: MovesSoFar) {
        self.folders().insert(id, moves);
    }

    pub(crate) fn forget(&self, id: FolderId) {
        drop(self.take(id));
    }

    /// Leaves the series a scan came to out of what other folders' scans noted, as they may hold other books since.
    pub(crate) fn leave_to(&self, scanned: &SeriesMoves) {
        for moves in self.folders().values() {
            moves.leave_to(scanned);
        }
    }

    fn folders(&self) -> MutexGuard<'_, BTreeMap<FolderId, MovesSoFar>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
