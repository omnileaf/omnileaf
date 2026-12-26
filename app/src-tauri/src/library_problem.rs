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

/// What opening the library at launch came to, which only the first page is told without another try.
pub(crate) struct LibraryAtLaunch {
    problem: Mutex<Option<Told>>,
    home_arrival: Option<HomeArrival>,
}

#[derive(Clone, Copy)]
struct Told {
    problem: LibraryProblem,
    by_a_page: bool,
}

impl LibraryAtLaunch {
    pub(crate) fn opened(home_arrival: Option<HomeArrival>) -> Self {
        Self {
            problem: Mutex::new(None),
            home_arrival,
        }
    }

    pub(crate) fn failed(problem: LibraryProblem) -> Self {
        Self {
            problem: Mutex::new(Some(Told {
                problem,
                by_a_page: false,
            })),
            home_arrival: None,
        }
    }

    pub(crate) const fn home_arrival(&self) -> Option<HomeArrival> {
        self.home_arrival
    }

    /// Answers a page that loads, trying `open` again once an earlier page has shown the problem.
    pub(crate) async fn problem_for_a_page<Opening>(
        &self,
        open: impl FnOnce() -> Opening + Send,
    ) -> Option<LibraryProblem>
    where
        Opening: Future<Output = Option<LibraryProblem>> + Send,
    {
        let mut standing = self.problem.lock().await;
        let told = (*standing)?;
        let problem = if told.by_a_page {
            open().await
        } else {
            Some(told.problem)
        };
        *standing = problem.map(|problem| Told {
            problem,
            by_a_page: true,
        });
        problem
    }
}

#[cfg(test)]
mod tests {
    use std::io;

    use super::*;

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
        let launch = LibraryAtLaunch::failed(LibraryProblem::CouldNotOpen);

        let told = launch.problem_for_a_page(|| async { None }).await;

        assert_eq!(told, Some(LibraryProblem::CouldNotOpen));
    }

    #[tokio::test]
    async fn opens_the_library_again_for_a_page_after_one_that_showed_the_problem() {
        let launch = LibraryAtLaunch::failed(LibraryProblem::CouldNotOpen);
        launch.problem_for_a_page(|| async { None }).await;

        let still_failing = launch
            .problem_for_a_page(|| async { Some(LibraryProblem::WrittenByANewerVersion) })
            .await;
        let opened = launch.problem_for_a_page(|| async { None }).await;

        assert_eq!(
            [still_failing, opened],
            [Some(LibraryProblem::WrittenByANewerVersion), None]
        );
    }

    #[tokio::test]
    async fn never_opens_a_library_again_once_it_is_open() {
        let launched_open = LibraryAtLaunch::opened(None);
        let opened_later = LibraryAtLaunch::failed(LibraryProblem::CouldNotOpen);
        opened_later.problem_for_a_page(|| async { None }).await;
        opened_later.problem_for_a_page(|| async { None }).await;

        let mut told = Vec::new();
        for library in [&launched_open, &opened_later] {
            for _page in 0..2 {
                told.push(
                    library
                        .problem_for_a_page(|| async { Some(LibraryProblem::CouldNotOpen) })
                        .await,
                );
            }
        }

        assert_eq!(told, [None; 4]);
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
