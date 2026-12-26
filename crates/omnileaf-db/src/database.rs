use std::{
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
};

use rusqlite::{Connection, Transaction, TransactionBehavior};

use crate::{
    Config, Error, backup,
    catalog::{settle_stand_ins, settle_volume_counts},
    checkpoint::{Checkpointer, hand_checkpoints_over},
    connection,
    migration::{self, MIGRATIONS, Migration, Pending},
    title_key::keep_titles_sorted,
    workers::ConnectionWorkers,
};

const READER_COUNT: usize = 3;

#[cfg(test)]
const FIRST_SETTLING_SCHEMA: usize = 75;
#[cfg(test)]
const FIRST_STAND_IN_SCHEMA: usize = 83;

type Settle = fn(&Transaction<'_>) -> Result<(), Error>;

/// Looks at the library after a commit, and answers `Break` once it has seen what it waits for.
type CommitWatch = Box<dyn FnMut(&Connection) -> ControlFlow<()> + Send>;

pub struct Database {
    /// Fields drop in declaration order, and the last SQLite connection to close checkpoints and removes the write-ahead log.
    readers: ConnectionWorkers,
    writer: ConnectionWorkers,
    checkpointer: Checkpointer,
    settle: Settle,
    prunes_stand_ins: bool,
    watch: Arc<Mutex<Option<CommitWatch>>>,
    directory: PathBuf,
}

impl Database {
    #[tracing::instrument(skip_all, fields(path = %config.path.display()))]
    pub fn open(config: &Config) -> Result<Self, Error> {
        let mut writer = migrated_writer(config, MIGRATIONS)?;
        let transaction = writer.transaction_with_behavior(TransactionBehavior::Immediate)?;
        keep_titles_sorted(&transaction)?;
        settle_volume_counts(&transaction)?;
        transaction.commit()?;
        Self::serve(config, writer, settle_volume_counts, true)
    }

    #[cfg(test)]
    #[tracing::instrument(skip_all, fields(path = %config.path.display()))]
    pub(crate) fn open_with(config: &Config, migrations: &[Migration]) -> Result<Self, Error> {
        let settle: Settle = if migrations.len() < FIRST_SETTLING_SCHEMA {
            leave_unsettled
        } else {
            settle_volume_counts
        };
        let prunes_stand_ins = migrations.len() >= FIRST_STAND_IN_SCHEMA;
        Self::serve(
            config,
            migrated_writer(config, migrations)?,
            settle,
            prunes_stand_ins,
        )
    }

    fn serve(
        config: &Config,
        mut writer: Connection,
        settle: Settle,
        prunes_stand_ins: bool,
    ) -> Result<Self, Error> {
        let readers = (0..READER_COUNT)
            .map(|_| connection::open_reader(config))
            .collect::<Result<_, _>>()?;
        let checkpointer = Checkpointer::spawn(connection::open_writer(config)?)?;
        hand_checkpoints_over(&mut writer)?;
        Ok(Self {
            writer: ConnectionWorkers::spawn("omnileaf-db-writer", vec![writer])?,
            readers: ConnectionWorkers::spawn("omnileaf-db-reader", readers)?,
            checkpointer,
            settle,
            prunes_stand_ins,
            watch: Arc::default(),
            directory: config
                .path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .to_owned(),
        })
    }

    #[must_use]
    pub fn directory(&self) -> &Path {
        &self.directory
    }

    /// Runs `watch` after every write from now on, in place of the last one, before the write's caller hears of it and before the next write.
    pub fn watch_commits(
        &self,
        watch: impl FnMut(&Connection) -> ControlFlow<()> + Send + 'static,
    ) {
        *self.watch.lock().unwrap_or_else(PoisonError::into_inner) = Some(Box::new(watch));
    }

    pub fn write<T, F>(&self, job: F) -> impl Future<Output = Result<T, Error>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, Error> + Send + 'static,
    {
        self.write_then(job, |_| {})
    }

    pub fn write_deferring_volume_counts<T, F>(
        &self,
        job: F,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, Error> + Send + 'static,
    {
        self.write_deferring_volume_counts_then(job, |_| {})
    }

    pub(crate) fn write_deferring_volume_counts_then<T, F, C>(
        &self,
        job: F,
        committed: C,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F, C>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, Error> + Send + 'static,
        C: FnOnce(&T) + Send + 'static,
    {
        self.write_settling(job, committed, leave_unsettled)
    }

    pub fn settle_volume_counts(&self) -> impl Future<Output = Result<(), Error>> + use<> {
        self.write(|_| Ok(()))
    }

    /// Runs `committed` on the writer thread after a successful commit and before the next write.
    pub fn write_then<T, F, C>(
        &self,
        job: F,
        committed: C,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F, C>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, Error> + Send + 'static,
        C: FnOnce(&T) + Send + 'static,
    {
        self.write_settling(job, committed, self.settle)
    }

    fn write_settling<T, F, C>(
        &self,
        job: F,
        committed: C,
        settle: Settle,
    ) -> impl Future<Output = Result<T, Error>> + use<T, F, C>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, Error> + Send + 'static,
        C: FnOnce(&T) + Send + 'static,
    {
        let checkpoints = self.checkpointer.requests();
        let prunes_stand_ins = self.prunes_stand_ins;
        let watch = Arc::clone(&self.watch);
        self.writer.submit(move |connection| {
            let transaction =
                connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let value = job(&transaction)?;
            settle(&transaction)?;
            if prunes_stand_ins {
                settle_stand_ins(&transaction)?;
            }
            transaction.commit()?;
            committed(&value);
            show_commit(&watch, connection);
            checkpoints.request_if_due();
            Ok(value)
        })
    }

    pub fn read<T, F>(&self, job: F) -> impl Future<Output = Result<T, Error>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> Result<T, Error> + Send + 'static,
    {
        self.readers.submit(move |connection| job(connection))
    }
}

fn show_commit(watch: &Mutex<Option<CommitWatch>>, connection: &Connection) {
    let mut watch = watch.lock().unwrap_or_else(PoisonError::into_inner);
    if watch
        .as_mut()
        .is_some_and(|look| look(connection).is_break())
    {
        *watch = None;
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "it stands where `settle_volume_counts` does, behind one function type"
)]
fn leave_unsettled(_: &Transaction<'_>) -> Result<(), Error> {
    Ok(())
}

fn migrated_writer(config: &Config, migrations: &[Migration]) -> Result<Connection, Error> {
    let mut writer = connection::open_writer(config)?;
    match migration::pending(&writer, &config.path, migrations)? {
        Pending::Current => {}
        Pending::NewDatabase => {
            migration::apply(&mut writer, &config.path, migrations)?;
        }
        Pending::Upgrade { from } => {
            backup::back_up(&writer, &config.backup_dir, from)?;
            migration::apply(&mut writer, &config.path, migrations)?;
        }
    }
    Ok(writer)
}

#[cfg(test)]
mod tests {
    use rusqlite::OpenFlags;

    use super::*;
    use crate::scratch::ScratchLibrary;

    const NOTES: Migration = Migration {
        name: "0001_create_note",
        sql: "CREATE TABLE note (body TEXT NOT NULL); INSERT INTO note (body) VALUES ('kept');",
    };
    const PINNED: Migration = Migration {
        name: "0002_add_note_pinned",
        sql: "ALTER TABLE note ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
    };
    const BROKEN: Migration = Migration {
        name: "0002_break",
        sql: "ALTER TABLE missing ADD COLUMN pinned INTEGER;",
    };

    const SERIES_AND_BOOKS: Migration = Migration {
        name: "0001_create_series_and_book",
        sql: "CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
              CREATE TABLE book (
                  id INTEGER PRIMARY KEY,
                  series_id INTEGER NOT NULL REFERENCES series (id) ON DELETE CASCADE
              );
              INSERT INTO series (id, name) VALUES (1, 'Sample Series 01');
              INSERT INTO book (id, series_id) VALUES (1, 1), (2, 1);",
    };
    const REBUILD_SERIES: Migration = Migration {
        name: "0002_rebuild_series",
        sql: "CREATE TABLE series_new (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort_name TEXT);
              INSERT INTO series_new (id, name) SELECT id, name FROM series;
              DROP TABLE series;
              ALTER TABLE series_new RENAME TO series;",
    };
    const ORPHAN_BOOK: Migration = Migration {
        name: "0002_add_orphan_book",
        sql: "INSERT INTO book (id, series_id) VALUES (3, 99);",
    };

    #[test]
    fn keeps_child_rows_when_a_migration_rebuilds_the_table_they_reference() {
        let scratch = ScratchLibrary::new("rebuild");
        drop(Database::open_with(&scratch.config, &[SERIES_AND_BOOKS]).unwrap());

        drop(Database::open_with(&scratch.config, &[SERIES_AND_BOOKS, REBUILD_SERIES]).unwrap());

        assert_eq!(book_ids(&scratch), [1, 2]);
    }

    #[tokio::test]
    async fn shows_each_commit_to_the_watch_until_it_has_seen_enough() {
        let scratch = ScratchLibrary::new("commit-watch");
        let database = Database::open_with(&scratch.config, &[NOTES]).unwrap();
        let (seen, counts) = std::sync::mpsc::channel();
        database.watch_commits(move |connection| {
            let count: i64 = connection
                .query_row("SELECT count(*) FROM note", [], |row| row.get(0))
                .unwrap();
            seen.send(count).unwrap();
            if count < 3 {
                ControlFlow::Continue(())
            } else {
                ControlFlow::Break(())
            }
        });

        for _ in 0..4 {
            let add = |transaction: &Transaction<'_>| {
                Ok(transaction.execute("INSERT INTO note (body) VALUES ('more')", [])?)
            };
            database.write(add).await.unwrap();
        }

        assert_eq!(counts.try_iter().collect::<Vec<_>>(), [2, 3]);
    }

    #[tokio::test]
    async fn a_watch_that_panics_leaves_the_commit_in_place_and_its_hearer_told() {
        let scratch = ScratchLibrary::new("commit-watch-panics");
        let database = Database::open_with(&scratch.config, &[NOTES]).unwrap();
        database.watch_commits(|_| panic!("the watch fails"));
        let (told, hears) = std::sync::mpsc::channel();

        let written = database
            .write_then(
                |transaction| {
                    Ok(transaction.execute("INSERT INTO note (body) VALUES ('more')", [])?)
                },
                move |added| told.send(*added).unwrap(),
            )
            .await;
        let kept: i64 = database
            .read(|connection| {
                Ok(connection.query_row("SELECT count(*) FROM note", [], |row| row.get(0))?)
            })
            .await
            .unwrap();

        assert!(matches!(written, Err(Error::JobPanicked)));
        assert_eq!(hears.try_iter().collect::<Vec<_>>(), [1]);
        assert_eq!(kept, 2);
    }

    #[test]
    fn refuses_a_migration_that_leaves_a_reference_dangling() {
        let scratch = ScratchLibrary::new("dangling");
        drop(Database::open_with(&scratch.config, &[SERIES_AND_BOOKS]).unwrap());

        let outcome = Database::open_with(&scratch.config, &[SERIES_AND_BOOKS, ORPHAN_BOOK]);

        assert!(matches!(
            outcome,
            Err(Error::DanglingReference { table, .. }) if table == "book"
        ));
        assert_eq!(book_ids(&scratch), [1, 2]);
    }

    #[test]
    fn backs_up_an_existing_database_before_migrating_it() {
        let scratch = ScratchLibrary::new("backup");
        drop(Database::open_with(&scratch.config, &[NOTES]).unwrap());

        drop(Database::open_with(&scratch.config, &[NOTES, PINNED]).unwrap());

        assert_eq!(backup(&scratch, 1), (1, vec!["kept".to_owned()]));
    }

    #[test]
    fn replaces_the_backup_when_a_failed_migration_is_retried() {
        let scratch = ScratchLibrary::new("retry");
        drop(Database::open_with(&scratch.config, &[NOTES]).unwrap());
        let failed = Database::open_with(&scratch.config, &[NOTES, BROKEN]);
        Connection::open(&scratch.config.path)
            .unwrap()
            .execute("INSERT INTO note (body) VALUES ('newer')", [])
            .unwrap();

        let retried = Database::open_with(&scratch.config, &[NOTES, PINNED]);

        assert!(matches!(
            failed,
            Err(Error::Migrate {
                name: "0002_break",
                ..
            })
        ));
        assert!(retried.is_ok());
        assert_eq!(
            backup(&scratch, 1),
            (1, vec!["kept".to_owned(), "newer".to_owned()])
        );
    }

    #[test]
    fn leaves_a_library_it_cannot_copy_at_the_schema_it_had() {
        let scratch = ScratchLibrary::new("no-copy");
        drop(Database::open_with(&scratch.config, &[NOTES]).unwrap());
        std::fs::remove_dir_all(&scratch.config.backup_dir).ok();
        std::fs::write(&scratch.config.backup_dir, "in the way").unwrap();

        let refused = Database::open_with(&scratch.config, &[NOTES, PINNED]);

        assert!(matches!(refused, Err(Error::BackupFile { .. })));
        let version: u32 = Connection::open(&scratch.config.path)
            .unwrap()
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 1);
    }

    fn book_ids(scratch: &ScratchLibrary) -> Vec<i64> {
        let connection = Connection::open(&scratch.config.path).unwrap();
        let mut statement = connection
            .prepare("SELECT id FROM book ORDER BY id")
            .unwrap();
        statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn backup(scratch: &ScratchLibrary, schema_version: u32) -> (u32, Vec<String>) {
        let connection = Connection::open_with_flags(
            scratch.backup_path(schema_version),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let version = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        let mut statement = connection
            .prepare("SELECT body FROM note ORDER BY rowid")
            .unwrap();
        let notes = statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        (version, notes)
    }
}
