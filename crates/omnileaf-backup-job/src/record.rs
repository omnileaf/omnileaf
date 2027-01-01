use std::{collections::HashSet, io, path::Path};

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    chosen_folder::{Destination, is_same_folder},
    folder::{BackupFolder, Contents, ListedFile},
    names::{name_of_partial, partial_name},
    saved_file,
    this_install::{file_of_this_install, this_install},
};

const RECORD_FILE: &str = "automatic-backup-record.json";
/// How long after it was begun an unfinished file no folder lists is still looked for.
const LATEST_ARRIVAL_MS: u64 = 24 * 60 * 60 * 1000;

/// What automatic backups last did on this device, for the next run and for the page that tells the person.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupRecord {
    pub last_success: Option<LastSuccess>,
    /// When a run last found the library backed up, by writing a backup or by finding nothing changed since the last one.
    pub checked_at_ms: Option<i64>,
    pub last_failure: Option<LastFailure>,
    /// When a run first tried and failed to back up since the last check, so backups that never succeed still turn late.
    pub attempting_since_ms: Option<i64>,
    /// Why backups go inside the app instead of the folder they are meant for, until a backup reaches that folder again.
    pub folder_problem: Option<FolderProblem>,
    pub history_left_out: Option<HistoryLeftOut>,
    /// How many series' chosen covers the last backup had no room for.
    pub covers_left_out: u32,
    /// The automatic backups this device wrote and still keeps, in the order it wrote them, the only files pruning ever deletes.
    pub written: Vec<KeptBackup>,
    /// Files this device began writing and neither named nor deleted, which a later run deletes.
    pub unfinished: Vec<KeptBackup>,
    /// The copies of the library written just before a restore replaced it, which pruning never deletes.
    pub before_restore: Vec<KeptBackup>,
}

/// A file automatic backups wrote, by the folder it is in and its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptBackup {
    pub place: BackupPlace,
    /// The tree of the home folder whose Backups folder holds it, or of the folder chosen for backups, so a backup is pruned only from the folder it was written to; absent inside the app.
    #[serde(default)]
    pub folder: Option<String>,
    pub file: String,
    pub at_ms: i64,
    /// The device's model when it wrote the file, absent for files recorded before it was kept.
    #[serde(default)]
    pub device: Option<String>,
    /// How many bytes the file was written with, absent for files recorded before it was kept.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    /// The hex digest of those bytes, which tells the file from another saved under its name since, absent for files recorded before it was kept.
    #[serde(
        default,
        alias = "safetyDigest",
        skip_serializing_if = "Option::is_none"
    )]
    pub digest: Option<String>,
    /// Whether another install wrote the file and a transfer brought it here, so no restore of this one takes it for its own copy.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub travelled: bool,
    /// When this device began writing a file it has not finished, absent once it has and for files begun before it was kept.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub begun_ms: Option<i64>,
}

/// What the file under a recorded backup's name turns out to be.
pub(crate) enum Found {
    /// The very bytes the recorded backup was written with.
    AsWritten(Contents),
    /// Another file's, counted up to one byte more than the recorded backup has.
    Another(Contents),
    /// The folder could not read it now, so it may be either.
    Unreadable,
    /// The record predates digests, so nothing tells whose the file is.
    Unidentified,
}

pub(crate) fn digest_of(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}

impl KeptBackup {
    pub fn matches_safety_copy(&self, reader: impl io::Read) -> io::Result<bool> {
        let Some(expected) = &self.digest else {
            return Ok(false);
        };
        let mut digest = blake3::Hasher::new();
        digest.update_reader(reader)?;
        Ok(digest.finalize().to_hex().as_str() == expected)
    }

    /// Whether `files` hold this backup as far as a listing tells: another size gives away nearly every file saved over it, and a size of nothing may only be one the folder does not know.
    pub(crate) fn is_listed_in(&self, files: &[ListedFile]) -> bool {
        files.iter().any(|file| {
            file.name == self.file
                && match (self.size, file.size) {
                    (Some(written), Some(listed)) => listed == written || listed == 0,
                    _ => true,
                }
        })
    }

    /// Whether a run at `now_ms` still waits for this unfinished file to turn up: a documents provider can write or name it long after the run that asked gave up, while the app's own folder does neither late, and the clock may have been set back since.
    pub(crate) fn may_still_arrive(&self, now_ms: i64) -> bool {
        self.folder.is_some()
            && self
                .begun_ms
                .is_some_and(|begun| now_ms.abs_diff(begun) < LATEST_ARRIVAL_MS)
    }

    /// The same backup under the name its file had until it was whole.
    pub(crate) fn partial(&self) -> Self {
        Self {
            file: partial_name(&self.file),
            ..self.clone()
        }
    }

    /// Whether the record tells the backup from another file under its name.
    pub(crate) const fn is_identified(&self) -> bool {
        self.size.is_some() && self.digest.is_some()
    }

