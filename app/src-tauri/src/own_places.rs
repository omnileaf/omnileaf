#![expect(
    clippy::disallowed_methods,
    reason = "every folder of the app's own is found here, beside the list that keeps the library out of it"
)]

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use omnileaf_engine::{BACKUP_FOLDER, OwnPlaces, Platform};
use tauri::{Manager, Runtime};

const CACHE_FOLDER: &str = "cache";
const REPORTS_FOLDER: &str = "Reports";

/// `WebKitGTK` keeps the webview's data and cache in these entries of the app's local data folder, which on Linux is also the library's home.
const WEBKIT_GTK_ENTRIES: [&str; 12] = [
    "applications",
    "CacheStorage",
    "cookies",
    "databases",
    "deviceidhashsalts",
    "hsts-storage.sqlite",
    "itp",
    "localstorage",
    "mediakeys",
    "serviceworkers",
    "storage",
    "WebKitCache",
];

#[derive(Debug)]
struct AppFolders {
    data: PathBuf,
    data_without_override: PathBuf,
    local: PathBuf,
    cache: PathBuf,
}

/// On a computer the reader's books may lie beside what is written here, so every new folder in it belongs in `own_places_on` too.
pub(crate) fn data_folder<R: Runtime>(
    app: &impl Manager<R>,
    data_dir: Option<&Path>,
) -> tauri::Result<PathBuf> {
    data_dir.map_or_else(|| app.path().app_data_dir(), |folder| Ok(folder.to_owned()))
}

pub(crate) fn cache_folder<R: Runtime>(
    app: &impl Manager<R>,
    data_dir: Option<&Path>,
) -> tauri::Result<PathBuf> {
    data_dir.map_or_else(
        || app.path().app_cache_dir(),
        |folder| Ok(folder.join(CACHE_FOLDER)),
    )
}

pub(crate) fn local_folder<R: Runtime>(app: &impl Manager<R>) -> tauri::Result<PathBuf> {
    app.path().app_local_data_dir()
}

/// The Files app shows the app's documents folder as On My iPhone › Omnileaf.
#[cfg(target_os = "ios")]
pub(crate) fn documents_folder<R: Runtime>(app: &impl Manager<R>) -> tauri::Result<PathBuf> {
    app.path().document_dir()
}

#[cfg(target_os = "ios")]
pub(crate) fn reports_folder<R: Runtime>(app: &impl Manager<R>) -> tauri::Result<PathBuf> {
    Ok(documents_folder(app)?.join(REPORTS_FOLDER))
}

pub(crate) fn own_places<R: Runtime>(
    app: &impl Manager<R>,
    data_dir: Option<&Path>,
    home: &Path,
) -> tauri::Result<OwnPlaces> {
    let folders = AppFolders {
        data: data_folder(app, data_dir)?,
        data_without_override: data_folder(app, None)?,
        local: local_folder(app)?,
        cache: cache_folder(app, data_dir)?,
    };
    Ok(folders.own_places_on(Platform::CURRENT, home))
}

impl AppFolders {
    fn own_places_on(self, platform: Platform, home: &Path) -> OwnPlaces {
        let backups = self.data.join(BACKUP_FOLDER);
        let books = [home.to_owned(), self.data.clone()];
        match platform {
            Platform::Android => {
                OwnPlaces::new(vec![self.data, self.local, self.cache], Vec::new())
            }
            Platform::Ios => OwnPlaces::new(
                holding_none_of(vec![self.data, self.local, self.cache], &books[..1]),
                vec![home.join(BACKUP_FOLDER), home.join(REPORTS_FOLDER)],
            ),
            Platform::Linux => {
                let mut beside_books = vec![backups];
                beside_books.extend(WEBKIT_GTK_ENTRIES.map(|entry| self.local.join(entry)));
                OwnPlaces::new(holding_none_of(vec![self.cache], &books), beside_books)
            }
            Platform::Macos | Platform::Windows => {
                let mut private = vec![self.cache];
                if self.local != self.data_without_override {
                    private.push(self.local);
                }
                OwnPlaces::new(holding_none_of(private, &books), vec![backups])
            }
        }
    }
}

