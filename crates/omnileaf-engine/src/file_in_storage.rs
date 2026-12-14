use std::{io, path::PathBuf, sync::Arc};

use omnileaf_formats::{Book, FormatError, Limits, Storage, open_book_in};
use omnileaf_sync_proto::BookId;

pub(crate) struct FileInStorage {
    pub(crate) storage: Arc<dyn Storage>,
    pub(crate) path: PathBuf,
}

pub(crate) enum CoverAccess {
    Stale,
    Current(Option<FileInStorage>),
}

impl FileInStorage {
    pub(crate) fn holds(&self, book: BookId) -> bool {
        self.open(Some(book)).is_ok()
    }

    pub(crate) fn open(&self, expected: Option<BookId>) -> Result<Book, FormatError> {
        let mut book = open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())?;
        if let Some(expected) = expected
            && BookId::local(&book.fingerprint()?) != expected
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
