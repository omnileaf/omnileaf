use std::{
    fs, io,
    path::Path,
    sync::{Mutex, PoisonError},
};

use serde::{Deserialize, Serialize};

use crate::{
    BackupRecord, FolderToLink, HistoryLeftOut, KeptBackup,
    names::{is_before_restore_name, name_of_partial},
    saved_file,
    this_install::{file_of_this_install, this_install},
};

const NOTE_FILE: &str = "restore-note.json";

static NOTE_STEPS: Mutex<()> = Mutex::new(());

/// The id a restore leaves in the library as part of what it writes there.
pub type RestoreMark = [u8; 16];

/// What this install is about to do to the library, saved before a restore or its Undo begins and removed once the person has been told how it ended, so a launch after the app was killed can tell which of the two happened.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreNote {
    pub mark: RestoreMark,
    /// The mark the library had before, so a library changed by anything else since is told as neither.
    pub earlier_mark: Option<RestoreMark>,
    pub replacing: Replacing,
    /// The restore ended as failed, with nothing changed, before anybody was told.
    #[serde(default)]
    pub has_failed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Replacing {
    Restore {
        /// The linked folders the backup names.
        folders: Vec<FolderToLink>,
        /// What the safety copy leaves out, once it is made.
        history_left_out: Option<HistoryLeftOut>,
        /// How many series' chosen covers the safety copy had no room for, once it is made.
        #[serde(default)]
        covers_left_out: u32,
        /// The safety copies recorded before this restore, so any other is its own.
        earlier_copies: Vec<KeptBackup>,
        /// The files this install had begun writing and not recorded before this restore.
        #[serde(default)]
        earlier_begun: Vec<KeptBackup>,
        /// The day in the backup's name once newer ones in the home folder could not be read, which the result names.
        #[serde(default)]
        older_day: Option<String>,
    },
    Undo,
}

/// How a restore the app never saw end did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotedEnding {
    Replaced,
    NothingChanged,
}

impl RestoreNote {
    /// What a restore of a backup naming `folders` is about to do, with the safety copies already recorded told apart from its own.
    #[must_use]
    pub fn of_restore(
        data_folder: &Path,
        (mark, earlier_mark): (RestoreMark, Option<RestoreMark>),
        folders: Vec<FolderToLink>,
    ) -> Self {
        let record = BackupRecord::read(data_folder);
        Self {
            mark,
            earlier_mark,
            replacing: Replacing::Restore {
                folders,
                history_left_out: None,
                covers_left_out: 0,
                earlier_copies: record.before_restore,
                earlier_begun: record.unfinished,
                older_day: None,
            },
            has_failed: false,
        }
    }

    #[must_use]
    pub const fn of_undo(mark: RestoreMark, earlier_mark: Option<RestoreMark>) -> Self {
        Self {
            mark,
            earlier_mark,
            replacing: Replacing::Undo,
            has_failed: false,
        }
    }

    /// Notes the day of the backup being restored when newer ones could not be read.
    #[must_use]
    pub fn from_older_day(mut self, day: Option<String>) -> Self {
        if let Replacing::Restore { older_day, .. } = &mut self.replacing {
            *older_day = day;
        }
        self
    }

    #[must_use]
    pub fn older_day(&self) -> Option<&str> {
        match &self.replacing {
            Replacing::Restore { older_day, .. } => older_day.as_deref(),
            Replacing::Undo => None,
        }
    }

    /// Notes that the restore ended with nothing changed, which a launch that finds it untold can then say.
    #[must_use]
    pub const fn failed(mut self) -> Self {
        self.has_failed = true;
        self
    }

    /// Notes the history and how many chosen covers the safety copy leaves out, known only once it is made.
    #[must_use]
    pub const fn leaving_out(mut self, history: Option<HistoryLeftOut>, covers: u32) -> Self {
        if let Replacing::Restore {
            history_left_out,
            covers_left_out,
            ..
        } = &mut self.replacing
        {
            *history_left_out = history;
            *covers_left_out = covers;
        }
        self
    }

    /// The note this install left, or none when there is no whole one: a torn note tells nothing.
    #[must_use]
    pub fn read(data_folder: &Path) -> Option<Self> {
        saved_file::read_or_default(&file_of_this_install(data_folder, NOTE_FILE))
    }

    /// Saves the note onto the disk itself, its folder's entry with it, so even a power cut in the restore that follows finds it.
    pub fn save(&self, data_folder: &Path) -> io::Result<()> {
        let _step = NOTE_STEPS.lock().unwrap_or_else(PoisonError::into_inner);
        let install = this_install(data_folder);
        fs::create_dir_all(&install)?;
        saved_file::save(&file_of_this_install(data_folder, NOTE_FILE), self)?;
        saved_file::sync_folder(&install)
    }

