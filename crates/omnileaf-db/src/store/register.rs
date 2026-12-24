use omnileaf_sync_proto::{
    BookId, Hlc, MergeClass, NODE_ID_LENGTH, NodeId, ProfileId, Register, Stamp, Value,
};
use rusqlite::{Connection, OptionalExtension};

use crate::{
    Error,
    store::{key::Address, writer::book_halves},
};

const LAST_WRITER_WINS: &str = "lww";
const MAXIMUM: &str = "max";

const UPSERT: &str =
    "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, rank, value)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ON CONFLICT (profile, entity, id, field) DO UPDATE SET
        class = excluded.class, hlc = excluded.hlc, node = excluded.node, seq = excluded.seq,
        rank = excluded.rank, value = excluded.value,
        ext = CASE WHEN excluded.entity = 'book' AND excluded.field = 'read'
            THEN sync_register.ext ELSE excluded.ext END
    WHERE (excluded.class = 'max', coalesce(excluded.rank, 0), excluded.hlc, excluded.node,
            excluded.value)
        > (class = 'max', coalesce(rank, 0), hlc, node, value)";

const REMOVE: &str =
    "DELETE FROM sync_register WHERE profile = ?1 AND entity = ?2 AND id = ?3 AND field = ?4";

pub(crate) const ERASE_BOOK: &str =
    "DELETE FROM sync_register WHERE profile = ?1 AND entity = 'book' AND id = ?2";
pub(crate) const ERASE_BOOKMARKS_OF_BOOK: &str = "DELETE FROM sync_register
    WHERE profile = ?1 AND entity = 'bookmark' AND id IN (
        SELECT high.id FROM sync_register AS high
        JOIN sync_register AS low
            ON low.profile = high.profile AND low.entity = high.entity AND low.id = high.id
        WHERE high.profile = ?1 AND high.entity = 'bookmark' AND high.field = 'book_hi'
            AND high.value = ?2 AND low.field = 'book_lo' AND low.value = ?3
    )";

const KEPT: &str = "SELECT rank, hlc, node, value FROM sync_register
    WHERE profile = ?1 AND entity = ?2 AND id = ?3 AND field = ?4";

pub(crate) struct StoredRegister {
    rank: Option<u64>,
    stamp: Stamp,
    pub(crate) value: Vec<u8>,
}

impl StoredRegister {
    pub(crate) fn fingerprint(&self) -> String {
        let mut fingerprint = blake3::Hasher::new_derive_key("omnileaf.app read inheritance v1");
        fingerprint.update(&[u8::from(self.rank.is_some())]);
        fingerprint.update(&self.rank.unwrap_or_default().to_be_bytes());
        fingerprint.update(&self.stamp.hlc.as_u64().to_be_bytes());
        fingerprint.update(self.stamp.node.as_bytes());
        fingerprint.update(&self.value);
        fingerprint.finalize().to_hex().to_string()
    }

    pub(crate) fn matches(&self, written: &Register) -> bool {
        let rank = match written.class {
            MergeClass::LastWriterWins => None,
            MergeClass::Maximum { rank } => Some(u64::from(rank)),
        };
        self.rank == rank && self.stamp == written.stamp && self.value == written.value
    }
}

pub(crate) fn read(
    connection: &Connection,
    address: &Address,
) -> Result<Option<StoredRegister>, Error> {
    Ok(connection
        .prepare_cached(KEPT)?
        .query_row(
            (
                address.profile.as_bytes(),
                address.entity,
                address.id,
                &*address.field,
            ),
            |row| {
                Ok(StoredRegister {
                    rank: row.get(0)?,
                    stamp: Stamp {
                        hlc: Hlc::from(row.get::<_, u64>(1)?),
                        node: NodeId::from(row.get::<_, [u8; NODE_ID_LENGTH]>(2)?),
                    },
                    value: row.get(3)?,
                })
            },
        )
        .optional()?)
}

pub(crate) fn upsert(
    connection: &Connection,
    address: &Address,
    register: &Register,
    seq: u64,
) -> Result<bool, Error> {
    let (class, rank) = match register.class {
        MergeClass::LastWriterWins => (LAST_WRITER_WINS, None),
        MergeClass::Maximum { rank } => (MAXIMUM, Some(rank)),
    };
    let changed = connection.prepare_cached(UPSERT)?.execute((
        address.profile.as_bytes(),
        address.entity,
        address.id,
        &*address.field,
        class,
        register.stamp.hlc.as_u64(),
        register.stamp.node.as_bytes(),
        seq,
        rank,
        &register.value,
    ))?;
    Ok(changed > 0)
}

