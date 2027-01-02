use std::{
    fmt::Write as _,
    io,
    path::Path,
    sync::{Mutex, TryLockError},
};

use omnileaf_engine::{BackupMaking, BackupRefusal, BackupSnapshot, LibraryBackup, LibraryError};

use crate::{
    AutomaticBackups, BackupPlace, BackupRecord, FailureKind, FolderProblem, FolderProblemKind,
    HistoryLeftOut, KeptBackup, LastFailure, LastSuccess,
    chosen_folder::{Choice, Destination, Meant, reach},
    folder::{
        BackupFolder, Contents, FOLDER_STEPS, HomeFolders, ListedFile, NamedOtherwise,
        PRIVATE_FOLDER, PathFolder,
    },
    names::{
        backup_name, before_restore_name, free_name, is_before_restore_name, name_of_partial,
        partial_name,
    },
    record::{CrashNote, Found, digest_of},
    travelled::adopt_travelled,
};

/// Who is asking and when, which the backup's header and name carry.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Making {
    pub app_version: String,
    pub device: String,
    pub now_ms: i64,
    pub utc_offset_minutes: i16,
}

/// The turn backups and restores share in the process, and a count of the restores begun, which tells a run whether the library changed under it.
pub trait SharedTurn {
    type Held;

    fn try_take(&self) -> Option<Self::Held>;

    /// Waits for whoever holds the turn to give it back, then takes it.
    fn take(&self) -> Self::Held;

    fn restores_begun(&self) -> u64;
}

/// The engine's own turn and restore count.
pub struct EngineTurn;

impl SharedTurn for EngineTurn {
    type Held = omnileaf_engine::BackupTurn;

    fn try_take(&self) -> Option<Self::Held> {
        omnileaf_engine::try_take_backup_turn()
    }

    fn take(&self) -> Self::Held {
        omnileaf_engine::take_backup_turn_blocking()
    }

    fn restores_begun(&self) -> u64 {
        omnileaf_engine::restores_begun()
    }
}

/// How one automatic backup run ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRun {
    Off,
    NotDue,
    /// Another backup or a restore holds the turn, so this run leaves the library to it.
    Busy,
    /// The app was updated but not opened since, so its library waits for an upgrade only the app makes.
    WaitsForUpgrade,
    NoLibrary,
    FromNewerApp,
    NothingToBackUp,
    Unchanged,
    /// A restore began after the run read the library, so the run records nothing and prunes nothing.
    Overtaken,
    Written(BackupPlace),
    Failed(FailureKind),
}

impl BackupRun {
    /// The number the Android job reads.
    #[must_use]
    pub const fn code(self) -> i32 {
        match self {
            Self::Off => 0,
            Self::NotDue => 1,
            Self::Busy => 2,
            Self::WaitsForUpgrade => 3,
            Self::NoLibrary => 4,
            Self::FromNewerApp => 5,
            Self::NothingToBackUp => 6,
            Self::Unchanged => 7,
            Self::Written(BackupPlace::HomeBackups) => 8,
            Self::Written(BackupPlace::InsideApp) => 9,
            Self::Failed(FailureKind::OutOfSpace) => 10,
            Self::Failed(FailureKind::Unwritable) => 11,
            Self::Failed(FailureKind::Crashed) => 12,
            Self::Overtaken => 13,
            Self::Written(BackupPlace::ChosenFolder) => 14,
        }
    }
}

/// Why writing into one folder failed, told apart because a folder that refuses a step sends the backup inside the app instead.
enum WriteFailure {
    Refused(FolderProblemKind),
    Failed(FailureKind),
    /// The record could not be saved, which is no fault of the folder, so nothing was written there and no other folder is tried.
    Unrecorded(FailureKind),
}

impl WriteFailure {
    /// What a failure in a folder outside the app says about that folder: only a step refused for good means it can't hold backups.
    const fn problem(&self) -> FolderProblemKind {
        match self {
            Self::Refused(kind) => *kind,
            Self::Failed(_) | Self::Unrecorded(_) => FolderProblemKind::Unreachable,
        }
    }

    /// Whether the whole partial was to be renamed and its folder did not refuse for good, so it may be named after all.
    const fn may_name_it_late(&self) -> bool {
        matches!(self, Self::Refused(FolderProblemKind::Unreachable))
    }

    /// Whether the folder may still write or name the file, having refused neither for good.
    const fn may_end_late(&self) -> bool {
        !matches!(self, Self::Refused(FolderProblemKind::CannotHoldBackups))
    }
}

/// The folder this run writes into, with what it listed when the run looked.
struct Target<'a> {
    place: BackupPlace,
    /// The tree of the folder outside the app, absent inside it.
    tree: Option<String>,
    /// Where a folder chosen for backups alone is, as the page tells it.
    location: Option<String>,
    folder: &'a dyn BackupFolder,
    files: Vec<ListedFile>,
}

impl<'a> Target<'a> {
    /// The app's own folder, while it can be listed.
    fn inside(private: &'a PathFolder) -> Option<Self> {
        private.files().ok().map(|files| Self {
            place: BackupPlace::InsideApp,
            tree: None,
            location: None,
            folder: private,
            files,
        })
    }

    fn lists(&self, name: &str) -> bool {
        self.files.iter().any(|file| file.name == name)
    }
}

