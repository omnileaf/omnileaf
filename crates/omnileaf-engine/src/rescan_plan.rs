use std::{
    collections::{BTreeMap, BTreeSet, btree_map::Entry},
    path::{Path, PathBuf},
};

use omnileaf_db::catalog::{RescanBatch, ScannedBook, StoredFile};
use omnileaf_sync_proto::BookId;

use crate::{
    FileChanges, SkippedType,
    file_stamp::FileStamp,
    library_layout::{FoundBook, Layout},
    saturating_u32::saturating_u32,
    scan_target::Target,
    unread_books::UnreadBooks,
    unreadable_book::{UnreadableBook, warn_unreadable},
};

pub(crate) struct ToRead {
    pub(crate) found: FoundBook,
    pub(crate) known: Known,
}

pub(crate) enum Known {
    NotYet,
    Changed(KnownFile),
    DetailsUnread(KnownFile),
    Unverified(KnownFile),
}

pub(crate) struct KnownFile {
    book: BookId,
    location: PathBuf,
}

pub(crate) struct Plan {
    changes: FileChanges,
    unread: UnreadBooks,
    gone: Vec<PathBuf>,
    gone_books: BTreeMap<BookId, u32>,
    replacing_root: bool,
    observe_unchanged: bool,
    pub(crate) unchanged: Vec<(PathBuf, BookId)>,
}

pub(crate) struct ReadBook {
    pub(crate) book: Result<ScannedBook, UnreadableBook>,
    pub(crate) known: Known,
}

pub(crate) struct Finished {
    pub(crate) changes: FileChanges,
    pub(crate) skipped_types: Vec<SkippedType>,
    pub(crate) gone: Vec<PathBuf>,
}

impl Plan {
    pub(crate) fn new(
        target: &Target,
        layout: Layout,
        stored: Vec<StoredFile>,
        root_was_replaced: bool,
    ) -> (Self, Vec<ToRead>) {
        let replacing_root = root_was_replaced && stored.iter().any(|file| !file.rename_eligible);
        let mut stored: BTreeMap<PathBuf, StoredFile> = stored
            .into_iter()
            .map(|file| (file.location.clone(), file))
            .collect();
        let mut to_read = Vec::new();
        let mut plan = Self {
            changes: FileChanges {
                unreadable_folders: Some(saturating_u32(layout.unreadable_folders.len())),
                ..FileChanges::default()
            },
            unread: UnreadBooks::default(),
            gone: Vec::new(),
            gone_books: BTreeMap::new(),
            replacing_root,
            observe_unchanged: root_was_replaced,
            unchanged: Vec::new(),
        };
        for found in layout.books {
            to_read.extend(plan.compare(target, found, &mut stored));
        }
        let unread = relative_to(&target.folder, &layout.unreadable_folders);
        for (location, file) in stored {
            if !unread
                .iter()
                .any(|unreadable| location.starts_with(unreadable))
            {
                if plan.replacing_root && !file.rename_eligible {
                    plan.gone.push(location);
                } else {
                    plan.note_gone(location, file.book);
                }
            }
        }
        (plan, to_read)
    }

    pub(crate) fn sort(&mut self, read: Vec<ReadBook>, removed: &BTreeSet<BookId>) -> RescanBatch {
        let mut recording = RescanBatch {
            replacing_root: self.replacing_root,
            scope_named_joins: self.observe_unchanged,
            ..RescanBatch::default()
        };
        for ReadBook { book, known } in read {
            let book = match book {
                Ok(book) => book,
                Err(unread) if unread.is_hidden() => {
                    self.leave_out(known);
                    continue;
                }
                Err(unread) => {
                    self.unread.count(&unread);
                    continue;
                }
            };
            let id = BookId::local(&book.fingerprint);
            if removed.contains(&id) {
                self.leave_out(known);
                continue;
            }
            match known {
                Known::Unverified(previous) => {
                    if previous.book != id {
                        one_more(&mut self.changes.updated);
                        recording.displaced.push(previous.book);
                    }
                    recording.scanned.push(book);
                }
                Known::DetailsUnread(kept) if kept.book == id => recording.scanned.push(book),
                Known::Changed(previous) | Known::DetailsUnread(previous) => {
                    one_more(&mut self.changes.updated);
                    if previous.book != id {
                        recording.replaced.push((previous.book, id));
                    }
                    recording.scanned.push(book);
                }
                Known::NotYet if self.take_gone(id) => {
                    one_more(&mut self.changes.moved);
                    recording.moved.push(book);
                }
                Known::NotYet => {
                    one_more(&mut self.changes.added);
                    recording.scanned.push(book);
                }
            }
        }
        recording
    }

