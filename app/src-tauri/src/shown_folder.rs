use std::{
    io,
    path::{Path, PathBuf},
};

use crate::ipc_error::IpcError;

/// The opener plugin's `open_path` method hands a path to the system without looking at it, so a drive that is gone would open nothing and a file would open in its own app.
pub(crate) fn open_existing_folder(
    folder: PathBuf,
    open: impl FnOnce(&Path) -> Result<(), IpcError>,
) -> Result<(), IpcError> {
    let folder =
        existing_folder(folder).map_err(|error| IpcError::file_manager_unavailable(&error))?;
    open(&folder)
}

fn existing_folder(folder: PathBuf) -> io::Result<PathBuf> {
    if folder.is_dir() {
        return Ok(folder);
    }
    let kind = if folder.exists() {
        io::ErrorKind::NotADirectory
    } else {
        io::ErrorKind::NotFound
    };
    Err(kind.into())
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, fs};

    use omnileaf_testkit::ScratchFolder;

    use super::*;

    fn opened_by_showing(folder: PathBuf) -> (bool, Vec<PathBuf>) {
        let opened = RefCell::new(Vec::new());
        let shown = open_existing_folder(folder, |path| {
            opened.borrow_mut().push(path.to_path_buf());
            Ok(())
        });
        (shown.is_ok(), opened.into_inner())
    }

    #[test]
    fn hands_a_folder_that_is_there_to_the_opener_once() {
        let scratch = ScratchFolder::new("shown-folder-opened");

        let shown = opened_by_showing(scratch.path().to_path_buf());

        assert_eq!(shown, (true, vec![scratch.path().to_path_buf()]));
    }

    #[test]
    fn never_hands_a_folder_whose_drive_is_gone_to_the_opener() {
        let scratch = ScratchFolder::new("shown-folder-never-gone");

        let shown = opened_by_showing(scratch.path().join("Old comics"));

        assert_eq!(shown, (false, Vec::new()));
    }

    #[test]
    fn never_hands_a_folder_that_is_now_a_file_to_the_opener() {
        let scratch = ScratchFolder::new("shown-folder-never-file");
        let file = scratch.path().join("Old comics");
        fs::write(&file, b"not a folder").unwrap();

        let shown = opened_by_showing(file);

        assert_eq!(shown, (false, Vec::new()));
    }

    #[test]
    fn opens_a_folder_that_is_there() {
        let scratch = ScratchFolder::new("shown-folder-there");

        let shown = existing_folder(scratch.path().to_path_buf());

        assert_eq!(shown.unwrap(), scratch.path());
    }

    #[test]
    fn refuses_a_folder_whose_drive_is_gone() {
        let scratch = ScratchFolder::new("shown-folder-gone");

        let shown = existing_folder(scratch.path().join("Old comics"));

        assert_eq!(shown.unwrap_err().kind(), io::ErrorKind::NotFound);
    }

    #[test]
    fn refuses_a_folder_that_is_now_a_file() {
        let scratch = ScratchFolder::new("shown-folder-file");
        let file = scratch.path().join("Old comics");
        fs::write(&file, b"not a folder").unwrap();

        let shown = existing_folder(file);

        assert_eq!(shown.unwrap_err().kind(), io::ErrorKind::NotADirectory);
    }
}
