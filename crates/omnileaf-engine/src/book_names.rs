use std::{collections::BTreeMap, path::Path};

use omnileaf_db::{
    catalog::{
        BookWithFiles, HeldFile, NameFromFile, RootId, SeriesFolders, SeriesMoves,
        each_book_with_files, every_root, name_books_after_files, series_folders, shown_root_name,
    },
    store::Store,
};

use crate::{
    LibraryError,
    book_numbering::FileNumbers,
    placement::{Placement, place_book},
};

const BOOKS_NAMED_AT_ONCE: usize = 500;

/// What tells a file's name and series from the catalog alone.
struct Places {
    folders: SeriesFolders,
    root_names: BTreeMap<RootId, String>,
}

/// Names and files each book that has no file left where its name and series come from after a file it still has, and tells whether there was one.
pub(crate) async fn name_books_after_their_files(store: &Store) -> Result<bool, LibraryError> {
    let database = store.database();
    let mut names = database
        .read(|connection| {
            let places = Places {
                folders: series_folders(connection)?,
                root_names: every_root(connection)?
                    .into_iter()
                    .map(|root| (root.id, shown_root_name(&root.locator)))
                    .collect(),
            };
            let mut names = Vec::new();
            each_book_with_files(connection, |book| names.extend(places.new_name_of(book)))?;
            Ok(names)
        })
        .await?;
    if names.is_empty() {
        return Ok(false);
    }
    let mut has_changed = false;
    let mut moves = SeriesMoves::default();
    while !names.is_empty() {
        let batch = names.split_off(names.len().saturating_sub(BOOKS_NAMED_AT_ONCE));
        let count;
        (count, moves) = store
            .file_books(moves, move |transaction| {
                let books = name_books_after_files(transaction, &batch)?;
                Ok((books.count, books.moves))
            })
            .await?;
        has_changed |= count > 0;
    }
    database.settle_volume_counts().await?;
    Ok(has_changed)
}

impl Places {
    /// The name the first of a book's files gives it, unless one of them already gives the name and series it is listed under or is still to be looked into.
    fn new_name_of(&self, mut book: BookWithFiles) -> Option<NameFromFile> {
        if book.files.iter().any(|file| self.gives_name(file, &book))
            || book.files.iter().any(|file| !file.is_verified)
        {
            return None;
        }
        book.files.sort();
        let (file, series_folder) = book.files.iter().find_map(|file| {
            let folder = self.place(file, &book).series.location;
            self.folders
                .series_at(file.root, &folder)
                .map(|_| (file, folder))
        })?;
        let Placement {
            title,
            numbering,
            language,
            ..
        } = self.place(file, &book);
        Some(NameFromFile {
            book: book.id,
            file: file.clone(),
            series_folder,
            title,
            numbering,
            name_language: language.or_else(|| {
                book.files
                    .iter()
                    .find_map(|file| self.place(file, &book).language)
            }),
        })
    }

    fn gives_name(&self, file: &HeldFile, book: &BookWithFiles) -> bool {
        let place = self.place(file, book);
        place.title == book.title
            && Some(place.numbering) == book.numbering
            && self.folders.series_at(file.root, &place.series.location) == Some(book.series)
            && self.is_language_named(place.language.as_deref(), book)
    }

    /// Whether the language a book is listed in is one its files name, which may be another file than the one that gives its title.
    fn is_language_named(&self, language: Option<&str>, book: &BookWithFiles) -> bool {
        book.name_language.as_deref() == language
            || (language.is_none()
                && book
                    .files
                    .iter()
                    .any(|file| self.place(file, book).language == book.name_language))
    }

    fn place(&self, file: &HeldFile, book: &BookWithFiles) -> Placement {
        let root = self.root_names.get(&file.root).map_or("", String::as_str);
        let numbers = FileNumbers::embedded(book.embedded_number.as_deref(), book.embedded_volume);
        place_book(Path::new(&file.location), root, numbers)
    }
}
