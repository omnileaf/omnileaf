use std::{path::PathBuf, sync::Arc};

use omnileaf_db::catalog::{RootId, RootKind, RootLocator};
use omnileaf_formats::Storage;

use crate::{content_digests::DigestPlaces, file_type::HiddenFileTypes};

/// Opens another library folder's storage and the folder inside it, so a scan can read a file that folder holds.
pub(crate) type OpenRoot =
    Arc<dyn Fn(&RootLocator) -> Option<(Arc<dyn Storage>, PathBuf)> + Send + Sync>;

#[derive(Clone)]
pub(crate) struct Target {
    pub(crate) root: RootId,
    pub(crate) kind: RootKind,
    pub(crate) storage: Arc<dyn Storage>,
    pub(crate) folder: PathBuf,
    pub(crate) hidden: HiddenFileTypes,
    pub(crate) added_at_ms: i64,
    pub(crate) open_root: OpenRoot,
}

impl Target {
    pub(crate) fn digest_places(&self) -> DigestPlaces {
        DigestPlaces::new(Arc::clone(&self.open_root)).with(
            self.root,
            Arc::clone(&self.storage),
            self.folder.clone(),
        )
    }
}
