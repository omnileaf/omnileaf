//! Every piece of backup work the app has under way or whose result nobody was told yet, kept here rather than with the page that began it, since a page can go while the work goes on.

use std::{
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    time::Instant,
};

use omnileaf_backup_job::{AutomaticRun, BackUpNow, RecentId, RestoreMark};
use omnileaf_engine::RestorePreview;
use serde::{Deserialize, Serialize};
use specta::Type;
use tokio::sync::watch;

use super::{ChosenBackup, HomeBackupChosen, RestoreOutcome, SavedCopy, UndoOutcome};
use crate::automatic_backups::now_ms;

/// Every piece of work in the order it began, with a number that grows at each change, so a list read late never replaces a newer one heard first.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupWorkList {
    pub(crate) revision: u32,
    pub(crate) works: Vec<BackupWork>,
}

/// One piece of backup work, running until it has an outcome.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupWork {
    pub(crate) id: u32,
    pub(crate) kind: BackupWorkKind,
    pub(crate) stage: BackupStage,
    /// When the work began or, if later, its system picker closed, crossing as a plain number, which holds every such date exactly.
    #[specta(type = i32)]
    began_at_ms: i64,
    pub(crate) fetched: Option<Fetched>,
    pub(crate) outcome: Option<BackupWorkOutcome>,
    /// Begun before the app was closed and settled at this launch, so no page of this run began it.
    pub(crate) settled_at_launch: bool,
    /// The mark of the restore this is, whose note is kept until its result is told.
    #[serde(skip)]
    pub(crate) mark: Option<RestoreMark>,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl BackupWork {
    fn reach(&mut self, stage: BackupStage, began: &mut Instant) -> bool {
        if self.stage == stage {
            return false;
        }
        log_stage(self, *began);
        *began = Instant::now();
        if self.stage == BackupStage::Picking {
            self.began_at_ms = now_ms();
        }
        self.stage = stage;
        true
    }

    /// The mark of a restore whose end is known once this is told, so its note is needed no more; work that broke leaves its note, which the next launch compares with the library.
    pub(crate) const fn told_mark(&self) -> Option<RestoreMark> {
        match self.outcome {
            Some(BackupWorkOutcome::Broke) => None,
            _ => self.mark,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum BackupWorkKind {
    GettingFile {
        source: BackupSource,
    },
    /// A restore, with the backup its confirmation showed, which a restore an earlier run of the app began no longer has.
    Restoring {
        source: BackupSource,
        previewed: Option<Previewed>,
    },
    /// The restore of a safety copy, with what its confirmation showed when one was chosen from Recent.
    Undoing {
        previewed: Option<Previewed>,
    },
    BackingUp,
    SavingCopy,
    AutomaticRun,
}

impl BackupWorkKind {
    const fn name(&self) -> &'static str {
        match self {
            Self::GettingFile { .. } => "getting a file",
            Self::Restoring { .. } => "restoring",
            Self::Undoing { .. } => "undoing",
            Self::BackingUp => "backing up",
            Self::SavingCopy => "saving a copy",
            Self::AutomaticRun => "automatic run",
        }
    }

    const fn can_be_cancelled(&self) -> bool {
        matches!(
            self,
            Self::GettingFile {
                source: BackupSource::File | BackupSource::Recent { .. }
            }
        )
    }
}

/// A backup as its confirmation showed it, with the handle it is kept under should the restore be refused for now.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Previewed {
    pub(crate) handle: String,
    pub(crate) preview: RestorePreview,
}

/// Where a backup to restore was asked for from.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum BackupSource {
    File,
    Recent {
        id: RecentId,
    },
    Home {
        /// The day in the backup's name once newer ones there could not be read, which the result names.
        older_day: Option<String>,
    },
}

