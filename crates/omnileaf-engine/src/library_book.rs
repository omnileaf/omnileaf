use std::{ffi::OsStr, fmt};

use omnileaf_db::catalog::{self, BookSummary, Cursor, Numbering, Page};
use omnileaf_formats::{self as formats, read_book_name, title_past_own_numbers};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};

use crate::{
    BookKind, BookNumber, BookSection, CoverPath, NumberRange, SortDirection,
    ipc_brand::branded_string, placement::book_name,
};

const NEW_BADGE_DURATION_MS: i64 = 7 * 24 * 60 * 60 * 1_000;
/// A longer title is no file's name, so it is never read as one.
const LONGEST_FILE_NAME_BYTES: usize = 1_024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesBook {
    pub id: BookId,
    /// Counting from 1 in the series' order, whichever of its books a list holds.
    pub position: u32,
    pub title: String,
    /// The title the book's own details give without its number in front, absent when they give no other or only repeat its file's name.
    pub own_title: Option<String>,
    /// The book's own cover, absent while it has no file.
    pub cover: Option<CoverPath>,
    /// When the library first found the book, in milliseconds since the Unix epoch; it crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub added_at_ms: i64,
    pub reading: BookReading,
    /// Absent for a book found before the library counted pages as it scans, until the book is scanned again or opened.
    pub page_count: Option<u32>,
    pub is_bookmarked: bool,
    pub is_first_page_bookmarked: bool,
    /// The New badge expires a fixed time after the library first found the book.
    pub is_new: bool,
    pub file: BookFileState,
    /// Absent, like the numbers, volume and section, for a book found before the library read numbers from names, until it is scanned again.
    pub kind: Option<BookKind>,
    pub numbers: Option<NumberRange>,
    /// The volume a chapter is read inside.
    pub volume: Option<BookNumber>,
    pub section: Option<BookSection>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BookFileState {
    Present,
    Missing,
    NotConnected,
}

impl BookFileState {
    pub(crate) const fn of_connection(is_connected: bool) -> Self {
        if is_connected {
            Self::Present
        } else {
            Self::NotConnected
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum BookReading {
    NotStarted,
    /// The page is where reading goes on from, counting from 1, and absent when only the furthest page read is known.
    Started {
        page: Option<u32>,
    },
    Read,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesBookListing {
    pub shown: BooksShown,
    pub direction: SortDirection,
    /// Absent to list every book of the series.
    #[serde(default)]
    #[specta(optional)]
    pub section: Option<BookSection>,
    /// The volume whose chapters alone are listed, which takes the place of `section`.
    #[serde(default)]
    #[specta(optional)]
    pub volume: Option<BookNumber>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum BooksShown {
    #[default]
    All,
    Unread,
    Bookmarked,
}

impl SeriesBookListing {
    pub(crate) fn in_catalog(self) -> catalog::BookListing {
        let shown = match self.shown {
            BooksShown::All => catalog::BooksShown::All,
            BooksShown::Unread => catalog::BooksShown::Unread,
            BooksShown::Bookmarked => catalog::BooksShown::Bookmarked,
        };
        catalog::BookListing {
            shown,
            direction: self.direction.into(),
            section: self.section.map(BookSection::in_catalog),
            volume: self.volume.map(BookNumber::in_catalog),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ReadMark {
    Read,
    Unread,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ClearedBookmarks {
    pub book: BookId,
    pub pages: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesBookPage {
    pub books: Vec<SeriesBook>,
    pub next: Option<BookCursor>,
}

/// Crosses to the interface as an opaque string, which it hands back unchanged to name the book.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct BookId(pub(crate) omnileaf_sync_proto::BookId);

/// Where the next page of a series' books starts, handed back unchanged by whoever asked for the previous page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct BookCursor(pub(crate) Cursor);

impl SeriesBook {
    pub(crate) fn at(book: BookSummary, now_ms: i64) -> Self {
        let numbering = book.numbering;
        let (kind, numbers) = kind_and_numbers(numbering);
        let age_ms = now_ms.saturating_sub(book.added_at_ms);
        Self {
            id: BookId(book.id),
            position: book.position,
            own_title: own_title(book.details_title, &book.title, numbering),
            title: book.title,
            cover: book.cover.map(CoverPath),
            added_at_ms: book.added_at_ms,
            reading: book.reading.into(),
            page_count: book.page_count,
            is_bookmarked: book.is_bookmarked,
            is_first_page_bookmarked: book.is_first_page_bookmarked,
            is_new: (0..NEW_BADGE_DURATION_MS).contains(&age_ms),
            file: BookFileState::of_connection(book.is_connected),
            kind,
            numbers,
            volume: numbering
                .and_then(|numbering| numbering.volume())
                .map(|volume| volume.value.into()),
            section: numbering.map(|numbering| numbering.section().into()),
        }
    }
}

/// The title a book's details give without the book's own number in front, unless that leaves nothing or only the name of the book's file.
pub(crate) fn own_title(
    details_title: Option<String>,
    file_title: &str,
    numbering: Option<Numbering>,
) -> Option<String> {
    let details_title = details_title?;
    let own = details_title.trim();
    let repeats_file = own.len() <= LONGEST_FILE_NAME_BYTES
        && read_book_name(&book_name(OsStr::new(own)), None)
            .title
            .to_lowercase()
            == file_title.to_lowercase();
    if repeats_file {
        return None;
    }
    let (volume, chapter) = own_volume_and_chapter(numbering);
    let own = title_past_own_numbers(own, volume, chapter);
    (!own.is_empty()).then(|| own.to_owned())
}

fn own_volume_and_chapter(
    numbering: Option<Numbering>,
) -> (Option<formats::NumberRange>, Option<formats::NumberRange>) {
    match numbering {
        Some(Numbering::Volume { numbers }) => (range_in_a_name(numbers.value), None),
        Some(Numbering::Chapter { number, volume }) => (
            volume.and_then(|volume| range_in_a_name(catalog::NumberRange::single(volume.value))),
            number.and_then(|number| range_in_a_name(number.value)),
        ),
        Some(Numbering::Special { .. }) | None => (None, None),
    }
}

fn range_in_a_name(range: catalog::NumberRange) -> Option<formats::NumberRange> {
    let [first, last] = [range.first(), range.last()]
        .map(|number| formats::Number::from_thousandths(number.thousandths()));
    formats::NumberRange::new(first, last)
}

/// The kind and numbers a book's numbering gives, absent together when the library has not read them yet.
pub(crate) fn kind_and_numbers(
    numbering: Option<Numbering>,
) -> (Option<BookKind>, Option<NumberRange>) {
    (
        numbering.map(|numbering| numbering.kind().into()),
        numbering
            .and_then(|numbering| numbering.number())
            .map(|numbers| numbers.value.into()),
    )
}

impl From<catalog::BookReading> for BookReading {
    fn from(reading: catalog::BookReading) -> Self {
        match reading {
            catalog::BookReading::NotStarted => Self::NotStarted,
            catalog::BookReading::Started { position_page } => Self::Started {
                page: position_page.map(|index| index.saturating_add(1)),
            },
            catalog::BookReading::Read { .. } => Self::Read,
        }
    }
}

impl SeriesBookPage {
    pub(crate) fn at(page: Page<BookSummary>, now_ms: i64) -> Self {
        Self {
            books: page
                .items
                .into_iter()
                .map(|book| SeriesBook::at(book, now_ms))
                .collect(),
            next: page.next.map(BookCursor),
        }
    }
}

impl fmt::Display for BookId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl From<BookId> for String {
    fn from(id: BookId) -> Self {
        id.to_string()
    }
}

impl TryFrom<String> for BookId {
    type Error = omnileaf_sync_proto::IdError;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        text.parse().map(Self)
    }
}

impl Type for BookId {
    fn definition(types: &mut Types) -> DataType {
        branded_string("BookId", types)
    }
}

impl From<BookCursor> for String {
    fn from(cursor: BookCursor) -> Self {
        cursor.0.to_string()
    }
}

impl TryFrom<String> for BookCursor {
    type Error = omnileaf_db::Error;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        text.parse().map(Self)
    }
}

impl Type for BookCursor {
    fn definition(types: &mut Types) -> DataType {
        branded_string("BookCursor", types)
    }
}

#[cfg(test)]
pub(crate) fn sample_book_id(seed: u32) -> BookId {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};

    let fingerprint = Fingerprint::pmf1([ImageEntry {
        crc32: seed,
        size: 1,
    }])
    .unwrap();
    BookId(omnileaf_sync_proto::BookId::local(&fingerprint))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE_COUNT: u32 = 176;
    const NOW_MS: i64 = 1_790_000_000_000;

    fn sample_summary() -> BookSummary {
        BookSummary {
            id: sample_book_id(1).0,
            position: 1,
            title: "Volume 1".to_owned(),
            details_title: None,
            cover: None,
            added_at_ms: 0,
            reading: catalog::BookReading::NotStarted,
            page_count: Some(PAGE_COUNT),
            numbering: None,
            is_bookmarked: false,
            is_first_page_bookmarked: false,
            is_connected: true,
        }
    }

    #[test]
    fn crosses_with_the_page_count_the_library_keeps() {
        let book = SeriesBook::at(sample_summary(), NOW_MS);

        assert_eq!(book.page_count, Some(PAGE_COUNT));
    }

    #[test]
    fn crosses_whether_a_book_is_bookmarked() {
        let book = SeriesBook::at(
            BookSummary {
                is_bookmarked: true,
                ..sample_summary()
            },
            NOW_MS,
        );

        assert!(book.is_bookmarked);
    }

    #[test]
    fn crosses_a_book_whose_every_file_is_in_a_missing_folder_as_not_connected() {
        let book = SeriesBook::at(
            BookSummary {
                is_connected: false,
                ..sample_summary()
            },
            NOW_MS,
        );

        assert_eq!(book.file, BookFileState::NotConnected);
    }

    #[test]
    fn crosses_a_connected_book_s_file_as_present_while_the_library_keeps_none_missing() {
        let book = SeriesBook::at(sample_summary(), NOW_MS);

        assert_eq!(book.file, BookFileState::Present);
    }

    #[test]
    fn tells_the_interface_a_book_s_file_state_by_its_kind() {
        let json = serde_json::to_value(BookFileState::NotConnected).unwrap();

        assert_eq!(json, serde_json::json!({ "kind": "notConnected" }));
    }

    #[test]
    fn counts_the_page_reading_goes_on_from_starting_at_one() {
        let readings = [Some(0), Some(u32::MAX), None].map(|position_page| {
            BookReading::from(catalog::BookReading::Started { position_page })
        });

        assert_eq!(
            readings,
            [
                BookReading::Started { page: Some(1) },
                BookReading::Started {
                    page: Some(u32::MAX)
                },
                BookReading::Started { page: None },
            ]
        );
    }
}
