use std::collections::BTreeMap;

use omnileaf_db::store::{LibraryUndo, RestoredChange, Store};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::sync::Mutex;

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
pub(crate) struct RecentUndo(Mutex<RecentChanges>);

#[derive(Default)]
struct RecentChanges {
    last: u32,
    changes: BTreeMap<LibraryUndoId, Option<LibraryUndo>>,
}

impl RecentUndo {
    pub(crate) async fn keep(&self, change: LibraryUndo) -> LibraryUndoId {
        let mut recent = self.0.lock().await;
        recent.last = recent.last.wrapping_add(1);
        let id = LibraryUndoId(recent.last);
        if recent.changes.len() >= RECENT_UNDO_LIMIT {
            recent.changes.pop_first();
        }
        recent.changes.insert(id, Some(change));
        id
    }

    pub(crate) async fn restore(
        &self,
        store: &Store,
        reading: &ReadingProgress,
        id: LibraryUndoId,
    ) -> Result<LibraryUndoOutcome, LibraryError> {
        let mut recent = self.0.lock().await;
        let Some(change) = recent.changes.get_mut(&id) else {
            return Ok(LibraryUndoOutcome::Unavailable);
        };
        let Some(undo) = change.clone() else {
            return Ok(LibraryUndoOutcome::Restored);
        };
        if undo.is_read_mark() {
            reading.save_now().await?;
        }
        let restored = store.write(move |writer| writer.restore(&undo)).await?;
        Ok(match restored {
            RestoredChange::Restored => {
                *change = None;
                LibraryUndoOutcome::Restored
            }
            RestoredChange::NameTaken => LibraryUndoOutcome::NameTaken,
            RestoredChange::Unavailable => {
                recent.changes.remove(&id);
                LibraryUndoOutcome::Unavailable
            }
        })
    }

    pub(crate) async fn dismiss(&self, id: LibraryUndoId) {
        self.0.lock().await.changes.remove(&id);
    }
}
