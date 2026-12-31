#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod store_support;
mod support;

use std::collections::BTreeSet;

use omnileaf_db::{
    Error,
    store::{Changed, Key, LatestKey, MaximumKey, RestoredChange, Store},
};
use omnileaf_sync_proto::{BookId, ProfileId, Value};
use proptest::{collection::vec, option, prelude::*};
use store_support::{FakeClock, NOW_UNIX_MS, book, open_store, raise_furthest, set_position};
use support::ScratchFolder;

#[derive(Debug, PartialEq, Eq)]
struct BookState {
    book: BookId,
    position_page: Option<u64>,
    furthest_page: Option<u64>,
    is_read: Option<bool>,
}

const ANOTHER_PROFILE: &str = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d";

fn another_profile() -> ProfileId {
    ANOTHER_PROFILE.parse().unwrap()
}

#[tokio::test]
async fn shows_each_profile_its_own_place_in_the_same_book() {
    let folder = ScratchFolder::new("profile-places");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 3).await.unwrap();
    store.switch_profile(another_profile()).await.unwrap();
    set_position(&store, book(1), 7).await.unwrap();
    let in_another_profile = book_states(&store).await;

    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();

    assert_eq!(in_another_profile, [position_only(book(1), 7)]);
    assert_eq!(book_states(&store).await, [position_only(book(1), 3)]);
}

#[tokio::test]
async fn starts_a_profile_it_switches_to_with_nothing_read() {
    let folder = ScratchFolder::new("profile-fresh");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 3).await.unwrap();

    store.switch_profile(another_profile()).await.unwrap();

    assert_eq!(book_states(&store).await, []);
}

#[tokio::test]
async fn announces_profile_changes_separately_from_reading_updates() {
    let folder = ScratchFolder::new("profile-visibility-announce");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let mut profiles = store.subscribe_to_profile_changes();

    set_position(&store, book(1), 3).await.unwrap();
    assert!(!profiles.has_changed().unwrap());

    store.switch_profile(another_profile()).await.unwrap();
    assert!(profiles.has_changed().unwrap());
    drop(profiles.borrow_and_update());

    store.switch_profile(another_profile()).await.unwrap();
    assert!(!profiles.has_changed().unwrap());
}

#[tokio::test]
async fn announces_the_keys_of_both_profiles_when_switching() {
    let folder = ScratchFolder::new("profile-announce");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 3).await.unwrap();
    store.switch_profile(another_profile()).await.unwrap();
    raise_furthest(&store, book(2), 5).await;
    let mut changes = store.subscribe();

    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();

    assert_eq!(
        changes.try_recv(),
        Ok(Changed::Registers {
            keys: BTreeSet::from([
                Key::from(LatestKey::BookPosition(book(1))),
                Key::from(MaximumKey::BookFurthest(book(2))),
            ]),
            recounted: true,
        })
    );
}

#[tokio::test]
async fn leaves_what_shows_unchanged_when_a_register_of_another_profile_arrives() {
    let folder = ScratchFolder::new("profile-arrives");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 3).await.unwrap();
    insert_register(
        &store,
        another_profile(),
        book(1),
        "pos",
        Value::Unsigned(9),
    )
    .await;
    insert_register(
        &store,
        another_profile(),
        book(2),
        "read",
        Value::Bool(true),
    )
    .await;

    store.rebuild_projections().await.unwrap();

    assert_eq!(book_states(&store).await, [position_only(book(1), 3)]);
}

#[tokio::test]
async fn shows_the_shared_space_to_every_profile() {
    let folder = ScratchFolder::new("profile-shared");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    insert_register(
        &store,
        ProfileId::shared(),
        book(2),
        "read",
        Value::Bool(true),
    )
    .await;
    store.rebuild_projections().await.unwrap();
    let in_the_default_profile = book_states(&store).await;

    store.switch_profile(another_profile()).await.unwrap();

    assert_eq!(in_the_default_profile, [read_only(book(2))]);
    assert_eq!(book_states(&store).await, [read_only(book(2))]);
}

