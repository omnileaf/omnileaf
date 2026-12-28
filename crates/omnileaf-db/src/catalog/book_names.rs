use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{BookId, SeriesId};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, named_params};

use crate::{
    Error,
    catalog::{
        Numbering, RootId, SeriesMoves, emptied_series_place::remember_emptied_by_a_move,
        native_path, numbering::stored_numbering, stored_id::stored_id,
    },
    reading_order::reading_order_key,
};

const BOOKS_WITH_FILES: &str = "SELECT book.id AS book_id, book.title, book.series_local_id,
        book.kind, book.first_number, book.last_number, book.number_source, book.volume_number,
        book.volume_source, book.name_language, book_details.number AS embedded_number,
        book_details.volume AS embedded_volume, book_file.root_id, book_file.location,
        book_file.rename_eligible
    FROM book
    JOIN book_file ON book_file.book_id = book.id
    LEFT JOIN book_details ON book_details.book_id = book.id
    ORDER BY book.id";
const SERIES_FOLDERS: &str =
    "SELECT root_id, series_local_id, replacement_pending, location FROM series_folder";
const LOCATION_OF_SERIES_FOLDER: usize = 3;
const SERIES_OF_BOOK: &str = "SELECT series.local_id, series.id
    FROM book JOIN series ON series.local_id = book.series_local_id WHERE book.id = ?1";
const NAME_BOOK: &str = "UPDATE book SET
        title = :title,
        reading_order_key = :reading_order_key,
        kind = :kind,
        first_number = :first_number,
        last_number = :last_number,
        number_source = :number_source,
        volume_number = :volume_number,
        volume_source = :volume_source,
        name_language = :name_language,
        series_local_id = folder.series_local_id
    FROM series_folder AS folder
    WHERE book.id = :book
        AND folder.root_id = :root AND folder.location = :series_folder
        AND folder.replacement_pending = 0
        AND EXISTS (
            SELECT 1 FROM book_file
            WHERE book_id = :book AND root_id = :root AND location = :location
        )";

/// A series as the catalog numbers it on this device.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LocalSeries(i64);

