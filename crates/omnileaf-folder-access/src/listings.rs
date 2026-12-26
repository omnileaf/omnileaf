use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

use crate::Document;

/// Folder listings by folder, which let the least recently used listing go first once they hold more documents than there is room for.
#[derive(Debug)]
pub(crate) struct Listings {
    room: usize,
    held: usize,
    uses: u64,
    by_folder: BTreeMap<PathBuf, (u64, Vec<Document>)>,
    by_use: BTreeMap<u64, PathBuf>,
}

impl Listings {
    pub(crate) fn with_room(room: usize) -> Self {
        Self {
            room,
            held: 0,
            uses: 0,
            by_folder: BTreeMap::new(),
            by_use: BTreeMap::new(),
        }
    }

    pub(crate) fn get(&mut self, folder: &Path) -> Option<&[Document]> {
        let now = self.next_use();
        let (used, documents) = self.by_folder.get_mut(folder)?;
        self.by_use.remove(used);
        *used = now;
        self.by_use.insert(now, folder.to_path_buf());
        Some(documents)
    }

    pub(crate) fn contains(&self, folder: &Path) -> bool {
        self.by_folder.contains_key(folder)
    }

    pub(crate) fn insert(&mut self, folder: PathBuf, documents: Vec<Document>) {
        self.remove(&folder);
        let now = self.next_use();
        self.held += documents.len();
        self.by_use.insert(now, folder.clone());
        self.by_folder.insert(folder, (now, documents));
        while self.held > self.room && self.by_use.len() > 1 {
            let Some((_, oldest)) = self.by_use.pop_first() else {
                break;
            };
            if let Some((_, documents)) = self.by_folder.remove(&oldest) {
                self.held -= documents.len();
            }
        }
    }

    /// Puts what `document` says now in place of what the folder's listing says of it.
    pub(crate) fn replace(&mut self, folder: &Path, document: Document) {
        if let Some((_, documents)) = self.by_folder.get_mut(folder)
            && let Some(kept) = documents.iter_mut().find(|kept| kept.id == document.id)
        {
            *kept = document;
        }
    }

    pub(crate) fn remove(&mut self, folder: &Path) {
        if let Some((used, documents)) = self.by_folder.remove(folder) {
            self.by_use.remove(&used);
            self.held -= documents.len();
        }
    }

    fn next_use(&mut self) -> u64 {
        self.uses += 1;
        self.uses
    }

    pub(crate) fn clear(&mut self) {
        self.held = 0;
        self.by_folder.clear();
        self.by_use.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DocumentId;

    fn documents(count: usize) -> Vec<Document> {
        (0..count)
            .map(|n| Document {
                id: DocumentId::new(format!("doc-{n}")),
                name: format!("{n}.cbz"),
                is_folder: false,
                size: Some(1),
                modified_ms: Some(1),
            })
            .collect()
    }

    fn held(listings: &mut Listings, folders: &[&str]) -> Vec<bool> {
        folders
            .iter()
            .map(|folder| listings.get(Path::new(folder)).is_some())
            .collect()
    }

    #[test]
    fn lets_the_least_recently_used_listing_go_first_once_they_hold_too_many_documents() {
        let mut listings = Listings::with_room(3);
        for folder in ["a", "b", "c"] {
            listings.insert(folder.into(), documents(1));
        }
        listings.get(Path::new("a"));

        listings.insert("d".into(), documents(1));

        assert_eq!(
            held(&mut listings, &["a", "b", "c", "d"]),
            [true, false, true, true]
        );
    }

    #[test]
    fn keeps_a_listing_larger_than_the_room_on_its_own() {
        let mut listings = Listings::with_room(3);
        listings.insert("a".into(), documents(1));

        listings.insert("big".into(), documents(5));

        assert_eq!(held(&mut listings, &["a", "big"]), [false, true]);
    }

    #[test]
    fn counts_a_folder_listed_again_once() {
        let mut listings = Listings::with_room(3);
        listings.insert("a".into(), documents(2));
        listings.insert("a".into(), documents(2));

        listings.insert("b".into(), documents(1));

        assert_eq!(held(&mut listings, &["a", "b"]), [true, true]);
    }

    #[test]
    fn makes_room_again_for_a_listing_it_forgot() {
        let mut listings = Listings::with_room(2);
        listings.insert("a".into(), documents(2));
        listings.remove(Path::new("a"));

        listings.insert("b".into(), documents(2));

        assert_eq!(held(&mut listings, &["a", "b"]), [false, true]);
    }
}