#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl BackupSource {
    /// Where a restore that left word of `older_day` was asked for from.
    pub(crate) fn noted(older_day: Option<String>) -> Self {
        match older_day {
            Some(_) => Self::Home { older_day },
            None => Self::File,
        }
    }

    pub(crate) fn older_day(&self) -> Option<&str> {
        match self {
            Self::Home { older_day } => older_day.as_deref(),
            Self::File | Self::Recent { .. } => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum BackupStage {
    /// A backup already under way is let finish first, before a folder chosen meanwhile takes effect.
    Waiting,
    /// A system picker is open, so the work waits for the person.
    Picking,
    GettingFile,
    Checking,
    KeepingCopy,
    Restoring,
    Saving,
}

/// How much of a file has arrived, and the size its provider lists when it lists one, which may be wrong.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Fetched {
    /// Crosses as a plain number, which holds every size a backup may have exactly.
    #[specta(type = u32)]
    pub(crate) bytes: u64,
    #[specta(type = Option<u32>)]
    pub(crate) listed_bytes: Option<u64>,
}

/// How a piece of work ended, as its command answers it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) enum BackupWorkOutcome {
    Chosen {
        chosen: ChosenBackup,
    },
    ChosenAtHome {
        home: HomeBackupChosen,
    },
    RestoreEnded {
        outcome: RestoreOutcome,
    },
    /// A restore or its Undo stopped before its end, as the app was closed or on an error of its own, and the library's own mark tells that nothing changed.
    NotFinished,
    UndoEnded {
        outcome: UndoOutcome,
    },
    BackedUp {
        outcome: BackUpNow,
    },
    CopySaved {
        outcome: SavedCopy,
    },
    /// An automatic run ended, which the status on the Backups page tells and no notice does.
    AutomaticRunEnded,
    /// The work stopped on an error of the app's own; of a restore or its Undo, nothing tells whether it happened.
    Broke,
}

#[cfg_attr(
    not(target_os = "android"),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl BackupWorkOutcome {
    /// How a restore that changed nothing ends, by whether the copies written for it were let go of and whether whoever asked for it is still there to be told.
    pub(crate) fn once_dropped(self, are_dropped: bool, is_awaited: bool) -> Self {
        if are_dropped || is_awaited {
            self
        } else {
            Self::Broke
        }
    }

    /// What the command of a restore that ended this way answers.
    pub(crate) fn restore_answer(self) -> RestoreOutcome {
        match self {
            Self::RestoreEnded { outcome } => outcome,
            Self::UndoEnded { outcome } => outcome.into(),
            _ => RestoreOutcome::Failed,
        }
    }

    /// What the command of an Undo that ended this way answers.
    pub(crate) const fn undo_answer(&self) -> UndoOutcome {
        match self {
            Self::UndoEnded { outcome } => *outcome,
            _ => UndoOutcome::Failed,
        }
    }
}

impl BackupWorkOutcome {
    /// Whether the person ended the work themselves, or it is told where it always is, so nothing waits to be told.
    const fn tells_nothing(&self) -> bool {
        matches!(
            self,
            Self::AutomaticRunEnded
                | Self::Chosen {
                    chosen: ChosenBackup::Cancelled | ChosenBackup::GivenUp
                }
                | Self::CopySaved {
                    outcome: SavedCopy::Cancelled
                }
        )
    }

    /// The handle of a backup that arrived and waits to be previewed.
    fn handle(&self) -> Option<&str> {
        match self {
            Self::Chosen { chosen } => chosen.handle(),
            Self::ChosenAtHome { home } => home.chosen.handle(),
            _ => None,
        }
    }
}

/// The one list of backup work in the app, which every clone shares.
#[derive(Clone)]
pub(crate) struct BackupWorks {
    /// Held only to read or change the list, never while anything else is asked: the store of chosen backups is locked before it.
    kept: Arc<Mutex<Kept>>,
    told: watch::Sender<BackupWorkList>,
}

#[derive(Default)]
struct Kept {
    list: BackupWorkList,
    last_id: u32,
    running: Vec<Running>,
}

/// What is kept of work only while it runs.
struct Running {
    id: u32,
    stage_began: Instant,
    /// Its file was read, so it ends by its own result and no cancel.
    is_read: bool,
    is_cancelled: Arc<AtomicBool>,
}

impl Default for BackupWorks {
    fn default() -> Self {
        Self {
            kept: Arc::default(),
            told: watch::Sender::new(BackupWorkList::default()),
        }
    }
}

impl BackupWorks {
    pub(crate) fn current(&self) -> BackupWorkList {
        self.kept().list.clone()
    }

    pub(crate) fn subscribe(&self) -> watch::Receiver<BackupWorkList> {
        self.told.subscribe()
    }

    /// Hands the work that ended, with its result, to the first who asks and nothing to anyone after, so each result is told once whoever tells it.
    pub(crate) fn take(&self, id: u32) -> Option<BackupWork> {
        let mut kept = self.kept();
        let at = kept
            .list
            .works
            .iter()
            .position(|work| work.id == id && work.outcome.is_some())?;
        let taken = kept.list.works.remove(at);
        self.tell(kept);
        Some(taken)
    }

