use std::io::{self, Write};

use serde::Serialize;

use crate::Error;

pub const MAX_LIBRARY_BACKUP_BYTES: usize = 32 * 1024 * 1024;
pub(super) const MAGIC: &[u8] = b"OMNILEAF-BACKUP\0";
const CHECKSUM_START: usize = MAGIC.len() + 1;
pub(super) const HEADER_BYTES: usize = CHECKSUM_START + blake3::OUT_LEN;

pub(super) fn unframe(bytes: &[u8]) -> Result<(u8, &[u8]), Error> {
    if bytes.len() > MAX_LIBRARY_BACKUP_BYTES {
        return Err(Error::PortableBackupTooLarge);
    }
    let (&version, contents) = bytes
        .strip_prefix(MAGIC)
        .and_then(<[u8]>::split_first)
        .ok_or(Error::InvalidPortableBackup)?;
    let (checksum, payload) = contents
        .split_first_chunk::<{ blake3::OUT_LEN }>()
        .ok_or(Error::InvalidPortableBackup)?;
    if blake3::hash(payload).as_bytes() != checksum {
        return Err(Error::InvalidPortableBackup);
    }
    Ok((version, payload))
}

pub(super) fn frame(version: u8, payload: &impl Serialize) -> Result<Vec<u8>, Error> {
    let mut framed = Limited(Vec::with_capacity(HEADER_BYTES));
    framed.0.extend_from_slice(MAGIC);
    framed.0.push(version);
    framed.0.extend_from_slice(&[0; blake3::OUT_LEN]);
    serde_json::to_writer(&mut framed, payload).map_err(|error| {
        if error.io_error_kind() == Some(io::ErrorKind::FileTooLarge) {
            Error::PortableBackupTooLarge
        } else {
            Error::InvalidPortableBackup
        }
    })?;
    let mut bytes = framed.0;
    let checksum = blake3::hash(bytes.get(HEADER_BYTES..).unwrap_or_default());
    bytes
        .get_mut(CHECKSUM_START..HEADER_BYTES)
        .ok_or(Error::InvalidPortableBackup)?
        .copy_from_slice(checksum.as_bytes());
    Ok(bytes)
}

struct Limited(Vec<u8>);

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