/// A backup on its way into a folder, with what the record keeps of it.
#[derive(Clone, Copy)]
struct Outgoing<'a> {
    bytes: &'a [u8],
    name: &'a str,
    at_ms: i64,
    device: Option<&'a str>,
    ledger: Ledger,
}

/// One run's state, saved to the record as each step changes it.
struct Run<'a> {
    data_folder: &'a Path,
    making: &'a Making,
    settings: AutomaticBackups,
    record: BackupRecord,
    /// Whether a restore or another backup holds the shared turn, a restore waiting for the folders with it.
    is_waited_for: &'a dyn Fn() -> bool,
}

/// Whether a run waits for its turn and writes whatever the library holds, or skips unless a backup is due and the library changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Ask {
    IfDue,
    Now,
}

/// Which list a written file joins in the record: automatic backups are pruned past the number kept, copies made before a restore never are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Ledger {
    Automatic,
    BeforeRestore,
}

/// Backs up the library in `data_folder` when automatic backups are on, one is due and the library changed since the last, skipping when another run holds `folder_steps` or a backup or restore holds the shared turn, which is given back once the library is read into memory; a restore that begins after that leaves the run's backup unrecorded and nothing pruned.
pub fn back_up_if_due(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    folder_steps: &Mutex<()>,
    turn: &impl SharedTurn,
) -> BackupRun {
    let _folder_steps = match folder_steps.try_lock() {
        Ok(held) => held,
        Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(TryLockError::WouldBlock) => return BackupRun::Busy,
    };
    adopt_travelled(data_folder);
    let settings = AutomaticBackups::read(data_folder);
    if !settings.on {
        return BackupRun::Off;
    }
    let Some(held) = turn.try_take() else {
        return BackupRun::Busy;
    };
    back_up(
        data_folder,
        homes,
        making,
        settings,
        (held, turn),
        Ask::IfDue,
    )
}

/// Backs up the library in `data_folder` at once, on or off, due or not and changed or not, the way an automatic backup is written, named, recorded and pruned, waiting for any run or restore under way; it never holds `folder_steps` while it waits for the turn, since a restore waits for `folder_steps` while it holds the turn.
pub fn back_up_now(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    folder_steps: &Mutex<()>,
    turn: &impl SharedTurn,
) -> BackupRun {
    let (_folder_steps, held) = loop {
        let steps = folder_steps
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(held) = turn.try_take() {
            break (steps, held);
        }
        drop(steps);
        drop(turn.take());
    };
    let settings = AutomaticBackups::read(data_folder);
    back_up(data_folder, homes, making, settings, (held, turn), Ask::Now)
}

fn back_up<T: SharedTurn>(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    settings: AutomaticBackups,
    (held, turn): (T::Held, &T),
    ask: Ask,
) -> BackupRun {
    let restores = turn.restores_begun();
    let overtaken = || turn.restores_begun() != restores;
    let is_waited_for = || turn.try_take().is_none();
    let mut run = Run {
        data_folder,
        making,
        settings,
        record: BackupRecord::read(data_folder),
        is_waited_for: &is_waited_for,
    };
    if ask == Ask::IfDue && !is_due(run.record.checked_at_ms, settings, making.now_ms) {
        return BackupRun::NotDue;
    }
    let snapshot = omnileaf_engine::read_backup_snapshot(data_folder);
    drop(held);
    let snapshot = match snapshot {
        Ok(snapshot) => snapshot,
        Err(error) => return run.skipped_or_failed(&error),
    };
    if !snapshot.holds_anything() {
        if overtaken() {
            return BackupRun::Overtaken;
        }
        if run.record.last_success.is_some() {
            run.checked();
        }
        return BackupRun::NothingToBackUp;
    }
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    let meant = Meant::of(data_folder, snapshot.home_tree().map(str::to_owned));
    if let Meant::Folder(destination) = &meant {
        run.record.readdress(destination);
    }
    let folder = run.reach(&meant, homes);
    let Some(mut target) = run.target(&meant, folder.as_deref(), &private) else {
        return run.fail(FailureKind::Unwritable);
    };
    run.finish_naming(&mut target);
    if let Meant::Folder(destination) = &meant
        && target.tree.is_some()
        && run.move_out(destination, &mut target, &private).is_err()
    {
        run.note_problem(FolderProblemKind::Unreachable, &destination.tree);
        let Some(inside) = Target::inside(&private) else {
            return run.fail(FailureKind::Unwritable);
        };
        target = inside;
    }
    let digest = hex(&snapshot.digest());
    if ask == Ask::IfDue && run.still_holds(&target, &digest) {
        if overtaken() {
            return BackupRun::Overtaken;
        }
        if target.tree.is_some() {
            run.record.folder_problem = None;
        }
        run.checked();
        run.settle_elsewhere(&target, &private, homes);
        return BackupRun::Unchanged;
    }
    let (bytes, left_out) = match backup_bytes(snapshot, making) {
        Ok(written) => written,
        Err(kind) => return run.fail(kind),
    };
    let name = backup_name(making.now_ms, making.utc_offset_minutes);
    let written = run.write_with_fallback(
        target,
        &private,
        Outgoing {
            bytes: &bytes,
            name: &name,
            at_ms: making.now_ms,
            device: Some(&making.device),
            ledger: Ledger::Automatic,
        },
    );
    drop(bytes);
    match written {
        Ok(_) if overtaken() => BackupRun::Overtaken,
        Ok((file, written_to)) => {
            let ended = run.succeeded(&written_to, &file, digest, left_out);
            run.settle_elsewhere(&written_to, &private, homes);
            ended
        }
        Err(WriteFailure::Failed(kind) | WriteFailure::Unrecorded(kind)) => run.fail(kind),
        Err(WriteFailure::Refused(_)) => run.fail(FailureKind::Unwritable),
    }
}

