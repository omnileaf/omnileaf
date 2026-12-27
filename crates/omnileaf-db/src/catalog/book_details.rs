use std::collections::BTreeSet;

use omnileaf_sync_proto::BookId;
use rusqlite::{CachedStatement, Connection, OptionalExtension, Statement, Transaction};
use serde::{Deserialize, Serialize};

use crate::{Error, title_key::TitleCollation};

pub const DETAILS_READER_VERSION: u32 = 1;

const RECORD_DETAILS: &str = "INSERT INTO book_details (
        book_id, series, number, title, volume, summary, publisher, format, language,
        reading_direction, age_rating, year, is_manga, reader_version
    )
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
    ON CONFLICT (book_id) DO UPDATE SET
        series = excluded.series,
        number = excluded.number,
        title = excluded.title,
        volume = excluded.volume,
        summary = excluded.summary,
        publisher = excluded.publisher,
        format = excluded.format,
        language = excluded.language,
        reading_direction = excluded.reading_direction,
        age_rating = excluded.age_rating,
        year = excluded.year,
        is_manga = excluded.is_manga
    WHERE (series, number, title, volume, summary, publisher, format, language,
            reading_direction, age_rating, year, is_manga)
        IS NOT (excluded.series, excluded.number, excluded.title, excluded.volume,
            excluded.summary, excluded.publisher, excluded.format, excluded.language,
            excluded.reading_direction, excluded.age_rating, excluded.year, excluded.is_manga)";
const READING_DIRECTION: &str = "SELECT reading_direction FROM book_details WHERE book_id = ?1";
pub(crate) const READ_BOOK_AGAIN: &str =
    "UPDATE book_details SET reader_version = 0 WHERE book_id = ?1";
const MARK_DETAILS_READ: &str =
    "UPDATE book_details SET reader_version = ?2 WHERE book_id = ?1 AND reader_version != ?2";

const PEOPLE: NamedRows = NamedRows {
    stored: "SELECT role, name FROM book_person WHERE book_id = ?1",
    add: "INSERT INTO book_person (book_id, role, name, name_key) VALUES (?1, ?2, ?3, ?4)",
    remove: "DELETE FROM book_person WHERE book_id = ?1 AND role = ?2 AND name = ?3",
};

const TAGS: NamedRows = NamedRows {
    stored: "SELECT kind, name FROM book_tag WHERE book_id = ?1",
    add: "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, ?2, ?3)",
    remove: "DELETE FROM book_tag WHERE book_id = ?1 AND kind = ?2 AND name = ?3",
};

const GENRE: &str = "genre";
const TAG: &str = "tag";

struct NamedRows {
    stored: &'static str,
    add: &'static str,
    remove: &'static str,
}

