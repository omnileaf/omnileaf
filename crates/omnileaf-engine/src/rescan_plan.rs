use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
};

use omnileaf_db::catalog::{
    BookFile, BookIdentities, MovesSoFar, RefiledBook, RenumberedBook, ReplacedFile, RescanBatch,
    ScannedBook, ScannedPlacement, StoredFile, UnreadFile, UnreadFiles,
};
use omnileaf_sync_proto::BookId;

use crate::{
    FileChanges, SkippedType,
    book_reader::BOOKS_PER_BATCH,
    file_stamp::FileStamp,
    late_books::LateBooks,
    library_layout::{BookForm, FoundBook, Layout},
    saturating_u32::saturating_u32,
    scan_target::Target,
    unread_books::UnreadBooks,
    unreadable_book::{UnreadableBook, warn_unreadable},
};

pub(crate) struct ToRead {
    pub(crate) found: FoundBook,
    pub(crate) unread: UnreadFile,
    pub(crate) known: Known,
    /// What the library last knew of a file that no look has told changed from unchanged.
    pub(crate) stamp_before: Option<FileStamp>,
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

/// A file whose row names a book it may no longer hold.
struct FormerFile {
    location: PathBuf,
    state: FormerState,
    is_accounted_for: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FormerState {
    NotReadYet,
    HoldsAnother,
    Gone,
}

/// A book found at a new place before every former file of it was read.
struct FiledForNow {
    id: BookId,
    placement: ScannedPlacement,
    is_uncounted: bool,
}

impl ToRead {
    /// A book whose size and date only reading it can tell.
    const fn unstamped(found: FoundBook, known: Known) -> Self {
        Self {
            unread: found.form.unread(),
            found,
            known,
            stamp_before: None,
        }
    }
}

#[derive(Default)]
pub(crate) struct Plan {
    changes: FileChanges,
    unread: UnreadBooks,
    pub(crate) unreadable_told: Arc<AtomicU32>,
    gone: Vec<PathBuf>,
    former_files: BTreeMap<BookId, Vec<FormerFile>>,
    filed_for_now: Vec<FiledForNow>,
    replacing_root: bool,
    observe_unchanged: bool,
    pub(crate) unchanged: Vec<(PathBuf, BookId)>,
    held_back: VecDeque<ReadBook>,
    unread_files: UnreadFiles,
    first_found_now: BTreeSet<BookId>,
    not_held: BTreeSet<BookId>,
    arrived: BTreeSet<BookId>,
    unread_over: Vec<(BookId, UnreadFile)>,
    pub(crate) moves: MovesSoFar,
    pub(crate) late: LateBooks,
}

pub(crate) struct ReadBook {
    pub(crate) book: Result<ScannedBook, UnreadableBook>,
    pub(crate) known: Known,
}

pub(crate) struct Finished {
    pub(crate) changes: FileChanges,
    pub(crate) skipped_types: Vec<SkippedType>,
}

impl Plan {
    pub(crate) fn new(
        target: &Target,
        layout: Layout,
        stored: Vec<StoredFile>,
        root_was_replaced: bool,
        late: LateBooks,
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
            replacing_root,
            observe_unchanged: root_was_replaced,
            late,
            ..Self::default()
        };
        let mut still_held = BTreeSet::new();
        for found in layout.books {
            let stored_book = found
                .path
                .strip_prefix(&target.folder)
                .ok()
                .and_then(|location| stored.get(location))
                .map(|file| file.book);
            let read = plan.compare(target, found, &mut stored);
            match &read {
                Some(ToRead {
                    known: Known::Changed(file) | Known::DetailsUnread(file),
                    ..
                }) => {
                    plan.note_former(file.book, file.location.clone(), FormerState::NotReadYet);
                }
                Some(_) => {}
                None => still_held.extend(stored_book),
            }
            to_read.extend(read);
        }
        let unread = relative_to(&target.folder, &layout.unreadable_folders);
        for (location, file) in stored {
            if unread
                .iter()
                .any(|unreadable| location.starts_with(unreadable))
            {
                still_held.insert(file.book);
            } else if plan.replacing_root && !file.rename_eligible {
                plan.gone.push(location);
            } else {
                plan.note_gone(location, file.book);
            }
        }
        for book in still_held {
            plan.note_still_held(book);
        }
        (plan, to_read)
    }

