use std::{path::Path, sync::Arc};

use omnileaf_db::catalog::{AndroidTree, RootLocator, share_host_and_path, share_server};
use serde::Serialize;
use specta::Type;
use tokio::task::spawn_blocking;

const SHARE_SEPARATOR: char = '/';
const SOURCE_SEPARATORS: [char; 2] = ['/', '\\'];
const CONTENT_SCHEME: &str = "content://";
const ANDROID_DEVICE_PROVIDERS: [&str; 3] = [
    "com.android.externalstorage.documents",
    "com.android.providers.downloads.documents",
    "com.android.providers.media.documents",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NetworkShare {
    pub server: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UnreachableShare {
    pub share: NetworkShare,
    pub sign_in: ShareSignIn,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ShareSignIn {
    System(ShareAddress),
    MountedBySystem,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShareAddress(String);

pub trait ShareLookup: Send + Sync {
    fn unreachable_share(
        &self,
        folder: &Path,
    ) -> impl Future<Output = Option<UnreachableShare>> + Send;
}

impl ShareAddress {
    #[must_use]
    pub fn new(address: String) -> Self {
        Self(address)
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl NetworkShare {
    pub(crate) fn on(server: &str, path: &str) -> Self {
        let server = share_server(server);
        let folders: Vec<&str> = path
            .split(SOURCE_SEPARATORS)
            .filter(|folder| !folder.is_empty())
            .collect();
        let name = if folders.is_empty() {
            server.to_owned()
        } else {
            format!("{server}{SHARE_SEPARATOR}{}", folders.join("/"))
        };
        Self {
            server: server.to_owned(),
            name,
        }
    }

    pub(crate) fn from_mount_source(source: &str) -> Self {
        let (host, path) = share_host_and_path(source);
        Self::on(host, path)
    }

    pub(crate) fn from_mount_point(point: &Path) -> Self {
        Self {
            server: point
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            name: point.display().to_string(),
        }
    }
}

pub(crate) async fn unreachable_share_of(
    folder: &Path,
    remembered: Option<ShareAddress>,
    shares: &impl ShareLookup,
) -> Option<UnreachableShare> {
    if let Some(unreachable) = shares.unreachable_share(folder).await {
        return Some(unreachable);
    }
    let address = remembered?;
    let folder = folder.to_path_buf();
    let is_reachable = spawn_blocking(move || folder.try_exists().unwrap_or(false))
        .await
        .unwrap_or(false);
    (!is_reachable).then(|| UnreachableShare {
        share: NetworkShare::from_mount_source(address.as_str()),
        sign_in: ShareSignIn::System(address),
    })
}

/// A cloud app may fetch a whole file as soon as it is opened, and Files on iOS offers cloud folders too.
pub(crate) fn may_be_in_a_cloud(root: &RootLocator) -> bool {
    match root {
        RootLocator::Path(_) => false,
        RootLocator::AppleBookmark { .. } => true,
        RootLocator::AndroidTree(tree) => !provider_of(tree).is_some_and(is_on_device),
    }
}

/// The app that answers every read of the files in a folder of its own, which may fall silent, unlike the device.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct CloudApp(Arc<str>);

impl CloudApp {
    pub(crate) fn behind(root: &RootLocator) -> Option<Self> {
        match root {
            RootLocator::Path(_) | RootLocator::AppleBookmark { .. } => None,
            RootLocator::AndroidTree(tree) => provider_of(tree)
                .filter(|provider| !is_on_device(provider))
                .map(|provider| Self(provider.into())),
        }
    }
}

fn provider_of(tree: &AndroidTree) -> Option<&str> {
    tree.uri()
        .as_str()
        .strip_prefix(CONTENT_SCHEME)?
        .split(SHARE_SEPARATOR)
        .next()
}

fn is_on_device(provider: &str) -> bool {
    ANDROID_DEVICE_PROVIDERS.contains(&provider)
}

pub(crate) fn share_of_tree(tree: &AndroidTree) -> Option<NetworkShare> {
    if is_on_device(provider_of(tree)?) {
        return None;
    }
    Some(match tree.place() {
        "" => NetworkShare {
            server: tree.name().to_owned(),
            name: tree.name().to_owned(),
        },
        place => NetworkShare::on(place, tree.name()),
    })
}

#[cfg(test)]
mod tests {
    use omnileaf_db::catalog::{AppleBookmark, TreeUri};

    use super::*;

    fn tree_from(provider: &str) -> RootLocator {
        let uri = TreeUri::parse(format!("content://{provider}/tree/primary%3AComics"));
        let tree = AndroidTree::new(uri.unwrap(), "Comics".to_owned(), String::new());
        RootLocator::AndroidTree(tree.unwrap())
    }

    #[test]
    fn tells_one_cloud_app_from_another_and_from_the_device() {
        for provider in ANDROID_DEVICE_PROVIDERS {
            assert_eq!(CloudApp::behind(&tree_from(provider)), None, "{provider}");
        }
        assert_eq!(
            CloudApp::behind(&RootLocator::Path("/mnt/nas".into())),
            None
        );
        let app = CloudApp::behind(&tree_from("com.example.cloud.documents"));
        assert!(app.is_some());
        assert_eq!(
            app,
            CloudApp::behind(&tree_from("com.example.cloud.documents"))
        );
        assert_ne!(
            app,
            CloudApp::behind(&tree_from("com.example.drive.documents"))
        );
    }

    #[test]
    fn takes_only_the_devices_own_providers_and_plain_paths_to_be_outside_a_cloud() {
        for provider in ANDROID_DEVICE_PROVIDERS {
            assert!(!may_be_in_a_cloud(&tree_from(provider)), "{provider}");
        }
        assert!(!may_be_in_a_cloud(&RootLocator::Path("/mnt/nas".into())));
        assert!(may_be_in_a_cloud(&tree_from("com.example.cloud.documents")));
        assert!(may_be_in_a_cloud(&RootLocator::AppleBookmark {
            path: "/private/var/mobile/Comics".into(),
            bookmark: AppleBookmark::new(b"bookmark".to_vec()),
        }));
    }

    fn named(source: &str) -> (String, String) {
        let share = NetworkShare::from_mount_source(source);
        (share.server, share.name)
    }

    fn pair(server: &str, name: &str) -> (String, String) {
        (server.to_owned(), name.to_owned())
    }

    #[test]
    fn names_a_samba_share_by_its_server_and_share() {
        assert_eq!(named("//nas/manga"), pair("nas", "nas/manga"));
        assert_eq!(named(r"\\nas\manga"), pair("nas", "nas/manga"));
    }

    #[test]
    fn names_an_nfs_or_ssh_export_by_its_host_and_path() {
        assert_eq!(named("nas:/export/manga"), pair("nas", "nas/export/manga"));
        assert_eq!(named("kai@nas:/books"), pair("nas", "nas/books"));
    }

    #[test]
    fn names_a_web_folder_by_its_host_and_path_without_scheme_or_port() {
        assert_eq!(
            named("https://dav.example.test:8443/manga/"),
            pair("dav.example.test", "dav.example.test/manga")
        );
    }

    #[test]
    fn names_a_server_found_on_the_local_network_without_its_service() {
        assert_eq!(
            named("smb://kai@nas._smb._tcp.test/manga"),
            pair("nas", "nas/manga")
        );
    }

    #[test]
    fn names_a_share_mounted_by_an_automounter_by_its_mount_point() {
        let share = NetworkShare::from_mount_point(Path::new("/mnt/nas"));

        assert_eq!((share.server, share.name), pair("nas", "/mnt/nas"));
    }

    #[test]
    fn names_a_share_on_a_server_by_both() {
        let share = NetworkShare::on("nas", "manga");

        assert_eq!((share.server, share.name), pair("nas", "nas/manga"));
    }
}
