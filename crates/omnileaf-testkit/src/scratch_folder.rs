use std::{
    env, fs,
    path::{Path, PathBuf},
    process,
    sync::atomic::{AtomicUsize, Ordering},
};

static CREATED: AtomicUsize = AtomicUsize::new(0);

pub struct ScratchFolder {
    holder: PathBuf,
    path: PathBuf,
}

impl ScratchFolder {
    /// Every call gets a folder of its own beside the others in the temp directory, so no folder is shared and each guard removes the one it made.
    #[must_use]
    #[expect(
        clippy::panic,
        reason = "a scratch folder is test set-up, so a failure should stop the test"
    )]
    pub fn new(name: &str) -> Self {
        let serial = CREATED.fetch_add(1, Ordering::Relaxed);
        let holder = env::temp_dir().join(format!("omnileaf-scratch-{}-{serial}", process::id()));
        if holder.exists() {
            fs::remove_dir_all(&holder)
                .unwrap_or_else(|error| panic!("clear {}: {error}", holder.display()));
        }
        let path = holder.join(name);
        fs::create_dir_all(&path)
            .unwrap_or_else(|error| panic!("create {}: {error}", path.display()));
        Self { holder, path }
    }

    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    #[expect(
        clippy::panic,
        reason = "a scratch folder is test set-up, so a failure should stop the test"
    )]
    #[expect(
        clippy::must_use_candidate,
        reason = "callers write for the file, and the path is only a convenience"
    )]
    pub fn write(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.path.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .unwrap_or_else(|error| panic!("create {}: {error}", parent.display()));
        }
        fs::write(&path, bytes).unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
        path
    }
}

impl Drop for ScratchFolder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.holder);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn holder_of(folder: &ScratchFolder) -> PathBuf {
        folder.path().parent().unwrap().to_path_buf()
    }

    #[test]
    fn leaves_nothing_of_its_own_in_the_temp_directory_once_dropped() {
        let folder = ScratchFolder::new("dropped");
        let holder = holder_of(&folder);
        folder.write("nested/page.png", b"x");
        assert!(holder.is_dir());

        drop(folder);

        assert!(!holder.exists());
    }

    #[test]
    fn keeps_a_folder_alive_while_another_is_dropped() {
        let first = ScratchFolder::new("first");
        let second = ScratchFolder::new("second");
        let kept = second.write("kept.txt", b"x");
        let first_holder = holder_of(&first);

        drop(first);

        assert!(!first_holder.exists());
        assert!(kept.is_file());
        let second_holder = holder_of(&second);
        drop(second);
        assert!(!second_holder.exists());
    }

    #[test]
    fn leaves_the_files_of_another_guard_alone() {
        let first = ScratchFolder::new("mine");
        let second = ScratchFolder::new("theirs");
        let theirs = second.write("theirs.txt", b"x");

        drop(first);

        assert!(theirs.is_file());
    }
}
