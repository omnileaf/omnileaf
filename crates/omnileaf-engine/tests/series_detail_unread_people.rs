#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests write books with ComicInfo, so the other kinds of book go unused"
)]
mod books;
mod support;

use std::path::Path;

use books::write_book_with;
use omnileaf_engine::{
    CreditRole, DetailEdits, DetailField, DetailSubmission, Library, LibraryUndoOutcome, SeriesId,
    SeriesPerson,
};
use omnileaf_sync_proto::{ProfileId, Value};
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const WRITTEN: &str = "<ComicInfo><Writer>File Writer</Writer></ComicInfo>";
const STORED_PEOPLE: &str = "SELECT value FROM sync_register
    WHERE profile = ?1 AND entity = 'series' AND id = ?2 AND field = 'meta.people'";
const REPLACE_STORED_PEOPLE: &str = "UPDATE sync_register SET value = ?3
    WHERE profile = ?1 AND entity = 'series' AND id = ?2 AND field = 'meta.people'";

fn person(name: &str, roles: &[CreditRole]) -> SeriesPerson {
    SeriesPerson {
        name: name.to_owned(),
        roles: roles.to_vec(),
    }
}

fn people_only(people: Vec<SeriesPerson>) -> DetailEdits {
    DetailEdits {
        title: None,
        people: Some(people),
        tags: None,
        summary: None,
        is_marked_adult: false,
    }
}

fn register_id(series: SeriesId) -> Vec<u8> {
    let id: omnileaf_sync_proto::SeriesId = series.to_string().parse().unwrap();
    id.as_bytes().to_vec()
}

fn database(home: &Path) -> rusqlite::Connection {
    rusqlite::Connection::open(home.join("library.sqlite")).unwrap()
}

fn stored_people(home: &Path, series: SeriesId) -> Value {
    let cbor: Vec<u8> = database(home)
        .query_row(
            STORED_PEOPLE,
            (ProfileId::shared().as_bytes(), register_id(series)),
            |row| row.get(0),
        )
        .unwrap();
    Value::from_cbor(&cbor).unwrap()
}

fn arrived_beside_the_readable_people_already_shown(home: &Path, series: SeriesId, people: &str) {
    let replaced = database(home)
        .execute(
            REPLACE_STORED_PEOPLE,
            (
                ProfileId::shared().as_bytes(),
                register_id(series),
                Value::Text(people.to_owned()).to_cbor(),
            ),
        )
        .unwrap();
    assert_eq!(replaced, 1);
}

async fn scanned(name: &str) -> (Library, SeriesId, ScratchFolder, ScratchFolder) {
    let comics = ScratchFolder::new(&format!("{name}-comics"));
    write_book_with(
        &comics.path().join(SERIES_01).join("v01.cbz"),
        1,
        Some(WRITTEN),
    );
    let home = ScratchFolder::new(&format!("{name}-home"));
    let library = Library::open(home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    library
        .add_folder(comics.path().to_path_buf())
        .await
        .unwrap();
    let series = library
        .series(omnileaf_engine::LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .find(|series| series.title == SERIES_01)
        .unwrap()
        .id;
    (library, series, comics, home)
}

#[tokio::test]
async fn saving_people_keeps_a_line_whose_role_this_version_does_not_know() {
    let (library, series, _comics, home) = scanned("detail-edits-unread-people").await;
    library
        .edit_series_details(
            series,
            people_only(vec![
                person("Sample Writer", &[CreditRole::Writer]),
                person("Sample Penciller", &[CreditRole::Penciller]),
            ]),
        )
        .await
        .unwrap();
    arrived_beside_the_readable_people_already_shown(
        home.path(),
        series,
        "writer\tSample Writer\nnarrator\tSample Narrator\npenciller\tSample Penciller",
    );
    let shown = library.series_details(series).await.unwrap().people.edited;
    assert_eq!(
        shown,
        Some(vec![
            person("Sample Writer", &[CreditRole::Writer]),
            person("Sample Penciller", &[CreditRole::Penciller]),
        ])
    );

    library
        .edit_series_details_undoable(
            None,
            series,
            DetailSubmission {
                editor: library.begin_detail_edit(series).await.unwrap(),
                revision: 1,
                fields: vec![DetailField::People],
                cover: None,
                edits: people_only(vec![
                    person("Sample Writer", &[CreditRole::Writer]),
                    person("Sample Penciller", &[CreditRole::Inker]),
                ]),
            },
        )
        .await
        .unwrap();

    assert_eq!(
        stored_people(home.path(), series),
        Value::Text(
            "writer\tSample Writer\nnarrator\tSample Narrator\ninker\tSample Penciller".into()
        )
    );
}

#[tokio::test]
async fn undoing_a_people_save_restores_the_lines_this_version_cannot_read() {
    let (library, series, _comics, home) = scanned("detail-edits-unread-people-undo").await;
    library
        .edit_series_details(
            series,
            people_only(vec![person("Sample Writer", &[CreditRole::Writer])]),
        )
        .await
        .unwrap();
    let held = "narrator\tSample Narrator\nwriter\tSample Writer\nWriter\tSample Other";
    arrived_beside_the_readable_people_already_shown(home.path(), series, held);
    assert_eq!(
        library.series_details(series).await.unwrap().people.edited,
        Some(vec![person("Sample Writer", &[CreditRole::Writer])])
    );
    let undo = library
        .edit_series_details_undoable(
            None,
            series,
            DetailSubmission {
                editor: library.begin_detail_edit(series).await.unwrap(),
                revision: 1,
                fields: vec![DetailField::People],
                cover: None,
                edits: people_only(vec![person("Sample Penciller", &[CreditRole::Penciller])]),
            },
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        stored_people(home.path(), series),
        Value::Text(
            "narrator\tSample Narrator\nWriter\tSample Other\npenciller\tSample Penciller".into()
        )
    );

    assert_eq!(
        library.undo_library_change(undo).await.unwrap(),
        LibraryUndoOutcome::Restored
    );

    assert_eq!(stored_people(home.path(), series), Value::Text(held.into()));
}
