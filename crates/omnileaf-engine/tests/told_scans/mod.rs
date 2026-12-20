use omnileaf_engine::{
    FolderId, FolderScanState, ImportStep, ScanCount, ScanFailure, ScanStep, ScanTask,
};
use tokio::sync::broadcast::Receiver;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Ended {
    NeverRan,
    StillRunning,
    Added,
    Rescanned(FolderId),
    Failed(ScanFailure),
}

pub(crate) fn told_states(told: &mut Receiver<FolderScanState>) -> Vec<FolderScanState> {
    std::iter::from_fn(|| told.try_recv().ok()).collect()
}

pub(crate) fn running_counts<'a>(
    states: impl IntoIterator<Item = &'a FolderScanState>,
) -> Vec<ScanCount> {
    states
        .into_iter()
        .filter_map(|state| running_count(&state.task))
        .collect()
}

pub(crate) fn scans_ended(told: &mut Receiver<FolderScanState>) -> Vec<Ended> {
    let states = told_states(told);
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

fn running_count(task: &ScanTask) -> Option<ScanCount> {
    match task {
        ScanTask::Adding {
            step: ScanStep::Running { count },
            ..
        }
        | ScanTask::Rescanning {
            step: ScanStep::Running { count },
            ..
        }
        | ScanTask::Importing {
            step: ImportStep::Running { count },
            ..
        } => Some(*count),
        ScanTask::Adding { .. } | ScanTask::Rescanning { .. } | ScanTask::Importing { .. } => None,
    }
}

fn is_running(task: &ScanTask) -> bool {
    running_count(task).is_some()
}

fn ending(task: &ScanTask) -> Ended {
    match task {
        ScanTask::Adding {
            step: ScanStep::Finished { .. },
            ..
        }
        | ScanTask::Importing {
            step: ImportStep::Finished { .. },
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
        }
        | ScanTask::Importing {
            step: ImportStep::Failed { failure },
            ..
        } => Ended::Failed(*failure),
        ScanTask::Adding {
            step: ScanStep::Running { .. },
            ..
        }
        | ScanTask::Rescanning {
            step: ScanStep::Running { .. },
            ..
        }
        | ScanTask::Importing {
            step: ImportStep::Queued | ImportStep::Running { .. },
            ..
        } => Ended::StillRunning,
        ScanTask::Importing {
            step: ImportStep::Cancelled,
            ..
        } => Ended::NeverRan,
    }
}
