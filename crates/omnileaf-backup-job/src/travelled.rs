use std::path::Path;

use omnileaf_engine::LibraryBackup;

use crate::{
    BackupPlace, BackupRecord, KeptBackup,
    folder::{BackupFolder, PRIVATE_FOLDER, PathFolder},
    names::{is_before_restore_name, is_named_by_the_app},
    record::digest_of,
};

/// Records the whole backups in the app's own folder that no record lists, as a transfer to a new phone brings them without the record, each by the date and device it names, and as older than any this install wrote; every other file there is left alone and unlisted. The caller holds the folder steps.
pub(crate) fn adopt_travelled(data_folder: &Path) {
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    if !private.0.is_dir() {
        return;
    }
    let mut record = BackupRecord::read(data_folder);
    let mut found: Vec<KeptBackup> = private
        .files()
        .unwrap_or_default()
        .into_iter()
        .filter(|file| !file.is_folder && !record.lists_inside(&file.name))
        .filter_map(|file| whole_backup(&private, file.name))
        .collect();
    if found.is_empty() {
        return;
    }
    found.sort_unstable_by(|left, right| (left.at_ms, &left.file).cmp(&(right.at_ms, &right.file)));
    let (before_restore, automatic): (Vec<_>, Vec<_>) = found
        .into_iter()
        .partition(|kept| is_before_restore_name(&kept.file));
    record.written.splice(0..0, automatic);
    record.before_restore.splice(0..0, before_restore);
    drop(record.save(data_folder));
}

fn whole_backup(private: &PathFolder, file: String) -> Option<KeptBackup> {
    if !is_named_by_the_app(&file) {
        return None;
    }
    let bytes = private.read(&file, u64::MAX).ok()?;
    let made = LibraryBackup::parse(&bytes).ok()?.preview();
    Some(KeptBackup {
        place: BackupPlace::InsideApp,
        folder: None,
        file,
        at_ms: made.made_at_ms?,
        device: made.device,
        size: Some(bytes.len() as u64),
        digest: Some(digest_of(&bytes)),
        travelled: true,
        begun_ms: None,
    })
}