/// Writes a copy of the library as it is, `bytes`, just before a restore replaces it, where automatic backups go, named for the minute it was made and never pruned, refusing and deleting it, unread as it is a file written a moment earlier, when the record that lists it cannot be saved; the caller holds the shared turn, so this waits only for `folder_steps`.
pub fn keep_before_restore(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    folder_steps: &Mutex<()>,
    bytes: &[u8],
) -> Result<KeptBackup, FailureKind> {
    let _folder_steps = folder_steps
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut run = Run {
        data_folder,
        making,
        settings: AutomaticBackups::read(data_folder),
        record: BackupRecord::read(data_folder),
        is_waited_for: &|| false,
    };
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    let meant = Meant::read(data_folder);
    let folder = run.reach(&meant, homes);
    let target = run
        .target(&meant, folder.as_deref(), &private)
        .ok_or(FailureKind::Unwritable)?;
    let name = before_restore_name(making.now_ms, making.utc_offset_minutes);
    match run.write_with_fallback(
        target,
        &private,
        Outgoing {
            bytes,
            name: &name,
            at_ms: making.now_ms,
            device: Some(&making.device),
            ledger: Ledger::BeforeRestore,
        },
    ) {
        Ok((file, written_to)) => {
            if run.record.save(data_folder).is_err() {
                drop(written_to.folder.delete(&file));
                return Err(FailureKind::Unwritable);
            }
            run.record
                .before_restore
                .last()
                .cloned()
                .ok_or(FailureKind::Unwritable)
        }
        Err(WriteFailure::Failed(kind) | WriteFailure::Unrecorded(kind)) => Err(kind),
        Err(WriteFailure::Refused(_)) => Err(FailureKind::Unwritable),
    }
}

/// Deletes a copy written before a restore that changed nothing, so no copy claims a restore that never happened; one still under its unfinished name is deleted under the name it may have got as well, and one the folder will not delete now, or may still write or name, is left to a later automatic run, as is what an earlier folder may still make of the same copy.
pub fn drop_before_restore(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    folder_steps: &Mutex<()>,
    copy: &KeptBackup,
) {
    let _folder_steps = folder_steps
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let private = PathFolder(data_folder.join(PRIVATE_FOLDER));
    let outside = reach(homes, copy.place, copy.folder.as_deref());
    let folder: &dyn BackupFolder = outside.as_deref().unwrap_or(&private);
    let mut record = BackupRecord::read(data_folder);
    record
        .before_restore
        .retain(|kept| !kept.is_the_file_of(copy));
    record.unfinished.retain(|kept| !kept.is_the_file_of(copy));
    let elsewhere: Vec<KeptBackup> = record
        .unfinished
        .iter()
        .filter(|kept| {
            kept.digest.is_some() && kept.digest == copy.digest && kept.at_ms == copy.at_ms
        })
        .filter_map(under_its_own_name)
        .collect();
    record.unfinished.extend(elsewhere);
    let named = under_its_own_name(copy);
    for file in std::iter::once(copy.clone()).chain(named) {
        let is_cut = |held: &Contents| is_cut_backup(&file, held, folder);
        let is_left = drop_file(folder, &file, is_cut) == Dropped::Not;
        if is_left || (file.folder.is_some() && file.begun_ms.is_some()) {
            record.unfinished.push(file);
        }
    }
    drop(record.save(data_folder));
}

/// The unfinished file `partial` as it would be once named, which a later run deletes when it finds it under that name.
fn under_its_own_name(partial: &KeptBackup) -> Option<KeptBackup> {
    name_of_partial(&partial.file).map(|name| KeptBackup {
        file: name.to_owned(),
        ..partial.clone()
    })
}

/// What became of a file this device no longer wants.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Dropped {
    /// It is deleted, or its name holds another's file.
    Settled,
    /// The folder does not list it, as one that is still writing it does not either.
    Unlisted,
    /// The folder did not delete it or let it be read, so a later run tries again.
    Not,
}

/// Deletes `copy` where the file is still the one written, or what is left of it as `is_cut` tells.
fn drop_file(
    folder: &dyn BackupFolder,
    copy: &KeptBackup,
    is_cut: impl FnOnce(&Contents) -> io::Result<bool>,
) -> Dropped {
    let unread = || {
        if is_absent(folder, &copy.file) {
            Dropped::Unlisted
        } else {
            Dropped::Not
        }
    };
    let ours = match copy.find_in(folder) {
        Found::AsWritten(held) => held,
        Found::Another(held) => match is_cut(&held) {
            Ok(true) => held,
            Ok(false) => return Dropped::Settled,
            Err(_) => return unread(),
        },
        Found::Unreadable => return unread(),
        Found::Unidentified => return Dropped::Not,
    };
    if is_deleted(folder, &copy.file, &ours) {
        Dropped::Settled
    } else {
        Dropped::Not
    }
}

