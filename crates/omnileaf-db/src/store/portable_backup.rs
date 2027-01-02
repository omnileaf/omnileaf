mod export;
mod framing;
mod model;
mod restore;
mod restore_mark;
mod v1;
mod v2;

use std::{
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::ProfileId;
use rusqlite::{Connection, Transaction};

use crate::{
    Config, Error,
    catalog::{RootLocator, SeriesMoves, home_root},
    connection,
    migration::{self, MIGRATIONS, Pending},
    store::{
        Changed, Store, Writer, announce, local::current_profile, projector,
        session::SessionInsertion,
    },
};

pub(super) use v2::limits::MOST_PAGES as BOOKMARK_NOTE_PAGE_LIMIT;

pub use model::{FolderHint, FolderKind};
pub use restore_mark::RestoreId;
use v2::ReadFor;
pub use v2::{BackupHeader, BackupPassword, RecordCounts};

pub struct PortableBackup {
    header: Option<BackupHeader>,
    data: model::LibraryData,
    mark: Option<RestoreId>,
}

/// What a restore preview tells of a backup without restoring it; the caller decides whether to show its counts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupSummary {
    pub header: Option<BackupHeader>,
    pub counts: BackupCounts,
    pub newest_history_at_ms: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BackupCounts {
    pub books: u32,
    pub bookmarks: u32,
    pub categories: u32,
    pub tags: u32,
}

/// A backup written into `out`, and what was left out to keep it within the format's limits.
#[derive(Debug)]
pub struct ExportedBackup<W> {
    pub out: W,
    pub history_left_out: Option<HistoryLeftOut>,
    /// How many series come back with the cover of their own files, as what was chosen for them doesn't fit a backup.
    pub covers_left_out: u32,
}

/// Reading sessions a backup left out, the oldest first, so a later screen can say so once.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HistoryLeftOut {
    pub sessions: u64,
    /// When the oldest session the backup kept started, absent when it kept none.
    pub kept_from_ms: Option<i64>,
}

/// The format's limits an export trims history to, which only tests make smaller.
#[derive(Clone, Copy, Debug)]
struct ExportLimits {
    most_sessions: usize,
    budget: u64,
}

const FORMAT_LIMITS: ExportLimits = ExportLimits {
    most_sessions: v2::limits::MOST_SESSIONS,
    budget: v2::limits::MOST_DECOMPRESSED_BYTES,
};

/// What the caller says about the backup it asks for, which the file's header carries.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupMaking {
    pub app_version: String,
    pub device: String,
    pub made_at_ms: u64,
    pub utc_offset_minutes: i16,
    /// Leaves the header without counts, so a file name or preview made from it tells nothing of the library.
    pub tells_counts: bool,
}

impl PortableBackup {
    /// Reads a whole backup of any format this build knows, refusing it before anything is written when any part fails its check.
    pub fn read(source: impl Read) -> Result<Self, Error> {
        Self::open(source, None, ReadFor::Restore, &|| false)
    }

    /// Reads a backup sealed with a password, or one without, which ignores the password.
    pub fn read_with_password(source: impl Read, password: &BackupPassword) -> Result<Self, Error> {
        Self::open(source, Some(password), ReadFor::Restore, &|| false)
    }