/// A book as the library lists it, with what its files say of its number and every file it has.
#[derive(Debug)]
pub struct BookWithFiles {
    pub id: BookId,
    pub title: String,
    pub series: LocalSeries,
    pub numbering: Option<Numbering>,
    pub name_language: Option<String>,
    pub embedded_number: Option<String>,
    pub embedded_volume: Option<u32>,
    pub files: Vec<HeldFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct HeldFile {
    pub root: RootId,
    pub location: PathBuf,
    /// Whether a rescan found the book there since the folder was last chosen again.
    pub is_verified: bool,
}

/// The series each folder's books are filed in, leaving out folders not yet looked into since the library folder was chosen again.
#[derive(Debug, Default)]
pub struct SeriesFolders {
    by_root: BTreeMap<RootId, HashMap<PathBuf, LocalSeries>>,
}

/// The name, numbers and series a book takes from one of its files.
#[derive(Debug)]
pub struct NameFromFile {
    pub book: BookId,
    pub file: HeldFile,
    pub series_folder: PathBuf,
    pub title: String,
    pub numbering: Numbering,
    pub name_language: Option<String>,
}

/// How many books were named, with which series books left for another.
#[derive(Debug)]
pub struct NamedBooks {
    pub count: usize,
    pub moves: SeriesMoves,
}

impl SeriesFolders {
    #[must_use]
    pub fn series_at(&self, root: RootId, folder: &Path) -> Option<LocalSeries> {
        self.by_root.get(&root)?.get(folder).copied()
    }
}

#[tracing::instrument(skip_all)]
pub fn series_folders(connection: &Connection) -> Result<SeriesFolders, Error> {
    let mut statement = connection.prepare_cached(SERIES_FOLDERS)?;
    let mut rows = statement.query([])?;
    let mut folders = SeriesFolders::default();
    while let Some(row) = rows.next()? {
        if row.get("replacement_pending")? {
            continue;
        }
        folders
            .by_root
            .entry(RootId(row.get("root_id")?))
            .or_default()
            .insert(
                native_path::stored_native_path(row, LOCATION_OF_SERIES_FOLDER)?,
                LocalSeries(row.get("series_local_id")?),
            );
    }
    Ok(folders)
}

/// Goes through every book that has a file, one at a time.
#[tracing::instrument(skip_all)]
pub fn each_book_with_files(
    connection: &Connection,
    mut each: impl FnMut(BookWithFiles),
) -> Result<(), Error> {
    let mut statement = connection.prepare_cached(BOOKS_WITH_FILES)?;
    let location_column = statement.column_index("location")?;
    let mut rows = statement.query([])?;
    let mut current: Option<BookWithFiles> = None;
    while let Some(row) = rows.next()? {
        let file = HeldFile {
            root: RootId(row.get("root_id")?),
            location: native_path::stored_native_path(row, location_column)?,
            is_verified: row.get("rename_eligible")?,
        };
        let id: BookId = stored_id(row, "book_id")?;
        match &mut current {
            Some(book) if book.id == id => book.files.push(file),
            _ => {
                if let Some(book) = current.replace(stored_book(row, id, file)?) {
                    each(book);
                }
            }
        }
    }
    if let Some(book) = current {
        each(book);
    }
    Ok(())
}

fn stored_book(row: &Row<'_>, id: BookId, file: HeldFile) -> rusqlite::Result<BookWithFiles> {
    Ok(BookWithFiles {
        id,
        title: row.get("title")?,
        series: LocalSeries(row.get("series_local_id")?),
        numbering: stored_numbering(row)?,
        name_language: row.get("name_language")?,
        embedded_number: row.get("embedded_number")?,
        embedded_volume: row.get("embedded_volume")?,
        files: vec![file],
    })
}

/// Names and files each book after the file given, passing over one that file no longer holds.
#[tracing::instrument(skip_all, fields(books = names.len()))]
pub fn name_books_after_files(
    transaction: &Transaction<'_>,
    names: &[NameFromFile],
) -> Result<NamedBooks, Error> {
    let mut series_of_book = transaction.prepare(SERIES_OF_BOOK)?;
    let mut series_of = |book: BookId| {
        series_of_book
            .query_row([book.as_bytes()], |row| {
                Ok((row.get("local_id")?, stored_id(row, "id")?))
            })
            .optional()
    };
    let mut rename = transaction.prepare(NAME_BOOK)?;
    let mut count = 0_usize;
    let mut moves = SeriesMoves::default();
    for name in names {
        let former: Option<(i64, SeriesId)> = series_of(name.book)?;
        let number = name.numbering.number();
        let volume = name.numbering.volume();
        let is_named = rename.execute(named_params! {
            ":book": name.book.as_bytes(),
            ":root": name.file.root.0,
            ":location": native_path::to_bytes(&name.file.location),
            ":series_folder": native_path::to_bytes(&name.series_folder),
            ":title": name.title,
            ":reading_order_key": reading_order_key(Some(&name.numbering), &name.title),
            ":kind": name.numbering.kind().as_stored(),
            ":first_number": number.map(|number| number.value.first().thousandths()),
            ":last_number": number.map(|number| number.value.last().thousandths()),
            ":number_source": number.map(|number| number.source.as_stored()),
            ":volume_number": volume.map(|volume| volume.value.thousandths()),
            ":volume_source": volume.map(|volume| volume.source.as_stored()),
            ":name_language": name.name_language,
        })? > 0;
        if is_named {
            count = count.saturating_add(1);
            if let Some((local_id, former)) = former {
                remember_emptied_by_a_move(transaction, local_id)?;
                if let Some((_, filed_in)) = series_of(name.book)? {
                    moves.note_held_books(former, true);
                    moves.note(former, filed_in);
                }
            }
        }
    }
    Ok(NamedBooks { count, moves })
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry};

    use super::*;
    use crate::{
        catalog::{
            BookDetails, BookFile, BookKind, NewRoot, NewSeries, RootKind, RootLocator,
            ScannedBook, SeriesFolder, SeriesNaming, Sourced, ValueSource, add_root,
            record_scanned_books,
        },
        connection::open_writer,
        database::Database,
        scratch::ScratchLibrary,
    };