    /// A plan for files read again after a rescan, which left the files given unread.
    pub(crate) fn settling_beside(unread_files: UnreadFiles) -> Self {
        Self {
            unread_files,
            ..Self::default()
        }
    }

    pub(crate) fn note_unread(&mut self, unread: UnreadFile) {
        self.unread_files.note(unread);
    }

    pub(crate) fn tell_unreadable(&self) {
        self.unreadable_told
            .store(self.unread.unreadable, Ordering::Relaxed);
    }

    pub(crate) const fn unread_files(&self) -> &UnreadFiles {
        &self.unread_files
    }

    /// Notes a changed file that could not be read, by the book its row names and what it would count as were its size not known.
    pub(crate) fn note_unread_over(&mut self, known: &Known, unread: UnreadFile) {
        if let Known::Changed(former) = known {
            self.unread_over.push((former.book, unread));
        }
    }

    pub(crate) fn note_arrived(&mut self, books: &BTreeSet<BookId>) {
        self.arrived.extend(books);
    }

    /// Counts a file that could not be read as one of unknown size once the book it held is found at another place, since files being renumbered may still be half written.
    pub(crate) fn note_half_written(&mut self) {
        for (former, unread) in std::mem::take(&mut self.unread_over) {
            if self.arrived.contains(&former) {
                self.note_unread(unread);
            }
        }
    }

    /// Remembers the books that this library had never held when this rescan first read them.
    pub(crate) fn note_first_found(&mut self, books: BTreeSet<BookId>) {
        self.first_found_now.extend(books);
    }

    /// Remembers the books read that no file of the library held, each of which counts as added once however many files hold it.
    pub(crate) fn note_not_held(&mut self, books: BTreeSet<BookId>) {
        self.not_held.extend(books);
    }

    /// Lists the files read as another book than the one each row names.
    pub(crate) fn replaced_files(
        &self,
        read: &[ReadBook],
        removed: &BTreeSet<BookId>,
        identities: &BookIdentities,
    ) -> Vec<ReplacedFile> {
        read.iter()
            .filter_map(|read| read.replacement(removed, identities, &self.first_found_now))
            .collect()
    }

    /// Sets aside the new book of each file named until every file is read, since the book it replaces may still turn up at a path not read yet.
    pub(crate) fn hold_back(
        &mut self,
        read: Vec<ReadBook>,
        waiting: &BTreeSet<PathBuf>,
        identities: &mut BookIdentities,
    ) -> Vec<ReadBook> {
        let (held_back, ready): (Vec<_>, Vec<_>) = read.into_iter().partition(|read| {
            read.book
                .as_ref()
                .is_ok_and(|book| waiting.contains(&book.file.location))
        });
        for book in held_back.iter().filter_map(|read| read.book.as_ref().ok()) {
            identities.hold_back(&book.file);
        }
        self.held_back.extend(held_back);
        ready
    }

    /// Puts the files of each replaced book together, so that all of them are replaced in one batch.
    pub(crate) fn order_held_back(&mut self) {
        self.held_back
            .make_contiguous()
            .sort_by_key(|read| read.known.book());
    }

    pub(crate) fn take_held_back(&mut self) -> Vec<ReadBook> {
        let mut batch: Vec<ReadBook> = Vec::new();
        while let Some(next) = self.held_back.pop_front() {
            let starts_another_book = batch
                .last()
                .is_some_and(|last| last.known.book() != next.known.book());
            if batch.len() >= BOOKS_PER_BATCH && starts_another_book {
                self.held_back.push_front(next);
                break;
            }
            batch.push(next);
        }
        batch
    }

