use omnileaf_sync_proto::BookId;
use rusqlite::{Connection, OptionalExtension, Row, ToSql, Transaction};

use crate::Error;

const THE_CHOICE: i64 = 1;

const STORED_CHOICE: &str = "SELECT treatment, counts_age_ratings
    FROM adult_content
    WHERE id = ?1";

const BOOK_RATING: &str =
    "SELECT series.adult_rated_books - series.marked_adult > 0 AS is_rated_adult,
        series.marked_adult = 1 AS is_marked_adult
    FROM book
    JOIN series ON series.local_id = book.series_local_id
    WHERE book.id = ?1";

const SET_CHOICE: &str = "INSERT INTO adult_content (id, treatment, counts_age_ratings)
    VALUES (?1, ?2, ?3)
    ON CONFLICT (id) DO UPDATE SET
        treatment = excluded.treatment,
        counts_age_ratings = excluded.counts_age_ratings";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AdultTreatment {
    Show,
    Blur,
    Hide,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StoredAdultContent {
    pub treatment: AdultTreatment,
    pub counts_age_ratings: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AdultHiding {
    pub leaves_out_adult: bool,
    pub counts_age_ratings: bool,
}

/// Why the series of one book may count as 18+.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BookRating {
    pub is_rated_adult: bool,
    pub is_marked_adult: bool,
}

impl AdultHiding {
    pub(crate) fn params_while_hiding(&self) -> Vec<(&'static str, &dyn ToSql)> {
        if self.leaves_out_adult {
            self.params().to_vec()
        } else {
            Vec::new()
        }
    }

    pub(crate) fn params(&self) -> [(&'static str, &dyn ToSql); 2] {
        [
            (":leaves_out_adult", &self.leaves_out_adult),
            (":counts_age_ratings", &self.counts_age_ratings),
        ]
    }
}

macro_rules! in_hidden_adult_series {
    ($series:literal) => {
        concat!(
            "(:leaves_out_adult AND ",
            $series,
            ".adult_rated_books > 0 AND (:counts_age_ratings OR ",
            $series,
            ".marked_adult = 1))"
        )
    };
}

pub(crate) use in_hidden_adult_series;

pub fn adult_content(connection: &Connection) -> Result<Option<StoredAdultContent>, Error> {
    let row = connection
        .prepare(STORED_CHOICE)?
        .query_row([THE_CHOICE], ChoiceRow::read)
        .optional()?;
    row.map(StoredAdultContent::try_from).transpose()
}

/// A book outside the catalog has no rating.
pub fn book_rating(connection: &Connection, book: BookId) -> Result<BookRating, Error> {
    let rating = connection
        .prepare(BOOK_RATING)?
        .query_row([book.as_bytes()], |row| {
            Ok(BookRating {
                is_rated_adult: row.get("is_rated_adult")?,
                is_marked_adult: row.get("is_marked_adult")?,
            })
        })
        .optional()?;
    Ok(rating.unwrap_or_default())
}

pub fn set_adult_content(
    transaction: &Transaction<'_>,
    content: &StoredAdultContent,
) -> Result<(), Error> {
    transaction.prepare(SET_CHOICE)?.execute((
        THE_CHOICE,
        content.treatment.as_stored(),
        content.counts_age_ratings,
    ))?;
    Ok(())
}

struct ChoiceRow {
    treatment: String,
    counts_age_ratings: bool,
}

impl ChoiceRow {
    fn read(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            treatment: row.get(0)?,
            counts_age_ratings: row.get(1)?,
        })
    }
}

impl TryFrom<ChoiceRow> for StoredAdultContent {
    type Error = Error;

    fn try_from(row: ChoiceRow) -> Result<Self, Self::Error> {
        Ok(Self {
            treatment: AdultTreatment::stored(row.treatment)?,
            counts_age_ratings: row.counts_age_ratings,
        })
    }
}

impl AdultTreatment {
    const fn as_stored(self) -> &'static str {
        match self {
            Self::Show => "show",
            Self::Blur => "blur",
            Self::Hide => "hide",
        }
    }

    fn stored(name: String) -> Result<Self, Error> {
        [Self::Show, Self::Blur, Self::Hide]
            .into_iter()
            .find(|treatment| treatment.as_stored() == name)
            .ok_or(Error::UnsupportedAdultTreatment { name })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_the_choice_by_its_key() {
        let scratch = ScratchLibrary::new("adult-content-plan");

        let plan = scratch.query_plan(STORED_CHOICE);

        assert_eq!(
            plan,
            ["SEARCH adult_content USING INTEGER PRIMARY KEY (rowid=?)"]
        );
    }

    #[test]
    fn finds_a_books_rating_by_its_keys() {
        let scratch = ScratchLibrary::new("book-rating-plan");

        let plan = scratch.query_plan(BOOK_RATING);

        assert_eq!(
            plan,
            [
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)"
            ]
        );
    }

    #[test]
    fn refuses_a_treatment_this_build_does_not_know() {
        let refused = AdultTreatment::stored("fade".to_owned());

        assert!(matches!(
            refused,
            Err(Error::UnsupportedAdultTreatment { name }) if name == "fade"
        ));
    }
}
