use std::{
    ffi::OsString,
    fs,
    io::{self, BufRead, BufReader},
    path::{Path, PathBuf},
};

use omnileaf_db::{
    library_copy::{copy_library, is_copy_of, try_library},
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
const ROLLBACK_JOURNAL: &str = "-journal";

/// How the drive a new home lies on syncs files, and whether a library opens there.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Drive {
    pub(crate) storage: StorageSync,
    pub(crate) try_library: fn(&Path) -> Result<(), omnileaf_db::Error>,
}

impl Drive {
    pub(crate) const AS_IT_IS: Self = Self {
        storage: StorageSync::THIS_DEVICE,
        try_library,
    };

    /// Tries an empty library in `folder` and takes it away again.
    pub(crate) fn try_in(self, folder: &Path) -> Result<(), HomeFolderError> {
        remove_unfinished_copy(folder)?;
        let tried = self.try_unfinished_copy(folder);
        let removed = remove_unfinished_copy(folder);
        tried.and(removed)
    }

    fn try_unfinished_copy(self, folder: &Path) -> Result<(), HomeFolderError> {
        (self.try_library)(&folder.join(UNFINISHED_COPY)).map_err(|source| {
            if source.is_drive_unfit_for_a_library() {
                HomeFolderError::DriveUnfit {
                    path: folder.to_path_buf(),
                    source: source.into(),
                }
            } else {
                unmoved(folder)(io::Error::other(source))
            }
        })
    }
}

pub(crate) fn prepare_move(drive: Drive, to: &Path) -> Result<(), HomeFolderError> {
    fs::create_dir_all(to).map_err(unmoved(to))?;
    drive.try_in(to)
}

#[tracing::instrument(skip_all, fields(from = %from.display(), to = %to.display()))]
pub(crate) fn finish_move(drive: Drive, from: &Path, to: &Path) -> Result<(), HomeFolderError> {
    place_copy(drive, from, to)?;
    drive.storage.folder(to).map_err(unmoved(to))
}

fn place_copy(drive: Drive, from: &Path, to: &Path) -> Result<(), HomeFolderError> {
    let original = from.join(DATABASE_FILE);
    let placed = to.join(DATABASE_FILE);
    let unfinished = to.join(UNFINISHED_COPY);
    if placed.try_exists().map_err(unmoved(to))? {
        let is_this_library = is_copy_of(&placed, &original).map_err(LibraryError::from)?;
        remove_unfinished_copy(to)?;
        return if is_this_library {
            Ok(())
        } else {
            Err(library_there(to))
        };
    }
    remove_unfinished_copy(to)?;
    copy_backups(drive.storage, from, to).map_err(unmoved(to))?;
    let copied = copy_library(&original, &unfinished)
        .map_err(|error| LibraryError::from(error).into())
        .and_then(|()| drive.try_unfinished_copy(to));
    if copied.is_err() {
        return copied.and(remove_unfinished_copy(to));
    }
    if placed.try_exists().map_err(unmoved(to))? {
        remove_unfinished_copy(to)?;
        return Err(library_there(to));
    }
    fs::rename(&unfinished, &placed).map_err(unmoved(to))
}

/// Takes the files SQLite kept beside a copy cut short with it, since it would read them into the next one.
fn remove_unfinished_copy(folder: &Path) -> Result<(), HomeFolderError> {
    let unfinished = folder.join(UNFINISHED_COPY);
    [ROLLBACK_JOURNAL]
        .into_iter()
        .chain(SIDECARS_THEN_DATABASE)
        .try_for_each(|suffix| remove_if_present(&suffixed(&unfinished, suffix)))
        .map_err(unmoved(folder))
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

    impl Drive {
        /// SQLite's lock-file methods share no memory between connections, as the ones it picks for a Mac's network drives don't.
        #[cfg(unix)]
        pub(crate) fn without_shared_memory() -> Self {
            Self {
                try_library: |file| {
                    try_library(Path::new(&format!(
                        "file:{}?vfs=unix-dotfile",
                        file.display()
                    )))
                },
                ..Self::AS_IT_IS
            }
        }
    }

    const BACKUP: &str = "schema-v1.sqlite";
    const BACKED_UP: &[u8] = b"an earlier library";
    /// Apple's `ENOTSUP`, by the number a network drive answers a full sync with.
    const NOT_SUPPORTED_ON_APPLE: i32 = 45;
    const INPUT_OUTPUT_ERROR: i32 = 5;

    type Sync = fn(&fs::File) -> io::Result<()>;

    fn syncing_through(sync_all: Sync, sync_plainly: Sync, is_apple: bool) -> Drive {
        Drive {
            storage: StorageSync::through(sync_all, sync_plainly, is_apple),
            ..Drive::AS_IT_IS
        }
    }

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

        fn move_onto(&self, drive: Drive) -> Result<(), HomeFolderError> {
            finish_move(drive, &self.old(), &self.new_one())
        }

        fn move_through(&self, sync: Sync, is_apple: bool) -> Result<(), HomeFolderError> {
            self.move_onto(syncing_through(sync, sync, is_apple))
        }

        fn names_in_the_new_one(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(self.new_one())
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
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

        let moved = homes.move_onto(syncing_through(
            |_| Err(io::Error::from_raw_os_error(NOT_SUPPORTED_ON_APPLE)),
            |_| Err(io::Error::from_raw_os_error(INPUT_OUTPUT_ERROR)),
            true,
        ));

        assert!(matches!(moved, Err(HomeFolderError::Unmoved { .. })));
        assert!(!homes.new_one().join(DATABASE_FILE).exists());
        assert_eq!(Homes::backup_in(&homes.new_one()), None);
        assert!(homes.hold_the_library_in(&homes.old()));
    }

    #[cfg(unix)]
    #[test]
    fn a_copy_that_would_not_open_is_never_put_in_place() {
        let homes = Homes::new("move-unfit");

        let moved = homes.move_onto(Drive::without_shared_memory());

        assert!(matches!(moved, Err(HomeFolderError::DriveUnfit { .. })));
        assert_eq!(homes.names_in_the_new_one(), [BACKUP_FOLDER]);
        assert!(homes.hold_the_library_in(&homes.old()));
    }

    #[test]
    fn a_move_leaves_nothing_beside_the_library_it_placed() {
        let homes = Homes::new("move-tidy");
        for suffix in ["", "-wal", "-shm", "-journal"] {
            fs::write(
                homes.new_one().join(format!("{UNFINISHED_COPY}{suffix}")),
                b"half a library",
            )
            .unwrap();
        }

        homes.move_onto(Drive::AS_IT_IS).unwrap();

        assert_eq!(homes.names_in_the_new_one(), [BACKUP_FOLDER, DATABASE_FILE]);
        assert!(homes.hold_the_library_in(&homes.new_one()));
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
