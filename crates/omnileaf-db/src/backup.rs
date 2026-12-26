use std::{fs, io, path::Path};

use rusqlite::Connection;

use crate::Error;

pub(crate) fn back_up(
    connection: &Connection,
    backup_dir: &Path,
    schema_version: u32,
) -> Result<(), Error> {
    back_up_through(&Storage, connection, backup_dir, schema_version)
}

/// Waits until what was written is on storage, so a power cut can no longer take it back.
trait Synced {
    fn sync_file(&self, file: &Path) -> io::Result<()>;

    fn sync_folder(&self, folder: &Path) -> io::Result<()>;
}

struct Storage;

impl Synced for Storage {
    /// Windows flushes only a file opened for writing.
    fn sync_file(&self, file: &Path) -> io::Result<()> {
        unless_never_offered(fs::OpenOptions::new().write(true).open(file)?.sync_all())
    }

    /// Only a Unix folder can be opened for it.
    fn sync_folder(&self, folder: &Path) -> io::Result<()> {
        if cfg!(unix) {
            unless_never_offered(fs::File::open(folder)?.sync_all())
        } else {
            Ok(())
        }
    }
}

fn unless_never_offered(synced: io::Result<()>) -> io::Result<()> {
    match synced {
        Err(error) if is_never_offered(&error, cfg!(target_vendor = "apple")) => Ok(()),
        synced => synced,
    }
}

/// Apple's `ENOTSUP`, which a network drive answers a full sync with and which `io::ErrorKind` has no name for.
const APPLE_ENOTSUP: i32 = 45;

/// Whether the file system has no such step rather than having failed it, since a library on one must still open.
fn is_never_offered(error: &io::Error, is_apple: bool) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::InvalidInput | io::ErrorKind::Unsupported
    ) || (is_apple && error.raw_os_error() == Some(APPLE_ENOTSUP))
}

/// Replaces the last copy only once the new one is on storage, and answers only once the new one's name is too.
fn back_up_through(
    storage: &impl Synced,
    connection: &Connection,
    backup_dir: &Path,
    schema_version: u32,
) -> Result<(), Error> {
    let target = backup_dir.join(format!("schema-v{schema_version}.sqlite"));
    let partial = target.with_extension("sqlite.partial");
    let partial_text = partial
        .to_str()
        .ok_or_else(|| Error::BackupPathNotUnicode {
            path: partial.clone(),
        })?;
    fs::create_dir_all(backup_dir)
        .and_then(|()| remove_if_present(&partial))
        .map_err(|source| backup_file_failed(&partial, source))?;
    connection
        .execute("VACUUM INTO ?1", [partial_text])
        .map_err(|source| Error::Backup {
            path: partial.clone(),
            source,
        })?;
    storage
        .sync_file(&partial)
        .and_then(|()| storage.sync_folder(backup_dir))
        .map_err(|source| backup_file_failed(&partial, source))?;
    fs::rename(&partial, &target)
        .and_then(|()| storage.sync_folder(backup_dir))
        .map_err(|source| backup_file_failed(&target, source))?;
    tracing::info!(path = %target.display(), "backed up the database before migrating it");
    Ok(())
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        outcome => outcome,
    }
}

