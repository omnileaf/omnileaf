use std::{path::PathBuf, sync::Arc};

use omnileaf_formats::{Limits, Storage, open_book_in};
use omnileaf_sync_proto::BookId;

pub(crate) struct FileInStorage {
    pub(crate) storage: Arc<dyn Storage>,
    pub(crate) path: PathBuf,
}

impl FileInStorage {
    pub(crate) fn holds(&self, book: BookId) -> bool {
        open_book_in(Arc::clone(&self.storage), &self.path, &Limits::default())
            .and_then(|mut opened| opened.fingerprint())
            .is_ok_and(|fingerprint| BookId::local(&fingerprint) == book)
    }
}