/// Forgets why backups could not go to the home folder, so a home folder chosen again, even the same one, is tried on the next run, which is due at once; while a folder is chosen for backups alone, the home folder has no say in them.
pub fn home_folder_chosen(data_folder: &Path) -> io::Result<()> {
    let _folder_steps = FOLDER_STEPS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if !matches!(Choice::read(data_folder), Choice::Home) {
        return Ok(());
    }
    let mut record = BackupRecord::read(data_folder);
    record.folder_problem = None;
    record.make_due();
    record.save(data_folder)
}

/// Records a run that stopped on a panic, once its folder lock has been given back by the unwinding.
pub fn record_crash(data_folder: &Path, now_ms: i64) -> io::Result<()> {
    let _folder_steps = FOLDER_STEPS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut record = BackupRecord::read(data_folder);
    note_failure(&mut record, FailureKind::Crashed, now_ms);
    record.save(data_folder)
}

fn note_failure(record: &mut BackupRecord, kind: FailureKind, now_ms: i64) {
    record.last_failure = Some(LastFailure {
        at_ms: now_ms,
        kind,
    });
    record.attempting_since_ms.get_or_insert(now_ms);
}

/// A run is due once the period, less the early share Android may run a periodic job at, has passed since the last check, or when the clock went back past it.
pub(crate) fn is_due(checked_at_ms: Option<i64>, settings: AutomaticBackups, now_ms: i64) -> bool {
    checked_at_ms.is_none_or(|checked| {
        now_ms < checked
            || now_ms - checked >= settings.every.period_ms() - settings.every.flex_ms()
    })
}

