use std::{
    collections::{BTreeSet, HashSet},
    io,
    path::PathBuf,
    sync::Arc,
};

use omnileaf_db::{
    catalog::{MovesSoFar, ScannedBook, record_identified_books},
    saved_panels::SavedPanels,
    store::Store,
};
use omnileaf_formats::Storage;
use omnileaf_sync_proto::{BookId, SeriesId};
use serde::Serialize;
use specta::Type;
use tokio::{sync::watch, task::spawn_blocking};

use crate::{
    LibraryError,
    book_reader::{BOOKS_PER_BATCH, BookReader},
    describe_error,
    library_layout::{Layout, find_books, folder_name},
    library_removal::bring_back_marked,
    rescan::Refusal,
    saturating_u32::saturating_u32,
    scan_target::Target,
    skipped_types::SkippedType,
    unread_books::UnreadBooks,
    unreadable_book::UnreadableBook,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum ScanProgress {
    Adding { name: String, location: String },
    Finding { found: u32 },
    Reading { scanned: u32, total: u32 },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderScan {
    #[specta(optional)]
    pub folder: Option<crate::FolderId>,
    pub name: String,
    /// Left out, unless none were found, while 18+ series are, since any other number could count theirs.
    pub series: Option<u32>,
    /// Left out, unless none were found, while 18+ series are, since any other number could count theirs.
    pub books: Option<u32>,
    /// Left out, unless none were found, while 18+ series are, since a file left unread could be one of theirs.
    pub unreadable_books: Option<u32>,
    /// Left out, unless none were found, while 18+ series are, since a file left unread could be one of theirs.
    pub unsupported_books: Option<u32>,
    /// Left out, unless none were found, while 18+ series are, since a folder left unread could be one of theirs.
    pub unreadable_folders: Option<u32>,
    #[specta(optional)]
    pub skipped_types: Vec<SkippedType>,
}

#[derive(Default)]
struct Tally {
    scanned: u32,
    books: HashSet<BookId>,
    unread: UnreadBooks,
    series: BTreeSet<SeriesId>,
    refused: Option<Refusal>,
    has_stopped: bool,
}

pub(crate) async fn find_books_in(
    storage: Arc<dyn Storage>,
    folder: PathBuf,
    saved: SavedPanels,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<Layout, LibraryError> {
    walk(storage, folder.clone(), saved, on_progress)
        .await?
        .map_err(|source| LibraryError::FolderUnreadable {
            path: folder,
            source,
        })
}

pub(crate) async fn walk(
    storage: Arc<dyn Storage>,
    folder: PathBuf,
    saved: SavedPanels,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<io::Result<Layout>, LibraryError> {
    walk_until(storage, folder, saved, || false, on_progress).await
}

/// Tells the last count even when the walk ends between two looks at it, and ends the walk once nobody waits for it.
pub(crate) async fn walk_until(
    storage: Arc<dyn Storage>,
    folder: PathBuf,
    saved: SavedPanels,
    should_stop: impl Fn() -> bool + Send + 'static,
    mut on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<io::Result<Layout>, LibraryError> {
    let (found, mut found_so_far) = watch::channel(0);
    let mut walking = spawn_blocking(move || {
        find_books(&*storage, &folder, &saved, |count| {
            if should_stop() || found.is_closed() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            found.send_if_modified(|old| {
                let changed = *old != count;
                *old = count;
                changed
            });
            Ok(())
        })
    });
    loop {
        tokio::select! {
            biased;
            Ok(()) = found_so_far.changed() => on_progress(ScanProgress::Finding {
                found: saturating_u32(*found_so_far.borrow_and_update()),
            }),
            walked = &mut walking => {
                let walked = walked?;
                let last = found_so_far.borrow_and_update();
                if last.has_changed() {
                    on_progress(ScanProgress::Finding {
                        found: saturating_u32(*last),
                    });
                }
                return Ok(walked);
            }
        }
    }
}

/// A folder read for the first time, up to where the scan ended.
pub(crate) struct FirstScan {
    pub(crate) found: FolderScan,
    pub(crate) unfinished: Option<Unfinished>,
    pub(crate) has_read_all: bool,
}

/// What a scan left to the one that finishes it.
pub(crate) enum Unfinished {
    GaveWay { left: u32 },
    Refused(Refusal),
}

/// Leaves the books not yet read once the library is `wanted`.
pub(crate) async fn scan_until(
    store: &Store,
    target: Target,
    layout: Layout,
    moves: &MovesSoFar,
    should_stop: impl Fn() -> bool + Clone + Sync + Send + 'static,
    wanted: impl Future<Output = ()> + Send,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<FirstScan, LibraryError> {
    let mut tally = Tally::default();
    let recorded = tokio::select! {
        biased;
        recorded = record_batches(
            store,
            &target,
            &layout,
            (&mut tally, moves),
            should_stop.clone(),
            on_progress,
        ) => Some(recorded),
        () = wanted => None,
    };
    let settled = store.database().settle_volume_counts().await;
    let gave_way = recorded.is_none();
    if gave_way && should_stop() {
        return Err(LibraryError::AndroidImportCancelled);
    }
    recorded.transpose()?;
    settled?;
    let total = saturating_u32(layout.books.len());
    let unfinished = if gave_way {
        let left = total.saturating_sub(tally.scanned);
        tally.leave_the_rest(total);
        Some(Unfinished::GaveWay { left })
    } else {
        tally.refused.take().map(Unfinished::Refused)
    };
    let has_read_all = !gave_way && !tally.has_stopped;
    let found = FolderScan {
        folder: None,
        name: folder_name(&target.folder),
        series: Some(saturating_u32(tally.series.len())),
        books: Some(saturating_u32(tally.books.len())),
        unreadable_books: Some(tally.unread.unreadable),
        unsupported_books: Some(tally.unread.unsupported),
        unreadable_folders: Some(saturating_u32(layout.unreadable_folders.len())),
        skipped_types: tally.unread.skipped.into(),
    };
    Ok(FirstScan {
        found,
        unfinished,
        has_read_all,
    })
}

async fn record_batches(
    store: &Store,
    target: &Target,
    layout: &Layout,
    (tally, moves): (&mut Tally, &MovesSoFar),
    should_stop: impl Fn() -> bool + Clone + Sync + Send + 'static,
    mut on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<(), LibraryError> {
    let total = saturating_u32(layout.books.len());
    on_progress(ScanProgress::Reading { scanned: 0, total });
    let reader = BookReader::new(target.clone());
    let places = target.digest_places();
    for batch in layout.books.chunks(BOOKS_PER_BATCH) {
        if should_stop() {
            return Err(LibraryError::AndroidImportCancelled);
        }
        let read = reader
            .read_until(batch.to_vec(), should_stop.clone())
            .await?;
        if should_stop() {
            return Err(LibraryError::AndroidImportCancelled);
        }
        let found = tally.count(read);
        let identities = bring_back_marked(store, &places, &found).await?;
        tally.books.extend(
            found
                .iter()
                .map(|book| identities.of(&book.fingerprint, &book.file)),
        );
        let filed_in = store
            .file_books(moves, move |transaction| {
                let filed = record_identified_books(transaction, &found, &identities)?;
                Ok((filed.series, filed.moves))
            })
            .await?;
        tally.series.extend(filed_in);
        on_progress(ScanProgress::Reading {
            scanned: tally.scanned,
            total,
        });
        if let Err(silent) = reader.check_silence(total.saturating_sub(tally.scanned)) {
            tally.leave_the_rest(total);
            tally.has_stopped = true;
            tracing::warn!(error = %describe_error(&silent), "add only the books read so far");
            if let LibraryError::FolderReadsRefused { left, late, .. } = silent {
                tally.refused = Some(Refusal { left, late });
            }
            break;
        }
    }
    Ok(())
}

impl Tally {
    /// Counts every book not yet read as one that couldn't be, which a later scan reads.
    fn leave_the_rest(&mut self, total: u32) {
        let left = total.saturating_sub(self.scanned);
        self.unread.unreadable = self.unread.unreadable.saturating_add(left);
        self.scanned = total;
    }

    fn count(&mut self, read: Vec<Result<ScannedBook, UnreadableBook>>) -> Vec<ScannedBook> {
        let mut found = Vec::with_capacity(read.len());
        for book in read {
            self.scanned = self.scanned.saturating_add(1);
            match book {
                Ok(book) => found.push(book),
                Err(unread) => self.unread.count(&unread),
            }
        }
        found
    }
}
