use std::{
    io,
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use omnileaf_sync_proto::{ContentDigest, Fingerprint};

#[cfg(feature = "rar")]
use crate::rar_book::RarBook;
use crate::{
    ComicInfo, Details, FormatError, Limits, LocalStorage, PageKind, Storage, StoredFile,
    container::Container, error::read_failed, folder::FolderBook, natural_cmp, parse_comic_info,
    salvaged_zip_book::SalvagedZipBook, sevenz_book::SevenZipBook, zip_book::ZipBook,
};

const FIRST_PAGE: usize = 0;

/// Held while a solid archive of a served file is unpacked, since such files are read beside the others and each unpacking may hold a whole dictionary.
static SERVED_UNPACKING: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page {
    pub name: String,
    pub size: u64,
}

#[derive(Debug)]
pub struct RecognisedBook {
    storage: Arc<dyn Storage>,
    path: PathBuf,
    details: Details,
    container: Container,
}

#[derive(Debug)]
pub enum Book {
    Archive(ZipBook),
    SevenZip(SevenZipBook),
    Folder(FolderBook),
    Salvaged(SalvagedZipBook),
    #[cfg(feature = "rar")]
    Rar(RarBook),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Damage {
    EndsEarly,
}

impl Book {
    #[must_use]
    pub fn damage(&self) -> Option<Damage> {
        match self {
            Self::Salvaged(_) => Some(Damage::EndsEarly),
            Self::Archive(_) | Self::SevenZip(_) | Self::Folder(_) => None,
            #[cfg(feature = "rar")]
            Self::Rar(_) => None,
        }
    }

    #[must_use]
    pub fn pages(&self) -> &[Page] {
        match self {
            Self::Archive(book) => book.pages(),
            Self::SevenZip(book) => book.pages(),
            Self::Folder(book) => book.pages(),
            Self::Salvaged(book) => book.pages(),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.pages(),
        }
    }

    fn path(&self) -> &Path {
        match self {
            Self::Archive(book) => book.path(),
            Self::SevenZip(book) => book.path(),
            Self::Folder(book) => book.path(),
            Self::Salvaged(book) => book.path(),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.path(),
        }
    }

    /// The one file the book is read from, none for a folder, whose files are opened one by one.
    #[must_use]
    pub fn file(&self) -> Option<&StoredFile> {
        match self {
            Self::Archive(book) => Some(book.file()),
            Self::SevenZip(book) => Some(book.file()),
            Self::Folder(_) => None,
            Self::Salvaged(book) => Some(book.file()),
            #[cfg(feature = "rar")]
            Self::Rar(book) => Some(book.file()),
        }
    }

    fn is_solid(&self) -> bool {
        match self {
            Self::SevenZip(book) => book.is_solid(),
            Self::Archive(_) | Self::Folder(_) | Self::Salvaged(_) => false,
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.is_solid(),
        }
    }

    fn reads_every_page_at_once(&self) -> bool {
        match self {
            Self::SevenZip(_) => true,
            Self::Archive(_) | Self::Folder(_) | Self::Salvaged(_) => false,
            #[cfg(feature = "rar")]
            Self::Rar(_) => true,
        }
    }

    fn through<T>(
        &mut self,
        read: impl FnOnce(&mut Self) -> Result<T, FormatError>,
    ) -> Result<T, FormatError> {
        let Some(served) = self.file().filter(|file| file.is_served()).cloned() else {
            return read(self);
        };
        let _turn = self.is_solid().then(unpacking_turn);
        let outcome = read(self);
        served.unless_lost(self.path(), outcome)
    }

    #[must_use]
    pub fn cover_page(&self, comic_info: Option<&ComicInfo>) -> usize {
        comic_info
            .and_then(|info| {
                info.pages
                    .iter()
                    .find(|page| page.kind == Some(PageKind::FrontCover))
            })
            .and_then(|cover| usize::try_from(cover.image).ok())
            .filter(|&index| index < self.pages().len())
            .unwrap_or(FIRST_PAGE)
    }

    pub fn read_page(&mut self, index: usize) -> Result<Vec<u8>, FormatError> {
        self.through(|book| match book {
            Self::Archive(book) => book.read_page(index),
            Self::SevenZip(book) => book.read_page(index),
            Self::Folder(book) => book.read_page(index),
            Self::Salvaged(book) => book.read_page(index),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.read_page(index),
        })
    }

    /// Returns a complete validated page only for formats supporting a bounded whole-entry read.
    pub fn read_page_for_cache(
        &mut self,
        index: usize,
        limit: u64,
    ) -> Result<Option<Vec<u8>>, FormatError> {
        self.through(|book| match book {
            Self::Archive(book) => book.read_page_for_cache(index, limit),
            Self::SevenZip(_) | Self::Folder(_) | Self::Salvaged(_) => Ok(None),
            #[cfg(feature = "rar")]
            Self::Rar(_) => Ok(None),
        })
    }

    /// Releases the decoder dictionary before a speculatively opened archive is kept idle.
    pub fn release_cursor(&mut self) {
        #[cfg(feature = "rar")]
        if let Self::Rar(book) = self {
            book.release_cursor();
        }
    }

    #[must_use]
    pub fn is_solid_seven_zip(&self) -> bool {
        matches!(self, Self::SevenZip(book) if book.is_solid())
    }

    #[must_use]
    pub fn can_scan_solid_in_background(&self) -> bool {
        matches!(self, Self::SevenZip(book) if book.can_fork_for_scan())
    }

    #[must_use]
    pub fn solid_page_scan(&self) -> Option<SevenZipBook> {
        match self {
            Self::SevenZip(book) if book.can_fork_for_scan() => Some(book.fork()),
            _ => None,
        }
    }

    pub fn read_every_page(
        &mut self,
        mut read: impl FnMut(usize, Vec<u8>) -> ControlFlow<()>,
    ) -> Result<(), FormatError> {
        if self.reads_every_page_at_once() {
            return self.through(|book| match book {
                Self::SevenZip(book) => book.read_every_page(read),
                #[cfg(feature = "rar")]
                Self::Rar(book) => book.read_every_page(read),
                Self::Archive(_) | Self::Folder(_) | Self::Salvaged(_) => Ok(()),
            });
        }
        for index in 0..self.pages().len() {
            if read(index, self.read_page(index)?).is_break() {
                break;
            }
        }
        Ok(())
    }

    pub fn read_page_start(&mut self, index: usize, length: u64) -> Result<Vec<u8>, FormatError> {
        self.through(|book| match book {
            Self::Archive(book) => book.read_page_start(index, length),
            Self::SevenZip(book) => book.read_page_start(index, length),
            Self::Folder(book) => book.read_page_start(index, length),
            Self::Salvaged(book) => book.read_page_start(index, length),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.read_page_start(index, length),
        })
    }

    pub fn comic_info(&mut self) -> Result<Option<ComicInfo>, FormatError> {
        let xml = self.through(|book| match book {
            Self::Archive(book) => book.read_comic_info(),
            Self::SevenZip(book) => book.read_comic_info(),
            Self::Folder(book) => book.read_comic_info(),
            Self::Salvaged(book) => book.read_comic_info(),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.read_comic_info(),
        })?;
        xml.map(|xml| {
            parse_comic_info(&xml).map_err(|source| FormatError::BadComicInfo {
                path: self.path().to_owned(),
                source,
            })
        })
        .transpose()
    }

    pub fn fingerprint(&mut self) -> Result<Fingerprint, FormatError> {
        self.through(|book| match book {
            Self::Archive(book) => book.fingerprint(),
            Self::SevenZip(book) => book.fingerprint(),
            Self::Folder(book) => book.fingerprint(),
            Self::Salvaged(book) => book.fingerprint(),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.fingerprint(),
        })
    }

    pub fn pages_digest(&mut self) -> Result<ContentDigest, FormatError> {
        self.through(|book| match book {
            Self::Archive(book) => book.pages_digest(),
            Self::SevenZip(book) => book.pages_digest(),
            Self::Folder(book) => book.pages_digest(),
            Self::Salvaged(book) => book.pages_digest(),
            #[cfg(feature = "rar")]
            Self::Rar(book) => book.pages_digest(),
        })
    }
}

/// Waits until no other solid archive of a served file is being unpacked.
pub(crate) fn unpacking_turn() -> MutexGuard<'static, ()> {
    SERVED_UNPACKING
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

pub fn open_book(path: &Path) -> Result<Book, FormatError> {
    open_book_with(path, &Limits::default())
}

pub fn open_book_with(path: &Path, limits: &Limits) -> Result<Book, FormatError> {
    open_book_in(Arc::new(LocalStorage), path, limits)
}

pub fn recognise_book_in(
    storage: &Arc<dyn Storage>,
    path: &Path,
) -> Result<RecognisedBook, FormatError> {
    RecognisedBook::in_storage(Arc::clone(storage), path)
}

impl RecognisedBook {
    fn in_storage(storage: Arc<dyn Storage>, path: &Path) -> Result<Self, FormatError> {
        let details = storage.details(path).map_err(read_failed(path))?;
        let container = Container::by_magic_bytes(&*storage, path, details)?;
        Ok(Self {
            storage,
            path: path.to_path_buf(),
            details,
            container,
        })
    }

    #[must_use]
    pub fn details(&self) -> Details {
        self.details
    }

    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    #[must_use]
    pub fn is_archive(&self) -> bool {
        match self.container {
            Container::Folder => false,
            Container::Zip(_) | Container::SevenZip(_) => true,
            #[cfg(feature = "rar")]
            Container::Rar(_) => true,
        }
    }

    pub fn open(self, limits: &Limits) -> Result<Book, FormatError> {
        let Self {
            storage,
            path,
            container,
            ..
        } = self;
        let (file, opened) = match container {
            Container::Folder => {
                return FolderBook::open(storage, &path, limits).map(Book::Folder);
            }
            Container::Zip(file) => (
                file.clone(),
                ZipBook::from_file(file, &path, limits).map(Book::Archive),
            ),
            Container::SevenZip(file) => (
                file.clone(),
                SevenZipBook::from_file(file, &path, limits).map(Book::SevenZip),
            ),
            #[cfg(feature = "rar")]
            Container::Rar(file) => (
                file.clone(),
                RarBook::from_file(file, &path, limits).map(Book::Rar),
            ),
        };
        file.unless_lost(&path, opened)
    }
}

pub fn open_book_in(
    storage: Arc<dyn Storage>,
    path: &Path,
    limits: &Limits,
) -> Result<Book, FormatError> {
    recognised_again_once_replaced(move || {
        RecognisedBook::in_storage(Arc::clone(&storage), path)?.open(limits)
    })
}

/// A storage that answers from a kept listing learns that a file became a folder, or a folder a file, only once opening it fails.
fn recognised_again_once_replaced<T>(
    open: impl Fn() -> Result<T, FormatError>,
) -> Result<T, FormatError> {
    match open() {
        Err(FormatError::Read { source, .. })
            if matches!(
                source.kind(),
                io::ErrorKind::IsADirectory | io::ErrorKind::NotADirectory
            ) =>
        {
            open()
        }
        opened => opened,
    }
}

pub fn salvage_book_in(
    storage: &Arc<dyn Storage>,
    path: &Path,
    limits: &Limits,
) -> Result<Book, FormatError> {
    salvage_book_and_details_in(storage, path, limits).map(|(book, _)| book)
}

/// Also tells what the storage said of the book just before it was opened, so a later answer can show it has changed.
pub fn salvage_book_and_details_in(
    storage: &Arc<dyn Storage>,
    path: &Path,
    limits: &Limits,
) -> Result<(Book, Details), FormatError> {
    recognised_again_once_replaced(|| {
        let recognised = RecognisedBook::in_storage(Arc::clone(storage), path)?;
        let details = recognised.details();
        let book = match recognised.open(limits) {
            Err(damaged @ FormatError::Corrupt { .. }) => {
                let file = storage.open(path).map_err(read_failed(path))?;
                file.unless_lost(
                    path,
                    SalvagedZipBook::salvaged_from(file.clone(), path, limits),
                )?
                .map(Book::Salvaged)
                .ok_or(damaged)
            }
            opened => opened,
        }?;
        Ok((book, details))
    })
}

pub(crate) fn in_reading_order<T>(mut found: Vec<(Page, T)>) -> (Vec<Page>, Vec<T>) {
    found.sort_by(|(left, _), (right, _)| natural_cmp(&left.name, &right.name));
    found.into_iter().unzip()
}