    /// Ends a fetch somebody asked for while its file arrives or is checked, answering whether it did; from then on the fetch notes nothing and its file is let go.
    pub(crate) fn cancel(&self, id: u32) -> bool {
        let is_fetching = |work: &BackupWork| {
            work.id == id
                && work.outcome.is_none()
                && matches!(work.stage, BackupStage::GettingFile | BackupStage::Checking)
                && work.kind.can_be_cancelled()
        };
        let mut kept = self.kept();
        let fetching = kept.list.works.iter().position(is_fetching);
        let running = kept
            .running
            .iter()
            .position(|running| running.id == id && !running.is_read);
        let (Some(at), Some(running)) = (fetching, running) else {
            return false;
        };
        let work = kept.list.works.remove(at);
        let running = kept.running.swap_remove(running);
        running.is_cancelled.store(true, Ordering::Relaxed);
        log_stage(&work, running.stage_began);
        self.tell(kept);
        true
    }

    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn tell(&self, mut kept: MutexGuard<'_, Kept>) {
        kept.list.revision = kept.list.revision.saturating_add(1);
        self.told.send_replace(kept.list.clone());
    }
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl BackupWorks {
    /// Lists work as running until the returned guard ends it or is dropped, so work whose command failed, panicked or went away never stays running.
    pub(crate) fn begin(&self, kind: BackupWorkKind, stage: BackupStage) -> Working {
        let mut kept = self.kept();
        kept.last_id = kept.last_id.saturating_add(1);
        let id = kept.last_id;
        let is_cancelled = Arc::<AtomicBool>::default();
        kept.running.push(Running {
            id,
            stage_began: Instant::now(),
            is_read: false,
            is_cancelled: Arc::clone(&is_cancelled),
        });
        kept.list.works.push(BackupWork {
            id,
            kind,
            stage,
            began_at_ms: now_ms(),
            fetched: None,
            outcome: None,
            settled_at_launch: false,
            mark: None,
        });
        self.tell(kept);
        Working(Progress {
            works: self.clone(),
            id,
            is_cancelled,
        })
    }

    /// Lists how a restore or an Undo from before the app was closed ended, once and never as running.
    pub(crate) fn settled_at_launch(
        &self,
        kind: BackupWorkKind,
        mark: RestoreMark,
        outcome: BackupWorkOutcome,
    ) {
        let mut kept = self.kept();
        kept.last_id = kept.last_id.saturating_add(1);
        let id = kept.last_id;
        kept.list.works.push(BackupWork {
            id,
            kind,
            stage: BackupStage::Restoring,
            began_at_ms: now_ms(),
            fetched: None,
            outcome: Some(outcome),
            settled_at_launch: true,
            mark: Some(mark),
        });
        self.tell(kept);
    }

    /// Whether the backup under `handle` arrived and no page has shown it yet.
    pub(crate) fn awaits_preview(&self, handle: &str) -> bool {
        self.kept().list.works.iter().any(|work| {
            work.outcome
                .as_ref()
                .is_some_and(|outcome| outcome.handle() == Some(handle))
        })
    }

    /// Forgets the backups that arrived and are no longer held, since their preview could restore nothing.
    pub(crate) fn forget_let_go(&self, is_held: impl Fn(&str) -> bool) {
        let mut let_go = self.arrived();
        let_go.retain(|(_, handle)| !is_held(handle));
        if let_go.is_empty() {
            return;
        }
        let mut kept = self.kept();
        let before = kept.list.works.len();
        kept.list
            .works
            .retain(|work| let_go.iter().all(|(id, _)| *id != work.id));
        if kept.list.works.len() != before {
            self.tell(kept);
        }
    }

    /// The backups that arrived and wait to be previewed, by the work that got them and their handle.
    fn arrived(&self) -> Vec<(u32, String)> {
        self.kept()
            .list
            .works
            .iter()
            .filter_map(|work| Some((work.id, work.outcome.as_ref()?.handle()?.to_owned())))
            .collect()
    }

    /// Changes work that still runs, answering whether it does.
    fn change(&self, id: u32, change: impl FnOnce(&mut BackupWork, &mut Instant) -> bool) -> bool {
        let mut kept = self.kept();
        let Kept { list, running, .. } = &mut *kept;
        let work = list
            .works
            .iter_mut()
            .find(|work| work.id == id && work.outcome.is_none());
        let running = running.iter_mut().find(|running| running.id == id);
        let (Some(work), Some(running)) = (work, running) else {
            return false;
        };
        if change(work, &mut running.stage_began) {
            self.tell(kept);
        }
        true
    }

    fn end(&self, id: u32, outcome: BackupWorkOutcome) {
        let mut kept = self.kept();
        let Kept { list, running, .. } = &mut *kept;
        let at = list
            .works
            .iter()
            .position(|work| work.id == id && work.outcome.is_none());
        let running_at = running.iter().position(|running| running.id == id);
        let (Some(at), Some(running_at)) = (at, running_at) else {
            return;
        };
        let ended = running.swap_remove(running_at);
        let mut work = list.works.remove(at);
        log_stage(&work, ended.stage_began);
        if !outcome.tells_nothing() {
            work.outcome = Some(outcome);
            list.works.insert(at, work);
        }
        self.tell(kept);
    }
}

/// Says how long a stage took and how much arrived, never what or from where.
fn log_stage(work: &BackupWork, began: Instant) {
    tracing::info!(
        work = work.kind.name(),
        stage = ?work.stage,
        ms = u64::try_from(began.elapsed().as_millis()).unwrap_or(u64::MAX),
        bytes = work.fetched.map(|fetched| fetched.bytes),
        "a stage of backup work ended"
    );
}

/// Notes how work under way is going, from wherever a part of it runs; once the work ended it notes nothing.
#[derive(Clone)]
pub(crate) struct Progress {
    works: BackupWorks,
    id: u32,
    is_cancelled: Arc<AtomicBool>,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl Progress {
    /// Notes the stage the work is at now, answering whether it still runs, which a fetch that was cancelled does not.
    pub(crate) fn reached(&self, stage: BackupStage) -> bool {
        self.works
            .change(self.id, |work, began| work.reach(stage, began))
    }

    /// Whether the work was cancelled, which is asked as often as its file has records.
    pub(crate) fn is_cancelled(&self) -> bool {
        self.is_cancelled.load(Ordering::Relaxed)
    }

    /// Notes that the work's file was read, after which a cancel is refused, answering whether none came first.
    pub(crate) fn was_read(&self) -> bool {
        let mut kept = self.works.kept();
        let running = kept
            .running
            .iter_mut()
            .find(|running| running.id == self.id);
        running.map(|running| running.is_read = true).is_some()
    }

    /// Waits until the work is past `stage`, or no longer runs.
    pub(crate) async fn left(&self, stage: BackupStage) {
        self.until(|work| work.stage != stage).await;
    }

    /// Waits until the work no longer runs.
    pub(crate) async fn ended(&self) {
        self.until(|_| false).await;
    }

    async fn until(&self, is_so: impl Fn(&BackupWork) -> bool) {
        let id = self.id;
        let mut told = self.works.subscribe();
        let is_past = |list: &BackupWorkList| {
            list.works
                .iter()
                .all(|work| work.id != id || work.outcome.is_some() || is_so(work))
        };
        drop(told.wait_for(is_past).await);
    }

    /// The mark of the restore this is, once it was noted.
    pub(crate) fn mark(&self) -> Option<RestoreMark> {
        let kept = self.works.kept();
        let work = kept.list.works.iter().find(|work| work.id == self.id)?;
        work.mark
    }

    pub(crate) fn marked(&self, mark: RestoreMark) {
        self.works.change(self.id, |work, _| {
            work.mark = Some(mark);
            false
        });
    }

    /// Notes how much of the file has arrived, the first time as the end of the picking, and nothing once the file is checked.
    pub(crate) fn fetched(&self, fetched: Fetched) {
        self.works.change(self.id, |work, began| {
            if !matches!(work.stage, BackupStage::Picking | BackupStage::GettingFile) {
                return false;
            }
            let has_moved = work.reach(BackupStage::GettingFile, began);
            let has_grown = work.fetched.replace(fetched) != Some(fetched);
            has_moved || has_grown
        });
    }
}

/// Work under way, which ends as broken when dropped before it is said to have ended.
pub(crate) struct Working(Progress);

impl std::ops::Deref for Working {
    type Target = Progress;

