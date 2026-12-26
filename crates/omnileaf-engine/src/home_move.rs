use std::{
    ffi::OsString,
    fs,
    io::{self, BufRead, BufReader},
    path::{Path, PathBuf},
};

use omnileaf_db::{
    library_copy::{copy_library, is_copy_of},
    storage_sync::StorageSync,
};

use crate::{
    HomeFolderError, LibraryError,
    found_library::is_finished_backup,
    library::{BACKUP_FOLDER, DATABASE_FILE},
};

const UNFINISHED_COPY: &str = "library.sqlite.partial";
const UNFINISHED_BACKUP_EXTENSION: &str = "sqlite.partial";
const SET_ASIDE_STEM: &str = "library-moved";
const SIDECARS_THEN_DATABASE: [&str; 3] = ["-wal", "-shm", ""];

pub(crate) fn prepare_move(to: &Path) -> Result<(), HomeFolderError> {
    fs::create_dir_all(to)
        .and_then(|()| fs::File::create(to.join(UNFINISHED_COPY)))
        .map(drop)
        .map_err(unmoved(to))
}

#[tracing::instrument(skip_all, fields(from = %from.display(), to = %to.display()))]
pub(crate) fn finish_move(from: &Path, to: &Path) -> Result<(), HomeFolderError> {
    finish_move_through(StorageSync::THIS_DEVICE, from, to)
}

fn finish_move_through(
    storage: StorageSync,
    from: &Path,
    to: &Path,
) -> Result<(), HomeFolderError> {
    place_copy(storage, from, to)?;
    storage.folder(to).map_err(unmoved(to))
}

fn place_copy(storage: StorageSync, from: &Path, to: &Path) -> Result<(), HomeFolderError> {
    let original = from.join(DATABASE_FILE);
    let placed = to.join(DATABASE_FILE);
    let unfinished = to.join(UNFINISHED_COPY);
    if placed.try_exists().map_err(unmoved(to))? {
        let is_this_library = is_copy_of(&placed, &original).map_err(LibraryError::from)?;
        remove_if_present(&unfinished).map_err(unmoved(to))?;
        return if is_this_library {
            Ok(())
        } else {
            Err(library_there(to))
        };
    }
    remove_if_present(&unfinished).map_err(unmoved(to))?;
    copy_backups(storage, from, to).map_err(unmoved(to))?;
    copy_library(&original, &unfinished).map_err(LibraryError::from)?;
    if placed.try_exists().map_err(unmoved(to))? {
        remove_if_present(&unfinished).map_err(unmoved(to))?;
        return Err(library_there(to));
    }
    fs::rename(&unfinished, &placed).map_err(unmoved(to))
}

fn copy_backups(storage: StorageSync, from: &Path, to: &Path) -> io::Result<()> {
    let entries = match fs::read_dir(from.join(BACKUP_FOLDER)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    let copies = to.join(BACKUP_FOLDER);
    for entry in entries {
        let entry = entry?;
        let backup = entry.path();
        let copy = copies.join(entry.file_name());
        if is_finished_backup(&backup) && !is_already_copied(&backup, &copy)? {
            fs::create_dir_all(&copies)?;
            copy_backup(storage, &backup, &copy)?;
        }
    }
    match storage.folder(&copies) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        outcome => outcome,
    }
}

fn is_already_copied(backup: &Path, copy: &Path) -> io::Result<bool> {
    if !copy.try_exists()? {
        return Ok(false);
    }
    if holds_the_same_bytes(backup, copy)? {
        Ok(true)
    } else {
        Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("{} holds another backup by that name", copy.display()),
        ))
    }
}