#[tokio::test]
async fn undo_of_a_personal_mark_leaves_the_book_following_shared_reading() {
    let folder = ScratchFolder::new("undo-personal-mark");
    let replica_folder = ScratchFolder::new("undo-personal-mark-replica");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let replica = open_store(&replica_folder, FakeClock::at(NOW_UNIX_MS + 1));
    let book = book(2);
    for store in [&store, &replica] {
        insert_register(store, ProfileId::shared(), book, "read", Value::Bool(true)).await;
        store.rebuild_projections().await.unwrap();
    }
    let change = store
        .write(move |writer| writer.mark_books_undoable(&[book], false))
        .await
        .unwrap();
    assert_eq!(book_states(&store).await[0].is_read, Some(false));

    assert_eq!(
        store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap(),
        RestoredChange::Restored
    );

    assert_eq!(book_states(&store).await, [read_only(book)]);
    store.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&store).await, [read_only(book)]);

    let personal = store.database().read(move |connection| {
        let mut kept = connection.prepare(
            "SELECT field, class, hlc, node, seq, rank, value, ext FROM sync_register WHERE profile = ?1 AND id = ?2 ORDER BY field",
        )?;
        Ok(kept.query_map((ProfileId::default_profile().as_bytes(), book.as_bytes()), |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, u64>(2)?, row.get::<_, [u8; 16]>(3)?,
                row.get::<_, u64>(4)?, row.get::<_, Option<u64>>(5)?, row.get::<_, Vec<u8>>(6)?, row.get::<_, Option<Vec<u8>>>(7)?))
        })?.collect::<Result<Vec<_>, _>>()?)
    }).await.unwrap();
    replica.database().write(move |transaction| {
        for (field, class, hlc, node, seq, rank, value, ext) in personal {
            transaction.execute(
                "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, rank, value, ext)
                 VALUES (?1, 'book', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                (ProfileId::default_profile().as_bytes(), book.as_bytes(), field, class, hlc, node, seq, rank, value, ext),
            )?;
        }
        Ok(())
    }).await.unwrap();
    drop(replica);
    let replica = open_store(&replica_folder, FakeClock::at(NOW_UNIX_MS + 1));
    assert_eq!(book_states(&replica).await, [read_only(book)]);
    replica.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&replica).await, [read_only(book)]);

    replica.database().write(move |transaction| {
        transaction.execute(
            "UPDATE sync_register SET value = ?1, hlc = hlc + 1 WHERE profile = ?2 AND id = ?3 AND field = 'read'",
            (Value::Bool(false).to_cbor(), ProfileId::shared().as_bytes(), book.as_bytes()),
        )?;
        Ok(())
    }).await.unwrap();
    replica.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&replica).await[0].is_read, Some(false));

    replica.switch_profile(another_profile()).await.unwrap();
    replica
        .write(move |writer| writer.set_read(book, true))
        .await
        .unwrap();
    replica
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();
    assert_eq!(book_states(&replica).await[0].is_read, Some(false));
    replica
        .write(move |writer| writer.mark_books_undoable(&[book], true))
        .await
        .unwrap();
    replica.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&replica).await, [read_only(book)]);
}

#[tokio::test]
async fn undo_of_an_explicit_personal_clear_preserves_the_clear_and_its_extension() {
    let folder = ScratchFolder::new("undo-personal-cleared-mark");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let book = book(1);
    let extension = vec![0x81, 0x04];
    insert_register(&store, ProfileId::shared(), book, "read", Value::Bool(true)).await;
    insert_register(
        &store,
        ProfileId::default_profile(),
        book,
        "read",
        Value::Null,
    )
    .await;
    let carried = extension.clone();
    store
        .database()
        .write(move |transaction| {
            transaction.execute(
            "UPDATE sync_register SET ext = ?1 WHERE profile = ?2 AND id = ?3 AND field = 'read'",
            (carried, ProfileId::default_profile().as_bytes(), book.as_bytes()),
        )?;
            Ok(())
        })
        .await
        .unwrap();
    store.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&store).await[0].is_read, None);
    store
        .write(move |writer| writer.set_position(book, 3))
        .await
        .unwrap();
    let change = store
        .write(move |writer| writer.mark_books_undoable(&[book], false))
        .await
        .unwrap();

    assert_eq!(
        store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap(),
        RestoredChange::Restored
    );

    store.rebuild_projections().await.unwrap();
    assert_eq!(book_states(&store).await[0].is_read, None);
    let kept = store
        .database()
        .read(move |connection| {
            Ok(connection.query_row(
                "SELECT ext FROM sync_register WHERE profile = ?1 AND id = ?2 AND field = 'read'",
                (ProfileId::default_profile().as_bytes(), book.as_bytes()),
                |row| row.get::<_, Vec<u8>>(0),
            )?)
        })
        .await
        .unwrap();
    assert_eq!(kept, extension);
}

