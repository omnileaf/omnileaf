#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests take only the store's clock and book ids, never its reading helpers"
)]
mod store_support;
mod support;

use omnileaf_db::store::{Changed, Key, Store};
use omnileaf_sync_proto::{BookId, BookmarkId, ProfileId};
use store_support::{FakeClock, NOW_UNIX_MS, book, open_store};
use support::ScratchFolder;

const ANOTHER_PROFILE: &str = "0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d";

fn another_profile() -> ProfileId {
    ANOTHER_PROFILE.parse().unwrap()
}

async fn set_bookmark(store: &Store, book: BookId, page: u32, is_bookmarked: bool) {
    store
        .write(move |writer| writer.set_bookmark(book, page, is_bookmarked))
        .await
        .unwrap();
}

async fn bookmarks(store: &Store) -> Vec<(BookId, u32)> {
    store
        .database()
        .read(|connection| {
            let mut statement = connection
                .prepare("SELECT book_id, page FROM book_bookmark ORDER BY book_id, page")?;
            let rows = statement
                .query_map([], |row| {
                    let book: Vec<u8> = row.get(0)?;
                    Ok((BookId::try_from(book.as_slice()).unwrap(), row.get(1)?))
                })?
                .collect::<Result<_, _>>()?;
            Ok(rows)
        })
        .await
        .unwrap()
}

fn sorted(mut bookmarks: Vec<(BookId, u32)>) -> Vec<(BookId, u32)> {
    bookmarks.sort();
    bookmarks
}

#[tokio::test]
async fn keeps_the_pages_of_a_book_that_are_bookmarked_and_not_a_page_that_was_removed() {
    let folder = ScratchFolder::new("bookmarks-kept");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    set_bookmark(&store, book(1), 3, true).await;
    set_bookmark(&store, book(1), 5, true).await;
    set_bookmark(&store, book(2), 3, true).await;
    set_bookmark(&store, book(1), 3, false).await;

    assert_eq!(
        bookmarks(&store).await,
        sorted(vec![(book(1), 5), (book(2), 3)])
    );
}

#[tokio::test]
async fn bookmarks_a_page_again_once_it_was_removed() {
    let folder = ScratchFolder::new("bookmarks-again");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    set_bookmark(&store, book(1), 3, false).await;

    set_bookmark(&store, book(1), 3, true).await;

    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
}

#[tokio::test]
async fn bookmarks_a_page_once_however_often_it_is_bookmarked() {
    let folder = ScratchFolder::new("bookmarks-twice");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    set_bookmark(&store, book(1), 3, true).await;
    set_bookmark(&store, book(1), 3, true).await;

    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
}

#[tokio::test]
async fn removes_a_bookmark_that_was_never_set_without_a_trace() {
    let folder = ScratchFolder::new("bookmarks-never");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    set_bookmark(&store, book(1), 3, false).await;

    assert_eq!(bookmarks(&store).await, []);
}

#[tokio::test]
async fn shows_each_profile_its_own_bookmarks() {
    let folder = ScratchFolder::new("bookmarks-profiles");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    store.switch_profile(another_profile()).await.unwrap();
    set_bookmark(&store, book(1), 7, true).await;
    let in_another_profile = bookmarks(&store).await;

    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();

    assert_eq!(in_another_profile, [(book(1), 7)]);
    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
}

#[tokio::test]
async fn builds_the_bookmarks_again_from_the_registers() {
    let folder = ScratchFolder::new("bookmarks-rebuilt");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    set_bookmark(&store, book(1), 5, true).await;
    set_bookmark(&store, book(2), 9, true).await;
    set_bookmark(&store, book(1), 5, false).await;
    store
        .database()
        .write(|transaction| {
            transaction.execute("DELETE FROM book_bookmark", [])?;
            Ok(())
        })
        .await
        .unwrap();

    store.rebuild_projections().await.unwrap();

    assert_eq!(
        bookmarks(&store).await,
        sorted(vec![(book(1), 3), (book(2), 9)])
    );
}

