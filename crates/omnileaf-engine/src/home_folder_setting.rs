use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

use omnileaf_db::storage_sync::StorageSync;
use serde::{Deserialize, Serialize};
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    FoundLibrary, LibraryError, describe_error, found_library_in,
    home_move::{Drive, finish_move, prepare_move, set_aside_library_in},
    library::DATABASE_FILE,
};

const SETTING_FILE: &str = "home-folder.json";
const UNSAVED_SETTING_FILE: &str = "home-folder.json.partial";

#[derive(Clone, Debug)]
pub struct HomeFolderSetting {
    data_folder: PathBuf,
    drive: Drive,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HomeChoice {
    Current,
    Found { library: FoundLibrary },
    FoundFromANewerVersion,
    OverlapsHome,
    Empty,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum HomeArrival {
    Moved,
    MoveFailed,
    DriveUnfit,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HomeAtLaunch {
    pub home: PathBuf,
    pub arrival: Option<HomeArrival>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Placement {
    Current,
    Overlapping,
    Apart,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum StoredHome {
    At { home: PathBuf },
    Moving { from: PathBuf, to: PathBuf },
    Moved { from: PathBuf, to: PathBuf },
}

#[derive(Debug, thiserror::Error)]
pub enum HomeFolderError {
    #[error("read the home folder setting {}", path.display())]
    Unreadable {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("read the home folder setting {} as one this build wrote", path.display())]
    Malformed {
        path: PathBuf,
        #[source]
        source: serde_json::Error,
    },
    #[error("save the home folder setting {}", path.display())]
    Unsaved {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("store {} as the home folder, a path the setting can't hold", path.display())]
    Unstorable {
        path: PathBuf,
        #[source]
        source: serde_json::Error,
    },
    #[error("open the home folder {}, which no longer holds its library", path.display())]
    LibraryMissing { path: PathBuf },
    #[error("use the library in {}, which holds none", path.display())]
    NoLibraryThere { path: PathBuf },
    #[error("move the library into {}, which already holds one", path.display())]
    LibraryThere { path: PathBuf },
    #[error("move the library into {}, which sits inside the home folder or around it", path.display())]
    OverlapsHome { path: PathBuf },
    #[error("move the library into {}", path.display())]
    Unmoved {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("keep a library in {}, on a drive where none opens", path.display())]
    DriveUnfit {
        path: PathBuf,
        #[source]
        source: Box<omnileaf_db::Error>,
    },
    #[error("read the folder chosen as the home folder")]
    Library(#[from] LibraryError),
    #[error("run blocking home folder work")]
    Interrupted(#[from] tokio::task::JoinError),
}

impl HomeFolderSetting {
    #[must_use]
    pub fn in_folder(data_folder: PathBuf) -> Self {
        Self {
            data_folder,
            drive: Drive::AS_IT_IS,
        }
    }

    pub async fn home(&self) -> Result<PathBuf, HomeFolderError> {
        Ok(self.home_at_launch().await?.home)
    }

    #[tracing::instrument(skip_all)]
    pub async fn home_at_launch(&self) -> Result<HomeAtLaunch, HomeFolderError> {
        let setting = self.clone();
        spawn_blocking(move || setting.checked_home()).await?
    }

    #[tracing::instrument(skip_all, fields(chosen = %chosen.display()))]
    pub async fn choose(&self, chosen: &Path) -> Result<HomeChoice, HomeFolderError> {
        let placement = self.placement_of(chosen).await?;
        if placement == Placement::Current {
            return Ok(HomeChoice::Current);
        }
        match found_library_in(chosen).await {
            Ok(Some(library)) => Ok(HomeChoice::Found { library }),
            Ok(None) if placement == Placement::Overlapping => Ok(HomeChoice::OverlapsHome),
            Ok(None) => Ok(HomeChoice::Empty),
            Err(error) if error.was_written_by_a_newer_version() => {
                Ok(HomeChoice::FoundFromANewerVersion)
            }
            Err(error) => Err(error.into()),
        }
    }

    #[tracing::instrument(skip_all, fields(chosen = %chosen.display()))]
    pub async fn use_library_in(&self, chosen: &Path) -> Result<(), HomeFolderError> {
        if found_library_in(chosen).await?.is_none() {
            return Err(HomeFolderError::NoLibraryThere {
                path: chosen.to_path_buf(),
            });
        }
        let setting = self.clone();
        let home = chosen.to_path_buf();
        spawn_blocking(move || {
            if let Err(unfit @ HomeFolderError::DriveUnfit { .. }) = setting.drive.try_in(&home) {
                return Err(unfit);
            }
            setting.store(&StoredHome::At { home })
        })
        .await?
    }

    #[tracing::instrument(skip_all, fields(chosen = %chosen.display()))]
    pub async fn move_to(&self, chosen: &Path) -> Result<(), HomeFolderError> {
        let to = chosen.to_path_buf();
        if found_library_in(chosen).await?.is_some() {
            return Err(HomeFolderError::LibraryThere { path: to });
        }
        if self.placement_of(chosen).await? != Placement::Apart {
            return Err(HomeFolderError::OverlapsHome { path: to });
        }
        let setting = self.clone();
        spawn_blocking(move || {
            let from = setting.current_home()?;
            prepare_move(setting.drive, &to)?;
            setting.store(&StoredHome::Moving { from, to })
        })
        .await?
    }

    async fn placement_of(&self, chosen: &Path) -> Result<Placement, HomeFolderError> {
        let setting = self.clone();
        let chosen = chosen.to_path_buf();
        spawn_blocking(move || {
            let current = canonical(&setting.current_home()?);
            let chosen = canonical(&chosen);
            Ok(if chosen == current {
                Placement::Current
            } else if chosen.starts_with(&current) || current.starts_with(&chosen) {
                Placement::Overlapping
            } else {
                Placement::Apart
            })
        })
        .await?
    }

    fn checked_home(&self) -> Result<HomeAtLaunch, HomeFolderError> {
        match self.stored_home()? {
            None => Ok(HomeAtLaunch::settled(self.data_folder.clone())),
            Some(StoredHome::At { home }) => home_with_library(home).map(HomeAtLaunch::settled),
            Some(StoredHome::Moving { from, to }) => self.settle_move(from, to),
            Some(StoredHome::Moved { from, to }) => {
                self.leave_behind(&from, to).map(HomeAtLaunch::settled)
            }
        }
    }

    fn settle_move(&self, from: PathBuf, to: PathBuf) -> Result<HomeAtLaunch, HomeFolderError> {
        if let Err(error) = finish_move(self.drive, &from, &to) {
            tracing::error!(error = %describe_error(&error), "move the library into the new home folder, so it stays where it was");
            let home = home_with_library(from)?;
            self.store(&StoredHome::At { home: home.clone() })?;
            let arrival = match error {
                HomeFolderError::DriveUnfit { .. } => HomeArrival::DriveUnfit,
                _ => HomeArrival::MoveFailed,
            };
            return Ok(HomeAtLaunch::arrived(home, arrival));
        }
        self.store(&StoredHome::Moved {
            from: from.clone(),
            to: to.clone(),
        })?;
        let home = self.leave_behind(&from, to)?;
        Ok(HomeAtLaunch::arrived(home, HomeArrival::Moved))
    }

    fn leave_behind(&self, old_home: &Path, home: PathBuf) -> Result<PathBuf, HomeFolderError> {
        let home = home_with_library(home)?;
        match StorageSync::THIS_DEVICE
            .folder(&self.data_folder)
            .and_then(|()| set_aside_library_in(old_home))
        {
            Ok(()) => self.store(&StoredHome::At { home: home.clone() })?,
            Err(error) => {
                tracing::warn!(old_home = %old_home.display(), error = %describe_error(&error), "set aside the library left in the old home folder, so it's tried again on the next launch");
            }
        }
        Ok(home)
    }

    fn current_home(&self) -> Result<PathBuf, HomeFolderError> {
        Ok(match self.stored_home()? {
            None => self.data_folder.clone(),
            Some(
                StoredHome::At { home }
                | StoredHome::Moving { from: home, .. }
                | StoredHome::Moved { to: home, .. },
            ) => home,
        })
    }

    fn stored_home(&self) -> Result<Option<StoredHome>, HomeFolderError> {
        let path = self.data_folder.join(SETTING_FILE);
        let text = match fs::read(&path) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(source) => return Err(HomeFolderError::Unreadable { path, source }),
        };
        serde_json::from_slice(&text)
            .map(Some)
            .map_err(|source| HomeFolderError::Malformed { path, source })
    }

    fn store(&self, stored: &StoredHome) -> Result<(), HomeFolderError> {
        let text = serde_json::to_vec(stored).map_err(|source| HomeFolderError::Unstorable {
            path: stored.home().to_path_buf(),
            source,
        })?;
        let unsaved = self.data_folder.join(UNSAVED_SETTING_FILE);
        let saved = self.data_folder.join(SETTING_FILE);
        write_whole(&unsaved, &text)
            .and_then(|()| fs::rename(&unsaved, &saved))
            .map_err(|source| HomeFolderError::Unsaved {
                path: saved,
                source,
            })
    }
}

impl HomeAtLaunch {
    fn settled(home: PathBuf) -> Self {
        Self {
            home,
            arrival: None,
        }
    }

    fn arrived(home: PathBuf, arrival: HomeArrival) -> Self {
        Self {
            home,
            arrival: Some(arrival),
        }
    }
}

impl StoredHome {
    fn home(&self) -> &Path {
        match self {
            Self::At { home } | Self::Moving { to: home, .. } | Self::Moved { to: home, .. } => {
                home
            }
        }
    }
}

fn home_with_library(home: PathBuf) -> Result<PathBuf, HomeFolderError> {
    if holds_a_library(&home)? {
        Ok(home)
    } else {
        Err(HomeFolderError::LibraryMissing { path: home })
    }
}

fn holds_a_library(home: &Path) -> Result<bool, HomeFolderError> {
    home.join(DATABASE_FILE).try_exists().map_err(|source| {
        HomeFolderError::Library(LibraryError::FolderUnreadable {
            path: home.to_path_buf(),
            source,
        })
    })
}

fn write_whole(path: &Path, text: &[u8]) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut file = fs::File::create(path)?;
    file.write_all(text)?;
    file.sync_all()
}

/// Canonicalizing resolves links and, on Windows, gives a `\\?\` verbatim path, so a folder not made yet is compared through its nearest folder that exists.
pub(crate) fn canonical(folder: &Path) -> PathBuf {
    let mut not_made_yet = Vec::new();
    let mut existing = folder;
    loop {
        if let Ok(found) = fs::canonicalize(existing) {
            return not_made_yet
                .into_iter()
                .rev()
                .fold(found, |path, name| path.join(name));
        }
        let (Some(parent), Some(name)) = (existing.parent(), existing.file_name()) else {
            return folder.to_path_buf();
        };
        not_made_yet.push(name);
        existing = parent;
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use omnileaf_db::{Config, Database, library_copy::is_copy_of};
    use omnileaf_testkit::ScratchFolder;

    use super::*;

    fn library_in(home: &Path) {
        drop(
            Database::open(&Config {
                path: home.join(DATABASE_FILE),
                backup_dir: home.join("backups"),
                mmap_size_bytes: 0,
            })
            .unwrap(),
        );
    }

    fn setting_on(data: &ScratchFolder, drive: Drive) -> HomeFolderSetting {
        HomeFolderSetting {
            data_folder: data.path().to_path_buf(),
            drive,
        }
    }

    fn names_in(folder: &Path) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[tokio::test]
    async fn moves_nothing_towards_a_drive_a_library_cannot_open_on() {
        let data = ScratchFolder::new("unfit-data");
        let other = ScratchFolder::new("unfit-other");
        library_in(data.path());
        let setting = setting_on(&data, Drive::without_shared_memory());
        let before = names_in(data.path());

        let moved = setting.move_to(other.path()).await;

        assert!(matches!(moved, Err(HomeFolderError::DriveUnfit { .. })));
        assert_eq!(names_in(data.path()), before);
        assert!(names_in(other.path()).is_empty());
    }

    #[tokio::test]
    async fn keeps_the_old_home_when_the_drive_turns_out_unfit_at_launch() {
        let data = ScratchFolder::new("unfit-launch-data");
        let other = ScratchFolder::new("unfit-launch-other");
        let kept = ScratchFolder::new("unfit-launch-kept");
        library_in(data.path());
        fs::copy(
            data.path().join(DATABASE_FILE),
            kept.path().join(DATABASE_FILE),
        )
        .unwrap();
        setting_on(&data, Drive::AS_IT_IS)
            .move_to(other.path())
            .await
            .unwrap();
        let setting = setting_on(&data, Drive::without_shared_memory());

        let launch = setting.home_at_launch().await.unwrap();

        assert_eq!(
            launch,
            HomeAtLaunch::arrived(data.path().to_path_buf(), HomeArrival::DriveUnfit)
        );
        assert!(names_in(other.path()).is_empty());
        assert!(
            is_copy_of(
                &data.path().join(DATABASE_FILE),
                &kept.path().join(DATABASE_FILE)
            )
            .unwrap()
        );
        library_in(&setting.home().await.unwrap());
    }

    #[tokio::test]
    async fn keeps_the_old_home_when_a_copy_already_in_place_would_not_open() {
        let data = ScratchFolder::new("unfit-placed-data");
        let other = ScratchFolder::new("unfit-placed-other");
        library_in(data.path());
        setting_on(&data, Drive::AS_IT_IS)
            .move_to(other.path())
            .await
            .unwrap();
        finish_move(Drive::AS_IT_IS, data.path(), other.path()).unwrap();
        let setting = setting_on(&data, Drive::without_shared_memory());

        let launch = setting.home_at_launch().await.unwrap();

        assert_eq!(
            launch,
            HomeAtLaunch::arrived(data.path().to_path_buf(), HomeArrival::DriveUnfit)
        );
        assert_eq!(names_in(other.path()), [DATABASE_FILE]);
        library_in(&setting.home().await.unwrap());
    }

    #[tokio::test]
    async fn refuses_to_use_a_library_on_a_drive_it_cannot_open_on() {
        let data = ScratchFolder::new("unfit-use-data");
        let other = ScratchFolder::new("unfit-use-other");
        library_in(data.path());
        library_in(other.path());
        let setting = setting_on(&data, Drive::without_shared_memory());

        let used = setting.use_library_in(other.path()).await;

        assert!(matches!(used, Err(HomeFolderError::DriveUnfit { .. })));
        assert!(
            !names_in(other.path())
                .iter()
                .any(|name| name.contains("partial"))
        );
        assert_eq!(setting.home().await.unwrap(), data.path());
    }
}
