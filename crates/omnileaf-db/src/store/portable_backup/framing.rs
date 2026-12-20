use std::io::Read;
#[cfg(test)]
use std::io::{self, Write};

#[cfg(test)]
use serde::Serialize;

use crate::Error;

pub(super) const MAX_LIBRARY_BACKUP_BYTES: usize = 32 * 1024 * 1024;
pub(super) const MAGIC: &[u8] = b"OMNILEAF-BACKUP\0";
#[cfg(test)]
const CHECKSUM_START: usize = MAGIC.len() + 1;
#[cfg(test)]
pub(super) const HEADER_BYTES: usize = CHECKSUM_START + blake3::OUT_LEN;

/// Reads what follows a version 1 file's version byte and checks it against the checksum it starts with.
pub(super) fn read_payload(source: impl Read) -> Result<Vec<u8>, Error> {
    let mut contents = Vec::new();
    let most = MAX_LIBRARY_BACKUP_BYTES - MAGIC.len() - 1;
    source
        .take(u64::try_from(most).unwrap_or(u64::MAX).saturating_add(1))
        .read_to_end(&mut contents)
        .map_err(Error::BackupRead)?;
    if contents.len() > most {
        return Err(Error::BackupDamaged);
    }
    let (checksum, payload) = contents
        .split_first_chunk::<{ blake3::OUT_LEN }>()
        .ok_or(Error::BackupDamaged)?;
    if blake3::hash(payload).as_bytes() != checksum {
        return Err(Error::BackupDamaged);
    }
    Ok(payload.to_vec())
}

#[cfg(test)]
pub(super) fn frame(version: u8, payload: &impl Serialize) -> Result<Vec<u8>, Error> {
    let mut framed = Limited(Vec::with_capacity(HEADER_BYTES));
    framed.0.extend_from_slice(MAGIC);
    framed.0.push(version);
    framed.0.extend_from_slice(&[0; blake3::OUT_LEN]);
    serde_json::to_writer(&mut framed, payload).map_err(|error| {
        if error.io_error_kind() == Some(io::ErrorKind::FileTooLarge) {
            Error::PortableBackupTooLarge
        } else {
            Error::BackupDamaged
        }
    })?;
    let mut bytes = framed.0;
    let checksum = blake3::hash(bytes.get(HEADER_BYTES..).unwrap_or_default());
    bytes
        .get_mut(CHECKSUM_START..HEADER_BYTES)
        .ok_or(Error::BackupDamaged)?
        .copy_from_slice(checksum.as_bytes());
    Ok(bytes)
}

#[cfg(test)]
struct Limited(Vec<u8>);

#[cfg(test)]
impl Write for Limited {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_LIBRARY_BACKUP_BYTES.saturating_sub(self.0.len()) {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        self.0.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
