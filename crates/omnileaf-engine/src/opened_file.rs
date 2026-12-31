use std::{
    path::{Path, PathBuf},
    sync::{Arc, PoisonError},
};

use omnileaf_db::{
    catalog::{
        BookFile, BookFileId, BookReading, BookToRead, FileToIdentify, RootId, RootLocator,
        files_of_books, root_folder,
    },
    store::ReadingState,
};
use omnileaf_formats::{FormatError, Limits, Storage, open_book_in};
use omnileaf_sync_proto::{BookId as StoredBookId, SeriesId as StoredSeriesId};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    BookId, FileType, FolderScan, Library, LibraryError,
    content_digests::{self, DigestPlaces},
    file_in_storage::FileInStorage,
    library_layout::folder_name,
};

/// A book the reader opened from a file outside the library, which the library doesn't list.
pub(crate) type OpenedFiles = std::sync::Mutex<std::collections::HashMap<StoredBookId, OpenedFile>>;

#[derive(Clone, Debug)]
pub(crate) struct OpenedFile {
    storage: Arc<dyn Storage>,
    title: String,
    series_title: String,
    folder: Option<PathBuf>,
    file_name: PathBuf,
    page_count: u32,
}

/// Which book a file opens, and whether the library already holds it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FileToRead {
    pub book: BookId,
    pub is_in_library: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum OpenFileError {
    #[error("open {}, a {file_type} file this build can't read", path.display())]
    UnsupportedType {
        path: PathBuf,
        file_type: FileType,
        #[source]
        source: Option<Box<FormatError>>,
    },
    #[error("read the file {}", path.display())]
    Unreadable {
        path: PathBuf,
        #[source]
        source: Box<FormatError>,
    },
    #[error("open a file")]
    Library(#[from] LibraryError),
}

impl Library {
    /// Finds the library's book for a file with the same pages, or keeps the file to read without adding it.
    pub async fn open_file(&self, path: PathBuf) -> Result<FileToRead, OpenFileError> {
        self.open_file_in(Arc::clone(&self.local_storage), path)
            .await
    }

    /// Reads a file from `storage` the same way, for a file only that storage can reach.
    #[tracing::instrument(skip_all, fields(path = %path.display()))]
    pub async fn open_file_in(
        &self,
        storage: Arc<dyn Storage>,
        path: PathBuf,
    ) -> Result<FileToRead, OpenFileError> {
        if let Some(file_type) = FileType::of(&path)
            && !file_type.opens_from_outside_the_library()
        {
            return Err(OpenFileError::UnsupportedType {
                path,
                file_type,
                source: None,
            });
        }
        let read_path = path.clone();
        let reading_storage = Arc::clone(&storage);
        let read = spawn_blocking(move || {
            let mut book = open_book_in(reading_storage, &read_path, &Limits::default())?;
            let fingerprint = book.fingerprint()?;
            let pages = book.pages().len();
            Ok::<_, FormatError>((fingerprint, pages))
        })
        .await
        .map_err(LibraryError::from)?;
        let (fingerprint, pages) = read.map_err(|source| match FileType::of(&path) {
            Some(file_type) if file_type.is_unsupported_given(&source) => {
                OpenFileError::UnsupportedType {
                    path: path.clone(),
                    file_type,
                    source: Some(Box::new(source)),
                }
            }
            Some(_) | None => OpenFileError::Unreadable {
                path: path.clone(),
                source: Box::new(source),
            },
        })?;
        let book = self
            .opened_book(Arc::clone(&storage), &path, fingerprint)
            .await?;
        if let Some(found) = self.stored_book_to_read(book).await?
            && let Some(copy) = self.book_file(&found)
            && spawn_blocking(move || copy.has_fingerprint(fingerprint))
                .await
                .map_err(LibraryError::from)?
        {
            return Ok(FileToRead {
                book: BookId(book),
                is_in_library: true,
            });
        }
        let folder = path
            .parent()
            .filter(|folder| !folder.as_os_str().is_empty())
            .map(Path::to_path_buf);
        let file_name = PathBuf::from(path.file_name().unwrap_or_default());
        let title = path
            .file_stem()
            .map_or_else(String::new, |stem| stem.to_string_lossy().into_owned());
        let opened = OpenedFile {
            storage,
            series_title: folder.as_deref().map_or_else(|| title.clone(), folder_name),
            title,
            folder,
            file_name,
            page_count: u32::try_from(pages).unwrap_or(u32::MAX),
        };
        self.opened_files
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(book, opened);
        Ok(FileToRead {
            book: BookId(book),
            is_in_library: false,
        })
    }

    /// Resolves the book a file from outside the library opens the way a scan would, digesting only the opened file and only once its fingerprint's books were told apart, so a different book keeps its own ID and reading.
    async fn opened_book(
        &self,
        storage: Arc<dyn Storage>,
        path: &Path,
        fingerprint: omnileaf_sync_proto::Fingerprint,
    ) -> Result<StoredBookId, LibraryError> {
        let v1 = StoredBookId::local(&fingerprint);
        let held = self
            .store
            .database()
            .read(move |connection| files_of_books(connection, &[v1]))
            .await?;
        if held
            .iter()
            .any(|file| root_folder(&file.root).join(&file.location) == path)
        {
            return Ok(v1);
        }
        let file = BookFile {
            root: RootId::OUTSIDE_THE_LIBRARY,
            location: path.to_path_buf(),
            size_bytes: 0,
            modified_at_ms: 0,
        };
        let places = DigestPlaces::only(RootId::OUTSIDE_THE_LIBRARY, storage, PathBuf::new());
        let identities = content_digests::identify(
            self.store.database(),
            &places,
            vec![FileToIdentify {
                fingerprint,
                file: file.clone(),
            }],
        )
        .await?;
        Ok(identities.of(&fingerprint, &file))
    }

    /// Fails with [`LibraryError::BookNotFound`] for a book with no folder outside the library to add, such as one the library holds or a document handed over by Android.
    pub async fn add_opened_book_folder(&self, book: BookId) -> Result<FolderScan, LibraryError> {
        let folder = self
            .opened_files
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&book.0)
            .and_then(|opened| opened.folder.clone())
            .ok_or(LibraryError::BookNotFound { id: book })?;
        self.add_folder(folder).await
    }

    pub(crate) async fn opened_file_to_read(&self, book: StoredBookId) -> Option<BookToRead> {
        let opened = self
            .opened_files
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&book)
            .cloned()?;
        let reading = self.reading_of(book).await;
        Some(BookToRead {
            id: book,
            title: opened.title,
            series: StoredSeriesId::local(&opened.series_title).ok()?,
            series_number: 0,
            series_title: opened.series_title,
            file: BookFileId::UNSTORED,
            rev: 0,
            file_stamp: None,
            needs_verification: false,
            root: RootLocator::Path(opened.folder.unwrap_or_default()),
            new_series_folder: None,
            location: opened.file_name,
            reading,
            page_count: Some(opened.page_count),
            numbering: None,
        })
    }

    pub(crate) fn opened_file_in_storage(&self, book: StoredBookId) -> Option<FileInStorage> {
        let opened = self
            .opened_files
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&book)
            .cloned()?;
        let path = opened.folder.map_or_else(
            || opened.file_name.clone(),
            |folder| folder.join(&opened.file_name),
        );
        Some(FileInStorage {
            storage: opened.storage,
            path,
            app: None,
        })
    }

    async fn reading_of(&self, book: StoredBookId) -> BookReading {
        let state = self
            .store
            .database()
            .read(move |connection| omnileaf_db::store::reading_state(connection, book))
            .await
            .ok()
            .flatten()
            .unwrap_or_default();
        reading_from(state)
    }
}

fn reading_from(state: ReadingState) -> BookReading {
    let ReadingState {
        position_page,
        is_read,
        ..
    } = state;
    if is_read == Some(true) {
        BookReading::Read { position_page }
    } else if state.is_started() {
        BookReading::Started { position_page }
    } else {
        BookReading::NotStarted
    }
}
