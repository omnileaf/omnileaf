use omnileaf_sync_proto::{MergeClass, Register, Value};
use rusqlite::{Connection, Transaction};

use crate::{
    Error,
    store::{key::restore_mark_address, local::LocalReplica, register},
};

const LENGTH: usize = 16;

/// Names one restore, written with everything it changes so the library itself tells whether that restore happened.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RestoreId([u8; LENGTH]);

impl RestoreId {
    #[must_use]
    pub const fn from_bytes(bytes: [u8; LENGTH]) -> Self {
        Self(bytes)
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; LENGTH] {
        &self.0
    }
}

pub(super) fn write(transaction: &Transaction<'_>, id: RestoreId, now: u64) -> Result<(), Error> {
    let mut local = LocalReplica::read(transaction)?;
    let mark = Register {
        class: MergeClass::LastWriterWins,
        stamp: local.stamp(now)?,
        value: Value::Text(format!("{:032x}", u128::from_be_bytes(id.0))).to_cbor(),
    };
    let address = restore_mark_address(local.node());
    register::upsert(transaction, &address, &mark, local.next_seq())?;
    local.advance_seq_saturating();
    local.save(transaction)
}

/// The id of the last marked restore this device's library went through, or nothing when none was or its record reads as nothing this build wrote.
pub(super) fn read(connection: &Connection) -> Result<Option<RestoreId>, Error> {
    let node = LocalReplica::read(connection)?.node();
    let Some(mark) = register::read(connection, &restore_mark_address(node))? else {
        return Ok(None);
    };
    Ok(match Value::from_cbor(&mark.value) {
        Ok(Value::Text(id)) => u128::from_str_radix(&id, 16)
            .ok()
            .map(|id| RestoreId(id.to_be_bytes())),
        _ => None,
    })
}
