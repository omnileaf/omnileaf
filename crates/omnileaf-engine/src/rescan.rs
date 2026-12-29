use std::{
    collections::{BTreeMap, BTreeSet},
    io,
    path::{Path, PathBuf},
    sync::{Arc, atomic::AtomicU32},
};

use omnileaf_db::{
    Database,
    catalog::{
        BookFile, BookIdentities, FolderRenameProof, MovesSoFar, RescanBatch, RootId, RootKind,
        SeriesFolderScan, StoredFile, books_never_held, books_without_files,
        has_protected_named_series, prior_replacement_files, protected_series,
        record_renamed_folder, record_verified_move_details, record_verified_placements,
        remember_replacement_series, remove_book_files, remove_books_without_files,
        replacement_folder_aliases, replacements_to_hold_back, resolve_replacement_folders,
        root_files, root_was_replaced,
    },
    store::Store,
};
use omnileaf_sync_proto::{BookId, Fingerprint, FingerprintKind, SeriesId};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    FolderId, LibraryError, ScanProgress, SkippedType,
    book_names::name_books_after_their_files,
    book_reader::{BOOKS_PER_BATCH, BookReader},
    content_digests::DigestPlaces,
    late_books::LateBooks,
    library_layout::{BookForm, FoundBook, Layout, folder_name},
    library_removal::{RemovedBooks, marked_to_leave_out},
    placement::series_location,
    rescan_plan::{Plan, ReadBook, ToRead},
    rescan_replacement::{DeferredBook, ReplacementScan, ReplacementState},
    rescan_staging::{StagedBooks, StagingWriter},
    saturating_u32::saturating_u32,
    scan_target::Target,
    settling::settle_unsettled,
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

/// Each count is left out, unless it is zero, while 18+ series are, since a file changed or unread could be one of theirs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileChanges {
    pub added: Option<u32>,
    pub updated: Option<u32>,
    pub moved: Option<u32>,
    pub removed: Option<u32>,
    pub unreadable_books: Option<u32>,
    pub unsupported_books: Option<u32>,
    pub unreadable_folders: Option<u32>,
}

impl Default for FileChanges {
    fn default() -> Self {
        Self {
            added: Some(0),
            updated: Some(0),
            moved: Some(0),
            removed: Some(0),
            unreadable_books: Some(0),
            unsupported_books: Some(0),
            unreadable_folders: Some(0),
        }
    }
}

pub(crate) struct Rescan {
    pub(crate) outcome: RescanOutcome,
    pub(crate) skipped_types: Vec<SkippedType>,
    /// Whether a book took its name and series from another of its files than before.
    pub(crate) has_named_books: bool,
    /// Set when the scan ended before it had read the folder, which never says that the folder is gone.
    pub(crate) cut_short: Option<CutShort>,
}

pub(crate) enum CutShort {
    BeforeListing,
    /// The folder was listed, so it is there.
    AfterListing {
        unread: u32,
        refusal: Option<Refusal>,
    },
}

/// What a scan leaves to the one that finishes it, once the storage no longer refuses to be read.
#[derive(Clone)]
pub(crate) struct Refusal {
    pub(crate) left: u32,
    /// The books that kept the others waiting, which are read after them.
    pub(crate) late: BTreeSet<PathBuf>,
}

