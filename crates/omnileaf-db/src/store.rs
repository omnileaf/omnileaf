mod bookmark_notes;
mod erased_reading;
mod key;
mod local;
pub mod portable_backup;
pub(crate) mod projector;
mod read_inheritance;
mod reading_state;
mod register;
mod series_carry;
pub(crate) mod series_cover;
mod series_edit;
mod session;
mod tag_versions;
mod writer;

use std::{collections::BTreeSet, path::PathBuf, sync::Arc};

pub use bookmark_notes::{BookmarkNote, bookmark_note, bookmark_notes};
pub(crate) use erased_reading::erase_reading;
pub use key::{BookmarkKey, Key, LabelKey, LatestKey, MaximumKey, RemovalKey, SeriesEditKey};
pub(crate) use local::current_profile;
use omnileaf_sync_proto::{BookId, ProfileId};
pub use reading_state::{ReadingState, reading_state};
use rusqlite::{Connection, Transaction};
use series_carry::{copies_with_books, series_still_lacking};
pub use series_cover::{
    CoverOrigin, CoverPicture, SeriesCoverChange, cover_picture, keeps_cover_picture,
};
pub use series_edit::{EditedPerson, SeriesEdits, series_edits};
pub use session::{Continuity, SessionPlace};
pub(crate) use tag_versions::{metadata_tag_version, personal_tag_version};
use tokio::sync::{broadcast, watch};
pub use writer::{CategoryRename, LibraryUndo, RemovedFromLibrary, RestoredChange, Writer};

pub(crate) fn reproject_series_edits(connection: &rusqlite::Connection) -> Result<(), Error> {
    projector::reproject_series_edits(connection)
}

use crate::{
    Database, Error, Language,
    catalog::{
        MovesSoFar, RescanBatch, SeriesMoves, hand_overs_before_recording, has_a_file,
        has_all_remembered, record_rescanned_books, remember_earlier_series,
        remove_books_without_files,
    },
    title_key::{Resorted, sort_titles_for},
};

const CHANGE_BACKLOG: usize = 64;
const SERIES_FILLED_IN_AT_ONCE: usize = 100;

pub trait Clock: Send + Sync + 'static {
    /// The wall clock can jump backwards, which the stamps never do.
    fn now_unix_ms(&self) -> u64;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Changed {
    Registers {
        keys: BTreeSet<Key>,
        recounted: bool,
    },
    TitleOrder,
    /// Every projection was rebuilt from registers a restore replaced, so a listener treats everything as changed.
    Replaced,
}

impl Changed {
    fn is_empty(&self) -> bool {
        match self {
            Self::Registers { keys, .. } => keys.is_empty(),
            Self::TitleOrder | Self::Replaced => false,
        }
    }
}

pub struct Store {
    database: Database,
    clock: Arc<dyn Clock>,
    subscribers: broadcast::Sender<Changed>,
    profiles: watch::Sender<()>,
}

impl Store {
    #[must_use]
    pub fn new(database: Database, clock: impl Clock) -> Self {
        Self {
            database,
            clock: Arc::new(clock),
            subscribers: broadcast::Sender::new(CHANGE_BACKLOG),
            profiles: watch::Sender::new(()),
        }
    }

    #[must_use]
    pub const fn database(&self) -> &Database {
        &self.database
    }

    #[must_use]
    pub fn clock(&self) -> &dyn Clock {
        self.clock.as_ref()
    }

    /// A tokio broadcast receiver that falls too far behind loses the oldest changes and is told how many it missed.
    #[must_use]
    pub fn subscribe(&self) -> broadcast::Receiver<Changed> {
        self.subscribers.subscribe()
    }

    #[must_use]
    pub fn subscribe_to_profile_changes(&self) -> watch::Receiver<()> {
        self.profiles.subscribe()
    }

    pub fn write<T, F>(&self, job: F) -> impl Future<Output = Result<T, Error>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&mut Writer<'_>) -> Result<T, Error> + Send + 'static,
    {
        self.write_then(job, |_| {})
    }

