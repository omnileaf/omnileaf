use std::{fs::File, io, path::Path};

/// Apple's `ENOTSUP`, which a network drive answers a full sync with and which `io::ErrorKind` has no name for.
const APPLE_ENOTSUP: i32 = 45;

/// Waits until what was written is on storage, so a power cut can no longer take it back.
#[derive(Clone, Copy, Debug)]
pub struct StorageSync {
    sync_all: fn(&File) -> io::Result<()>,
    sync_plainly: fn(&File) -> io::Result<()>,
    is_apple: bool,
}

impl StorageSync {
    pub const THIS_DEVICE: Self =
        Self::through(File::sync_all, sync_plainly, cfg!(target_vendor = "apple"));

    /// Syncs through `sync_all`, or `sync_plainly` where that is never offered, reading errors as Apple's systems number them when `is_apple`.
    #[must_use]
    pub const fn through(
        sync_all: fn(&File) -> io::Result<()>,
        sync_plainly: fn(&File) -> io::Result<()>,
        is_apple: bool,
    ) -> Self {
        Self {
            sync_all,
            sync_plainly,
            is_apple,
        }
    }

    /// Windows flushes only a file opened for writing.
    pub fn file(self, file: &File) -> io::Result<()> {
        self.unless_never_offered((self.sync_all)(file), || {
            self.unless_never_offered((self.sync_plainly)(file), || Ok(()))
        })
    }

    fn unless_never_offered(
        self,
        synced: io::Result<()>,
        otherwise: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        match synced {
            Err(error) if self.is_never_offered(&error) => otherwise(),
            synced => synced,
        }
    }

    /// POSIX makes a rename durable only once the folder holding it is synced, and Windows opens a folder only with `FILE_FLAG_BACKUP_SEMANTICS`, which a plain `File::open` doesn't pass.
    pub fn folder(self, folder: &Path) -> io::Result<()> {
        if cfg!(unix) {
            self.file(&File::open(folder)?)
        } else {
            Ok(())
        }
    }

    /// Whether the file system has no such step rather than having failed it, since a library on one must still open and move.
    fn is_never_offered(self, error: &io::Error) -> bool {
        matches!(
            error.kind(),
            io::ErrorKind::InvalidInput | io::ErrorKind::Unsupported
        ) || (self.is_apple && error.raw_os_error() == Some(APPLE_ENOTSUP))
    }
}

/// Apple's `fsync` hands the file to the drive without waiting for the drive's own cache, which `File::sync_all` waits for there.
#[cfg(unix)]
fn sync_plainly(file: &File) -> io::Result<()> {
    Ok(rustix::fs::fsync(file)?)
}

#[cfg(not(unix))]
fn sync_plainly(file: &File) -> io::Result<()> {
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    type Sync = fn(&File) -> io::Result<()>;

    const ON_A_NETWORK_DRIVE: Sync = |_| Err(io::Error::from_raw_os_error(45));
    const TAKEN: Sync = |_| Ok(());

    fn synced_through(sync_all: Sync, sync_plainly: Sync, is_apple: bool) -> io::Result<()> {
        let scratch = ScratchLibrary::new("storage-sync");
        let file = File::create(&scratch.config.path).unwrap();
        StorageSync::through(sync_all, sync_plainly, is_apple).file(&file)
    }

    fn synced(sync: Sync, is_apple: bool) -> io::Result<()> {
        synced_through(sync, sync, is_apple)
    }

    #[test]
    fn a_file_system_that_never_syncs_is_not_taken_for_one_that_failed_to() {
        assert!(synced(|_| Err(io::ErrorKind::InvalidInput.into()), false).is_ok());
        assert!(synced(|_| Err(io::ErrorKind::Unsupported.into()), false).is_ok());
        for is_apple in [false, true] {
            assert!(synced(|_| Err(io::ErrorKind::StorageFull.into()), is_apple).is_err());
            assert!(synced(|_| Err(io::ErrorKind::Other.into()), is_apple).is_err());
        }
    }

    #[test]
    fn only_a_mac_says_by_number_45_that_its_network_drive_never_syncs_in_full() {
        assert!(synced(ON_A_NETWORK_DRIVE, true).is_ok());
        assert!(synced(ON_A_NETWORK_DRIVE, false).is_err());
    }

    #[test]
    fn a_drive_that_never_syncs_in_full_is_synced_plainly() {
        let failed: Sync = |_| Err(io::ErrorKind::StorageFull.into());

        assert!(synced_through(ON_A_NETWORK_DRIVE, TAKEN, true).is_ok());
        assert!(synced_through(ON_A_NETWORK_DRIVE, failed, true).is_err());
    }

    #[test]
    fn a_failed_full_sync_is_not_tried_again_plainly() {
        let failed: Sync = |_| Err(io::ErrorKind::Other.into());

        assert!(synced_through(failed, TAKEN, true).is_err());
    }

    #[test]
    fn this_device_syncs_a_file_plainly_too() {
        let scratch = ScratchLibrary::new("storage-sync-plainly");
        let file = File::create(&scratch.config.path).unwrap();

        sync_plainly(&file).unwrap();
    }

    #[test]
    fn a_file_and_its_folder_sync_on_this_device() {
        let scratch = ScratchLibrary::new("storage-sync-here");
        let file = File::create(&scratch.config.path).unwrap();

        StorageSync::THIS_DEVICE.file(&file).unwrap();
        StorageSync::THIS_DEVICE
            .folder(scratch.config.path.parent().unwrap())
            .unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_is_not_there_is_a_failure() {
        let scratch = ScratchLibrary::new("storage-sync-missing");

        let missing = StorageSync::THIS_DEVICE.folder(&scratch.config.path.join("missing"));

        assert!(missing.is_err());
    }
}
