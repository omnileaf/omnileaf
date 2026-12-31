#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod support;

use omnileaf_db::{
    Database,
    rusqlite::Connection,
    saved_panels::{SavedPanel, SavedPanels, note_saved_panel, saved_panels},
};
use support::{ScratchFolder, library_config};

fn opened(name: &str) -> (Database, ScratchFolder) {
    let folder = ScratchFolder::new(name);
    let database = Database::open(&library_config(&folder)).unwrap();
    (database, folder)
}

fn panel(place: &str, name: &str, size_bytes: u64) -> SavedPanel {
    SavedPanel {
        place: place.to_owned(),
        name: name.to_owned(),
        size_bytes,
    }
}

async fn after_noting(database: &Database, panels: Vec<SavedPanel>) -> SavedPanels {
    database
        .write(move |transaction| {
            panels
                .iter()
                .try_for_each(|panel| note_saved_panel(transaction, panel))
        })
        .await
        .unwrap();
    database.read(saved_panels).await.unwrap()
}

#[tokio::test]
async fn holds_a_panel_only_by_its_name_and_its_size() {
    let (database, _folder) = opened("saved-panels-held");
    let saved = vec![panel("folder/a.png", "a.png", 5)];

    let record = after_noting(&database, saved).await;

    assert!(record.hold("a.png", 5));
    assert!(!record.hold("a.png", 6));
    assert!(!record.hold("b.png", 5));
}

#[tokio::test]
async fn holds_panels_of_one_name_saved_in_two_places() {
    let (database, _folder) = opened("saved-panels-two-places");
    let saved = vec![
        panel("one/a.png", "a.png", 5),
        panel("other/a.png", "a.png", 6),
    ];

    let record = after_noting(&database, saved).await;

    assert!(record.hold("a.png", 5) && record.hold("a.png", 6));
}

#[tokio::test]
async fn holds_only_the_last_panel_saved_in_a_place() {
    let (database, _folder) = opened("saved-panels-replaced");
    let saved = vec![
        panel("folder/a.png", "a.png", 5),
        panel("folder/a.png", "a.png", 6),
    ];

    let record = after_noting(&database, saved).await;

    assert!(!record.hold("a.png", 5));
    assert!(record.hold("a.png", 6));
}

#[tokio::test]
async fn does_not_keep_where_a_panel_is() {
    let (database, folder) = opened("saved-panels-place");
    after_noting(&database, vec![panel("private/a.png", "a.png", 5)]).await;

    let place: Vec<u8> = Connection::open(library_config(&folder).path)
        .unwrap()
        .query_row("SELECT place FROM saved_panel", [], |row| row.get(0))
        .unwrap();

    assert_eq!(place.len(), 32);
}
