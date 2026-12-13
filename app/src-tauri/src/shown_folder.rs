use std::{io, path::PathBuf};

/// The opener plugin's `open_path` method hands a path to the system without looking at it, so a drive that is gone would open nothing and a file would open in its own app.
pub(crate) fn existing_folder(folder: PathBuf) -> io::Result<PathBuf> {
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
    use std::fs;

    use omnileaf_testkit::ScratchFolder;

    use super::*;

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