    /// Notes for each file read which held a book before whether it still does, so far as the read tells.
    pub(crate) fn note_former_files_read(
        &mut self,
        read: &[ReadBook],
        removed: &BTreeSet<BookId>,
        identities: &BookIdentities,
    ) {
        for ReadBook { book, known } in read {
            let (Known::Changed(former) | Known::DetailsUnread(former)) = known else {
                continue;
            };
            let still_holds_it = match book {
                Ok(book) => {
                    let id = identities.of(&book.fingerprint, &book.file);
                    id == former.book && !removed.contains(&id)
                }
                Err(unread) => !unread.is_hidden(),
            };
            if still_holds_it {
                self.note_still_held(former.book);
            } else if let Some(file) = self
                .former_files
                .get_mut(&former.book)
                .into_iter()
                .flatten()
                .find(|file| file.location == former.location)
            {
                file.state = FormerState::HoldsAnother;
            }
        }
    }

    /// Accounts for one former file in that state by the place its book was found at, so that no further copy of the book counts as moved from it.
    fn moved_from(&mut self, book: BookId, state: FormerState) -> bool {
        let former = self
            .former_files
            .get_mut(&book)
            .into_iter()
            .flatten()
            .find(|file| file.state == state && !file.is_accounted_for);
        former.is_some_and(|file| {
            file.is_accounted_for = true;
            true
        })
    }

    fn has_former_files(&self, book: BookId) -> bool {
        self.former_files.contains_key(&book)
    }

    /// Leaves a book only the former files that are gone, since one it still has in place shows that it did not move from the others.
    fn note_still_held(&mut self, book: BookId) {
        if let Some(files) = self.former_files.get_mut(&book) {
            files.retain(|file| file.state == FormerState::Gone);
        }
    }

    fn waits_for_a_former_file(&self, book: BookId) -> bool {
        self.former_files.get(&book).is_some_and(|files| {
            files
                .iter()
                .any(|file| file.state == FormerState::NotReadYet)
        })
    }

    fn files_left_by(&self, book: BookId) -> BTreeSet<PathBuf> {
        self.former_files
            .get(&book)
            .into_iter()
            .flatten()
            .filter(|file| file.state != FormerState::NotReadYet)
            .map(|file| file.location.clone())
            .collect()
    }

    /// Files a book by where it was found now if every other file left it, and looks again later if one is not read yet.
    fn renumber(&mut self, id: BookId, book: ScannedBook, is_uncounted: bool) -> RenumberedBook {
        if self.waits_for_a_former_file(id) {
            self.filed_for_now.push(FiledForNow {
                id,
                placement: book.clone().into_parts().0,
                is_uncounted,
            });
        }
        RenumberedBook {
            book,
            left: self.files_left_by(id),
        }
    }

    fn take_books_to_refile(&mut self) -> Vec<RefiledBook> {
        let (waiting, ready): (Vec<_>, Vec<_>) = std::mem::take(&mut self.filed_for_now)
            .into_iter()
            .partition(|filed| self.waits_for_a_former_file(filed.id));
        self.filed_for_now = waiting;
        ready
            .into_iter()
            .map(|filed| {
                if filed.is_uncounted && self.moved_from(filed.id, FormerState::HoldsAnother) {
                    one_more(&mut self.changes.moved);
                }
                RefiledBook {
                    id: filed.id,
                    left: self.files_left_by(filed.id),
                    placement: filed.placement,
                }
            })
            .collect()
    }