impl Run<'_> {
    /// The folder backups are meant for, unless it refused to hold them.
    fn reach<'homes>(
        &self,
        meant: &Meant,
        homes: &'homes dyn HomeFolders,
    ) -> Option<Box<dyn BackupFolder + 'homes>> {
        meant
            .folder()
            .filter(|destination| !self.refused_by(&destination.tree))
            .and_then(|destination| destination.reach(homes))
    }

    /// The folder backups are meant for while it can be listed, noting a problem when it can't, or else the app's own folder.
    fn target<'folder>(
        &mut self,
        meant: &Meant,
        folder: Option<&'folder dyn BackupFolder>,
        private: &'folder PathFolder,
    ) -> Option<Target<'folder>> {
        match (meant, folder) {
            (Meant::Folder(destination), Some(folder)) => {
                if let Ok(files) = folder.files() {
                    return Some(Target {
                        place: destination.place,
                        tree: Some(destination.tree.clone()),
                        location: destination.location.clone(),
                        folder,
                        files,
                    });
                }
                self.note_problem(FolderProblemKind::Unreachable, &destination.tree);
            }
            (Meant::Folder(_), None) => {}
            (Meant::InsideApp, _) => self.record.folder_problem = None,
            (Meant::ChoiceLost, _) => self.note_problem(FolderProblemKind::ChoiceLost, ""),
        }
        Target::inside(private)
    }

    fn skipped_or_failed(&mut self, error: &LibraryError) -> BackupRun {
        match error {
            LibraryError::Database(database) => match database {
                omnileaf_db::Error::NotYetUpgraded { .. } => BackupRun::WaitsForUpgrade,
                omnileaf_db::Error::NotALibrary { .. } | omnileaf_db::Error::Open { .. } => {
                    BackupRun::NoLibrary
                }
                omnileaf_db::Error::NewerSchema { .. } => BackupRun::FromNewerApp,
                _ => self.fail(FailureKind::Unwritable),
            },
            _ => self.fail(FailureKind::Unwritable),
        }
    }

    /// Whether the last backup holds what this run would write and is still, byte for byte, where it would write it.
    fn still_holds(&self, target: &Target<'_>, digest: &str) -> bool {
        self.record.last_success.as_ref().is_some_and(|success| {
            success.digest == digest
                && success.place == target.place
                && self.record.written.iter().any(|kept| {
                    kept.place == success.place
                        && kept.folder == target.tree
                        && kept.file == success.file
                        && kept.is_listed_in(&target.files)
                        && matches!(kept.find_in(target.folder), Found::AsWritten(_))
                })
        })
    }

    /// A folder that refused to hold backups is not tried again until a folder is chosen.
    fn refused_by(&self, tree: &str) -> bool {
        self.record.folder_problem.as_ref().is_some_and(|problem| {
            problem.kind == FolderProblemKind::CannotHoldBackups && problem.tree == tree
        })
    }

    fn note_problem(&mut self, kind: FolderProblemKind, tree: &str) {
        let since_ms = self
            .record
            .folder_problem
            .as_ref()
            .filter(|problem| problem.kind == kind && problem.tree == tree)
            .map_or(self.making.now_ms, |problem| problem.since_ms);
        self.record.folder_problem = Some(FolderProblem {
            kind,
            since_ms,
            tree: tree.to_owned(),
        });
        self.keep();
    }

    fn checked(&mut self) {
        self.record.checked_at_ms = Some(self.making.now_ms);
        self.record.attempting_since_ms = None;
        self.keep();
        CrashNote::forget(self.data_folder);
    }

    fn fail(&mut self, kind: FailureKind) -> BackupRun {
        note_failure(&mut self.record, kind, self.making.now_ms);
        self.keep();
        BackupRun::Failed(kind)
    }

    /// Records the backup before pruning, since Android may stop the process during any step of that and the next run would write another.
    fn succeeded(
        &mut self,
        target: &Target<'_>,
        file: &str,
        digest: String,
        left_out: LeftOut,
    ) -> BackupRun {
        let place = target.place;
        if target.tree.is_some() {
            self.record.folder_problem = None;
        }
        self.record.last_success = Some(LastSuccess {
            at_ms: self.making.now_ms,
            place,
            folder: target.tree.clone(),
            location: target.location.clone(),
            file: file.to_owned(),
            digest,
        });
        self.record.checked_at_ms = Some(self.making.now_ms);
        self.record.attempting_since_ms = None;
        self.record.history_left_out = left_out.history;
        self.record.covers_left_out = left_out.covers;
        self.keep();
        CrashNote::forget(self.data_folder);
        self.prune(target, file);
        self.keep();
        BackupRun::Written(place)
    }

    /// A record that fails to save once a backup is written costs only another on the next run, which finds the first through its unfinished entry, so the run's outcome stands.
    fn keep(&self) {
        drop(self.record.save(self.data_folder));
    }

    /// Copies the automatic backups kept inside the app into the folder backups go to now, the first written first, each deleted inside only once its copy is whole there and recorded, so a run stopped anywhere leaves one of the two; the rest wait for a later run once a restore waits or the folder takes no more; it fails only when the folder can no longer be listed.
    fn move_out(
        &mut self,
        destination: &Destination,
        target: &mut Target<'_>,
        private: &PathFolder,
    ) -> io::Result<()> {
        if let Some(mut kept_inside) = Target::inside(private) {
            self.finish_naming(&mut kept_inside);
        }
        let inside: Vec<KeptBackup> = self
            .record
            .written_in(BackupPlace::InsideApp, None)
            .cloned()
            .collect();
        if inside.is_empty() {
            return Ok(());
        }
        self.settle_unfinished(target);
        target.files = target.folder.files()?;
        for kept in inside {
            if (self.is_waited_for)() {
                return Ok(());
            }
            let held = match kept.find_in(private) {
                Found::AsWritten(held) => held,
                Found::Unreadable if is_absent(private, &kept.file) => {
                    self.forget_inside(&kept);
                    continue;
                }
                Found::Unreadable | Found::Another(_) | Found::Unidentified => continue,
            };
            let Some(file) = self
                .copy_out_there(&kept, target)
                .or_else(|| self.copy_out(&kept, private, target))
            else {
                target.files = target.folder.files()?;
                return Ok(());
            };
            self.record.moved_out(&kept, destination, &file);
            if self.record.save_onto_disk(self.data_folder).is_err() {
                return Ok(());
            }
            if is_deleted(private, &kept.file, &held) {
                self.forget_inside(&kept);
            }
        }
        let newest = self
            .record
            .written_in(target.place, target.tree.as_deref())
            .last()
            .map(|kept| kept.file.clone());
        if let Some(newest) = newest {
            self.prune(target, &newest);
            self.keep();
        }
        Ok(())
    }

    fn forget_inside(&mut self, copy: &KeptBackup) {
        self.record
            .forget_written(BackupPlace::InsideApp, None, |kept| kept != copy);
        self.keep();
    }

    /// The copy an earlier run made of `inside` before it was stopped, still whole where it was written.
    fn copy_out_there(&self, inside: &KeptBackup, target: &Target<'_>) -> Option<String> {
        self.record
            .written_in(target.place, target.tree.as_deref())
            .find(|copy| {
                copy.digest == inside.digest
                    && copy.is_listed_in(&target.files)
                    && matches!(copy.find_in(target.folder), Found::AsWritten(_))
            })
            .map(|copy| copy.file.clone())
    }

    fn copy_out(
        &mut self,
        inside: &KeptBackup,
        private: &PathFolder,
        target: &mut Target<'_>,
    ) -> Option<String> {
        let bytes = private.read(&inside.file, u64::MAX).ok()?;
        if inside.digest != Some(digest_of(&bytes)) {
            return None;
        }
        let outgoing = Outgoing {
            bytes: &bytes,
            name: &inside.file,
            at_ms: inside.at_ms,
            device: inside.device.as_deref(),
            ledger: Ledger::Automatic,
        };
        let file = self.write_into(target, outgoing).ok()?;
        target.files.push(ListedFile {
            name: file.clone(),
            size: Some(bytes.len() as u64),
            is_folder: false,
        });
        Some(file)
    }

    /// Writes into `target`, and into the app's own folder instead when writing into a folder outside the app fails, noting that folder's problem.
    fn write_with_fallback<'folder>(
        &mut self,
        target: Target<'folder>,
        private: &'folder PathFolder,
        outgoing: Outgoing<'_>,
    ) -> Result<(String, Target<'folder>), WriteFailure> {
        match (self.write_into(&target, outgoing), &target.tree) {
            (Err(failure @ (WriteFailure::Refused(_) | WriteFailure::Failed(_))), Some(tree)) => {
                self.note_problem(failure.problem(), tree);
                let Some(inside) = Target::inside(private) else {
                    return Err(WriteFailure::Failed(FailureKind::Unwritable));
                };
                self.write_into(&inside, outgoing)
                    .map(|file| (file, inside))
            }
            (written, _) => written.map(|file| (file, target)),
        }
    }

    /// Writes the backup as a partial file recorded as unfinished first, or not at all when that cannot be recorded, since nothing would ever prune it, reads it back and compares it byte for byte, and only then gives it its name, so a cut or empty file never passes as a backup; a partial that fails is deleted while it is still this backup, whole or cut, and stays unfinished while a slow provider may still write it or name a copy of it; a name such a file may still arrive under is not given to another.
    fn write_into(
        &mut self,
        target: &Target<'_>,
        outgoing: Outgoing<'_>,
    ) -> Result<String, WriteFailure> {
        let Outgoing { bytes, ledger, .. } = outgoing;
        if ledger == Ledger::Automatic {
            self.settle_unfinished(target);
        }
        let digest = digest_of(bytes);
        let awaited = self
            .record
            .unfinished
            .iter()
            .filter(|kept| kept.is_in(target.place, target.tree.as_deref()))
            .filter(|kept| kept.digest.as_ref() != Some(&digest));
        let taken: Vec<&str> = target
            .files
            .iter()
            .map(|file| file.name.as_str())
            .chain(awaited.map(|kept| kept.file.as_str()))
            .collect();
        let name = free_name(outgoing.name, &taken);
        let partial = partial_name(&name);
        let unfinished = KeptBackup {
            place: target.place,
            folder: target.tree.clone(),
            file: partial.clone(),
            at_ms: outgoing.at_ms,
            device: outgoing.device.map(str::to_owned),
            size: Some(bytes.len() as u64),
            digest: Some(digest),
            travelled: false,
            begun_ms: Some(self.making.now_ms),
        };
        self.record.unfinished.push(unfinished.clone());
        if let Err(error) = self.record.save(self.data_folder) {
            self.record.unfinished.pop();
            return Err(WriteFailure::Unrecorded(kind_of(&error)));
        }
        let mut unfinished = unfinished;
        let written = put(target.folder, &partial, bytes).and_then(|()| {
            target.folder.rename(&partial, &name).map_err(|error| {
                if let Some(given) = NamedOtherwise::told_by(&error) {
                    self.follow_unfinished(&mut unfinished, given);
                }
                refusal(&error)
            })
        });
        let is_left = written.as_ref().is_err_and(|failure| {
            let may_arrive =
                failure.may_end_late() && unfinished.may_still_arrive(self.making.now_ms);
            match drop_file(target.folder, &unfinished, |held| {
                Ok(is_start_of(bytes, held))
            }) {
                Dropped::Settled => {
                    may_arrive && failure.may_name_it_late() && unfinished.file == partial
                }
                Dropped::Unlisted => may_arrive,
                Dropped::Not => true,
            }
        });
        if !is_left {
            self.record.unfinished.retain(|kept| *kept != unfinished);
        }
        if written.is_ok() {
            let kept = KeptBackup {
                file: name.clone(),
                begun_ms: None,
                ..unfinished
            };
            match ledger {
                Ledger::Automatic => self.record.written.push(kept),
                Ledger::BeforeRestore => self.record.before_restore.push(kept),
            }
        }
        self.keep();
        written.map(|()| name)
    }

    /// Has the record follow an unfinished file its folder gave another name, still waited for since the folder may not list it yet.
    fn follow_unfinished(&mut self, unfinished: &mut KeptBackup, given: &str) {
        self.record.unfinished.retain(|kept| kept != unfinished);
        given.clone_into(&mut unfinished.file);
        self.record.unfinished.push(unfinished.clone());
    }

    /// Settles what earlier runs left unfinished in this folder: a file still whole or cut short is deleted, one that got its name unrecorded joins the record unless that name is to be deleted too, one that cannot be read now or may still arrive waits for a later run, and one that is gone or another's by now is forgotten; the file of a recorded backup or safety copy is never deleted here, also while it lies under its unfinished name and its own does not hold it whole; only an automatic run does this, so a restore never waits for it.
    fn settle_unfinished(&mut self, target: &Target<'_>) {
        let given_up: Vec<KeptBackup> = self
            .record
            .unfinished
            .iter()
            .filter(|kept| name_of_partial(&kept.file).is_none())
            .cloned()
            .collect();
        let recorded: Vec<KeptBackup> = self
            .record
            .written
            .iter()
            .chain(&self.record.before_restore)
            .flat_map(|kept| [kept.partial(), kept.clone()])
            .collect();
        let mut named = Vec::new();
        self.record
            .forget_unfinished(target.place, target.tree.as_deref(), |kept| {
                let found = find_named(kept, target, self.is_waited_for);
                let is_recorded = !matches!(found, Named::Whole(_))
                    && recorded.iter().any(|file| file.is_the_file_of(kept));
                let is_left = is_left_unfinished(kept, target, is_recorded, self.is_waited_for)
                    || kept.may_still_arrive(self.making.now_ms);
                match found {
                    Named::Whole(backup)
                        if given_up.iter().any(|copy| copy.is_the_file_of(&backup)) =>
                    {
                        is_left
                    }
                    Named::Whole(backup) => {
                        named.push(backup);
                        is_left
                    }
                    Named::Unknown => true,
                    Named::Nothing => is_left,
                }
            });
        for backup in named {
            let list = if is_before_restore_name(&backup.file) {
                &mut self.record.before_restore
            } else {
                &mut self.record.written
            };
            if !list.contains(&backup) {
                list.push(backup);
            }
        }
    }

    /// Settles what earlier runs left unfinished in every folder but `target`, such as one backups went to before, so nothing waits there for a run that never comes again; what was begun in a folder deleted since is gone with it and forgotten, while a folder that only fails to answer, and the one this run found a problem in, are left for a later one.
    fn settle_elsewhere(
        &mut self,
        target: &Target<'_>,
        private: &PathFolder,
        homes: &dyn HomeFolders,
    ) {
        let mut folders: Vec<(BackupPlace, Option<String>)> = Vec::new();
        for kept in &self.record.unfinished {
            let folder = (kept.place, kept.folder.clone());
            let is_out_of_reach = self
                .record
                .folder_problem
                .as_ref()
                .is_some_and(|problem| folder.1.as_ref() == Some(&problem.tree));
            if folder != (target.place, target.tree.clone())
                && !is_out_of_reach
                && !folders.contains(&folder)
            {
                folders.push(folder);
            }
        }
        for (place, tree) in folders {
            if (self.is_waited_for)() {
                return;
            }
            let outside = reach(homes, place, tree.as_deref());
            let folder: &dyn BackupFolder = outside.as_deref().unwrap_or(private);
            if let Ok(files) = folder.files() {
                self.settle_unfinished(&Target {
                    place,
                    tree,
                    location: None,
                    folder,
                    files,
                });
                self.keep();
            } else if folder.no_longer_exists() {
                self.record
                    .forget_unfinished(place, tree.as_deref(), |_| false);
                self.keep();
            }
        }
    }

    /// Deletes this device's automatic backups in this folder past the number kept, the first written first whatever the clock said then, never the one just written, never a file this device did not record writing or that no longer holds what it wrote, and never one written into another folder, so a saved copy, even one saved over an automatic backup, another device's backups and files left in an earlier home folder stay; it counts by the listing, reads only the backup it is about to delete, and leaves the rest to a later run once a restore waits.
    fn prune(&mut self, target: &Target<'_>, written: &str) {
        let Ok(files) = target.folder.files() else {
            return;
        };
        let (place, tree) = (target.place, target.tree.as_deref());
        self.record.forget_written(place, tree, |kept| {
            kept.file == written || kept.is_listed_in(&files) || kept.partial().is_listed_in(&files)
        });
        let older: Vec<KeptBackup> = self
            .record
            .written_in(place, tree)
            .filter(|kept| kept.file != written && kept.is_identified())
            .cloned()
            .collect();
        let kept_besides_written = self.settings.keep.count().saturating_sub(1);
        let past_the_limit = older.len().saturating_sub(kept_besides_written);
        for oldest in older.into_iter().take(past_the_limit) {
            if (self.is_waited_for)() {
                return;
            }
            let is_forgotten = match oldest.find_in(target.folder) {
                Found::AsWritten(held) => {
                    if (self.is_waited_for)() {
                        return;
                    }
                    is_deleted(target.folder, &oldest.file, &held)
                }
                Found::Another(_) => true,
                Found::Unreadable | Found::Unidentified => false,
            };
            if is_forgotten {
                self.record
                    .forget_written(place, tree, |kept| *kept != oldest);
            }
        }
    }

    /// Names the recorded backups that still lie whole under their partial's name, since a power cut can undo a rename that the folder had not written to storage yet; a name taken since is left to whoever has it, one that can't be given now waits for a later run, and a backup its folder gives a third name is recorded under that one.
    fn finish_naming(&mut self, target: &mut Target<'_>) {
        let recorded: Vec<KeptBackup> = self
            .record
            .written
            .iter()
            .chain(&self.record.before_restore)
            .filter(|kept| kept.is_in(target.place, target.tree.as_deref()))
            .cloned()
            .collect();
        for kept in recorded {
            let partial = kept.partial();
            if target.lists(&kept.file) || !partial.is_listed_in(&target.files) {
                continue;
            }
            if (self.is_waited_for)() {
                return;
            }
            if !matches!(partial.find_in(target.folder), Found::AsWritten(_)) {
                continue;
            }
            let given = match target.folder.rename(&partial.file, &kept.file) {
                Ok(()) => kept.file.clone(),
                Err(error) => {
                    let Some(given) = NamedOtherwise::told_by(&error) else {
                        continue;
                    };
                    self.record.renamed(&kept, given);
                    self.keep();
                    given.to_owned()
                }
            };
            for file in &mut target.files {
                if file.name == partial.file {
                    file.name.clone_from(&given);
                }
            }
        }
    }
}