    /// Reads a backup as `read` and `read_with_password` do, asking before every record, and so before every picture it decodes, whether to stop; a version 1 file, which holds no pictures, is read whole.
    pub fn read_unless(
        source: impl Read,
        password: Option<&BackupPassword>,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Self, Error> {
        Self::open(source, password, ReadFor::Restore, is_stopped)
    }

    /// Tells what a backup this app wrote holds, refusing it as a read does, except that its pictures are known by their names and not decoded, so nothing is handed back to restore.
    pub fn check(
        source: impl Read,
        password: Option<&BackupPassword>,
    ) -> Result<BackupSummary, Error> {
        Self::open(source, password, ReadFor::Check, &|| false).map(|backup| backup.summary())
    }

    fn open(
        mut source: impl Read,
        password: Option<&BackupPassword>,
        purpose: ReadFor,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Self, Error> {
        let format = read_format(&mut source)?;
        let (header, data) = match format {
            v1::VERSION => (None, v1::read(source)?),
            v2::FORMAT | v2::FORMAT_WITH_NOTES | v2::FORMAT_WITH_COVERS => {
                let (header, data) = v2::read(source, password, format, purpose, is_stopped)?;
                (Some(header), data)
            }
            0 => return Err(Error::BackupDamaged),
            format => return Err(Error::BackupFromNewerApp { format }),
        };
        data.validate().map_err(|error| match error {
            Error::PortableBackupTooLarge => Error::BackupDamaged,
            other => other,
        })?;
        Ok(Self {
            header,
            data,
            mark: None,
        })
    }

    /// Has the restore of this backup leave `id` in the library, in the same transaction as everything it replaces.
    #[must_use]
    pub const fn marked_as(mut self, id: RestoreId) -> Self {
        self.mark = Some(id);
        self
    }

    pub fn parse(bytes: &[u8]) -> Result<Self, Error> {
        Self::read(bytes)
    }

    #[must_use]
    pub fn summary(&self) -> BackupSummary {
        BackupSummary {
            header: self.header.clone(),
            counts: self.data.counts(),
            newest_history_at_ms: self.data.newest_history_at_ms(),
        }
    }

    #[must_use]
    pub fn folders(&self) -> &[FolderHint] {
        &self.data.folders
    }

    /// Whether the library the backup was made from hid 18+ series, which decides what a preview tells before this library has a choice of its own.
    #[must_use]
    pub fn hides_adult(&self) -> bool {
        self.data
            .preferences
            .adult_content
            .is_some_and(|adult| adult.treatment == crate::adult_content::AdultTreatment::Hide)
    }
}

/// The `content://` address of the home folder of the library file at `database`, when it is a folder picked on Android, read through a connection of its own.
pub fn read_home_tree(database: &Path) -> Result<Option<String>, Error> {
    let reader = connection::open_reader(&Config {
        path: database.to_owned(),
        backup_dir: PathBuf::new(),
        mmap_size_bytes: 0,
    })?;
    home_tree_of(&reader)
}

fn home_tree_of(connection: &Connection) -> Result<Option<String>, Error> {
    Ok(match home_root(connection)?.map(|root| root.locator) {
        Some(RootLocator::AndroidTree(tree)) => Some(tree.uri().as_str().to_owned()),
        Some(RootLocator::Path(_) | RootLocator::AppleBookmark { .. }) | None => None,
    })
}

/// Reads only as far as a backup's header, unchecked, which a version 1 file does not have and a sealed one shows only once opened whole.
pub fn read_backup_header(mut source: impl Read) -> Result<Option<BackupHeader>, Error> {
    match read_format(&mut source)? {
        v1::VERSION => Ok(None),
        format @ (v2::FORMAT | v2::FORMAT_WITH_NOTES | v2::FORMAT_WITH_COVERS) => {
            v2::read_header(source, format).map(Some)
        }
        0 => Err(Error::BackupDamaged),
        format => Err(Error::BackupFromNewerApp { format }),
    }
}

/// An empty file or one that starts unlike a backup is not one, while a backup's start cut short is damaged.
fn read_format(source: &mut impl Read) -> Result<u8, Error> {
    let mut start = [0; framing::MAGIC.len() + 1];
    let mut filled = 0;
    while filled < start.len() {
        match source.read(start.get_mut(filled..).unwrap_or_default()) {
            Ok(0) => break,
            Ok(read) => filled += read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(Error::BackupRead(error)),
        }
    }
    let read = start.get(..filled).unwrap_or_default();
    let magic_read = read
        .get(..framing::MAGIC.len().min(filled))
        .unwrap_or_default();
    if filled == 0 || !framing::MAGIC.starts_with(magic_read) {
        return Err(Error::NotABackup);
    }
    match read.get(framing::MAGIC.len()) {
        Some(&format) => Ok(format),
        None => Err(Error::BackupDamaged),
    }
}

impl Store {
    /// Writes a portable backup of the default profile into `out`, which holds a complete backup only once this returns.
    pub async fn export_backup<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        out: W,
    ) -> Result<ExportedBackup<W>, Error> {
        self.export_with(making, out, FORMAT_LIMITS, |data, header, out, budget| {
            v2::write_within(data, header, out, budget).map(drop)
        })
        .await
    }

    /// Writes as `export_backup` does, keeping only the newest `most_sessions` sessions where that is fewer than the format allows, so leaving history out can be shown without a library of two million sessions.
    pub async fn export_backup_keeping_sessions<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        out: W,
        most_sessions: usize,
    ) -> Result<ExportedBackup<W>, Error> {
        let limits = ExportLimits {
            most_sessions: most_sessions.min(FORMAT_LIMITS.most_sessions),
            budget: FORMAT_LIMITS.budget,
        };
        self.export_with(making, out, limits, |data, header, out, budget| {
            v2::write_within(data, header, out, budget).map(drop)
        })
        .await
    }

