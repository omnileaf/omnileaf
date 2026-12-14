use omnileaf_db::{
    Connection,
    catalog::{
        ChapterSuggestion, Page, PageRequest, SearchText, SeriesFilter, SeriesListing, SeriesOrder,
        SeriesSearch, SeriesSort, SeriesSummary, Spelling, SpellingAsked, findable_spelling,
        search_chapters, search_chapters_count, search_count, search_page, series_count,
        series_page,
    },
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    AdultContent, ChapterHitPage, LibraryFilter, LibraryListing, adult_content::AdultView,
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

    pub(crate) fn page(
        &self,
        connection: &Connection,
        request: &PageRequest,
    ) -> Result<Page<SeriesSummary>, omnileaf_db::Error> {
        match self {
            Self::Text(search) => search_page(connection, search, request),
            Self::Filter(filter) => series_page(connection, &by_title(filter.clone()), request),
        }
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
