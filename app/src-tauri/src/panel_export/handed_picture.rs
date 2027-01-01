use std::{
    fs,
    future::Future,
    io::{self, ErrorKind},
    path::{Path, PathBuf},
    pin::pin,
    time::Duration,
};

use super::random_name;

/// How long a picture can stay on offer after it was taken back.
const LOOK_INTERVAL: Duration = Duration::from_secs(1);

/// Has a folder of its own, since the system shows the file by its name, and removes it when dropped.
#[derive(Debug)]
pub(super) struct HandedPicture {
    folder: PathBuf,
    file: PathBuf,
}

impl HandedPicture {
    pub(super) fn write(outbox: &Path, name: &str, png: &[u8]) -> io::Result<Self> {
        let folder = outbox.join(random_name().map_err(io::Error::other)?);
        let file = folder.join(name);
        if file.file_name().is_none_or(|last| last != name) {
            return Err(ErrorKind::InvalidInput.into());
        }
        let handed = Self { folder, file };
        fs::create_dir_all(&handed.folder)?;
        fs::write(&handed.file, png)?;
        Ok(handed)
    }

    pub(super) fn file(&self) -> &Path {
        &self.file
    }

    fn take_back(&self) {
        remove(&self.folder);
    }
}

impl Drop for HandedPicture {
    fn drop(&mut self) {
        self.take_back();
    }
}

/// Removes what a process left that ended while a system screen was open, so none may be open now.
pub(super) fn sweep(outbox: &Path) {
    remove(outbox);
}

fn remove(folder: &Path) {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            tracing::warn!(kind = %error.kind(), "remove a panel that was handed over");
        }
        Ok(()) | Err(_) => {}
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Standing {
    Allowed,
    /// Nothing hides the page, but the picture has been on offer for as long as it may be.
    TimeUp,
    TakenBack,
}

impl Standing {
    /// A picture taken back counts as that even once its time is up, since only that closes an app that was chosen.
    pub(super) fn of(may_leave: bool, is_time_up: bool) -> Self {
        match (may_leave, is_time_up) {
            (false, _) => Self::TakenBack,
            (true, true) => Self::TimeUp,
            (true, false) => Self::Allowed,
        }
    }
}

