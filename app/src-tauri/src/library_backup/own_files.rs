//! What backup work reads and writes itself, away from the runtime's own threads: the one it kept waiting could be the one about to tell how the work goes, or to hear it cancelled.

use std::{panic::resume_unwind, path::Path};

use omnileaf_backup_job::{ChosenFolder, KeptBackup, RecentId, RecentKind};
use omnileaf_engine::read_home_tree;

use super::SafetyCopyId;

/// Where the system's Open picker starts: the folder chosen for backups, or the home folder.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct PickerStart {
    pub(super) tree: Option<String>,
    pub(super) is_chosen: bool,
}

/// Does `work`, which may wait for storage or for the Android side, on a thread kept for waiting, and panics if it does.
pub(super) async fn off_the_runtime<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> T {
    tokio::task::spawn_blocking(work)
        .await
        .unwrap_or_else(|stopped| resume_unwind(stopped.into_panic()))
}

pub(super) async fn recorded(
    data_folder: &Path,
    id: &RecentId,
) -> Option<(KeptBackup, RecentKind)> {
    let (folder, id) = (data_folder.to_owned(), id.clone());
    off_the_runtime(move || omnileaf_backup_job::recorded_with_kind(&folder, &id)).await
}

pub(super) async fn recorded_safety_copy(
    data_folder: &Path,
    copy: &SafetyCopyId,
) -> Option<KeptBackup> {
    let (folder, copy) = (data_folder.to_owned(), copy.clone());
    off_the_runtime(move || {
        omnileaf_backup_job::recorded_safety_copy(&folder, &copy.id, &copy.digest)
    })
    .await
}

pub(super) async fn picker_start(data_folder: &Path) -> PickerStart {
    let folder = data_folder.to_owned();
    off_the_runtime(move || {
        let chosen = ChosenFolder::read(&folder).map(|chosen| chosen.tree);
        PickerStart {
            is_chosen: chosen.is_some(),
            tree: chosen.or_else(|| read_home_tree(&folder).ok().flatten()),
        }
    })
    .await
}

#[cfg(test)]
#[cfg(target_os = "linux")]
mod tests {
    use omnileaf_backup_job::BackupPlace;
    use omnileaf_testkit::ScratchFolder;
    use serde_json::json;

    use super::{
        super::held_file::{HeldFile, OneWorker},
        *,
    };

    const RECORD: &str = "automatic-backup-record.json";

    fn id_of(file: &str) -> RecentId {
        RecentId {
            place: BackupPlace::InsideApp,
            file: file.to_owned(),
        }
    }

    fn record() -> Vec<u8> {
        let kept = |file: &str, digest: &str| json!({ "place": "insideApp", "folder": null, "file": file, "atMs": 1, "digest": digest });
        json!({ "written": [kept("daily", "d1")], "beforeRestore": [kept("before", "d2")] })
            .to_string()
            .into_bytes()
    }

    /// Whether the runtime's one worker was free while `asking` waited for the file named `name`, and what it answered once that held `bytes`.
    fn asked_while_held<Asking, Answer>(
        name: &str,
        bytes: &[u8],
        asking: impl FnOnce(std::path::PathBuf) -> Asking,
    ) -> (bool, Answer)
    where
        Asking: Future<Output = Answer> + Send + 'static,
        Answer: Send + 'static,
    {
        let data = ScratchFolder::new("backup-own-files-held");
        let held = HeldFile::at(data.path().join(name));
        let worker = OneWorker::new();

        let answer = worker.run(asking(data.path().to_owned()));
        let reader = held.until_read();
        let is_free = worker.is_free();
        reader.answer(bytes);

        (is_free, answer.wait().unwrap())
    }

    #[test]
    fn looking_up_a_recent_backup_keeps_nothing_else_waiting() {
        let (is_free, recorded) = asked_while_held(RECORD, &record(), |folder| async move {
            recorded(&folder, &id_of("daily")).await
        });

        assert!(is_free);
        let (kept, kind) = recorded.unwrap();
        assert_eq!((kept.file.as_str(), kind), ("daily", RecentKind::Automatic));
    }

    #[test]
    fn looking_up_a_safety_copy_keeps_nothing_else_waiting() {
        let (is_free, kept) = asked_while_held(RECORD, &record(), |folder| async move {
            let copy = SafetyCopyId {
                id: id_of("before"),
                digest: "d2".to_owned(),
            };
            recorded_safety_copy(&folder, &copy).await
        });

        assert!(is_free);
        assert_eq!(kept.unwrap().file, "before");
    }

    #[test]
    fn finding_where_the_picker_starts_keeps_nothing_else_waiting() {
        let chosen =
            json!({ "tree": "content://documents.test/tree/backups", "location": "Backups" })
                .to_string();

        let (is_free, start) = asked_while_held(
            "backups-folder.json",
            chosen.as_bytes(),
            |folder| async move { picker_start(&folder).await },
        );

        assert!(is_free);
        assert_eq!(
            start,
            PickerStart {
                tree: Some("content://documents.test/tree/backups".to_owned()),
                is_chosen: true,
            }
        );
    }

    #[tokio::test]
    #[should_panic(expected = "broke while it waited")]
    async fn work_that_panics_panics_where_it_was_asked_for() {
        off_the_runtime(|| panic!("broke while it waited")).await;
    }
}
