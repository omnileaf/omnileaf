use std::{
    collections::BTreeMap,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

use omnileaf_db::store::{LibraryUndo, RestoredChange, Store};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::sync::Mutex;

use crate::{LibraryError, ipc_brand::branded_number};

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
        let active = Arc::clone(&self.session);
        let restored = store
            .write_then(
                move |writer| {
                    if active.load(Ordering::Acquire) != session {
                        return Ok(RestoredChange::Unavailable);
                    }
                    writer.restore(&undo)
                },
                move |restored| match restored {
                    RestoredChange::Restored => {
                        recent.changes.insert(id, None);
                    }
                    RestoredChange::NameTaken => {}
                    RestoredChange::Unavailable => {
                        recent.changes.remove(&id);
                    }
                },
            )
            .await?;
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