    pub fn write_then<T, F, C>(
        &self,
        job: F,
        committed: C,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F, C>
    where
        T: Send + 'static,
        F: FnOnce(&mut Writer<'_>) -> Result<T, Error> + Send + 'static,
        C: FnOnce(&T) + Send + 'static,
    {
        let clock = Arc::clone(&self.clock);
        let subscribers = self.subscribers.clone();
        let written = self.database.write_then(
            move |transaction| with_writer(transaction, clock.as_ref(), job),
            move |(value, changed)| {
                committed(value);
                announce(&subscribers, changed);
            },
        );
        async move { Ok(written.await?.0) }
    }

    /// Runs a job that files books in series, and has them take along what was set on the series they leave, before anyone can see them without it.
    pub fn file_books<T, F>(
        &self,
        so_far: &MovesSoFar,
        job: F,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<(T, SeriesMoves), Error> + Send + 'static,
    {
        let clock = Arc::clone(&self.clock);
        let subscribers = self.subscribers.clone();
        let (so_far, noting) = (so_far.clone(), so_far.clone());
        let filed = self.database.write_deferring_volume_counts_then(
            move |transaction| {
                let (value, moved) = job(transaction)?;
                let changed = follow_books(transaction, clock.as_ref(), (&so_far, &moved), &[])?;
                Ok((value, changed, moved))
            },
            move |(_, changed, moved)| {
                noting.add(moved);
                announce_any(&subscribers, changed.as_ref());
            },
        );
        async move { Ok(filed.await?.0) }
    }

    /// Records a batch, and hands what was read of a replaced book over to its new one when the catalog shows here that the old one was not moved and the new one was never held before the rescan.
    pub async fn record_rescan_batch(
        &self,
        mut batch: RescanBatch,
        observed: Arc<BTreeSet<PathBuf>>,
    ) -> Result<(), Error> {
        let so_far = batch.moves.clone();
        if batch.replaced.is_empty() && batch.displaced.is_empty() {
            return self
                .file_books(&so_far, move |transaction| {
                    Ok(((), record_rescanned_books(transaction, &batch, &observed)?))
                })
                .await;
        }

        let clock = Arc::clone(&self.clock);
        let subscribers = self.subscribers.clone();
        let noting = so_far.clone();
        self.database
            .write_deferring_volume_counts_then(
                move |transaction| {
                    batch.leave_out_books_read_since(transaction)?;
                    let hand_overs =
                        hand_overs_before_recording(transaction, &batch.replaced, &batch.unread)?;
                    let moved = record_rescanned_books(transaction, &batch, &observed)?;
                    let mut left = Vec::new();
                    for file in hand_overs {
                        if !has_a_file(transaction, file.previous)? {
                            left.push((file.previous, file.book));
                        }
                    }
                    let changed =
                        follow_books(transaction, clock.as_ref(), (&so_far, &moved), &left)?;
                    let mut previous = std::mem::take(&mut batch.displaced);
                    previous.extend(batch.replaced.iter().map(|file| file.previous));
                    remove_books_without_files(transaction, &previous)?;
                    Ok((changed, moved))
                },
                move |(changed, moved)| {
                    noting.add(moved);
                    announce_any(&subscribers, changed.as_ref());
                },
            )
            .await
            .map(drop)
    }

    /// Fills in what the series their files name still lack of what was set on the series folders had before, some at a time, so that other writes are never held up for long and a rescan that stops leaves the rest to the next.
    #[tracing::instrument(skip_all)]
    pub async fn fill_in_joined_series(&self, rescanned: SeriesMoves) -> Result<(), Error> {
        let looked_up = rescanned.clone();
        let (has_all_remembered, mut lacking) = self
            .database
            .read(move |connection| {
                Ok((
                    has_all_remembered(connection, &looked_up)?,
                    series_still_lacking(connection, &looked_up)?,
                ))
            })
            .await?;
        if !has_all_remembered {
            self.write(move |writer| writer.remember_joined_series(&rescanned))
                .await?;
        }
        while !lacking.is_empty() {
            let later = lacking
                .keys()
                .nth(SERIES_FILLED_IN_AT_ONCE)
                .copied()
                .map(|first| lacking.split_off(&first))
                .unwrap_or_default();
            let now = std::mem::replace(&mut lacking, later);
            self.write(move |writer| writer.fill_in_lacking(&now))
                .await?;
        }
        Ok(())
    }

    pub fn rebuild_projections(&self) -> impl Future<Output = Result<(), Error>> + use<> {
        let subscribers = self.subscribers.clone();
        let rebuilt = self.database.write_then(
            |transaction| projector::rebuild(transaction),
            move |changed| announce(&subscribers, changed),
        );
        async move { rebuilt.await.map(drop) }
    }

    pub fn switch_profile(
        &self,
        profile: ProfileId,
    ) -> impl Future<Output = Result<(), Error>> + use<> {
        let subscribers = self.subscribers.clone();
        let profiles = self.profiles.clone();
        let switched = self.database.write_then(
            move |transaction| {
                let profile_changed = current_profile(transaction)? != profile;
                let shown_before = projector::shown_keys(transaction)?;
                local::switch_profile(transaction, profile)?;
                let mut changed = projector::rebuild(transaction)?;
                if let Changed::Registers { keys, .. } = &mut changed {
                    keys.extend(shown_before);
                }
                Ok((changed, profile_changed))
            },
            move |(changed, profile_changed)| {
                announce(&subscribers, changed);
                if *profile_changed {
                    profiles.send_replace(());
                }
            },
        );
        async move { switched.await.map(drop) }
    }

    pub fn sort_titles_for(
        &self,
        language: Language,
    ) -> impl Future<Output = Result<(), Error>> + use<> {
        let subscribers = self.subscribers.clone();
        let sorted = self.database.write_then(
            move |transaction| sort_titles_for(transaction, &language),
            move |resorted| match resorted {
                Resorted::Rekeyed => announce(&subscribers, &Changed::TitleOrder),
                Resorted::Unchanged => {}
            },
        );
        async move { sorted.await.map(drop) }
    }
}

fn announce_any(subscribers: &broadcast::Sender<Changed>, changed: Option<&Changed>) {
    if let Some(changed) = changed {
        announce(subscribers, changed);
    }
}

/// Has what was set on the series books just left, and what was read of the books just replaced, go along with them, and tells what that changed.
fn follow_books(
    transaction: &Transaction<'_>,
    clock: &dyn Clock,
    (so_far, moved_now): (&MovesSoFar, &SeriesMoves),
    replaced: &[(BookId, BookId)],
) -> Result<Option<Changed>, Error> {
    let copies = if moved_now.is_empty() {
        Vec::new()
    } else {
        let mut moves = so_far.noted();
        moves.extend(moved_now.clone());
        remember_earlier_series(transaction, moved_now, &moves)?;
        copies_with_books(transaction, moved_now, &moves)?
    };
    if copies.is_empty() && replaced.is_empty() {
        return Ok(None);
    }
    let ((), changed) = with_writer(transaction, clock, |writer| {
        replaced
            .iter()
            .try_for_each(|&(old, new)| writer.carry_reading_state(old, new))?;
        writer.carry_series_settings(&copies)
    })?;
    Ok(Some(changed))
}

fn with_writer<T>(
    connection: &Connection,
    clock: &dyn Clock,
    job: impl FnOnce(&mut Writer<'_>) -> Result<T, Error>,
) -> Result<(T, Changed), Error> {
    let mut writer = Writer::begin(connection, clock.now_unix_ms())?;
    let value = job(&mut writer)?;
    Ok((value, writer.finish()?))
}

fn announce(subscribers: &broadcast::Sender<Changed>, changed: &Changed) {
    if changed.is_empty() {
        return;
    }
    if subscribers.send(changed.clone()).is_err() {
        tracing::trace!("no one is listening for synced changes");
    }
}
