use std::{
    env, fs,
    path::PathBuf,
    process,
    sync::atomic::{AtomicUsize, Ordering},
};

use rusqlite::{Connection, params_from_iter, types::Null};

use crate::{Config, Database, catalog::add_gathered_ids, letter_case::add_fold_case};

static CREATED: AtomicUsize = AtomicUsize::new(0);

pub(crate) struct ScratchLibrary {
    folder: PathBuf,
    pub(crate) config: Config,
}

impl ScratchLibrary {
    /// Every call gets a folder of its own beside the others in the temp directory, so no folder is shared and each guard removes the one it made.
    pub(crate) fn new(name: &str) -> Self {
        let serial = CREATED.fetch_add(1, Ordering::Relaxed);
        let folder = env::temp_dir().join(format!(
            "omnileaf-db-unit-{}-{name}-{serial}",
            process::id()
        ));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        let config = Config {
            path: folder.join("library.sqlite"),
            backup_dir: folder.join("backups"),
            mmap_size_bytes: 0,
        };
        Self { folder, config }
    }

    pub(crate) fn query_plan(&self, sql: &str) -> Vec<String> {
        self.query_plan_after("", sql)
    }

    /// The plan of a statement that reads what `setup` made on the same connection, such as a temporary table.
    pub(crate) fn query_plan_after(&self, setup: &str, sql: &str) -> Vec<String> {
        drop(Database::open(&self.config).unwrap());
        let connection = Connection::open(&self.config.path).unwrap();
        add_fold_case(&connection).unwrap();
        add_gathered_ids(&connection).unwrap();
        connection.execute_batch(setup).unwrap();
        let mut statement = connection
            .prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
            .unwrap();
        let unbound = vec![Null; statement.parameter_count()];
        statement
            .query_map(params_from_iter(unbound), |row| row.get("detail"))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    pub(crate) fn backup_path(&self, schema_version: u32) -> PathBuf {
        self.config
            .backup_dir
            .join(format!("schema-v{schema_version}.sqlite"))
    }
}

impl Drop for ScratchLibrary {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_nothing_of_its_own_in_the_temp_directory_once_dropped() {
        let scratch = ScratchLibrary::new("dropped");
        let folder = scratch.folder.clone();
        fs::write(&scratch.config.path, b"x").unwrap();
        assert!(folder.is_dir());

        drop(scratch);

        assert!(!folder.exists());
    }

    #[test]
    fn keeps_a_folder_alive_while_another_is_dropped() {
        let first = ScratchLibrary::new("first");
        let second = ScratchLibrary::new("second");
        let first_folder = first.folder.clone();

        drop(first);

        assert!(!first_folder.exists());
        assert!(second.folder.is_dir());
        let second_folder = second.folder.clone();
        drop(second);
        assert!(!second_folder.exists());
    }

    #[test]
    fn leaves_the_files_of_another_guard_alone() {
        let first = ScratchLibrary::new("mine");
        let second = ScratchLibrary::new("theirs");
        fs::write(&second.config.path, b"x").unwrap();

        drop(first);

        assert!(second.config.path.is_file());
    }
}