#[tokio::test]
async fn mark_undo_keeps_a_register_that_wins_a_same_stamp_tie() {
    for (class, rank, winning_value) in [("lww", None, true), ("max", Some(1), false)] {
        let folder = ScratchFolder::new("undo-read-with-same-stamp-winner");
        let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
        let book = book(2);
        let change = store
            .write(move |writer| {
                writer.set_position(book, 3)?;
                writer.mark_books_undoable(&[book], false)
            })
            .await
            .unwrap();
        store.database().write(move |transaction| {
            transaction.execute(
                "UPDATE sync_register SET class = ?1, rank = ?2, value = ?3 WHERE id = ?4 AND field = 'read'",
                (class, rank, Value::Bool(winning_value).to_cbor(), book.as_bytes()),
            )?;
            Ok(())
        }).await.unwrap();

        let result = store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap();

        assert_eq!(result, RestoredChange::Unavailable);
    }
}

#[tokio::test]
async fn marks_books_with_unprojectable_prior_read_values_and_undoes_the_mix() {
    let folder = ScratchFolder::new("undo-unprojectable-read-marks");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let wrong_type = book(1);
    let malformed = book(2);
    let normal = book(3);
    let profile = ProfileId::default_profile();
    for (book, value) in [
        (wrong_type, Value::Unsigned(20).to_cbor()),
        (malformed, vec![0xff]),
    ] {
        store.database().write(move |transaction| {
            transaction.execute(
                "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, value)
                 VALUES (?1, 'book', ?2, 'read', 'lww', 1, zeroblob(16), 1, ?3)",
                (profile.as_bytes(), book.as_bytes(), value),
            )?;
            Ok(())
        }).await.unwrap();
    }
    set_position(&store, normal, 7).await.unwrap();
    store.rebuild_projections().await.unwrap();

    let change = store
        .write(move |writer| writer.mark_books_undoable(&[wrong_type, malformed, normal], true))
        .await
        .unwrap();
    assert_eq!(
        book_states(&store)
            .await
            .iter()
            .filter(|book| book.is_read == Some(true))
            .count(),
        3
    );
    assert_eq!(
        store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap(),
        RestoredChange::Restored
    );
    store.rebuild_projections().await.unwrap();

    let states = book_states(&store).await;
    assert!(states.iter().all(|state| state.is_read.is_none()));
    assert!(states.contains(&position_only(normal, 7)));
}

#[tokio::test]
async fn projects_each_reading_register_into_the_book_state() {
    let folder = ScratchFolder::new("project");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    store
        .write(|writer| {
            writer.set_position(book(1), 7)?;
            writer.raise_furthest(book(1), 9)?;
            writer.set_read(book(1), false)
        })
        .await
        .unwrap();

    assert_eq!(
        book_states(&store).await,
        [BookState {
            book: book(1),
            position_page: Some(7),
            furthest_page: Some(9),
            is_read: Some(false),
        }]
    );
}

#[tokio::test]
async fn keeps_the_furthest_page_when_a_lower_one_is_raised() {
    let folder = ScratchFolder::new("project-lower");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    raise_furthest(&store, book(1), 20).await;

    raise_furthest(&store, book(1), 10).await;

    let furthest: Vec<Option<u64>> = book_states(&store)
        .await
        .into_iter()
        .map(|state| state.furthest_page)
        .collect();
    assert_eq!(furthest, [Some(20)]);
}

#[tokio::test]
async fn projects_a_cleared_position_as_absent() {
    let folder = ScratchFolder::new("project-cleared");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 7).await.unwrap();

    store
        .write(|writer| writer.clear(LatestKey::BookPosition(book(1))))
        .await
        .unwrap();

    let positions: Vec<Option<u64>> = book_states(&store)
        .await
        .into_iter()
        .map(|state| state.position_page)
        .collect();
    assert_eq!(positions, [None]);
}

