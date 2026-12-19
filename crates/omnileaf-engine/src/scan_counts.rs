use crate::{
    DropOutcome, FileChanges, FolderRescan, FolderScan, FoundLibrary, HomeChoice, RescanOutcome,
    folder_scans::{FolderScanState, ImportStep, ScanCount, ScanStep, ScanTask},
};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct AdultLeftOut {
    pub(crate) screenshot_mode: bool,
    pub(crate) hides_adult: bool,
}

impl AdultLeftOut {
    pub(crate) const fn leaves_counts_out(self) -> bool {
        self.screenshot_mode || self.hides_adult
    }
}

pub(crate) trait Uncounted: Sized {
    fn uncounted(self) -> Self;

    fn told(self, leaves_counts_out: bool) -> Self {
        if leaves_counts_out {
            self.uncounted()
        } else {
            self
        }
    }
}

fn uncounted(count: Option<u32>) -> Option<u32> {
    count.filter(|count| *count == 0)
}

impl Uncounted for FolderScan {
    fn uncounted(self) -> Self {
        Self {
            series: uncounted(self.series),
            books: uncounted(self.books),
            ..self
        }
    }
}

impl Uncounted for FileChanges {
    fn uncounted(self) -> Self {
        Self {
            added: uncounted(self.added),
            updated: uncounted(self.updated),
            moved: uncounted(self.moved),
            removed: uncounted(self.removed),
            ..self
        }
    }
}

impl Uncounted for RescanOutcome {
    fn uncounted(self) -> Self {
        match self {
            Self::Rescanned(changes) => Self::Rescanned(changes.uncounted()),
            Self::Unreachable => Self::Unreachable,
            Self::FoundEmpty => Self::FoundEmpty,
        }
    }
}

impl Uncounted for FolderRescan {
    fn uncounted(self) -> Self {
        Self {
            outcome: self.outcome.uncounted(),
            ..self
        }
    }
}

impl Uncounted for ScanCount {
    fn uncounted(self) -> Self {
        match self {
            Self::Finding { found } => Self::Finding {
                found: uncounted(found),
            },
            Self::Reading { scanned, total } if total == Some(0) => {
                Self::Reading { scanned, total }
            }
            Self::Reading { .. } => Self::Reading {
                scanned: None,
                total: None,
            },
        }
    }
}

impl<Finished: Uncounted> Uncounted for ScanStep<Finished> {
    fn uncounted(self) -> Self {
        match self {
            Self::Running { count } => Self::Running {
                count: count.uncounted(),
            },
            Self::Finished { result } => Self::Finished {
                result: result.uncounted(),
            },
            Self::Failed { failure } => Self::Failed { failure },
        }
    }
}

impl Uncounted for ImportStep {
    fn uncounted(self) -> Self {
        match self {
            Self::Running { count } => Self::Running {
                count: count.uncounted(),
            },
            Self::Finished { result } => Self::Finished {
                result: result.uncounted(),
            },
            Self::Queued => Self::Queued,
            Self::Failed { failure } => Self::Failed { failure },
            Self::Cancelled => Self::Cancelled,
        }
    }
}

impl Uncounted for ScanTask {
    fn uncounted(self) -> Self {
        match self {
            Self::Adding {
                started_by,
                being_added,
                step,
            } => Self::Adding {
                started_by,
                being_added,
                step: step.uncounted(),
            },
            Self::Importing {
                being_added,
                folder,
                step,
            } => Self::Importing {
                being_added,
                folder,
                step: step.uncounted(),
            },
            Self::Rescanning { folder, step } => Self::Rescanning {
                folder,
                step: step.uncounted(),
            },
        }
    }
}

impl Uncounted for FolderScanState {
    fn uncounted(self) -> Self {
        Self {
            task: self.task.uncounted(),
            ..self
        }
    }
}

impl Uncounted for DropOutcome {
    fn uncounted(self) -> Self {
        match self {
            Self::Reading {
                book,
                is_in_library,
            } => Self::Reading {
                book,
                is_in_library,
            },
            Self::Added { folders } => Self::Added {
                folders: folders.into_iter().map(Uncounted::uncounted).collect(),
            },
            Self::Copied { .. } => Self::Copied { files: None },
        }
    }
}

impl Uncounted for FoundLibrary {
    fn uncounted(self) -> Self {
        Self {
            series: None,
            books: None,
            ..self
        }
    }
}

impl Uncounted for HomeChoice {
    fn uncounted(self) -> Self {
        match self {
            Self::Found { library } => Self::Found {
                library: library.uncounted(),
            },
            Self::Current => Self::Current,
            Self::FoundFromANewerVersion => Self::FoundFromANewerVersion,
            Self::OverlapsHome => Self::OverlapsHome,
            Self::Empty => Self::Empty,
        }
    }
}

impl<T: Uncounted> Uncounted for Vec<T> {
    fn uncounted(self) -> Self {
        self.into_iter().map(Uncounted::uncounted).collect()
    }
}

impl<T: Uncounted> Uncounted for Option<T> {
    fn uncounted(self) -> Self {
        self.map(Uncounted::uncounted)
    }
}
