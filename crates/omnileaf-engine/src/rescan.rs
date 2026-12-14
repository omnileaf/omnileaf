use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

use omnileaf_db::{
    Database,
    catalog::{
        RootId, RootKind, ScannedBook, SeriesFolderScan, StoredFile, follow_renamed_series,
        record_moved_books, record_scanned_books, remove_book_files, remove_books_without_files,
        root_files,
    },
    store::Store,
};
use omnileaf_sync_proto::{BookId, SeriesId};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    FolderId, LibraryError, ScanProgress, SkippedType,
    book_reader::{BOOKS_PER_BATCH, BookReader},
    library_layout::{Layout, folder_name, is_comic},
    library_removal::{RemovedBooks, marked_to_leave_out},
    placement::series_location,
    rescan_plan::{Forgetting, Plan, ReadBook, Replacement, ToRead},
    saturating_u32::saturating_u32,
    scan_target::Target,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderRescan {
    pub id: FolderId,
    pub name: String,
    pub outcome: RescanOutcome,
    #[specta(optional)]
    pub skipped_types: Vec<SkippedType>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RescanOutcome {
    Rescanned(FileChanges),
    Unreachable,
    FoundEmpty,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileChanges {
    pub added: u32,
    pub updated: u32,
    pub moved: u32,
    pub removed: u32,
    pub unreadable_books: u32,
    pub unsupported_books: u32,
    pub unreadable_folders: u32,
}

pub(crate) struct Rescan {
    pub(crate) outcome: RescanOutcome,
    pub(crate) skipped_types: Vec<SkippedType>,
}

#[derive(Clone, Copy)]
pub(crate) enum SeriesRenames {
    Detect,
    Skip,
}

impl From<RescanOutcome> for Rescan {
    fn from(outcome: RescanOutcome) -> Self {
        Self {
            outcome,
            skipped_types: Vec::new(),
        }
    }
}

pub(crate) async fn rescan(
    store: &Store,
    target: Target,
    layout: Layout,
    removed_books: &RemovedBooks,
    series_renames: SeriesRenames,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<Rescan, LibraryError> {
    let database = store.database();
    let root = target.root;
    let stored = database
        .read(move |connection| root_files(connection, root))
        .await?;
    if looks_unplugged(target.kind, &layout, &stored) {
        return Ok(RescanOutcome::FoundEmpty.into());
    }
    let planning = target.clone();
    let (mut plan, to_read, possible_rename) = spawn_blocking(move || {
        let possible_rename = match series_renames {
            SeriesRenames::Detect => rename_evidence(&planning, &layout, &stored)?,
            SeriesRenames::Skip => None,
        };
        let (plan, to_read) = Plan::new(&planning, layout, stored);
        Ok::<_, omnileaf_db::Error>((plan, to_read, possible_rename))
    })
    .await??;
    record_changed(
        store,
        &target,
        &mut plan,
        to_read,
        possible_rename,
        removed_books,
        on_progress,
    )
    .await?;
    let finished = plan.finish();
    carry_reading_states(store, finished.forgetting.replaced.clone()).await?;
    let removed = forget(database, root, finished.forgetting).await?;
    Ok(Rescan {
        outcome: RescanOutcome::Rescanned(FileChanges {
            removed,
            ..finished.changes
        }),
        skipped_types: finished.skipped_types,
    })
}

fn rename_evidence(
    target: &Target,
    layout: &Layout,
    stored: &[StoredFile],
) -> Result<Option<SeriesFolderScan>, omnileaf_db::Error> {
    let saw_a_folder_go = stored.iter().any(|file| {
        let folder = if file.location.file_name().is_some_and(is_comic) {
            file.location.parent()
        } else {
            Some(file.location.as_path())
        };
        folder.is_some_and(|folder| !layout.folders.contains(folder))
    });
    let relative = |path: &Path| {
        path.strip_prefix(&target.folder)
            .ok()
            .map(Path::to_path_buf)
    };
    if !saw_a_folder_go {
        return Ok(None);
    }
    let mut book_counts = BTreeMap::<PathBuf, usize>::new();
    for path in layout.books.iter().filter_map(|book| relative(&book.path)) {
        let count = book_counts
            .entry(series_location(&path).to_owned())
            .or_default();
        *count = count.saturating_add(1);
    }
    let linked_name = folder_name(&target.folder);
    let folder_ids = book_counts
        .keys()
        .filter(|location| layout.folders.contains(*location))
        .map(|location| {
            let parts: Vec<_> = location
                .iter()
                .map(std::ffi::OsStr::to_string_lossy)
                .collect();
            SeriesId::folder(&linked_name, &parts)
        })
        .collect::<Result<_, _>>()?;
    Ok(Some(SeriesFolderScan {
        root: target.root,
        book_counts,
        folders: layout.folders.clone(),
        unreadable_folders: layout
            .unreadable_folders
            .iter()
            .filter_map(|folder| relative(folder))
            .collect(),
        archive_paths: stored
            .iter()
            .filter(|file| file.location.file_name().is_some_and(is_comic))
            .map(|file| file.location.clone())
            .collect(),
        folder_ids,
    }))
}

/// An unmounted drive or share leaves an empty mount point, which the home folder holding the open library can never be.
fn looks_unplugged(kind: RootKind, layout: &Layout, stored: &[StoredFile]) -> bool {
    match kind {
        RootKind::Home => false,
        RootKind::Linked => layout.is_empty() && !stored.is_empty(),
    }
}

async fn record_changed(
    store: &Store,
    target: &Target,
    plan: &mut Plan,
    to_read: Vec<ToRead>,
    possible_rename: Option<SeriesFolderScan>,
    removed_books: &RemovedBooks,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<(), LibraryError> {
    let recorded = record_batches(
        store,
        target,
        plan,
        to_read,
        possible_rename,
        removed_books,
        on_progress,
    )
    .await;
    let settled = store.database().settle_volume_counts().await;
    recorded?;
    Ok(settled?)
}

async fn record_batches(
    store: &Store,
    target: &Target,
    plan: &mut Plan,
    to_read: Vec<ToRead>,
    possible_rename: Option<SeriesFolderScan>,
    removed_books: &RemovedBooks,
    mut on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<(), LibraryError> {
    let total = saturating_u32(to_read.len());
    let mut scanned: u32 = 0;
    on_progress(ScanProgress::Reading { scanned, total });
    let reader = BookReader::new(target.clone());
    let mut to_read = to_read.into_iter();
    let possible_rename = possible_rename.filter(|_| !plan.gone().is_empty());
    let possible_rename = if let Some(evidence) = possible_rename {
        Some(
            store
                .database()
                .write_deferring_volume_counts(move |transaction| {
                    evidence.protect_missing_folder_ids(transaction)?;
                    Ok(evidence)
                })
                .await?,
        )
    } else {
        None
    };
    let mut deferred = Vec::new();
    loop {
        let batch: Vec<ToRead> = to_read.by_ref().take(BOOKS_PER_BATCH).collect();
        if batch.is_empty() {
            break;
        }
        let read = read_batch(&reader, batch).await?;
        scanned = scanned.saturating_add(saturating_u32(read.len()));
        let removed = marked_to_leave_out(
            store,
            removed_books,
            read.iter().filter_map(|read| read.book.as_ref().ok()),
        )
        .await?;
        let mut recording = plan.sort(read, &removed);
        if possible_rename.is_some() {
            deferred.append(&mut recording.moved);
        }
        store
            .database()
            .write_deferring_volume_counts(move |transaction| {
                record_scanned_books(transaction, &recording.unmoved)?;
                record_moved_books(transaction, &recording.moved)
            })
            .await?;
        on_progress(ScanProgress::Reading { scanned, total });
    }
    if let Some(evidence) = possible_rename
        && !deferred.is_empty()
    {
        record_possible_rename(store.database(), evidence, deferred, plan.gone().to_vec()).await?;
        on_progress(ScanProgress::Reading { scanned, total });
    }
    Ok(())
}

async fn record_possible_rename(
    database: &Database,
    evidence: SeriesFolderScan,
    moved: Vec<ScannedBook>,
    gone: Vec<PathBuf>,
) -> Result<(), LibraryError> {
    Ok(database
        .write_deferring_volume_counts(move |transaction| {
            let former_files = follow_renamed_series(transaction, &evidence, moved.iter(), &gone)?;
            record_moved_books(transaction, &moved)?;
            remove_book_files(transaction, evidence.root, &former_files)?;
            Ok(())
        })
        .await?)
}

async fn read_batch(
    reader: &BookReader,
    batch: Vec<ToRead>,
) -> Result<Vec<ReadBook>, LibraryError> {
    let (found, known): (Vec<_>, Vec<_>) = batch
        .into_iter()
        .map(|to_read| (to_read.found, to_read.known))
        .unzip();
    let read = reader.read(found).await?;
    Ok(read
        .into_iter()
        .zip(known)
        .map(|(book, known)| ReadBook { book, known })
        .collect())
}

async fn carry_reading_states(
    store: &Store,
    replaced: Vec<Replacement>,
) -> Result<(), LibraryError> {
    if replaced.is_empty() {
        return Ok(());
    }
    Ok(store
        .write(move |writer| {
            replaced.iter().try_for_each(|replacement| {
                writer.carry_reading_state(replacement.old, replacement.new)
            })
        })
        .await?)
}

async fn forget(
    database: &Database,
    root: RootId,
    forgetting: Forgetting,
) -> Result<u32, LibraryError> {
    if forgetting.is_empty() {
        return Ok(0);
    }
    Ok(database
        .write(move |transaction| {
            let left = remove_book_files(transaction, root, &forgetting.gone)?;
            let removed = remove_books_without_files(transaction, &left)?;
            let replaced: Vec<BookId> = forgetting
                .replaced
                .iter()
                .map(|replacement| replacement.old)
                .collect();
            remove_books_without_files(transaction, &replaced)?;
            Ok(saturating_u32(removed))
        })
        .await?)
}
