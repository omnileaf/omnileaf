use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{
    BookId, Hlc, MergeClass, NODE_ID_LENGTH, NodeId, ProfileId, Register, SeriesId, Stamp, Value,
};
use rusqlite::{Connection, OptionalExtension, Row};

use crate::{
    Error,
    catalog::stored_id::stored_id,
    store::{
        key::{Address, Key},
        writer::book_halves,
    },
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

const SERIES_ENTITY: &str = "series";
const NEXT_PROFILE: &str =
    "SELECT profile FROM sync_register WHERE profile > ?1 ORDER BY profile LIMIT 1";
const OF_SERIES: &str = "SELECT rank, hlc, node, value, field FROM sync_register
    WHERE profile = ?1 AND entity = 'series' AND id = ?2";
const SERIES_SET_BUT_WITHOUT_BOOKS: &str = "SELECT id FROM (
        SELECT DISTINCT id FROM sync_register
        WHERE profile = ?1 AND entity = 'series' AND value NOT IN (x'f4', x'f6')
    ) AS edited
    WHERE NOT EXISTS (
        SELECT 1 FROM series JOIN book ON book.series_local_id = series.local_id
        WHERE series.id = edited.id
    )";
const SERIES_CLEARED_OF_ONE_FIELD: &str = "SELECT id, hlc, value FROM sync_register AS cleared
    WHERE profile = ?1 AND entity = 'series' AND field = ?2 AND value IN (x'f4', x'f6')
        AND NOT EXISTS (
            SELECT 1 FROM sync_register AS other
            WHERE other.profile = cleared.profile AND other.entity = 'series'
                AND other.id = cleared.id AND other.field = ?3
        )";
const FIELDS_OF_SERIES: &str =
    "SELECT id, field, value NOT IN (x'f4', x'f6') AS is_set FROM sync_register
    WHERE profile = ?1 AND entity = 'series' ORDER BY id";

/// The fields a series has registers for in one profile, which stay once they are cleared, and those of them that set something.
#[derive(Default)]
pub(crate) struct SeriesFields {
    known: BTreeSet<String>,
    set: BTreeSet<String>,
}

impl SeriesFields {
    pub(crate) fn has_all_set_on(&self, other: &Self) -> bool {
        other.set.is_subset(&self.known)
    }
}

pub(crate) struct StoredRegister {
    rank: Option<u64>,
    pub(crate) stamp: Stamp,
    pub(crate) value: Vec<u8>,
}

impl StoredRegister {
    /// A register that was cleared or switched off is kept, empty or false, so that it wins over what was set before.
    pub(crate) fn sets_something(&self) -> bool {
        !matches!(
            Value::from_cbor(&self.value),
            Ok(Value::Null | Value::Bool(false))
        )
    }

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
            stored_register,
        )
        .optional()?)
}

fn stored_register(row: &Row<'_>) -> rusqlite::Result<StoredRegister> {
    Ok(StoredRegister {
        rank: row.get(0)?,
        stamp: Stamp {
            hlc: Hlc::from(row.get::<_, u64>(1)?),
            node: NodeId::from(row.get::<_, [u8; NODE_ID_LENGTH]>(2)?),
        },
        value: row.get(3)?,
    })
}

/// Every profile with a register, the shared one among them.
pub(crate) fn profiles(connection: &Connection) -> Result<Vec<ProfileId>, Error> {
    let mut next = connection.prepare_cached(NEXT_PROFILE)?;
    let mut profiles: Vec<ProfileId> = Vec::new();
    loop {
        let after = profiles
            .last()
            .map_or(&[][..], |profile| profile.as_bytes().as_slice());
        match next
            .query_row([after], |row| stored_id(row, "profile"))
            .optional()?
        {
            Some(profile) => profiles.push(profile),
            None => return Ok(profiles),
        }
    }
}

