use omnileaf_engine::LibraryBackupPreview;
use serde::Serialize;
use specta::Type;
use tauri::WebviewWindow;

#[cfg(target_os = "android")]
pub(crate) use android::plugin;

#[derive(Serialize, Type)]
pub(crate) struct PendingLibraryBackup {
    ticket: String,
    preview: LibraryBackupPreview,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "host bindings include Android failures")
)]
pub(crate) enum LibraryBackupCommandError {
    Unavailable,
    Busy,
    ReadFailed,
    WriteFailed,
    TooLarge,
    InvalidBackup,
    SelectionExpired,
    RestoreFailed,
    BookOpen,
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn export_library_backup(
    window: WebviewWindow,
) -> Result<bool, LibraryBackupCommandError> {
    #[cfg(target_os = "android")]
    return android::export(&window).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = window;
        Err(LibraryBackupCommandError::Unavailable)
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn choose_library_backup(
    window: WebviewWindow,
) -> Result<Option<PendingLibraryBackup>, LibraryBackupCommandError> {
    #[cfg(target_os = "android")]
    return android::choose(&window).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = window;
        Err(LibraryBackupCommandError::Unavailable)
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn confirm_library_backup_restore(
    window: WebviewWindow,
    ticket: String,
) -> Result<(), LibraryBackupCommandError> {
    #[cfg(target_os = "android")]
    return android::confirm(&window, &ticket).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (window, ticket);
        Err(LibraryBackupCommandError::Unavailable)
    }
}

#[tauri::command]
#[specta::specta]
#[cfg_attr(
    target_os = "android",
    expect(
        clippy::needless_pass_by_value,
        reason = "Tauri hands command arguments over by value"
    )
)]
pub(crate) fn discard_library_backup_restore(
    window: WebviewWindow,
    ticket: String,
) -> Result<(), LibraryBackupCommandError> {
    #[cfg(target_os = "android")]
    return android::discard(&window, &ticket);
    #[cfg(not(target_os = "android"))]
    {
        let _ = (window, ticket);
        Err(LibraryBackupCommandError::Unavailable)
    }
}

#[cfg(any(target_os = "android", test))]
mod selection;

#[cfg(target_os = "android")]
mod android;

#[cfg(any(target_os = "android", test))]
#[derive(serde::Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum TransferReply {
    Transferred,
    Cancelled,
    Unavailable,
    TooLarge,
    Failed,
}

#[cfg(any(target_os = "android", test))]
fn transfer_outcome<E>(
    result: &Result<TransferReply, E>,
    exporting: bool,
) -> Result<bool, LibraryBackupCommandError> {
    use LibraryBackupCommandError as Failure;
    match result {
        Ok(TransferReply::Transferred) => Ok(true),
        Ok(TransferReply::Cancelled) => Ok(false),
        Ok(TransferReply::Unavailable) => Err(Failure::Unavailable),
        Ok(TransferReply::TooLarge) => Err(Failure::TooLarge),
        Ok(TransferReply::Failed) | Err(_) if exporting => Err(Failure::WriteFailed),
        Ok(TransferReply::Failed) | Err(_) => Err(Failure::ReadFailed),
    }
}

#[cfg(any(target_os = "android", test))]
fn restore_failure(error: &omnileaf_engine::LibraryError) -> LibraryBackupCommandError {
    if error.is_book_open() {
        LibraryBackupCommandError::BookOpen
    } else {
        LibraryBackupCommandError::RestoreFailed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_android_replies_without_exposing_provider_errors() {
        for (status, expected) in [
            ("transferred", Ok(true)),
            ("cancelled", Ok(false)),
            ("unavailable", Err(LibraryBackupCommandError::Unavailable)),
            ("tooLarge", Err(LibraryBackupCommandError::TooLarge)),
            ("failed", Err(LibraryBackupCommandError::ReadFailed)),
            (
                "anUnknownStatus",
                Err(LibraryBackupCommandError::ReadFailed),
            ),
        ] {
            let reply = serde_json::from_value(serde_json::json!({ "status": status }));
            assert_eq!(transfer_outcome(&reply, false), expected);
        }
        assert_eq!(
            transfer_outcome(&Err::<TransferReply, _>("private provider error"), true),
            Err(LibraryBackupCommandError::WriteFailed)
        );
    }

    #[test]
    fn a_chosen_backup_reaches_the_webview_as_a_ticket_and_four_counts() {
        let pending = PendingLibraryBackup {
            ticket: "ticket".into(),
            preview: LibraryBackupPreview {
                books: 1,
                series: 2,
                bookmarks: 3,
                categories: 4,
            },
        };

        assert_eq!(
            serde_json::to_value(&pending).unwrap(),
            serde_json::json!({
                "ticket": "ticket",
                "preview": { "books": 1, "series": 2, "bookmarks": 3, "categories": 4 },
            })
        );
    }

    #[test]
    fn an_open_book_has_its_own_restore_failure() {
        use omnileaf_engine::LibraryError;
        assert_eq!(
            restore_failure(&LibraryError::from(
                omnileaf_db::Error::PortableBackupReaderOpen
            )),
            LibraryBackupCommandError::BookOpen
        );
        assert_eq!(
            restore_failure(&LibraryError::from(
                omnileaf_db::Error::InvalidPortableBackup
            )),
            LibraryBackupCommandError::RestoreFailed
        );
    }
}