/// Takes the picture back once it may not leave any more, and still waits for the screen, since the picture can have left just before.
pub(super) async fn answered<Answer, Closing: Future<Output = ()>>(
    answer: impl Future<Output = Answer>,
    picture: HandedPicture,
    standing: impl Fn() -> Standing,
    close: impl Fn(Standing) -> Closing,
) -> Answer {
    let mut answer = pin!(answer);
    loop {
        if let Ok(answer) = tokio::time::timeout(LOOK_INTERVAL, &mut answer).await {
            return answer;
        }
        let standing = standing();
        if standing != Standing::Allowed {
            picture.take_back();
            close(standing).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, future::ready};

    use omnileaf_testkit::ScratchFolder;
    use tokio::{sync::oneshot, time::sleep};

    use super::*;

    const NAME: &str = "Omnileaf panel.png";
    const PNG: &[u8] = b"synthetic PNG bytes";
    const SAVED: &str = "saved";
    const CLOSED: &str = "closed";

    fn handed(outbox: &ScratchFolder) -> HandedPicture {
        HandedPicture::write(outbox.path(), NAME, PNG).unwrap()
    }

    fn count_in(outbox: &ScratchFolder) -> usize {
        fs::read_dir(outbox.path()).map_or(0, Iterator::count)
    }

    #[test]
    fn a_picture_is_handed_over_whole_by_its_own_name() {
        let outbox = ScratchFolder::new("handed-whole");

        let picture = handed(&outbox);

        assert_eq!(picture.file().file_name().unwrap(), NAME);
        assert_eq!(fs::read(picture.file()).unwrap(), PNG);
    }

    #[test]
    fn a_picture_that_was_dropped_leaves_nothing_and_takes_no_other_with_it() {
        let outbox = ScratchFolder::new("handed-dropped");
        let other = handed(&outbox);

        drop(handed(&outbox));

        assert_eq!(count_in(&outbox), 1);
        assert!(other.file().exists());
    }

    #[test]
    fn a_name_that_leads_out_of_its_folder_is_refused() {
        let outbox = ScratchFolder::new("handed-elsewhere");

        for name in ["", ".", "..", "../panel.png", "a/panel.png", "/panel.png"] {
            let refused = HandedPicture::write(outbox.path(), name, PNG).unwrap_err();

            assert_eq!(refused.kind(), ErrorKind::InvalidInput, "{name:?}");
        }
        assert_eq!(count_in(&outbox), 0);
    }

    #[test]
    fn a_picture_that_cannot_be_written_leaves_nothing() {
        let outbox = ScratchFolder::new("handed-refused");
        let too_long = "x".repeat(300);

        HandedPicture::write(outbox.path(), &too_long, PNG).unwrap_err();

        assert_eq!(count_in(&outbox), 0);
    }

    #[test]
    fn the_pictures_an_earlier_process_left_are_swept() {
        let outbox = ScratchFolder::new("handed-left-over");
        let left_over = outbox.write("0123/Omnileaf panel.png", PNG);

        sweep(outbox.path());
        sweep(outbox.path());

        assert!(!left_over.exists());
    }

    #[tokio::test(start_paused = true)]
    async fn an_answer_ends_the_hand_over_and_leaves_no_picture() {
        let outbox = ScratchFolder::new("handed-answered");

        let ending = answered(
            ready(SAVED),
            handed(&outbox),
            || Standing::Allowed,
            async |_| panic!("nothing took the picture back"),
        )
        .await;

        assert_eq!(ending, SAVED);
        assert_eq!(count_in(&outbox), 0);
    }

    #[tokio::test(start_paused = true)]
    async fn a_screen_stays_open_for_as_long_as_the_picture_may_leave() {
        let outbox = ScratchFolder::new("handed-slowly");
        let picture = handed(&outbox);
        let file = picture.file().to_owned();
        let reader = async {
            sleep(Duration::from_mins(4)).await;
            fs::read(&file).unwrap()
        };

        let read = answered(
            reader,
            picture,
            || Standing::Allowed,
            async |_| panic!("nothing took the picture back"),
        )
        .await;

        assert_eq!(read, PNG);
    }

    #[tokio::test(start_paused = true)]
    async fn a_picture_taken_back_is_gone_before_its_screen_closes() {
        for standing in [Standing::TimeUp, Standing::TakenBack] {
            let outbox = ScratchFolder::new("handed-taken-back");
            let (closed, closing) = oneshot::channel();
            let closed = RefCell::new(Some(closed));

            let ending = answered(
                async { closing.await.unwrap() },
                handed(&outbox),
                || standing,
                async |told| {
                    assert_eq!(told, standing);
                    assert_eq!(count_in(&outbox), 0);
                    closed.take().unwrap().send(CLOSED).unwrap();
                },
            )
            .await;

            assert_eq!(ending, CLOSED);
        }
    }

    #[test]
    fn a_picture_taken_back_counts_as_that_even_once_its_time_is_up() {
        let standings = [(true, false), (true, true), (false, false), (false, true)]
            .map(|(may_leave, is_time_up)| Standing::of(may_leave, is_time_up));

        assert_eq!(
            standings,
            [
                Standing::Allowed,
                Standing::TimeUp,
                Standing::TakenBack,
                Standing::TakenBack
            ]
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_screen_left_open_past_its_time_closes_once_the_picture_is_taken_back() {
        let outbox = ScratchFolder::new("handed-past-its-time");
        let (closed, closing) = oneshot::channel();
        let closed = RefCell::new(Some(closed));
        let started = tokio::time::Instant::now();
        let standing = || {
            let open_for = started.elapsed();
            Standing::of(
                open_for < Duration::from_mins(9),
                open_for >= Duration::from_mins(5),
            )
        };

        let ending = answered(
            async { closing.await.unwrap() },
            handed(&outbox),
            standing,
            async |told| {
                if told == Standing::TakenBack {
                    closed.take().unwrap().send(CLOSED).unwrap();
                }
            },
        )
        .await;

        assert_eq!(ending, CLOSED);
        assert_eq!(started.elapsed().as_secs() / 60, 9);
    }

    #[tokio::test(start_paused = true)]
    async fn a_picture_that_left_just_before_it_was_taken_back_counts_as_saved() {
        let outbox = ScratchFolder::new("handed-just-before");
        let (saved, saving) = oneshot::channel();
        let saved = RefCell::new(Some(saved));

        let ending = answered(
            async { saving.await.unwrap() },
            handed(&outbox),
            || Standing::TakenBack,
            async |_| saved.take().unwrap().send(SAVED).unwrap(),
        )
        .await;

        assert_eq!(ending, SAVED);
    }

    #[tokio::test(start_paused = true)]
    async fn a_screen_that_does_not_close_at_first_is_asked_again() {
        let outbox = ScratchFolder::new("handed-asked-again");
        let (closed, closing) = oneshot::channel();
        let closed = RefCell::new(Some(closed));
        let asked = RefCell::new(0);

        let ending = answered(
            async { closing.await.unwrap() },
            handed(&outbox),
            || Standing::TimeUp,
            async |_| {
                *asked.borrow_mut() += 1;
                if *asked.borrow() == 3 {
                    closed.take().unwrap().send(CLOSED).unwrap();
                }
            },
        )
        .await;

        assert_eq!((ending, *asked.borrow()), (CLOSED, 3));
    }
}
