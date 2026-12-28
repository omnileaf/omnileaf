use std::{
    ffi::OsStr,
    path::{Component, MAIN_SEPARATOR_STR, Path, PathBuf},
};

use omnileaf_db::{
    catalog::{
        LibraryRoot, RootId, RootLocator, hidden_series_count, root_looks_empty, root_share,
    },
    rusqlite::Connection,
};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

use crate::{
    LibraryFolder, NetworkShare, ShareAddress, ShareLookup, ShareSignIn, TreeStanding,
    UnreachableShare,
    network_share::{share_of_tree, unreachable_share_of},
    tree_standing::{AskedTree, TreeStandings},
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
    pub(crate) trees: &'a TreeStandings,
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

    /// Gives the folder's id the first time it is asked while the folder waits to be read again.
    pub(crate) async fn into_newly_waiting(self, trees: &TreeStandings) -> Option<RootId> {
        let RootLocator::AndroidTree(tree) = &self.root.locator else {
            return None;
        };
        if self.looks_empty || share_of_tree(tree).is_some() {
            return None;
        }
        trees
            .name_waiting(self.root.id, tree)
            .await
            .then_some(self.root.id)
    }

    /// Gives nothing for a folder that is only waiting to be read again.
    pub(crate) async fn into_missing_folder(
        self,
        places: &Places<'_, impl ShareLookup>,
    ) -> Option<MissingFolder> {
        let problem =
            problem_of(&self.root, self.remembered_share, places, self.looks_empty).await?;
        Some(MissingFolder {
            is_shown_anyway: self.root.shows_while_missing,
            folder: LibraryFolder::from(self.root),
            problem,
            hidden_series: self.hidden_series,
        })
    }
}

async fn problem_of(
    root: &LibraryRoot,
    remembered: Option<ShareAddress>,
    places: &Places<'_, impl ShareLookup>,
    looks_empty: bool,
) -> Option<FolderProblem> {
    match &root.locator {
        RootLocator::AndroidTree(tree) => {
            if looks_empty {
                return Some(FolderProblem::LooksEmpty);
            }
            match share_of_tree(tree) {
                Some(share) => Some(FolderProblem::ShareUnreachable { share }),
                None => problem_of_device_tree(&places.trees.of(root.id, tree).await),
            }
        }
        RootLocator::Path(path) | RootLocator::AppleBookmark { path, .. } => {
            Some(problem_of_path(path, remembered, places.shares, looks_empty).await)
        }
    }
}

