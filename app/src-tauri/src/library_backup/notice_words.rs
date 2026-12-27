use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;

use crate::ipc_error::IpcError;

/// Everything a notification of backup work can say, in the app's language.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupNoticeWords {
    progress_channel: String,
    results_channel: String,
    getting_file: String,
    restoring: String,
    undoing: String,
    backing_up: String,
    saving_copy: String,
    file_ready: String,
    file_unreadable: String,
    restored: String,
    not_restored: String,
    undone: String,
    not_undone: String,
    backed_up: String,
    not_backed_up: String,
    copy_saved: String,
    copy_not_saved: String,
    stopped: String,
}

/// Keeps the words for Android's side, which cannot look them up and may need them while the app is closed.
#[tauri::command]
#[specta::specta]
pub(crate) async fn remember_backup_notice_words(
    app: AppHandle,
    words: BackupNoticeWords,
) -> Result<(), IpcError> {
    #[cfg(target_os = "android")]
    return crate::notifications::remember_backup_words(&app, Remembering { words }).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, words);
        Err(IpcError::backups_unavailable())
    }
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android shows backup work in notifications")
)]
#[derive(Serialize)]
struct Remembering {
    words: BackupNoticeWords,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_every_word_under_the_name_android_knows_it_by() {
        let names = [
            "progressChannel",
            "resultsChannel",
            "gettingFile",
            "restoring",
            "undoing",
            "backingUp",
            "savingCopy",
            "fileReady",
            "fileUnreadable",
            "restored",
            "notRestored",
            "undone",
            "notUndone",
            "backedUp",
            "notBackedUp",
            "copySaved",
            "copyNotSaved",
            "stopped",
        ];
        let handed = serde_json::Value::Object(
            names
                .into_iter()
                .map(|name| (name.to_owned(), name.into()))
                .collect(),
        );

        let words = serde_json::from_value::<BackupNoticeWords>(handed.clone()).unwrap();

        assert_eq!(
            serde_json::to_value(Remembering { words }).unwrap(),
            serde_json::json!({ "words": handed })
        );
    }
}
