use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use omnileaf_db::catalog::{
    BookFile, NamedSeries, PriorReplacementFile, ReplacementFolderAliases, ScannedBook,
};
use omnileaf_sync_proto::{BookId, Fingerprint, KeyError, SeriesId};

use crate::{
    library_layout::Layout,
    placement::series_location,
    rescan_plan::{Known, ReadBook},
};

pub(crate) struct ReplacementState {
    pub(crate) aliases: ReplacementFolderAliases,
    pub(crate) protected: BTreeMap<SeriesId, Option<SeriesId>>,
    pub(crate) original: Vec<PriorReplacementFile>,
    pub(crate) has_protected_names: bool,
}

pub(crate) struct ReplacementScan {
    state: ReplacementState,
    folders: BTreeMap<PathBuf, FolderEvidence>,
    frequency: BTreeMap<BookId, usize>,
}

#[derive(Default)]
struct FolderEvidence {
    original: Vec<BookId>,
    observed: Vec<BookId>,
    listed: usize,
    unreadable: bool,
    found_on_disk: bool,
    folder_id: Option<SeriesId>,
    name: Option<NamedSeries>,
    deferred: Vec<DeferredBook>,
}

pub(crate) struct DeferredBook {
    pub(crate) file: BookFile,
    pub(crate) fingerprint: Fingerprint,
    pub(crate) known: Known,
    folder_id: SeriesId,
    named_id: Option<SeriesId>,
}

pub(crate) struct ReplacementFiles {
    pub(crate) verified: Vec<PathBuf>,
    pub(crate) retired: Vec<PathBuf>,
    pub(crate) kept: BTreeSet<PathBuf>,
    pub(crate) bindings: Vec<(SeriesId, SeriesId)>,
    pub(crate) read: Vec<DeferredBook>,
    filing: BTreeMap<PathBuf, ReplacementFiling>,
}

struct ReplacementFiling {
    folder_id: Option<SeriesId>,
    named: Option<NamedSeries>,
}

impl ReplacementScan {
    pub(crate) fn new(state: ReplacementState, layout: &Layout, root: &Path) -> Self {
        let mut folders: BTreeMap<_, FolderEvidence> = state
            .aliases
            .pending
            .keys()
            .map(|path| {
                (
                    path.clone(),
                    FolderEvidence {
                        found_on_disk: layout.folders.contains(path)
                            || layout.loose_books.contains(path),
                        ..FolderEvidence::default()
                    },
                )
            })
            .collect();
        for file in &state.original {
            let path = series_location(&file.location);
            if state.aliases.pending.get(path) == Some(&file.series)
                && let Some(folder) = folders.get_mut(path)
            {
                folder.original.push(file.book);
            }
        }
        for book in &layout.books {
            if let Ok(location) = book.path.strip_prefix(root) {
                let folder = folders
                    .entry(series_location(location).to_owned())
                    .or_default();
                folder.found_on_disk = true;
                folder.listed = folder.listed.saturating_add(1);
            }
        }
        let unreadable: Vec<_> = layout
            .unreadable_folders
            .iter()
            .filter_map(|path| path.strip_prefix(root).ok())
            .collect();
        if !unreadable.is_empty() {
            for path in &unreadable {
                folders.entry(path.to_path_buf()).or_default();
            }
            for (path, folder) in &mut folders {
                folder.unreadable = unreadable
                    .iter()
                    .any(|unreadable| path.starts_with(unreadable) || unreadable.starts_with(path));
            }
        }
        Self {
            state,
            folders,
            frequency: BTreeMap::new(),
        }
    }

    pub(crate) fn observe_unchanged(&mut self, files: Vec<(PathBuf, BookId)>) {
        for (location, id) in files {
            self.observe(series_location(&location), id);
        }
    }

