use std::{
    io,
    path::PathBuf,
    sync::{Arc, Weak},
};

use omnileaf_formats::{Book, FormatError, Limits, Storage, StoredFile, open_book_in};
use omnileaf_sync_proto::{BookId, Fingerprint};

use crate::{
    file_stamp::{FileStamp, page_bytes},
    network_share::CloudApp,
};

pub(crate) struct FileInStorage {
    pub(crate) storage: Arc<dyn Storage>,
    pub(crate) path: PathBuf,
    /// The app whose reads the file waits for, none for one the device holds.
    pub(crate) app: Option<CloudApp>,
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

    /// Whether the file holds the book or didn't come, which leaves what it holds open.
    pub(crate) fn may_hold(&self, book: BookId) -> bool {
        self.open(Some(book))
            .map_or_else(|error| error.has_timed_out(), |_| true)
    }

    pub(crate) fn has_fingerprint(&self, fingerprint: Fingerprint) -> bool {
        open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())
            .and_then(|mut book| book.fingerprint())
            .is_ok_and(|found| found == fingerprint)
    }

    pub(crate) fn open(&self, expected: Option<BookId>) -> Result<Book, FormatError> {
        let Some(expected) = expected else {
            return open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default());
        };
        self.open_as(expected)?.ok_or_else(|| FormatError::Read {
            path: self.path.clone(),
            source: io::Error::new(
                io::ErrorKind::InvalidData,
                "the file no longer holds the catalog book",
            ),
        })
    }

    /// Opens the file as a book, or answers nothing once it holds another one.
    pub(crate) fn open_as(&self, expected: BookId) -> Result<Option<Book>, FormatError> {
        let mut book = open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())?;
        Ok(is_the_book(&mut book, expected)?.then_some(book))
    }

    /// Whether the file of an opened book still has the size and date a scan found, or its size alone where only opening it would tell its date, which for a copy is when it was copied.
    pub(crate) fn is_as_scanned(
        &self,
        book: &Book,
        scanned: FileStamp,
    ) -> Result<bool, FormatError> {
        let unread = |source| FormatError::Read {
            path: self.path.clone(),
            source,
        };
        let now = match self.storage.details_now(&self.path).map_err(unread)? {
            Some(now) => now,
            None if self.storage.tells_details(&self.path) => {
                self.storage.details(&self.path).map_err(unread)?
            }
            None => {
                let size = book.file().map(StoredFile::size).transpose();
                return Ok(size
                    .map_err(unread)?
                    .is_none_or(|size| size == scanned.size_bytes));
            }
        };
        Ok(FileStamp::of(now, || Ok(page_bytes(book))).is_ok_and(|now| now == scanned))
    }
}

/// A split book's ID also stands for its pages, so only a file whose fingerprint alone names another book is digested.
fn is_the_book(book: &mut Book, expected: BookId) -> Result<bool, FormatError> {
    let fingerprint = book.fingerprint()?;
    if BookId::local(&fingerprint) == expected {
        return Ok(true);
    }
    match book.pages_digest() {
        Ok(content) => {
            Ok(BookId::split(&fingerprint, &content).is_ok_and(|split| split == expected))
        }
        Err(error) if error.has_timed_out() => Err(error),
        Err(_) => Ok(false),
    }
}

#[cfg(test)]
mod tests {
    use std::{fs, path::Path, time::SystemTime};

    use omnileaf_formats::{
        Details, Entry, LocalStorage, ServedFile, fingerprint_book, pages_digest,
    };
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
            app: None,
        };

        let held = [
            BookId::local(&fingerprint),
            BookId::split(&fingerprint, &second).unwrap(),
            BookId::split(&fingerprint, &first).unwrap(),
        ]
        .map(|book| file.holds(book));

        assert_eq!(held, [true, true, false]);
    }

    const BOOK_READS_AT_MOST: usize = 1000;

    /// Serves a book whose provider falls silent once `answered` reads are answered.
    #[derive(Debug)]
    struct SilentAfter {
        book: Vec<u8>,
        answered: usize,
    }

    #[derive(Debug)]
    struct SilentStorage(SilentAfter);

    impl ServedFile for SilentAfter {
        fn provider(&self) -> &'static str {
            "shelf.test"
        }

        fn size(&self) -> u64 {
            self.book.len() as u64
        }

        fn modified(&self) -> Option<SystemTime> {
            None
        }

        fn read_at(&mut self, offset: u64, buffer: &mut [u8]) -> io::Result<usize> {
            self.answered = self
                .answered
                .checked_sub(1)
                .ok_or(io::ErrorKind::TimedOut)?;
            let start = usize::try_from(offset).unwrap().min(self.book.len());
            io::Read::read(&mut self.book.get(start..).unwrap_or_default(), buffer)
        }
    }

    impl Storage for SilentStorage {
        fn entries(&self, _folder: &Path) -> io::Result<Vec<Entry>> {
            Err(io::ErrorKind::NotADirectory.into())
        }

        fn details(&self, _path: &Path) -> io::Result<Details> {
            Ok(Details::File {
                size: self.0.size(),
                modified: None,
            })
        }

        fn open(&self, _file: &Path) -> io::Result<StoredFile> {
            Ok(StoredFile::served(Box::new(SilentAfter {
                book: self.0.book.clone(),
                answered: self.0.answered,
            })))
        }
    }

    #[test]
    fn leaves_open_what_a_file_holds_whose_provider_falls_silent() {
        let [_, book] = colliding_books(Compression::Stored).unwrap();
        let scratch = ScratchFolder::new("file-may-hold-split");
        let path = scratch.write("v01.cbz", &book);
        let fingerprint = fingerprint_book(&path).unwrap();
        let split = BookId::split(&fingerprint, &pages_digest(&path).unwrap()).unwrap();
        let silent_after = |answered| FileInStorage {
            storage: Arc::new(SilentStorage(SilentAfter {
                book: book.clone(),
                answered,
            })),
            path: path.clone(),
            app: None,
        };

        let every_read = (0..BOOK_READS_AT_MOST)
            .find(|reads| silent_after(*reads).holds(split))
            .unwrap();

        assert!(every_read > 1);
        assert!((0..every_read).all(|reads| silent_after(reads).may_hold(split)));
    }
}
