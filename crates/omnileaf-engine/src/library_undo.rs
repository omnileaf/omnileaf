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
use omnileaf_sync_proto::{BookId, ProfileId};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::sync::{Mutex, OwnedMutexGuard};

use crate::{
    DetailEditId, DetailSubmission, LibraryError, SeriesId, cover_choice::DrawnCover,
    ipc_brand::branded_number, reading_progress::ReadingProgress,
};

const RECENT_UNDO_LIMIT: usize = 32;
const DETAIL_EDIT_LIMIT: usize = 32;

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
    last_editor: u32,
    editors: BTreeMap<DetailEditId, DetailEditor>,
}

struct DetailEditor {
    series: SeriesId,
    profile: ProfileId,
    saved: Option<SavedDetails>,
}

struct SavedDetails {
    request: DetailSubmission,
    receipt: Option<LibraryUndoId>,
}

enum DetailSave {
    Replay(Option<LibraryUndoId>),
    Written(Option<LibraryUndo>),
}

impl RecentChanges {
    fn retain_session(&mut self, session: u64) {
        if self.session != session {
            self.session = session;
            self.changes.clear();
            self.editors.clear();
        }
    }

    fn next_undo_id(&mut self) -> LibraryUndoId {
        self.last = self.last.wrapping_add(1);
        LibraryUndoId(self.last)
    }

    fn keep_undo(&mut self, id: LibraryUndoId, change: LibraryUndo) {
        if self.changes.len() >= RECENT_UNDO_LIMIT {
            self.changes.pop_first();
        }
        self.changes.insert(id, Some(change));
    }

    fn begin_edit(
        &mut self,
        series: SeriesId,
        profile: ProfileId,
    ) -> Result<DetailEditId, LibraryError> {
        self.last_editor = self
            .last_editor
            .checked_add(1)
            .ok_or(LibraryError::DetailSubmissionUnavailable)?;
        let editor = DetailEditId(self.last_editor);
        if self.editors.len() >= DETAIL_EDIT_LIMIT {
            self.editors.pop_first();
        }
        self.editors.insert(
            editor,
            DetailEditor {
                series,
                profile,
                saved: None,
            },
        );
        Ok(editor)
    }
}

impl RecentUndo {
    pub(crate) fn session(&self) -> u64 {
        self.session.load(Ordering::Acquire)
    }

    pub(crate) fn end_session(&self) {
        self.session.fetch_add(1, Ordering::AcqRel);
    }

