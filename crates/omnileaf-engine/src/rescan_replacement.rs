use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
};

use omnileaf_db::catalog::{ReplacementFolderAliases, ScannedBook, StoredFile};
use omnileaf_sync_proto::{BookId, KeyError, SeriesId};

use crate::{
    library_layout::Layout, placement::series_location, rescan_plan::ReadBook, scan_target::Target,
};

pub(crate) struct ReplacementScan {
    folders: BTreeMap<PathBuf, Candidate>,
    protected: BTreeMap<SeriesId, Option<SeriesId>>,
    verified: BTreeSet<PathBuf>,
    deferred: Vec<ReadBook>,
    seen: BTreeSet<BookId>,
    duplicates: BTreeSet<BookId>,
}

#[derive(Default)]
struct Candidate {
    before: BTreeSet<BookId>,
    previous_files: usize,
    current_files: usize,
    read: Vec<ReadBook>,
}

pub(crate) struct ReplacementFiles {
    pub(crate) verified: Vec<PathBuf>,
    pub(crate) bindings: Vec<(SeriesId, SeriesId)>,
    pub(crate) read: Vec<ReadBook>,
}

impl ReplacementScan {
    pub(crate) fn new(
        aliases: ReplacementFolderAliases,
        protected: BTreeMap<SeriesId, Option<SeriesId>>,
        target: &Target,
        layout: &Layout,
        stored: &[StoredFile],
    ) -> Self {
        let unreadable: Vec<_> = layout
            .unreadable_folders
            .iter()
            .filter_map(|path| path.strip_prefix(&target.folder).ok())
            .collect();
        let mut folders: BTreeMap<_, Candidate> = aliases
            .pending
            .into_iter()
            .filter(|path| {
                !unreadable
                    .iter()
                    .any(|unreadable| path.starts_with(unreadable) || unreadable.starts_with(path))
            })
            .map(|path| (path, Candidate::default()))
            .collect();
        for file in stored.iter().filter(|file| !file.rename_eligible) {
            if let Some(candidate) = folders.get_mut(series_location(&file.location)) {
                candidate.before.insert(file.book);
                candidate.previous_files = candidate.previous_files.saturating_add(1);
            }
        }
        for book in &layout.books {
            if let Ok(location) = book.path.strip_prefix(&target.folder)
                && let Some(candidate) = folders.get_mut(series_location(location))
            {
                candidate.current_files = candidate.current_files.saturating_add(1);
            }
        }
        folders.retain(|_, candidate| {
            !candidate.before.is_empty()
                && candidate.before.len() == candidate.previous_files
                && candidate.before.len() == candidate.current_files
        });
        let seen = if folders.is_empty() {
            BTreeSet::new()
        } else {
            stored
                .iter()
                .filter(|file| file.rename_eligible)
                .map(|file| file.book)
                .collect()
        };
        Self {
            folders,
            protected,
            verified: aliases.verified,
            deferred: Vec::new(),
            seen,
            duplicates: BTreeSet::new(),
        }
    }

    pub(crate) fn defer(
        &mut self,
        read: Vec<ReadBook>,
        removed: &BTreeSet<BookId>,
    ) -> Vec<ReadBook> {
        let mut ordinary = Vec::new();
        for mut entry in read {
            if let Ok(book) = &mut entry.book {
                let id = BookId::local(&book.fingerprint);
                if !removed.contains(&id) && self.needs_evidence(book, id) {
                    if let Some(candidate) =
                        self.folders.get_mut(series_location(&book.file.location))
                    {
                        candidate.read.push(entry);
                    } else {
                        self.deferred.push(entry);
                    }
                    continue;
                }
                self.apply_bindings(book);
            }
            ordinary.push(entry);
        }
        ordinary
    }

    fn needs_evidence(&mut self, book: &ScannedBook, id: BookId) -> bool {
        if !self.folders.is_empty() && !self.seen.insert(id) {
            self.duplicates.insert(id);
        }
        self.folders
            .contains_key(series_location(&book.file.location))
            || self.unbound_keys(book).next().is_some()
    }

    fn keys(&self, book: &ScannedBook) -> impl Iterator<Item = SeriesId> {
        let folder = (!self.verified.contains(series_location(&book.file.location)))
            .then(|| book.series.id());
        folder.into_iter().chain(
            book.named_series
                .as_ref()
                .map(omnileaf_db::catalog::NamedSeries::id),
        )
    }

    fn unbound_keys(&self, book: &ScannedBook) -> impl Iterator<Item = SeriesId> {
        self.keys(book)
            .filter(|id| self.protected.get(id) == Some(&None))
    }

    fn apply_bindings(&self, book: &mut ScannedBook) {
        if !self.verified.contains(series_location(&book.file.location))
            && let Some(Some(id)) = self.protected.get(&book.series.id())
        {
            book.series.use_replacement_id(*id);
        }
        if let Some(named) = &mut book.named_series
            && let Some(Some(id)) = self.protected.get(&named.id())
        {
            named.use_replacement_id(*id);
        }
    }

    pub(crate) fn finish(mut self) -> Result<ReplacementFiles, KeyError> {
        let mut verified = Vec::new();
        for (path, mut candidate) in std::mem::take(&mut self.folders) {
            let found = read_books(&candidate.read)
                .map(|book| BookId::local(&book.fingerprint))
                .collect::<BTreeSet<_>>();
            if found == candidate.before && found.is_disjoint(&self.duplicates) {
                self.verified.insert(path.clone());
                verified.push(path);
                for book in candidate
                    .read
                    .iter_mut()
                    .filter_map(|entry| entry.book.as_mut().ok())
                {
                    book.named_series = None;
                }
            }
            self.deferred.append(&mut candidate.read);
        }
        let mut membership = BTreeMap::<SeriesId, BTreeSet<BookId>>::new();
        for book in read_books(&self.deferred) {
            for id in self.unbound_keys(book) {
                membership
                    .entry(id)
                    .or_default()
                    .insert(BookId::local(&book.fingerprint));
            }
        }
        let mut bindings = Vec::new();
        for (former, books) in membership {
            let mut evidence = vec!["\0replacement".to_owned()];
            evidence.extend(books.iter().map(ToString::to_string));
            let replacement = SeriesId::folder(&former.to_string(), &evidence)?;
            self.protected.insert(former, Some(replacement));
            bindings.push((former, replacement));
        }
        let mut read = std::mem::take(&mut self.deferred);
        for book in read.iter_mut().filter_map(|entry| entry.book.as_mut().ok()) {
            self.apply_bindings(book);
        }
        Ok(ReplacementFiles {
            verified,
            bindings,
            read,
        })
    }
}

fn read_books(read: &[ReadBook]) -> impl Iterator<Item = &ScannedBook> {
    read.iter().filter_map(|entry| entry.book.as_ref().ok())
}