    /// Reads the file under this backup's name, since a name alone may by now be a copy the person saved.
    pub(crate) fn find_in(&self, folder: &dyn BackupFolder) -> Found {
        let (Some(size), Some(digest)) = (self.size, &self.digest) else {
            return Found::Unidentified;
        };
        match folder.contents(&self.file, size.saturating_add(1)) {
            Ok(held) if held.digest == *digest => Found::AsWritten(held),
            Ok(held) => Found::Another(held),
            Err(_) => Found::Unreadable,
        }
    }

    /// Whether both record one file, whichever address of its folder each has.
    pub(crate) fn is_the_file_of(&self, other: &Self) -> bool {
        self.lies_with(other) && self.digest == other.digest
    }

    /// Whether both have one name in one folder, whichever address of it each has.
    pub(crate) fn lies_with(&self, other: &Self) -> bool {
        self.file == other.file && is_same_folder(self.address(), other.address())
    }

    fn address(&self) -> (BackupPlace, Option<&str>) {
        (self.place, self.folder.as_deref())
    }

    pub(crate) fn is_in(&self, place: BackupPlace, folder: Option<&str>) -> bool {
        self.place == place && self.folder.as_deref() == folder
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderProblem {
    pub kind: FolderProblemKind,
    pub since_ms: i64,
    /// The home folder or the chosen one the problem was found in, so choosing another one tries it at once; empty when the choice itself was lost.
    pub tree: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FolderProblemKind {
    /// The folder was moved, deleted or its grant revoked, so choosing it again fixes it.
    Unreachable,
    /// The folder's documents provider refuses to open a file for writing or to rename one, so only another folder fixes it.
    CannotHoldBackups,
    /// The app can no longer read which folder was chosen, so only choosing one again fixes it.
    ChoiceLost,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastSuccess {
    pub at_ms: i64,
    pub place: BackupPlace,
    /// The tree of the folder it was written into, absent inside the app and for one recorded before it was kept.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// Where a folder chosen for backups alone was then, which the page tells once backups go elsewhere.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    pub file: String,
    /// The hex digest of the records the backup holds, which the next run compares to tell whether anything changed.
    pub digest: String,
}

impl LastSuccess {
    /// Where it was written, by the backup of its name in `written` when the record is from before folders were kept with it.
    fn address<'record>(
        &'record self,
        written: &'record [KeptBackup],
    ) -> (BackupPlace, Option<&'record str>) {
        let folder = self.folder.as_deref().or_else(|| {
            written
                .iter()
                .rev()
                .find(|kept| kept.place == self.place && kept.file == self.file)
                .and_then(|kept| kept.folder.as_deref())
        });
        (self.place, folder)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum BackupPlace {
    /// The Backups folder inside the person's home folder.
    HomeBackups,
    /// The folder the person chose for backups alone, which holds them directly.
    ChosenFolder,
    /// The app's own `backups` folder, erased with the app.
    InsideApp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LastFailure {
    /// Crosses as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    pub at_ms: i64,
    pub kind: FailureKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FailureKind {
    OutOfSpace,
    Unwritable,
    /// The run stopped on an error of the app's own, its native library failing to load included.
    Crashed,
}

/// Reading sessions the last backup left out to stay within the format's limits, the oldest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryLeftOut {
    /// Crosses as a plain number, which holds every count a backup can leave out exactly.
    #[specta(type = u32)]
    pub sessions: u64,
    /// When the oldest session the backup kept started, crossing as a plain number.
    #[specta(type = Option<i32>)]
    pub kept_from_ms: Option<i64>,
}

impl BackupRecord {
    /// The backups this device wrote into one folder, never another folder's, so files left in an earlier home folder stay with the person.
    pub(crate) fn written_in(
        &self,
        place: BackupPlace,
        folder: Option<&str>,
    ) -> impl Iterator<Item = &KeptBackup> {
        self.written
            .iter()
            .filter(move |kept| kept.is_in(place, folder))
    }

    /// Has the copy of `inside` made as `file` in the folder outside the app take its place, so it keeps its turn to be pruned, with the one inside after it until that is deleted.
    pub(crate) fn moved_out(&mut self, inside: &KeptBackup, to: &Destination, file: &str) {
        let copied = self
            .written
            .iter()
            .position(|kept| kept.is_in(to.place, Some(&to.tree)) && kept.file == file)
            .map(|at| self.written.remove(at));
        let turn = self.written.iter().position(|kept| kept == inside);
        if let (Some(copied), Some(turn)) = (copied, turn) {
            self.written.insert(turn, copied);
        }
        if let Some(success) = &mut self.last_success
            && success.place == inside.place
            && success.file == inside.file
        {
            success.place = to.place;
            success.folder = Some(to.tree.clone());
            success.location.clone_from(&to.location);
            file.clone_into(&mut success.file);
        }
    }

    /// Has the record follow a finished file its folder gave the name `file`, so it is still listed, and pruned in its turn.
    pub(crate) fn renamed(&mut self, before: &KeptBackup, file: &str) {
        if let Some(success) = &mut self.last_success
            && success.place == before.place
            && success.folder == before.folder
            && success.file == before.file
        {
            file.clone_into(&mut success.file);
        }
        for kept in self.written.iter_mut().chain(&mut self.before_restore) {
            if kept == before {
                file.clone_into(&mut kept.file);
            }
        }
    }

    /// Whether this install wrote `file` into the home folder at `tree`, one it named without hearing that it had included.
    pub(crate) fn wrote(&self, tree: &str, file: &str) -> bool {
        let is_there = |kept: &&KeptBackup| {
            is_same_folder(kept.address(), (BackupPlace::HomeBackups, Some(tree)))
        };
        self.written
            .iter()
            .filter(is_there)
            .any(|kept| kept.file == file)
            || self
                .unfinished
                .iter()
                .filter(is_there)
                .any(|kept| name_of_partial(&kept.file) == Some(file))
    }

    /// Whether `file` inside the app is one this record tells of, by its own name, its unfinished one or the one that was to become.
    pub(crate) fn lists_inside(&self, file: &str) -> bool {
        [&self.written, &self.unfinished, &self.before_restore]
            .into_iter()
            .flatten()
            .filter(|kept| kept.place == BackupPlace::InsideApp)
            .any(|kept| kept.file == file || name_of_partial(&kept.file) == Some(file))
    }

    pub(crate) fn forget_written(
        &mut self,
        place: BackupPlace,
        folder: Option<&str>,
        keep: impl Fn(&KeptBackup) -> bool,
    ) {
        self.written
            .retain(|kept| !kept.is_in(place, folder) || keep(kept));
    }

    pub(crate) fn forget_unfinished(
        &mut self,
        place: BackupPlace,
        folder: Option<&str>,
        keep: impl FnMut(&KeptBackup) -> bool,
    ) {
        let mut keep = keep;
        self.unfinished
            .retain(|kept| !kept.is_in(place, folder) || keep(kept));
    }

    /// Has the next run back up whenever it comes, without telling again of a failure from before the last check.
    pub(crate) fn make_due(&mut self) {
        let checked = self.checked_at_ms.take();
        self.last_failure
            .take_if(|failure| checked.is_some_and(|checked| failure.at_ms <= checked));
    }

    /// Gives every backup recorded in the folder `now` names that address of it, whichever it was written by, so all of them are listed and pruned there.
    pub(crate) fn readdress(&mut self, now: &Destination) {
        let address = (now.place, Some(now.tree.as_str()));
        let written = &self.written;
        if let Some(success) = &mut self.last_success
            && is_same_folder(success.address(written), address)
        {
            success.place = now.place;
            success.folder = Some(now.tree.clone());
            success.location.clone_from(&now.location);
        }
        for kept in self
            .written
            .iter_mut()
            .chain(&mut self.unfinished)
            .chain(&mut self.before_restore)
            .filter(|kept| is_same_folder(kept.address(), address))
        {
            kept.place = now.place;
            kept.folder = Some(now.tree.clone());
        }
    }

    #[must_use]
    pub fn read(data_folder: &Path) -> Self {
        let mut record: Self =
            saved_file::read_or_default(&file_of_this_install(data_folder, RECORD_FILE));
        for list in [
            &mut record.written,
            &mut record.unfinished,
            &mut record.before_restore,
        ] {
            keep_last_of_each_file(list);
        }
        record
    }

    pub fn save(&self, data_folder: &Path) -> std::io::Result<()> {
        let folder = this_install(data_folder);
        std::fs::create_dir_all(&folder)?;
        saved_file::save(&folder.join(RECORD_FILE), self)
    }

    /// Saves the record with its folder's entry, so not even a power cut brings back one from before a file it lists was deleted elsewhere.
    pub(crate) fn save_onto_disk(&self, data_folder: &Path) -> io::Result<()> {
        self.save(data_folder)?;
        saved_file::sync_folder(&this_install(data_folder))
    }
}

/// A folder holds one file of a name, so of two entries for it only the later one can still be true.
fn keep_last_of_each_file(list: &mut Vec<KeptBackup>) {
    let mut seen = HashSet::new();
    list.reverse();
    list.retain(|kept| seen.insert((kept.place, kept.folder.clone(), kept.file.clone())));
    list.reverse();
}

const CRASH_NOTE_FILE: &str = "automatic-backup-crash.json";

/// What the Android side notes when a run fails before the engine can record it, such as when the native library fails to load.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CrashNote {
    pub(crate) at_ms: Option<i64>,
    pub(crate) first_at_ms: Option<i64>,
}

impl CrashNote {
    pub(crate) fn read(data_folder: &Path) -> Self {
        saved_file::read_or_default(&file_of_this_install(data_folder, CRASH_NOTE_FILE))
    }

    /// Forgets the noted failures once a run checks the library, so failures after it count from their own first time.
    pub(crate) fn forget(data_folder: &Path) {
        drop(std::fs::remove_file(file_of_this_install(
            data_folder,
            CRASH_NOTE_FILE,
        )));
    }
}