fn holds_the_same_bytes(original: &Path, copy: &Path) -> io::Result<bool> {
    let mut original = BufReader::new(fs::File::open(original)?);
    let mut copy = BufReader::new(fs::File::open(copy)?);
    loop {
        let original_bytes = original.fill_buf()?;
        let copy_bytes = copy.fill_buf()?;
        let compared = original_bytes.len().min(copy_bytes.len());
        if compared == 0 {
            return Ok(original_bytes.is_empty() && copy_bytes.is_empty());
        }
        if original_bytes.get(..compared) != copy_bytes.get(..compared) {
            return Ok(false);
        }
        original.consume(compared);
        copy.consume(compared);
    }
}

fn copy_backup(storage: StorageSync, backup: &Path, copy: &Path) -> io::Result<()> {
    let unfinished = copy.with_extension(UNFINISHED_BACKUP_EXTENSION);
    let mut original = fs::File::open(backup)?;
    let mut written = fs::File::create(&unfinished)?;
    io::copy(&mut original, &mut written)?;
    written.set_modified(original.metadata()?.modified()?)?;
    storage.file(&written)?;
    fs::rename(&unfinished, copy)
}

#[tracing::instrument(skip_all, fields(folder = %folder.display()))]
pub(crate) fn set_aside_library_in(folder: &Path) -> io::Result<()> {
    let database = folder.join(DATABASE_FILE);
    let set_aside = unused_set_aside_path(folder)?;
    for suffix in SIDECARS_THEN_DATABASE {
        rename_if_present(&suffixed(&database, suffix), &suffixed(&set_aside, suffix))?;
    }
    StorageSync::THIS_DEVICE.folder(folder)
}

fn unused_set_aside_path(folder: &Path) -> io::Result<PathBuf> {
    for number in 1..=u32::MAX {
        let path = folder.join(set_aside_name(number));
        if !path.try_exists()? {
            return Ok(path);
        }
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

fn set_aside_name(number: u32) -> String {
    match number {
        1 => format!("{SET_ASIDE_STEM}.sqlite"),
        _ => format!("{SET_ASIDE_STEM}-{number}.sqlite"),
    }
}

fn suffixed(path: &Path, suffix: &str) -> PathBuf {
    let mut name = OsString::from(path);
    name.push(suffix);
    PathBuf::from(name)
}

fn rename_if_present(path: &Path, to: &Path) -> io::Result<()> {
    match fs::rename(path, to) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        outcome => outcome,
    }
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        outcome => outcome,
    }
}

fn library_there(to: &Path) -> HomeFolderError {
    HomeFolderError::LibraryThere {
        path: to.to_path_buf(),
    }
}

