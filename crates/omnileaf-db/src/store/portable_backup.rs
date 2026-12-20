mod export;
mod framing;
mod model;
mod restore;
mod v1;
mod v2;

use std::io::{self, Read, Write};

use omnileaf_sync_proto::ProfileId;
use rusqlite::Connection;

use crate::{
    Error,
    store::{
        Changed, Store, announce, local::current_profile, projector, session::SessionInsertion,
    },
};

pub use model::{FolderHint, FolderKind};
pub use v2::{BackupHeader, BackupPassword, RecordCounts};

pub struct PortableBackup {
    header: Option<BackupHeader>,
    data: model::LibraryData,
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
        Self::open(source, None)
    }

    /// Reads a backup sealed with a password, or one without, which ignores the password.
    pub fn read_with_password(source: impl Read, password: &BackupPassword) -> Result<Self, Error> {
        Self::open(source, Some(password))
    }

    fn open(mut source: impl Read, password: Option<&BackupPassword>) -> Result<Self, Error> {
        let (header, data) = match read_format(&mut source)? {
            v1::VERSION => (None, v1::read(source)?),
            v2::FORMAT => {
                let (header, data) = v2::read(source, password)?;
                (Some(header), data)
            }
            0 => return Err(Error::BackupDamaged),
            format => return Err(Error::BackupFromNewerApp { format }),
        };
        data.validate().map_err(|error| match error {
            Error::PortableBackupTooLarge => Error::BackupDamaged,
            other => other,
        })?;
        Ok(Self { header, data })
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
}

/// Reads only as far as a backup's header, unchecked, which a version 1 file does not have and a sealed one shows only once opened whole.
pub fn read_backup_header(mut source: impl Read) -> Result<Option<BackupHeader>, Error> {
    match read_format(&mut source)? {
        v1::VERSION => Ok(None),
        v2::FORMAT => v2::read_header(source).map(Some),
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
    /// Writes a version 2 backup of the default profile into `out`, which holds a complete backup only once this returns.
    pub async fn export_backup<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        out: W,
    ) -> Result<W, Error> {
        self.export_with(making, out, v2::write).await
    }

    async fn export_with<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        out: W,
        write: impl FnOnce(&model::LibraryData, &BackupHeader, W) -> Result<W, Error> + Send + 'static,
    ) -> Result<W, Error> {
        self.database()
            .read(move |connection| {
                let transaction = connection.unchecked_transaction()?;
                let profile = require_default_profile(&transaction)?;
                let mut data = export::read(&transaction, profile)?;
                drop(transaction);
                data.make_writable();
                data.validate().map_err(|error| match error {
                    Error::BackupDamaged => Error::PortableBackupUnwritable,
                    other => other,
                })?;
                let header = header(&making, profile, &data);
                write(&data, &header, out)
            })
            .await
    }

    /// Writes a version 2 backup as `export_backup` does, sealed with a password that is wiped once the file is written.
    pub async fn export_sealed_backup<W: Write + Send + 'static>(
        &self,
        making: BackupMaking,
        password: BackupPassword,
        out: W,
    ) -> Result<W, Error> {
        self.export_with(making, out, move |data, header, out| {
            v2::write_sealed(data, header, &password, out)
        })
        .await
    }

    pub async fn restore_backup(&self, backup: PortableBackup) -> Result<(), Error> {
        self.restore_backup_with(backup, SessionInsertion::Bulk)
            .await
    }

    async fn restore_backup_with(
        &self,
        backup: PortableBackup,
        insertion: SessionInsertion,
    ) -> Result<(), Error> {
        let now = self.clock().now_unix_ms();
        let subscribers = self.subscribers.clone();
        self.database()
            .write_then(
                move |transaction| {
                    require_default_profile(transaction)?;
                    let preferences = {
                        let data = backup.data;
                        restore::clear_registers(transaction, data.removed.is_some())?;
                        restore::write_registers(transaction, &data, now)?;
                        if let Some(history) = &data.history {
                            restore::replace_history(transaction, history, insertion)?;
                        }
                        data.preferences
                    };
                    projector::rebuild_replacing(transaction)?;
                    restore::write_preferences(transaction, &preferences)?;
                    Ok(Changed::Replaced)
                },
                move |changed| announce(&subscribers, changed),
            )
            .await?;
        Ok(())
    }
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
mod format_tests;

#[cfg(test)]
mod sealed_tests;

#[cfg(test)]
mod sample;