    /// Removes the note of the restore marked `mark`, leaving one written for a later restore meanwhile.
    pub fn remove(data_folder: &Path, mark: RestoreMark) -> io::Result<()> {
        let _step = NOTE_STEPS.lock().unwrap_or_else(PoisonError::into_inner);
        if Self::read(data_folder).is_none_or(|note| note.mark != mark) {
            return Ok(());
        }
        fs::remove_file(file_of_this_install(data_folder, NOTE_FILE))
    }

    /// How the restore ended by the mark the library has now, or nothing when it has neither the restore's nor the one before.
    #[must_use]
    pub fn ending(&self, library_mark: Option<RestoreMark>) -> Option<NotedEnding> {
        if library_mark == Some(self.mark) {
            Some(NotedEnding::Replaced)
        } else if library_mark == self.earlier_mark {
            Some(NotedEnding::NothingChanged)
        } else {
            None
        }
    }

    /// The safety copies this restore began and the app was closed in before recording, by their unfinished names.
    #[must_use]
    pub fn begun_copies(&self, data_folder: &Path) -> Vec<KeptBackup> {
        let Replacing::Restore { earlier_begun, .. } = &self.replacing else {
            return Vec::new();
        };
        let mut begun = added_since(earlier_begun, BackupRecord::read(data_folder).unfinished);
        begun.retain(|copy| name_of_partial(&copy.file).is_some_and(is_before_restore_name));
        begun
    }

    /// The safety copies this restore wrote, by what the record has gained since it was noted.
    #[must_use]
    pub fn own_copies(&self, data_folder: &Path) -> Vec<KeptBackup> {
        let Replacing::Restore { earlier_copies, .. } = &self.replacing else {
            return Vec::new();
        };
        let mut own = added_since(
            earlier_copies,
            BackupRecord::read(data_folder).before_restore,
        );
        own.retain(|copy| !copy.travelled);
        own
    }
}

