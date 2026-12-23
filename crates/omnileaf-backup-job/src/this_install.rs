use std::path::{Path, PathBuf};

/// The folder Android's `getNoBackupFilesDir` names inside the app's data folder, which no backup or phone-to-phone transfer carries.
const NO_BACKUP_FOLDER: &str = "no_backup";

/// Where files that describe this install alone are kept, so a new phone given the app's data starts without them.
pub(crate) fn this_install(data_folder: &Path) -> PathBuf {
    this_install_on(cfg!(target_os = "android"), data_folder)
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
}