    pub(crate) fn finish(self) -> Finished {
        Finished {
            changes: FileChanges {
                unreadable_books: Some(self.unread.unreadable),
                unsupported_books: Some(self.unread.unsupported),
                ..self.changes
            },
            skipped_types: self.unread.skipped.into(),
            gone: self.gone,
        }
    }

    pub(crate) fn gone(&self) -> &[PathBuf] {
        &self.gone
    }

    pub(crate) fn keep_pending(&mut self, folders: &BTreeSet<PathBuf>) {
        self.gone
            .retain(|file| !folders.contains(crate::placement::series_location(file)));
    }

    fn compare(
        &mut self,
        target: &Target,
        found: FoundBook,
        stored: &mut BTreeMap<PathBuf, StoredFile>,
    ) -> Option<ToRead> {
        let location = match found.path.strip_prefix(&target.folder) {
            Ok(location) => location.to_path_buf(),
            Err(outside) => {
                self.unread.count(&outside.into());
                return None;
            }
        };
        let known = stored.remove(&location);
        match FileStamp::read(&target.storage, &found.path) {
            Ok(stamp) => {
                let unchanged = if self.observe_unchanged {
                    known
                        .as_ref()
                        .map(|file| (file.location.clone(), file.book))
                } else {
                    None
                };
                if let Some(known) = Known::of(known, location, stamp, self.replacing_root) {
                    Some(ToRead { found, known })
                } else {
                    if let Some(file) = unchanged {
                        self.unchanged.push(file);
                    }
                    None
                }
            }
            Err(error) => {
                warn_unreadable(&found, &error);
                self.unread.count(&error);
                None
            }
        }
    }

    fn leave_out(&mut self, hidden: Known) {
        match hidden {
            Known::Changed(file) | Known::DetailsUnread(file) => {
                self.note_gone(file.location, file.book);
            }
            Known::Unverified(file) => self.gone.push(file.location),
            Known::NotYet => {}
        }
    }

    fn note_gone(&mut self, location: PathBuf, book: BookId) {
        let files = self.gone_books.entry(book).or_insert(0);
        *files = files.saturating_add(1);
        self.gone.push(location);
    }

    fn take_gone(&mut self, book: BookId) -> bool {
        let Entry::Occupied(mut files) = self.gone_books.entry(book) else {
            return false;
        };
        let left = files.get().saturating_sub(1);
        if left == 0 {
            files.remove();
        } else {
            files.insert(left);
        }
        true
    }
}

impl Known {
    fn of(
        stored: Option<StoredFile>,
        location: PathBuf,
        stamp: FileStamp,
        substituted: bool,
    ) -> Option<Self> {
        let Some(file) = stored else {
            return Some(Self::NotYet);
        };
        let known = KnownFile {
            book: file.book,
            location,
        };
        if substituted && !file.rename_eligible {
            return Some(Self::Unverified(known));
        }
        if FileStamp::from(&file) != stamp {
            return Some(Self::Changed(known));
        }
        (!file.has_details || !file.rename_eligible).then_some(Self::DetailsUnread(known))
    }
}

impl From<&StoredFile> for FileStamp {
    fn from(file: &StoredFile) -> Self {
        Self {
            size_bytes: file.size_bytes,
            modified_at_ms: file.modified_at_ms,
        }
    }
}

fn relative_to(folder: &Path, paths: &[PathBuf]) -> Vec<PathBuf> {
    paths
        .iter()
        .filter_map(|path| path.strip_prefix(folder).ok())
        .map(Path::to_path_buf)
        .collect()
}

fn one_more(count: &mut Option<u32>) {
    *count = Some(count.unwrap_or(0).saturating_add(1));
}
