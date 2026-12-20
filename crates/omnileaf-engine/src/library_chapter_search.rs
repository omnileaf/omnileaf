use omnileaf_db::catalog::{self, Cursor, Page};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};

use crate::{
    AdultContent, BookFileState, BookId, BookNumber, CoverPath, SeriesId, ipc_brand::branded_string,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ChapterTitleSource {
    FileName,
    ComicInfo,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChapterHit {
    pub series: SeriesId,
    pub series_number: u32,
    pub series_title: String,
    pub book: BookId,
    pub position: u32,
    pub title: String,
    pub matched_in: ChapterTitleSource,
    /// The volume a chapter is read inside.
    pub volume: Option<BookNumber>,
    pub file: BookFileState,
    pub cover: Option<CoverPath>,
    pub is_adult: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChapterHitPage {
    pub hits: Vec<ChapterHit>,
    pub next: Option<ChapterCursor>,
    pub count: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct ChapterCursor(pub(crate) Cursor);

impl From<catalog::ChapterTitleSource> for ChapterTitleSource {
    fn from(source: catalog::ChapterTitleSource) -> Self {
        match source {
            catalog::ChapterTitleSource::FileName => Self::FileName,
            catalog::ChapterTitleSource::ComicInfo => Self::ComicInfo,
        }
    }
}

impl ChapterHit {
    fn new(hit: catalog::ChapterHit, adult: AdultContent) -> Self {
        Self {
            series: SeriesId(hit.series),
            series_number: hit.series_number,
            series_title: hit.series_title,
            book: BookId(hit.book),
            position: hit.position,
            title: hit.title,
            matched_in: hit.matched_in.into(),
            volume: hit.volume.map(Into::into),
            file: BookFileState::of_connection(hit.is_connected),
            cover: hit.cover.map(CoverPath),
            is_adult: adult.counts_as_adult(hit.is_rated_adult, hit.is_marked_adult),
        }
    }
}

impl ChapterHitPage {
    pub(crate) fn new(
        page: Page<catalog::ChapterHit>,
        count: Option<u32>,
        adult: AdultContent,
    ) -> Self {
        Self {
            hits: page
                .items
                .into_iter()
                .map(|hit| ChapterHit::new(hit, adult))
                .collect(),
            next: page.next.map(ChapterCursor),
            count,
        }
    }

    pub(crate) const fn empty() -> Self {
        Self {
            hits: Vec::new(),
            next: None,
            count: Some(0),
        }
    }
}

impl From<ChapterCursor> for String {
    fn from(cursor: ChapterCursor) -> Self {
        cursor.0.to_string()
    }
}

impl TryFrom<String> for ChapterCursor {
    type Error = omnileaf_db::Error;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        text.parse().map(Self)
    }
}

impl Type for ChapterCursor {
    fn definition(types: &mut Types) -> DataType {
        branded_string("ChapterCursor", types)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::AdultTreatment;

    fn stored_series() -> omnileaf_sync_proto::SeriesId {
        omnileaf_sync_proto::SeriesId::local("Sample Series 01").unwrap()
    }

    fn stored_book() -> omnileaf_sync_proto::BookId {
        omnileaf_sync_proto::BookId::local(
            &omnileaf_sync_proto::Fingerprint::pmf1([omnileaf_sync_proto::ImageEntry {
                crc32: 3,
                size: 1,
            }])
            .unwrap(),
        )
    }

    fn stored_hit() -> catalog::ChapterHit {
        catalog::ChapterHit {
            series: stored_series(),
            series_number: 1,
            series_title: "Sample Series 01".to_owned(),
            book: stored_book(),
            position: 3,
            title: "Chapter 3".to_owned(),
            matched_in: catalog::ChapterTitleSource::ComicInfo,
            volume: Some(catalog::BookNumber::from_thousandths(2500)),
            is_connected: true,
            cover: None,
            is_rated_adult: false,
            is_marked_adult: false,
        }
    }

    fn counting_age_ratings(counts_age_ratings: bool) -> AdultContent {
        AdultContent {
            treatment: AdultTreatment::Blur,
            counts_age_ratings,
        }
    }

    #[test]
    fn hands_a_hit_over_with_its_ids_position_volume_and_the_title_it_matched_in() {
        let stored = stored_hit();

        let hit = ChapterHit::new(stored, counting_age_ratings(true));

        assert_eq!(
            hit,
            ChapterHit {
                series: SeriesId(stored_series()),
                series_number: 1,
                series_title: "Sample Series 01".to_owned(),
                book: BookId(stored_book()),
                position: 3,
                title: "Chapter 3".to_owned(),
                matched_in: ChapterTitleSource::ComicInfo,
                volume: Some(catalog::BookNumber::from_thousandths(2500).into()),
                file: BookFileState::Present,
                cover: None,
                is_adult: false,
            }
        );
    }

    #[test]
    fn hands_a_hit_whose_book_is_only_in_a_missing_folder_over_as_not_connected() {
        let stored = catalog::ChapterHit {
            is_connected: false,
            ..stored_hit()
        };

        let json =
            serde_json::to_value(ChapterHit::new(stored, counting_age_ratings(true))).unwrap();

        assert_eq!(json["file"], serde_json::json!({ "kind": "notConnected" }));
    }

    #[test]
    fn counts_a_hit_s_series_as_18_plus_when_marked_or_rated_and_ratings_count() {
        let rated = catalog::ChapterHit {
            is_rated_adult: true,
            ..stored_hit()
        };
        let marked = catalog::ChapterHit {
            is_marked_adult: true,
            ..stored_hit()
        };

        let counted = [
            ChapterHit::new(rated.clone(), counting_age_ratings(true)).is_adult,
            ChapterHit::new(rated, counting_age_ratings(false)).is_adult,
            ChapterHit::new(marked, counting_age_ratings(false)).is_adult,
        ];

        assert_eq!(counted, [true, false, true]);
    }
}
