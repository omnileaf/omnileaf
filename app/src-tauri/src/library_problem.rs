use std::error::Error;

use omnileaf_engine::{HomeArrival, LibraryError};
use serde::Serialize;
use specta::Type;
use tokio::sync::Mutex;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum LibraryProblem {
    WrittenByANewerVersion,
    CouldNotOpen,
}

impl LibraryProblem {
    pub(crate) fn of(error: &(dyn Error + 'static)) -> Self {
        let from_a_newer_version = error
            .downcast_ref::<LibraryError>()
            .is_some_and(LibraryError::was_written_by_a_newer_version);
        if from_a_newer_version {
            Self::WrittenByANewerVersion
        } else {
            Self::CouldNotOpen
        }
    }
}

/// What one try at opening the library came to, where a move of the home folder may have ended even if the library did not open.
pub(crate) struct Opening {
    pub(crate) problem: Option<LibraryProblem>,
    pub(crate) home_arrival: Option<HomeArrival>,
}

impl Opening {
    pub(crate) const fn failed(problem: LibraryProblem) -> Self {
        Self {
            problem: Some(problem),
            home_arrival: None,
        }
    }
}

/// What opening the library came to, at launch or on a later try, which only the first page is told without another try.
pub(crate) struct LibraryAtLaunch {
    standing: Mutex<Standing>,
    covers_opening: Mutex<()>,
}

struct Standing {
    told: Option<Told>,
    home_arrival: Option<HomeArrival>,
}

#[derive(Clone, Copy)]
struct Told {
    problem: LibraryProblem,
    by_a_page: bool,
}

impl LibraryAtLaunch {
    /// Answers a page that loads, trying `open` again once an earlier page has shown the problem.
    pub(crate) async fn problem_for_a_page<Trying>(
        &self,
        open: impl FnOnce() -> Trying + Send,
    ) -> Option<LibraryProblem>
    where
        Trying: Future<Output = Opening> + Send,
    {
        let mut standing = self.standing.lock().await;
        let told = standing.told?;
        let problem = if told.by_a_page {
            let opening = open().await;
            standing.home_arrival = opening.home_arrival.or(standing.home_arrival);
            opening.problem
        } else {
            Some(told.problem)
        };
        standing.told = problem.map(|problem| Told {
            problem,
            by_a_page: true,
        });
        problem
    }

    /// Waits for a try that runs, whose move of the home folder is told too.
    pub(crate) async fn home_arrival(&self) -> Option<HomeArrival> {
        self.standing.lock().await.home_arrival
    }

