use std::path::{Path, PathBuf};

use crate::catalog::{AndroidTree, RootLocator};

pub const PLACE_SEPARATOR: &str = " › ";

/// The folder a library folder names, which for an Android tree is its name alone.
#[must_use]
pub fn root_folder(locator: &RootLocator) -> PathBuf {
    match locator {
        RootLocator::Path(folder) | RootLocator::AppleBookmark { path: folder, .. } => {
            folder.clone()
        }
        RootLocator::AndroidTree(tree) => PathBuf::from(tree.name()),
    }
}

#[must_use]
pub fn folder_name(folder: &Path) -> String {
    folder.file_name().map_or_else(
        || folder.display().to_string(),
        |name| name.to_string_lossy().into_owned(),
    )
}

#[must_use]
pub fn shown_root_name(locator: &RootLocator) -> String {
    folder_name(&root_folder(locator))
}

#[must_use]
pub fn shown_root_location(locator: &RootLocator) -> String {
    match locator {
        RootLocator::Path(path) | RootLocator::AppleBookmark { path, .. } => {
            path.display().to_string()
        }
        RootLocator::AndroidTree(tree) => shown_tree_location(tree),
    }
}

#[must_use]
pub fn shown_tree_location(tree: &AndroidTree) -> String {
    match tree.place() {
        "" => tree.name().to_owned(),
        place => format!("{place}{PLACE_SEPARATOR}{}", tree.name()),
    }
}