#[tokio::test]
async fn keeps_no_register_or_sequence_number_from_a_write_that_failed_to_project() {
    let folder = ScratchFolder::new("project-failed");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    refuse_book_state_for(&store, book(1)).await;

    let outcome = store
        .write(|writer| {
            let _ = writer.set_position(book(1), 7);
            writer.set_position(book(2), 3)
        })
        .await;
    set_position(&store, book(3), 5).await.unwrap();

    assert!(matches!(outcome, Err(Error::FailedWriteIgnored)));
    assert_eq!(register_seqs(&store).await, [1]);
}

#[tokio::test]
async fn rebuilds_around_registers_a_newer_version_wrote() {
    let folder = ScratchFolder::new("rebuild-unknown");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 7).await.unwrap();
    store
        .database()
        .write(|transaction| {
            Ok(transaction.execute(
                "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, value)
                 VALUES (?1, 'book', zeroblob(16), 'rating', 'lww', 1, zeroblob(16), 1, x'05'),
                        (?1, 'category', zeroblob(16), 'name', 'lww', 1, zeroblob(16), 2, x'f6')",
                [ProfileId::default_profile().as_bytes()],
            )?)
        })
        .await
        .unwrap();
    let written = book_states(&store).await;

    store.rebuild_projections().await.unwrap();

    assert_eq!(book_states(&store).await, written);
}

#[tokio::test]
async fn rebuilds_around_registers_holding_what_their_field_cannot() {
    let folder = ScratchFolder::new("rebuild-corrupt");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 7).await.unwrap();
    store
        .database()
        .write(|transaction| {
            let mut insert = transaction.prepare(
                "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, rank, value)
                 VALUES (?7, 'book', ?1, ?2, ?3, 1, zeroblob(16), ?4, ?5, ?6)",
            )?;
            insert.execute(rusqlite::params![
                book(2).as_bytes(),
                "pos",
                "lww",
                2,
                None::<u32>,
                Value::Bool(true).to_cbor(),
                ProfileId::default_profile().as_bytes()
            ])?;
            insert.execute(rusqlite::params![
                book(3).as_bytes(),
                "read",
                "lww",
                3,
                None::<u32>,
                [0xff_u8],
                ProfileId::default_profile().as_bytes()
            ])?;
            insert.execute(rusqlite::params![
                [0_u8; 16],
                "max",
                "max",
                4,
                Some(1),
                Value::Unsigned(1).to_cbor(),
                ProfileId::default_profile().as_bytes()
            ])?;
            insert.execute(rusqlite::params![
                book(4).as_bytes(),
                "pos",
                "lww",
                5,
                None::<u32>,
                Value::Unsigned(1 << 32).to_cbor(),
                ProfileId::default_profile().as_bytes()
            ])?;
            Ok(())
        })
        .await
        .unwrap();
    let written = book_states(&store).await;

    let rebuilt = store.rebuild_projections().await;

    assert!(rebuilt.is_ok(), "{rebuilt:?}");
    assert_eq!(book_states(&store).await, written);
}

#[tokio::test]
async fn announces_every_key_the_rebuild_projected() {
    let folder = ScratchFolder::new("rebuild-announce");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 7).await.unwrap();
    raise_furthest(&store, book(2), 9).await;
    let mut changes = store.subscribe();

    store.rebuild_projections().await.unwrap();

    assert_eq!(
        changes.try_recv(),
        Ok(Changed::Registers {
            keys: BTreeSet::from([
                Key::from(LatestKey::BookPosition(book(1))),
                Key::from(MaximumKey::BookFurthest(book(2))),
            ]),
            recounted: true,
        })
    );
}

#[derive(Clone, Debug)]
enum ReadingWrite {
    Position { book: u32, page: Option<u32> },
    Furthest { book: u32, page: u32 },
    Read { book: u32, is_read: Option<bool> },
}

fn any_reading_write() -> impl Strategy<Value = ReadingWrite> {
    prop_oneof![
        (0..3_u32, option::of(0..40_u32))
            .prop_map(|(book, page)| ReadingWrite::Position { book, page }),
        (0..3_u32, 0..40_u32).prop_map(|(book, page)| ReadingWrite::Furthest { book, page }),
        (0..3_u32, option::of(any::<bool>()))
            .prop_map(|(book, is_read)| ReadingWrite::Read { book, is_read }),
    ]
}

