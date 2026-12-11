#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod library_seed;
#[expect(
    dead_code,
    reason = "these tests take only the store's clock, never its reading helpers"
)]
mod store_support;
mod support;

use library_seed::{SeriesSeed, seed_library};
use omnileaf_db::{
    catalog::{PersonRole, series_people},
    store::{EditedPerson, SeriesEditKey, SeriesEdits, Store},
};
use omnileaf_sync_proto::{ProfileId, SeriesId, Value};
use store_support::{FakeClock, NOW_UNIX_MS, open_store};
use support::ScratchFolder;

const BOOK_TITLES: &[&str] = &["Volume 01"];
const STORED_PEOPLE: &str = "SELECT value FROM sync_register
    WHERE profile = ?1 AND entity = 'series' AND id = ?2 AND field = 'meta.people'";
const STORED_STAMP: &str = "SELECT hlc, value FROM sync_register
    WHERE profile = ?1 AND entity = 'series' AND id = ?2 AND field = 'meta.people'";
const REPLACE_STORED_PEOPLE: &str = "UPDATE sync_register SET value = ?3
    WHERE profile = ?1 AND entity = 'series' AND id = ?2 AND field = 'meta.people'";

async fn library(name: &str) -> (Store, ScratchFolder) {
    let folder = ScratchFolder::new(name);
    let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    seed_library(
        store.database(),
        &[SeriesSeed {
            book_titles: BOOK_TITLES,
            ..SeriesSeed::named("Sample Series 01")
        }],
    )
    .await;
    (store, folder)
}

fn series() -> SeriesId {
    SeriesId::local("Sample Series 01").unwrap()
}

fn person(name: &str, roles: &[PersonRole]) -> EditedPerson {
    EditedPerson {
        name: name.to_owned(),
        roles: roles.to_vec(),
    }
}

async fn edit_people(store: &Store, people: Option<Vec<EditedPerson>>) {
    store
        .write(move |writer| {
            writer.edit_series(
                series(),
                SeriesEdits {
                    people,
                    ..SeriesEdits::default()
                },
            )
        })
        .await
        .unwrap();
}

async fn stored_people(store: &Store) -> Value {
    let cbor: Vec<u8> = store
        .database()
        .read(|connection| {
            Ok(connection.query_row(
                STORED_PEOPLE,
                (ProfileId::shared().as_bytes(), series().as_bytes()),
                |row| row.get(0),
            )?)
        })
        .await
        .unwrap();
    Value::from_cbor(&cbor).unwrap()
}

async fn arrived_from_a_newer_version(store: &Store, people: &str) {
    let cbor = Value::Text(people.to_owned()).to_cbor();
    store
        .database()
        .write(move |transaction| {
            let replaced = transaction.execute(
                REPLACE_STORED_PEOPLE,
                (ProfileId::shared().as_bytes(), series().as_bytes(), cbor),
            )?;
            assert_eq!(replaced, 1);
            Ok(())
        })
        .await
        .unwrap();
    store.rebuild_projections().await.unwrap();
}

async fn shown(store: &Store) -> Vec<(String, Vec<PersonRole>)> {
    store
        .database()
        .read(|connection| series_people(connection, series()))
        .await
        .unwrap()
        .into_iter()
        .map(|person| (person.name, person.roles))
        .collect()
}

async fn stored_after_changing_a_neighbour(name: &str, unread_line: &str) -> Value {
    let (store, _folder) = library(name).await;
    edit_people(
        &store,
        Some(vec![
            person("Sample Writer", &[PersonRole::Writer]),
            person("Sample Penciller", &[PersonRole::Penciller]),
        ]),
    )
    .await;
    arrived_from_a_newer_version(
        &store,
        &format!("writer\tSample Writer\n{unread_line}\npenciller\tSample Penciller"),
    )
    .await;

    edit_people(
        &store,
        Some(vec![
            person("Sample Writer", &[PersonRole::Writer]),
            person("Sample Penciller", &[PersonRole::Inker]),
        ]),
    )
    .await;

    stored_people(&store).await
}

fn kept_in_place(unread_line: &str) -> Value {
    Value::Text(format!(
        "writer\tSample Writer\n{unread_line}\ninker\tSample Penciller"
    ))
}

