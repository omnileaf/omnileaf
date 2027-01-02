#[cfg(target_os = "android")]
mod android;
#[cfg(unix)]
mod descriptor;
#[cfg(target_os = "android")]
mod direct_calls;
mod document_tree;
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android answers folder calls directly")
)]
mod folder_reply;
mod grants;
#[cfg(any(target_os = "android", target_os = "linux"))]
mod handed_document;
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only the Android plugin sends and answers these")
)]
#[cfg(any(target_os = "android", target_os = "linux"))]
mod handed_messages;
#[cfg(any(target_os = "android", target_os = "linux"))]
mod helper_reads;
#[cfg(not(any(target_os = "android", target_os = "linux")))]
#[path = "no_helper_reads.rs"]
mod helper_reads;
#[cfg(target_os = "ios")]
mod ios;
mod listings;
mod place;
mod questions;
mod reply;
mod streamed_copy;
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only the Android plugin sends and answers these")
)]
mod tree_messages;

#[cfg(target_os = "android")]
pub use android::{FolderAccess, init};
pub use document_tree::{Document, DocumentId, DocumentTree, Documents};
pub use grants::{PersistedGrant, grants_to_release};
#[cfg(any(target_os = "android", target_os = "linux"))]
pub use handed_document::{DocumentUri, HandedCopies, HandedDocument};
#[cfg(target_os = "ios")]
pub use ios::{FolderAccess, HandOverScreen, init};
pub use reply::{HandOver, PickedFolder, ReopenedFolder};
pub use tree_messages::{FolderToWrite, LinkedBefore};
