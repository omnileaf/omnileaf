use crate::{
    DropOutcome, FileChanges, FolderRescan, FolderScan, FoundLibrary, HomeChoice, RescanOutcome,
    SkippedType,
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

fn uncounted_types(skipped: Vec<SkippedType>) -> Vec<SkippedType> {
    skipped
        .into_iter()
        .map(|skipped| SkippedType {
            files: uncounted(skipped.files),
            first_locations: Vec::new(),
            ..skipped
        })
        .collect()
}

impl<T: Uncounted> Uncounted for Vec<T> {
    fn uncounted(self) -> Self {
        self.into_iter().map(Uncounted::uncounted).collect()
    }
}

impl Uncounted for FolderScan {
    fn uncounted(self) -> Self {
        Self {
            series: uncounted(self.series),
            books: uncounted(self.books),
            unreadable_books: uncounted(self.unreadable_books),
            unsupported_books: uncounted(self.unsupported_books),
            unreadable_folders: uncounted(self.unreadable_folders),
            skipped_types: uncounted_types(self.skipped_types),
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
            unreadable_books: uncounted(self.unreadable_books),
            unsupported_books: uncounted(self.unsupported_books),
            unreadable_folders: uncounted(self.unreadable_folders),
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
            skipped_types: uncounted_types(self.skipped_types),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::file_type::FileType;

    fn skipped_cbr(files: Option<u32>) -> SkippedType {
        SkippedType {
            file_type: FileType::try_from("cbr".to_owned()).expect("a file type"),
            files,
            first_locations: files
                .map(|_| "Sample Series 01/v02.cbr".to_owned())
                .into_iter()
                .collect(),
        }
    }

    fn scan_of(count: Option<u32>, skipped: Option<u32>) -> FolderScan {
        FolderScan {
            folder: None,
            name: "Sample Comics".to_owned(),
            series: count,
            books: count,
            unreadable_books: count,
            unsupported_books: count,
            unreadable_folders: count,
            skipped_types: vec![skipped_cbr(skipped)],
        }
    }

    #[test]
    fn leaves_every_count_of_a_scan_out_but_a_zero() {
        assert_eq!(
            [
                scan_of(Some(2), Some(2)).uncounted(),
                scan_of(Some(0), Some(1)).uncounted()
            ],
            [scan_of(None, None), scan_of(Some(0), None)]
        );
    }

    #[test]
    fn leaves_every_count_of_a_rescan_out_but_a_zero() {
        let changes = |count| FileChanges {
            added: count,
            updated: count,
            moved: count,
            removed: count,
            unreadable_books: count,
            unsupported_books: count,
            unreadable_folders: count,
        };
        let rescan = |count, skipped| FolderRescan {
            id: serde_json::from_value(serde_json::json!("1")).expect("a folder id"),
            name: "Sample Comics".to_owned(),
            outcome: RescanOutcome::Rescanned(changes(count)),
            skipped_types: vec![skipped_cbr(skipped)],
        };

        assert_eq!(
            [
                rescan(Some(3), Some(3)).uncounted(),
                rescan(Some(0), Some(1)).uncounted()
            ],
            [rescan(None, None), rescan(Some(0), None)]
        );
    }
}