/// The registers of a series in one profile, but none this version does not know.
pub(crate) fn of_series(
    connection: &Connection,
    profile: ProfileId,
    series: SeriesId,
) -> Result<Vec<(Key, StoredRegister)>, Error> {
    let mut statement = connection.prepare_cached(OF_SERIES)?;
    let mut rows = statement.query((profile.as_bytes(), series.as_bytes()))?;
    let mut registers = Vec::new();
    while let Some(row) = rows.next()? {
        let field: String = row.get("field")?;
        if let Ok(Some(key)) = Key::stored(SERIES_ENTITY, series.as_bytes(), &field) {
            registers.push((key, stored_register(row)?));
        }
    }
    Ok(registers)
}

/// The series something is set on in any profile although this device files no book in them.
pub(crate) fn series_set_but_without_books(
    connection: &Connection,
) -> Result<BTreeSet<SeriesId>, Error> {
    let mut statement = connection.prepare_cached(SERIES_SET_BUT_WITHOUT_BOOKS)?;
    let mut series = BTreeSet::new();
    for profile in profiles(connection)? {
        let mut rows = statement.query([profile.as_bytes()])?;
        while let Some(row) = rows.next()? {
            series.insert(stored_id(row, "id")?);
        }
    }
    Ok(series)
}

/// The series one field was cleared on that never had another, with when it was cleared and the value it has since.
pub(crate) fn series_cleared_of(
    connection: &Connection,
    profile: ProfileId,
    (cleared, never_had): (&str, &str),
) -> Result<Vec<(SeriesId, Hlc, Vec<u8>)>, Error> {
    Ok(connection
        .prepare_cached(SERIES_CLEARED_OF_ONE_FIELD)?
        .query_map((profile.as_bytes(), cleared, never_had), |row| {
            Ok((
                stored_id(row, "id")?,
                Hlc::from(row.get::<_, u64>("hlc")?),
                row.get("value")?,
            ))
        })?
        .collect::<Result<_, _>>()?)
}

/// The fields of each series asked about, read in one pass over what is set on any series.
pub(crate) fn fields_of(
    connection: &Connection,
    profile: ProfileId,
    asked: &BTreeSet<SeriesId>,
) -> Result<BTreeMap<SeriesId, SeriesFields>, Error> {
    let mut statement = connection.prepare_cached(FIELDS_OF_SERIES)?;
    let mut rows = statement.query([profile.as_bytes()])?;
    let mut found: BTreeMap<SeriesId, SeriesFields> = BTreeMap::new();
    while let Some(row) = rows.next()? {
        let series = stored_id(row, "id")?;
        if !asked.contains(&series) {
            continue;
        }
        let fields = found.entry(series).or_default();
        let field: String = row.get("field")?;
        if row.get("is_set")? {
            fields.set.insert(field.clone());
        }
        fields.known.insert(field);
    }
    Ok(found)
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
        scratch::ScratchLibrary,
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

    #[test]
    fn reads_what_is_set_on_series_without_a_scan_of_the_books() {
        let scratch = ScratchLibrary::new("register-plans");

        let plans = [
            NEXT_PROFILE,
            OF_SERIES,
            SERIES_SET_BUT_WITHOUT_BOOKS,
            FIELDS_OF_SERIES,
            SERIES_CLEARED_OF_ONE_FIELD,
        ]
        .map(|sql| scratch.query_plan(sql));

        assert_eq!(
            plans,
            [
                vec!["SEARCH sync_register USING PRIMARY KEY (profile>?)"],
                vec!["SEARCH sync_register USING PRIMARY KEY (profile=? AND entity=? AND id=?)"],
                vec![
                    "CO-ROUTINE edited",
                    "SEARCH sync_register USING PRIMARY KEY (profile=? AND entity=?)",
                    "SCAN edited",
                    "CORRELATED SCALAR SUBQUERY 2",
                    "SEARCH series USING COVERING INDEX sqlite_autoindex_series_1 (id=?)",
                    "SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)",
                ],
                vec!["SEARCH sync_register USING PRIMARY KEY (profile=? AND entity=?)"],
                vec![
                    "SEARCH cleared USING PRIMARY KEY (profile=? AND entity=?)",
                    "CORRELATED SCALAR SUBQUERY 1",
                    "SEARCH other USING PRIMARY KEY (profile=? AND entity=? AND id=? AND field=?)",
                ],
            ]
        );
    }
}
