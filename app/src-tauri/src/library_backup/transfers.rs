use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

/// The files copied into the app's cache for one step of backup work each, and which of them are still in use.
#[derive(Clone, Default)]
pub(crate) struct Transfers {
    in_use: Arc<Mutex<HashSet<PathBuf>>>,
}

/// A file copied into the app's cache for one step, deleted when dropped.
pub(crate) struct Staged {
    path: PathBuf,
    transfers: Transfers,
}

impl Transfers {
    /// Names a file for one step to write, in use until the returned guard is dropped.
    pub(crate) fn stage(&self, folder: &Path, name: &str) -> io::Result<Staged> {
        fs::create_dir_all(folder)?;
        let path = folder.join(name);
        self.in_use().insert(path.clone());
        Ok(Staged {
            path,
            transfers: self.clone(),
        })
    }

    /// Deletes what a step that never ended left in `folder`, as the app was closed during it, and no file still in use.
    pub(crate) fn sweep(&self, folder: &Path) {
        let Ok(files) = fs::read_dir(folder) else {
            return;
        };
        for file in files.flatten() {
            let path = file.path();
            if !self.in_use().contains(&path) {
                drop(fs::remove_file(path));
            }
        }
    }

    fn in_use(&self) -> MutexGuard<'_, HashSet<PathBuf>> {
        self.in_use.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Staged {
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        drop(fs::remove_file(&self.path));
        self.transfers.in_use().remove(&self.path);
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::ScratchFolder;

    use super::*;

    #[test]
    fn sweeping_spares_the_files_in_use_and_deletes_the_rest() {
        let folder = ScratchFolder::new("backup-transfers-sweep");
        let transfers = Transfers::default();
        let in_use = transfers.stage(folder.path(), "in-use").unwrap();
        fs::write(in_use.path(), "being read").unwrap();
        let not_written_yet = transfers.stage(folder.path(), "soon").unwrap();
        let left_behind = folder.path().join("left-behind");
        fs::write(&left_behind, "from a run that was killed").unwrap();

        transfers.sweep(folder.path());
        fs::write(not_written_yet.path(), "arrived").unwrap();

        assert_eq!(fs::read_to_string(in_use.path()).unwrap(), "being read");
        assert!(not_written_yet.path().exists());
        assert!(!left_behind.exists());
    }

    #[test]
    fn a_file_goes_with_the_step_that_used_it() {
        let folder = ScratchFolder::new("backup-transfers-drop");
        let transfers = Transfers::default();
        let staged = transfers.stage(folder.path(), "step").unwrap();
        fs::write(staged.path(), "one step").unwrap();
        let path = staged.path().to_owned();

        drop(staged);
        fs::write(&path, "written late").unwrap();
        transfers.sweep(folder.path());

        assert!(!path.exists());
    }

    #[test]
    fn sweeping_a_folder_that_is_not_there_does_nothing() {
        let folder = ScratchFolder::new("backup-transfers-none");

        Transfers::default().sweep(&folder.path().join("missing"));

        assert!(folder.path().exists());
    }
}
