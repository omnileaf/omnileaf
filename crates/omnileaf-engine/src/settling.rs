use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::Arc,
};

use omnileaf_db::{
    catalog::{RootId, UnsettledFile, books_with_files, library_root, unsettled_files},
    store::Store,
};
use omnileaf_formats::Details;
use tokio::task::spawn_blocking;

use crate::{
    LibraryError,
    book_reader::{BOOKS_PER_BATCH, BookReader},
    library_layout::{BookForm, FoundBook},
    library_removal::{RemovedBooks, marked_to_leave_out},
    rescan::forget,
    rescan_plan::{Known, Plan, ReadBook},
    scan_target::Target,
};

/// Reads again each file filed provisionally under a book another file holds, so it settles into its own book once both files can be read.
pub(crate) async fn settle_unsettled(store: &Store, scanned: &Target) -> Result<(), LibraryError> {
    let unsettled = store.database().read(unsettled_files).await?;
    if unsettled.is_empty() {
        return Ok(());
    }
    let mut by_root: BTreeMap<RootId, Vec<UnsettledFile>> = BTreeMap::new();
    for file in unsettled {
        by_root.entry(file.root).or_default().push(file);
    }
    let held_before = store.database().read(books_with_files).await?;
    let places = scanned.digest_places();
    for (root, files) in by_root {
        let Some(target) = target_of(store, scanned, root).await? else {
            continue;
        };
        let reader = BookReader::new(target.clone());
        for batch in files.chunks(BOOKS_PER_BATCH) {
            let read = read_again(&reader, &target, batch).await?;
            let (removed, identities) = Box::pin(marked_to_leave_out(
                store,
                &places,
                &RemovedBooks::LeftOut,
                read.iter().filter_map(|read| read.book.as_ref().ok()),
            ))
            .await?;
            let mut plan = Plan::default();
            plan.know_the_books_held(held_before.clone());
            plan.note_turned_up(&read, &removed, &identities);
            let recording = plan.sort(read, &removed, identities);
            store
                .record_rescan_batch(recording, Arc::new(BTreeSet::new()))
                .await?;
            forget(store.database(), root, plan.finish().gone).await?;
        }
    }
    Ok(())
}

async fn target_of(
    store: &Store,
    scanned: &Target,
    root: RootId,
) -> Result<Option<Target>, LibraryError> {
    if root == scanned.root {
        return Ok(Some(scanned.clone()));
    }
    let stored = store
        .database()
        .read(move |connection| library_root(connection, root))
        .await?;
    Ok(
        (scanned.open_root)(&stored.locator).map(|(storage, folder)| Target {
            root,
            kind: stored.kind,
            storage,
            folder,
            hidden: scanned.hidden.clone(),
            added_at_ms: scanned.added_at_ms,
            open_root: Arc::clone(&scanned.open_root),
        }),
    )
}

async fn read_again(
    reader: &BookReader,
    target: &Target,
    batch: &[UnsettledFile],
) -> Result<Vec<ReadBook>, LibraryError> {
    let storage = Arc::clone(&target.storage);
    let folder = target.folder.clone();
    let locations: Vec<PathBuf> = batch.iter().map(|file| file.location.clone()).collect();
    let found = spawn_blocking(move || {
        locations
            .iter()
            .map(|location| {
                let path = folder.join(location);
                let form = match storage.details(&path) {
                    Ok(Details::Folder { .. }) => BookForm::FolderOfImages,
                    Ok(Details::File { size, .. }) => BookForm::of_file_listed_as(size),
                    Err(_) => BookForm::FileOfUnlistedSize,
                };
                FoundBook { path, form }
            })
            .collect()
    })
    .await?;
    let read = reader.read(found).await?;
    Ok(read
        .into_iter()
        .zip(batch)
        .map(|(book, file)| ReadBook {
            book,
            known: Known::settling(file.book, file.location.clone()),
        })
        .collect())
}
