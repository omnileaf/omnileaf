mod export;
mod framing;
mod model;
mod restore;
mod v1;

use omnileaf_sync_proto::ProfileId;
use rusqlite::Connection;

use crate::{
    Error,
    store::{Changed, Store, announce, local::current_profile, projector},
};

pub use framing::MAX_LIBRARY_BACKUP_BYTES;

pub struct PortableBackup(model::LibraryData);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BackupCounts {
    pub books: u32,
    pub series: u32,
    pub bookmarks: u32,
    pub categories: u32,
}

impl PortableBackup {
    pub fn parse(bytes: &[u8]) -> Result<Self, Error> {
        let (version, payload) = framing::unframe(bytes)?;
        let data = match version {
            v1::VERSION => v1::decode(payload)?,
            version => return Err(Error::PortableBackupVersion { version }),
        };
        data.validate()?;
        Ok(Self(data))
    }

    #[must_use]
    pub fn counts(&self) -> BackupCounts {
        self.0.counts()
    }
}

impl Store {
    pub async fn export_backup(&self) -> Result<Vec<u8>, Error> {
        self.database()
            .read(|connection| {
                let transaction = connection.unchecked_transaction()?;
                require_default_profile(&transaction)?;
                let data = export::read(&transaction)?;
                data.validate()?;
                v1::encode(&data)
            })
            .await
    }

    pub async fn restore_backup(&self, backup: PortableBackup) -> Result<(), Error> {
        let now = self.clock().now_unix_ms();
        let subscribers = self.subscribers.clone();
        self.database()
            .write_then(
                move |transaction| {
                    require_default_profile(transaction)?;
                    let before = projector::shown_keys(transaction)?;
                    let data = backup.0;
                    restore::clear_registers(transaction)?;
                    restore::write_registers(transaction, &data, now)?;
                    let mut changed = projector::rebuild(transaction)?;
                    restore::write_preferences(transaction, &data.preferences)?;
                    if let Changed::Registers { keys, .. } = &mut changed {
                        keys.extend(before);
                    }
                    Ok(changed)
                },
                move |changed| announce(&subscribers, changed),
            )
            .await?;
        Ok(())
    }
}

fn require_default_profile(connection: &Connection) -> Result<(), Error> {
    if current_profile(connection)? != ProfileId::default_profile() {
        return Err(Error::PortableBackupProfile);
    }
    Ok(())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod golden;
