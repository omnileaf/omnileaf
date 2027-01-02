//! The backup work a notification tells of, as numbers alone, so nothing of the library or a file can reach one.

use std::io;
#[cfg(target_os = "android")]
use std::sync::Arc;

use omnileaf_backup_job::BackUpNow;
use tokio::sync::{Notify, watch};

use super::{
    ChosenBackup, RestoreOutcome, SavedCopy, UndoOutcome,
    work::{BackupStage, BackupWork, BackupWorkKind, BackupWorkList, BackupWorkOutcome},
};

/// The bar's full length, which never tells how many bytes a backup has.
const FULL_BAR: u128 = 1000;
const NOTHING_RUNS: i32 = -1;
const NO_BAR: i32 = -1;
/// Each result is its work's number doubled, and one more for a failure.
const OUTCOMES: i32 = 2;

/// The numbers the Android side knows each kind of work by.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
enum NoticedWork {
    GettingFile = 0,
    Restoring = 1,
    Undoing = 2,
    BackingUp = 3,
    SavingCopy = 4,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct NoticedWorks {
    running: i32,
    bar: i32,
    results: Vec<i32>,
}

impl NoticedWorks {
    /// The newest work that runs, unless it waits for the person or is an automatic run, and every result nobody was told yet.
    fn of(list: &BackupWorkList) -> Self {
        let running = list.works.iter().rev().find_map(|work| {
            let is_noticed = work.outcome.is_none() && work.stage != BackupStage::Picking;
            let noticed = NoticedWork::of(&work.kind).filter(|_| is_noticed)?;
            Some((noticed.number(), bar(work)))
        });
        let (running, bar) = running.unwrap_or((NOTHING_RUNS, NO_BAR));
        Self {
            running,
            bar,
            results: list.works.iter().filter_map(result).collect(),
        }
    }
}

impl NoticedWork {
    const fn of(kind: &BackupWorkKind) -> Option<Self> {
        match kind {
            BackupWorkKind::GettingFile { .. } => Some(Self::GettingFile),
            BackupWorkKind::Restoring { .. } => Some(Self::Restoring),
            BackupWorkKind::Undoing { .. } => Some(Self::Undoing),
            BackupWorkKind::BackingUp => Some(Self::BackingUp),
            BackupWorkKind::SavingCopy => Some(Self::SavingCopy),
            BackupWorkKind::AutomaticRun => None,
        }
    }

