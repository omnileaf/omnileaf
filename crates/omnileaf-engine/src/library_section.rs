use omnileaf_db::catalog::SeriesSection;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{CategoryId, FolderId};

/// One list of series the Library shows: all of them, or one of the parts it is tabbed or grouped by.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LibrarySection {
    All,
    Category { id: CategoryId },
    Categoryless,
    Folder { id: FolderId },
    Writer { name: String },
    Writerless,
}

impl LibrarySection {
    /// Absent for a category whose id names none.
    pub(crate) fn stored(&self) -> Option<SeriesSection> {
        Some(match self {
            Self::All => SeriesSection::All,
            Self::Category { id } => SeriesSection::Category(id.stored()?),
            Self::Categoryless => SeriesSection::Categoryless,
            Self::Folder { id } => SeriesSection::Folder(id.0),
            Self::Writer { name } => SeriesSection::Writer(name.clone()),
            Self::Writerless => SeriesSection::Writerless,
        })
    }
}
