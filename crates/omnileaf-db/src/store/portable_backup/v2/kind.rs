use super::{
    FORMAT, FORMAT_WITH_COVERS, FORMAT_WITH_NOTES,
    limits::{
        MOST_BODY_BYTES, MOST_BOOKMARKS, MOST_CATEGORIES, MOST_COVER_PICTURE_BYTES,
        MOST_COVER_PICTURES, MOST_COVER_VALUE_BYTES, MOST_COVERS, MOST_FOLDERS,
        MOST_HIDDEN_FROM_HISTORY, MOST_MEMBERS, MOST_READING, MOST_REMOVED_BOOKS,
        MOST_SERIES_EDITS, MOST_SESSIONS, MOST_TAGS,
    },
    wire::ID_BYTES,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Kind {
    Header,
    Reading,
    Bookmark,
    BookmarkNote,
    Session,
    HistoryHidden,
    HistoryCleared,
    Category,
    Tag,
    CategoryMember,
    TagMember,
    SeriesEdit,
    Cover,
    CoverPicture,
    RemovedBook,
    FolderHint,
    Preferences,
    End,
}

const COUNTED: [Kind; 14] = [
    Kind::Reading,
    Kind::Bookmark,
    Kind::Session,
    Kind::HistoryHidden,
    Kind::HistoryCleared,
    Kind::Category,
    Kind::Tag,
    Kind::CategoryMember,
    Kind::TagMember,
    Kind::SeriesEdit,
    Kind::Cover,
    Kind::CoverPicture,
    Kind::RemovedBook,
    Kind::FolderHint,
];

/// The kinds the header of a file in this format counts, in order.
pub(super) fn counted(format: u8) -> impl Iterator<Item = Kind> {
    COUNTED
        .into_iter()
        .filter(move |kind| kind.first_format() <= format)
}

impl Kind {
    pub(super) const fn byte(self) -> u8 {
        match self {
            Self::Header => 0x01,
            Self::Reading => 0x10,
            Self::Bookmark => 0x11,
            Self::BookmarkNote => 0x12,
            Self::Session => 0x20,
            Self::HistoryHidden => 0x21,
            Self::HistoryCleared => 0x22,
            Self::Category => 0x30,
            Self::Tag => 0x31,
            Self::CategoryMember => 0x32,
            Self::TagMember => 0x33,
            Self::SeriesEdit => 0x34,
            Self::Cover => 0x35,
            Self::CoverPicture => 0x36,
            Self::RemovedBook => 0x40,
            Self::FolderHint => 0x41,
            Self::Preferences => 0x50,
            Self::End => 0xFF,
        }
    }

    pub(super) const fn of(byte: u8) -> Option<Self> {
        Some(match byte {
            0x01 => Self::Header,
            0x10 => Self::Reading,
            0x11 => Self::Bookmark,
            0x12 => Self::BookmarkNote,
            0x20 => Self::Session,
            0x21 => Self::HistoryHidden,
            0x22 => Self::HistoryCleared,
            0x30 => Self::Category,
            0x31 => Self::Tag,
            0x32 => Self::CategoryMember,
            0x33 => Self::TagMember,
            0x34 => Self::SeriesEdit,
            0x35 => Self::Cover,
            0x36 => Self::CoverPicture,
            0x40 => Self::RemovedBook,
            0x41 => Self::FolderHint,
            0x50 => Self::Preferences,
            0xFF => Self::End,
            _ => return None,
        })
    }

    /// The first format a file may hold this kind of record in.
    pub(super) const fn first_format(self) -> u8 {
        match self {
            Self::BookmarkNote => FORMAT_WITH_NOTES,
            Self::Cover | Self::CoverPicture => FORMAT_WITH_COVERS,
            _ => FORMAT,
        }
    }

    /// The longest body of this kind, so a reader refuses a longer one before it holds it.
    pub(super) const fn most_body_bytes(self) -> usize {
        match self {
            Self::Cover => ID_BYTES + MOST_COVER_VALUE_BYTES,
            Self::CoverPicture => ID_BYTES + MOST_COVER_PICTURE_BYTES,
            _ => MOST_BODY_BYTES,
        }
    }

    /// The most records of this kind one file may hold, so reading a file needs bounded memory.
    pub(super) const fn most(self) -> usize {
        match self {
            Self::Header | Self::HistoryCleared | Self::Preferences | Self::End => 1,
            Self::Reading => MOST_READING,
            Self::Bookmark | Self::BookmarkNote => MOST_BOOKMARKS,
            Self::Session => MOST_SESSIONS,
            Self::HistoryHidden => MOST_HIDDEN_FROM_HISTORY,
            Self::Category => MOST_CATEGORIES,
            Self::Tag => MOST_TAGS,
            Self::CategoryMember | Self::TagMember => MOST_MEMBERS,
            Self::SeriesEdit => MOST_SERIES_EDITS,
            Self::Cover => MOST_COVERS,
            Self::CoverPicture => MOST_COVER_PICTURES,
            Self::RemovedBook => MOST_REMOVED_BOOKS,
            Self::FolderHint => MOST_FOLDERS,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_reads_back_from_its_byte_in_ascending_order() {
        let every = [
            Kind::Header,
            Kind::Reading,
            Kind::Bookmark,
            Kind::BookmarkNote,
            Kind::Session,
            Kind::HistoryHidden,
            Kind::HistoryCleared,
            Kind::Category,
            Kind::Tag,
            Kind::CategoryMember,
            Kind::TagMember,
            Kind::SeriesEdit,
            Kind::Cover,
            Kind::CoverPicture,
            Kind::RemovedBook,
            Kind::FolderHint,
            Kind::Preferences,
            Kind::End,
        ];
        for pair in every.windows(2) {
            assert!(pair[0].byte() < pair[1].byte());
        }
        for kind in every {
            assert_eq!(Kind::of(kind.byte()), Some(kind));
        }
        assert_eq!(Kind::of(0x00), None);
        assert_eq!(Kind::of(0x13), None);
        assert_eq!(Kind::of(0x37), None);
    }
}