    pub(crate) fn end_session_on_commit(&self) -> impl FnOnce() + Send + 'static {
        let session = Arc::clone(&self.session);
        move || {
            session.fetch_add(1, Ordering::AcqRel);
        }
    }

    pub(crate) async fn save_bookmark_change<T: Send + 'static>(
        &self,
        store: &Store,
        bookmarks: OwnedMutexGuard<()>,
        write: impl FnOnce(&mut Writer<'_>) -> Result<(T, LibraryUndo), Error> + Send + 'static,
    ) -> Result<(T, Option<LibraryUndoId>), LibraryError> {
        let session = self.session();
        let mut recent = Arc::clone(&self.recent).lock_owned().await;
        recent.retain_session(session);
        let receipt = recent.next_undo_id();
        let active = Arc::clone(&self.session);
        let (value, undo) = store
            .write_then(write, move |(_, undo)| {
                let _catalog = bookmarks;
                if active.load(Ordering::Acquire) == session && !undo.is_empty() {
                    recent.keep_undo(receipt, undo.clone());
                }
            })
            .await?;
        Ok((value, (!undo.is_empty()).then_some(receipt)))
    }

    pub(crate) async fn keep(&self, change: LibraryUndo, session: u64) -> LibraryUndoId {
        let mut recent = self.recent.lock().await;
        let active = self.session();
        recent.retain_session(active);
        let id = recent.next_undo_id();
        if session == active {
            recent.keep_undo(id, change);
        }
        id
    }

    pub(crate) async fn begin_detail_edit(
        &self,
        store: &Store,
        series: SeriesId,
    ) -> Result<DetailEditId, LibraryError> {
        let session = self.session();
        let mut recent = self.recent.lock().await;
        let profile = store.write(|writer| Ok(writer.undo_profile())).await?;
        if self.session() != session {
            return Err(LibraryError::DetailSubmissionUnavailable);
        }
        recent.retain_session(session);
        recent.begin_edit(series, profile)
    }

    /// Whether a submission is the one its editor saved last, sent again.
    pub(crate) async fn has_saved(&self, request: &DetailSubmission) -> bool {
        let mut recent = self.recent.lock().await;
        recent.retain_session(self.session());
        recent
            .editors
            .get(&request.editor)
            .and_then(|editor| editor.saved.as_ref())
            .is_some_and(|saved| saved.request == *request)
    }

    pub(crate) async fn save_details(
        &self,
        store: &Store,
        series: SeriesId,
        (request, cover): (DetailSubmission, Option<DrawnCover>),
    ) -> Result<Option<LibraryUndoId>, LibraryError> {
        let session = self.session();
        let mut recent = Arc::clone(&self.recent).lock_owned().await;
        if self.session() != session || request.revision == 0 {
            return Err(LibraryError::DetailSubmissionUnavailable);
        }
        recent.retain_session(session);
        let editor = recent
            .editors
            .get(&request.editor)
            .filter(|editor| editor.series == series)
            .ok_or(LibraryError::DetailSubmissionUnavailable)?;
        let replay = match &editor.saved {
            Some(saved) if saved.request == request => Some(saved.receipt),
            Some(saved) if request.revision <= saved.request.revision => {
                return Err(LibraryError::DetailSubmissionUnavailable);
            }
            _ => None,
        };
        let profile = editor.profile;
        let receipt = recent.next_undo_id();
        let active = Arc::clone(&self.session);
        let edits = request.edits.clone();
        let fields: Vec<_> = request
            .fields
            .iter()
            .map(|field| field.key(series))
            .collect();

        let saved = store
            .write_then(
                move |writer| {
                    if active.load(Ordering::Acquire) != session || writer.undo_profile() != profile
                    {
                        return Ok(Err(LibraryError::DetailSubmissionUnavailable));
                    }
                    if let Some(replay) = replay {
                        return Ok(Ok(DetailSave::Replay(replay)));
                    }
                    let change = match &cover {
                        Some(cover) => match cover.current(writer, series)? {
                            Some(change) => Some(change),
                            None => return Ok(Err(LibraryError::CoverPageGone)),
                        },
                        None => None,
                    };
                    let written =
                        writer.edit_series_undoable(series.0, edits.stored(), &fields, change)?;
                    Ok(
                        written.map_or(Err(LibraryError::SeriesNotFound { id: series }), |undo| {
                            Ok(DetailSave::Written((!undo.is_empty()).then_some(undo)))
                        }),
                    )
                },
                move |saved| {
                    if let Ok(DetailSave::Written(undo)) = saved {
                        if let Some(undo) = undo {
                            recent.keep_undo(receipt, undo.clone());
                        }
                        if let Some(editor) = recent.editors.get_mut(&request.editor) {
                            editor.saved = Some(SavedDetails {
                                request,
                                receipt: undo.as_ref().map(|_| receipt),
                            });
                        }
                    }
                },
            )
            .await??;
        Ok(match saved {
            DetailSave::Replay(receipt) => receipt,
            DetailSave::Written(undo) => undo.map(|_| receipt),
        })
    }

    pub(crate) async fn undo_bookmark_addition(
        &self,
        store: &Store,
        id: LibraryUndoId,
        bookmarks: OwnedMutexGuard<()>,
    ) -> Result<Vec<(BookId, u32)>, LibraryError> {
        let mut recent = Arc::clone(&self.recent).lock_owned().await;
        let session = self.session();
        recent.retain_session(session);
        let Some(Some(undo)) = recent.changes.get(&id) else {
            return Ok(Vec::new());
        };
        if !undo.is_bookmark_addition() {
            return Ok(Vec::new());
        }
        let undo = undo.clone();
        let active = Arc::clone(&self.session);
        Ok(store
            .write_then(
                move |writer| {
                    if active.load(Ordering::Acquire) != session {
                        return Ok(Vec::new());
                    }
                    writer.undo_bookmark_addition(&undo)
                },
                move |_| {
                    let _bookmarks = bookmarks;
                    recent.changes.remove(&id);
                },
            )
            .await?)
    }

    pub(crate) async fn restore(
        &self,
        store: &Store,
        reading: &ReadingProgress,
        (id, bookmarks): (LibraryUndoId, OwnedMutexGuard<()>),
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
            bookmarks,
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
    bookmarks: OwnedMutexGuard<()>,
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
            bookmarks,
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
                move |(_, restored)| {
                    let _catalog = bookmarks;
                    match restored {
                        RestoredChange::Restored => {
                            recent.changes.insert(id, None);
                        }
                        RestoredChange::NameTaken => {}
                        RestoredChange::Unavailable => {
                            recent.changes.remove(&id);
                        }
                    }
                },
            )
            .await
    }
}