    pub(crate) fn sort(
        &mut self,
        read: Vec<ReadBook>,
        removed: &BTreeSet<BookId>,
        identities: BookIdentities,
    ) -> RescanBatch {
        let mut recording = RescanBatch {
            replacing_root: self.replacing_root,
            scope_named_joins: self.observe_unchanged,
            unread: self.unread_files.clone(),
            refiled: self.take_books_to_refile(),
            moves: self.moves.clone(),
            ..RescanBatch::default()
        };
        recording.replaced = self.replaced_files(&read, removed, &identities);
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
            let id = identities.of(&book.fingerprint, &book.file);
            if removed.contains(&id) {
                self.leave_out(known);
                continue;
            }
            if book.details.is_none() && known.keeps(id) {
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
                    if previous.book != id && self.has_former_files(id) {
                        let _ = self.moved_from(id, FormerState::HoldsAnother)
                            || self.moved_from(id, FormerState::Gone);
                        recording.renumbered.push(self.renumber(id, book, false));
                    } else {
                        recording.scanned.push(book);
                    }
                }
                Known::NotYet if self.moved_from(id, FormerState::Gone) => {
                    one_more(&mut self.changes.moved);
                    recording.moved.push(book);
                }
                Known::NotYet if self.has_former_files(id) => {
                    let is_moved = self.moved_from(id, FormerState::HoldsAnother);
                    if is_moved {
                        one_more(&mut self.changes.moved);
                    }
                    recording
                        .renumbered
                        .push(self.renumber(id, book, !is_moved));
                }
                Known::NotYet => {
                    if self.not_held.remove(&id) {
                        one_more(&mut self.changes.added);
                    }
                    recording.scanned.push(book);
                }
            }
        }
        recording.identities = identities;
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
        }
    }

    pub(crate) fn take_gone_files(&mut self) -> Vec<PathBuf> {
        std::mem::take(&mut self.gone)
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
        let is_asked_for_last = known.is_none() || self.late.is_left_to_last(&found.path);
        if is_asked_for_last && can_only_be_opened(target, &found) {
            return Some(self.told_by_reading(found, known, location));
        }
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
                    Some(ToRead {
                        found,
                        unread: UnreadFile::OfSize(stamp.size_bytes),
                        known,
                        stamp_before: None,
                    })
                } else {
                    if let Some(file) = unchanged {
                        self.unchanged.push(file);
                    }
                    None
                }
            }
            Err(error) if error.is_refused() => Some(self.told_by_reading(found, known, location)),
            Err(error) if error.has_timed_out() => {
                self.late.leave_to_last([found.path.clone()]);
                Some(self.told_by_reading(found, known, location))
            }
            Err(error) => {
                warn_unreadable(&found, &error);
                self.unread.count(&error);
                self.note_unread(found.form.unread());
                None
            }
        }
    }

    /// A file no look has told anything of, which hands nothing over when the folder may be another than before.
    fn told_by_reading(
        &self,
        found: FoundBook,
        stored: Option<StoredFile>,
        location: PathBuf,
    ) -> ToRead {
        let Some(file) = stored else {
            return ToRead::unstamped(found, Known::NotYet);
        };
        let former = KnownFile {
            book: file.book,
            location,
        };
        if self.replacing_root && !file.rename_eligible {
            return ToRead::unstamped(found, Known::Unverified(former));
        }
        ToRead {
            stamp_before: Some(FileStamp::from(&file)),
            ..ToRead::unstamped(found, Known::Changed(former))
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
        self.note_former(book, location.clone(), FormerState::Gone);
        self.gone.push(location);
    }

    fn note_former(&mut self, book: BookId, location: PathBuf, state: FormerState) {
        let files = self.former_files.entry(book).or_default();
        if let Some(file) = files.iter_mut().find(|file| file.location == location) {
            file.state = state;
        } else {
            files.push(FormerFile {
                location,
                state,
                is_accounted_for: false,
            });
        }
    }
}

impl ReadBook {
    /// The book read, when the library does not list it at that place yet.
    pub(crate) fn arrival(&self, identities: &BookIdentities) -> Option<BookId> {
        let book = self.book.as_ref().ok()?;
        let id = identities.of(&book.fingerprint, &book.file);
        (self.known.book() != Some(id)).then_some(id)
    }