fn backup_file_failed(path: &Path, source: io::Error) -> Error {
    Error::BackupFile {
        path: path.to_owned(),
        source,
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, path::PathBuf};

    use super::*;
    use crate::scratch::ScratchLibrary;

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Sync {
        File,
        Folder,
    }

    /// Notes what the copy under its own name holds at each sync, as a power cut then would leave it, and fails the sync numbered `fails_at`.
    struct Watched {
        target: PathBuf,
        syncs: RefCell<Vec<(Sync, Option<String>)>>,
        fails_at: Option<usize>,
    }

    impl Watched {
        fn new(target: PathBuf, fails_at: Option<usize>) -> Self {
            Self {
                target,
                syncs: RefCell::new(Vec::new()),
                fails_at,
            }
        }

        fn sync(&self, sync: Sync) -> io::Result<()> {
            let mut syncs = self.syncs.borrow_mut();
            let is_failing = self.fails_at == Some(syncs.len());
            syncs.push((sync, note_in(&self.target)));
            if is_failing {
                Err(io::Error::other("the storage did not take it"))
            } else {
                Ok(())
            }
        }
    }

    impl Synced for Watched {
        fn sync_file(&self, file: &Path) -> io::Result<()> {
            assert_eq!(note_in(file).as_deref(), Some("newer"));
            self.sync(Sync::File)
        }

        fn sync_folder(&self, folder: &Path) -> io::Result<()> {
            assert_eq!(Some(folder), self.target.parent());
            self.sync(Sync::Folder)
        }
    }

    fn note_in(copy: &Path) -> Option<String> {
        copy.exists().then(|| {
            Connection::open(copy)
                .unwrap()
                .query_row("SELECT body FROM note", [], |row| row.get(0))
                .unwrap()
        })
    }

    /// A library whose note is newer than the one in the copy already there.
    fn with_an_older_copy(name: &str) -> (ScratchLibrary, Connection) {
        let scratch = ScratchLibrary::new(name);
        let library = Connection::open(&scratch.config.path).unwrap();
        library
            .execute_batch(
                "CREATE TABLE note (body TEXT NOT NULL); INSERT INTO note VALUES ('older');",
            )
            .unwrap();
        back_up(&library, &scratch.config.backup_dir, 1).unwrap();
        library
            .execute("UPDATE note SET body = 'newer'", [])
            .unwrap();
        (scratch, library)
    }

    #[test]
    fn a_new_copy_takes_the_old_one_s_name_once_it_is_on_storage() {
        let (scratch, library) = with_an_older_copy("copy-synced");
        let storage = Watched::new(scratch.backup_path(1), None);

        back_up_through(&storage, &library, &scratch.config.backup_dir, 1).unwrap();

        let older = || Some("older".to_owned());
        assert_eq!(
            storage.syncs.into_inner(),
            [
                (Sync::File, older()),
                (Sync::Folder, older()),
                (Sync::Folder, Some("newer".to_owned())),
            ]
        );
    }

    #[test]
    fn a_file_system_that_never_syncs_still_lets_a_copy_be_made() {
        for offers_none in [io::ErrorKind::InvalidInput, io::ErrorKind::Unsupported] {
            assert!(unless_never_offered(Err(offers_none.into())).is_ok());
        }
        for failed in [io::ErrorKind::StorageFull, io::ErrorKind::Other] {
            assert!(unless_never_offered(Err(failed.into())).is_err());
        }
    }

    #[test]
    fn a_mac_s_network_drive_that_never_syncs_in_full_still_lets_a_copy_be_made() {
        let on_a_network_drive = || io::Error::from_raw_os_error(APPLE_ENOTSUP);

        assert!(is_never_offered(&on_a_network_drive(), true));
        assert!(!is_never_offered(&on_a_network_drive(), false));
    }

    #[test]
    fn a_copy_that_cannot_reach_storage_leaves_the_old_one_and_makes_none() {
        for fails_at in [0, 1] {
            let (scratch, library) = with_an_older_copy("copy-unsynced");
            let storage = Watched::new(scratch.backup_path(1), Some(fails_at));

            let outcome = back_up_through(&storage, &library, &scratch.config.backup_dir, 1);

            assert!(matches!(outcome, Err(Error::BackupFile { .. })));
            assert_eq!(note_in(&scratch.backup_path(1)).as_deref(), Some("older"));
        }
    }

    #[test]
    fn a_copy_whose_name_cannot_reach_storage_is_not_taken_for_made() {
        let (scratch, library) = with_an_older_copy("copy-unnamed");
        let storage = Watched::new(scratch.backup_path(1), Some(2));

        let outcome = back_up_through(&storage, &library, &scratch.config.backup_dir, 1);

        assert!(matches!(outcome, Err(Error::BackupFile { .. })));
    }
}
