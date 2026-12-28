mod block_reader;
mod book;
mod book_name;
mod comic_info;
mod container;
mod entries;
mod error;
mod fingerprint;
mod folder;
mod limits;
mod natural;
mod pages_digest;
#[cfg(feature = "rar")]
mod rar_book;
#[cfg(feature = "rar")]
mod rar_header;
mod refused_read;
mod salvaged_zip_book;
mod sevenz_book;
mod sevenz_header;
mod storage;
mod stored_file;
mod unpacking_turns;
mod zip_book;

pub use book::{
    Book, Damage, Page, RecognisedBook, open_book, open_book_in, open_book_with, recognise_book_in,
    salvage_book_and_details_in, salvage_book_in,
};
pub use book_name::{
    BookName, COMIC_FILE_TYPES, LanguageTag, Number, NumberRange, SeriesName, read_book_name,
    read_series_name, read_volume_folder_name, repeats_file_name, title_past_own_numbers,
};
pub use comic_info::{
    AgeRating, ComicInfo, ComicInfoError, PageInfo, PageKind, ReadingDirection, parse_comic_info,
};
pub use entries::{is_fingerprinted_image, is_ignored, is_page_image};
pub use error::{FormatError, UnsupportedArchive};
pub use fingerprint::{fingerprint_book, fingerprint_book_with};
pub use limits::Limits;
pub use natural::natural_cmp;
pub use pages_digest::{pages_digest, pages_digest_in, pages_digest_with};
#[cfg(feature = "rar")]
pub use rar_book::RarBook;
#[cfg(feature = "rar")]
pub use rar_header::{RarEntry, RarFormat, RarListing};
pub use refused_read::RefusedRead;
pub use sevenz_book::SevenZipBook;
pub use storage::{Details, Entry, EntryKind, FileVersion, LocalStorage, Storage};
#[cfg(any(test, feature = "worn-out-files"))]
pub use stored_file::Wear;
pub use stored_file::{SERVED_READ_LIMIT, ServedFile, StoredFile};