type Named = BTreeSet<(String, String)>;

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
pub struct BookDetails {
    pub series: Option<String>,
    pub number: Option<String>,
    pub title: Option<String>,
    pub volume: Option<u32>,
    pub summary: Option<String>,
    pub people: Vec<BookPerson>,
    pub publisher: Option<String>,
    pub format: Option<String>,
    pub genres: Vec<String>,
    pub tags: Vec<String>,
    pub language: Option<String>,
    pub reading_direction: Option<ReadingDirection>,
    pub age_rating: Option<AgeRating>,
    pub year: Option<u16>,
    pub is_manga: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub struct BookPerson {
    pub role: PersonRole,
    pub name: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub enum PersonRole {
    Writer,
    Penciller,
    Inker,
    Colourist,
    Letterer,
    CoverArtist,
    Editor,
    Translator,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub enum ReadingDirection {
    LeftToRight,
    RightToLeft,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub enum AgeRating {
    EarlyChildhood,
    Everyone,
    Everyone10,
    G,
    KidsToAdults,
    Pg,
    Teen,
    Ma15,
    Mature17,
    M,
    AdultsOnly18,
    R18,
    X18,
}

/// The direction the book's details gave when they were last read.
pub fn written_reading_direction(
    connection: &Connection,
    book: BookId,
) -> Result<Option<ReadingDirection>, Error> {
    let stored: Option<Option<String>> = connection
        .prepare_cached(READING_DIRECTION)?
        .query_row([book.as_bytes()], |row| row.get(0))
        .optional()?;
    Ok(stored
        .flatten()
        .and_then(|stored| ReadingDirection::from_stored(&stored)))
}

pub(crate) struct DetailsRecorder<'t> {
    details: CachedStatement<'t>,
    read: CachedStatement<'t>,
    read_again: CachedStatement<'t>,
    people: NamedStatements<'t>,
    tags: NamedStatements<'t>,
}

struct NamedStatements<'t> {
    stored: CachedStatement<'t>,
    add: CachedStatement<'t>,
    remove: CachedStatement<'t>,
}

impl<'t> DetailsRecorder<'t> {
    pub(crate) fn new(transaction: &'t Transaction<'_>) -> Result<Self, Error> {
        Ok(Self {
            details: transaction.prepare_cached(RECORD_DETAILS)?,
            read: transaction.prepare_cached(MARK_DETAILS_READ)?,
            read_again: transaction.prepare_cached(READ_BOOK_AGAIN)?,
            people: PEOPLE.prepare(transaction)?,
            tags: TAGS.prepare(transaction)?,
        })
    }

    /// Keeps what was read of the book before and has the next rescan read it again.
    pub(crate) fn keep_unread(&mut self, book: BookId) -> Result<(), Error> {
        self.read_again.execute([book.as_bytes()])?;
        Ok(())
    }

    pub(crate) fn record(
        &mut self,
        book: BookId,
        details: &BookDetails,
        collation: &TitleCollation,
    ) -> Result<(), Error> {
        self.details.execute((
            book.as_bytes(),
            &details.series,
            &details.number,
            &details.title,
            details.volume,
            &details.summary,
            &details.publisher,
            &details.format,
            &details.language,
            details.reading_direction.map(ReadingDirection::as_stored),
            details.age_rating.map(AgeRating::as_stored),
            details.year,
            details.is_manga,
            DETAILS_READER_VERSION,
        ))?;
        self.read
            .execute((book.as_bytes(), DETAILS_READER_VERSION))?;
        self.people
            .keep(book, &details.named_people(), |add, role, name| {
                add.execute((book.as_bytes(), role, name, collation.key(name)))
            })?;
        self.tags
            .keep(book, &details.named_tags(), |add, kind, name| {
                add.execute((book.as_bytes(), kind, name))
            })
    }
}

impl BookDetails {
    fn named_people(&self) -> Named {
        self.people
            .iter()
            .map(|person| (person.role.as_stored().to_owned(), person.name.clone()))
            .collect()
    }

    fn named_tags(&self) -> Named {
        let genres = self.genres.iter().map(|genre| (GENRE, genre));
        let tags = self.tags.iter().map(|tag| (TAG, tag));
        genres
            .chain(tags)
            .map(|(kind, name)| (kind.to_owned(), name.clone()))
            .collect()
    }
}

impl NamedRows {
    fn prepare<'t>(&self, transaction: &'t Transaction<'_>) -> Result<NamedStatements<'t>, Error> {
        Ok(NamedStatements {
            stored: transaction.prepare_cached(self.stored)?,
            add: transaction.prepare_cached(self.add)?,
            remove: transaction.prepare_cached(self.remove)?,
        })
    }
}

impl NamedStatements<'_> {
    fn keep(
        &mut self,
        book: BookId,
        wanted: &Named,
        add: impl Fn(&mut Statement<'_>, &str, &str) -> rusqlite::Result<usize>,
    ) -> Result<(), Error> {
        let stored: Named = self
            .stored
            .query_map([book.as_bytes()], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        for (code, name) in stored.difference(wanted) {
            self.remove.execute((book.as_bytes(), code, name))?;
        }
        for (code, name) in wanted.difference(&stored) {
            add(&mut self.add, code, name)?;
        }
        Ok(())
    }
}

impl PersonRole {
    pub(crate) const ALL: [Self; 8] = [
        Self::Writer,
        Self::Penciller,
        Self::Inker,
        Self::Colourist,
        Self::Letterer,
        Self::CoverArtist,
        Self::Editor,
        Self::Translator,
    ];

    pub(crate) fn stored(name: String) -> Result<Self, Error> {
        Self::ALL
            .into_iter()
            .find(|role| role.as_stored() == name)
            .ok_or(Error::UnsupportedPersonRole { name })
    }

    pub(crate) const fn as_stored(self) -> &'static str {
        match self {
            Self::Writer => "writer",
            Self::Penciller => "penciller",
            Self::Inker => "inker",
            Self::Colourist => "colourist",
            Self::Letterer => "letterer",
            Self::CoverArtist => "cover_artist",
            Self::Editor => "editor",
            Self::Translator => "translator",
        }
    }
}

impl ReadingDirection {
    fn from_stored(stored: &str) -> Option<Self> {
        [Self::LeftToRight, Self::RightToLeft]
            .into_iter()
            .find(|direction| direction.as_stored() == stored)
    }

    const fn as_stored(self) -> &'static str {
        match self {
            Self::LeftToRight => "left_to_right",
            Self::RightToLeft => "right_to_left",
        }
    }
}

impl AgeRating {
    const fn as_stored(self) -> &'static str {
        match self {
            Self::EarlyChildhood => "early_childhood",
            Self::Everyone => "everyone",
            Self::Everyone10 => "everyone_10",
            Self::G => "g",
            Self::KidsToAdults => "kids_to_adults",
            Self::Pg => "pg",
            Self::Teen => "teen",
            Self::Ma15 => "ma_15",
            Self::Mature17 => "mature_17",
            Self::M => "m",
            Self::AdultsOnly18 => "adults_only_18",
            Self::R18 => "r_18",
            Self::X18 => "x_18",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn marks_a_book_s_details_read_through_its_key() {
        let scratch = ScratchLibrary::new("details-read-plan");

        let plan = scratch.query_plan(MARK_DETAILS_READ);

        assert_eq!(plan, ["SEARCH book_details USING PRIMARY KEY (book_id=?)"]);
    }
}
