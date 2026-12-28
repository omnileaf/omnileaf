use omnileaf_db::{
    Connection,
    catalog::{
        self, ChapterSuggestion, Page, PageRequest, SearchText, SeriesFilter, SeriesFindings,
        SeriesListing, SeriesOrder, SeriesSearch, SeriesSort, SeriesSummary, Spelling,
        SpellingAsked, findable_spelling, search_chapters, search_chapters_count, search_count,
        search_findings, search_page, search_page_by_name, series_count, series_page,
    },
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    AdultContent, BookId, BookKind, ChapterHitPage, CreditRole, LibraryFilter, LibraryListing,
    LibrarySeries, NumberRange, SeriesCursor, adult_content::AdultView,
    library_book::kind_and_numbers,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySearch {
    /// Text of nothing but white space finds every series the filter lets through.
    pub text: String,
    pub filter: LibraryFilter,
}

impl LibrarySearch {
    pub const MAX_CHARS: u16 = SearchText::MAX_CHARS;
}

/// What a search that found nothing was likely meant to be.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SpellingSuggestion {
    pub text: String,
    /// The series holding the chapter, when the text is a chapter title rather than a series'.
    pub chapter_of: Option<String>,
}

impl SpellingSuggestion {
    fn of_series(text: String) -> Self {
        Self {
            text,
            chapter_of: None,
        }
    }

    fn of_chapter(suggestion: ChapterSuggestion, adult: AdultView) -> Self {
        Self {
            text: suggestion.chapter_words,
            chapter_of: (!adult.in_screenshot_mode()).then_some(suggestion.series_title),
        }
    }
}

/// The titles a search lists on a platform: every platform lists series, and some list chapter titles under them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ListedTitles {
    Series,
    SeriesAndChapters,
}

/// When a search runs, for the filters that read the clock or the reading speed.
#[derive(Clone, Copy)]
pub(crate) struct SearchedAt {
    pub(crate) now_ms: i64,
    pub(crate) seconds_per_page: Option<u32>,
}

pub(crate) fn spelling_suggestion(
    connection: &Connection,
    search: &LibrarySearch,
    listed: ListedTitles,
    adult: AdultView,
    at: SearchedAt,
) -> Result<Option<SpellingSuggestion>, omnileaf_db::Error> {
    if search.text.chars().count() > usize::from(LibrarySearch::MAX_CHARS) {
        return Ok(None);
    }
    let filter = search.filter.at(at.now_ms, adult, at.seconds_per_page);
    let every_series = LibraryListing::default().filter.at(at.now_ms, adult, None);
    let asked = SpellingAsked {
        text: &search.text,
        filter: &filter,
        every_series: &every_series,
        lists_chapters: listed == ListedTitles::SeriesAndChapters,
        hiding: adult.hiding(),
    };
    Ok(
        findable_spelling(connection, &asked)?.map(|spelling| match spelling {
            Spelling::Series(words) => SpellingSuggestion::of_series(words),
            Spelling::Chapter(chapter) => SpellingSuggestion::of_chapter(chapter, adult),
        }),
    )
}

/// Whether a search says what matched each series and where its reading stands, which a list of titles alone has no use for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FoundDetail {
    Reasons,
    TitlesOnly,
}

/// A field of a series the searched words matched, named with the words it holds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "field", rename_all = "camelCase")]
pub enum SeriesMatch {
    Title,
    Tag {
        name: String,
    },
    /// The role is absent for a person their books credit without one.
    Person {
        name: String,
        role: Option<CreditRole>,
    },
    /// The first chapter in reading order whose own title, from its file's details, holds the words.
    ChapterTitle {
        title: String,
    },
}

