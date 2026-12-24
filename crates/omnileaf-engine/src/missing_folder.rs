use std::{
    ffi::OsStr,
    path::{Component, MAIN_SEPARATOR_STR, Path, PathBuf},
};

use omnileaf_db::{
    catalog::{
        AndroidTree, LibraryRoot, RootLocator, hidden_series_count, root_looks_empty, root_share,
    },
    rusqlite::Connection,
};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    AskTreeStanding, LibraryFolder, NetworkShare, ShareAddress, ShareLookup, ShareSignIn,
    TreeStanding, UnreachableShare,
    network_share::{share_of_tree, unreachable_share_of},
};

/// Where removable drives are mounted, with how many names under it lead to one drive.
const DRIVE_MOUNTS: [(&[&str], usize); 4] = [
    (&["Volumes"], 1),
    (&["media"], 2),
    (&["run", "media"], 2),
    (&["mnt"], 1),
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MissingFolder {
    pub folder: LibraryFolder,
    pub problem: FolderProblem,
    /// Left out while 18+ series are, since any number of them could tell that a folder holds some.
    pub hidden_series: Option<u32>,
    pub is_shown_anyway: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FolderProblem {
    Missing,
    DriveDisconnected,
    LostAccess,
    LooksEmpty,
    NeedsSignIn { share: NetworkShare },
    NeedsMounting { share: NetworkShare },
    ShareUnreachable { share: NetworkShare },
}

impl From<UnreachableShare> for FolderProblem {
    fn from(unreachable: UnreachableShare) -> Self {
        let share = unreachable.share;
        match unreachable.sign_in {
            ShareSignIn::System(_) => Self::NeedsSignIn { share },
            ShareSignIn::MountedBySystem => Self::NeedsMounting { share },
        }
    }
}

/// Where a missing folder is asked after, once for each kind of place a folder can be.
pub(crate) struct Places<'a, Shares> {
    pub(crate) shares: &'a Shares,
    pub(crate) trees: Option<&'a AskTreeStanding>,
}

pub(crate) struct MissingRoot {
    root: LibraryRoot,
    hidden_series: Option<u32>,
    remembered_share: Option<ShareAddress>,
    looks_empty: bool,
}

impl MissingRoot {
    pub(crate) fn read(
        connection: &Connection,
        root: LibraryRoot,
        leaves_out_adult: bool,
    ) -> Result<Self, omnileaf_db::Error> {
        Ok(Self {
            hidden_series: (!leaves_out_adult)
                .then(|| hidden_series_count(connection, Some(root.id)))
                .transpose()?,
            remembered_share: root_share(connection, root.id)?.map(ShareAddress::new),
            looks_empty: root_looks_empty(connection, root.id)?,
            root,
        })
    }

    pub(crate) async fn into_missing_folder(
        self,
        places: &Places<'_, impl ShareLookup>,
    ) -> MissingFolder {
        let problem = problem_of(
            &self.root.locator,
            self.remembered_share,
            places,
            self.looks_empty,
        )
        .await;
        MissingFolder {
            is_shown_anyway: self.root.shows_while_missing,
            folder: LibraryFolder::from(self.root),
            problem,
            hidden_series: self.hidden_series,
        }
    }
}

async fn problem_of(
    locator: &RootLocator,
    remembered: Option<ShareAddress>,
    places: &Places<'_, impl ShareLookup>,
    looks_empty: bool,
) -> FolderProblem {
    match locator {
        RootLocator::AndroidTree(tree) => {
            if looks_empty {
                return FolderProblem::LooksEmpty;
            }
            match share_of_tree(tree) {
                Some(share) => FolderProblem::ShareUnreachable { share },
                None => problem_of_device_tree(standing_of(tree, places.trees).await),
            }
        }
        RootLocator::Path(path) | RootLocator::AppleBookmark { path, .. } => {
            if let Some(unreachable) = unreachable_share_of(path, remembered, places.shares).await {
                return FolderProblem::from(unreachable);
            }
            if looks_empty {
                return FolderProblem::LooksEmpty;
            }
            let Some(drive) = drive_of(path) else {
                return FolderProblem::Missing;
            };
            let is_connected = spawn_blocking(move || drive.try_exists().unwrap_or(false))
                .await
                .unwrap_or(false);
            if is_connected {
                FolderProblem::Missing
            } else {
                FolderProblem::DriveDisconnected
            }
        }
    }
}

async fn standing_of(tree: &AndroidTree, ask: Option<&AskTreeStanding>) -> Option<TreeStanding> {
    let (ask, tree) = (AskTreeStanding::clone(ask?), tree.clone());
    spawn_blocking(move || ask(&tree)).await.ok().flatten()
}

/// A tree nobody could say anything of is called missing, whose words claim no cause.
fn problem_of_device_tree(standing: Option<TreeStanding>) -> FolderProblem {
    match standing {
        Some(TreeStanding {
            is_volume_mounted: false,
            ..
        }) => FolderProblem::DriveDisconnected,
        Some(TreeStanding {
            is_granted: false, ..
        }) => FolderProblem::LostAccess,
        Some(_) | None => FolderProblem::Missing,
    }
}

pub(crate) fn drive_of(folder: &Path) -> Option<PathBuf> {
    let mut components = folder.components();
    match components.next()? {
        Component::Prefix(prefix) => {
            return Some(PathBuf::from(prefix.as_os_str()).join(MAIN_SEPARATOR_STR));
        }
        Component::RootDir => {}
        Component::CurDir | Component::ParentDir | Component::Normal(_) => return None,
    }
    let names: Vec<&OsStr> = components
        .filter_map(|component| match component {
            Component::Normal(name) => Some(name),
            Component::Prefix(_)
            | Component::RootDir
            | Component::CurDir
            | Component::ParentDir => None,
        })
        .collect();
    DRIVE_MOUNTS.iter().find_map(|&(mount, depth)| {
        let is_under_mount = names
            .iter()
            .zip(mount)
            .filter(|(name, place)| **name == OsStr::new(place))
            .count()
            == mount.len();
        let drive = names.get(..mount.len() + depth)?;
        is_under_mount.then(|| {
            drive
                .iter()
                .fold(PathBuf::from(MAIN_SEPARATOR_STR), |path, name| {
                    path.join(name)
                })
        })
    })
}

#[cfg(test)]
mod tests {
    use std::{
        path::{Path, PathBuf},
        sync::Arc,
    };

    use omnileaf_db::catalog::TreeUri;

    use super::*;

    struct NoShares;

    impl ShareLookup for NoShares {
        fn unreachable_share(
            &self,
            _folder: &Path,
        ) -> impl Future<Output = Option<UnreachableShare>> + Send {
            std::future::ready(None)
        }
    }

    struct UnreachableAt(ShareSignIn);

    impl ShareLookup for UnreachableAt {
        fn unreachable_share(
            &self,
            _folder: &Path,
        ) -> impl Future<Output = Option<UnreachableShare>> + Send {
            std::future::ready(Some(UnreachableShare {
                share: nas_manga(),
                sign_in: self.0.clone(),
            }))
        }
    }

    fn nas_manga() -> NetworkShare {
        NetworkShare {
            server: "nas".to_owned(),
            name: "nas/manga".to_owned(),
        }
    }

    fn tree(authority: &str, place: &str) -> RootLocator {
        RootLocator::AndroidTree(
            AndroidTree::new(
                TreeUri::parse(format!("content://{authority}/tree/manga")).unwrap(),
                "manga".to_owned(),
                place.to_owned(),
            )
            .unwrap(),
        )
    }

    const NOWHERE: Places<'_, NoShares> = Places {
        shares: &NoShares,
        trees: None,
    };

    fn at<Shares>(shares: &Shares) -> Places<'_, Shares> {
        Places {
            shares,
            trees: None,
        }
    }

    fn folder() -> RootLocator {
        RootLocator::Path(PathBuf::from("/home/reader/Manga"))
    }

    #[tokio::test]
    async fn asks_to_sign_in_to_an_unreachable_share_the_system_signs_in_to() {
        let address = ShareAddress::new("smb://nas.test/manga".to_owned());

        let problem = problem_of(
            &folder(),
            None,
            &at(&UnreachableAt(ShareSignIn::System(address))),
            false,
        )
        .await;

        assert_eq!(problem, FolderProblem::NeedsSignIn { share: nas_manga() });
    }

    #[tokio::test]
    async fn asks_to_mount_again_an_unreachable_share_the_system_mounts() {
        let problem = problem_of(
            &folder(),
            None,
            &at(&UnreachableAt(ShareSignIn::MountedBySystem)),
            false,
        )
        .await;

        assert_eq!(problem, FolderProblem::NeedsMounting { share: nas_manga() });
    }

    #[tokio::test]
    async fn calls_a_folder_that_reads_empty_on_no_share_looking_empty() {
        let problem = problem_of(&folder(), None, &NOWHERE, true).await;

        assert_eq!(problem, FolderProblem::LooksEmpty);
    }

    #[tokio::test]
    async fn keeps_a_share_problem_ahead_of_looking_empty() {
        let problem = problem_of(
            &folder(),
            None,
            &at(&UnreachableAt(ShareSignIn::MountedBySystem)),
            true,
        )
        .await;

        assert_eq!(problem, FolderProblem::NeedsMounting { share: nas_manga() });
    }

    #[tokio::test]
    async fn calls_an_android_folder_that_reads_empty_looking_empty() {
        let problem = problem_of(&tree("documents.test", "nas"), None, &NOWHERE, true).await;

        assert_eq!(problem, FolderProblem::LooksEmpty);
    }

    #[tokio::test]
    async fn calls_a_folder_on_no_share_and_no_drive_missing() {
        let problem = problem_of(&folder(), None, &NOWHERE, false).await;

        assert_eq!(problem, FolderProblem::Missing);
    }

    #[tokio::test]
    async fn names_the_share_an_android_folder_from_another_provider_is_on() {
        let problem = problem_of(&tree("documents.test", "nas"), None, &NOWHERE, false).await;

        assert_eq!(
            problem,
            FolderProblem::ShareUnreachable { share: nas_manga() }
        );
    }

    #[tokio::test]
    async fn names_an_android_share_by_its_folder_when_its_provider_has_no_name() {
        let problem = problem_of(&tree("documents.test", ""), None, &NOWHERE, false).await;

        assert_eq!(
            problem,
            FolderProblem::ShareUnreachable {
                share: NetworkShare {
                    server: "manga".to_owned(),
                    name: "manga".to_owned(),
                }
            }
        );
    }

    const DEVICE_PROVIDERS: [&str; 3] = [
        "com.android.externalstorage.documents",
        "com.android.providers.downloads.documents",
        "com.android.providers.media.documents",
    ];

    async fn problems_on_the_device(standing: Option<TreeStanding>) -> [FolderProblem; 3] {
        let ask: AskTreeStanding = Arc::new(move |_| standing);
        let places = Places {
            shares: &NoShares,
            trees: Some(&ask),
        };
        let [storage, downloads, media] = DEVICE_PROVIDERS.map(|provider| tree(provider, ""));
        [
            problem_of(&storage, None, &places, false).await,
            problem_of(&downloads, None, &places, false).await,
            problem_of(&media, None, &places, false).await,
        ]
    }

    #[tokio::test]
    async fn says_android_took_away_a_folder_whose_grant_is_gone_from_a_mounted_volume() {
        let problems = problems_on_the_device(Some(TreeStanding {
            is_volume_mounted: true,
            is_granted: false,
        }))
        .await;

        assert_eq!(problems, [const { FolderProblem::LostAccess }; 3]);
    }

    #[tokio::test]
    async fn calls_a_folder_still_granted_on_a_mounted_volume_missing() {
        let problems = problems_on_the_device(Some(TreeStanding {
            is_volume_mounted: true,
            is_granted: true,
        }))
        .await;

        assert_eq!(problems, [const { FolderProblem::Missing }; 3]);
    }

    #[tokio::test]
    async fn calls_a_folder_whose_volume_is_out_disconnected_whether_or_not_its_grant_is_held() {
        for is_granted in [true, false] {
            let problems = problems_on_the_device(Some(TreeStanding {
                is_volume_mounted: false,
                is_granted,
            }))
            .await;

            assert_eq!(problems, [const { FolderProblem::DriveDisconnected }; 3]);
        }
    }

    #[tokio::test]
    async fn blames_nothing_for_a_folder_on_the_device_nobody_could_ask_after() {
        let unanswered = problems_on_the_device(None).await;
        let unasked = problem_of(&tree(DEVICE_PROVIDERS[0], ""), None, &NOWHERE, false).await;

        assert_eq!(unanswered, [const { FolderProblem::Missing }; 3]);
        assert_eq!(unasked, FolderProblem::Missing);
    }

    #[tokio::test]
    async fn never_asks_after_a_folder_from_another_provider() {
        let ask: AskTreeStanding = Arc::new(|_| panic!("a cloud folder has no volume"));
        let places = Places {
            shares: &NoShares,
            trees: Some(&ask),
        };

        let problem = problem_of(&tree("documents.test", "nas"), None, &places, false).await;

        assert_eq!(
            problem,
            FolderProblem::ShareUnreachable { share: nas_manga() }
        );
    }

    fn drive(path: &str) -> Option<PathBuf> {
        drive_of(Path::new(path))
    }

    #[test]
    fn finds_the_drive_a_folder_on_a_mounted_drive_sits_on() {
        assert_eq!(
            [
                drive("/Volumes/Archive/Comics"),
                drive("/media/reader/Archive/Comics"),
                drive("/run/media/reader/Archive/Comics"),
                drive("/mnt/archive/Comics"),
            ],
            [
                Some(PathBuf::from("/Volumes/Archive")),
                Some(PathBuf::from("/media/reader/Archive")),
                Some(PathBuf::from("/run/media/reader/Archive")),
                Some(PathBuf::from("/mnt/archive")),
            ]
        );
    }

    #[test]
    fn finds_no_drive_for_a_folder_on_the_main_disk() {
        assert_eq!(
            [
                drive("/home/reader/Comics"),
                drive("/Volumes"),
                drive("/media/reader")
            ],
            [None, None, None]
        );
    }
}