#[tokio::test]
async fn announces_the_registers_a_bookmark_changed() {
    let folder = ScratchFolder::new("bookmarks-announced");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let mut heard = store.subscribe();

    set_bookmark(&store, book(1), 3, true).await;

    let Changed::Registers { keys, recounted } = heard.recv().await.unwrap() else {
        panic!("expected registers");
    };
    let id = BookmarkId::of(book(1), 3);
    assert!(
        keys.iter()
            .all(|key| matches!(key, Key::Bookmark(bookmark) if bookmark.id() == id))
    );
    assert_eq!((keys.len(), recounted), (4, false));
}

#[tokio::test]
async fn records_a_bookmark_by_the_id_of_its_book_and_page_in_registers_of_its_own() {
    let folder = ScratchFolder::new("bookmarks-registers");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    set_bookmark(&store, book(1), 3, true).await;

    let id = BookmarkId::of(book(1), 3);
    let fields = store
        .database()
        .read(move |connection| {
            let mut statement = connection
                .prepare("SELECT entity, field FROM sync_register WHERE id = ?1 ORDER BY field")?;
            let rows = statement
                .query_map([id.as_bytes()], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
        .unwrap();
    assert_eq!(
        fields,
        ["book_hi", "book_lo", "deleted", "page"]
            .map(|field| ("bookmark".to_owned(), field.to_owned()))
    );
}

#[tokio::test]
async fn saves_a_note_on_its_book_and_page_without_changing_an_ordinary_add() {
    let folder = ScratchFolder::new("bookmark-note-reopen");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(2), 3, true).await;
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "  Example 🌱  "))
        .await
        .unwrap();
    set_bookmark(&store, book(1), 3, true).await;
    store.rebuild_projections().await.unwrap();
    drop(store);

    let reopened = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    assert_eq!(
        bookmarks(&reopened).await,
        sorted(vec![(book(1), 3), (book(2), 3)])
    );
    assert_eq!(
        notes(&reopened, book(1)).await,
        [(3, "Example 🌱".to_owned())]
    );
    assert!(notes(&reopened, book(2)).await.is_empty());
}

async fn notes(store: &Store, book: BookId) -> Vec<(u32, String)> {
    store
        .database()
        .read(move |connection| {
            omnileaf_db::store::bookmark_notes(connection, book).map(|notes| {
                notes
                    .into_iter()
                    .map(|(page, note)| (page, note.as_str().to_owned()))
                    .collect()
            })
        })
        .await
        .unwrap()
}

#[tokio::test]
async fn edits_and_clears_a_note_without_writing_bookmark_registers() {
    let folder = ScratchFolder::new("bookmark-note-edited");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    let mut changes = store.subscribe();
    let boundary = "🌱".repeat(500);
    let entered = format!(" {boundary} ");

    store
        .write(move |writer| writer.set_bookmark_note(book(1), 3, &entered))
        .await
        .unwrap();
    assert_eq!(notes(&store, book(1)).await, [(3, boundary)]);
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "Edited"))
        .await
        .unwrap();
    assert_eq!(notes(&store, book(1)).await, [(3, "Edited".to_owned())]);
    store
        .write(|writer| {
            writer.set_bookmark_note(book(1), 3, " \n\t ")?;
            writer.set_bookmark_note(book(1), 4, "")
        })
        .await
        .unwrap();

    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
    assert!(notes(&store, book(1)).await.is_empty());
    assert!(matches!(
        changes.try_recv(),
        Err(tokio::sync::broadcast::error::TryRecvError::Empty)
    ));
}

#[tokio::test]
async fn rejects_nul_and_oversize_notes_without_altering_existing_bookmarks_or_adding_one() {
    let folder = ScratchFolder::new("bookmark-note-invalid");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "Kept"))
        .await
        .unwrap();

    let oversize = store
        .write(|writer| writer.set_bookmark_note(book(1), 3, &"🌱".repeat(501)))
        .await;
    let nul = store
        .write(|writer| writer.set_bookmark_note(book(1), 4, "a\0b"))
        .await;

    assert!(matches!(
        oversize,
        Err(omnileaf_db::Error::BookmarkNoteTooLong)
    ));
    assert!(matches!(
        nul,
        Err(omnileaf_db::Error::BookmarkNoteContainsNul)
    ));
    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
    assert_eq!(notes(&store, book(1)).await, [(3, "Kept".to_owned())]);
}

