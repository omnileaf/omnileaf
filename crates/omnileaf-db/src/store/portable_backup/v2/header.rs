use omnileaf_sync_proto::ProfileId;

use super::kind::Kind;

/// What a version 2 file says about itself before its records, holding no name and, when asked, no count.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupHeader {
    pub app_version: String,
    pub made_at_ms: u64,
    /// How far the device's clock was ahead of UTC when it made the file.
    pub utc_offset_minutes: i16,
    pub device: String,
    pub profile: ProfileId,
    pub level: u8,
    pub counts: Option<RecordCounts>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RecordCounts {
    pub reading: u32,
    pub bookmarks: u32,
    pub sessions: u32,
    pub hidden_from_history: u32,
    pub history_cleared: u32,
    pub categories: u32,
    pub tags: u32,
    pub category_members: u32,
    pub tag_members: u32,
    pub series_edits: u32,
    pub covers: u32,
    pub cover_pictures: u32,
    pub removed_books: u32,
    pub folders: u32,
}

impl RecordCounts {
    pub(super) const fn of(&self, kind: Kind) -> u32 {
        match kind {
            Kind::Reading => self.reading,
            Kind::Bookmark => self.bookmarks,
            Kind::Session => self.sessions,
            Kind::HistoryHidden => self.hidden_from_history,
            Kind::HistoryCleared => self.history_cleared,
            Kind::Category => self.categories,
            Kind::Tag => self.tags,
            Kind::CategoryMember => self.category_members,
            Kind::TagMember => self.tag_members,
            Kind::SeriesEdit => self.series_edits,
            Kind::Cover => self.covers,
            Kind::CoverPicture => self.cover_pictures,
            Kind::RemovedBook => self.removed_books,
            Kind::FolderHint => self.folders,
            Kind::Header | Kind::BookmarkNote | Kind::Preferences | Kind::End => 0,
        }
    }

    pub(super) const fn of_mut(&mut self, kind: Kind) -> Option<&mut u32> {
        Some(match kind {
            Kind::Reading => &mut self.reading,
            Kind::Bookmark => &mut self.bookmarks,
            Kind::Session => &mut self.sessions,
            Kind::HistoryHidden => &mut self.hidden_from_history,
            Kind::HistoryCleared => &mut self.history_cleared,
            Kind::Category => &mut self.categories,
            Kind::Tag => &mut self.tags,
            Kind::CategoryMember => &mut self.category_members,
            Kind::TagMember => &mut self.tag_members,
            Kind::SeriesEdit => &mut self.series_edits,
            Kind::Cover => &mut self.covers,
            Kind::CoverPicture => &mut self.cover_pictures,
            Kind::RemovedBook => &mut self.removed_books,
            Kind::FolderHint => &mut self.folders,
            Kind::Header | Kind::BookmarkNote | Kind::Preferences | Kind::End => return None,
        })
    }
}
