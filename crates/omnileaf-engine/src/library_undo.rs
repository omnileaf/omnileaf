use std::{
    collections::BTreeMap,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

use omnileaf_db::{
    Error,
    store::{LibraryUndo, RestoredChange, Store, Writer},
};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::sync::{Mutex, OwnedMutexGuard};

use crate::{LibraryError, ipc_brand::branded_number, reading_progress::ReadingProgress};

const RECENT_UNDO_LIMIT: usize = 32;

#[derive(Clone, Copy, Ord, PartialOrd, Eq, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct LibraryUndoId(u32);

impl Type for LibraryUndoId {
    fn definition(types: &mut Types) -> DataType {
        branded_number("LibraryUndoId", types)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LibraryUndoOutcome {
    Restored,
    NameTaken,
    Unavailable,
}

#[derive(Default)]
pub(crate) struct RecentUndo {
    session: Arc<AtomicU64>,
    recent: Arc<Mutex<RecentChanges>>,
}

#[derive(Default)]
struct RecentChanges {
    session: u64,
    last: u32,
    changes: BTreeMap<LibraryUndoId, Option<LibraryUndo>>,
}

impl RecentChanges {
    fn retain_session(&mut self, session: u64) {
        if self.session != session {
            self.session = session;
            self.changes.clear();
        }
    }
}

impl RecentUndo {
    pub(crate) fn session(&self) -> u64 {
        self.session.load(Ordering::Acquire)
    }

    pub(crate) fn end_session(&self) {
        self.session.fetch_add(1, Ordering::AcqRel);
    }

    pub(crate) async fn keep(&self, change: LibraryUndo, session: u64) -> LibraryUndoId {
        let mut recent = self.recent.lock().await;
        let active = self.session();
        recent.retain_session(active);
        recent.last = recent.last.wrapping_add(1);
        let id = LibraryUndoId(recent.last);
        if session == active {
            if recent.changes.len() >= RECENT_UNDO_LIMIT {
                recent.changes.pop_first();
            }
            recent.changes.insert(id, Some(change));
        }
        id
    }

    pub(crate) async fn restore(
        &self,
        store: &Store,
        reading: &ReadingProgress,
        id: LibraryUndoId,
    ) -> Result<LibraryUndoOutcome, LibraryError> {
        let mut recent = Arc::clone(&self.recent).lock_owned().await;
        let session = self.session();
        recent.retain_session(session);
        let Some(change) = recent.changes.get(&id) else {
            return Ok(LibraryUndoOutcome::Unavailable);
        };
        let Some(undo) = change.clone() else {
            return Ok(LibraryUndoOutcome::Restored);
        };
        let affects_reading = undo.affects_reading();
        let write = UndoWrite {
            id,
            undo,
            recent,
            active: Arc::clone(&self.session),
            session,
        };
        let restored = if affects_reading {
            reading.restore_undo(write).await?
        } else {
            write.run(store, |_| Ok(())).await?.1
        };
        Ok(match restored {
            RestoredChange::Restored => LibraryUndoOutcome::Restored,
            RestoredChange::NameTaken => LibraryUndoOutcome::NameTaken,
            RestoredChange::Unavailable => LibraryUndoOutcome::Unavailable,
        })
    }

    pub(crate) async fn dismiss(&self, id: LibraryUndoId) {
        self.recent.lock().await.changes.remove(&id);
    }
}

/// Owns the receipt through the queued transaction so losing the caller cannot lose its result.
pub(crate) struct UndoWrite {
    id: LibraryUndoId,
    undo: LibraryUndo,
    recent: OwnedMutexGuard<RecentChanges>,
    active: Arc<AtomicU64>,
    session: u64,
}

impl UndoWrite {
    pub(crate) async fn run<T: Send + 'static>(
        self,
        store: &Store,
        before: impl FnOnce(&mut Writer<'_>) -> Result<T, Error> + Send + 'static,
    ) -> Result<(Option<T>, RestoredChange), Error> {
        let Self {
            id,
            undo,
            mut recent,
            active,
            session,
        } = self;
        store
            .write_then(
                move |writer| {
                    if active.load(Ordering::Acquire) != session
                        || !writer.is_in_undo_profile(&undo)
                    {
                        return Ok((None, RestoredChange::Unavailable));
                    }
                    let saved = before(writer)?;
                    Ok((Some(saved), writer.restore(&undo)?))
                },
                move |(_, restored)| match restored {
                    RestoredChange::Restored => {
                        recent.changes.insert(id, None);
                    }
                    RestoredChange::NameTaken => {}
                    RestoredChange::Unavailable => {
                        recent.changes.remove(&id);
                    }
                },
            )
            .await
    }
}