#[tokio::test]
async fn rolls_back_the_bookmark_if_storing_its_note_fails_even_if_the_caller_ignores_it() {
    let folder = ScratchFolder::new("bookmark-note-rollback");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    store
        .database()
        .write(|transaction| {
            transaction.execute_batch(
                "CREATE TRIGGER refuse_note BEFORE INSERT ON book_bookmark_note
                 BEGIN SELECT RAISE(ABORT, 'refused'); END;",
            )?;
            Ok(())
        })
        .await
        .unwrap();

    let failed = store
        .write(|writer| {
            assert!(writer.set_bookmark_note(book(1), 3, "Example").is_err());
            Ok(())
        })
        .await;

    assert!(matches!(
        failed,
        Err(omnileaf_db::Error::FailedWriteIgnored)
    ));
    assert!(bookmarks(&store).await.is_empty());
    store.rebuild_projections().await.unwrap();
    assert!(bookmarks(&store).await.is_empty());
}

#[tokio::test]
async fn ordinary_removal_discards_the_note_and_other_profiles_keep_their_own() {
    let folder = ScratchFolder::new("bookmark-note-profiles");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "Default"))
        .await
        .unwrap();
    store.switch_profile(another_profile()).await.unwrap();
    assert!(notes(&store, book(1)).await.is_empty());
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "Other"))
        .await
        .unwrap();

    set_bookmark(&store, book(1), 3, false).await;
    set_bookmark(&store, book(1), 3, true).await;
    assert!(notes(&store, book(1)).await.is_empty());
    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();

    assert_eq!(notes(&store, book(1)).await, [(3, "Default".to_owned())]);
}

#[tokio::test]
async fn restores_a_removed_note_only_in_its_own_profile() {
    let folder = ScratchFolder::new("bookmark-note-undo-profile");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    store
        .write(|writer| writer.set_bookmark_note(book(1), 3, "Example"))
        .await
        .unwrap();
    let (removed, undo) = store
        .write(|writer| {
            writer.remove_bookmarks_undoable([(book(1), 8), (book(1), 3), (book(1), 3)])
        })
        .await
        .unwrap();
    assert_eq!(removed, [(book(1), 3)]);
    assert!(notes(&store, book(1)).await.is_empty());
    assert!(bookmarks(&store).await.is_empty());

    store.switch_profile(another_profile()).await.unwrap();
    let elsewhere = undo.clone();
    let refused = store
        .write(move |writer| writer.restore(&elsewhere))
        .await
        .unwrap();
    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();
    let restored = store
        .write(move |writer| writer.restore(&undo))
        .await
        .unwrap();

    assert_eq!(refused, omnileaf_db::store::RestoredChange::Unavailable);
    assert_eq!(restored, omnileaf_db::store::RestoredChange::Restored);
    assert_eq!(notes(&store, book(1)).await, [(3, "Example".to_owned())]);
}

#[tokio::test]
async fn refuses_to_add_a_note_past_the_backup_page_limit() {
    let folder = ScratchFolder::new("portable-note-page-limit");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));

    let out_of_range = store
        .write(|writer| writer.set_bookmark_note(book(1), 1_000_000, "Example"))
        .await;

    assert!(matches!(
        out_of_range,
        Err(omnileaf_db::Error::BookmarkNotePageOutOfRange)
    ));
    assert!(bookmarks(&store).await.is_empty());
    store
        .write(|writer| writer.set_bookmark_note(book(1), 999_999, "Last"))
        .await
        .unwrap();
    store
        .write(|writer| writer.set_bookmark_note(book(1), 1_000_000, " "))
        .await
        .unwrap();
    assert_eq!(bookmarks(&store).await, [(book(1), 999_999)]);
}

