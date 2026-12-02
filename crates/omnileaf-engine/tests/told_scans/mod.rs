use omnileaf_engine::{FolderId, FolderScanState, ScanFailure, ScanStep, ScanTask};
use tokio::sync::broadcast::Receiver;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Ended {
    NeverRan,
    StillRunning,
    Added,
    Rescanned(FolderId),
    Failed(ScanFailure),
}

pub(crate) fn scans_ended(told: &mut Receiver<FolderScanState>) -> Vec<Ended> {
    let states: Vec<FolderScanState> = std::iter::from_fn(|| told.try_recv().ok()).collect();
    let mut scans: Vec<_> = states.iter().map(|state| state.scan).collect();
    scans.dedup();
    scans
        .into_iter()
        .map(|scan| {
            let mut of_scan = states.iter().filter(|state| state.scan == scan);
            match (of_scan.next(), of_scan.next_back()) {
                (Some(first), _) if !is_running(&first.task) => Ended::NeverRan,
                (Some(_), Some(last)) => ending(&last.task),
                (Some(_), None) | (None, _) => Ended::StillRunning,
            }
        })
        .collect()
}

fn is_running(task: &ScanTask) -> bool {
    matches!(
        task,
        ScanTask::Adding {
            step: ScanStep::Running { .. },
            ..
        } | ScanTask::Rescanning {
            step: ScanStep::Running { .. },
            ..
        }
    )
}

fn ending(task: &ScanTask) -> Ended {
    match task {
        ScanTask::Adding {
            step: ScanStep::Finished { .. },
            ..
        } => Ended::Added,
        ScanTask::Rescanning {
            folder,
            step: ScanStep::Finished { .. },
        } => Ended::Rescanned(*folder),
        ScanTask::Adding {
            step: ScanStep::Failed { failure },
            ..
        }
        | ScanTask::Rescanning {
            step: ScanStep::Failed { failure },
            ..
        } => Ended::Failed(*failure),
        ScanTask::Adding {
            step: ScanStep::Running { .. },
            ..
        }
        | ScanTask::Rescanning {
            step: ScanStep::Running { .. },
            ..
        } => Ended::StillRunning,
    }
}
