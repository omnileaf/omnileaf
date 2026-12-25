use std::{
    fs,
    path::{Path, PathBuf},
};

/// The folder Android's `getNoBackupFilesDir` names inside the app's data folder, which no backup or phone-to-phone transfer carries.
const NO_BACKUP_FOLDER: &str = "no_backup";

/// Where files that describe this install alone are kept, so a new phone given the app's data starts without them.
pub(crate) fn this_install(data_folder: &Path) -> PathBuf {
    this_install_on(cfg!(target_os = "android"), data_folder)
}

/// The file named `name` of what belongs to this install alone. One an older build kept beside the library is moved there when there is none yet, and otherwise deleted, so no transfer carries it to a new phone.
pub(crate) fn file_of_this_install(data_folder: &Path, name: &str) -> PathBuf {
    file_of(&this_install(data_folder), data_folder, name)
}

fn file_of(install: &Path, data_folder: &Path, name: &str) -> PathBuf {
    let file = install.join(name);
    let older = data_folder.join(name);
    if older != file && older.exists() {
        drop(if file.exists() {
            fs::remove_file(&older)
        } else {
            fs::create_dir_all(install).and_then(|()| fs::rename(&older, &file))
        });
    }
    file
}

fn this_install_on(is_android: bool, data_folder: &Path) -> PathBuf {
    if is_android {
        data_folder.join(NO_BACKUP_FOLDER)
    } else {
        data_folder.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn android_keeps_what_belongs_to_one_install_out_of_its_transfers() {
        let data = Path::new("data");

        assert_eq!(this_install_on(true, data), data.join("no_backup"));
        assert_eq!(this_install_on(false, data), data);
    }

    #[test]
    fn a_file_an_older_build_kept_with_the_data_moves_out_of_transfers_once() {
        let scratch = omnileaf_testkit::ScratchFolder::new("this-install-move");
        let data = scratch.path();
        let install = this_install_on(true, data);
        fs::write(data.join("record.json"), "older").unwrap();

        let moved = file_of(&install, data, "record.json");
        let first = fs::read_to_string(&moved);
        fs::write(&moved, "newer").unwrap();
        fs::write(data.join("record.json"), "left behind").unwrap();
        let again = fs::read_to_string(file_of(&install, data, "record.json")).unwrap();
        let left_behind = data.join("record.json").exists();

        assert_eq!(moved, install.join("record.json"));
        assert_eq!(first.unwrap(), "older");
        assert_eq!(again, "newer");
        assert!(!left_behind);
    }

    #[test]
    fn a_file_kept_with_the_data_stays_there_off_android() {
        let scratch = omnileaf_testkit::ScratchFolder::new("this-install-stay");
        let data = scratch.path();
        fs::write(data.join("record.json"), "kept").unwrap();

        let kept = file_of(&this_install_on(false, data), data, "record.json");

        assert_eq!(fs::read_to_string(kept).unwrap(), "kept");
    }
}
