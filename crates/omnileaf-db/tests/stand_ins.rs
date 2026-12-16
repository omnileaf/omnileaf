#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop it"
)]

#[expect(
    dead_code,
    reason = "these tests take only the store's clock and open helper, never its reading helpers"
)]
mod store_support;
mod support;

use omnileaf_db::{
    catalog::{StandInKind, number_library_stand_ins, stand_ins},
    store::Store,
};
use store_support::{FakeClock, NOW_UNIX_MS, open_store};
use support::ScratchFolder;

async fn categories_kept(store: &Store) -> usize {
    store
        .database()
        .read(|connection| {
            Ok(stand_ins(connection)?
                .into_iter()
                .filter(|stand_in| stand_in.kind == StandInKind::Category)
                .count())
        })
        .await
        .unwrap()
}

#[tokio::test]
async fn forgets_a_category_once_it_is_deleted() {
    let folder = ScratchFolder::new("stand-ins-category");
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let category = store
        .write(|writer| writer.create_category("Sample Category"))
        .await
        .unwrap();
    store
        .database()
        .write(|transaction| number_library_stand_ins(transaction, &[StandInKind::Category]))
        .await
        .unwrap();
    assert_eq!(categories_kept(&store).await, 1);

    store
        .write(move |writer| writer.delete_category(category))
        .await
        .unwrap();

    assert_eq!(categories_kept(&store).await, 0);
}
