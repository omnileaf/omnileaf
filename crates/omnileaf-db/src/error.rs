use std::{io, path::PathBuf};

use omnileaf_sync_proto::{BookId, ClockError, KeyError, SeriesId, Value};

use crate::{catalog::RootId, store::Key};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("read a file that is not a library backup")]
    NotABackup,
    #[error("read a library backup that is damaged or cut short")]
    BackupDamaged,
    #[error("read library backup format {format}, which a newer build wrote")]
    BackupFromNewerApp { format: u8 },
    #[error("stop reading a library backup as asked")]
    BackupReadStopped,
    #[error("open a library backup sealed with a password without one")]
    BackupNeedsPassword,
    #[error("open a library backup with a password other than the one it was sealed with")]
    BackupWrongPassword,
    #[error("open a library backup whose key needs more memory than this device gives")]
    BackupNeedsMoreMemory,
    #[error("seal or open a library backup with an empty password")]
    BackupPasswordEmpty,
    #[error("seal or open a library backup with a password within its length limit")]
    BackupPasswordTooLong,
    #[error("read the library backup file")]
    BackupRead(#[source] io::Error),
    #[error("write the library backup file")]
    BackupWrite(#[source] io::Error),
    #[error("write a library backup larger than a backup may be")]
    PortableBackupTooLarge,
    #[error("write a library backup of data the backup format cannot hold")]
    PortableBackupUnwritable,
    #[error("seal a library backup whose key needs more memory than this device gives")]
    PortableBackupNeedsMoreMemory,
    #[error("use the default library profile for portable backup")]
    PortableBackupProfile,
    #[error("close the reader before restoring the library backup")]
    PortableBackupReaderOpen,
    #[error("keep a bookmark note within 500 characters")]
    BookmarkNoteTooLong,
    #[error("keep a bookmark note without NUL characters")]
    BookmarkNoteContainsNul,
    #[error("keep a bookmark note on a page within the backup format limit")]
    BookmarkNotePageOutOfRange,
    #[error("keep a name within its length limit")]
    NameTooLong,
    #[error("name a category or tag with more than control characters and white space")]
    NameEmpty,
    #[error("keep a summary, or a list of people or tags, within its length limit")]
    TextTooLong,
    #[error("keep a cover picture of {bytes} bytes, outside the 1 to {max} one holds")]
    CoverPictureSize { bytes: usize, max: usize },
    #[error("open database {}", path.display())]
    Open {
        path: PathBuf,
        source: rusqlite::Error,
    },
    #[error("database {} stayed in {mode} journal mode instead of write-ahead logging", path.display())]
    NoWriteAheadLog { path: PathBuf, mode: String },
    #[error("database {} belongs to another application", path.display())]
    NotALibrary { path: PathBuf },
    #[error("database schema version {found} is newer than version {supported} this build knows")]
    NewerSchema { found: u32, supported: u32 },
    #[error("database {} at schema version {found} waits for the app to upgrade it", path.display())]
    NotYetUpgraded { path: PathBuf, found: u32 },
    #[error("back up the database to {}", path.display())]
    Backup {
        path: PathBuf,
        source: rusqlite::Error,
    },
    #[error("store the database backup at {}", path.display())]
    BackupFile { path: PathBuf, source: io::Error },
    #[error("backup path {} isn't valid Unicode", path.display())]
    BackupPathNotUnicode { path: PathBuf },
    #[error("copy the library database to {}", path.display())]
    Copy {
        path: PathBuf,
        source: rusqlite::Error,
    },
    #[error("copy path {} isn't valid Unicode", path.display())]
    CopyPathNotUnicode { path: PathBuf },
    #[error("check the library database copied to {}, which differs from the original", path.display())]
    CopyDiffers { path: PathBuf },
    #[error("apply migration {name}")]
    Migrate {
        name: &'static str,
        source: rusqlite::Error,
    },
    #[error("bring database {} up to schema version {version}", path.display())]
    Upgrade {
        path: PathBuf,
        version: u32,
        source: rusqlite::Error,
    },
    #[error("migrating database {} left rows in {table} referring to missing rows", path.display())]
    DanglingReference { path: PathBuf, table: String },
    #[error("add a book to series {id}, which isn't in the catalog")]
    UnknownSeries { id: SeriesId },
    #[error("library folder {id} isn't in the catalog")]
    UnknownRoot { id: RootId },
    #[error("remove library folder {id}, the home folder the library lives in")]
    HomeRoot { id: RootId },
    #[error("move library folder {id} to the folder library folder {holder} already reads")]
    LocationTaken { id: RootId, holder: RootId },
    #[error("read a library folder stored as a {kind} locator, which this build can't open")]
    UnsupportedLocator { kind: String },
    #[error("read the library view drawn as {name:?}, which this build can't draw")]
    UnsupportedLibraryDisplay { name: String },
    #[error("read the library view grouped by {name:?}, which this build can't group by")]
    UnsupportedLibraryGrouping { name: String },
    #[error("read adult content as {name:?}, which this build can't treat it as")]
    UnsupportedAdultTreatment { name: String },
    #[error("read a person's role as {name:?}, which this build doesn't know")]
    UnsupportedPersonRole { name: String },
    #[error("read {uri:?} as an Android folder's address, which isn't a document tree")]
    MalformedTreeUri { uri: String },
    #[error("read {name:?} as an Android folder's name, which isn't one folder name")]
    MalformedTreeName { name: String },
    #[error("read the library listing stored with {name:?}, which this build can't list by")]
    UnsupportedLibraryListing { name: String },
    #[error("read a library tab stored as {name:?}, which this build doesn't know")]
    UnsupportedLibraryTab { name: String },
    #[error("read a library folder id that isn't one the library gave out")]
    MalformedRootId,
    #[error("read a book file id that isn't one the library gave out")]
    MalformedBookFileId,
    #[error("read a folder group id that isn't one the library gave out")]
    MalformedFolderGroupId,
    #[error("ask for a page of {requested} items, outside the 1 to {max} a page holds")]
    PageSize { requested: u16, max: u16 },
    #[error("read {tag:?} as a language, which isn't a BCP 47 language tag")]
    MalformedLanguage { tag: String },
    #[error("load the collation of language {language}")]
    Collation {
        language: String,
        source: icu_provider::DataError,
    },
    #[error("search for {chars} characters, more than the {max} a search reads")]
    SearchTooLong { chars: usize, max: u16 },
    #[error("read a page cursor that isn't one the library gave out")]
    MalformedCursor,
    #[error("continue a list from a cursor another list gave out")]
    CursorForAnotherList,
    #[error(
        "continue a list in title order from a cursor whose series or writer went before the titles and names were keyed again"
    )]
    StaleCursor,
    #[error("derive the id of a category or tag from its name")]
    LabelName(#[from] KeyError),
    #[error("apply a tag snapshot to a selection that does not contain exactly one series")]
    TagSourcesNeedOneSeries,
    #[error(
        "edit the tags of series {series}, whose retained tag names would become indistinguishable"
    )]
    IndistinguishableMetadataTags { series: SeriesId },
    #[error("remove tags from series {series}, whose tags changed since the editor read them")]
    TagsChanged { series: SeriesId },
    #[error("stamp a synced write with this device's clock")]
    Clock(#[from] ClockError),
    #[error("project register {key:?}, which holds {found:?} where its field holds another kind")]
    UnexpectedValue { key: Key, found: Value },
    #[error("restore the inherited read mark for book {book}")]
    ReadInheritanceNotKept { book: BookId },
    #[error("commit a synced write job that carried on after one of its writes failed")]
    FailedWriteIgnored,
    #[error("start a database thread")]
    Spawn(#[source] io::Error),
    #[error("run a statement in a database job")]
    Statement(#[from] rusqlite::Error),
    #[error("a database job panicked")]
    JobPanicked,
    #[error("the database closed before the job ran")]
    Closed,
}

impl Error {
    /// Whether the drive the library lies on is why it won't open, since write-ahead logging needs memory shared through a file, which a Mac's network drives don't offer.
    #[must_use]
    pub fn is_drive_unfit_for_a_library(&self) -> bool {
        match self {
            Self::NoWriteAheadLog { .. } => true,
            Self::Open {
                source: rusqlite::Error::SqliteFailure(failure, _),
                ..
            } => failure.extended_code.get() == rusqlite::ffi::SQLITE_IOERR_SHMMAP,
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use rusqlite::ffi;

    use super::*;

    fn open_failed_with(code: i32) -> Error {
        Error::Open {
            path: PathBuf::from("library.sqlite"),
            source: rusqlite::Error::SqliteFailure(ffi::Error::new(code), None),
        }
    }

    #[test]
    fn only_memory_that_cannot_be_shared_speaks_against_the_drive() {
        assert!(open_failed_with(ffi::SQLITE_IOERR_SHMMAP).is_drive_unfit_for_a_library());
        for passing in [ffi::SQLITE_FULL, ffi::SQLITE_BUSY, ffi::SQLITE_IOERR_WRITE] {
            assert!(!open_failed_with(passing).is_drive_unfit_for_a_library());
        }
    }
}