impl CutShort {
    /// How many of the books listed were left unread.
    pub(crate) fn unread(&self) -> u32 {
        match *self {
            Self::BeforeListing => 0,
            Self::AfterListing { unread, .. } => unread,
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) enum SeriesRenames {
    Detect,
    Skip,
}

/// What a rescan does beside reading the books that changed.
pub(crate) struct RescanWork<'a> {
    pub(crate) removed_books: &'a RemovedBooks,
    pub(crate) series_renames: SeriesRenames,
    pub(crate) late: LateBooks,
    /// Where the books of each series went in the scans this one finishes, to which it adds.
    pub(crate) moves: MovesSoFar,
    /// How many of the books it tells as read it could not read, for when it is stopped midway.
    pub(crate) unreadable: Arc<AtomicU32>,
}

struct MoveRead {
    file: BookFile,
    fingerprint: Fingerprint,
}

impl From<RescanOutcome> for Rescan {
    fn from(outcome: RescanOutcome) -> Self {
        Self {
            outcome,
            skipped_types: Vec::new(),
            has_named_books: false,
            cut_short: None,
        }
    }
}

pub(crate) async fn rescan(
    store: &Store,
    target: Target,
    mut layout: Layout,
    work: RescanWork<'_>,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<Rescan, LibraryError> {
    let database = store.database();
    let root = target.root;
    let (stored, replacement_state) = database
        .read(move |connection| {
            let stored = root_files(connection, root)?;
            let replacement_state = if root_was_replaced(connection, root)? {
                Some(ReplacementState {
                    aliases: replacement_folder_aliases(connection, root)?,
                    protected: protected_series(connection, root)?,
                    original: prior_replacement_files(connection, root)?,
                    has_protected_names: has_protected_named_series(connection, root)?,
                })
            } else {
                None
            };
            Ok((stored, replacement_state))
        })
        .await?;
    if looks_unplugged(target.kind, &layout, &stored) {
        return Ok(RescanOutcome::FoundEmpty.into());
    }
    let planning = target.clone();
    let (mut plan, mut to_read, evidence) = spawn_blocking(move || {
        let replaced = replacement_state.is_some();
        let has_old_files = replaced && stored.iter().any(|file| !file.rename_eligible);
        let mut replacement = replacement_state
            .map(|state| ReplacementScan::new(state, &layout, &planning.folder))
            .transpose()?;
        let possible_rename = match work.series_renames {
            SeriesRenames::Detect if !has_old_files => {
                rename_evidence(&planning, &layout, &stored)?
            }
            SeriesRenames::Detect | SeriesRenames::Skip => None,
        };
        let mut observed = std::mem::take(&mut layout.folders);
        observed.extend(std::mem::take(&mut layout.loose_books));
        let (mut plan, to_read) = Plan::new(&planning, layout, stored, replaced, work.late);
        if let Some(replacement) = &mut replacement {
            replacement.observe_unchanged(std::mem::take(&mut plan.unchanged));
        }
        let evidence = ScanEvidence {
            observed: Arc::new(observed),
            possible_rename,
            replacement,
        };
        Ok::<_, omnileaf_db::Error>((plan, to_read, evidence))
    })
    .await??;
    plan.unreadable_told = work.unreadable;
    plan.moves = work.moves;
    put_last(&mut to_read, &plan.late);
    let removed = Box::pin(record_changed(
        store,
        &target,
        &mut plan,
        to_read,
        evidence,
        work.removed_books,
        on_progress,
    ))
    .await;
    let cut = match &removed {
        Err(LibraryError::FolderFellSilent { unread, .. }) => Some((*unread, None)),
        Err(LibraryError::FolderReadsRefused {
            unread, left, late, ..
        }) => {
            let (left, late) = (*left, late.clone());
            Some((*unread, Some(Refusal { left, late })))
        }
        _ => None,
    };
    if let Some((unread, refusal)) = cut {
        let read_wrong = plan.finish().changes.unreadable_books.unwrap_or_default();
        return Ok(Rescan {
            cut_short: Some(CutShort::AfterListing {
                unread: read_wrong.saturating_add(unread),
                refusal,
            }),
            ..RescanOutcome::Unreachable.into()
        });
    }
    let removed = removed?;
    settle_unsettled(store, &target, plan.unread_files()).await?;
    let has_named_books = name_books_after_their_files(store).await?;
    store.fill_in_joined_series(plan.moves.noted()).await?;
    let finished = plan.finish();
    Ok(Rescan {
        has_named_books,
        outcome: RescanOutcome::Rescanned(FileChanges {
            removed: Some(removed),
            ..finished.changes
        }),
        skipped_types: finished.skipped_types,
        cut_short: None,
    })
}

/// Moves the late books behind the others, and forgets those there are no more to read.
fn put_last(to_read: &mut [ToRead], late: &LateBooks) {
    to_read.sort_by_cached_key(|book| late.is_left_to_last(&book.found.path));
    let still_to_read = to_read
        .iter()
        .map(|book| &book.found.path)
        .filter(|path| late.is_left_to_last(path));
    late.keep_only(still_to_read.cloned().collect());
}

fn rename_evidence(
    target: &Target,
    layout: &Layout,
    stored: &[StoredFile],
) -> Result<Option<SeriesFolderScan>, omnileaf_db::Error> {
    let saw_a_folder_go = stored.iter().any(|file| {
        let Some(parent) = file.location.parent() else {
            return false;
        };
        if !parent.as_os_str().is_empty() {
            return !layout.folders.contains(parent);
        }
        !layout.folders.contains(&file.location) && {
            let old = target.folder.join(&file.location);
            layout
                .books
                .binary_search_by(|book| book.path.cmp(&old))
                .is_err()
        }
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

struct PendingRenames {
    proof: FolderRenameProof,
    deferred: Vec<MoveRead>,
    other_copies: BTreeSet<BookId>,
    identities: BookIdentities,
    observed: Arc<BTreeSet<PathBuf>>,
}

struct ScanEvidence {
    observed: Arc<BTreeSet<PathBuf>>,
    possible_rename: Option<SeriesFolderScan>,
    replacement: Option<ReplacementScan>,
}

async fn record_changed(
    store: &Store,
    target: &Target,
    plan: &mut Plan,
    to_read: Vec<ToRead>,
    evidence: ScanEvidence,
    removed_books: &RemovedBooks,
    on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<u32, LibraryError> {
    let recorded = record_batches(
        store,
        target,
        plan,
        to_read,
        evidence,
        removed_books,
        on_progress,
    )
    .await;
    let settled = store.database().settle_volume_counts().await;
    let removed = recorded?;
    settled?;
    Ok(removed)
}

async fn record_batches(
    store: &Store,
    target: &Target,
    plan: &mut Plan,
    to_read: Vec<ToRead>,
    evidence: ScanEvidence,
    removed_books: &RemovedBooks,
    mut on_progress: impl FnMut(ScanProgress) + Send,
) -> Result<u32, LibraryError> {
    let total = saturating_u32(to_read.len());
    let mut scanned: u32 = 0;
    on_progress(ScanProgress::Reading { scanned, total });
    let reader = BookReader::new(target.clone()).reading_last(plan.late.clone());
    let mut to_read = to_read.into_iter();
    let ScanEvidence {
        observed,
        possible_rename,
        mut replacement,
    } = evidence;
    let mut rename = pending_renames(store, plan, possible_rename, &observed).await?;
    let mut identified = BookIdentities::default();
    let places = target.digest_places().without(target.root, plan.gone());
    loop {
        let batch: Vec<ToRead> = to_read.by_ref().take(BOOKS_PER_BATCH).collect();
        if batch.is_empty() {
            break;
        }
        let read = read_batch(&reader, plan, batch).await?;
        let (removed, mut identities) = Box::pin(marked_to_leave_out(
            store,
            &places,
            removed_books,
            read.iter().filter_map(|read| read.book.as_ref().ok()),
        ))
        .await?;
        scanned = scanned.saturating_add(saturating_u32(read.len()));
        plan.note_former_files_read(&read, &removed, &identities);
        note_arrivals(store, plan, &read, &identities).await?;
        let read = match &mut replacement {
            Some(replacement) => {
                identified.keep(&identities);
                replacement.defer(read, &removed, &identities)
            }
            None => read,
        };
        let read = hold_back(store, plan, read, &removed, &mut identities).await?;
        let mut recording = plan.sort(read, &removed, identities);
        recording.hand_nothing_over();
        if let Some(rename) = &mut rename {
            rename.capture(&mut recording);
        }
        store
            .record_rescan_batch(recording, Arc::clone(&observed))
            .await?;
        plan.tell_unreadable();
        on_progress(ScanProgress::Reading { scanned, total });
        reader.check_silence(total.saturating_sub(scanned))?;
    }
    if let Some(replacement) = replacement {
        Box::pin(record_replacement_folders(
            store,
            &reader,
            target,
            plan,
            (replacement, &identified),
            &observed,
            rename.as_mut(),
        ))
        .await?;
    }
    if let Some(rename) = rename
        && !rename.deferred.is_empty()
    {
        Box::pin(record_possible_rename(
            store,
            (&reader, &target.folder),
            rename,
            &plan.moves,
        ))
        .await?;
        on_progress(ScanProgress::Reading { scanned, total });
    }
    let removed = forget(store.database(), target.root, plan.take_gone_files()).await?;
    record_held_back(store, plan, &places, removed_books, &observed).await?;
    let removed_since = forget(store.database(), target.root, plan.take_gone_files()).await?;
    Ok(removed.saturating_add(removed_since))
}

/// Remembers which books were read at places not listed as theirs, and which of them the library never held or does not hold now, before the batch that records them.
async fn note_arrivals(
    store: &Store,
    plan: &mut Plan,
    read: &[ReadBook],
    identities: &BookIdentities,
) -> Result<(), LibraryError> {
    let arrived: BTreeSet<_> = read
        .iter()
        .filter_map(|read| read.arrival(identities))
        .collect();
    if arrived.is_empty() {
        return Ok(());
    }
    plan.note_arrived(&arrived);
    let (first_found, not_held) = store
        .database()
        .read(move |connection| {
            Ok::<_, omnileaf_db::Error>((
                books_never_held(connection, &arrived)?,
                books_without_files(connection, &arrived)?,
            ))
        })
        .await?;
    plan.note_first_found(first_found);
    plan.note_not_held(not_held);
    Ok(())
}

/// Sets aside each new book that may take over what was read of the one it replaces.
async fn hold_back(
    store: &Store,
    plan: &mut Plan,
    read: Vec<ReadBook>,
    removed: &BTreeSet<BookId>,
    identities: &mut BookIdentities,
) -> Result<Vec<ReadBook>, LibraryError> {
    let replaced = plan.replaced_files(&read, removed, identities);
    if replaced.is_empty() {
        return Ok(read);
    }
    let waiting = store
        .database()
        .read(move |connection| replacements_to_hold_back(connection, &replaced))
        .await?;
    Ok(plan.hold_back(read, &waiting, identities))
}

/// Records the books that waited for every other file, now that each row tells where the book it names is.
async fn record_held_back(
    store: &Store,
    plan: &mut Plan,
    places: &DigestPlaces,
    removed_books: &RemovedBooks,
    observed: &Arc<BTreeSet<PathBuf>>,
) -> Result<(), LibraryError> {
    plan.note_half_written();
    plan.order_held_back();
    loop {
        let read = plan.take_held_back();
        if read.is_empty() {
            return Ok(());
        }
        let (removed, identities) = Box::pin(marked_to_leave_out(
            store,
            places,
            removed_books,
            read.iter().filter_map(|read| read.book.as_ref().ok()),
        ))
        .await?;
        let recording = plan.sort(read, &removed, identities);
        store
            .record_rescan_batch(recording, Arc::clone(observed))
            .await?;
    }
}

async fn pending_renames(
    store: &Store,
    plan: &Plan,
    possible_rename: Option<SeriesFolderScan>,
    observed: &Arc<BTreeSet<PathBuf>>,
) -> Result<Option<PendingRenames>, LibraryError> {
    let Some(evidence) = possible_rename.filter(|_| !plan.gone().is_empty()) else {
        return Ok(None);
    };
    let gone = plan.gone().to_vec();
    let proof = store
        .database()
        .write_deferring_volume_counts(move |transaction| {
            evidence.prepare_rename_proof(transaction, &gone)
        })
        .await?;
    Ok(Some(PendingRenames {
        proof,
        deferred: Vec::new(),
        other_copies: BTreeSet::new(),
        identities: BookIdentities::default(),
        observed: Arc::clone(observed),
    }))
}

impl PendingRenames {
    fn capture(&mut self, recording: &mut RescanBatch) {
        self.identities.keep(&recording.identities);
        let identities = &recording.identities;
        let renumbered = recording
            .renumbered
            .iter()
            .map(|renumbered| &renumbered.book);
        for book in recording.scanned.iter().chain(renumbered) {
            let id = identities.of(&book.fingerprint, &book.file);
            if self.proof.may_move(id) {
                self.other_copies.insert(id);
            }
        }
        recording.moved.retain(|book| {
            let id = identities.of(&book.fingerprint, &book.file);
            if book.named_series.is_some() || !self.proof.could_move_to(id, &book.series) {
                if self.proof.may_move(id) {
                    self.other_copies.insert(id);
                }
                return true;
            }
            self.deferred.push(MoveRead {
                file: book.file.clone(),
                fingerprint: book.fingerprint,
            });
            false
        });
    }
}

async fn record_replacement_folders(
    store: &Store,
    reader: &BookReader,
    target: &Target,
    plan: &mut Plan,
    (replacement, identified): (ReplacementScan, &BookIdentities),
    observed: &Arc<BTreeSet<PathBuf>>,
    mut rename: Option<&mut PendingRenames>,
) -> Result<(), LibraryError> {
    let mut files = replacement.finish().map_err(omnileaf_db::Error::from)?;
    plan.keep_pending(&files.kept);
    let verified = std::mem::take(&mut files.verified);
    let retired = std::mem::take(&mut files.retired);
    let bindings = std::mem::take(&mut files.bindings);
    let root = target.root;
    let pending = std::mem::take(&mut files.read);
    let mut staged = if pending.is_empty() {
        None
    } else {
        Some(stage_replacement(store.database(), reader, &target.folder, pending).await?)
    };

    if !retired.is_empty() || !bindings.is_empty() {
        store
            .database()
            .write(move |transaction| {
                resolve_replacement_folders(transaction, root, &[], &retired, &[])?;
                remember_replacement_series(transaction, root, &bindings)
            })
            .await?;
    }
    let verifying: BTreeSet<_> = verified.into_iter().collect();
    let mut verified_files = Vec::new();
    while let Some(mut spool) = staged.take() {
        let (spool, mut checked) = spawn_blocking(move || {
            let batch = spool.read_batch()?;
            Ok::<_, io::Error>((spool, batch))
        })
        .await?
        .map_err(|source| replacement_error(&target.folder, source))?;
        if checked.is_empty() {
            break;
        }
        staged = Some(spool);
        let mut verifying_folders = BTreeSet::new();
        for book in checked
            .iter_mut()
            .filter_map(|read| read.book.as_mut().ok())
        {
            let location = series_location(&book.file.location);
            if verifying.contains(location) {
                verifying_folders.insert(location.to_path_buf());
                verified_files.push(book.file.location.clone());
            }
            files.file(book);
        }
        let mut known = BookIdentities::default();
        known.keep(identified);
        let removed = BTreeSet::new();
        let checked = hold_back(store, plan, checked, &removed, &mut known).await?;
        let mut recording = plan.sort(checked, &removed, known);
        recording.hand_nothing_over();
        recording.verifying_folders = verifying_folders;
        if let Some(rename) = &mut rename {
            rename.capture(&mut recording);
        }
        store
            .record_rescan_batch(recording, Arc::clone(observed))
            .await?;
    }
    if !verifying.is_empty() {
        let verified: Vec<_> = verifying.into_iter().collect();
        store
            .database()
            .write(move |transaction| {
                resolve_replacement_folders(transaction, root, &verified, &[], &verified_files)
            })
            .await?;
    }
    Ok(())
}

async fn stage_replacement(
    database: &Database,
    reader: &BookReader,
    folder: &Path,
    pending: Vec<DeferredBook>,
) -> Result<StagedBooks, LibraryError> {
    let directory = database.directory().to_owned();
    let mut stage = spawn_blocking(move || StagingWriter::new(&directory))
        .await?
        .map_err(|source| replacement_error(folder, source))?;
    let mut pending = pending.into_iter();
    loop {
        let batch: Vec<_> = pending.by_ref().take(BOOKS_PER_BATCH).collect();
        if batch.is_empty() {
            return spawn_blocking(move || stage.finish())
                .await?
                .map_err(|source| replacement_error(folder, source));
        }
        let found = batch
            .iter()
            .map(|book| found_again(&book.file, book.fingerprint, folder))
            .collect();
        let read = reader.read(found).await?;
        reader.check_silence(0)?;
        let mut checked = Vec::with_capacity(read.len());
        for (expected, returned) in batch.into_iter().zip(read) {
            let mut book =
                returned.map_err(|error| replacement_error(folder, io::Error::other(error)))?;
            if !expected.matches(&book) {
                return Err(replacement_error(
                    folder,
                    io::Error::other("a book changed while checking the replacement folder"),
                ));
            }
            book.named_series = None;
            checked.push((book, expected.known));
        }
        stage = spawn_blocking(move || {
            stage.append(checked)?;
            Ok::<_, io::Error>(stage)
        })
        .await?
        .map_err(|source| replacement_error(folder, source))?;
    }
}

fn replacement_error(folder: &Path, source: io::Error) -> LibraryError {
    LibraryError::FolderUnreadable {
        path: folder.to_owned(),
        source,
    }
}

async fn record_possible_rename(
    store: &Store,
    reading: (&BookReader, &Path),
    pending: PendingRenames,
    series_moves: &MovesSoFar,
) -> Result<(), LibraryError> {
    let (reader, root_folder) = reading;
    let PendingRenames {
        proof,
        deferred,
        other_copies,
        identities,
        observed,
    } = pending;
    let identities = Arc::new(identities);
    let mut placements = Vec::new();
    for batch in deferred.chunks(BOOKS_PER_BATCH) {
        let found = batch
            .iter()
            .map(|expected| found_again(&expected.file, expected.fingerprint, root_folder))
            .collect();
        let read = reader.read(found).await?;
        reader.check_silence(0)?;
        let mut verified = Vec::with_capacity(read.len());
        for (expected, returned) in batch.iter().zip(read) {
            let scanned = returned.map_err(|error| LibraryError::FolderUnreadable {
                path: root_folder.to_owned(),
                source: io::Error::other(error),
            })?;
            if scanned.fingerprint != expected.fingerprint {
                return Err(LibraryError::FolderUnreadable {
                    path: root_folder.to_owned(),
                    source: io::Error::other(
                        "a book changed while checking a series folder rename",
                    ),
                });
            }
            verified.push(scanned);
        }
        let known = Arc::clone(&identities);
        let placed = store
            .database()
            .write_deferring_volume_counts(move |transaction| {
                record_verified_move_details(transaction, verified, &known)
            })
            .await?;
        placements.extend(placed);
    }

    let (moves, ordinary) = proof.resolve_placements(placements, &other_copies, &identities);
    for moved in moves {
        let observed = Arc::clone(&observed);
        let known = Arc::clone(&identities);
        store
            .file_books(series_moves, move |transaction| {
                let filed = record_renamed_folder(transaction, &moved, &observed, &known)?;
                Ok(((), filed))
            })
            .await?;
    }
    let mut placements = ordinary.into_iter();
    loop {
        let batch: Vec<_> = placements.by_ref().take(BOOKS_PER_BATCH).collect();
        if batch.is_empty() {
            return Ok(());
        }
        let observed = Arc::clone(&observed);
        let known = Arc::clone(&identities);
        store
            .file_books(series_moves, move |transaction| {
                let filed = record_verified_placements(transaction, &batch, &observed, &known)?;
                Ok(((), filed))
            })
            .await?;
    }
}

fn found_again(file: &BookFile, fingerprint: Fingerprint, root: &Path) -> FoundBook {
    let form = match fingerprint.kind() {
        FingerprintKind::Dir1 => BookForm::FolderOfImages,
        FingerprintKind::Pmf1 | FingerprintKind::Raw1 => {
            BookForm::of_file_listed_as(file.size_bytes)
        }
    };
    FoundBook {
        path: root.join(&file.location),
        form,
    }
}

async fn read_batch(
    reader: &BookReader,
    plan: &mut Plan,
    batch: Vec<ToRead>,
) -> Result<Vec<ReadBook>, LibraryError> {
    let forms: Vec<_> = batch
        .iter()
        .map(|file| (file.unread, file.found.form))
        .collect();
    let stamps_before: Vec<_> = batch.iter().map(|file| file.stamp_before).collect();
    let (found, known): (Vec<_>, Vec<_>) = batch
        .into_iter()
        .map(|to_read| (to_read.found, to_read.known))
        .unzip();
    let read = reader.read(found).await?;
    for ((read, known), (unread, form)) in read.iter().zip(&known).zip(forms) {
        if read.is_err() {
            plan.note_unread(unread);
            plan.note_unread_over(known, form.unread_of_unknown_size());
        }
    }
    Ok(read
        .into_iter()
        .zip(known.into_iter().zip(stamps_before))
        .map(|(book, (known, stamp_before))| ReadBook {
            known: known.compared_once_read(stamp_before, &book),
            book,
        })
        .collect())
}

pub(crate) async fn forget(
    database: &Database,
    root: RootId,
    gone: Vec<PathBuf>,
) -> Result<u32, LibraryError> {
    let mut removed = 0_u32;
    let mut gone = gone.into_iter();
    loop {
        let batch: Vec<_> = gone.by_ref().take(BOOKS_PER_BATCH).collect();
        if batch.is_empty() {
            return Ok(removed);
        }
        let count = database
            .write(move |transaction| {
                let left = remove_book_files(transaction, root, &batch)?;
                remove_books_without_files(transaction, &left)
            })
            .await?;
        removed = removed.saturating_add(saturating_u32(count));
    }
}