#[tokio::test]
async fn undoes_only_new_bookmarks_whose_revision_and_absence_of_a_note_still_match() {
    let folder = ScratchFolder::new("bookmark-addition-undo");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 7, true).await;

    let (added, undo) = store
        .write(|writer| {
            writer.add_bookmarks_undoable([
                (book(1), 7),
                (book(1), 8),
                (book(1), 9),
                (book(1), 10),
                (book(1), 10),
            ])
        })
        .await
        .unwrap();
    assert_eq!(added, [(book(1), 8), (book(1), 9), (book(1), 10)]);
    store
        .write(|writer| writer.set_bookmark_note(book(1), 8, "New note"))
        .await
        .unwrap();
    set_bookmark(&store, book(1), 9, false).await;
    set_bookmark(&store, book(1), 9, true).await;
    store.switch_profile(another_profile()).await.unwrap();
    set_bookmark(&store, book(1), 10, true).await;
    let different_profile = undo.clone();

    assert_eq!(
        store
            .write(move |writer| writer.restore(&different_profile))
            .await
            .unwrap(),
        omnileaf_db::store::RestoredChange::Unavailable
    );
    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();
    assert_eq!(
        store
            .write(move |writer| writer.restore(&undo))
            .await
            .unwrap(),
        omnileaf_db::store::RestoredChange::Restored
    );

    assert_eq!(
        bookmarks(&store).await,
        [(book(1), 7), (book(1), 8), (book(1), 9)]
    );
    assert_eq!(notes(&store, book(1)).await, [(8, "New note".to_owned())]);
    let (added, undo) = store
        .write(|writer| writer.add_bookmarks_undoable([(book(1), 7)]))
        .await
        .unwrap();
    assert!(added.is_empty());
    assert!(undo.is_empty());

    let (_, undo) = store
        .write(|writer| writer.add_bookmarks_undoable([(book(1), 11)]))
        .await
        .unwrap();
    set_bookmark(&store, book(1), 11, true).await;
    assert_eq!(
        store
            .write(move |writer| writer.restore(&undo))
            .await
            .unwrap(),
        omnileaf_db::store::RestoredChange::Unavailable
    );
    assert!(bookmarks(&store).await.contains(&(book(1), 11)));
}

async fn carry(store: &Store, from: BookId, to: BookId) {
    store
        .write(move |writer| writer.carry_reading_state(from, to))
        .await
        .unwrap();
}

async fn set_note(store: &Store, book: BookId, page: u32, note: &'static str) {
    store
        .write(move |writer| writer.set_bookmark_note(book, page, note))
        .await
        .unwrap();
}

#[tokio::test]
async fn carries_bookmarks_and_their_notes_onto_another_book() {
    let folder = ScratchFolder::new("bookmarks-carried");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    set_note(&store, book(1), 5, "A sample note").await;
    set_bookmark(&store, book(1), 7, true).await;
    set_bookmark(&store, book(1), 7, false).await;

    carry(&store, book(1), book(2)).await;

    assert_eq!(
        bookmarks(&store).await,
        sorted(vec![(book(1), 3), (book(1), 5), (book(2), 3), (book(2), 5)])
    );
    let kept = [(5, "A sample note".to_owned())];
    assert_eq!(notes(&store, book(2)).await, kept);
    assert_eq!(notes(&store, book(1)).await, kept);
}

#[tokio::test]
async fn leaves_the_bookmarks_of_a_book_that_has_its_own() {
    let folder = ScratchFolder::new("bookmarks-of-its-own");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_note(&store, book(1), 3, "A sample note").await;
    set_bookmark(&store, book(2), 8, true).await;

    carry(&store, book(1), book(2)).await;

    assert_eq!(
        bookmarks(&store).await,
        sorted(vec![(book(1), 3), (book(2), 8)])
    );
    assert!(notes(&store, book(2)).await.is_empty());
}

#[tokio::test]
async fn carries_no_bookmark_onto_a_book_already_being_read() {
    let folder = ScratchFolder::new("bookmarks-of-a-book-in-reading");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_bookmark(&store, book(1), 3, true).await;
    store
        .write(|writer| writer.set_position(book(2), 4))
        .await
        .unwrap();

    carry(&store, book(1), book(2)).await;

    assert_eq!(bookmarks(&store).await, [(book(1), 3)]);
}

#[tokio::test]
async fn puts_back_no_bookmark_the_reader_deleted_on_the_book_it_was_carried_to() {
    let folder = ScratchFolder::new("bookmarks-deleted-after-carrying");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    set_note(&store, book(1), 3, "A sample note").await;
    carry(&store, book(1), book(2)).await;
    set_bookmark(&store, book(2), 3, false).await;
    set_bookmark(&store, book(1), 5, true).await;

    carry(&store, book(1), book(2)).await;

    assert_eq!(
        bookmarks(&store).await,
        sorted(vec![(book(1), 3), (book(1), 5), (book(2), 5)])
    );
    assert!(notes(&store, book(2)).await.is_empty());
}