    fn deref(&self) -> &Progress {
        &self.0
    }
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
impl Working {
    pub(crate) fn ended(self, outcome: BackupWorkOutcome) {
        self.works.end(self.id, outcome);
    }

    /// Ends the work as its command answers, an error of the app's own as broken.
    pub(crate) fn answered<T: Clone, E>(
        self,
        answer: Result<T, E>,
        outcome: impl FnOnce(T) -> BackupWorkOutcome,
    ) -> Result<T, E> {
        if let Ok(answer) = &answer {
            self.ended(outcome(answer.clone()));
        }
        answer
    }

    /// Ends getting a backup as its command answers, and forgets a result whose backup was let go before it was listed.
    pub(crate) fn arrived<T: Clone, E>(
        self,
        answer: Result<T, E>,
        outcome: impl FnOnce(T) -> BackupWorkOutcome,
        is_held: impl Fn(&str) -> bool,
    ) -> Result<T, E> {
        let works = self.works.clone();
        let answer = self.answered(answer, outcome);
        works.forget_let_go(is_held);
        answer
    }
}

impl Drop for Working {
    fn drop(&mut self) {
        self.works.end(self.id, BackupWorkOutcome::Broke);
    }
}

/// Lists each automatic run for as long as it runs; two may overlap for a moment, as one finds the folders taken by the other.
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android offers backups so far")
)]
pub(crate) fn lists_automatic_runs(works: BackupWorks) -> impl Fn(AutomaticRun) + Send + Sync {
    let running = Mutex::new(Vec::new());
    move |step| {
        let mut running = running.lock().unwrap_or_else(PoisonError::into_inner);
        match step {
            AutomaticRun::Began => {
                running.push(works.begin(BackupWorkKind::AutomaticRun, BackupStage::Saving));
            }
            AutomaticRun::Ended(_) => {
                if let Some(working) = running.pop() {
                    working.ended(BackupWorkOutcome::AutomaticRunEnded);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        cell::Cell,
        panic::{AssertUnwindSafe, catch_unwind},
    };

    use omnileaf_backup_job::{BackupPlace, FailureKind};

    use super::{
        super::{CopyFailure, Refusal},
        *,
    };

    fn backed_up() -> BackupWorkOutcome {
        BackupWorkOutcome::BackedUp {
            outcome: BackUpNow::Written {
                place: BackupPlace::InsideApp,
            },
        }
    }

    fn refused() -> BackupWorkOutcome {
        BackupWorkOutcome::Chosen {
            chosen: ChosenBackup::Refused {
                refusal: Refusal::Damaged,
            },
        }
    }

    fn arrived(handle: &str) -> BackupWorkOutcome {
        BackupWorkOutcome::Chosen {
            chosen: ChosenBackup::NeedsPassword {
                handle: handle.to_owned(),
            },
        }
    }

    fn preview() -> RestorePreview {
        RestorePreview {
            made_at_ms: None,
            utc_offset_minutes: None,
            device: None,
            holds: None,
            newest_history_at_ms: None,
            read_since: false,
        }
    }

    fn getting_file() -> BackupWorkKind {
        BackupWorkKind::GettingFile {
            source: BackupSource::File,
        }
    }

    fn told(works: &BackupWorks) -> Vec<(BackupStage, Option<BackupWorkOutcome>)> {
        works
            .current()
            .works
            .into_iter()
            .map(|work| (work.stage, work.outcome))
            .collect()
    }

    #[test]
    fn work_goes_through_its_stages_in_order_and_ends_with_its_result() {
        let works = BackupWorks::default();
        let mut stages = Vec::new();
        let mut note = || stages.push(works.current().works[0].stage);

        let working = works.begin(
            BackupWorkKind::Restoring {
                source: BackupSource::File,
                previewed: Some(Previewed {
                    handle: "held".to_owned(),
                    preview: preview(),
                }),
            },
            BackupStage::KeepingCopy,
        );
        note();
        working.reached(BackupStage::Restoring);
        note();
        working.ended(BackupWorkOutcome::RestoreEnded {
            outcome: RestoreOutcome::Failed,
        });

        assert_eq!(stages, [BackupStage::KeepingCopy, BackupStage::Restoring]);
        assert_eq!(
            told(&works),
            [(
                BackupStage::Restoring,
                Some(BackupWorkOutcome::RestoreEnded {
                    outcome: RestoreOutcome::Failed
                })
            )]
        );
    }

    #[test]
    fn a_backup_into_a_folder_just_chosen_is_listed_as_waiting_until_the_one_under_way_ended() {
        let works = BackupWorks::default();
        let under_way = works.begin(BackupWorkKind::BackingUp, BackupStage::Saving);
        let waiting = works.begin(BackupWorkKind::BackingUp, BackupStage::Waiting);
        let stages = || {
            works
                .current()
                .works
                .iter()
                .map(|work| work.stage)
                .collect::<Vec<_>>()
        };
        let at_first = stages();

        under_way.ended(backed_up());
        waiting.reached(BackupStage::Saving);

        assert_eq!(at_first, [BackupStage::Saving, BackupStage::Waiting]);
        assert_eq!(stages(), [BackupStage::Saving, BackupStage::Saving]);
    }

    #[test]
    fn a_fetch_and_a_backup_run_at_once_and_end_apart() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::Picking);
        let backup = works.begin(BackupWorkKind::BackingUp, BackupStage::Saving);

        fetch.fetched(Fetched {
            bytes: 5,
            listed_bytes: Some(10),
        });
        backup.ended(backed_up());

        let works_now = works.current().works;
        assert_ne!(works_now[0].id, works_now[1].id);
        assert_eq!(works_now[0].stage, BackupStage::GettingFile);
        assert_eq!(works_now[0].fetched.map(|fetched| fetched.bytes), Some(5));
        assert_eq!(works_now[0].outcome, None);
        assert_eq!(works_now[1].outcome, Some(backed_up()));
        fetch.ended(refused());
        assert_eq!(works.current().works[0].outcome, Some(refused()));
    }

    #[test]
    fn work_ends_on_every_way_out_of_its_command() {
        let works = BackupWorks::default();
        let begin = || works.begin(BackupWorkKind::BackingUp, BackupStage::Saving);

        let answer = begin().answered(Ok::<_, ()>(FailureKind::OutOfSpace), |failure| {
            BackupWorkOutcome::BackedUp {
                outcome: BackUpNow::Failed { failure },
            }
        });
        let error = begin().answered(Err::<FailureKind, _>("stopped"), |_| backed_up());
        drop(begin());
        let panicked = catch_unwind(AssertUnwindSafe(|| {
            let _working = begin();
            panic!("the command panics");
        }));

        assert_eq!(answer, Ok(FailureKind::OutOfSpace));
        assert_eq!(error, Err("stopped"));
        assert!(panicked.is_err());
        let outcomes: Vec<_> = works
            .current()
            .works
            .into_iter()
            .map(|work| work.outcome)
            .collect();
        assert_eq!(
            outcomes,
            [
                Some(BackupWorkOutcome::BackedUp {
                    outcome: BackUpNow::Failed {
                        failure: FailureKind::OutOfSpace
                    }
                }),
                Some(BackupWorkOutcome::Broke),
                Some(BackupWorkOutcome::Broke),
                Some(BackupWorkOutcome::Broke),
            ]
        );
    }

    #[test]
    fn work_the_person_cancelled_or_never_asked_for_leaves_no_result() {
        let works = BackupWorks::default();

        works
            .begin(getting_file(), BackupStage::Picking)
            .ended(BackupWorkOutcome::Chosen {
                chosen: ChosenBackup::Cancelled,
            });
        works
            .begin(BackupWorkKind::SavingCopy, BackupStage::Saving)
            .ended(BackupWorkOutcome::CopySaved {
                outcome: SavedCopy::Cancelled,
            });
        works
            .begin(BackupWorkKind::AutomaticRun, BackupStage::Saving)
            .ended(BackupWorkOutcome::AutomaticRunEnded);

        assert!(works.current().works.is_empty());
    }

    fn fetched(bytes: u64) -> Fetched {
        Fetched {
            bytes,
            listed_bytes: None,
        }
    }

    #[test]
    fn a_fetch_is_cancelled_only_once_its_file_arrives_and_then_notes_nothing_more() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::Picking);
        let id = works.current().works[0].id;

        let while_picking = works.cancel(id);
        fetch.fetched(fetched(1));
        let while_fetching = works.cancel(id);
        let again = works.cancel(id);
        let after = works.current();
        fetch.fetched(fetched(2));
        let is_checked = fetch.reached(BackupStage::Checking);
        fetch.ended(refused());

        assert!(!while_picking && while_fetching && !again);
        assert!(!is_checked);
        assert!(after.works.is_empty());
        assert_eq!(works.current(), after);
    }