/// Whether an unfinished file still needs a later run: one listed and still this app's is deleted here, unless a restore waits or it is a recorded backup's own file, which waits only for the name it lost; one the folder says it did not delete waits even when it is gone, since a slow rename may just have named it.
fn is_left_unfinished(
    kept: &KeptBackup,
    target: &Target<'_>,
    is_recorded: bool,
    is_waited_for: &dyn Fn() -> bool,
) -> bool {
    if !target.lists(&kept.file) {
        return false;
    }
    if is_waited_for() {
        return true;
    }
    let ours = match kept.find_in(target.folder) {
        Found::AsWritten(_) if is_recorded => return name_of_partial(&kept.file).is_some(),
        Found::AsWritten(held) => held,
        Found::Another(held) => match is_cut_backup(kept, &held, target.folder) {
            Ok(true) => held,
            Ok(false) => return false,
            Err(_) => return true,
        },
        Found::Unreadable => return true,
        Found::Unidentified => return false,
    };
    is_waited_for() || target.folder.delete_if_holds(&kept.file, &ours).is_err()
}

/// What the name a partial file was to be given holds.
enum Named {
    Whole(KeptBackup),
    Nothing,
    /// The file could not be read now, or a restore waits.
    Unknown,
}

/// Looks for the backup under its own name even while its partial is still there, since a provider may rename by copying and then deleting.
fn find_named(kept: &KeptBackup, target: &Target<'_>, is_waited_for: &dyn Fn() -> bool) -> Named {
    let Some(name) = name_of_partial(&kept.file) else {
        return Named::Nothing;
    };
    let backup = KeptBackup {
        file: name.to_owned(),
        begun_ms: None,
        ..kept.clone()
    };
    if !backup.is_listed_in(&target.files) {
        return Named::Nothing;
    }
    if is_waited_for() {
        return Named::Unknown;
    }
    match backup.find_in(target.folder) {
        Found::AsWritten(_) => Named::Whole(backup),
        Found::Unreadable => Named::Unknown,
        Found::Another(_) | Found::Unidentified => Named::Nothing,
    }
}