    /// Writes as `export_backup` does, leaving out the oldest sessions past the format's session limit or its decompressed budget instead of refusing the library.
    async fn export_with<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        out: W,
        limits: ExportLimits,
        write: impl Fn(&model::LibraryData, &BackupHeader, &mut W, u64) -> Result<(), Error>
        + Send
        + 'static,
    ) -> Result<ExportedBackup<W>, Error> {
        self.database()
            .read(move |connection| export_on(connection, &making, out, limits, write))
            .await
    }

    /// Writes a portable backup as `export_backup` does, sealed with a password that is wiped once the last holder of it lets go.
    pub async fn export_sealed_backup<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        password: impl std::borrow::Borrow<BackupPassword> + Send + Sync + 'static,
        out: W,
    ) -> Result<ExportedBackup<W>, Error> {
        self.export_with(
            making,
            out,
            FORMAT_LIMITS,
            move |data, header, out, budget| {
                v2::write_sealed(data, header, password.borrow(), out, budget).map(drop)
            },
        )
        .await
    }

    /// Each library folder as a backup would name it, so a restored backup's folders can be told apart from those already linked.
    pub async fn folder_hints(&self) -> Result<Vec<FolderHint>, Error> {
        self.database().read(export::read_folders).await
    }

    /// When the newest reading session of the current profile ended, so a restore can say reading since a backup was made would be lost.
    pub async fn newest_reading_at_ms(&self) -> Result<Option<i64>, Error> {
        self.database()
            .read(|connection| {
                let profile = current_profile(connection)?;
                Ok(connection.query_row(
                    "SELECT max(ended_at_ms) FROM reading_session WHERE profile = ?1",
                    [profile.as_bytes()],
                    |row| row.get(0),
                )?)
            })
            .await
    }

    /// The id of the last marked restore this library went through on this device.
    pub async fn last_marked_restore(&self) -> Result<Option<RestoreId>, Error> {
        self.database().read(restore_mark::read).await
    }

    pub async fn restore_backup(&self, backup: PortableBackup) -> Result<(), Error> {
        self.restore_backup_with(backup, SessionInsertion::Bulk)
            .await
    }

    /// Restores as `restore_backup` does and calls `committed` the moment the transaction commits, before anything after it runs, so a caller can tell a replaced library from one left as it was whatever is reported afterwards.
    pub async fn restore_backup_noting(
        &self,
        backup: PortableBackup,
        committed: impl FnOnce() + Send + 'static,
    ) -> Result<(), Error> {
        self.restore_backup_noting_with(backup, SessionInsertion::Bulk, committed)
            .await
    }

    async fn restore_backup_with(
        &self,
        backup: PortableBackup,
        insertion: SessionInsertion,
    ) -> Result<(), Error> {
        self.restore_backup_noting_with(backup, insertion, || {})
            .await
    }

    async fn restore_backup_noting_with(
        &self,
        backup: PortableBackup,
        insertion: SessionInsertion,
        committed: impl FnOnce() + Send + 'static,
    ) -> Result<(), Error> {
        let now = self.clock().now_unix_ms();
        let subscribers = self.subscribers.clone();
        self.database()
            .write_then(
                move |transaction| {
                    restore_on(transaction, backup, insertion, now)?;
                    Ok(Changed::Replaced)
                },
                move |changed| {
                    committed();
                    announce(&subscribers, changed);
                },
            )
            .await?;
        Ok(())
    }
}

