#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod store_support;
mod support;

use std::collections::BTreeSet;

use omnileaf_db::store::{
    Changed, Key, LatestKey, MaximumKey, ReadingState, RestoredChange, Store, Writer, reading_state,
};
use omnileaf_sync_proto::BookId;
use store_support::{FakeClock, NOW_UNIX_MS, book, open_store, raise_furthest, set_position};
use support::ScratchFolder;
use tokio::sync::broadcast::error::TryRecvError;

#[tokio::test]
async fn undoes_mixed_read_marks_and_keeps_progress_made_since() {
    let folder = ScratchFolder::new("undo-mixed-reading-marks");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let partial = book(1);
    let unread = book(2);
    let read = book(3);
    set_position(&store, partial, 7).await.unwrap();
    store
        .write(move |writer| {
            writer.set_read(unread, false)?;
            writer.set_read(read, true)
        })
        .await
        .unwrap();

    let change = store
        .write(move |writer| writer.mark_books_undoable(&[partial, unread, read], true))
        .await
        .unwrap();
    set_position(&store, partial, 9).await.unwrap();
    assert_eq!(
        store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap(),
        RestoredChange::Restored
    );

    assert_eq!(
        state_of(&store, partial).await,
        Some(ReadingState {
            position_page: Some(9),
            ..ReadingState::default()
        })
    );
    assert_eq!(state_of(&store, unread).await.unwrap().is_read, Some(false));
    assert_eq!(state_of(&store, read).await.unwrap().is_read, Some(true));
}

#[tokio::test]
async fn refuses_to_undo_over_an_intervening_read_mark() {
    let folder = ScratchFolder::new("undo-intervening-reading-mark");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let first = book(1);
    let second = book(2);
    let change = store
        .write(move |writer| writer.mark_books_undoable(&[first, second], true))
        .await
        .unwrap();
    store
        .write(move |writer| {
            writer.set_read(second, false)?;
            writer.set_read(second, true)
        })
        .await
        .unwrap();

    assert_eq!(
        store
            .write(move |writer| writer.restore(&change))
            .await
            .unwrap(),
        RestoredChange::Unavailable
    );

    assert_eq!(state_of(&store, first).await.unwrap().is_read, Some(true));
    assert_eq!(state_of(&store, second).await.unwrap().is_read, Some(true));
}

const LEFT_BEHIND: ReadingState = ReadingState {
    position_page: None,
    furthest_page: Some(9),
    is_read: Some(false),
};

#[tokio::test]
async fn takes_a_book_off_its_page_when_it_is_marked_unread_and_puts_it_back_on_undo() {
    let folder = ScratchFolder::new("unread-takes-off-the-page");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let started = book(1);
    let finished = book(2);
    read_partly(&store, started).await;
    read_partly(&store, finished).await;
    store
        .write(move |writer| writer.set_read(finished, true))
        .await
        .unwrap();
    let before = (
        state_of(&store, started).await,
        state_of(&store, finished).await,
    );

    let change = store
        .write(move |writer| writer.mark_books_undoable(&[started, finished], false))
        .await
        .unwrap();
    let marked = (
        state_of(&store, started).await,
        state_of(&store, finished).await,
    );
    let undone = store
        .write(move |writer| writer.restore(&change))
        .await
        .unwrap();

    assert_eq!(marked, (Some(LEFT_BEHIND), Some(LEFT_BEHIND)));
    assert_eq!(undone, RestoredChange::Restored);
    assert_eq!(
        (
            state_of(&store, started).await,
            state_of(&store, finished).await
        ),
        before
    );
}

#[tokio::test]
async fn refuses_to_undo_a_mark_unread_once_the_book_is_read_again() {
    let folder = ScratchFolder::new("undo-unread-after-reading");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let started = book(1);
    read_partly(&store, started).await;
    let change = store
        .write(move |writer| writer.mark_books_undoable(&[started], false))
        .await
        .unwrap();
    set_position(&store, started, 2).await.unwrap();

    let undone = store
        .write(move |writer| writer.restore(&change))
        .await
        .unwrap();

    assert_eq!(undone, RestoredChange::Unavailable);
    assert_eq!(
        state_of(&store, started).await,
        Some(ReadingState {
            position_page: Some(2),
            ..LEFT_BEHIND
        })
    );
}

#[tokio::test]
async fn leaves_nothing_to_undo_when_an_unread_book_is_marked_unread_again() {
    let folder = ScratchFolder::new("unread-again");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let started = book(1);
    read_partly(&store, started).await;
    let mark = move |writer: &mut Writer<'_>| writer.mark_books_undoable(&[started], false);
    let first = store.write(mark).await.unwrap();

    let again = store.write(mark).await.unwrap();

    assert_eq!((first.is_empty(), again.is_empty()), (false, true));
}