    #[test]
    fn a_cancel_as_the_file_is_checked_ends_the_fetch_and_tells_whoever_checks_it() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::GettingFile);
        let checking = Progress::clone(&fetch);
        let id = works.current().works[0].id;
        fetch.reached(BackupStage::Checking);
        let before = checking.is_cancelled();

        let is_cancelled = works.cancel(id);
        let after = works.current();
        let was_read = checking.was_read();
        fetch.ended(refused());

        assert!(!before && is_cancelled && checking.is_cancelled());
        assert!(!was_read);
        assert!(after.works.is_empty());
        assert_eq!(works.current(), after);
    }

    #[test]
    fn a_cancel_once_the_file_was_read_is_refused_and_changes_nothing() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::GettingFile);
        let id = works.current().works[0].id;
        fetch.reached(BackupStage::Checking);

        let was_read = fetch.was_read();
        let once_read = works.cancel(id);
        let still_runs = fetch.reached(BackupStage::Checking);
        fetch.ended(refused());
        let once_ended = works.cancel(id);

        assert!(was_read && still_runs);
        assert!(!once_read && !once_ended);
        assert_eq!(told(&works), [(BackupStage::Checking, Some(refused()))]);
    }

    #[test]
    fn bytes_told_once_the_file_was_read_do_not_open_it_to_a_cancel_again() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::Picking);
        fetch.fetched(fetched(1));
        fetch.reached(BackupStage::Checking);
        fetch.was_read();
        let checked = works.current();

        fetch.fetched(fetched(2));

        assert_eq!(works.current(), checked);
        assert!(!works.cancel(checked.works[0].id));
    }

    #[test]
    fn a_fetch_that_ended_while_its_file_arrived_keeps_its_result_from_a_cancel() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::GettingFile);
        let id = works.current().works[0].id;

        fetch.ended(refused());
        let is_cancelled = works.cancel(id);

        assert!(!is_cancelled);
        assert_eq!(told(&works), [(BackupStage::GettingFile, Some(refused()))]);
    }

    #[test]
    fn work_begins_again_when_its_picker_closes() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::Picking);
        let set_start = |ms| works.kept().list.works[0].began_at_ms = ms;
        let start = || works.current().works[0].began_at_ms;

        set_start(1);
        fetch.reached(BackupStage::GettingFile);
        let once_picked = start();
        set_start(2);
        fetch.reached(BackupStage::Checking);

        assert!(once_picked > 1);
        assert_eq!(start(), 2);
    }

    #[test]
    fn only_a_backup_somebody_chose_can_be_cancelled() {
        let kinds = [
            BackupWorkKind::GettingFile {
                source: BackupSource::Home { older_day: None },
            },
            BackupWorkKind::Restoring {
                source: BackupSource::File,
                previewed: None,
            },
            BackupWorkKind::Undoing { previewed: None },
            BackupWorkKind::BackingUp,
        ];
        for kind in kinds {
            for stage in [
                BackupStage::GettingFile,
                BackupStage::Checking,
                BackupStage::KeepingCopy,
                BackupStage::Restoring,
            ] {
                let works = BackupWorks::default();
                let working = works.begin(kind.clone(), stage);

                assert!(!works.cancel(works.current().works[0].id));
                assert!(!working.is_cancelled());
                assert_eq!(works.current().works.len(), 1);
            }
        }
    }

    #[test]
    fn cancelling_one_fetch_leaves_the_other_running() {
        let works = BackupWorks::default();
        let _cancelled = works.begin(getting_file(), BackupStage::GettingFile);
        let kept = works.begin(getting_file(), BackupStage::GettingFile);

        works.cancel(works.current().works[0].id);

        assert!(kept.reached(BackupStage::Checking));
        assert_eq!(told(&works), [(BackupStage::Checking, None)]);
    }

    #[test]
    fn a_result_is_handed_over_once_and_never_while_the_work_runs() {
        let works = BackupWorks::default();
        let working = works.begin(BackupWorkKind::SavingCopy, BackupStage::Saving);
        let id = works.current().works[0].id;

        let early = works.take(id);
        working.ended(BackupWorkOutcome::CopySaved {
            outcome: SavedCopy::Failed {
                failure: CopyFailure::Unwritable,
            },
        });
        let first = works.take(id);
        let second = works.take(id);

        assert_eq!(early, None);
        assert!(first.is_some());
        assert_eq!(second, None);
    }

    #[tokio::test]
    async fn every_change_is_told_with_a_higher_revision() {
        let works = BackupWorks::default();
        let mut told = works.subscribe();
        let before = told.borrow_and_update().revision;

        let working = works.begin(BackupWorkKind::BackingUp, BackupStage::Saving);
        told.changed().await.unwrap();
        let begun = told.borrow_and_update().clone();
        working.reached(BackupStage::Saving);
        let is_quiet = !told.has_changed().unwrap();
        working.ended(backed_up());
        told.changed().await.unwrap();
        let ended = told.borrow_and_update().clone();

        assert!(before < begun.revision && begun.revision < ended.revision);
        assert!(is_quiet);
        assert_eq!(ended, works.current());
    }

    #[test]
    fn automatic_runs_are_listed_while_they_run_and_leave_no_result() {
        use omnileaf_backup_job::BackupRun;

        let works = BackupWorks::default();
        let follow = lists_automatic_runs(works.clone());

        follow(AutomaticRun::Began);
        follow(AutomaticRun::Began);
        let overlapping = works.current().works.len();
        follow(AutomaticRun::Ended(BackupRun::Busy));
        follow(AutomaticRun::Ended(BackupRun::Unchanged));

        assert_eq!(overlapping, 2);
        assert!(works.current().works.is_empty());
    }

    #[test]
    fn a_backup_that_arrived_waits_for_its_preview_until_it_is_let_go() {
        let works = BackupWorks::default();
        works
            .begin(getting_file(), BackupStage::Checking)
            .ended(arrived("held"));
        works
            .begin(BackupWorkKind::BackingUp, BackupStage::Saving)
            .ended(backed_up());

        works.forget_let_go(|handle| handle == "held");
        let while_held = works.awaits_preview("held");
        works.forget_let_go(|_| false);

        assert!(while_held);
        assert!(!works.awaits_preview("held"));
        assert_eq!(works.current().works.len(), 1);
    }

    #[test]
    fn the_list_is_free_while_the_store_of_chosen_backups_is_asked() {
        let works = BackupWorks::default();
        works
            .begin(getting_file(), BackupStage::Checking)
            .ended(arrived("held"));
        let was_free = Cell::new(false);

        works.forget_let_go(|_| {
            was_free.set(works.kept.try_lock().is_ok());
            true
        });

        assert!(was_free.get());
    }

    #[test]
    fn a_backup_let_go_before_its_result_was_listed_is_offered_to_no_page() {
        let works = BackupWorks::default();
        let begin = || works.begin(getting_file(), BackupStage::Checking);

        let let_go = begin().arrived(Ok::<_, ()>("gone"), arrived, |_| false);
        let after_let_go = works.current().works.len();
        let held = begin().arrived(Ok::<_, ()>("held"), arrived, |handle| handle == "held");

        assert_eq!(after_let_go, 0);
        assert_eq!((let_go, held), (Ok("gone"), Ok("held")));
        assert!(works.awaits_preview("held"));
    }

    #[test]
    fn a_restore_that_broke_leaves_its_note_and_one_that_ended_does_not() {
        let works = BackupWorks::default();
        let begin = || {
            let working = works.begin(
                BackupWorkKind::Undoing { previewed: None },
                BackupStage::Restoring,
            );
            working.marked([3; 16]);
            working
        };

        drop(begin());
        begin().ended(BackupWorkOutcome::NotFinished);

        let marks: Vec<_> = works
            .current()
            .works
            .iter()
            .map(BackupWork::told_mark)
            .collect();
        assert_eq!(marks, [None, Some([3; 16])]);
    }

    #[tokio::test]
    async fn a_result_settled_at_launch_is_listed_once_and_never_as_running() {
        let works = BackupWorks::default();
        let before = works.current().revision;

        works.settled_at_launch(
            BackupWorkKind::Undoing { previewed: None },
            [3; 16],
            BackupWorkOutcome::NotFinished,
        );

        let list = works.current();
        assert_eq!(list.revision, before + 1);
        assert!(list.works[0].settled_at_launch);
        assert_eq!(list.works[0].told_mark(), Some([3; 16]));
        assert_eq!(works.take(list.works[0].id), list.works.first().cloned());
    }

    #[test]
    fn a_failed_restore_whose_copy_stays_is_told_as_failed_to_whoever_waits_for_it() {
        let failed = BackupWorkOutcome::RestoreEnded {
            outcome: RestoreOutcome::Failed,
        };

        for are_dropped in [true, false] {
            assert_eq!(failed.clone().once_dropped(are_dropped, true), failed);
        }
        assert_eq!(failed.clone().once_dropped(true, false), failed);
        assert_eq!(failed.once_dropped(false, false), BackupWorkOutcome::Broke);
    }

    #[tokio::test]
    async fn picking_is_left_at_the_first_word_of_the_file_and_when_the_work_ends() {
        let works = BackupWorks::default();
        let fetch = works.begin(getting_file(), BackupStage::Picking);
        let cancelled = works.begin(getting_file(), BackupStage::Picking);
        let (picked, gone) = (Progress::clone(&fetch), Progress::clone(&cancelled));

        let before =
            tokio::time::timeout(std::time::Duration::ZERO, picked.left(BackupStage::Picking))
                .await;
        fetch.fetched(Fetched {
            bytes: 0,
            listed_bytes: None,
        });
        cancelled.ended(BackupWorkOutcome::Chosen {
            chosen: ChosenBackup::Cancelled,
        });

        assert!(before.is_err());
        picked.left(BackupStage::Picking).await;
        gone.left(BackupStage::Picking).await;
    }
}
