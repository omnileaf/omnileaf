use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use omnileaf_db::catalog::{
    BookFile, BookIdentities, NamedSeries, PriorReplacementFile, ReplacementFolderAliases,
    ScannedBook,
};
use omnileaf_sync_proto::{BookId, Fingerprint, KeyError, SeriesId};

use crate::{
    library_layout::{Layout, folder_name},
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
    original_frequency: BTreeMap<BookId, usize>,
    names: BTreeMap<SeriesId, NamedSeries>,
}

#[derive(Default)]
struct FolderEvidence {
    original: Vec<BookId>,
    observed: Vec<BookId>,
    listed: usize,
    excluded: usize,
    unreadable: bool,
    found_on_disk: bool,
    folder_id: Option<SeriesId>,
    name: Option<SeriesId>,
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
    names: BTreeMap<SeriesId, NamedSeries>,
}

struct ReplacementFiling {
    folder_id: Option<SeriesId>,
    named: Option<SeriesId>,
}

impl ReplacementScan {
    pub(crate) fn new(
        state: ReplacementState,
        layout: &Layout,
        root: &Path,
    ) -> Result<Self, KeyError> {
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
        let mut original_frequency = BTreeMap::<_, usize>::new();
        for file in &state.original {
            let path = series_location(&file.location);
            let copies = original_frequency.entry(file.book).or_default();
            *copies = copies.saturating_add(1);
            if let Some(folder) = folders.get_mut(path) {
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
        let linked_folder = folder_name(root);
        for (path, folder) in &mut folders {
            let parts: Vec<_> = path.iter().map(std::ffi::OsStr::to_string_lossy).collect();
            folder.folder_id = Some(SeriesId::folder(&linked_folder, &parts)?);
        }
        Ok(Self {
            state,
            folders,
            frequency: BTreeMap::new(),
            original_frequency,
            names: BTreeMap::new(),
        })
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
        identities: &BookIdentities,
    ) -> Vec<ReadBook> {
        let mut ordinary = Vec::new();
        for entry in read {
            let Ok(book) = &entry.book else {
                ordinary.push(entry);
                continue;
            };
            let id = identities.of(&book.fingerprint, &book.file);
            let path = series_location(&book.file.location);
            if removed.contains(&id) {
                if let Some(folder) = self.folders.get_mut(path) {
                    folder.excluded = folder.excluded.saturating_add(1);
                }
                ordinary.push(entry);
                continue;
            }
            self.observe(path, id);
            let guarded_folder = !self.state.aliases.verified.contains(path)
                && self.state.protected.contains_key(&book.series.id());
            if (self.state.aliases.pending.contains_key(path)
                || guarded_folder
                || self.state.has_protected_names)
                && let Some(folder) = self.folders.get_mut(path)
            {
                folder.folder_id = Some(book.series.id());
                if folder.name.is_none()
                    && let Some(name) = &book.named_series
                {
                    self.names.entry(name.id()).or_insert_with(|| name.clone());
                    folder.name = Some(name.id());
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
        self.hold_incomplete_groups(&mut kept, &verified);
        let kept_series: BTreeSet<_> = kept
            .iter()
            .filter_map(|path| self.state.aliases.pending.get(path).copied())
            .collect();
        kept.extend(
            self.state
                .aliases
                .pending
                .iter()
                .filter(|(_, id)| kept_series.contains(id))
                .map(|(path, _)| path.clone()),
        );
        let retired = self
            .state
            .aliases
            .pending
            .keys()
            .filter(|path| !kept.contains(*path) && !verified.contains(*path))
            .cloned()
            .collect();
        self.state.aliases.verified.extend(verified.iter().cloned());
        let bindings = self.bindings(&kept, &verified)?;
        let mut names = std::mem::take(&mut self.names);
        for (key, name) in &mut names {
            if let Some(Some(id)) = self.state.protected.get(key) {
                name.use_replacement_id(*id);
            }
        }
        let (filing, read) = self.filing(&kept, &verified);
        Ok(ReplacementFiles {
            verified: verified.into_iter().collect(),
            retired,
            kept,
            bindings,
            read,
            filing,
            names,
        })
    }

    fn hold_incomplete_groups(&self, kept: &mut BTreeSet<PathBuf>, verified: &BTreeSet<PathBuf>) {
        kept.extend(
            self.folders
                .iter()
                .filter(|(path, folder)| {
                    !folder.complete()
                        && (self.pending_folder_key(path, folder).is_some()
                            || self.pending_name(folder).is_some())
                })
                .map(|(path, _)| path.clone()),
        );
        let mut unknown_name = false;
        let mut incomplete_names = BTreeSet::new();
        let mut incomplete_keys = BTreeSet::new();
        for (path, folder) in &self.folders {
            if kept.contains(path) || !folder.complete() {
                if let Some(key) = self.pending_folder_key(path, folder) {
                    incomplete_keys.insert(key);
                }
                if let Some(name) = folder.name {
                    incomplete_names.insert(name);
                } else {
                    unknown_name = true;
                }
            }
        }
        for (path, folder) in &self.folders {
            if !verified.contains(path)
                && (self
                    .pending_name(folder)
                    .is_some_and(|id| unknown_name || incomplete_names.contains(&id))
                    || self
                        .pending_folder_key(path, folder)
                        .is_some_and(|id| incomplete_keys.contains(&id)))
            {
                kept.insert(path.clone());
            }
        }
    }

    fn pending_folder_key(&self, path: &Path, folder: &FolderEvidence) -> Option<SeriesId> {
        (!self.state.aliases.verified.contains(path))
            .then_some(folder.folder_id)
            .flatten()
            .filter(|id| self.state.protected.get(id) == Some(&None))
    }

    fn pending_name(&self, folder: &FolderEvidence) -> Option<SeriesId> {
        folder
            .name
            .filter(|id| self.state.protected.get(id) == Some(&None))
    }

    fn resolve_originals(&mut self) -> (BTreeSet<PathBuf>, BTreeSet<PathBuf>) {
        let mut by_series = BTreeMap::<_, Vec<_>>::new();
        for (path, id) in &self.state.aliases.pending {
            by_series.entry(*id).or_default().push(path);
        }
        let mut verified = BTreeSet::new();
        let mut kept = BTreeSet::new();
        let fully_observed = self.folders.values().all(FolderEvidence::complete);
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
            let mut books = BTreeSet::new();
            let mut matching = true;
            for path in &paths {
                if let Some(folder) = self.folders.get_mut(*path) {
                    folder.original.sort_unstable();
                    folder.observed.sort_unstable();
                    matching &= folder.found_on_disk && folder.original == folder.observed;
                    books.extend(folder.original.iter().copied());
                }
            }
            if matching && !books.is_empty() {
                if fully_observed
                    && books
                        .iter()
                        .all(|id| self.frequency.get(id) == self.original_frequency.get(id))
                {
                    verified.extend(paths.into_iter().cloned());
                } else if !fully_observed
                    && books
                        .iter()
                        .all(|id| self.frequency.get(id) <= self.original_frequency.get(id))
                {
                    kept.extend(paths.into_iter().cloned());
                }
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
            let keys = folder_key.into_iter().chain(folder.name);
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
                folder.name
            };
            filing.insert(path, ReplacementFiling { folder_id, named });
            read.extend(folder.deferred);
        }
        (filing, read)
    }
}

impl FolderEvidence {
    fn complete(&self) -> bool {
        !self.unreadable && self.observed.len().saturating_add(self.excluded) == self.listed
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
            book.named_series = filing.named.and_then(|id| self.names.get(&id).cloned());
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

#[cfg(test)]
mod tests {
    use super::*;

    const FORMER: &str = "a628e688-6224-87e6-8325-ec35e2974987";
    const BOOKS_OUT_OF_ORDER: [&str; 2] = [
        "de95dbc0-b4a5-80c4-9a4a-8d81e4acbe58",
        "a9874d5a-1607-8103-9c82-2ffaf786c06c",
    ];

    fn replacement_guarding(guarded: &[String]) -> String {
        let books = BOOKS_OUT_OF_ORDER.map(|book| book.parse().unwrap());
        let guarded = guarded
            .iter()
            .map(|id| (id.parse().unwrap(), None))
            .collect();
        replacement_id(FORMER.parse().unwrap(), &BTreeSet::from(books), &guarded)
            .unwrap()
            .to_string()
    }

    #[test]
    fn derives_a_replacement_id_from_the_former_id_and_the_book_ids_in_order() {
        assert_eq!(
            replacement_guarding(&[]),
            "6d9db338-d47a-8e95-9385-9b29658817d0"
        );
    }

    #[test]
    fn numbers_the_collisions_of_a_replacement_id_that_is_guarded() {
        let mut guarded = Vec::new();

        for _ in 0..=11 {
            guarded.push(replacement_guarding(&guarded));
        }

        assert_eq!(
            [1, 2, 11].map(|collisions| guarded[collisions].as_str()),
            [
                "8e796a08-473b-8c97-8b96-999ef4de42e1",
                "65e405d5-dfa2-8795-8ff9-f9b10adfe8e2",
                "099223e6-7821-8757-93d5-ba36604d98ed"
            ]
        );
    }
}