    fn replacement(
        &self,
        removed: &BTreeSet<BookId>,
        identities: &BookIdentities,
        first_found_now: &BTreeSet<BookId>,
    ) -> Option<ReplacedFile> {
        let (Ok(book), Known::Changed(previous) | Known::DetailsUnread(previous)) =
            (&self.book, &self.known)
        else {
            return None;
        };
        let id = identities.of(&book.fingerprint, &book.file);
        (id != previous.book && !removed.contains(&id)).then(|| ReplacedFile {
            root: book.file.root,
            location: book.file.location.clone(),
            previous: previous.book,
            book: id,
            is_first_found_now: first_found_now.contains(&id),
        })
    }
}

impl Known {
    const fn book(&self) -> Option<BookId> {
        match self {
            Self::NotYet => None,
            Self::Changed(file) | Self::DetailsUnread(file) | Self::Unverified(file) => {
                Some(file.book)
            }
        }
    }

    /// Whether the file still holds the book its row names, which then keeps all it has until its details can be read.
    fn keeps(&self, book: BookId) -> bool {
        matches!(self, Self::Changed(file) | Self::DetailsUnread(file) if file.book == book)
    }

    /// Tells an unchanged file by what reading it told, when no look at it did.
    pub(crate) fn compared_once_read(
        self,
        stamp_before: Option<FileStamp>,
        read: &Result<ScannedBook, UnreadableBook>,
    ) -> Self {
        match (self, read) {
            (Self::Changed(file), Ok(book)) if stamp_before == Some((&book.file).into()) => {
                Self::DetailsUnread(file)
            }
            (known, _) => known,
        }
    }

    pub(crate) const fn settling(book: BookId, location: PathBuf) -> Self {
        Self::Changed(KnownFile { book, location })
    }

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

impl From<&BookFile> for FileStamp {
    fn from(file: &BookFile) -> Self {
        Self {
            size_bytes: file.size_bytes,
            modified_at_ms: file.modified_at_ms,
        }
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

/// Whether nothing but opening the file tells its size or date, which a slow app may take long over.
fn can_only_be_opened(target: &Target, found: &FoundBook) -> bool {
    (found.form == BookForm::FileOfUnlistedSize || !target.storage.tells_details(&found.path))
        && matches!(target.storage.details_now(&found.path), Ok(None))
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

#[cfg(test)]
mod identity_sequences;

#[cfg(test)]
mod tests {
    use omnileaf_db::{
        Config, Database,
        catalog::{
            BookDetails, BookFile, DigestFailure, FileToIdentify, NewRoot, NewSeries, RootId,
            RootKind, RootLocator, add_root, identify_books, record_identified_books,
            remove_book_files, remove_books_without_files,
        },
        store::{Store, reading_state},
    };
    use omnileaf_sync_proto::{ContentDigest, Fingerprint, ImageEntry, PagesDigest};
    use std::sync::Arc;

    use omnileaf_testkit::ScratchFolder;

    use super::*;
    use crate::SystemClock;

    const HOLDER: &str = "Sample Series 01/Volume 01.cbz";
    const SPLIT: &str = "Sample Series 02/Volume 01.cbz";
    const MOVED: &str = "Sample Series 03/Volume 01.cbz";

    #[tokio::test]
    async fn counts_a_split_book_found_in_another_place_as_moved() {
        assert_eq!(moved_split_book(false).await, (1, 0, Some(1)));
    }

    #[tokio::test]
    async fn counts_a_split_book_found_in_another_place_as_moved_once_its_holder_is_gone() {
        assert_eq!(moved_split_book(true).await, (1, 0, Some(1)));
    }

    #[tokio::test]
    async fn takes_no_reading_state_from_the_holder_when_a_provisional_copy_turns_out_different() {
        let folder = ScratchFolder::new("provisional-copy-split");
        let store = Store::new(
            Database::open(&Config {
                path: folder.path().join("library.sqlite"),
                backup_dir: folder.path().join("backups"),
                mmap_size_bytes: 0,
            })
            .unwrap(),
            SystemClock,
        );
        let root = store
            .database()
            .write(|transaction| {
                add_root(
                    transaction,
                    &NewRoot {
                        kind: RootKind::Linked,
                        locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                        added_at_ms: 0,
                    },
                )
            })
            .await
            .unwrap();
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        store
            .database()
            .write(move |transaction| {
                let identities =
                    identify_books(transaction, &to_identify(&first), |root, location, book| {
                        if location == Path::new(HOLDER) {
                            digest(root, location, book)
                        } else {
                            Err(DigestFailure::Unreachable)
                        }
                    })?;
                record_identified_books(transaction, &first, &identities)?;
                remove_book_files(transaction, root, &[PathBuf::from(HOLDER)])
            })
            .await
            .unwrap();
        let again = book(root, SPLIT);
        let holder = BookId::local(&again.fingerprint);
        store
            .write(move |writer| writer.set_position(holder, 3))
            .await
            .unwrap();
        let files = to_identify(std::slice::from_ref(&again));
        let identities = store
            .database()
            .read(move |connection| identify_books(connection, &files, digest))
            .await
            .unwrap();
        let taken = identities.of(&again.fingerprint, &again.file);
        let mut plan = Plan::default();

        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(again),
                known: Known::DetailsUnread(KnownFile {
                    book: holder,
                    location: PathBuf::from(SPLIT),
                }),
            }],
            &BTreeSet::new(),
            identities,
        );
        store
            .record_rescan_batch(recording, Arc::new(BTreeSet::new()))
            .await
            .unwrap();

        assert_ne!(taken, holder);
        assert_eq!(
            store
                .database()
                .read(move |connection| reading_state(connection, taken))
                .await
                .unwrap(),
            None
        );
    }