/// What a backup left out to stay within the format's limits.
#[derive(Clone, Copy)]
struct LeftOut {
    history: Option<HistoryLeftOut>,
    covers: u32,
}

/// Writes the backup into memory and reads it whole once, so every folder it goes to gets the same checked bytes.
fn backup_bytes(
    snapshot: BackupSnapshot,
    making: &Making,
) -> Result<(Vec<u8>, LeftOut), FailureKind> {
    let header = BackupMaking {
        app_version: making.app_version.clone(),
        device: making.device.clone(),
        made_at_ms: u64::try_from(making.now_ms).unwrap_or_default(),
        utc_offset_minutes: making.utc_offset_minutes,
        tells_counts: true,
    };
    let exported = snapshot
        .write(&header, Vec::new())
        .map_err(|_| FailureKind::Unwritable)?;
    LibraryBackup::check(&exported.out[..]).map_err(|_| FailureKind::Unwritable)?;
    let left_out = LeftOut {
        history: exported.history_left_out.map(|left_out| HistoryLeftOut {
            sessions: left_out.sessions,
            kept_from_ms: left_out.kept_from_ms,
        }),
        covers: exported.covers_left_out,
    };
    Ok((exported.out, left_out))
}

fn put(folder: &dyn BackupFolder, partial: &str, bytes: &[u8]) -> Result<(), WriteFailure> {
    folder.put(partial, bytes).map_err(|error| {
        if error.kind() == io::ErrorKind::Unsupported {
            WriteFailure::Refused(FolderProblemKind::CannotHoldBackups)
        } else {
            WriteFailure::Failed(kind_of(&error))
        }
    })
}