#[tokio::test]
async fn keeps_a_line_whose_role_it_does_not_know_in_place_when_another_person_changes() {
    let unread = "translator\tSample Translator";

    let stored = stored_after_changing_a_neighbour("unread-people-unknown-role", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn keeps_a_known_role_written_in_another_case() {
    let unread = "Writer\tSample Translator";

    let stored = stored_after_changing_a_neighbour("unread-people-role-case", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn keeps_a_known_role_written_with_spaces() {
    let unread = " writer \tSample Translator";

    let stored = stored_after_changing_a_neighbour("unread-people-role-spaces", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn keeps_a_line_with_no_role_separator() {
    let unread = "Sample Translator";

    let stored = stored_after_changing_a_neighbour("unread-people-no-separator", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn keeps_a_line_with_a_role_and_no_name() {
    let unread = "translator\t";

    let stored = stored_after_changing_a_neighbour("unread-people-no-name", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn never_shows_a_line_it_cannot_read() {
    let (store, _folder) = library("unread-people-not-shown").await;
    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;

    arrived_from_a_newer_version(
        &store,
        "writer\tSample Writer\ntranslator\tSample Translator\nWriter\tSample Other",
    )
    .await;

    assert_eq!(
        shown(&store).await,
        [("Sample Writer".to_owned(), vec![PersonRole::Writer])]
    );
}

async fn holding(name: &str, register: &str) -> (Store, ScratchFolder) {
    let (store, folder) = library(name).await;
    edit_people(&store, Some(vec![person("Sample Seed", &[])])).await;
    arrived_from_a_newer_version(&store, register).await;
    (store, folder)
}

async fn stored_stamp(store: &Store) -> (u64, Vec<u8>) {
    store
        .database()
        .read(|connection| {
            Ok(connection.query_row(
                STORED_STAMP,
                (ProfileId::shared().as_bytes(), series().as_bytes()),
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?)
        })
        .await
        .unwrap()
}

fn text(lines: &[&str]) -> Value {
    Value::Text(lines.join("\n"))
}

#[tokio::test]
async fn keeps_the_unread_line_of_a_removed_person_at_the_top_when_nothing_preceded_it() {
    let (store, _folder) = holding(
        "unread-people-removed-person-top",
        "translator\tSample Translator\nwriter\tSample Translator\nwriter\tSample Writer",
    )
    .await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&["translator\tSample Translator", "writer\tSample Writer"])
    );
}

#[tokio::test]
async fn moves_an_unread_line_to_the_top_once_the_person_it_followed_is_removed() {
    let (store, _folder) = holding(
        "unread-people-anchor-removed",
        "writer\tSample Writer\npenciller\tSample Penciller\ntranslator\tSample Translator",
    )
    .await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&["translator\tSample Translator", "writer\tSample Writer"])
    );
}

#[tokio::test]
async fn keeps_an_unread_line_after_its_person_when_people_are_reordered() {
    let (store, _folder) = holding(
        "unread-people-reordered",
        "writer\tSample Writer\ntranslator\tSample Translator\npenciller\tSample Penciller",
    )
    .await;

    edit_people(
        &store,
        Some(vec![
            person("Sample Penciller", &[PersonRole::Penciller]),
            person("Sample Writer", &[PersonRole::Writer]),
        ]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&[
            "penciller\tSample Penciller",
            "writer\tSample Writer",
            "translator\tSample Translator",
        ])
    );
}

#[tokio::test]
async fn writes_an_unread_line_held_twice_once() {
    let (store, _folder) = holding(
        "unread-people-duplicate",
        "translator\tSample Translator\nwriter\tSample Writer\ntranslator\tSample Translator",
    )
    .await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Inker])]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&["translator\tSample Translator", "inker\tSample Writer"])
    );
}

#[tokio::test]
async fn drops_unread_lines_over_the_length_and_beyond_the_count_on_save() {
    let longest = format!("translator\t{}", "x".repeat(512 - "translator\t".len()));
    let too_long = format!("{longest}x");
    let numbered: Vec<String> = (1..=40)
        .map(|number| format!("translator\tSample Translator {number:02}"))
        .collect();
    let mut register = vec![too_long.as_str(), longest.as_str(), longest.as_str()];
    register.extend(numbered.iter().map(String::as_str));
    register.push("writer\tSample Writer");
    let (store, _folder) = holding("unread-people-caps", &register.join("\n")).await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Inker])]),
    )
    .await;

    let mut kept = vec![longest.as_str()];
    kept.extend(numbered.iter().take(31).map(String::as_str));
    kept.push("inker\tSample Writer");
    assert_eq!(stored_people(&store).await, text(&kept));
}

