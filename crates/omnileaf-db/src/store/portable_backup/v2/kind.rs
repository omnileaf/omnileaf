#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Kind {
    Header,
    Reading,
    Bookmark,
    Session,
    HistoryHidden,
    HistoryCleared,
    Category,
    Tag,
    CategoryMember,
    TagMember,
    SeriesEdit,
    RemovedBook,
    FolderHint,
    Preferences,
    End,
}

pub(super) const COUNTED: [Kind; 12] = [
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
    Kind::RemovedBook,
    Kind::FolderHint,
];

impl Kind {
    pub(super) const fn byte(self) -> u8 {
        match self {
            Self::Header => 0x01,
            Self::Reading => 0x10,
            Self::Bookmark => 0x11,
            Self::Session => 0x20,
            Self::HistoryHidden => 0x21,
            Self::HistoryCleared => 0x22,
            Self::Category => 0x30,
            Self::Tag => 0x31,
            Self::CategoryMember => 0x32,
            Self::TagMember => 0x33,
            Self::SeriesEdit => 0x34,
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
            0x20 => Self::Session,
            0x21 => Self::HistoryHidden,
            0x22 => Self::HistoryCleared,
            0x30 => Self::Category,
            0x31 => Self::Tag,
            0x32 => Self::CategoryMember,
            0x33 => Self::TagMember,
            0x34 => Self::SeriesEdit,
            0x40 => Self::RemovedBook,
            0x41 => Self::FolderHint,
            0x50 => Self::Preferences,
            0xFF => Self::End,
            _ => return None,
        })
    }

    /// The most records of this kind one file may hold, so reading a file needs bounded memory.
    pub(super) const fn most(self) -> usize {
        match self {
            Self::Header | Self::HistoryCleared | Self::Preferences | Self::End => 1,
            Self::Reading | Self::Bookmark | Self::HistoryHidden | Self::RemovedBook => 1_000_000,
            Self::Session => 4_000_000,
            Self::Category => 10_000,
            Self::CategoryMember | Self::TagMember => 2_000_000,
            Self::Tag | Self::SeriesEdit => 100_000,
            Self::FolderHint => 1_000,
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
            Kind::Session,
            Kind::HistoryHidden,
            Kind::HistoryCleared,
            Kind::Category,
            Kind::Tag,
            Kind::CategoryMember,
            Kind::TagMember,
            Kind::SeriesEdit,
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
        assert_eq!(Kind::of(0x12), None);
    }
}