    pub(crate) fn defer(
        &mut self,
        read: Vec<ReadBook>,
        removed: &BTreeSet<BookId>,
    ) -> Vec<ReadBook> {
        let mut ordinary = Vec::new();
        for entry in read {
            let Ok(book) = &entry.book else {
                ordinary.push(entry);
                continue;
            };
            let id = BookId::local(&book.fingerprint);
            if removed.contains(&id) {
                ordinary.push(entry);
                continue;
            }
            let path = series_location(&book.file.location);
            self.observe(path, id);
            let guarded_folder = !self.state.aliases.verified.contains(path)
                && self.state.protected.contains_key(&book.series.id());
            if (self.state.aliases.pending.contains_key(path)
                || guarded_folder
                || self.state.has_protected_names)
                && let Some(folder) = self.folders.get_mut(path)
            {
                folder.folder_id = Some(book.series.id());
                if folder.name.is_none() {
                    folder.name.clone_from(&book.named_series);
                }
                let ReadBook { book, known } = entry;
                if let Ok(book) = book {
                    folder.deferred.push(DeferredBook::new(book, known));
                }
                continue;
            }
            ordinary.push(entry);
        }
        ordinary
    }

    fn observe(&mut self, path: &Path, id: BookId) {
        if let Some(folder) = self.folders.get_mut(path) {
            folder.observed.push(id);
            if !self.state.aliases.pending.is_empty() {
                let copies = self.frequency.entry(id).or_default();
                *copies = copies.saturating_add(1);
            }
        }
    }

    pub(crate) fn finish(mut self) -> Result<ReplacementFiles, KeyError> {
        let (verified, mut kept) = self.resolve_originals();
        let retired = self
            .state
            .aliases
            .pending
            .keys()
            .filter(|path| !kept.contains(*path) && !verified.contains(*path))
            .filter(|path| {
                self.folders
                    .get(*path)
                    .is_some_and(|folder| !folder.found_on_disk)
            })
            .cloned()
            .collect();
        self.hold_incomplete_groups(&mut kept, &verified);
        self.state.aliases.verified.extend(verified.iter().cloned());
        let bindings = self.bindings(&kept, &verified)?;
        let (filing, read) = self.filing(&kept, &verified);
        Ok(ReplacementFiles {
            verified: verified.into_iter().collect(),
            retired,
            kept,
            bindings,
            read,
            filing,
        })
    }

    fn hold_incomplete_groups(&self, kept: &mut BTreeSet<PathBuf>, verified: &BTreeSet<PathBuf>) {
        kept.extend(
            self.folders
                .iter()
                .filter(|(_, folder)| !folder.complete() && !folder.deferred.is_empty())
                .map(|(path, _)| path.clone()),
        );
        if !self.state.has_protected_names {
            return;
        }
        let mut unknown_name = false;
        let mut incomplete_names = BTreeSet::new();
        for (path, folder) in &self.folders {
            if kept.contains(path) || !folder.complete() {
                if let Some(name) = &folder.name {
                    incomplete_names.insert(name.id());
                } else {
                    unknown_name = true;
                }
            }
        }
        for (path, folder) in &self.folders {
            if !verified.contains(path)
                && let Some(name) = &folder.name
                && self.state.protected.get(&name.id()) == Some(&None)
                && (unknown_name || incomplete_names.contains(&name.id()))
            {
                kept.insert(path.clone());
            }
        }
    }

    fn resolve_originals(&mut self) -> (BTreeSet<PathBuf>, BTreeSet<PathBuf>) {
        let mut by_series = BTreeMap::<_, Vec<_>>::new();
        for (path, id) in &self.state.aliases.pending {
            by_series.entry(*id).or_default().push(path);
        }
        let mut verified = BTreeSet::new();
        let mut kept = BTreeSet::new();
        for paths in by_series.into_values() {
            if paths.iter().any(|path| {
                !self
                    .folders
                    .get(*path)
                    .is_some_and(FolderEvidence::complete)
            }) {
                kept.extend(paths.into_iter().cloned());
                continue;
            }
            let mut copies = BTreeMap::<_, usize>::new();
            let mut matching = true;
            for path in &paths {
                if let Some(folder) = self.folders.get_mut(*path) {
                    folder.original.sort_unstable();
                    folder.observed.sort_unstable();
                    matching &= folder.found_on_disk && folder.original == folder.observed;
                    for id in &folder.original {
                        let copies = copies.entry(*id).or_default();
                        *copies = copies.saturating_add(1);
                    }
                }
            }
            if matching
                && !copies.is_empty()
                && copies
                    .iter()
                    .all(|(id, count)| self.frequency.get(id) == Some(count))
            {
                verified.extend(paths.into_iter().cloned());
            }
        }
        (verified, kept)
    }