fn unmoved(to: &Path) -> impl Fn(io::Error) -> HomeFolderError {
    let to = to.to_path_buf();
    move |source| HomeFolderError::Unmoved {
        path: to.clone(),
        source,
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::ScratchFolder;
    use rusqlite::Connection;

    use super::*;

    const BACKUP: &str = "schema-v1.sqlite";
    const BACKED_UP: &[u8] = b"an earlier library";
    /// Apple's `ENOTSUP`, by the number a network drive answers a full sync with.
    const NOT_SUPPORTED_ON_APPLE: i32 = 45;
    const INPUT_OUTPUT_ERROR: i32 = 5;

    type Sync = fn(&fs::File) -> io::Result<()>;

    struct Homes {
        scratch: ScratchFolder,
    }

    impl Homes {
        fn new(name: &str) -> Self {
            let homes = Self {
                scratch: ScratchFolder::new(name),
            };
            fs::create_dir_all(homes.old().join(BACKUP_FOLDER)).unwrap();
            fs::create_dir_all(homes.new_one()).unwrap();
            fs::write(homes.old().join(BACKUP_FOLDER).join(BACKUP), BACKED_UP).unwrap();
            Connection::open(homes.old().join(DATABASE_FILE))
                .unwrap()
                .execute_batch(
                    "CREATE TABLE note (body TEXT NOT NULL); INSERT INTO note VALUES ('kept');",
                )
                .unwrap();
            homes
        }

        fn old(&self) -> PathBuf {
            self.scratch.path().join("old")
        }

        fn new_one(&self) -> PathBuf {
            self.scratch.path().join("new")
        }

        fn move_onto(&self, storage: StorageSync) -> Result<(), HomeFolderError> {
            finish_move_through(storage, &self.old(), &self.new_one())
        }

        fn move_through(&self, sync: Sync, is_apple: bool) -> Result<(), HomeFolderError> {
            self.move_onto(StorageSync::through(sync, sync, is_apple))
        }

        fn hold_the_library_in(&self, home: &Path) -> bool {
            let database = home.join(DATABASE_FILE);
            database.exists() && is_copy_of(&database, &self.old().join(DATABASE_FILE)).unwrap()
        }

        fn backup_in(home: &Path) -> Option<Vec<u8>> {
            fs::read(home.join(BACKUP_FOLDER).join(BACKUP)).ok()
        }
    }

    #[test]
    fn moves_onto_a_drive_that_never_syncs_in_full() {
        let homes = Homes::new("move-never-synced");

        homes
            .move_through(
                |_| Err(io::Error::from_raw_os_error(NOT_SUPPORTED_ON_APPLE)),
                true,
            )
            .unwrap();

        assert!(homes.hold_the_library_in(&homes.new_one()));
        assert!(homes.hold_the_library_in(&homes.old()));
        for home in [homes.new_one(), homes.old()] {
            assert_eq!(Homes::backup_in(&home).as_deref(), Some(BACKED_UP));
        }
    }

    #[test]
    fn a_plain_sync_that_fails_after_the_full_one_was_never_offered_stops_the_move() {
        let homes = Homes::new("move-plainly-unsynced");

        let moved = homes.move_onto(StorageSync::through(
            |_| Err(io::Error::from_raw_os_error(NOT_SUPPORTED_ON_APPLE)),
            |_| Err(io::Error::from_raw_os_error(INPUT_OUTPUT_ERROR)),
            true,
        ));

        assert!(matches!(moved, Err(HomeFolderError::Unmoved { .. })));
        assert!(!homes.new_one().join(DATABASE_FILE).exists());
        assert_eq!(Homes::backup_in(&homes.new_one()), None);
        assert!(homes.hold_the_library_in(&homes.old()));
    }

    #[test]
    fn any_other_failed_sync_stops_the_move_and_leaves_the_old_home_whole() {
        let not_a_mac = |_: &fs::File| Err(io::Error::from_raw_os_error(NOT_SUPPORTED_ON_APPLE));
        let failed = |_: &fs::File| Err(io::Error::from_raw_os_error(INPUT_OUTPUT_ERROR));
        let full = |_: &fs::File| Err(io::ErrorKind::StorageFull.into());
        for (sync_all, is_apple) in [
            (not_a_mac as Sync, false),
            (failed, true),
            (failed, false),
            (full, true),
        ] {
            let homes = Homes::new("move-unsynced");

            let moved = homes.move_through(sync_all, is_apple);

            assert!(matches!(moved, Err(HomeFolderError::Unmoved { .. })));
            assert!(!homes.new_one().join(DATABASE_FILE).exists());
            assert_eq!(Homes::backup_in(&homes.new_one()), None);
            assert!(homes.hold_the_library_in(&homes.old()));
            assert_eq!(Homes::backup_in(&homes.old()).as_deref(), Some(BACKED_UP));
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_fails_to_sync_stops_the_move_too() {
        let homes = Homes::new("move-folder-unsynced");

        let moved = homes.move_through(
            |synced| {
                if synced.metadata()?.is_dir() {
                    Err(io::Error::from_raw_os_error(INPUT_OUTPUT_ERROR))
                } else {
                    Ok(())
                }
            },
            true,
        );

        assert!(matches!(moved, Err(HomeFolderError::Unmoved { .. })));
        assert!(homes.hold_the_library_in(&homes.old()));
    }
}
