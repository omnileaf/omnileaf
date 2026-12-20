use omnileaf_sync_proto::SeriesId;
use rusqlite::Connection;

use crate::{Error, catalog::BookSection};

const BOOKS_BY_SECTION: &str = "SELECT
        CASE
            WHEN book.kind = 'special' THEN 2
            WHEN book.kind = 'chapter' AND book.volume_number IS NULL THEN 1
            ELSE 0
        END AS section,
        coalesce(book_state.is_read, 0) AS is_read
    FROM book LEFT JOIN book_state ON book_state.book_id = book.id
    WHERE book.series_local_id = (SELECT local_id FROM series WHERE id = ?1)
        AND book.kind IS NOT NULL";

const SECTIONS: [BookSection; 3] = [
    BookSection::Volumes,
    BookSection::Chapters,
    BookSection::Specials,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SectionRead {
    pub section: BookSection,
    pub books: u32,
    pub read: u32,
}

#[tracing::instrument(skip_all, fields(%series))]
pub fn series_sections_read(
    connection: &Connection,
    series: SeriesId,
) -> Result<Vec<SectionRead>, Error> {
    let mut counted = SECTIONS.map(|section| SectionRead {
        section,
        books: 0,
        read: 0,
    });
    let mut statement = connection.prepare(BOOKS_BY_SECTION)?;
    let mut rows = statement.query([series.as_bytes()])?;
    while let Some(row) = rows.next()? {
        let index: usize = row.get("section")?;
        let is_read: bool = row.get("is_read")?;
        if let Some(section) = counted.get_mut(index) {
            section.books += 1;
            section.read += u32::from(is_read);
        }
    }
    Ok(counted
        .into_iter()
        .filter(|section| section.books > 0)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_the_section_of_each_series_book_by_index() {
        let scratch = ScratchLibrary::new("series-sections-read-plan");

        let plan = scratch.query_plan(BOOKS_BY_SECTION);

        assert_eq!(
            plan,
            [
                "SEARCH book USING INDEX book_by_series_and_added (series_local_id=?)",
                "SCALAR SUBQUERY 1",
                "SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                "SEARCH book_state USING PRIMARY KEY (book_id=?) LEFT-JOIN",
            ]
        );
    }
}