/// Replaces what the library holds by what the backup does, and fills in from it what the series folders joined since still lack.
pub(super) fn restore_on(
    transaction: &Transaction<'_>,
    backup: PortableBackup,
    insertion: SessionInsertion,
    now: u64,
) -> Result<(), Error> {
    let profile = require_default_profile(transaction)?;
    let preferences = {
        let mut data = backup.data;
        restore::keep_cover_pictures(transaction, std::mem::take(&mut data.cover_pictures))?;
        restore::clear_registers(transaction, data.removed.is_some())?;
        restore::write_registers(transaction, &data, now)?;
        restore::replace_notes(transaction, profile, &data.notes)?;
        if let Some(history) = &data.history {
            restore::replace_history(transaction, history, insertion)?;
        }
        data.preferences
    };
    projector::rebuild_replacing(transaction)?;
    let mut writer = Writer::begin(transaction, now)?;
    writer.fill_in_joined_series(&SeriesMoves::default())?;
    writer.finish()?;
    restore::write_preferences(transaction, &preferences)?;
    if let Some(id) = backup.mark {
        restore_mark::write(transaction, id, now)?;
    }
    Ok(())
}

/// Writes a portable backup straight from a library file through a read-only connection of its own, refusing a file this build would first have to upgrade, so a job never migrates a library behind the app's back.
pub fn export_backup_from_file<W: Write>(
    database: &Path,
    making: &BackupMaking,
    out: W,
) -> Result<ExportedBackup<W>, Error> {
    BackupSnapshot::read(database)?.write(making, out)
}

/// What a backup of a library holds, read once from its file, so a job can tell whether anything changed since its last backup before writing a byte.
pub struct BackupSnapshot {
    contents: Contents,
    home_tree: Option<String>,
}

impl BackupSnapshot {
    /// Reads a library file through a read-only connection of its own, refusing a file this build would first have to upgrade.
    pub fn read(database: &Path) -> Result<Self, Error> {
        let reader = connection::open_reader(&Config {
            path: database.to_owned(),
            backup_dir: PathBuf::new(),
            mmap_size_bytes: 0,
        })?;
        match migration::pending(&reader, database, MIGRATIONS)? {
            Pending::Current => {}
            Pending::NewDatabase => {
                return Err(Error::NotALibrary {
                    path: database.to_owned(),
                });
            }
            Pending::Upgrade { from } => {
                return Err(Error::NotYetUpgraded {
                    path: database.to_owned(),
                    found: from,
                });
            }
        }
        let transaction = reader.unchecked_transaction()?;
        let contents = read_contents(&transaction, FORMAT_LIMITS)?;
        let home_tree = home_tree_of(&transaction)?;
        drop(transaction);
        Ok(Self {
            contents,
            home_tree,
        })
    }

    /// A hash of every record the backup holds apart from its header, which changes exactly when what a restore would write does.
    #[must_use]
    pub fn digest(&self) -> [u8; 32] {
        v2::contents_digest(&self.contents.data)
    }

    /// Whether the library holds anything a restore would bring back beyond its home folder's name and the library preferences, which every library has.
    #[must_use]
    pub fn holds_anything(&self) -> bool {
        self.contents.data.holds_anything()
    }

    /// The `content://` address of the home folder when it is a folder picked on Android.
    #[must_use]
    pub fn home_tree(&self) -> Option<&str> {
        self.home_tree.as_deref()
    }

    pub fn write<W: Write>(
        self,
        making: &BackupMaking,
        out: W,
    ) -> Result<ExportedBackup<W>, Error> {
        write_contents(
            self.contents,
            making,
            out,
            FORMAT_LIMITS,
            |data, header, out, budget| v2::write_within(data, header, out, budget).map(drop),
        )
    }
}

/// A library's backup records as read, before any history is left out to fit the format's decompressed budget.
struct Contents {
    data: model::LibraryData,
    profile: ProfileId,
    left_out: u64,
    covers_left_out: u32,
}

/// Reads within the caller's transaction, so every record comes from one snapshot of the library.
fn read_contents(transaction: &Connection, limits: ExportLimits) -> Result<Contents, Error> {
    let profile = require_default_profile(transaction)?;
    let export::Read {
        mut data,
        sessions_left_out,
        covers_left_out,
    } = export::read(transaction, profile, limits.most_sessions, limits.budget)?;
    data.make_writable();
    let room = v2::room_left(&data, limits.budget)?;
    let without_picture = export::read_cover_pictures(transaction, &mut data, room)?;
    data.validate().map_err(|error| match error {
        Error::BackupDamaged => Error::PortableBackupUnwritable,
        other => other,
    })?;
    Ok(Contents {
        data,
        profile,
        left_out: sessions_left_out,
        covers_left_out: covers_left_out.saturating_add(without_picture),
    })
}

