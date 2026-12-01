#![expect(
    clippy::unwrap_used,
    reason = "the library is a scratch one, so a failed set-up should stop the test"
)]

use std::path::Path;

use omnileaf_db::rusqlite::Connection;

const DATABASE_FILE: &str = "library.sqlite";

pub(crate) fn watch(home: &Path) {
    Connection::open(home.join(DATABASE_FILE))
        .unwrap()
        .execute_batch(
            "CREATE TABLE volume_recounts (volumes INTEGER NOT NULL);
            CREATE TRIGGER volume_recounted AFTER UPDATE OF volume_count ON series
            BEGIN INSERT INTO volume_recounts VALUES (new.volume_count); END;",
        )
        .unwrap();
}

pub(crate) fn seen(home: &Path) -> Vec<u32> {
    Connection::open(home.join(DATABASE_FILE))
        .unwrap()
        .prepare("SELECT volumes FROM volume_recounts ORDER BY rowid")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}
