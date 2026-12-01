use std::sync::Mutex;

use omnileaf_engine::{FolderId, FolderRescan, FolderScan, ScanProgress};
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, ipc::Channel};
use tauri_specta::Event;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ScanTask {
    Adding,
    Rescanning { folder: FolderId },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ScanStep {
    Started,
    Running { progress: ScanProgress },
    Added { scan: FolderScan },
    Rescanned { rescan: FolderRescan },
    Failed,
}

impl ScanStep {
    fn is_running(&self) -> bool {
        matches!(self, Self::Started | Self::Running { .. })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FolderScanState {
    pub(crate) scan: u32,
    pub(crate) revision: u32,
    pub(crate) task: ScanTask,
    pub(crate) step: ScanStep,
    pub(crate) being_added: Option<FolderBeingAdded>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FolderBeingAdded {
    pub(crate) name: String,
    pub(crate) location: String,
}

#[derive(Default)]
struct ScanLog {
    last_scan: u32,
    last_revision: u32,
    scans: Vec<FolderScanState>,
}

impl ScanLog {
    fn start(&mut self, task: ScanTask) -> FolderScanState {
        self.scans
            .retain(|kept| kept.task != task || kept.step.is_running());
        self.last_scan += 1;
        self.last_revision += 1;
        let started = FolderScanState {
            scan: self.last_scan,
            revision: self.last_revision,
            task,
            step: ScanStep::Started,
            being_added: None,
        };
        self.scans.push(started.clone());
        started
    }

    fn step(&mut self, scan: u32, step: ScanStep) -> Option<FolderScanState> {
        let kept = self
            .scans
            .iter_mut()
            .find(|kept| kept.scan == scan && kept.step.is_running())?;
        self.last_revision += 1;
        kept.revision = self.last_revision;
        if let ScanStep::Running {
            progress: ScanProgress::Adding { name, location },
        } = &step
        {
            kept.being_added = Some(FolderBeingAdded {
                name: name.clone(),
                location: location.clone(),
            });
        }
        kept.step = step;
        Some(kept.clone())
    }

    fn forget(&mut self, forgotten: &[u32]) {
        self.scans
            .retain(|kept| kept.step.is_running() || !forgotten.contains(&kept.scan));
    }
}

#[derive(Default)]
pub(crate) struct FolderScans {
    log: Mutex<ScanLog>,
}

impl FolderScans {
    pub(crate) fn current(&self) -> Vec<FolderScanState> {
        self.log().scans.clone()
    }

    pub(crate) fn forget(&self, scans: &[u32]) {
        self.log().forget(scans);
    }

    pub(crate) fn start(&self, app: &AppHandle, task: ScanTask) -> u32 {
        let started = self.log().start(task);
        let scan = started.scan;
        tell(app, &started);
        scan
    }

    pub(crate) fn step(&self, app: &AppHandle, scan: u32, step: ScanStep) {
        let stepped = self.log().step(scan, step);
        if let Some(stepped) = stepped {
            tell(app, &stepped);
        }
    }

    pub(crate) fn finish<T, E>(
        &self,
        app: &AppHandle,
        scan: u32,
        result: &Result<T, E>,
        finished: impl FnOnce(&T) -> ScanStep,
    ) {
        let step = match result {
            Ok(done) => finished(done),
            Err(_) => ScanStep::Failed,
        };
        self.step(app, scan, step);
    }

    pub(crate) fn reporting<'a>(
        &'a self,
        app: &'a AppHandle,
        scan: u32,
        on_progress: Channel<ScanProgress>,
    ) -> impl FnMut(ScanProgress) + Send + 'a {
        move |progress| {
            if let Err(error) = on_progress.send(progress.clone()) {
                tracing::debug!(%error, "the interface stopped listening for scan progress");
            }
            self.step(app, scan, ScanStep::Running { progress });
        }
    }

    fn log(&self) -> std::sync::MutexGuard<'_, ScanLog> {
        self.log.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

fn tell(app: &AppHandle, state: &FolderScanState) {
    if let Err(error) = state.emit(app) {
        tracing::warn!(%error, "tell the interface how a folder's scan is going");
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_engine::RescanOutcome;

    use super::*;

    fn folder(id: &str) -> FolderId {
        serde_json::from_value(serde_json::json!(id)).expect("a folder id")
    }

    fn rescan_of(id: &str) -> ScanTask {
        ScanTask::Rescanning { folder: folder(id) }
    }

    fn rescanned(id: &str) -> ScanStep {
        ScanStep::Rescanned {
            rescan: FolderRescan {
                id: folder(id),
                name: "Sample Comics".to_owned(),
                outcome: RescanOutcome::FoundEmpty,
                skipped_types: Vec::new(),
            },
        }
    }

    fn finding(found: u32) -> ScanStep {
        ScanStep::Running {
            progress: ScanProgress::Finding { found },
        }
    }

    #[test]
    fn keeps_a_running_scan_with_its_latest_progress() {
        let mut log = ScanLog::default();
        let started = log.start(rescan_of("2"));

        log.step(started.scan, finding(3));
        log.step(started.scan, finding(6));

        assert_eq!(
            log.scans,
            [FolderScanState {
                scan: started.scan,
                revision: 3,
                task: rescan_of("2"),
                step: finding(6),
                being_added: None,
            }],
        );
    }

    #[test]
    fn keeps_a_finished_scan_until_it_is_forgotten() {
        let mut log = ScanLog::default();
        let started = log.start(rescan_of("2"));
        log.step(started.scan, rescanned("2"));

        assert_eq!(log.scans.len(), 1);
        assert_eq!(log.scans[0].step, rescanned("2"));

        log.forget(&[started.scan]);

        assert!(log.scans.is_empty());
    }

    #[test]
    fn keeps_the_name_of_a_folder_being_added_while_it_is_scanned() {
        let mut log = ScanLog::default();
        let started = log.start(ScanTask::Adding);
        log.step(
            started.scan,
            ScanStep::Running {
                progress: ScanProgress::Adding {
                    name: "Sample Comics".to_owned(),
                    location: "/media/Sample Comics".to_owned(),
                },
            },
        );

        let found = log.step(started.scan, finding(4)).expect("still running");

        assert_eq!(
            found.being_added,
            Some(FolderBeingAdded {
                name: "Sample Comics".to_owned(),
                location: "/media/Sample Comics".to_owned(),
            }),
        );
    }

    #[test]
    fn never_forgets_a_scan_still_running() {
        let mut log = ScanLog::default();
        let started = log.start(ScanTask::Adding);

        log.forget(&[started.scan]);

        assert_eq!(log.scans.len(), 1);
    }

    #[test]
    fn leaves_a_finished_scan_as_it_ended() {
        let mut log = ScanLog::default();
        let started = log.start(rescan_of("2"));
        log.step(started.scan, ScanStep::Failed);

        assert_eq!(log.step(started.scan, finding(9)), None);
        assert_eq!(log.scans[0].step, ScanStep::Failed);
    }

    #[test]
    fn replaces_a_folder_s_finished_scan_when_it_is_scanned_again() {
        let mut log = ScanLog::default();
        let first = log.start(rescan_of("2"));
        log.step(first.scan, rescanned("2"));
        let other = log.start(rescan_of("3"));

        let again = log.start(rescan_of("2"));

        let kept: Vec<u32> = log.scans.iter().map(|kept| kept.scan).collect();
        assert_eq!(kept, [other.scan, again.scan]);
    }

    #[test]
    fn numbers_every_change_after_the_one_before() {
        let mut log = ScanLog::default();
        let adding = log.start(ScanTask::Adding);
        let rescanning = log.start(rescan_of("2"));

        let found = log.step(adding.scan, finding(1)).expect("still running");

        assert!(rescanning.revision > adding.revision);
        assert!(found.revision > rescanning.revision);
        assert!(rescanning.scan > adding.scan);
    }
}