    /// Opens the covers for a page that finds them missing, one page at a time, so a second one finds what the first opened.
    pub(crate) async fn open_missing_covers<Trying>(
        &self,
        are_open: impl Fn() -> bool + Send + Sync,
        open: impl FnOnce() -> Trying + Send,
    ) where
        Trying: Future<Output = ()> + Send,
    {
        let _turn = self.covers_opening.lock().await;
        if !are_open() {
            open().await;
        }
    }
}

impl From<Opening> for LibraryAtLaunch {
    fn from(opening: Opening) -> Self {
        Self {
            standing: Mutex::new(Standing {
                told: opening.problem.map(|problem| Told {
                    problem,
                    by_a_page: false,
                }),
                home_arrival: opening.home_arrival,
            }),
            covers_opening: Mutex::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        io,
        sync::atomic::{AtomicUsize, Ordering},
    };

    use tokio::task::yield_now;

    use super::*;

    const OPENED: Opening = Opening {
        problem: None,
        home_arrival: None,
    };
    const COULD_NOT_OPEN: Opening = Opening::failed(LibraryProblem::CouldNotOpen);

    #[test]
    fn names_a_library_a_newer_version_wrote() {
        let error = LibraryError::Database(omnileaf_db::Error::NewerSchema {
            found: 14,
            supported: 9,
        });

        assert_eq!(
            LibraryProblem::of(&error),
            LibraryProblem::WrittenByANewerVersion
        );
    }

    #[tokio::test]
    async fn tells_the_first_page_what_the_launch_came_to_without_another_try() {
        let launch = LibraryAtLaunch::from(COULD_NOT_OPEN);

        let told = launch.problem_for_a_page(|| async { OPENED }).await;

        assert_eq!(told, Some(LibraryProblem::CouldNotOpen));
    }

    #[tokio::test]
    async fn opens_the_library_again_for_a_page_after_one_that_showed_the_problem() {
        let launch = LibraryAtLaunch::from(COULD_NOT_OPEN);
        launch.problem_for_a_page(|| async { OPENED }).await;

        let still_failing = launch
            .problem_for_a_page(|| async {
                Opening::failed(LibraryProblem::WrittenByANewerVersion)
            })
            .await;
        let opened = launch.problem_for_a_page(|| async { OPENED }).await;

        assert_eq!(
            [still_failing, opened],
            [Some(LibraryProblem::WrittenByANewerVersion), None]
        );
    }

    #[tokio::test]
    async fn never_opens_a_library_again_once_it_is_open() {
        let launched_open = LibraryAtLaunch::from(OPENED);
        let opened_later = LibraryAtLaunch::from(COULD_NOT_OPEN);
        opened_later.problem_for_a_page(|| async { OPENED }).await;
        opened_later.problem_for_a_page(|| async { OPENED }).await;

        let mut told = Vec::new();
        for library in [&launched_open, &opened_later] {
            for _page in 0..2 {
                told.push(
                    library
                        .problem_for_a_page(|| async { COULD_NOT_OPEN })
                        .await,
                );
            }
        }

        assert_eq!(told, [None; 4]);
    }

    #[tokio::test]
    async fn tells_of_a_home_folder_move_a_later_try_ended() {
        let launch = LibraryAtLaunch::from(COULD_NOT_OPEN);
        launch.problem_for_a_page(|| async { OPENED }).await;
        let before = launch.home_arrival().await;

        launch
            .problem_for_a_page(|| async {
                Opening {
                    problem: None,
                    home_arrival: Some(HomeArrival::Moved),
                }
            })
            .await;

        assert_eq!(
            [before, launch.home_arrival().await],
            [None, Some(HomeArrival::Moved)]
        );
    }

    #[tokio::test]
    async fn keeps_a_home_folder_move_that_ended_before_the_library_failed_to_open() {
        let launch = LibraryAtLaunch::from(Opening {
            home_arrival: Some(HomeArrival::Moved),
            ..COULD_NOT_OPEN
        });
        launch.problem_for_a_page(|| async { OPENED }).await;

        launch.problem_for_a_page(|| async { OPENED }).await;

        assert_eq!(launch.home_arrival().await, Some(HomeArrival::Moved));
    }

    #[tokio::test]
    async fn opens_missing_covers_once_for_two_pages_at_once() {
        let launch = LibraryAtLaunch::from(OPENED);
        let (begun, opened) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let load_a_page = || {
            launch.open_missing_covers(
                || opened.load(Ordering::SeqCst) > 0,
                || async {
                    begun.fetch_add(1, Ordering::SeqCst);
                    yield_now().await;
                    opened.fetch_add(1, Ordering::SeqCst);
                },
            )
        };

        tokio::join!(load_a_page(), load_a_page());

        assert_eq!(begun.into_inner(), 1);
    }

    #[test]
    fn calls_any_other_failure_one_it_could_not_open() {
        let unreadable_home = io::Error::from(io::ErrorKind::PermissionDenied);
        let missing_folder = LibraryError::FolderNotFound {
            id: "7".parse().unwrap(),
        };

        let problems = [
            LibraryProblem::of(&unreadable_home),
            LibraryProblem::of(&missing_folder),
        ];

        assert_eq!(problems, [LibraryProblem::CouldNotOpen; 2]);
    }
}