    const fn number(self) -> i32 {
        self as i32
    }
}

/// How far the bar is filled while a file arrives of a size its provider lists, which more bytes than listed shows to be wrong.
fn bar(work: &BackupWork) -> i32 {
    let filled = || {
        let fetched = work
            .fetched
            .filter(|_| work.stage == BackupStage::GettingFile)?;
        let listed = u128::from(fetched.listed_bytes?);
        let bytes = u128::from(fetched.bytes);
        if bytes > listed {
            return None;
        }
        i32::try_from((bytes * FULL_BAR).checked_div(listed)?).ok()
    };
    filled().unwrap_or(NO_BAR)
}

fn result(work: &BackupWork) -> Option<i32> {
    let noticed = NoticedWork::of(&work.kind)?;
    let has_failed = has_failed(noticed, work.outcome.as_ref()?)?;
    Some(noticed.number() * OUTCOMES + i32::from(has_failed))
}

/// Whether work failed, or nothing for an end the app alone tells or cannot tell either.
const fn has_failed(work: NoticedWork, outcome: &BackupWorkOutcome) -> Option<bool> {
    match outcome {
        BackupWorkOutcome::Chosen { chosen } => refused(chosen),
        BackupWorkOutcome::ChosenAtHome { home } => refused(&home.chosen),
        BackupWorkOutcome::RestoreEnded { outcome } => Some(!matches!(
            outcome,
            RestoreOutcome::Restored { .. } | RestoreOutcome::Undone
        )),
        BackupWorkOutcome::UndoEnded { outcome } => Some(!matches!(outcome, UndoOutcome::Undone)),
        BackupWorkOutcome::NotFinished => Some(true),
        BackupWorkOutcome::BackedUp { outcome } => match outcome {
            BackUpNow::Written { .. } => Some(false),
            BackUpNow::Failed { .. } => Some(true),
            BackUpNow::NothingToBackUp | BackUpNow::Stopped => None,
        },
        BackupWorkOutcome::CopySaved { outcome } => match outcome {
            SavedCopy::Saved { .. } => Some(false),
            SavedCopy::Failed { .. } => Some(true),
            SavedCopy::Cancelled => None,
        },
        BackupWorkOutcome::AutomaticRunEnded => None,
        BackupWorkOutcome::Broke => match work {
            NoticedWork::Restoring | NoticedWork::Undoing => None,
            NoticedWork::GettingFile | NoticedWork::BackingUp | NoticedWork::SavingCopy => {
                Some(true)
            }
        },
    }
}

const fn refused(chosen: &ChosenBackup) -> Option<bool> {
    match chosen {
        ChosenBackup::Cancelled | ChosenBackup::GivenUp => None,
        ChosenBackup::Refused { .. } => Some(true),
        ChosenBackup::NeedsPassword { .. }
        | ChosenBackup::Preview { .. }
        | ChosenBackup::SafetyCopy { .. } => Some(false),
    }
}

/// Tells the Android side how the work goes until the app ends, from whenever it began to follow, and only what changed for a notification since it last heard.
#[cfg(target_os = "android")]
pub(crate) async fn tell_android(works: watch::Receiver<BackupWorkList>) {
    let followed = Arc::new(Notify::new());
    omnileaf_backup_job::android::once_work_is_followed({
        let followed = Arc::clone(&followed);
        move || followed.notify_one()
    });
    tell_changes(works, &followed, |next| {
        omnileaf_backup_job::android::tell_work(next.running, next.bar, &next.results)
    })
    .await;
}

/// Tells each change through `tell`, and what it could not take again once `followed` says that somebody follows.
async fn tell_changes(
    mut works: watch::Receiver<BackupWorkList>,
    followed: &Notify,
    tell: impl Fn(&NoticedWorks) -> io::Result<()>,
) {
    let mut told = NoticedWorks::of(&BackupWorkList::default());
    loop {
        let next = NoticedWorks::of(&works.borrow_and_update());
        if told != next {
            match tell(&next) {
                Ok(()) => told = next,
                Err(error) => tracing::warn!(%error, "tell Android how the backup work is going"),
            }
        }
        tokio::select! {
            changed = works.changed() => if changed.is_err() {
                return;
            },
            () = followed.notified() => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use omnileaf_backup_job::{BackupPlace, FailureKind, RecentId};
    use tokio::task::yield_now;

    use super::{
        super::{
            CopyFailure, HomeBackupChosen, Refusal,
            work::{BackupSource, BackupWorks, Fetched, Working},
        },
        *,
    };

    fn getting_file() -> BackupWorkKind {
        BackupWorkKind::GettingFile {
            source: BackupSource::File,
        }
    }

    fn restoring() -> BackupWorkKind {
        BackupWorkKind::Restoring {
            source: BackupSource::File,
            previewed: None,
        }
    }

    const fn undoing() -> BackupWorkKind {
        BackupWorkKind::Undoing { previewed: None }
    }

    fn noticed(works: &BackupWorks) -> NoticedWorks {
        NoticedWorks::of(&works.current())
    }

    fn results_of(kind: BackupWorkKind, outcome: BackupWorkOutcome) -> Vec<i32> {
        let works = BackupWorks::default();
        works.begin(kind, BackupStage::Saving).ended(outcome);
        noticed(&works).results
    }

    const fn restore_ended(outcome: RestoreOutcome) -> BackupWorkOutcome {
        BackupWorkOutcome::RestoreEnded { outcome }
    }

    const fn chosen(chosen: ChosenBackup) -> BackupWorkOutcome {
        BackupWorkOutcome::Chosen { chosen }
    }

    const fn chosen_at_home(chosen: ChosenBackup) -> BackupWorkOutcome {
        BackupWorkOutcome::ChosenAtHome {
            home: HomeBackupChosen {
                file: None,
                made_on: None,
                skipped_newer: false,
                chosen,
            },
        }
    }

    fn sealed() -> ChosenBackup {
        ChosenBackup::NeedsPassword {
            handle: "sealed".to_owned(),
        }
    }

    const DAMAGED: ChosenBackup = ChosenBackup::Refused {
        refusal: Refusal::Damaged,
    };

    #[test]
    fn each_kind_of_work_is_told_by_the_number_android_knows() {
        let kinds = [
            getting_file(),
            restoring(),
            undoing(),
            BackupWorkKind::BackingUp,
            BackupWorkKind::SavingCopy,
        ];

        let running = kinds.map(|kind| {
            let works = BackupWorks::default();
            let _working = works.begin(kind, BackupStage::Waiting);
            noticed(&works).running
        });

        assert_eq!(running, [0, 1, 2, 3, 4]);
    }

    #[test]
    fn an_automatic_run_and_an_open_picker_are_not_told() {
        let works = BackupWorks::default();
        let _automatic = works.begin(BackupWorkKind::AutomaticRun, BackupStage::Saving);
        let _picking = works.begin(getting_file(), BackupStage::Picking);

        assert_eq!(
            noticed(&works),
            NoticedWorks {
                running: -1,
                bar: -1,
                results: Vec::new()
            }
        );
    }

    #[test]
    fn the_newest_of_two_works_is_told_and_then_the_one_still_running() {
        let works = BackupWorks::default();
        let backing_up = works.begin(BackupWorkKind::BackingUp, BackupStage::Saving);
        let copy = works.begin(BackupWorkKind::SavingCopy, BackupStage::Saving);
        let both = noticed(&works).running;

        copy.ended(BackupWorkOutcome::CopySaved {
            outcome: SavedCopy::Cancelled,
        });

        assert_eq!((both, noticed(&works).running), (4, 3));
        drop(backing_up);
    }

    fn fetching(works: &BackupWorks, bytes: u64, listed_bytes: Option<u64>) -> Working {
        let working = works.begin(getting_file(), BackupStage::Picking);
        working.fetched(Fetched {
            bytes,
            listed_bytes,
        });
        working
    }

    #[test]
    fn the_bar_fills_only_while_bytes_arrive_of_a_size_they_do_not_pass() {
        let cases = [
            (0, Some(300), 0),
            (75, Some(300), 250),
            (300, Some(300), 1000),
            (301, Some(300), -1),
            (75, None, -1),
            (0, Some(0), -1),
            (u64::MAX, Some(u64::MAX), 1000),
        ];

        let bars = cases.map(|(bytes, listed, _)| {
            let works = BackupWorks::default();
            let _working = fetching(&works, bytes, listed);
            noticed(&works).bar
        });

        assert_eq!(bars, cases.map(|(.., bar)| bar));
    }

    #[test]
    fn the_bar_has_no_end_again_once_the_file_is_checked() {
        let works = BackupWorks::default();
        let working = fetching(&works, 300, Some(300));

        working.reached(BackupStage::Checking);

        assert_eq!(noticed(&works).bar, -1);
    }

    #[test]
    fn results_are_told_by_what_was_asked_and_whether_it_failed() {
        let restored = restore_ended(RestoreOutcome::Restored {
            safety_copy: None,
            folders_to_link: Vec::new(),
            history_left_out: None,
            covers_left_out: None,
        });
        let recent = BackupWorkKind::Restoring {
            source: BackupSource::Recent {
                id: RecentId {
                    place: BackupPlace::InsideApp,
                    file: "recent".to_owned(),
                },
            },
            previewed: None,
        };

        let told = [
            results_of(getting_file(), chosen(sealed())),
            results_of(getting_file(), chosen_at_home(sealed())),
            results_of(getting_file(), chosen(DAMAGED)),
            results_of(getting_file(), chosen_at_home(DAMAGED)),
            results_of(restoring(), restored),
            results_of(recent, restore_ended(RestoreOutcome::Failed)),
            results_of(restoring(), restore_ended(RestoreOutcome::BookOpen)),
            results_of(restoring(), restore_ended(RestoreOutcome::Expired)),
            results_of(restoring(), BackupWorkOutcome::NotFinished),
            results_of(undoing(), restore_ended(RestoreOutcome::Undone)),
            results_of(
                undoing(),
                BackupWorkOutcome::UndoEnded {
                    outcome: UndoOutcome::Undone,
                },
            ),
            results_of(
                undoing(),
                BackupWorkOutcome::UndoEnded {
                    outcome: UndoOutcome::BookOpen,
                },
            ),
        ];

        assert_eq!(
            told,
            [0, 0, 1, 1, 2, 3, 3, 3, 3, 4, 4, 5].map(|result| vec![result])
        );
    }

    #[test]
    fn a_backup_and_a_copy_are_told_saved_or_failed_unless_nothing_was_made() {
        let backed_up = |outcome| {
            results_of(
                BackupWorkKind::BackingUp,
                BackupWorkOutcome::BackedUp { outcome },
            )
        };
        let copied = |outcome| {
            results_of(
                BackupWorkKind::SavingCopy,
                BackupWorkOutcome::CopySaved { outcome },
            )
        };

        assert_eq!(
            [
                backed_up(BackUpNow::Written {
                    place: BackupPlace::InsideApp
                }),
                backed_up(BackUpNow::Failed {
                    failure: FailureKind::Unwritable
                }),
                backed_up(BackUpNow::NothingToBackUp),
                backed_up(BackUpNow::Stopped),
                copied(SavedCopy::Saved {
                    provider: None,
                    folder: None
                }),
                copied(SavedCopy::Failed {
                    failure: CopyFailure::Unwritable
                }),
            ],
            [vec![6], vec![7], vec![], vec![], vec![8], vec![9]]
        );
    }

    #[test]
    fn work_that_broke_failed_unless_nothing_tells_whether_it_happened() {
        let told = [
            getting_file(),
            restoring(),
            undoing(),
            BackupWorkKind::BackingUp,
            BackupWorkKind::SavingCopy,
        ]
        .map(|kind| results_of(kind, BackupWorkOutcome::Broke));

        assert_eq!(told, [vec![1], vec![], vec![], vec![7], vec![9]]);
    }

    #[test]
    fn a_result_is_told_until_the_app_has_told_it() {
        let works = BackupWorks::default();
        works.settled_at_launch(restoring(), [7; 16], BackupWorkOutcome::NotFinished);
        let before = noticed(&works).results;

        works.take(1);

        assert_eq!((before, noticed(&works).results), (vec![3], vec![]));
    }

    #[test]
    fn work_that_ended_no_longer_runs_while_its_result_waits_to_be_told() {
        let works = BackupWorks::default();
        works
            .begin(BackupWorkKind::BackingUp, BackupStage::Saving)
            .ended(BackupWorkOutcome::BackedUp {
                outcome: BackUpNow::Failed {
                    failure: FailureKind::Unwritable,
                },
            });

        let NoticedWorks {
            running, results, ..
        } = noticed(&works);

        assert_eq!((running, results), (-1, vec![7]));
    }

    #[tokio::test]
    async fn a_result_listed_before_android_follows_is_told_once_it_does_and_then_taken_back() {
        let works = BackupWorks::default();
        works.settled_at_launch(restoring(), [7; 16], BackupWorkOutcome::NotFinished);
        let is_followed = Cell::new(false);
        let followed = Notify::new();
        let told = RefCell::new(Vec::new());

        tokio::select! {
            biased;
            () = tell_changes(works.subscribe(), &followed, |next| {
                if !is_followed.get() {
                    return Err(io::Error::other("nobody follows yet"));
                }
                told.borrow_mut().push(next.results.clone());
                Ok(())
            }) => {}
            () = async {
                is_followed.set(true);
                followed.notify_one();
                yield_now().await;
                works.take(1);
                yield_now().await;
            } => {}
        }

        assert_eq!(told.into_inner(), [vec![3], vec![]]);
    }
}