/// A step a folder refuses for good means it can't hold backups, and any other failure that it can't be reached now.
fn refusal(error: &io::Error) -> WriteFailure {
    WriteFailure::Refused(if error.kind() == io::ErrorKind::Unsupported {
        FolderProblemKind::CannotHoldBackups
    } else {
        FolderProblemKind::Unreachable
    })
}

/// Deletes a file that still holds `held`, or finds it gone already, which a documents provider tells only by no longer listing it.
fn is_deleted(folder: &dyn BackupFolder, name: &str, held: &Contents) -> bool {
    folder.delete_if_holds(name, held).is_ok() || is_absent(folder, name)
}

fn is_absent(folder: &dyn BackupFolder, name: &str) -> bool {
    folder
        .names()
        .is_ok_and(|names| names.iter().all(|listed| listed != name))
}

/// Whether `held` is what a write of `bytes` leaves when it stops early.
fn is_start_of(bytes: &[u8], held: &Contents) -> bool {
    usize::try_from(held.size)
        .ok()
        .and_then(|size| bytes.get(..size))
        .is_some_and(|start| digest_of(start) == held.digest)
}

/// Whether the file `held` was read from is what a stopped run leaves of `partial`: nothing, or a backup without a password cut short, which a whole or sealed one saved there since never is; it fails when the file can't be read again to tell.
fn is_cut_backup(
    partial: &KeptBackup,
    held: &Contents,
    folder: &dyn BackupFolder,
) -> io::Result<bool> {
    let is_shorter = partial.size.is_some_and(|written| held.size < written);
    if name_of_partial(&partial.file).is_none() || !is_shorter {
        return Ok(false);
    }
    if held.size == 0 {
        return Ok(true);
    }
    let bytes = folder.read(&partial.file, held.size.saturating_add(1))?;
    let refusal = LibraryBackup::check(&bytes[..])
        .err()
        .and_then(|error| error.backup_refusal());
    Ok(digest_of(&bytes) == held.digest && refusal == Some(BackupRefusal::Damaged))
}

fn kind_of(error: &io::Error) -> FailureKind {
    if error.kind() == io::ErrorKind::StorageFull {
        FailureKind::OutOfSpace
    } else {
        FailureKind::Unwritable
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        let _ = write!(text, "{byte:02x}");
        text
    })
}