async fn apply(store: &Store, write: ReadingWrite) {
    store
        .write(move |writer| match write {
            ReadingWrite::Position {
                book: number,
                page: Some(page),
            } => writer.set_position(book(number), page),
            ReadingWrite::Position {
                book: number,
                page: None,
            } => writer.clear(LatestKey::BookPosition(book(number))),
            ReadingWrite::Furthest { book: number, page } => {
                writer.raise_furthest(book(number), page)
            }
            ReadingWrite::Read {
                book: number,
                is_read: Some(flag),
            } => writer.set_read(book(number), flag),
            ReadingWrite::Read {
                book: number,
                is_read: None,
            } => writer.clear(LatestKey::BookRead(book(number))),
        })
        .await
        .unwrap();
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn rebuilding_from_the_registers_gives_what_applying_the_writes_one_by_one_gave(
        writes in vec(any_reading_write(), 1..12)
    ) {
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let (written, rebuilt) = runtime.block_on(async {
            let folder = ScratchFolder::new("rebuild");
            let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
            for write in writes {
                apply(&store, write).await;
            }
            let written = book_states(&store).await;
            forget_book_states(&store).await;

            store.rebuild_projections().await.unwrap();

            (written, book_states(&store).await)
        });

        prop_assert_eq!(rebuilt, written);
    }
}

async fn forget_book_states(store: &Store) {
    store
        .database()
        .write(|transaction| Ok(transaction.execute("DELETE FROM book_state", [])?))
        .await
        .unwrap();
}

fn read_only(book: BookId) -> BookState {
    BookState {
        book,
        position_page: None,
        furthest_page: None,
        is_read: Some(true),
    }
}

fn position_only(book: BookId, page: u64) -> BookState {
    BookState {
        book,
        position_page: Some(page),
        furthest_page: None,
        is_read: None,
    }
}

async fn insert_register(
    store: &Store,
    profile: ProfileId,
    book: BookId,
    field: &'static str,
    value: Value,
) {
    store
        .database()
        .write(move |transaction| {
            Ok(transaction.execute(
                "INSERT INTO sync_register (profile, entity, id, field, class, hlc, node, seq, value)
                 VALUES (?1, 'book', ?2, ?3, 'lww', ?4, zeroblob(16), 1, ?5)",
                rusqlite::params![
                    profile.as_bytes(),
                    book.as_bytes(),
                    field,
                    1,
                    value.to_cbor()
                ],
            )?)
        })
        .await
        .unwrap();
}

async fn book_states(store: &Store) -> Vec<BookState> {
    store
        .database()
        .read(|connection| {
            let mut statement = connection.prepare(
                "SELECT book_id, position_page, furthest_page, is_read
                 FROM book_state ORDER BY book_id",
            )?;
            let rows = statement.query_map([], |row| {
                Ok(BookState {
                    book: BookId::try_from(row.get_ref(0)?.as_blob()?).unwrap(),
                    position_page: row.get(1)?,
                    furthest_page: row.get(2)?,
                    is_read: row.get(3)?,
                })
            })?;
            Ok(rows.collect::<Result<_, _>>()?)
        })
        .await
        .unwrap()
}

async fn refuse_book_state_for(store: &Store, book: BookId) {
    store
        .database()
        .write(move |transaction| {
            transaction.execute_batch(
                "CREATE TABLE refused_book (id BLOB NOT NULL);
                 CREATE TRIGGER refuse_book BEFORE INSERT ON book_state
                 WHEN new.book_id IN (SELECT id FROM refused_book)
                 BEGIN SELECT RAISE(ABORT, 'refused'); END;",
            )?;
            transaction.execute(
                "INSERT INTO refused_book (id) VALUES (?1)",
                [book.as_bytes()],
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

async fn register_seqs(store: &Store) -> Vec<u64> {
    store
        .database()
        .read(|connection| {
            let mut statement = connection.prepare("SELECT seq FROM sync_register ORDER BY seq")?;
            let seqs = statement.query_map([], |row| row.get(0))?;
            Ok(seqs.collect::<Result<_, _>>()?)
        })
        .await
        .unwrap()
}