    #[tokio::test]
    async fn moves_a_holder_file_overwritten_by_a_split_s_content_to_that_split_with_no_state() {
        let overwritten = overwrite_the_holder_s_only_file(2).await;

        assert_eq!(overwritten, (Some(3), None, false, true));
    }

    #[tokio::test]
    async fn carries_the_holder_s_state_to_a_new_split_when_its_only_file_is_overwritten() {
        let overwritten = overwrite_the_holder_s_only_file(3).await;

        assert_eq!(overwritten, (Some(3), Some(3), false, true));
    }

    async fn overwrite_the_holder_s_only_file(
        content: u8,
    ) -> (Option<u32>, Option<u32>, bool, bool) {
        let folder = ScratchFolder::new("overwritten-holder-file");
        let store = Store::new(
            Database::open(&Config {
                path: folder.path().join("library.sqlite"),
                backup_dir: folder.path().join("backups"),
                mmap_size_bytes: 0,
            })
            .unwrap(),
            SystemClock,
        );
        let root = store
            .database()
            .write(|transaction| {
                add_root(
                    transaction,
                    &NewRoot {
                        kind: RootKind::Linked,
                        locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                        added_at_ms: 0,
                    },
                )
            })
            .await
            .unwrap();
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        store
            .database()
            .write(move |transaction| {
                let identities = identify_books(transaction, &to_identify(&first), digest)?;
                record_identified_books(transaction, &first, &identities)
            })
            .await
            .unwrap();
        let mut overwritten = book(root, HOLDER);
        overwritten.file.modified_at_ms = 1;
        let holder = BookId::local(&overwritten.fingerprint);
        let split = BookId::split(&overwritten.fingerprint, &pages(content)).unwrap();
        store
            .write(move |writer| writer.set_position(holder, 3))
            .await
            .unwrap();
        let files = to_identify(std::slice::from_ref(&overwritten));
        let identities = store
            .database()
            .read(move |connection| {
                identify_books(connection, &files, move |_, _, _| Ok(pages(content)))
            })
            .await
            .unwrap();
        let mut plan = Plan::default();
        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(overwritten),
                known: Known::Changed(KnownFile {
                    book: holder,
                    location: PathBuf::from(HOLDER),
                }),
            }],
            &BTreeSet::new(),
            identities,
        );

        store
            .record_rescan_batch(recording, Arc::new(BTreeSet::new()))
            .await
            .unwrap();

        store
            .database()
            .read(move |connection| {
                let holder_row: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM book WHERE id = ?1)",
                    [holder.as_bytes()],
                    |row| row.get(0),
                )?;
                let kept: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM kept_book_pages WHERE book_id = ?1)",
                    [holder.as_bytes()],
                    |row| row.get(0),
                )?;
                Ok((
                    reading_state(connection, holder)?.and_then(|state| state.position_page),
                    reading_state(connection, split)?.and_then(|state| state.position_page),
                    holder_row,
                    kept,
                ))
            })
            .await
            .unwrap()
    }

    async fn moved_split_book(holder_gone: bool) -> (usize, usize, Option<u32>) {
        let folder = ScratchFolder::new("split-book-moved");
        let database = Database::open(&Config {
            path: folder.path().join("library.sqlite"),
            backup_dir: folder.path().join("backups"),
            mmap_size_bytes: 0,
        })
        .unwrap();
        let root = database
            .write(|transaction| {
                add_root(
                    transaction,
                    &NewRoot {
                        kind: RootKind::Linked,
                        locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                        added_at_ms: 0,
                    },
                )
            })
            .await
            .unwrap();
        let first = vec![book(root, HOLDER), book(root, SPLIT)];
        let recorded = first.clone();
        database
            .write(move |transaction| {
                let identities = identify_books(transaction, &to_identify(&recorded), digest)?;
                record_identified_books(transaction, &recorded, &identities)
            })
            .await
            .unwrap();
        if holder_gone {
            database
                .write(move |transaction| {
                    let books = remove_book_files(transaction, root, &[PathBuf::from(HOLDER)])?;
                    remove_books_without_files(transaction, &books)
                })
                .await
                .unwrap();
        }
        let moved = book(root, MOVED);
        let files = to_identify(std::slice::from_ref(&moved));
        let identities = database
            .read(move |connection| identify_books(connection, &files, digest))
            .await
            .unwrap();
        let split = BookId::split(&moved.fingerprint, &pages(2)).unwrap();
        let mut plan = Plan::default();
        plan.note_gone(PathBuf::from(SPLIT), split);

        let recording = plan.sort(
            vec![ReadBook {
                book: Ok(moved),
                known: Known::NotYet,
            }],
            &BTreeSet::new(),
            identities,
        );

        (
            recording.moved.len(),
            recording.scanned.len(),
            plan.changes.moved,
        )
    }

    fn digest(_: RootId, location: &Path, _: &Fingerprint) -> Result<ContentDigest, DigestFailure> {
        match location.to_str() {
            Some(HOLDER) => Ok(pages(1)),
            Some(SPLIT | MOVED) => Ok(pages(2)),
            _ => Err(DigestFailure::Unreachable),
        }
    }

    fn pages(content: u8) -> ContentDigest {
        PagesDigest::from([content; 32]).into()
    }

    fn to_identify(books: &[ScannedBook]) -> Vec<FileToIdentify> {
        books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect()
    }

    fn book(root: RootId, location: &str) -> ScannedBook {
        ScannedBook {
            series: NewSeries::local(location.split('/').next().unwrap(), 0).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: 7,
                size: 100,
            }])
            .unwrap(),
            title: "Volume 01".to_owned(),
            added_at_ms: 0,
            page_count: 1,
            details: Some(BookDetails::default()),
            file: BookFile {
                root,
                location: PathBuf::from(location),
                size_bytes: 100,
                modified_at_ms: 0,
            },
            numbering: None,
            name_language: None,
        }
    }
}
