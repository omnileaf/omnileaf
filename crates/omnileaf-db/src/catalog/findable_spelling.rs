use rusqlite::Connection;

use super::{
    ChapterSuggestion, SearchText, SeriesFilter, SeriesSearch,
    chapter_search::search_finds_a_chapter, closest_chapter_title, closest_title_words,
    series_search::search_finds_a_series,
};
use crate::{Error, adult_content::AdultHiding};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Spelling {
    Series(String),
    Chapter(ChapterSuggestion),
}

/// A search that found nothing: the text as typed, the person's filter, the filter every shown series passes, and whether chapter titles are listed beside series.
#[derive(Clone, Debug)]
pub struct SpellingAsked<'a> {
    pub text: &'a str,
    pub filter: &'a SeriesFilter,
    pub every_series: &'a SeriesFilter,
    pub lists_chapters: bool,
    pub hiding: AdultHiding,
}

/// Offers nothing for text that already finds a series or a chapter title, and only words whose own search, through the same filter, lists something.
#[tracing::instrument(skip_all, fields(lists_chapters = asked.lists_chapters))]
pub fn findable_spelling(
    connection: &Connection,
    asked: &SpellingAsked<'_>,
) -> Result<Option<Spelling>, Error> {
    if finds(connection, asked.text, asked.every_series, true)? {
        return Ok(None);
    }
    if let Some(words) = closest_title_words(connection, asked.text, asked.hiding)?
        && finds(connection, &words, asked.filter, asked.lists_chapters)?
    {
        return Ok(Some(Spelling::Series(words)));
    }
    if !asked.lists_chapters {
        return Ok(None);
    }
    match closest_chapter_title(connection, asked.text, asked.hiding)? {
        Some(chapter) if finds(connection, &chapter.chapter_words, asked.filter, true)? => {
            Ok(Some(Spelling::Chapter(chapter)))
        }
        _ => Ok(None),
    }
}

fn finds(
    connection: &Connection,
    text: &str,
    filter: &SeriesFilter,
    with_chapters: bool,
) -> Result<bool, Error> {
    let Some(text) = SearchText::parse(text)? else {
        return Ok(false);
    };
    let search = SeriesSearch {
        text,
        filter: filter.clone(),
    };
    Ok(search_finds_a_series(connection, &search)?
        || (with_chapters && search_finds_a_chapter(connection, &search)?))
}