/// A system set up to keep its caches with its data would otherwise have the reader's own books taken for the app's.
fn holding_none_of(mut private: Vec<PathBuf>, books: &[PathBuf]) -> Vec<PathBuf> {
    private.retain(|own| {
        !books
            .iter()
            .any(|books| resolved(books).starts_with(resolved(own)) || books.starts_with(own))
    });
    private
}

fn resolved(folder: &Path) -> PathBuf {
    fs::canonicalize(folder).unwrap_or_else(|_: io::Error| folder.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DATA: &str = "/data/app.omnileaf";
    const LOCAL: &str = "/local/app.omnileaf";
    const CACHE: &str = "/caches/app.omnileaf";
    const HOME: &str = "/books/Comics";

    fn folders(data: &str, local: &str, cache: &str) -> AppFolders {
        AppFolders {
            data: data.into(),
            data_without_override: data.into(),
            local: local.into(),
            cache: cache.into(),
        }
    }

    fn places(private: &[&str], beside_books: &[&str]) -> OwnPlaces {
        let paths = |folders: &[&str]| folders.iter().map(PathBuf::from).collect();
        OwnPlaces::new(paths(private), paths(beside_books))
    }

    #[test]
    fn keeps_all_of_an_android_apps_storage_out_of_the_library() {
        let cache = "/data/app.omnileaf/cache";

        let own = folders(DATA, DATA, cache).own_places_on(Platform::Android, Path::new(DATA));

        assert_eq!(own, places(&[DATA, DATA, cache], &[]));
    }

    #[test]
    fn keeps_the_folders_made_in_the_files_app_out_of_the_library_on_ios() {
        let documents = "/container/Documents";

        let own = folders(DATA, DATA, CACHE).own_places_on(Platform::Ios, Path::new(documents));

        assert_eq!(
            own,
            places(
                &[DATA, DATA, CACHE],
                &[
                    "/container/Documents/backups",
                    "/container/Documents/Reports"
                ]
            )
        );
    }

    #[test]
    fn keeps_the_webviews_folders_out_of_the_home_folder_they_share_on_linux() {
        let own = folders(DATA, DATA, CACHE).own_places_on(Platform::Linux, Path::new(DATA));

        let mut beside_books = vec![format!("{DATA}/backups")];
        beside_books.extend(WEBKIT_GTK_ENTRIES.map(|entry| format!("{DATA}/{entry}")));
        let beside_books: Vec<&str> = beside_books.iter().map(String::as_str).collect();
        assert_eq!(own, places(&[CACHE], &beside_books));
    }

    #[test]
    fn keeps_the_local_data_folder_out_of_the_library_where_it_is_apart_from_the_data() {
        let apart = folders(DATA, LOCAL, LOCAL);
        let together = folders(DATA, DATA, CACHE);

        let on_windows = apart.own_places_on(Platform::Windows, Path::new(HOME));
        let on_macos = together.own_places_on(Platform::Macos, Path::new(DATA));

        let backups = format!("{DATA}/backups");
        assert_eq!(on_windows, places(&[LOCAL, LOCAL], &[&backups]));
        assert_eq!(on_macos, places(&[CACHE], &[&backups]));
    }

    #[test]
    fn never_takes_a_folder_holding_the_readers_books_for_the_apps_on_a_computer() {
        let backups = format!("{DATA}/backups");
        for platform in [Platform::Macos, Platform::Windows] {
            let caches_with_data = folders(DATA, LOCAL, DATA);
            let home_in_local = folders(DATA, LOCAL, CACHE);

            let with_data = caches_with_data.own_places_on(platform, Path::new(HOME));
            let in_local = home_in_local.own_places_on(platform, &Path::new(LOCAL).join("Comics"));

            assert_eq!(with_data, places(&[LOCAL], &[&backups]));
            assert_eq!(in_local, places(&[CACHE], &[&backups]));
        }
    }
}