    fn bindings(
        &mut self,
        kept: &BTreeSet<PathBuf>,
        verified: &BTreeSet<PathBuf>,
    ) -> Result<Vec<(SeriesId, SeriesId)>, KeyError> {
        let mut membership = BTreeMap::<SeriesId, BTreeSet<BookId>>::new();
        for (path, folder) in &self.folders {
            if kept.contains(path) || verified.contains(path) || folder.deferred.is_empty() {
                continue;
            }
            let folder_key = folder
                .folder_id
                .filter(|_| !self.state.aliases.verified.contains(path));
            let keys = folder_key
                .into_iter()
                .chain(folder.name.as_ref().map(NamedSeries::id));
            for key in keys.filter(|id| self.state.protected.get(id) == Some(&None)) {
                membership
                    .entry(key)
                    .or_default()
                    .extend(folder.observed.iter().copied());
            }
        }
        let mut bindings = Vec::new();
        for (former, books) in membership {
            let id = replacement_id(former, &books, &self.state.protected)?;
            self.state.protected.insert(former, Some(id));
            bindings.push((former, id));
        }
        Ok(bindings)
    }

    fn filing(
        self,
        kept: &BTreeSet<PathBuf>,
        verified: &BTreeSet<PathBuf>,
    ) -> (BTreeMap<PathBuf, ReplacementFiling>, Vec<DeferredBook>) {
        let mut read = Vec::new();
        let mut filing = BTreeMap::new();
        for (path, folder) in self.folders {
            if kept.contains(&path) || folder.deferred.is_empty() {
                continue;
            }
            let folder_id = folder
                .folder_id
                .filter(|_| !self.state.aliases.verified.contains(&path))
                .and_then(|id| self.state.protected.get(&id).copied().flatten());
            let named = if verified.contains(&path) {
                None
            } else {
                folder.name.map(|mut name| {
                    if let Some(Some(id)) = self.state.protected.get(&name.id()) {
                        name.use_replacement_id(*id);
                    }
                    name
                })
            };
            filing.insert(path, ReplacementFiling { folder_id, named });
            read.extend(folder.deferred);
        }
        (filing, read)
    }
}

impl FolderEvidence {
    fn complete(&self) -> bool {
        !self.unreadable && self.observed.len() == self.listed
    }
}

impl DeferredBook {
    fn new(book: ScannedBook, known: Known) -> Self {
        Self {
            file: book.file,
            fingerprint: book.fingerprint,
            known,
            folder_id: book.series.id(),
            named_id: book.named_series.as_ref().map(NamedSeries::id),
        }
    }

    pub(crate) fn matches(&self, book: &ScannedBook) -> bool {
        self.fingerprint == book.fingerprint
            && self.folder_id == book.series.id()
            && self.named_id == book.named_series.as_ref().map(NamedSeries::id)
    }
}

impl ReplacementFiles {
    pub(crate) fn file(&self, book: &mut ScannedBook) {
        if let Some(filing) = self.filing.get(series_location(&book.file.location)) {
            if let Some(id) = filing.folder_id {
                book.series.use_replacement_id(id);
            }
            book.named_series.clone_from(&filing.named);
        }
    }
}

fn replacement_id(
    former: SeriesId,
    books: &BTreeSet<BookId>,
    guarded: &BTreeMap<SeriesId, Option<SeriesId>>,
) -> Result<SeriesId, KeyError> {
    let base = former.to_string();
    let mut evidence = vec!["\0replacement".to_owned()];
    evidence.extend(books.iter().map(ToString::to_string));
    let mut candidate = SeriesId::folder(&base, &evidence)?;
    let mut attempt = 0_u64;
    while guarded.contains_key(&candidate) {
        evidence.push(format!("\0collision {attempt}"));
        candidate = SeriesId::folder(&base, &evidence)?;
        evidence.pop();
        attempt = attempt.saturating_add(1);
    }
    Ok(candidate)
}
