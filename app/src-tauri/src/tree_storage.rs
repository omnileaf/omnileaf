use std::{path::Path, sync::Arc};

use omnileaf_engine::{AndroidTree, Library, describe_error};
use omnileaf_folder_access::{DocumentTree, FolderAccess};
use tauri::{AppHandle, Manager, Wry};

use crate::{document_handover::HandedDocumentCopies, own_places::cache_folder};

const STREAMED_COPIES_FOLDER: &str = "streamed-documents";
const HANDED_COPIES_FOLDER: &str = "handed-documents";

pub(crate) fn read_trees(app: &AppHandle, library: Library, data_dir: Option<&Path>) -> Library {
    let cache = match cache_folder(app, data_dir) {
        Ok(cache) => cache,
        Err(error) => {
            tracing::error!(
                error = %describe_error(&error),
                "find the cache folder, so Android folders stay unreachable"
            );
            return library;
        }
    };
    let access = app.state::<FolderAccess<Wry>>().inner().clone();
    app.manage(HandedDocumentCopies::in_folder(
        cache.join(HANDED_COPIES_FOLDER),
    ));
    let copies = cache.join(STREAMED_COPIES_FOLDER);
    let (kept_access, kept_copies) = (access.clone(), copies.clone());
    let asked = access.clone();
    library
        .reading_trees_with(Arc::new(move |tree: &AndroidTree| {
            Arc::new(DocumentTree::new(access.clone(), tree, copies.clone()))
        }))
        .keeping_trees_with(Arc::new(move |tree: &AndroidTree| {
            Arc::new(DocumentTree::kept(
                kept_access.clone(),
                tree,
                kept_copies.clone(),
            ))
        }))
        .asking_after_trees_with(Arc::new(move |tree: &AndroidTree| {
            asked
                .standing(tree.uri())
                .inspect_err(|error| {
                    tracing::warn!(
                        error = %describe_error(error),
                        "ask Android how a folder stands"
                    );
                })
                .ok()
        }))
}
