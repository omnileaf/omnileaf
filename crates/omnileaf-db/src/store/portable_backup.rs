mod export;
mod framing;
mod model;
mod v1;

use omnileaf_sync_proto::ProfileId;
use rusqlite::Connection;

use crate::{
    Error,
    store::{Store, local::current_profile},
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
}

fn require_default_profile(connection: &Connection) -> Result<(), Error> {
    if current_profile(connection)? != ProfileId::default_profile() {
        return Err(Error::PortableBackupProfile);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