/// The files recorded now that are not among the `earlier` ones, by where they lie, whichever address of that folder each has, and their names.
fn added_since(earlier: &[KeptBackup], mut now: Vec<KeptBackup>) -> Vec<KeptBackup> {
    now.retain(|copy| !earlier.iter().any(|before| before.lies_with(copy)));
    now
}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::ScratchFolder;

    use super::*;
    use crate::BackupPlace;

    const BEFORE: RestoreMark = [1; 16];
    const NOTED: RestoreMark = [2; 16];
    const ANOTHER: RestoreMark = [3; 16];

    fn copy(file: &str) -> KeptBackup {
        KeptBackup {
            place: BackupPlace::InsideApp,
            folder: None,
            file: file.to_owned(),
            at_ms: 1,
            device: None,
            size: None,
            digest: None,
            travelled: false,
            begun_ms: None,
        }
    }

    fn begin_copies(data: &Path, files: &[&str]) {
        BackupRecord {
            unfinished: files.iter().map(|file| copy(file)).collect(),
            ..BackupRecord::read(data)
        }
        .save(data)
        .unwrap();
    }

    fn record_copies(data: &Path, files: &[&str]) {
        BackupRecord {
            before_restore: files.iter().map(|file| copy(file)).collect(),
            ..BackupRecord::read(data)
        }
        .save(data)
        .unwrap();
    }

    fn folder() -> FolderToLink {
        FolderToLink {
            name: "Example".to_owned(),
            place: "Internal storage".to_owned(),
        }
    }

    #[test]
    fn a_library_with_the_notes_mark_was_replaced_and_one_with_the_earlier_was_not() {
        for earlier in [None, Some(BEFORE)] {
            let note = RestoreNote::of_undo(NOTED, earlier);

            assert_eq!(note.ending(Some(NOTED)), Some(NotedEnding::Replaced));
            assert_eq!(note.ending(earlier), Some(NotedEnding::NothingChanged));
            assert_eq!(note.ending(Some(ANOTHER)), None);
        }
    }

    #[test]
    fn a_note_comes_back_as_saved_until_it_is_removed() {
        let data = ScratchFolder::new("restore-note-saved");
        let left_out = HistoryLeftOut {
            sessions: 2,
            kept_from_ms: Some(5),
        };
        let note = RestoreNote::of_restore(data.path(), (NOTED, Some(BEFORE)), vec![folder()])
            .leaving_out(Some(left_out), 3);

        let never = RestoreNote::read(data.path());
        note.save(data.path()).unwrap();
        RestoreNote::remove(data.path(), ANOTHER).unwrap();
        let saved = RestoreNote::read(data.path());
        RestoreNote::remove(data.path(), NOTED).unwrap();
        let removed = RestoreNote::read(data.path());

        assert_eq!(never, None);
        assert_eq!(saved, Some(note));
        assert_eq!(removed, None);
        assert!(RestoreNote::remove(data.path(), NOTED).is_ok());
    }

    #[test]
    fn a_torn_note_tells_nothing() {
        let data = ScratchFolder::new("restore-note-torn");
        RestoreNote::of_undo(NOTED, None).save(data.path()).unwrap();
        let file = file_of_this_install(data.path(), NOTE_FILE);
        let whole = fs::read(&file).unwrap();

        for kept in 0..whole.len() {
            fs::write(&file, &whole[..kept]).unwrap();
            assert_eq!(RestoreNote::read(data.path()), None, "{kept} bytes");
        }
        fs::write(&file, &whole).unwrap();
        assert!(RestoreNote::read(data.path()).is_some());
    }

    #[test]
    fn only_a_copy_recorded_since_the_note_is_the_restores_own() {
        let data = ScratchFolder::new("restore-note-copies");
        record_copies(data.path(), &["earlier"]);
        let note = RestoreNote::of_restore(data.path(), (NOTED, None), Vec::new());

        let none_yet = note.own_copies(data.path());
        record_copies(data.path(), &["earlier", "own"]);
        let own = note.own_copies(data.path());

        assert!(none_yet.is_empty());
        assert_eq!(own, [copy("own")]);
        assert!(
            RestoreNote::of_undo(NOTED, None)
                .own_copies(data.path())
                .is_empty()
        );
    }

    #[test]
    fn a_copy_a_transfer_brought_is_never_the_restores_own() {
        let data = ScratchFolder::new("restore-note-travelled");
        let note = RestoreNote::of_restore(data.path(), (NOTED, None), Vec::new());
        let travelled = KeptBackup {
            travelled: true,
            ..copy("travelled")
        };

        BackupRecord {
            before_restore: vec![travelled, copy("own")],
            ..BackupRecord::default()
        }
        .save(data.path())
        .unwrap();

        assert_eq!(note.own_copies(data.path()), [copy("own")]);
    }

    #[test]
    fn a_copy_begun_since_the_note_and_never_recorded_is_the_restores_own_too() {
        let begun_before = "omnileaf-before-restore-2026-12-20-1402.omnileaf-backup.partial";
        let begun = "omnileaf-before-restore-2026-12-20-1403.omnileaf-backup.partial";
        let automatic = "omnileaf-2026-12-20-1403.omnileaf-backup.partial";
        let data = ScratchFolder::new("restore-note-unrecorded");
        begin_copies(data.path(), &[begun_before]);
        let note = RestoreNote::of_restore(data.path(), (NOTED, None), Vec::new());

        begin_copies(data.path(), &[begun_before, automatic, begun]);
        record_copies(data.path(), &["own"]);

        assert_eq!(note.own_copies(data.path()), [copy("own")]);
        assert_eq!(note.begun_copies(data.path()), [copy(begun)]);
    }

    #[test]
    fn a_note_tells_that_the_restore_failed_and_the_older_day_it_was_from() {
        let data = ScratchFolder::new("restore-note-failed");
        let note = RestoreNote::of_restore(data.path(), (NOTED, None), Vec::new())
            .from_older_day(Some("2026-12-20".to_owned()))
            .failed();

        note.save(data.path()).unwrap();
        let saved = RestoreNote::read(data.path()).unwrap();

        assert_eq!(saved, note);
        assert!(saved.has_failed);
        assert_eq!(saved.older_day(), Some("2026-12-20"));
    }

    #[test]
    fn a_note_an_earlier_build_left_is_still_read() {
        let data = ScratchFolder::new("restore-note-earlier");
        let note = RestoreNote::of_restore(data.path(), (NOTED, None), vec![folder()]);
        let mut written = serde_json::to_value(&note).unwrap();
        written.as_object_mut().unwrap().remove("hasFailed");
        let replacing = written["replacing"].as_object_mut().unwrap();
        for added in ["olderDay", "earlierBegun"] {
            assert!(replacing.remove(added).is_some(), "{added}");
        }
        note.save(data.path()).unwrap();
        let file = file_of_this_install(data.path(), NOTE_FILE);
        fs::write(&file, serde_json::to_vec(&written).unwrap()).unwrap();

        assert_eq!(RestoreNote::read(data.path()), Some(note));
    }
}
