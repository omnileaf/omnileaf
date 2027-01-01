use std::path::Path;

use omnileaf_db::catalog;
use omnileaf_formats::Damage;
use omnileaf_imaging::PageFormat;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    BookId, BookKind, BookReading, CoverPath, FileType, FolderId, NumberRange, PagePath,
    PageThumbnailPath, SeriesId,
    library_book::{kind_and_numbers, own_title},
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct OpenedBook {
    pub id: BookId,
    #[specta(optional)]
    pub generation: Option<u32>,
    pub title: String,
    pub series: SeriesId,
    /// The series whose books this one took over, nearest first, whose settings kept outside the library it goes on with.
    #[specta(optional)]
    pub earlier_series: Vec<SeriesId>,
    #[specta(optional)]
    pub new_series_folder: Option<FolderId>,
    /// Zero for a file opened from outside the library.
    pub series_number: u32,
    pub series_title: String,
    /// In reading order.
    pub pages: Vec<BookPage>,
    /// The page the reader opens on, counting from 0.
    pub start_page: u32,
    pub reading: BookReading,
    /// Absent for a book found before the library read numbers from names, until it is scanned again.
    pub kind: Option<BookKind>,
    pub numbers: Option<NumberRange>,
    /// Counting from 1 in the series' order.
    pub position: u32,
    pub previous: Option<SeriesNeighbour>,
    pub next: Option<SeriesNeighbour>,
    /// Absent when the book's details don't say which way it reads.
    pub reading_direction: Option<ReadingDirection>,
    /// Counting from 0; absent when the bookmarks could not be read.
    pub bookmarked_pages: Option<Vec<u32>>,
    pub damage: Option<BookDamage>,
    /// About how long a page takes to read, absent until the library has timed enough reading.
    pub seconds_per_page: Option<u32>,
    /// False for a file opened from outside the library, which has no series page to go back to.
    pub is_in_library: bool,
}

/// What's wrong with a book that opens with fewer pages than its file promises, the pages past the last one in `pages` being the ones lost.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookDamage {
    pub promised_pages: u32,
    pub cause: DamageCause,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum DamageCause {
    ArchiveEndsEarly,
}

impl BookDamage {
    pub(crate) fn of(
        found: Option<Damage>,
        promised: Option<u32>,
        readable: usize,
    ) -> Option<Self> {
        let cause = found?.into();
        let promised_pages = promised
            .filter(|&promised| usize::try_from(promised).is_ok_and(|count| count > readable))?;
        Some(Self {
            promised_pages,
            cause,
        })
    }
}

impl From<Damage> for DamageCause {
    fn from(damage: Damage) -> Self {
        match damage {
            Damage::EndsEarly => Self::ArchiveEndsEarly,
        }
    }
}

/// Where a book sits, found without opening its file, so a book that won't open still names its way back.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookPlace {
    pub id: BookId,
    pub title: String,
    /// Absent, like the numbers, for a book found before the library read numbers from names, until it is scanned again.
    pub kind: Option<BookKind>,
    pub numbers: Option<NumberRange>,
    pub series: SeriesId,
    /// The series whose books this one took over, nearest first.
    #[specta(optional)]
    pub earlier_series: Vec<SeriesId>,
    /// Zero for a file opened from outside the library.
    pub series_number: u32,
    pub series_title: String,
    pub is_in_library: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookFile {
    pub name: String,
    pub file_type: Option<FileType>,
}

impl BookFile {
    pub(crate) fn of(location: &Path) -> Option<Self> {
        let name = location.file_name()?.to_string_lossy().into_owned();
        Some(Self {
            name,
            file_type: FileType::of(location),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ReadingDirection {
    LeftToRight,
    RightToLeft,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesNeighbour {
    pub id: BookId,
    pub title: String,
    /// The title the book's own details give without its number in front, absent when they give no other or only repeat its file's name.
    pub own_title: Option<String>,
    /// The book's own cover, absent while it has no file.
    pub cover: Option<CoverPath>,
    pub reading: BookReading,
    /// Absent, like the numbers, for a book found before the library read numbers from names, until it is scanned again.
    pub kind: Option<BookKind>,
    pub numbers: Option<NumberRange>,
    /// Absent for a book found before the library kept page counts, until it is opened or scanned again.
    pub page_count: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookPage {
    pub path: PagePath,
    pub thumbnail: PageThumbnailPath,
    /// Absent when the page's image header couldn't be read, or wasn't yet for a page far from where the book opened the first time.
    pub size: Option<PageDimensions>,
}

/// In pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
pub struct PageDimensions {
    pub width: u32,
    pub height: u32,
}

/// A format the webview may be unable to show, which it tries before asking for pages, limited to the formats pages can be transcoded from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ProbedFormat {
    Webp,
    Jxl,
}

impl ProbedFormat {
    pub(crate) fn of(format: PageFormat) -> Option<Self> {
        match format {
            PageFormat::Webp => Some(Self::Webp),
            PageFormat::Jxl => Some(Self::Jxl),
            PageFormat::Avif
            | PageFormat::Jpeg
            | PageFormat::Png
            | PageFormat::Gif
            | PageFormat::Bmp => None,
        }
    }
}

impl From<catalog::ReadingDirection> for ReadingDirection {
    fn from(direction: catalog::ReadingDirection) -> Self {
        match direction {
            catalog::ReadingDirection::LeftToRight => Self::LeftToRight,
            catalog::ReadingDirection::RightToLeft => Self::RightToLeft,
        }
    }
}

impl From<omnileaf_formats::ReadingDirection> for ReadingDirection {
    fn from(direction: omnileaf_formats::ReadingDirection) -> Self {
        match direction {
            omnileaf_formats::ReadingDirection::LeftToRight => Self::LeftToRight,
            omnileaf_formats::ReadingDirection::RightToLeft => Self::RightToLeft,
        }
    }
}

impl From<catalog::SeriesNeighbour> for SeriesNeighbour {
    fn from(neighbour: catalog::SeriesNeighbour) -> Self {
        let (kind, numbers) = kind_and_numbers(neighbour.numbering);
        Self {
            id: BookId(neighbour.id),
            own_title: own_title(
                neighbour.details_title,
                &neighbour.title,
                neighbour.numbering,
            ),
            title: neighbour.title,
            cover: neighbour.cover.map(CoverPath::from),
            reading: neighbour.reading.into(),
            kind,
            numbers,
            page_count: neighbour.page_count,
        }
    }
}

impl From<catalog::PageDimensions> for PageDimensions {
    fn from(size: catalog::PageDimensions) -> Self {
        Self {
            width: size.width,
            height: size.height,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probes_the_formats_pages_are_transcoded_from_and_sends_the_rest_as_they_are() {
        let formats = [
            PageFormat::Jpeg,
            PageFormat::Png,
            PageFormat::Gif,
            PageFormat::Bmp,
            PageFormat::Webp,
            PageFormat::Avif,
            PageFormat::Jxl,
        ];

        let probed = formats.map(ProbedFormat::of);

        assert_eq!(
            probed,
            [
                None,
                None,
                None,
                None,
                Some(ProbedFormat::Webp),
                None,
                Some(ProbedFormat::Jxl)
            ]
        );
    }
}