#[cfg(test)]
pub(super) fn taken_of(connection: &Connection) -> Result<PortableBackup, Error> {
    Ok(PortableBackup {
        header: None,
        data: read_contents(connection, FORMAT_LIMITS)?.data,
        mark: None,
    })
}

fn export_on<W: Write>(
    connection: &Connection,
    making: &BackupMaking,
    out: W,
    limits: ExportLimits,
    write: impl Fn(&model::LibraryData, &BackupHeader, &mut W, u64) -> Result<(), Error>,
) -> Result<ExportedBackup<W>, Error> {
    let transaction = connection.unchecked_transaction()?;
    let contents = read_contents(&transaction, limits)?;
    drop(transaction);
    write_contents(contents, making, out, limits, write)
}

fn write_contents<W: Write>(
    contents: Contents,
    making: &BackupMaking,
    mut out: W,
    limits: ExportLimits,
    write: impl Fn(&model::LibraryData, &BackupHeader, &mut W, u64) -> Result<(), Error>,
) -> Result<ExportedBackup<W>, Error> {
    let Contents {
        mut data,
        profile,
        mut left_out,
        covers_left_out,
    } = contents;
    loop {
        let header = header(making, profile, &data);
        match write(&data, &header, &mut out, limits.budget) {
            Err(Error::PortableBackupTooLarge) => {
                left_out += leave_out_sessions_past_budget(&mut data, &header, limits.budget)?;
            }
            written => {
                written?;
                break;
            }
        }
    }
    let history_left_out = (left_out > 0).then(|| HistoryLeftOut {
        sessions: left_out,
        kept_from_ms: data.history.as_ref().and_then(model::History::oldest_start),
    });
    Ok(ExportedBackup {
        out,
        history_left_out,
        covers_left_out,
    })
}

/// Leaves out the oldest sessions holding the bytes past the budget, refusing a library that is too large without any session.
fn leave_out_sessions_past_budget(
    data: &mut model::LibraryData,
    header: &BackupHeader,
    budget: u64,
) -> Result<u64, Error> {
    let past = v2::decompressed_bytes(data, header)?.saturating_sub(budget);
    let history = data
        .history
        .as_mut()
        .filter(|history| !history.sessions.is_empty())
        .ok_or(Error::PortableBackupTooLarge)?;
    let count = v2::oldest_sessions_holding(&history.sessions, past).max(1);
    history.leave_out_oldest(count);
    Ok(u64::try_from(count).unwrap_or(u64::MAX))
}

fn header(making: &BackupMaking, profile: ProfileId, data: &model::LibraryData) -> BackupHeader {
    BackupHeader {
        app_version: v2::rules::cleaned_within(
            &making.app_version,
            v2::limits::MOST_APP_VERSION_BYTES,
        ),
        made_at_ms: making
            .made_at_ms
            .min(v2::limits::MOST_TIME_MS.unsigned_abs()),
        utc_offset_minutes: making.utc_offset_minutes.clamp(
            -v2::limits::MOST_UTC_OFFSET_MINUTES,
            v2::limits::MOST_UTC_OFFSET_MINUTES,
        ),
        device: v2::rules::cleaned_within(&making.device, v2::limits::MOST_DEVICE_BYTES),
        profile,
        level: v2::LEVEL,
        counts: making.tells_counts.then(|| data.record_counts()),
    }
}

fn require_default_profile(connection: &Connection) -> Result<ProfileId, Error> {
    let profile = current_profile(connection)?;
    if profile != ProfileId::default_profile() {
        return Err(Error::PortableBackupProfile);
    }
    Ok(profile)
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod golden;

#[cfg(test)]
mod golden_v2;

#[cfg(test)]
mod golden_v3;

#[cfg(test)]
mod golden_v4;

#[cfg(test)]
mod cover_tests;

#[cfg(test)]
mod format_tests;

#[cfg(test)]
mod sealed_tests;

#[cfg(test)]
mod history_trim_tests;

#[cfg(test)]
mod from_file_tests;

#[cfg(test)]
mod sample;
