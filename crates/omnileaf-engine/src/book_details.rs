use std::path::Path;

use omnileaf_db::{
    catalog::{AgeRating, BookDetails, BookPerson, PersonRole, ReadingDirection},
    limits::MAX_NAME_BYTES,
};
use omnileaf_formats::{self as formats, Book, ComicInfo, FormatError};

use crate::error_chain::describe_error;

/// The details written in the book, none while a failed read leaves them unknown, or an error when the file didn't come in time.
pub(crate) fn read_details(
    book: &mut Book,
    file: &Path,
) -> Result<Option<BookDetails>, FormatError> {
    let error = match book.comic_info() {
        Ok(comic_info) => return Ok(Some(comic_info.map(details_of).unwrap_or_default())),
        Err(error) if error.has_timed_out() => return Err(error),
        Err(error) => error,
    };
    tracing::warn!(
        file = %file.display(),
        error = %describe_error(&error),
        "keep no details for a book whose ComicInfo can't be read"
    );
    Ok((!error.is_failed_read()).then(BookDetails::default))
}

fn details_of(info: ComicInfo) -> BookDetails {
    let people = [
        (PersonRole::Writer, info.writers),
        (PersonRole::Penciller, info.pencillers),
        (PersonRole::Inker, info.inkers),
        (PersonRole::Colourist, info.colourists),
        (PersonRole::Letterer, info.letterers),
        (PersonRole::CoverArtist, info.cover_artists),
        (PersonRole::Editor, info.editors),
        (PersonRole::Translator, info.translators),
    ]
    .into_iter()
    .flat_map(|(role, names)| names.into_iter().map(move |name| BookPerson { role, name }))
    .collect();
    BookDetails {
        series: info.series,
        number: info.number,
        title: info.title.map(within_a_name),
        volume: info.volume,
        summary: info.summary,
        people,
        publisher: info.publisher,
        format: info.format,
        genres: info.genres,
        tags: info.tags,
        language: info.language,
        reading_direction: info.reading_direction.map(stored_direction),
        age_rating: info.age_rating.map(stored_rating),
        year: info.year,
        is_manga: info.is_manga,
    }
}

fn within_a_name(mut title: String) -> String {
    title.truncate(title.floor_char_boundary(MAX_NAME_BYTES));
    title
}

const fn stored_direction(direction: formats::ReadingDirection) -> ReadingDirection {
    match direction {
        formats::ReadingDirection::LeftToRight => ReadingDirection::LeftToRight,
        formats::ReadingDirection::RightToLeft => ReadingDirection::RightToLeft,
    }
}

const fn stored_rating(rating: formats::AgeRating) -> AgeRating {
    match rating {
        formats::AgeRating::EarlyChildhood => AgeRating::EarlyChildhood,
        formats::AgeRating::Everyone => AgeRating::Everyone,
        formats::AgeRating::Everyone10 => AgeRating::Everyone10,
        formats::AgeRating::G => AgeRating::G,
        formats::AgeRating::KidsToAdults => AgeRating::KidsToAdults,
        formats::AgeRating::Pg => AgeRating::Pg,
        formats::AgeRating::Teen => AgeRating::Teen,
        formats::AgeRating::Ma15 => AgeRating::Ma15,
        formats::AgeRating::Mature17 => AgeRating::Mature17,
        formats::AgeRating::M => AgeRating::M,
        formats::AgeRating::AdultsOnly18 => AgeRating::AdultsOnly18,
        formats::AgeRating::R18 => AgeRating::R18,
        formats::AgeRating::X18 => AgeRating::X18,
    }
}
