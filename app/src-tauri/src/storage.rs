use std::{
    io,
    path::PathBuf,
    sync::{Arc, Mutex, PoisonError},
};

use omnileaf_backup_job::RestoredFolders;

use omnileaf_engine::{ResourceRouter, StorageUse, VolumeSpace, database_bytes};

pub(crate) struct StoragePlaces {
    pub(crate) database_folder: PathBuf,
    restored_folders: Arc<Mutex<RestoredFolders>>,
}

struct Measured {
    volume: VolumeSpace,
    database_bytes: u64,
}

impl StoragePlaces {
    pub(crate) fn new(database_folder: PathBuf) -> Self {
        Self {
            restored_folders: Arc::new(Mutex::new(RestoredFolders::read(&database_folder))),
            database_folder,
        }
    }

    pub(crate) fn restored_folders(&self) -> RestoredFolders {
        self.restored_folders
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    pub(crate) async fn change_restored_folders(
        &self,
        change: impl FnOnce(&mut RestoredFolders) + Send + 'static,
    ) -> io::Result<()> {
        let restored = Arc::clone(&self.restored_folders);
        let folder = self.database_folder.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let mut restored = restored.lock().unwrap_or_else(PoisonError::into_inner);
            change(&mut restored);
            restored.save(&folder)
        })
        .await
        .map_err(io::Error::other)?
    }

    pub(crate) async fn use_after_making_room(
        &self,
        resources: &ResourceRouter,
    ) -> io::Result<StorageUse> {
        let mut measured = self.measure().await?;
        if measured.volume.is_low() {
            resources.make_room(measured.volume.room_wanted()).await;
            measured = self.measure().await?;
        }
        let caches = resources.cache_sizes().await;
        Ok(StorageUse::new(
            caches,
            measured.database_bytes,
            measured.volume,
        ))
    }

    async fn measure(&self) -> io::Result<Measured> {
        let folder = self.database_folder.clone();
        tauri::async_runtime::spawn_blocking(move || {
            Ok(Measured {
                volume: volume_space(&folder)?,
                database_bytes: database_bytes(&folder),
            })
        })
        .await
        .map_err(io::Error::other)?
    }
}

#[cfg(unix)]
fn volume_space(folder: &std::path::Path) -> io::Result<VolumeSpace> {
    let stats = rustix::fs::statvfs(folder)?;
    Ok(VolumeSpace {
        free_bytes: stats.f_bavail.saturating_mul(stats.f_frsize),
        total_bytes: stats.f_blocks.saturating_mul(stats.f_frsize),
    })
}

#[cfg(windows)]
fn volume_space(folder: &std::path::Path) -> io::Result<VolumeSpace> {
    let space = omnileaf_windows_probes::disk_space(&folder.to_string_lossy())
        .ok_or_else(|| io::Error::other(format!("read the space on {}", folder.display())))?;
    Ok(VolumeSpace {
        free_bytes: space.free_bytes,
        total_bytes: space.total_bytes,
    })
}

#[cfg(test)]
mod tests {
    use std::env;

    use super::*;

    #[tokio::test]
    async fn remembers_restored_folders_even_if_the_sidecar_cannot_be_replaced() {
        let data = omnileaf_testkit::ScratchFolder::new("restored-folders-sidecar-unwritable");
        let folder = |name: &str| omnileaf_backup_job::FolderToLink {
            name: name.to_owned(),
            place: "Internal storage".to_owned(),
        };
        RestoredFolders::restored(data.path(), vec![folder("Earlier")]).unwrap();
        std::fs::create_dir(data.path().join("restored-folders.json.partial")).unwrap();
        let places = StoragePlaces::new(data.path().to_path_buf());

        let result = places
            .change_restored_folders(move |stored| stored.folders = vec![folder("Current")])
            .await;

        assert!(result.is_err());
        assert_eq!(places.restored_folders().folders, [folder("Current")]);
        assert_eq!(
            RestoredFolders::read(data.path()).folders,
            [folder("Earlier")]
        );
    }

    #[test]
    fn reads_the_space_of_the_volume_holding_a_folder() {
        let space = volume_space(&env::temp_dir()).unwrap();

        assert!(space.total_bytes > 0 && space.free_bytes <= space.total_bytes);
    }

    #[test]
    fn fails_to_read_the_space_of_a_folder_that_is_not_there() {
        let missing = env::temp_dir().join("omnileaf-no-such-folder-for-space");

        assert!(volume_space(&missing).is_err());
    }
}
