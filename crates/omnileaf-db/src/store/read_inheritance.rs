use omnileaf_sync_proto::{BookId, ProfileId, Value};
use rusqlite::Connection;

use crate::{
    Error,
    store::{
        key::{LatestKey, read_inheritance_address},
        register::{self, StoredRegister},
    },
};

pub(crate) fn shared_mark(connection: &Connection, book: BookId) -> Result<Value, Error> {
    let key = LatestKey::BookRead(book).address(ProfileId::shared());
    Ok(
        match register::read(connection, &key)?.and_then(|held| Value::from_cbor(&held.value).ok())
        {
            Some(Value::Bool(read)) => Value::Bool(read),
            _ => Value::Null,
        },
    )
}

pub(crate) fn matches(
    connection: &Connection,
    profile: ProfileId,
    book: BookId,
    read: Option<&StoredRegister>,
) -> Result<bool, Error> {
    let Some(read) = read else {
        return Ok(false);
    };
    let pointer = register::read(connection, &read_inheritance_address(profile, book))?;
    Ok(pointer.is_some_and(|pointer| {
        matches!(Value::from_cbor(&pointer.value), Ok(Value::Text(kept)) if kept == read.fingerprint())
    }))
}