/// The book a series is being read in and the page it was left on, as its Continue card names them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReadingPlace {
    pub book: BookId,
    /// Counting from 1 in the series' order.
    pub position: u32,
    pub title: String,
    /// Absent, like the numbers, for a book found before the library read numbers from names, until it is scanned again.
    pub kind: Option<BookKind>,
    pub numbers: Option<NumberRange>,
    /// Counting from 1.
    pub page: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FoundSeries {
    pub series: LibrarySeries,
    /// The first fields the words matched, the title first, then tags, then people, then a chapter's title; empty for a search with no words.
    pub matched: Vec<SeriesMatch>,
    pub place: Option<ReadingPlace>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FoundSeriesPage {
    pub series: Vec<FoundSeries>,
    pub next: Option<SeriesCursor>,
}

impl From<catalog::MatchedField> for SeriesMatch {
    fn from(field: catalog::MatchedField) -> Self {
        match field {
            catalog::MatchedField::Title => Self::Title,
            catalog::MatchedField::Tag { name } => Self::Tag { name },
            catalog::MatchedField::Person { name, role } => Self::Person {
                name,
                role: role.map(Into::into),
            },
            catalog::MatchedField::ChapterTitle { title } => Self::ChapterTitle { title },
        }
    }
}

impl From<catalog::ReadingPlace> for ReadingPlace {
    fn from(place: catalog::ReadingPlace) -> Self {
        let (kind, numbers) = kind_and_numbers(place.numbering);
        Self {
            book: BookId(place.book),
            position: place.position,
            title: place.title,
            kind,
            numbers,
            page: place.position_page.saturating_add(1),
        }
    }
}

impl FoundSeriesPage {
    pub(crate) fn new(
        page: Page<SeriesSummary>,
        findings: Vec<SeriesFindings>,
        adult: AdultContent,
    ) -> Self {
        Self {
            series: page
                .items
                .into_iter()
                .zip(findings)
                .map(|(series, findings)| FoundSeries {
                    series: LibrarySeries::new(series, adult),
                    matched: findings.matched.into_iter().map(Into::into).collect(),
                    place: findings.place.map(Into::into),
                })
                .collect(),
            next: page.next.map(SeriesCursor),
        }
    }
}

pub(crate) enum StoredSearch {
    Text(SeriesSearch),
    Filter(SeriesFilter),
}

impl StoredSearch {
    pub(crate) fn parse(
        search: &LibrarySearch,
        now_ms: i64,
        adult: AdultView,
        seconds_per_page: Option<u32>,
    ) -> Result<Self, omnileaf_db::Error> {
        let filter = search.filter.at(now_ms, adult, seconds_per_page);
        Ok(match SearchText::parse(&search.text)? {
            Some(text) => Self::Text(SeriesSearch { text, filter }),
            None => Self::Filter(filter),
        })
    }

    /// Leaves a series only a chapter's title finds out of a list of titles alone, which could not say why it is there.
    pub(crate) fn page(
        &self,
        connection: &Connection,
        request: &PageRequest,
        detail: FoundDetail,
    ) -> Result<Page<SeriesSummary>, omnileaf_db::Error> {
        match self {
            Self::Text(search) => match detail {
                FoundDetail::Reasons => search_page(connection, search, request),
                FoundDetail::TitlesOnly => search_page_by_name(connection, search, request),
            },
            Self::Filter(filter) => series_page(connection, &by_title(filter.clone()), request),
        }
    }

    pub(crate) fn findings(
        &self,
        connection: &Connection,
        found: &[SeriesSummary],
    ) -> Result<Vec<SeriesFindings>, omnileaf_db::Error> {
        let text = match self {
            Self::Text(search) => Some(&search.text),
            Self::Filter(_) => None,
        };
        search_findings(connection, text, found)
    }

    pub(crate) fn chapters(
        &self,
        connection: &Connection,
        request: &PageRequest,
        adult: AdultContent,
    ) -> Result<ChapterHitPage, omnileaf_db::Error> {
        let Self::Text(search) = self else {
            return Ok(ChapterHitPage::empty());
        };
        Ok(ChapterHitPage::new(
            search_chapters(connection, search, request)?,
            search_chapters_count(connection, search)?,
            adult,
        ))
    }

    pub(crate) fn count(&self, connection: &Connection) -> Result<u32, omnileaf_db::Error> {
        match self {
            Self::Text(search) => search_count(connection, search),
            Self::Filter(filter) => series_count(connection, filter),
        }
    }
}

const fn by_title(filter: SeriesFilter) -> SeriesListing {
    SeriesListing {
        sort: SeriesSort::ascending(SeriesOrder::Title),
        filter,
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_db::catalog::{BookNumber, Numbering, Sourced, ValueSource};
    use serde_json::json;

    use super::*;

    fn stored_book() -> omnileaf_sync_proto::BookId {
        omnileaf_sync_proto::BookId::local(
            &omnileaf_sync_proto::Fingerprint::pmf1([omnileaf_sync_proto::ImageEntry {
                crc32: 3,
                size: 1,
            }])
            .unwrap(),
        )
    }

    #[test]
    fn hands_each_matched_field_over_named_by_its_kind() {
        let fields = [
            catalog::MatchedField::Title,
            catalog::MatchedField::Tag {
                name: "Sea".to_owned(),
            },
            catalog::MatchedField::Person {
                name: "Author A".to_owned(),
                role: Some(catalog::PersonRole::Writer),
            },
            catalog::MatchedField::Person {
                name: "Author B".to_owned(),
                role: None,
            },
            catalog::MatchedField::ChapterTitle {
                title: "Harbour Gate at Night".to_owned(),
            },
        ];

        let json: Vec<serde_json::Value> = fields
            .into_iter()
            .map(|field| serde_json::to_value(SeriesMatch::from(field)).unwrap())
            .collect();

        assert_eq!(
            json,
            [
                json!({ "field": "title" }),
                json!({ "field": "tag", "name": "Sea" }),
                json!({ "field": "person", "name": "Author A", "role": "writer" }),
                json!({ "field": "person", "name": "Author B", "role": null }),
                json!({ "field": "chapterTitle", "title": "Harbour Gate at Night" }),
            ]
        );
    }

    #[test]
    fn hands_a_reading_place_over_with_its_book_s_numbers_and_the_page_counted_from_1() {
        let volume = BookNumber::from_thousandths(3000);
        let place = catalog::ReadingPlace {
            book: stored_book(),
            position: 3,
            title: "Sample Series 04 v03".to_owned(),
            numbering: Some(Numbering::Volume {
                numbers: Sourced {
                    value: catalog::NumberRange::single(volume),
                    source: ValueSource::FileName,
                },
            }),
            position_page: 13,
        };

        let json = serde_json::to_value(ReadingPlace::from(place)).unwrap();

        assert_eq!(
            json,
            json!({
                "book": stored_book().to_string(),
                "position": 3,
                "title": "Sample Series 04 v03",
                "kind": "volume",
                "numbers": { "first": 3.0, "last": 3.0 },
                "page": 14,
            })
        );
    }
}
