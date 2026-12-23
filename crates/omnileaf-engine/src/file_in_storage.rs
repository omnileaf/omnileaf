use std::{
    io,
    path::PathBuf,
    sync::{Arc, Weak},
};

use omnileaf_formats::{Book, FormatError, Limits, Storage, open_book_in};
use omnileaf_sync_proto::{BookId, Fingerprint};

pub(crate) struct FileInStorage {
    pub(crate) storage: Arc<dyn Storage>,
    pub(crate) path: PathBuf,
}

pub(crate) enum CoverAccess {
    Stale,
    Current(Option<FileInStorage>),
}

pub(crate) struct FileSource {
    storage: Weak<dyn Storage>,
    path: PathBuf,
}

impl PartialEq for FileSource {
    fn eq(&self, other: &Self) -> bool {
        self.path == other.path && self.storage.ptr_eq(&other.storage)
    }
}

impl FileSource {
    pub(crate) fn is_at(&self, file: &FileInStorage) -> bool {
        self.path == file.path
    }

    pub(crate) fn matches(&self, file: &FileInStorage) -> bool {
        self.path == file.path && self.storage.ptr_eq(&Arc::downgrade(&file.storage))
    }
}

impl FileInStorage {
    pub(crate) fn source(&self) -> FileSource {
        FileSource {
            storage: Arc::downgrade(&self.storage),
            path: self.path.clone(),
        }
    }

    pub(crate) fn holds(&self, book: BookId) -> bool {
        self.open(Some(book)).is_ok()
    }

    pub(crate) fn has_fingerprint(&self, fingerprint: Fingerprint) -> bool {
        open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())
            .and_then(|mut book| book.fingerprint())
            .is_ok_and(|found| found == fingerprint)
    }

    pub(crate) fn open(&self, expected: Option<BookId>) -> Result<Book, FormatError> {
        let mut book = open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())?;
        if let Some(expected) = expected
            && !is_the_book(&mut book, expected)?
        {
            return Err(FormatError::Read {
                path: self.path.clone(),
                source: io::Error::new(
                    io::ErrorKind::InvalidData,
                    "the file no longer holds the catalog book",
                ),
            });
        }
        Ok(book)
    }
}

/// A split book's ID also stands for its pages, so only a file whose fingerprint alone names another book is digested.
fn is_the_book(book: &mut Book, expected: BookId) -> Result<bool, FormatError> {
    let fingerprint = book.fingerprint()?;
    if BookId::local(&fingerprint) == expected {
        return Ok(true);
    }
    Ok(book.pages_digest().is_ok_and(|content| {
        BookId::split(&fingerprint, &content).is_ok_and(|split| split == expected)
    }))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use omnileaf_formats::{LocalStorage, fingerprint_book, pages_digest};
    use omnileaf_testkit::{Compression, ScratchFolder, colliding_books};

    use super::*;

    #[test]
    fn holds_a_split_book_only_when_its_pages_are_the_split_s_content() {
        let scratch = ScratchFolder::new("file-holds-split");
        let books = colliding_books(Compression::Stored).unwrap();
        let paths = [0, 1].map(|content| {
            let path = scratch.path().join(format!("v0{content}.cbz"));
            fs::write(&path, &books[content]).unwrap();
            path
        });
        let fingerprint = fingerprint_book(&paths[0]).unwrap();
        let [first, second] = paths.clone().map(|path| pages_digest(&path).unwrap());
        let file = FileInStorage {
            storage: Arc::new(LocalStorage),
            path: paths[1].clone(),
        };

        let held = [
            BookId::local(&fingerprint),
            BookId::split(&fingerprint, &second).unwrap(),
            BookId::split(&fingerprint, &first).unwrap(),
        ]
        .map(|book| file.holds(book));

        assert_eq!(held, [true, true, false]);
    }
}
