use std::{
    path::Path,
    sync::{Mutex, OnceLock},
};

use crate::{
    AutomaticBackups, BackupRecord, BackupRun, FailureKind, HomeFolders, Making, SharedTurn,
    back_up_if_due, run::is_due,
};

/// A step of an automatic run that found a backup due, told as it happens.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AutomaticRun {
    Began,
    Ended(BackupRun),
}

type Follower = Box<dyn Fn(AutomaticRun) + Send + Sync>;

static FOLLOWER: OnceLock<Follower> = OnceLock::new();

/// Has every later automatic run in this process told to `follower`, the first to ask alone, whichever trigger starts the run.
pub fn follow_automatic_runs(follower: impl Fn(AutomaticRun) + Send + Sync + 'static) {
    drop(FOLLOWER.set(Box::new(follower)));
}

#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android runs automatic backups")
)]
pub(crate) fn tell_follower(step: AutomaticRun) {
    if let Some(follower) = FOLLOWER.get() {
        follower(step);
    }
}

struct Telling<Tell: Fn(AutomaticRun)> {
    tell: Tell,
    ended: BackupRun,
}

impl<Tell: Fn(AutomaticRun)> Drop for Telling<Tell> {
    fn drop(&mut self) {
        (self.tell)(AutomaticRun::Ended(self.ended));
    }
}

/// Backs up as `back_up_if_due` does, telling `tell` as a run that is due begins and how it ended, a panic included; one that is not due is told nothing of.
pub fn back_up_if_due_telling(
    data_folder: &Path,
    homes: &dyn HomeFolders,
    making: &Making,
    (folder_steps, turn): (&Mutex<()>, &impl SharedTurn),
    tell: impl Fn(AutomaticRun),
) -> BackupRun {
    let settings = AutomaticBackups::read(data_folder);
    let checked_at_ms = BackupRecord::read(data_folder).checked_at_ms;
    if !settings.on || !is_due(checked_at_ms, settings, making.now_ms) {
        return back_up_if_due(data_folder, homes, making, folder_steps, turn);
    }
    tell(AutomaticRun::Began);
    let mut telling = Telling {
        tell,
        ended: BackupRun::Failed(FailureKind::Crashed),
    };
    telling.ended = back_up_if_due(data_folder, homes, making, folder_steps, turn);
    telling.ended
}
