use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::sync::broadcast;

use crate::{
    FolderId, FolderRescan, FolderScan, LibraryError, ScanProgress, describe_error,
    ipc_brand::branded_number,
    scan_counts::{AdultLeftOut, Uncounted},
};

const SCAN_STATE_BACKLOG: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ScanId(u32);

impl Type for ScanId {
    fn definition(types: &mut Types) -> DataType {
        branded_number("ScanId", types)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ScanEnded {
    pub scan: ScanId,
    pub failure: Option<ScanFailure>,
}

impl ScanEnded {
    pub(crate) fn of<T>(scan: ScanId, result: &Result<T, LibraryError>) -> Self {
        Self {
            scan,
            failure: result.as_ref().err().map(ScanFailure::from),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ResultKept {
    UntilForgotten,
    Never,
}

impl ResultKept {
    pub(crate) fn or(self, other: Self) -> Self {
        match (self, other) {
            (Self::Never, Self::Never) => Self::Never,
            _ => Self::UntilForgotten,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderScanState {
    pub scan: ScanId,
    pub revision: u32,
    pub task: ScanTask,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ScanTask {
    Adding {
        started_by: StartedBy,
        being_added: Option<FolderBeingAdded>,
        step: ScanStep<FolderScan>,
    },
    Importing {
        being_added: FolderBeingAdded,
        folder: Option<FolderId>,
        step: ImportStep,
    },
    Rescanning {
        folder: FolderId,
        step: ScanStep<FolderRescan>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StartedBy {
    Page,
    App,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderBeingAdded {
    pub name: String,
    pub location: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ScanStep<Finished> {
    Running { count: ScanCount },
    Finished { result: Finished },
    Failed { failure: ScanFailure },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ImportStep {
    Queued,
    Running { count: ScanCount },
    Finished { result: FolderScan },
    Failed { failure: ScanFailure },
    Cancelled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "stage", rename_all = "camelCase")]
pub enum ScanCount {
    /// Left out, unless none were found yet, while 18+ series are, since any other number could count theirs.
    Finding { found: Option<u32> },
    /// Both left out, unless there is nothing to read, while 18+ series are, since any other number could count theirs.
    Reading {
        scanned: Option<u32>,
        total: Option<u32>,
    },
}

const NOTHING_FOUND_YET: ScanCount = ScanCount::Finding { found: Some(0) };

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ScanFailure {
    FolderUnreadable,
    FolderNotFound,
    FolderAlreadyInLibrary,
    Internal,
}

impl From<&LibraryError> for ScanFailure {
    fn from(error: &LibraryError) -> Self {
        match error {
            LibraryError::FolderUnreadable { .. }
            | LibraryError::FolderFellSilent { .. }
            | LibraryError::FolderReadsRefused { .. } => Self::FolderUnreadable,
            LibraryError::FolderNotFound { .. } => Self::FolderNotFound,
            LibraryError::FolderAlreadyInLibrary { .. }
            | LibraryError::AndroidImportAlreadyQueued => Self::FolderAlreadyInLibrary,
            _ => Self::Internal,
        }
    }
}

impl ScanTask {
    fn is_running(&self) -> bool {
        matches!(
            self,
            Self::Adding {
                step: ScanStep::Running { .. },
                ..
            } | Self::Importing {
                step: ImportStep::Queued | ImportStep::Running { .. },
                ..
            } | Self::Rescanning {
                step: ScanStep::Running { .. },
                ..
            }
        )
    }

    fn is_same_work(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Adding { .. }, Self::Adding { .. }) => true,
            (Self::Rescanning { folder, .. }, Self::Rescanning { folder: other, .. }) => {
                folder == other
            }
            (Self::Importing { .. }, _)
            | (_, Self::Importing { .. })
            | (Self::Adding { .. }, Self::Rescanning { .. })
            | (Self::Rescanning { .. }, Self::Adding { .. }) => false,
        }
    }

    fn counted(&mut self, progress: &ScanProgress) {
        match (self, progress) {
            (Self::Adding { being_added, .. }, ScanProgress::Adding { name, location }) => {
                *being_added = Some(FolderBeingAdded {
                    name: name.clone(),
                    location: location.clone(),
                });
            }
            (Self::Importing { .. } | Self::Rescanning { .. }, ScanProgress::Adding { .. }) => {}
            (
                Self::Importing { step, .. },
                ScanProgress::Finding { .. } | ScanProgress::Reading { .. },
            ) => {
                *step = ImportStep::Running {
                    count: count_of(progress),
                }
            }
            (
                Self::Adding { step, .. },
                ScanProgress::Finding { .. } | ScanProgress::Reading { .. },
            ) => {
                *step = ScanStep::Running {
                    count: count_of(progress),
                }
            }
            (
                Self::Rescanning { step, .. },
                ScanProgress::Finding { .. } | ScanProgress::Reading { .. },
            ) => {
                *step = ScanStep::Running {
                    count: count_of(progress),
                }
            }
        }
    }

    fn failed(&mut self, failure: ScanFailure) {
        match self {
            Self::Adding { step, .. } => *step = ScanStep::Failed { failure },
            Self::Rescanning { step, .. } => *step = ScanStep::Failed { failure },
            Self::Importing { step, .. } => *step = ImportStep::Failed { failure },
        }
    }
}

fn count_of(progress: &ScanProgress) -> ScanCount {
    match *progress {
        ScanProgress::Reading { scanned, total } => ScanCount::Reading {
            scanned: Some(scanned),
            total: Some(total),
        },
        ScanProgress::Finding { found } => ScanCount::Finding { found: Some(found) },
        ScanProgress::Adding { .. } => NOTHING_FOUND_YET,
    }
}

struct Entry {
    state: FolderScanState,
    kept: ResultKept,
}

#[derive(Default)]
struct ScanLog {
    last_scan: u32,
    last_revision: u32,
    entries: Vec<Entry>,
    adult: AdultLeftOut,
}

impl ScanLog {
    fn start(&mut self, task: ScanTask, kept: ResultKept) -> FolderScanState {
        self.entries
            .retain(|entry| entry.state.task.is_running() || !entry.state.task.is_same_work(&task));
        self.last_scan += 1;
        self.last_revision += 1;
        let state = FolderScanState {
            scan: ScanId(self.last_scan),
            revision: self.last_revision,
            task,
        };
        self.entries.push(Entry {
            state: state.clone(),
            kept,
        });
        state
    }

    fn change(
        &mut self,
        scan: ScanId,
        accepts: impl FnOnce(&ScanTask) -> bool,
        change: impl FnOnce(&mut ScanTask),
    ) -> Option<FolderScanState> {
        let at = self
            .entries
            .iter()
            .position(|entry| entry.state.scan == scan)?;
        let entry = self.entries.get_mut(at)?;
        if !accepts(&entry.state.task) {
            return None;
        }
        self.last_revision += 1;
        entry.state.revision = self.last_revision;
        change(&mut entry.state.task);
        let changed = entry.state.clone();
        if !changed.task.is_running() && entry.kept == ResultKept::Never {
            self.entries.remove(at);
        }
        Some(changed)
    }

    fn leave_out(&mut self, scan: ScanId) {
        self.entries.retain(|entry| entry.state.scan != scan);
    }

    fn forget(&mut self, forgotten: &[ScanId]) {
        self.entries.retain(|entry| {
            entry.state.task.is_running() || !forgotten.contains(&entry.state.scan)
        });
    }

    fn current(&self) -> Vec<FolderScanState> {
        self.entries
            .iter()
            .map(|entry| self.told(entry.state.clone()))
            .collect()
    }

    fn told(&self, state: FolderScanState) -> FolderScanState {
        state.told(self.adult.leaves_counts_out())
    }

    fn leave_adult_out(&mut self, adult: AdultLeftOut) -> Option<Vec<FolderScanState>> {
        let left_out_before = self.adult.leaves_counts_out();
        self.adult = adult;
        if left_out_before == adult.leaves_counts_out() {
            return None;
        }
        for entry in &mut self.entries {
            self.last_revision += 1;
            entry.state.revision = self.last_revision;
        }
        Some(self.current())
    }
}

#[derive(Clone)]
pub struct FolderScans {
    log: Arc<Mutex<ScanLog>>,
    told: broadcast::Sender<FolderScanState>,
    replaced: broadcast::Sender<()>,
}

impl Default for FolderScans {
    fn default() -> Self {
        Self {
            log: Arc::default(),
            told: broadcast::Sender::new(SCAN_STATE_BACKLOG),
            replaced: broadcast::Sender::new(SCAN_STATE_BACKLOG),
        }
    }
}

impl FolderScans {
    #[must_use]
    pub fn state_told(&self, state: FolderScanState) -> FolderScanState {
        self.log().told(state)
    }

    #[must_use]
    pub fn current(&self) -> Vec<FolderScanState> {
        self.log().current()
    }

    #[must_use]
    pub fn subscribe(&self) -> broadcast::Receiver<FolderScanState> {
        self.told.subscribe()
    }

    #[must_use]
    pub fn subscribe_replaced(&self) -> broadcast::Receiver<()> {
        self.replaced.subscribe()
    }

    pub fn forget(&self, scans: &[ScanId]) {
        self.log().forget(scans);
    }

    pub(crate) fn leaves_counts_out(&self) -> bool {
        self.log().adult.leaves_counts_out()
    }

    pub(crate) fn screenshot_mode_turned(&self, is_on: bool) {
        self.leave_adult_out(|adult| AdultLeftOut {
            screenshot_mode: is_on,
            ..adult
        });
    }

    pub(crate) fn adult_hiding_set(&self, hides_adult: bool) {
        self.leave_adult_out(|adult| AdultLeftOut {
            hides_adult,
            ..adult
        });
    }

    fn leave_adult_out(&self, change: impl FnOnce(AdultLeftOut) -> AdultLeftOut) {
        let mut log = self.log();
        let adult = change(log.adult);
        let Some(retold) = log.leave_adult_out(adult) else {
            return;
        };
        for state in retold {
            self.tell(state);
        }
        self.tell_all_again();
    }

    fn tell_all_again(&self) {
        if self.replaced.send(()).is_err() {
            tracing::trace!("no one follows the folder scans");
        }
    }

    pub(crate) fn start(&self, task: ScanTask, kept: ResultKept) -> ScanHandle {
        let mut log = self.log();
        let started = log.start(task, kept);
        let scan = started.scan;
        self.tell(log.told(started));
        ScanHandle {
            scans: self.clone(),
            scan,
            has_ended: false,
        }
    }

    fn change(&self, scan: ScanId, change: impl FnOnce(&mut ScanTask)) {
        let mut log = self.log();
        if let Some(changed) = log.change(scan, ScanTask::is_running, change) {
            self.tell(log.told(changed));
        }
    }

    /// Counts on from what an import showed when another scan reads the rest of its folder, never back.
    pub(crate) fn count_on(&self, scan: ScanId, left: u32, total: u32) {
        self.change(scan, |task| {
            let ScanTask::Importing {
                step: ImportStep::Running { count },
                ..
            } = task
            else {
                return;
            };
            let (shown, all) = match *count {
                ScanCount::Reading {
                    scanned: Some(scanned),
                    total: Some(before),
                } => (scanned, before.max(total)),
                ScanCount::Reading { .. } | ScanCount::Finding { .. } => (0, total),
            };
            *count = ScanCount::Reading {
                scanned: Some(shown.max(all.saturating_sub(left))),
                total: Some(all),
            };
        });
    }

    fn step(&self, scan: ScanId, progress: &ScanProgress) {
        self.change(scan, |task| task.counted(progress));
    }

    pub(crate) fn end_import(&self, scan: ScanId, result: &Result<FolderScan, LibraryError>) {
        self.change(scan, |task| match (task, result) {
            (ScanTask::Importing { step, .. }, Ok(scan)) => {
                *step = ImportStep::Finished {
                    result: scan.clone(),
                };
            }
            (task, result) => task.failed(failure_of(result)),
        });
    }

    pub(crate) fn cancel_import(&self, scan: ScanId) {
        let mut log = self.log();
        if let Some(changed) = log.change(
            scan,
            |task| matches!(task, ScanTask::Importing { step, .. } if !matches!(step, ImportStep::Cancelled)),
            |task| {
                if let ScanTask::Importing { step, .. } = task {
                    *step = ImportStep::Cancelled;
                }
            },
        ) {
            self.tell(log.told(changed));
        }
    }

    fn tell(&self, state: FolderScanState) {
        if self.told.send(state).is_err() {
            tracing::trace!("no one follows the folder scans");
        }
    }

    fn log(&self) -> MutexGuard<'_, ScanLog> {
        self.log.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[derive(Clone, Copy)]
pub(crate) enum ScanStarter {
    Page(ResultKept),
    App,
    DroppedFolder,
}

impl ScanStarter {
    pub(crate) fn kept(self) -> ResultKept {
        match self {
            Self::Page(kept) => kept,
            Self::App | Self::DroppedFolder => ResultKept::Never,
        }
    }

    pub(crate) fn adding(self) -> ScanTask {
        let started_by = match self {
            Self::Page(_) => StartedBy::Page,
            Self::App | Self::DroppedFolder => StartedBy::App,
        };
        adding(started_by)
    }
}

pub(crate) fn adding(started_by: StartedBy) -> ScanTask {
    ScanTask::Adding {
        started_by,
        being_added: None,
        step: ScanStep::Running {
            count: NOTHING_FOUND_YET,
        },
    }
}

pub(crate) fn rescanning(folder: FolderId) -> ScanTask {
    ScanTask::Rescanning {
        folder,
        step: ScanStep::Running {
            count: NOTHING_FOUND_YET,
        },
    }
}

pub(crate) struct ScanHandle {
    scans: FolderScans,
    scan: ScanId,
    has_ended: bool,
}

impl ScanHandle {
    pub(crate) fn id(&self) -> ScanId {
        self.scan
    }

    pub(crate) fn step(&self, progress: &ScanProgress) {
        self.scans.step(self.scan, progress);
    }

    pub(crate) fn linked(&self, id: FolderId) {
        self.scans.change(self.scan, |task| {
            if let ScanTask::Importing { folder, .. } = task {
                *folder = Some(id);
            }
        });
    }

    pub(crate) fn imported(mut self, result: &Result<FolderScan, LibraryError>) {
        self.has_ended = true;
        self.scans.end_import(self.scan, result);
    }

    /// Leaves an import running, whose end is told once another scan has read the rest of its folder.
    pub(crate) fn goes_on(mut self) {
        self.has_ended = true;
    }

    pub(crate) fn cancelled(mut self) {
        self.has_ended = true;
        self.scans.cancel_import(self.scan);
    }

    /// Ends a rescan another one repeats, which tells the result of both.
    pub(crate) fn left_to_its_repeat(mut self) {
        self.has_ended = true;
        self.scans.log().leave_out(self.scan);
        self.scans.tell_all_again();
    }

    pub(crate) fn added(mut self, result: &Result<FolderScan, LibraryError>) {
        self.has_ended = true;
        self.scans.change(self.scan, |task| match (task, result) {
            (ScanTask::Adding { step, .. }, Ok(scan)) => {
                *step = ScanStep::Finished {
                    result: scan.clone(),
                };
            }
            (task, result) => task.failed(failure_of(result)),
        });
    }

    pub(crate) fn rescanned(mut self, result: &Result<FolderRescan, LibraryError>) {
        self.has_ended = true;
        self.scans.change(self.scan, |task| match (task, result) {
            (ScanTask::Rescanning { step, .. }, Ok(rescan)) => {
                *step = ScanStep::Finished {
                    result: rescan.clone(),
                };
            }
            (task, result) => task.failed(failure_of(result)),
        });
    }
}

fn failure_of<T>(result: &Result<T, LibraryError>) -> ScanFailure {
    match result {
        Ok(_) => ScanFailure::Internal,
        Err(error) => {
            tracing::warn!(error = %describe_error(error), "a folder's scan failed");
            ScanFailure::from(error)
        }
    }
}

impl Drop for ScanHandle {
    fn drop(&mut self) {
        if !self.has_ended {
            self.scans
                .change(self.scan, |task| task.failed(ScanFailure::Internal));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::RescanOutcome;

    fn folder(id: &str) -> FolderId {
        serde_json::from_value(serde_json::json!(id)).expect("a folder id")
    }

    fn rescan_of(id: &str) -> FolderRescan {
        FolderRescan {
            id: folder(id),
            name: "Sample Comics".to_owned(),
            outcome: RescanOutcome::FoundEmpty,
            skipped_types: Vec::new(),
        }
    }

    fn reading(scanned: u32) -> ScanProgress {
        ScanProgress::Reading { scanned, total: 20 }
    }

    #[test]
    fn keeps_a_running_scan_with_its_latest_count() {
        let scans = FolderScans::default();
        let scan = scans.start(rescanning(folder("2")), ResultKept::Never);

        scan.step(&reading(3));
        scan.step(&reading(6));

        assert_eq!(
            scans.current(),
            [FolderScanState {
                scan: scan.id(),
                revision: 3,
                task: ScanTask::Rescanning {
                    folder: folder("2"),
                    step: ScanStep::Running {
                        count: ScanCount::Reading {
                            scanned: Some(6),
                            total: Some(20)
                        },
                    },
                },
            }],
        );
    }

    #[test]
    fn keeps_a_result_asked_for_until_it_is_forgotten() {
        let scans = FolderScans::default();
        let scan = scans.start(rescanning(folder("2")), ResultKept::UntilForgotten);
        let id = scan.id();
        scan.rescanned(&Ok(rescan_of("2")));

        assert_eq!(scans.current().len(), 1);

        scans.forget(&[id]);

        assert!(scans.current().is_empty());
    }

    #[test]
    fn keeps_no_result_nobody_asked_for() {
        let scans = FolderScans::default();
        let mut told = scans.subscribe();
        let scan = scans.start(rescanning(folder("2")), ResultKept::Never);

        scan.rescanned(&Ok(rescan_of("2")));

        assert!(scans.current().is_empty());
        let last = std::iter::from_fn(|| told.try_recv().ok()).last();
        assert!(matches!(
            last.map(|state| state.task),
            Some(ScanTask::Rescanning {
                step: ScanStep::Finished { .. },
                ..
            })
        ));
    }

    #[test]
    fn never_forgets_a_scan_still_running() {
        let scans = FolderScans::default();
        let scan = scans.start(adding(StartedBy::Page), ResultKept::UntilForgotten);

        scans.forget(&[scan.id()]);

        assert_eq!(scans.current().len(), 1);
    }

    #[test]
    fn leaves_an_ended_scan_as_it_ended() {
        let scans = FolderScans::default();
        let scan = scans.start(rescanning(folder("2")), ResultKept::UntilForgotten);
        let id = scan.id();
        scan.rescanned(&Err(LibraryError::FolderNotFound { id: folder("2") }));

        scans.change(id, |task| task.counted(&reading(9)));

        assert!(matches!(
            scans.current()[0].task,
            ScanTask::Rescanning {
                step: ScanStep::Failed {
                    failure: ScanFailure::FolderNotFound
                },
                ..
            }
        ));
    }

    #[test]
    fn fails_a_scan_dropped_before_it_ends() {
        let scans = FolderScans::default();
        let scan = scans.start(adding(StartedBy::Page), ResultKept::UntilForgotten);

        drop(scan);

        assert!(matches!(
            scans.current()[0].task,
            ScanTask::Adding {
                step: ScanStep::Failed {
                    failure: ScanFailure::Internal
                },
                ..
            }
        ));
    }

    #[test]
    fn replaces_a_kept_result_when_its_folder_is_scanned_again() {
        let scans = FolderScans::default();
        scans
            .start(rescanning(folder("2")), ResultKept::UntilForgotten)
            .rescanned(&Ok(rescan_of("2")));
        let other = scans.start(rescanning(folder("3")), ResultKept::UntilForgotten);

        let again = scans.start(rescanning(folder("2")), ResultKept::UntilForgotten);

        let kept: Vec<ScanId> = scans.current().iter().map(|state| state.scan).collect();
        assert_eq!(kept, [other.id(), again.id()]);
    }

    #[test]
    fn keeps_the_name_of_a_folder_being_added_while_it_is_counted() {
        let scans = FolderScans::default();
        let scan = scans.start(adding(StartedBy::Page), ResultKept::Never);
        scan.step(&ScanProgress::Adding {
            name: "Sample Comics".to_owned(),
            location: "/media/Sample Comics".to_owned(),
        });

        scan.step(&reading(4));

        assert!(matches!(
            &scans.current()[0].task,
            ScanTask::Adding {
                being_added: Some(FolderBeingAdded { name, .. }),
                step: ScanStep::Running { .. },
                ..
            } if name == "Sample Comics"
        ));
    }

    #[test]
    fn never_counts_an_import_back_when_another_scan_reads_the_rest() {
        let scans = FolderScans::default();
        let being_added = FolderBeingAdded {
            name: "Sample Comics".to_owned(),
            location: "Sample Cloud".to_owned(),
        };
        let import = ScanTask::Importing {
            being_added,
            folder: None,
            step: ImportStep::Queued,
        };
        let scan = scans.start(import, ResultKept::UntilForgotten);
        scan.step(&reading(15));

        let shown = [(5, 5), (8, 8), (3, 8), (24, 24), (2, 24)].map(|(left, total)| {
            scans.count_on(scan.id(), left, total);
            match scans.current().remove(0).task {
                ScanTask::Importing {
                    step:
                        ImportStep::Running {
                            count: ScanCount::Reading { scanned, total },
                        },
                    ..
                } => scanned.zip(total),
                _ => None,
            }
        });

        let expected = [(15, 20), (15, 20), (17, 20), (17, 24), (22, 24)];
        assert_eq!(shown, expected.map(Some));
    }

    #[test]
    fn numbers_every_change_after_the_one_before() {
        let scans = FolderScans::default();
        let mut told = scans.subscribe();
        let first = scans.start(adding(StartedBy::Page), ResultKept::Never);
        let second = scans.start(rescanning(folder("2")), ResultKept::Never);

        first.step(&reading(1));

        let revisions: Vec<u32> = std::iter::from_fn(|| told.try_recv().ok())
            .map(|state| state.revision)
            .collect();
        assert_eq!(revisions, [1, 2, 3]);
        assert!(second.id() > first.id());
    }
}