pub(crate) fn remove(connection: &Connection, address: &Address) -> Result<(), Error> {
    connection.prepare_cached(REMOVE)?.execute((
        address.profile.as_bytes(),
        address.entity,
        address.id,
        &*address.field,
    ))?;
    Ok(())
}

/// Removes the registers of `book` and of its bookmarks, which leaves what is projected from them for the projector to erase.
pub(crate) fn erase_book(
    connection: &Connection,
    profile: ProfileId,
    book: BookId,
) -> Result<(), Error> {
    let (high, low) = book_halves(book);
    connection.execute(
        ERASE_BOOKMARKS_OF_BOOK,
        (
            profile.as_bytes(),
            Value::Unsigned(high).to_cbor(),
            Value::Unsigned(low).to_cbor(),
        ),
    )?;
    connection.execute(ERASE_BOOK, (profile.as_bytes(), book.as_bytes()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use omnileaf_sync_proto::ProfileId;
    use proptest::{collection::vec, prelude::*, sample::subsequence};

    use super::*;
    use crate::{
        migration::{self, MIGRATIONS},
        sql_functions::add_sql_functions,
    };

    fn address() -> Address {
        Address {
            profile: ProfileId::default_profile(),
            entity: "book",
            id: [0x11; 16],
            field: "max".into(),
        }
    }

    fn migrated() -> Connection {
        let mut connection = Connection::open_in_memory().unwrap();
        add_sql_functions(&connection).unwrap();
        migration::apply(&mut connection, Path::new(":memory:"), MIGRATIONS).unwrap();
        connection
    }

    fn stored(connection: &Connection) -> Register {
        connection
            .query_row(
                "SELECT rank, hlc, node, value FROM sync_register",
                [],
                |row| {
                    let class = row
                        .get::<_, Option<u32>>(0)?
                        .map_or(MergeClass::LastWriterWins, |rank| MergeClass::Maximum {
                            rank,
                        });
                    let stamp = Stamp {
                        hlc: Hlc::from(row.get::<_, u64>(1)?),
                        node: NodeId::from(row.get::<_, [u8; 16]>(2)?),
                    };
                    Ok(Register {
                        class,
                        stamp,
                        value: row.get(3)?,
                    })
                },
            )
            .unwrap()
    }

    fn any_register() -> impl Strategy<Value = Register> {
        let class = prop_oneof![
            Just(MergeClass::LastWriterWins),
            (0..3_u32).prop_map(|rank| MergeClass::Maximum { rank }),
        ];
        let node = prop_oneof![Just([0xa0; 16]), Just([0xb0; 16])];
        (class, 0..3_u64, node, vec(0..2_u8, 0..3)).prop_map(|(class, hlc, node, value)| Register {
            class,
            stamp: Stamp {
                hlc: Hlc::from(hlc),
                node: NodeId::from(node),
            },
            value,
        })
    }

    fn redelivered(writes: Vec<Register>) -> impl Strategy<Value = (Vec<Register>, Vec<Register>)> {
        let count = writes.len();
        subsequence(writes.clone(), 0..=count).prop_flat_map(move |repeats| {
            let delivered: Vec<Register> = writes.iter().cloned().chain(repeats).collect();
            (Just(writes.clone()), Just(delivered).prop_shuffle())
        })
    }

    proptest! {
        #[test]
        fn keeps_what_the_merge_rule_keeps_in_any_order_and_with_repeats(
            (writes, delivered) in vec(any_register(), 1..8).prop_flat_map(redelivered)
        ) {
            let connection = migrated();

            let mut merged: Option<Register> = None;
            for register in delivered {
                let won = upsert(&connection, &address(), &register, 1).unwrap();
                let kept = merged.clone().map_or(register.clone(), |kept| kept.merge(register));
                prop_assert_eq!(won, merged.as_ref() != Some(&kept));
                merged = Some(kept);
            }

            prop_assert_eq!(Some(stored(&connection)), writes.into_iter().reduce(Register::merge));
        }
    }
}