#[cfg(test)]
mod bookmark_tests {
    use std::{
        future::{Future, poll_fn},
        sync::mpsc,
        task::Poll,
    };

    use omnileaf_testkit::ScratchFolder;
    use tokio::sync::oneshot;

    use crate::{
        BackupMaking, BookId, ClearedBookmarks, Library, LibraryBackup, LibraryUndoOutcome,
        SystemClock,
    };

    async fn library_in(folder: &ScratchFolder) -> (Library, BookId) {
        let library = Library::open(folder.path().to_path_buf(), SystemClock)
            .await
            .unwrap();
        let book = BookId::try_from("0190a3e4-0000-8000-8000-000000000001".to_owned()).unwrap();
        (library, book)
    }

    async fn restore_what_the_library_holds(library: &Library) {
        let making = BackupMaking {
            app_version: "0.1.0".into(),
            device: "Sample Phone".into(),
            made_at_ms: 1_790_000_000_000,
            utc_offset_minutes: 0,
            tells_counts: true,
        };
        let backup = library.export_backup(making, Vec::new()).await.unwrap().out;
        library
            .restore_backup(LibraryBackup::parse(&backup).unwrap())
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn an_addition_saved_before_a_restore_undoes_nothing_after_it() {
        let folder = ScratchFolder::new("bookmark-addition-before-restore");
        let (library, book) = library_in(&folder).await;
        let (_, receipt) = library
            .add_bookmarks_undoable(vec![ClearedBookmarks {
                book,
                pages: vec![3],
            }])
            .await
            .unwrap();
        let session = library.recent_undo.session();

        restore_what_the_library_holds(&library).await;

        assert_ne!(library.recent_undo.session(), session);
        assert!(
            library
                .undo_bookmark_addition(receipt.unwrap())
                .await
                .unwrap()
                .is_empty()
        );
        assert_eq!(library.bookmarked_pages(book).await.unwrap(), [3]);
    }

    #[tokio::test]
    async fn a_removal_saved_before_a_restore_undoes_nothing_after_it() {
        let folder = ScratchFolder::new("bookmark-removal-before-restore");
        let (library, book) = library_in(&folder).await;
        library
            .set_bookmark_note(book, 3, "Removed".to_owned())
            .await
            .unwrap();
        let (_, receipt) = library
            .remove_bookmarks_undoable(book, vec![3])
            .await
            .unwrap();
        let session = library.recent_undo.session();

        restore_what_the_library_holds(&library).await;

        assert_ne!(library.recent_undo.session(), session);
        assert_eq!(
            library.undo_library_change(receipt.unwrap()).await.unwrap(),
            LibraryUndoOutcome::Unavailable
        );
        assert!(library.bookmarked_pages(book).await.unwrap().is_empty());
        assert!(library.bookmark_note(book, 3).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn retains_removal_receipts_if_the_caller_drops_the_queued_reply() {
        let folder = ScratchFolder::new("cancelled-bookmark-removal");
        let (library, book) = library_in(&folder).await;

        for bulk in [false, true] {
            library
                .set_bookmark_note(book, 3, "Kept".to_owned())
                .await
                .unwrap();
            let (entered, waiting) = oneshot::channel();
            let (release, held) = mpsc::channel();
            let blocker = tokio::spawn(library.store.database().write(move |_| {
                entered.send(()).unwrap();
                held.recv().unwrap();
                Ok(())
            }));
            waiting.await.unwrap();

            let mut removal = Box::pin(async {
                if bulk {
                    library.clear_bookmarks_undoable(vec![book]).await.map(drop)
                } else {
                    library
                        .remove_bookmarks_undoable(book, vec![3])
                        .await
                        .map(drop)
                }
            });
            assert!(
                poll_fn(|cx| Poll::Ready(removal.as_mut().poll(cx)))
                    .await
                    .is_pending()
            );
            drop(removal);
            release.send(()).unwrap();
            blocker.await.unwrap().unwrap();
            library.store.database().write(|_| Ok(())).await.unwrap();

            let receipt = {
                let recent = library.recent_undo.recent.lock().await;
                let (id, change) = recent.changes.last_key_value().unwrap();
                assert!(change.is_some());
                *id
            };
            assert!(library.bookmark_note(book, 3).await.unwrap().is_none());
            assert_eq!(
                library.undo_library_change(receipt).await.unwrap(),
                LibraryUndoOutcome::Restored
            );
            assert_eq!(
                library
                    .bookmark_note(book, 3)
                    .await
                    .unwrap()
                    .unwrap()
                    .as_str(),
                "Kept"
            );
        }
    }
}