#[tokio::test]
async fn marks_a_book_never_opened_unread_without_a_change_to_undo() {
    let folder = ScratchFolder::new("unread-never-opened");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let (started, never_opened) = (book(1), book(2));
    read_partly(&store, started).await;

    let alone = store
        .write(move |writer| writer.mark_books_undoable(&[never_opened], false))
        .await
        .unwrap();
    let with_another = store
        .write(move |writer| writer.mark_books_undoable(&[never_opened, started], false))
        .await
        .unwrap();
    let undone = store
        .write(move |writer| writer.restore(&with_another))
        .await
        .unwrap();

    assert!(alone.is_empty(), "nothing was read to undo");
    assert_eq!(undone, RestoredChange::Restored);
    assert_eq!(state_of(&store, started).await, Some(PARTLY_READ));
    assert_eq!(
        state_of(&store, never_opened).await.unwrap().is_read,
        Some(false)
    );
}

#[tokio::test]
async fn reads_no_state_for_a_book_nothing_was_read_in() {
    let folder = ScratchFolder::new("state-unread");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    let state = state_of(&store, book(1)).await;

    assert_eq!(state, None);
}

#[tokio::test]
async fn reads_back_the_state_written_for_a_book() {
    let folder = ScratchFolder::new("state-written");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    read_partly(&store, book(1)).await;

    let state = state_of(&store, book(1)).await;

    assert_eq!(state, Some(PARTLY_READ));
}

#[tokio::test]
async fn reads_no_state_for_a_book_whose_registers_were_all_cleared() {
    let folder = ScratchFolder::new("state-cleared");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_position(&store, book(1), 4).await.unwrap();

    store
        .write(|writer| writer.clear(LatestKey::BookPosition(book(1))))
        .await
        .unwrap();

    assert_eq!(state_of(&store, book(1)).await, None);
}

#[tokio::test]
async fn carries_a_book_s_state_onto_another_book_through_synced_writes() {
    let folder = ScratchFolder::new("state-carried");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    read_partly(&store, book(1)).await;
    let mut changes = store.subscribe();

    store
        .write(|writer| writer.carry_reading_state(book(1), book(2)))
        .await
        .unwrap();

    assert_eq!(state_of(&store, book(2)).await, Some(PARTLY_READ));
    assert_eq!(state_of(&store, book(1)).await, Some(PARTLY_READ));
    assert_eq!(
        changes.try_recv(),
        Ok(Changed::Registers {
            keys: BTreeSet::from([
                Key::from(LatestKey::BookPosition(book(2))),
                LatestKey::BookRead(book(2)).into(),
                MaximumKey::BookFurthest(book(2)).into(),
            ]),
            recounted: false,
        })
    );
}

#[tokio::test]
async fn carries_only_the_registers_the_book_has() {
    let folder = ScratchFolder::new("state-carried-position");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    raise_furthest(&store, book(1), 4).await;

    store
        .write(|writer| writer.carry_reading_state(book(1), book(2)))
        .await
        .unwrap();

    assert_eq!(
        state_of(&store, book(2)).await,
        Some(ReadingState {
            furthest_page: Some(4),
            ..ReadingState::default()
        })
    );
}

#[tokio::test]
async fn leaves_a_book_with_state_of_its_own_as_it_is() {
    let folder = ScratchFolder::new("state-kept");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    read_partly(&store, book(1)).await;
    set_position(&store, book(2), 30).await.unwrap();
    let mut changes = store.subscribe();

    store
        .write(|writer| writer.carry_reading_state(book(1), book(2)))
        .await
        .unwrap();

    assert_eq!(
        state_of(&store, book(2)).await,
        Some(ReadingState {
            position_page: Some(30),
            ..ReadingState::default()
        })
    );
    assert_eq!(changes.try_recv(), Err(TryRecvError::Empty));
}

#[tokio::test]
async fn carries_nothing_from_a_book_nothing_was_read_in() {
    let folder = ScratchFolder::new("state-nothing-to-carry");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    store
        .write(|writer| writer.carry_reading_state(book(1), book(2)))
        .await
        .unwrap();

    assert_eq!(state_of(&store, book(2)).await, None);
}

const PARTLY_READ: ReadingState = ReadingState {
    position_page: Some(7),
    furthest_page: Some(9),
    is_read: Some(false),
};

async fn read_partly(store: &Store, book: BookId) {
    store
        .write(move |writer| {
            writer.set_position(book, 7)?;
            writer.raise_furthest(book, 9)?;
            writer.set_read(book, false)
        })
        .await
        .unwrap();
}

async fn state_of(store: &Store, book: BookId) -> Option<ReadingState> {
    store
        .database()
        .read(move |connection| reading_state(connection, book))
        .await
        .unwrap()
}
