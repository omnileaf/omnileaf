use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use crate::saturating_u32::saturating_u32;

/// The books an app answered for too late, which a scan reads after all others.
#[derive(Clone, Default)]
pub(crate) struct LateBooks(Arc<Mutex<Late>>);

#[derive(Default)]
struct Late {
    left_to_last: BTreeSet<PathBuf>,
    came_late_again: BTreeSet<PathBuf>,
}

impl LateBooks {
    pub(crate) fn met_before(books: BTreeSet<PathBuf>) -> Self {
        let late = Self::default();
        late.leave_to_last(books);
        late
    }

    pub(crate) fn leave_to_last(&self, books: impl IntoIterator<Item = PathBuf>) {
        self.late().left_to_last.extend(books);
    }

    pub(crate) fn is_left_to_last(&self, book: &Path) -> bool {
        self.late().left_to_last.contains(book)
    }

    /// Forgets those read or gone since they came late.
    pub(crate) fn keep_only(&self, to_read: BTreeSet<PathBuf>) {
        self.late().left_to_last = to_read;
    }

    /// Takes a book the app answered for, or let come late, from those left, so a check of it counts as one of any other book.
    pub(crate) fn note_read(&self, book: &Path, has_come_late: bool) {
        let mut late = self.late();
        late.left_to_last.remove(book);
        if has_come_late {
            late.came_late_again.insert(book.to_path_buf());
        }
    }

    pub(crate) fn count_left_to_last(&self) -> u32 {
        saturating_u32(self.late().left_to_last.len())
    }

    pub(crate) fn not_read(&self) -> BTreeSet<PathBuf> {
        let late = self.late();
        late.left_to_last
            .union(&late.came_late_again)
            .cloned()
            .collect()
    }

    fn late(&self) -> MutexGuard<'_, Late> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