#[tokio::test]
async fn keeps_unread_lines_when_every_readable_person_is_removed() {
    let (store, _folder) = holding(
        "unread-people-all-removed",
        "writer\tSample Writer\ntranslator\tSample Translator",
    )
    .await;

    edit_people(&store, Some(Vec::new())).await;

    assert_eq!(
        stored_people(&store).await,
        text(&["translator\tSample Translator"])
    );
}

#[tokio::test]
async fn clears_unread_lines_with_the_rest_when_going_back_to_the_files_people() {
    let (store, _folder) = holding(
        "unread-people-files-value",
        "writer\tSample Writer\ntranslator\tSample Translator",
    )
    .await;

    edit_people(&store, None).await;

    assert_eq!(stored_people(&store).await, Value::Null);
}

#[tokio::test]
async fn writes_no_people_when_only_unread_lines_would_differ() {
    let (store, _folder) = holding(
        "unread-people-unchanged",
        "writer\tSample Writer\ntranslator\tSample Translator\nWriter\tSample Other",
    )
    .await;
    let before = stored_stamp(&store).await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;
    store
        .write(|writer| {
            writer.edit_series_undoable(
                series(),
                SeriesEdits {
                    title: Some("Edited title".to_owned()),
                    ..SeriesEdits::default()
                },
                &[SeriesEditKey::Title(series())],
            )
        })
        .await
        .unwrap();

    assert_eq!(stored_stamp(&store).await, before);
}

#[tokio::test]
async fn keeps_a_known_role_with_an_empty_name() {
    let unread = "writer\t ";

    let stored =
        stored_after_changing_a_neighbour("unread-people-known-role-no-name", unread).await;

    assert_eq!(stored, kept_in_place(unread));
}

#[tokio::test]
async fn drops_a_line_that_is_blank_once_trimmed() {
    let (store, _folder) = holding(
        "unread-people-blank-lines",
        "writer\tSample Writer\n\r\n   \n\t\npenciller\tSample Penciller",
    )
    .await;

    edit_people(
        &store,
        Some(vec![
            person("Sample Writer", &[PersonRole::Writer]),
            person("Sample Penciller", &[PersonRole::Inker]),
        ]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&["writer\tSample Writer", "inker\tSample Penciller"])
    );
}

#[tokio::test]
async fn writes_the_same_unread_lines_on_every_later_save() {
    let (store, _folder) = holding(
        "unread-people-fixed-point",
        "writer\tSample Writer\r\nzzz\tSample Other\nyyy\tSample Translator\nzzz\tSample Other\npenciller\tSample Penciller",
    )
    .await;
    let after_first_save = text(&[
        "writer\tSample Writer",
        "zzz\tSample Other",
        "yyy\tSample Translator",
        "inker\tSample Penciller",
    ]);
    let changed = |role| {
        Some(vec![
            person("Sample Writer", &[PersonRole::Writer]),
            person("Sample Penciller", &[role]),
        ])
    };

    edit_people(&store, changed(PersonRole::Inker)).await;
    assert_eq!(stored_people(&store).await, after_first_save);
    let first_stamp = stored_stamp(&store).await;

    edit_people(&store, changed(PersonRole::Inker)).await;
    assert_eq!(stored_stamp(&store).await, first_stamp);

    edit_people(&store, changed(PersonRole::Colourist)).await;
    assert_eq!(
        stored_people(&store).await,
        text(&[
            "writer\tSample Writer",
            "zzz\tSample Other",
            "yyy\tSample Translator",
            "colourist\tSample Penciller",
        ])
    );
}

#[tokio::test]
async fn leaves_an_unread_line_in_place_when_a_person_it_does_not_follow_is_removed() {
    let (store, _folder) = holding(
        "unread-people-other-removed",
        "writer\tSample Writer\nzzz\tSample Other\npenciller\tSample Penciller",
    )
    .await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&["writer\tSample Writer", "zzz\tSample Other"])
    );
}

#[tokio::test]
async fn moves_two_unread_lines_to_the_top_in_their_order_once_their_person_is_removed() {
    let (store, _folder) = holding(
        "unread-people-two-move-top",
        "writer\tSample Writer\npenciller\tSample Penciller\nzzz\tSample Other\nyyy\tSample Translator",
    )
    .await;

    edit_people(
        &store,
        Some(vec![person("Sample Writer", &[PersonRole::Writer])]),
    )
    .await;

    assert_eq!(
        stored_people(&store).await,
        text(&[
            "zzz\tSample Other",
            "yyy\tSample Translator",
            "writer\tSample Writer",
        ])
    );
}