async fn problem_of_path(
    path: &Path,
    remembered: Option<ShareAddress>,
    shares: &impl ShareLookup,
    looks_empty: bool,
) -> FolderProblem {
    if let Some(unreachable) = unreachable_share_of(path, remembered, shares).await {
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

/// A tree nobody could say anything of is called missing, whose words claim no cause, and one that is mounted and granted only once a scan failed to read it so.
fn problem_of_device_tree(asked: &AskedTree) -> Option<FolderProblem> {
    if asked.is_waiting() {
        return None;
    }
    Some(match asked.standing {
        Some(TreeStanding {
            is_volume_mounted: false,
            ..
        }) => FolderProblem::DriveDisconnected,
        Some(TreeStanding {
            is_granted: false, ..
        }) => FolderProblem::LostAccess,
        Some(_) | None => FolderProblem::Missing,
    })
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
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
    };

    use omnileaf_db::catalog::{AndroidTree, RootId, RootKind, TreeUri};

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

    async fn problem_at(
        locator: RootLocator,
        places: &Places<'_, impl ShareLookup>,
        looks_empty: bool,
    ) -> Option<FolderProblem> {
        let root = LibraryRoot {
            id: RootId::OUTSIDE_THE_LIBRARY,
            kind: RootKind::Linked,
            locator,
            added_at_ms: 0,
            unavailable_since_ms: Some(0),
            shows_while_missing: false,
        };
        problem_of(&root, None, places, looks_empty).await
    }

    async fn problem_with(
        locator: RootLocator,
        shares: &impl ShareLookup,
        looks_empty: bool,
    ) -> FolderProblem {
        let trees = TreeStandings::default();
        problem_at(
            locator,
            &Places {
                shares,
                trees: &trees,
            },
            looks_empty,
        )
        .await
        .unwrap()
    }

    fn folder() -> RootLocator {
        RootLocator::Path(PathBuf::from("/home/reader/Manga"))
    }

    #[tokio::test]
    async fn asks_to_sign_in_to_an_unreachable_share_the_system_signs_in_to() {
        let address = ShareAddress::new("smb://nas.test/manga".to_owned());

        let problem = problem_with(
            folder(),
            &UnreachableAt(ShareSignIn::System(address)),
            false,
        )
        .await;

        assert_eq!(problem, FolderProblem::NeedsSignIn { share: nas_manga() });
    }

    #[tokio::test]
    async fn asks_to_mount_again_an_unreachable_share_the_system_mounts() {
        let problem = problem_with(
            folder(),
            &UnreachableAt(ShareSignIn::MountedBySystem),
            false,
        )
        .await;

        assert_eq!(problem, FolderProblem::NeedsMounting { share: nas_manga() });
    }

    #[tokio::test]
    async fn calls_a_folder_that_reads_empty_on_no_share_looking_empty() {
        let problem = problem_with(folder(), &NoShares, true).await;

        assert_eq!(problem, FolderProblem::LooksEmpty);
    }

    #[tokio::test]
    async fn keeps_a_share_problem_ahead_of_looking_empty() {
        let problem =
            problem_with(folder(), &UnreachableAt(ShareSignIn::MountedBySystem), true).await;

        assert_eq!(problem, FolderProblem::NeedsMounting { share: nas_manga() });
    }

    #[tokio::test]
    async fn calls_an_android_folder_that_reads_empty_looking_empty() {
        let problem = problem_with(tree("documents.test", "nas"), &NoShares, true).await;

        assert_eq!(problem, FolderProblem::LooksEmpty);
    }

    #[tokio::test]
    async fn calls_a_folder_on_no_share_and_no_drive_missing() {
        let problem = problem_with(folder(), &NoShares, false).await;

        assert_eq!(problem, FolderProblem::Missing);
    }

    #[tokio::test]
    async fn names_the_share_an_android_folder_from_another_provider_is_on() {
        let problem = problem_with(tree("documents.test", "nas"), &NoShares, false).await;

        assert_eq!(
            problem,
            FolderProblem::ShareUnreachable { share: nas_manga() }
        );
    }

    #[tokio::test]
    async fn names_an_android_share_by_its_folder_when_its_provider_has_no_name() {
        let problem = problem_with(tree("documents.test", ""), &NoShares, false).await;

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

    const HELD: TreeStanding = TreeStanding {
        is_volume_mounted: true,
        is_granted: true,
        is_there: true,
    };

    #[derive(Clone, Copy)]
    enum Scan {
        NotYet,
        Failed,
    }

    async fn problems_on_the_device(
        standing: Option<TreeStanding>,
        scan: Scan,
    ) -> [Option<FolderProblem>; 3] {
        let trees = TreeStandings::asking_with(Arc::new(move |_| standing));
        let places = Places {
            shares: &NoShares,
            trees: &trees,
        };
        let mut problems = [const { None }; 3];
        for (problem, provider) in problems.iter_mut().zip(DEVICE_PROVIDERS) {
            trees.forget_failed_scan(RootId::OUTSIDE_THE_LIBRARY);
            let locator = tree(provider, "");
            if let (Scan::Failed, RootLocator::AndroidTree(tree)) = (scan, &locator) {
                trees
                    .note_failed_scan(RootId::OUTSIDE_THE_LIBRARY, tree, standing)
                    .await;
            }
            *problem = problem_at(locator, &places, false).await;
        }
        problems
    }

    #[tokio::test]
    async fn says_at_once_android_took_away_a_folder_whose_grant_is_gone_from_a_mounted_volume() {
        let refused = Some(TreeStanding {
            is_granted: false,
            is_there: false,
            ..HELD
        });
        for scan in [Scan::NotYet, Scan::Failed] {
            let problems = problems_on_the_device(refused, scan).await;

            assert_eq!(problems, [const { Some(FolderProblem::LostAccess) }; 3]);
        }
    }

    #[tokio::test]
    async fn calls_a_folder_still_granted_on_a_mounted_volume_missing_once_a_scan_failed_to_read_it()
     {
        let waiting = problems_on_the_device(Some(HELD), Scan::NotYet).await;
        let looked_for = problems_on_the_device(Some(HELD), Scan::Failed).await;

        assert_eq!(waiting, [const { None }; 3]);
        assert_eq!(looked_for, [const { Some(FolderProblem::Missing) }; 3]);
    }

    #[tokio::test]
    async fn says_at_once_a_folder_whose_volume_is_out_is_disconnected_with_or_without_its_grant() {
        for is_granted in [true, false] {
            let out = Some(TreeStanding {
                is_volume_mounted: false,
                is_granted,
                is_there: false,
            });
            for scan in [Scan::NotYet, Scan::Failed] {
                let problems = problems_on_the_device(out, scan).await;

                assert_eq!(
                    problems,
                    [const { Some(FolderProblem::DriveDisconnected) }; 3]
                );
            }
        }
    }

    #[tokio::test]
    async fn blames_nothing_for_a_folder_on_the_device_nobody_could_ask_after() {
        let unanswered = problems_on_the_device(None, Scan::NotYet).await;
        let unasked = problem_with(tree(DEVICE_PROVIDERS[0], ""), &NoShares, false).await;

        assert_eq!(unanswered, [const { Some(FolderProblem::Missing) }; 3]);
        assert_eq!(unasked, FolderProblem::Missing);
    }

    #[tokio::test]
    async fn never_asks_after_a_folder_from_another_provider() {
        let asked = Arc::new(AtomicUsize::new(0));
        let asks = Arc::clone(&asked);
        let trees = TreeStandings::asking_with(Arc::new(move |_| {
            asks.fetch_add(1, Ordering::SeqCst);
            None
        }));
        let places = Places {
            shares: &NoShares,
            trees: &trees,
        };
        let cloud = tree("documents.test", "nas");
        let RootLocator::AndroidTree(cloud_tree) = &cloud else {
            unreachable!("the cloud folder is an Android tree")
        };

        let has_another_cause = trees
            .note_failed_scan(RootId::OUTSIDE_THE_LIBRARY, cloud_tree, None)
            .await;
        let problem = problem_at(cloud, &places, false).await;

        assert_eq!(
            problem,
            Some(FolderProblem::ShareUnreachable { share: nas_manga() })
        );
        assert!(!has_another_cause);
        assert_eq!(asked.load(Ordering::SeqCst), 0);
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