    const AT_MS: i64 = 1_780_000_000_000;
    const FIRST: &str = "Sample Series 01/v01.cbz";
    const COPY: &str = "Sample Series 02/v02.cbz";
    const COPY_FOLDER: &str = "Sample Series 02";
    const RENAMED: &str = "v02";

    fn found(root: RootId, location: &str) -> ScannedBook {
        let location = PathBuf::from(location);
        let folder = location.parent().unwrap();
        let naming = SeriesNaming {
            title: Sourced {
                value: folder.display().to_string(),
                source: ValueSource::FolderName,
            },
            year: None,
        };
        ScannedBook {
            series: NewSeries::folder(
                SeriesFolder {
                    linked_folder: "Comics",
                    location: folder,
                },
                naming,
                AT_MS,
            )
            .unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: 1,
                size: 100,
            }])
            .unwrap(),
            title: location.file_stem().unwrap().display().to_string(),
            added_at_ms: AT_MS,
            page_count: 1,
            details: Some(BookDetails::default()),
            file: BookFile {
                root,
                location,
                size_bytes: 100,
                modified_at_ms: AT_MS,
            },
            numbering: Some(Numbering::Special { number: None }),
            name_language: None,
        }
    }

    /// A catalog of one book at two places, listed after the first, once `change` was made to its rows.
    fn listed_after_naming_it_by_its_copy(name: &str, change: &str) -> (usize, Vec<String>) {
        let scratch = ScratchLibrary::new(name);
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = open_writer(&scratch.config).unwrap();
        let transaction = connection.transaction().unwrap();
        let root = add_root(
            &transaction,
            &NewRoot {
                kind: RootKind::Linked,
                locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                added_at_ms: AT_MS,
            },
        )
        .unwrap();
        let books = [found(root, FIRST), found(root, COPY)];
        let book = BookId::local(&found(root, COPY).fingerprint);
        record_scanned_books(&transaction, &books).unwrap();
        transaction.execute_batch(change).unwrap();
        let name = NameFromFile {
            book,
            file: HeldFile {
                root,
                location: PathBuf::from(COPY),
                is_verified: true,
            },
            series_folder: PathBuf::from(COPY_FOLDER),
            title: RENAMED.to_owned(),
            numbering: Numbering::Special { number: None },
            name_language: None,
        };
        let named = name_books_after_files(&transaction, &[name]).unwrap().count;
        let mut titles = Vec::new();
        each_book_with_files(&transaction, |book| {
            assert_eq!(
                book.numbering.map(|numbering| numbering.kind()),
                Some(BookKind::Special)
            );
            titles.push(book.title);
        })
        .unwrap();
        (named, titles)
    }

    #[test]
    fn names_a_book_after_the_file_given() {
        assert_eq!(
            listed_after_naming_it_by_its_copy("name-after-copy", ""),
            (1, vec![RENAMED.to_owned()])
        );
    }

    #[test]
    fn passes_over_a_file_that_went_since() {
        let copy: Vec<String> = native_path::to_bytes(Path::new(COPY))
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let gone = format!(
            "DELETE FROM book_file WHERE location = x'{}'",
            copy.concat()
        );

        assert_eq!(
            listed_after_naming_it_by_its_copy("name-after-gone", &gone),
            (0, vec!["v01".to_owned()])
        );
    }

    #[test]
    fn passes_over_a_folder_not_looked_into_since_it_was_chosen_again() {
        assert_eq!(
            listed_after_naming_it_by_its_copy(
                "name-after-pending",
                "UPDATE series_folder SET replacement_pending = 1"
            ),
            (0, vec!["v01".to_owned()])
        );
    }

    #[test]
    fn goes_through_the_books_in_the_order_they_are_stored() {
        let scratch = ScratchLibrary::new("books-with-files-plan");

        let plan = scratch.query_plan(BOOKS_WITH_FILES);

        assert_eq!(
            plan,
            [
                "SCAN book",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH book_details USING PRIMARY KEY (book_id=?) LEFT-JOIN",
            ]
        );
    }
}
