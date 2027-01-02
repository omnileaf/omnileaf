use omnileaf_db::{
    catalog::{self, Numbering, PersonRole, PersonSeries, SeriesCover, SeriesFileDetails},
    store::SeriesEdits,
};
use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    AdultContent, BookNumber, BookSection, CoverPath, NumberRange, SeriesBook, SeriesId,
    SeriesNumbering,
    library_folder::root_folder,
    library_layout::folder_name,
    missing_volumes::{last_volume, missing_volumes},
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesOverview {
    pub id: SeriesId,
    pub local_number: u32,
    /// The series whose books this one took over, nearest first.
    #[specta(optional)]
    pub earlier_series: Vec<SeriesId>,
    pub title: String,
    pub year: Option<u16>,
    #[specta(optional)]
    pub detail_sources: SeriesDetailSources,
    pub book_count: u32,
    pub read_count: u32,
    pub bookmark_count: u32,
    pub connection: SeriesConnection,
    pub cover: Option<CoverPath>,
    /// Whether the cover is one a person chose, so the series' own can be shown again.
    #[specta(optional)]
    pub has_chosen_cover: bool,
    pub folder: Option<String>,
    pub folder_path: Vec<String>,
    /// The book reading goes on from, absent once every book is read.
    pub up_next: Option<SeriesBook>,
    pub format: Option<String>,
    pub creators: Vec<SeriesCreator>,
    pub summary: Option<String>,
    pub tags: Vec<String>,
    /// Other series in the library that share a creator or a tag with this one.
    pub related: Vec<RelatedSeries>,
    /// About how long the books left take to read at the reading speed learned on this device, absent until the library times reading or while a book left has no page count.
    pub seconds_left: Option<u32>,
    /// The sections holding at least one book, in reading order.
    pub sections: Vec<SeriesSection>,
    pub missing_volumes: Vec<NumberRange>,
    #[specta(optional)]
    pub numbering: SeriesNumbering,
    pub volumes_read: Option<VolumesRead>,
    /// Absent when the series holds no volume and no chapter filed inside one.
    pub last_volume: Option<BookNumber>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesDetailSources {
    pub title: Option<SeriesDetailSource>,
    pub year: Option<SeriesDetailSource>,
    pub creators: Option<SeriesDetailSource>,
    /// Where most of the volume numbers the Volumes total counts came from.
    #[specta(optional)]
    pub volumes: Option<SeriesDetailSource>,
    /// Where most of the loose chapter numbers the Chapters total counts came from.
    #[specta(optional)]
    pub chapters: Option<SeriesDetailSource>,
    /// Always the files when a format shows, since Edit details has no format to edit.
    #[specta(optional)]
    pub format: Option<SeriesDetailSource>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SeriesDetailSource {
    FolderName,
    FileName,
    Files,
    Edited,
}

impl From<catalog::ValueSource> for SeriesDetailSource {
    fn from(source: catalog::ValueSource) -> Self {
        match source {
            catalog::ValueSource::FolderName => Self::FolderName,
            catalog::ValueSource::FileName => Self::FileName,
            catalog::ValueSource::Files => Self::Files,
        }
    }
}

impl SeriesDetailSources {
    pub(crate) fn of(
        overview: &catalog::SeriesOverview,
        files: &SeriesFileDetails,
        edits: &SeriesEdits,
    ) -> Self {
        Self {
            title: if edits.title.is_some() {
                Some(SeriesDetailSource::Edited)
            } else {
                overview.title_source.map(SeriesDetailSource::from)
            },
            year: overview
                .year
                .as_ref()
                .map(|year| SeriesDetailSource::from(year.source)),
            creators: if edits.people.is_some() {
                Some(SeriesDetailSource::Edited)
            } else {
                (!files.people.is_empty()).then_some(SeriesDetailSource::Files)
            },
            volumes: None,
            chapters: None,
            format: files.format.is_some().then_some(SeriesDetailSource::Files),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SeriesConnection {
    Connected,
    PartlyConnected { books_not_connected: u32 },
    NotConnected,
}

impl SeriesConnection {
    const fn of(book_count: u32, books_not_connected: u32) -> Self {
        match books_not_connected {
            0 => Self::Connected,
            books_not_connected if books_not_connected >= book_count => Self::NotConnected,
            books_not_connected => Self::PartlyConnected {
                books_not_connected,
            },
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesSection {
    pub section: BookSection,
    pub book_count: u32,
    pub read_count: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct VolumesRead {
    pub volumes: u32,
    pub read: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RelatedSeries {
    pub id: SeriesId,
    pub local_number: u32,
    pub title: String,
    pub cover: Option<CoverPath>,
    pub book_count: u32,
    pub read_count: u32,
    pub reason: RelatedReason,
    pub is_adult: bool,
}

impl RelatedSeries {
    fn of(series: catalog::RelatedSeries, adult: AdultContent) -> Self {
        Self {
            id: SeriesId(series.id),
            local_number: series.local_number,
            title: series.title,
            cover: series.cover.map(CoverPath),
            book_count: series.book_count,
            read_count: series.read_count,
            reason: match series.reason {
                catalog::RelatedReason::SameWriter => RelatedReason::SameWriter,
                catalog::RelatedReason::SameArtist => RelatedReason::SameArtist,
                catalog::RelatedReason::SharedTag(tag) => RelatedReason::SharedTag { tag },
            },
            is_adult: adult.counts_as_adult(series.is_rated_adult, series.is_marked_adult),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RelatedReason {
    SameWriter,
    SameArtist,
    SharedTag { tag: String },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesCreator {
    pub name: String,
    /// Empty when the books' details name the creator without saying what they did.
    pub roles: Vec<CreditRole>,
    /// How many series in the library name this creator, this one included.
    pub series_count: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CreatorSeries {
    pub id: SeriesId,
    pub local_number: u32,
    pub title: String,
    pub cover: Option<CoverPath>,
    pub roles: Vec<CreditRole>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum CreditRole {
    Writer,
    Penciller,
    Inker,
    Colourist,
    Letterer,
    CoverArtist,
    Editor,
    Translator,
}

impl SeriesOverview {
    pub(crate) fn described_by(
        self,
        details: SeriesFileDetails,
        detail_sources: SeriesDetailSources,
    ) -> Self {
        Self {
            detail_sources: SeriesDetailSources {
                volumes: self.detail_sources.volumes,
                chapters: self.detail_sources.chapters,
                ..detail_sources
            },
            format: details.format,
            creators: details
                .people
                .into_iter()
                .map(|person| SeriesCreator {
                    roles: credit_roles(&person.roles),
                    name: person.name,
                    series_count: person.series_count,
                })
                .collect(),
            summary: details.summary,
            tags: details.tags,
            ..self
        }
    }

    pub(crate) fn new(
        overview: catalog::SeriesOverview,
        up_next: Option<SeriesBook>,
        seconds_per_page: Option<u32>,
    ) -> Self {
        let seconds_left = overview
            .pages_left
            .zip(seconds_per_page)
            .map(|(pages, seconds)| pages.saturating_mul(seconds));
        Self {
            id: SeriesId(overview.id),
            local_number: overview.local_number,
            earlier_series: Vec::new(),
            title: overview.title,
            year: overview.year.map(|year| year.value),
            detail_sources: SeriesDetailSources::default(),
            book_count: overview.book_count,
            read_count: overview.read_count,
            bookmark_count: overview.bookmark_count,
            connection: SeriesConnection::of(overview.book_count, overview.books_not_connected),
            has_chosen_cover: matches!(overview.cover, Some(SeriesCover::Chosen(_))),
            cover: overview.cover.map(CoverPath),
            folder: overview
                .folder
                .map(|locator| folder_name(&root_folder(&locator))),
            folder_path: folder_path(overview.series_folder.as_deref()),
            up_next,
            format: None,
            creators: Vec::new(),
            summary: None,
            tags: Vec::new(),
            related: Vec::new(),
            seconds_left,
            sections: Vec::new(),
            missing_volumes: Vec::new(),
            numbering: SeriesNumbering::default(),
            volumes_read: None,
            last_volume: None,
        }
    }

    pub(crate) fn taken_over_from(self, earlier: Vec<omnileaf_sync_proto::SeriesId>) -> Self {
        Self {
            earlier_series: earlier.into_iter().map(SeriesId).collect(),
            ..self
        }
    }

    pub(crate) fn related_to(
        self,
        related: Vec<catalog::RelatedSeries>,
        adult: AdultContent,
    ) -> Self {
        Self {
            related: related
                .into_iter()
                .map(|series| RelatedSeries::of(series, adult))
                .collect(),
            ..self
        }
    }

    pub(crate) fn with_volumes_read(self, counted: catalog::VolumesRead) -> Self {
        Self {
            volumes_read: (counted.volumes > 0).then_some(VolumesRead {
                volumes: counted.volumes,
                read: counted.read,
            }),
            ..self
        }
    }

    pub(crate) fn with_sections_read(self, counted: &[catalog::SectionRead]) -> Self {
        let sections = self
            .sections
            .iter()
            .map(|shown| {
                counted
                    .iter()
                    .find(|read| BookSection::from(read.section) == shown.section)
                    .map_or(*shown, |read| SeriesSection {
                        section: shown.section,
                        book_count: read.books,
                        read_count: read.read,
                    })
            })
            .collect();
        Self { sections, ..self }
    }

    pub(crate) fn numbered_by(self, placed: &[Numbering]) -> Self {
        let (numbering, number_sources) = SeriesNumbering::from_placed(placed);
        Self {
            detail_sources: SeriesDetailSources {
                volumes: number_sources.volumes.map(SeriesDetailSource::from),
                chapters: number_sources.loose_chapters.map(SeriesDetailSource::from),
                ..self.detail_sources
            },
            sections: counted_sections(placed),
            missing_volumes: missing_volumes(placed),
            numbering,
            last_volume: last_volume(placed),
            ..self
        }
    }
}

fn folder_path(series_folder: Option<&Path>) -> Vec<String> {
    series_folder
        .into_iter()
        .flat_map(Path::components)
        .map(|folder| folder.as_os_str().to_string_lossy().into_owned())
        .collect()
}

fn counted_sections(placed: &[Numbering]) -> Vec<SeriesSection> {
    let mut sections: Vec<BookSection> = placed
        .iter()
        .map(|numbering| numbering.section().into())
        .collect();
    sections.sort_unstable();
    let mut counted: Vec<SeriesSection> = Vec::new();
    for section in sections {
        match counted.last_mut() {
            Some(last) if last.section == section => {
                last.book_count = last.book_count.saturating_add(1);
            }
            _ => counted.push(SeriesSection {
                section,
                book_count: 1,
                read_count: 0,
            }),
        }
    }
    counted
}

impl From<PersonSeries> for CreatorSeries {
    fn from(series: PersonSeries) -> Self {
        Self {
            id: SeriesId(series.id),
            local_number: series.local_number,
            title: series.title,
            cover: series.cover.map(CoverPath),
            roles: credit_roles(&series.roles),
        }
    }
}

pub(crate) fn credit_roles(roles: &[PersonRole]) -> Vec<CreditRole> {
    roles.iter().copied().map(CreditRole::from).collect()
}

impl From<PersonRole> for CreditRole {
    fn from(role: PersonRole) -> Self {
        match role {
            PersonRole::Writer => Self::Writer,
            PersonRole::Penciller => Self::Penciller,
            PersonRole::Inker => Self::Inker,
            PersonRole::Colourist => Self::Colourist,
            PersonRole::Letterer => Self::Letterer,
            PersonRole::CoverArtist => Self::CoverArtist,
            PersonRole::Editor => Self::Editor,
            PersonRole::Translator => Self::Translator,
        }
    }
}

impl From<CreditRole> for PersonRole {
    fn from(role: CreditRole) -> Self {
        match role {
            CreditRole::Writer => Self::Writer,
            CreditRole::Penciller => Self::Penciller,
            CreditRole::Inker => Self::Inker,
            CreditRole::Colourist => Self::Colourist,
            CreditRole::Letterer => Self::Letterer,
            CreditRole::CoverArtist => Self::CoverArtist,
            CreditRole::Editor => Self::Editor,
            CreditRole::Translator => Self::Translator,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGES_LEFT: u32 = 900;
    const SECONDS_PER_PAGE: u32 = 12;
    const BOOKMARKED_BOOKS: u32 = 3;

    fn catalog_overview() -> catalog::SeriesOverview {
        catalog::SeriesOverview {
            id: omnileaf_sync_proto::SeriesId::local("Sample Series 04").unwrap(),
            local_number: 4,
            title: "Sample Series 04".to_owned(),
            file_title: "Sample Series 04".to_owned(),
            title_source: None,
            year: None,
            language: None,
            book_count: 8,
            read_count: 2,
            cover: None,
            folder: None,
            series_folder: None,
            pages_left: Some(PAGES_LEFT),
            is_rated_adult: false,
            is_marked_adult: false,
            bookmark_count: BOOKMARKED_BOOKS,
            books_not_connected: 0,
        }
    }

    fn overview_with(pages_left: Option<u32>, seconds_per_page: Option<u32>) -> SeriesOverview {
        SeriesOverview::new(
            catalog::SeriesOverview {
                pages_left,
                ..catalog_overview()
            },
            None,
            seconds_per_page,
        )
    }

    fn connection_of(book_count: u32, books_not_connected: u32) -> SeriesConnection {
        SeriesOverview::new(
            catalog::SeriesOverview {
                book_count,
                books_not_connected,
                ..catalog_overview()
            },
            None,
            None,
        )
        .connection
    }

    fn sample_overview() -> SeriesOverview {
        overview_with(Some(PAGES_LEFT), None)
    }

    fn chapter() -> Numbering {
        Numbering::Chapter {
            number: None,
            volume: None,
        }
    }

    fn special() -> Numbering {
        Numbering::Special { number: None }
    }

    fn numbers(first: u32, last: u32) -> catalog::Sourced<catalog::NumberRange> {
        catalog::Sourced {
            value: catalog::NumberRange::new(
                catalog::BookNumber::from_thousandths(first),
                catalog::BookNumber::from_thousandths(last),
            )
            .unwrap(),
            source: catalog::ValueSource::FileName,
        }
    }

    fn volume_range(first: u32, last: u32) -> Numbering {
        Numbering::Volume {
            numbers: numbers(first, last),
        }
    }

    fn volume() -> Numbering {
        volume_range(1000, 1000)
    }

    #[test]
    fn reports_numbering_and_missing_volumes_from_the_same_placed_books() {
        let placed = [
            volume_range(5000, 6000),
            Numbering::Chapter {
                number: Some(numbers(100_000, 100_000)),
                volume: Some(catalog::Sourced {
                    value: catalog::BookNumber::from_thousandths(4000),
                    source: catalog::ValueSource::FolderName,
                }),
            },
            volume_range(1000, 2000),
            volume_range(3500, 3500),
            Numbering::Chapter {
                number: Some(numbers(21_000, 24_000)),
                volume: None,
            },
            Numbering::Chapter {
                number: Some(numbers(20_000, 22_000)),
                volume: None,
            },
            Numbering::Chapter {
                number: Some(numbers(24_500, 24_500)),
                volume: None,
            },
            Numbering::Chapter {
                number: Some(numbers(26_000, 26_000)),
                volume: None,
            },
            chapter(),
            special(),
        ];
        let json = serde_json::to_value(sample_overview().numbered_by(&placed)).unwrap();

        assert_eq!(
            json["numbering"],
            serde_json::json!({
                "volumes": {
                    "ranges": [
                        { "first": 1.0, "last": 2.0 },
                        { "first": 3.5, "last": 3.5 },
                        { "first": 4.0, "last": 6.0 },
                    ],
                    "moreRanges": 0
                },
                "looseChapters": {
                    "ranges": [
                        { "first": 20.0, "last": 24.0 },
                        { "first": 24.5, "last": 24.5 },
                        { "first": 26.0, "last": 26.0 },
                    ],
                    "moreRanges": 0
                }
            })
        );
        assert_eq!(
            json["missingVolumes"],
            serde_json::json!([{ "first": 3.0, "last": 3.0 }])
        );
        assert_eq!(json["lastVolume"], serde_json::json!(6.0));
    }

    #[test]
    fn reports_empty_numbering_for_unplaced_numbers() {
        let overview = sample_overview().numbered_by(&[chapter(), special()]);
        let json = serde_json::to_value(overview).unwrap();

        assert_eq!(
            json["numbering"],
            serde_json::json!({
                "volumes": { "ranges": [], "moreRanges": 0 },
                "looseChapters": { "ranges": [], "moreRanges": 0 }
            })
        );
    }

    #[test]
    fn limits_the_amount_of_sparse_numbering_sent_for_a_large_series() {
        let placed: Vec<_> = (1..=2000)
            .rev()
            .map(|number| volume_range(number * 2000, number * 2000))
            .collect();
        let json = serde_json::to_value(sample_overview().numbered_by(&placed)).unwrap();

        let volumes = &json["numbering"]["volumes"];
        let ranges: Vec<_> = (1..=12)
            .map(|number| {
                let value = f64::from(number * 2);
                serde_json::json!({ "first": value, "last": value })
            })
            .collect();
        assert_eq!(
            volumes,
            &serde_json::json!({ "ranges": ranges, "moreRanges": 1988 })
        );
    }

    fn numbered(
        number: u32,
        source: catalog::ValueSource,
    ) -> catalog::Sourced<catalog::NumberRange> {
        catalog::Sourced {
            value: catalog::NumberRange::single(catalog::BookNumber::from_thousandths(
                number * 1000,
            )),
            source,
        }
    }

    fn volume_from(number: u32, source: catalog::ValueSource) -> Numbering {
        Numbering::Volume {
            numbers: numbered(number, source),
        }
    }

    fn chapter_in_volume_from(volume: u32, source: catalog::ValueSource) -> Numbering {
        Numbering::Chapter {
            number: Some(numbered(1, catalog::ValueSource::Files)),
            volume: Some(catalog::Sourced {
                value: catalog::BookNumber::from_thousandths(volume * 1000),
                source,
            }),
        }
    }

    fn loose_chapter_from(number: u32, source: catalog::ValueSource) -> Numbering {
        Numbering::Chapter {
            number: Some(numbered(number, source)),
            volume: None,
        }
    }

    fn number_sources(
        placed: &[Numbering],
    ) -> (Option<SeriesDetailSource>, Option<SeriesDetailSource>) {
        let sources = sample_overview().numbered_by(placed).detail_sources;
        (sources.volumes, sources.chapters)
    }

    #[test]
    fn names_the_one_source_every_counted_volume_and_chapter_number_comes_from() {
        let placed = [
            volume_from(1, catalog::ValueSource::FileName),
            chapter_in_volume_from(2, catalog::ValueSource::FileName),
            loose_chapter_from(10, catalog::ValueSource::Files),
            loose_chapter_from(11, catalog::ValueSource::Files),
        ];

        assert_eq!(
            number_sources(&placed),
            (
                Some(SeriesDetailSource::FileName),
                Some(SeriesDetailSource::Files)
            )
        );
    }

    #[test]
    fn names_the_source_most_counted_numbers_share_when_they_differ() {
        let placed = [
            chapter_in_volume_from(2, catalog::ValueSource::FolderName),
            volume_from(1, catalog::ValueSource::Files),
            chapter_in_volume_from(3, catalog::ValueSource::FolderName),
            loose_chapter_from(10, catalog::ValueSource::FileName),
            loose_chapter_from(11, catalog::ValueSource::Files),
            loose_chapter_from(12, catalog::ValueSource::FileName),
        ];

        assert_eq!(
            number_sources(&placed),
            (
                Some(SeriesDetailSource::FolderName),
                Some(SeriesDetailSource::FileName)
            )
        );
    }

    #[test]
    fn breaks_a_tie_by_the_source_that_wins_when_a_books_own_sources_compete() {
        let tie =
            |first, second| number_sources(&[volume_from(1, first), volume_from(2, second)]).0;

        assert_eq!(
            (
                tie(
                    catalog::ValueSource::FolderName,
                    catalog::ValueSource::FileName
                ),
                tie(catalog::ValueSource::FileName, catalog::ValueSource::Files),
                tie(
                    catalog::ValueSource::Files,
                    catalog::ValueSource::FolderName
                ),
            ),
            (
                Some(SeriesDetailSource::FileName),
                Some(SeriesDetailSource::Files),
                Some(SeriesDetailSource::Files)
            )
        );
    }

    #[test]
    fn counts_a_volume_held_in_many_chapter_files_once() {
        let placed: Vec<_> = std::iter::repeat_n(
            chapter_in_volume_from(10, catalog::ValueSource::FolderName),
            30,
        )
        .chain((1..=9).map(|number| volume_from(number, catalog::ValueSource::FileName)))
        .collect();

        assert_eq!(
            number_sources(&placed).0,
            Some(SeriesDetailSource::FileName)
        );
    }

    #[test]
    fn counts_a_number_held_in_two_formats_once_with_the_source_its_books_share() {
        let placed = [
            volume_from(3, catalog::ValueSource::FolderName),
            volume_from(3, catalog::ValueSource::FileName),
            volume_from(4, catalog::ValueSource::FolderName),
            loose_chapter_from(5, catalog::ValueSource::FileName),
            loose_chapter_from(5, catalog::ValueSource::FileName),
            loose_chapter_from(6, catalog::ValueSource::Files),
        ];

        assert_eq!(
            number_sources(&placed),
            (
                Some(SeriesDetailSource::FileName),
                Some(SeriesDetailSource::Files)
            )
        );
    }

    #[test]
    fn names_no_number_source_when_no_book_is_counted_by_its_number() {
        let placed = [
            chapter(),
            special(),
            Numbering::Special {
                number: Some(numbered(1, catalog::ValueSource::FileName)),
            },
        ];

        assert_eq!(number_sources(&placed), (None, None));
    }

    #[test]
    fn names_only_the_chapters_source_in_a_series_of_loose_chapters() {
        let placed = [loose_chapter_from(10, catalog::ValueSource::FileName)];

        assert_eq!(
            number_sources(&placed),
            (None, Some(SeriesDetailSource::FileName))
        );
    }

    #[test]
    fn names_only_the_volumes_source_in_a_series_of_volumes() {
        let placed = [
            volume_from(1, catalog::ValueSource::FileName),
            chapter_in_volume_from(2, catalog::ValueSource::FileName),
        ];

        assert_eq!(
            number_sources(&placed),
            (Some(SeriesDetailSource::FileName), None)
        );
    }

    const EVERY_SOURCE: SeriesDetailSources = SeriesDetailSources {
        title: Some(SeriesDetailSource::Edited),
        year: Some(SeriesDetailSource::FolderName),
        creators: Some(SeriesDetailSource::Files),
        volumes: None,
        chapters: None,
        format: Some(SeriesDetailSource::Files),
    };

    #[test]
    fn keeps_all_six_sources_whichever_comes_first_the_details_or_the_numbers() {
        let placed = [
            volume_from(1, catalog::ValueSource::FileName),
            loose_chapter_from(10, catalog::ValueSource::Files),
        ];
        let described_first = sample_overview()
            .described_by(SeriesFileDetails::default(), EVERY_SOURCE)
            .numbered_by(&placed);
        let numbered_first = sample_overview()
            .numbered_by(&placed)
            .described_by(SeriesFileDetails::default(), EVERY_SOURCE);
        let all_six = serde_json::json!({
            "title": "edited",
            "year": "folderName",
            "creators": "files",
            "volumes": "fileName",
            "chapters": "files",
            "format": "files"
        });

        assert_eq!(
            [described_first, numbered_first]
                .map(|overview| serde_json::to_value(overview).unwrap()["detailSources"].clone()),
            [all_six.clone(), all_six]
        );
    }

    fn format_source(format: Option<&str>, edits: &SeriesEdits) -> Option<SeriesDetailSource> {
        let files = SeriesFileDetails {
            format: format.map(str::to_owned),
            ..SeriesFileDetails::default()
        };
        SeriesDetailSources::of(&catalog_overview(), &files, edits).format
    }

    #[test]
    fn says_the_format_comes_from_the_files_even_when_other_details_are_edited() {
        let everything_edited = SeriesEdits {
            title: Some("Edited title".to_owned()),
            summary: Some("Edited summary.".to_owned()),
            people: Some(Vec::new()),
            tags: Some(Vec::new()),
            is_adult: true,
        };

        assert_eq!(
            (
                format_source(Some("Manga"), &SeriesEdits::default()),
                format_source(Some("Manga"), &everything_edited),
            ),
            (
                Some(SeriesDetailSource::Files),
                Some(SeriesDetailSource::Files)
            )
        );
    }

    #[test]
    fn names_no_format_source_when_the_files_give_no_format() {
        assert_eq!(format_source(None, &SeriesEdits::default()), None);
    }

    #[test]
    fn shows_a_series_with_every_book_connected_as_connected() {
        assert_eq!(connection_of(8, 0), SeriesConnection::Connected);
    }

    #[test]
    fn shows_a_series_with_some_books_not_connected_as_partly_connected_with_their_count() {
        assert_eq!(
            connection_of(8, 3),
            SeriesConnection::PartlyConnected {
                books_not_connected: 3
            }
        );
    }

    #[test]
    fn shows_a_series_with_every_book_not_connected_as_not_connected() {
        assert_eq!(connection_of(8, 8), SeriesConnection::NotConnected);
    }

    #[test]
    fn tells_the_interface_a_series_connection_by_its_kind() {
        let connection = connection_of(8, 3);

        let json = serde_json::to_value(connection).unwrap();

        assert_eq!(
            json,
            serde_json::json!({ "kind": "partlyConnected", "booksNotConnected": 3 })
        );
    }

    #[test]
    fn shows_a_series_with_no_books_as_connected() {
        assert_eq!(connection_of(0, 0), SeriesConnection::Connected);
    }

    #[test]
    fn counts_the_books_in_each_section_holding_one_in_reading_order() {
        let placed = [
            special(),
            chapter(),
            volume(),
            chapter(),
            special(),
            chapter(),
        ];

        let overview = sample_overview().numbered_by(&placed);

        assert_eq!(
            overview.sections,
            [
                SeriesSection {
                    section: BookSection::Volumes,
                    book_count: 1,
                    read_count: 0,
                },
                SeriesSection {
                    section: BookSection::Chapters,
                    book_count: 3,
                    read_count: 0,
                },
                SeriesSection {
                    section: BookSection::Specials,
                    book_count: 2,
                    read_count: 0,
                },
            ]
        );
    }

    #[test]
    fn counts_the_books_read_in_each_section_over_the_books_it_counts() {
        let placed = [volume(), chapter(), chapter(), special()];

        let overview = sample_overview().numbered_by(&placed).with_sections_read(&[
            catalog::SectionRead {
                section: catalog::BookSection::Volumes,
                books: 1,
                read: 1,
            },
            catalog::SectionRead {
                section: catalog::BookSection::Chapters,
                books: 2,
                read: 1,
            },
        ]);

        assert_eq!(
            overview.sections,
            [
                SeriesSection {
                    section: BookSection::Volumes,
                    book_count: 1,
                    read_count: 1,
                },
                SeriesSection {
                    section: BookSection::Chapters,
                    book_count: 2,
                    read_count: 1,
                },
                SeriesSection {
                    section: BookSection::Specials,
                    book_count: 1,
                    read_count: 0,
                },
            ]
        );
    }

    #[test]
    fn counts_the_volumes_and_those_read() {
        let overview = sample_overview().with_volumes_read(catalog::VolumesRead {
            volumes: 12,
            read: 9,
        });

        assert_eq!(
            overview.volumes_read,
            Some(VolumesRead {
                volumes: 12,
                read: 9
            })
        );
    }

    #[test]
    fn counts_no_volumes_read_in_a_series_without_volumes() {
        let overview = sample_overview().with_volumes_read(catalog::VolumesRead {
            volumes: 0,
            read: 0,
        });

        assert_eq!(overview.volumes_read, None);
    }

    #[test]
    fn lists_no_section_for_a_series_with_no_placed_book() {
        let overview = sample_overview().numbered_by(&[]);

        assert_eq!(
            (overview.sections, overview.last_volume),
            (Vec::new(), None)
        );
    }

    #[test]
    fn finds_no_related_series_until_the_library_reads_creators_and_tags() {
        assert_eq!(sample_overview().related, Vec::new());
    }

    #[test]
    fn tells_the_interface_whether_a_related_series_counts_as_18_plus() {
        let related = RelatedSeries {
            id: sample_overview().id,
            local_number: 7,
            title: "Sample Series 07".to_owned(),
            cover: None,
            book_count: 5,
            read_count: 3,
            reason: RelatedReason::SameWriter,
            is_adult: true,
        };

        let json = serde_json::to_value(related).unwrap();

        assert_eq!(json["isAdult"], serde_json::json!(true));
    }

    #[test]
    fn knows_no_time_left_until_the_library_times_reading() {
        assert_eq!(sample_overview().seconds_left, None);
    }

    #[test]
    fn knows_no_time_left_while_a_book_left_has_no_page_count() {
        let overview = overview_with(None, Some(SECONDS_PER_PAGE));

        assert_eq!(overview.seconds_left, None);
    }

    #[test]
    fn times_the_pages_left_at_the_reading_speed() {
        let overview = overview_with(Some(PAGES_LEFT), Some(SECONDS_PER_PAGE));

        assert_eq!(overview.seconds_left, Some(PAGES_LEFT * SECONDS_PER_PAGE));
    }

    #[test]
    fn names_each_folder_from_inside_the_linked_folder_down_to_the_series_own() {
        let overview = SeriesOverview::new(
            catalog::SeriesOverview {
                series_folder: Some(Path::new("Manga").join("Sample Series 04")),
                ..catalog_overview()
            },
            None,
            None,
        );

        assert_eq!(overview.folder_path, ["Manga", "Sample Series 04"]);
    }

    #[test]
    fn names_no_folder_path_for_a_series_filed_by_name() {
        let overview = SeriesOverview::new(catalog_overview(), None, None);

        assert_eq!(overview.folder_path, Vec::<String>::new());
    }

    #[test]
    fn crosses_how_many_books_hold_a_bookmark() {
        assert_eq!(sample_overview().bookmark_count, BOOKMARKED_BOOKS);
    }

    #[test]
    fn leaves_a_series_format_creators_summary_and_tags_empty_until_the_library_reads_its_details()
    {
        let overview = sample_overview();

        assert_eq!(
            (
                overview.format,
                overview.creators,
                overview.summary,
                overview.tags
            ),
            (None, Vec::new(), None, Vec::new())
        );
    }
}
