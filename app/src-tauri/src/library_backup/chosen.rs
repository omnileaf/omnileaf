use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

/// How long a chosen backup is held for its restore when nothing touches it, long enough to read a preview and type a password.
pub(crate) const KEPT_FOR: Duration = Duration::from_mins(10);

/// A backup chosen for a restore, read once and held as read, or held as copied until its password opens it.
pub(crate) enum Choice<Opened, Sealed> {
    Opened(Opened),
    SafetyCopy(Opened),
    Sealed(Sealed),
}

/// The one backup chosen for a restore, by a handle the interface holds, so what was previewed is exactly what is restored.
pub(crate) struct Chosen<Opened, Sealed> {
    held: Option<Held<Opened, Sealed>>,
    opening: Option<Opening>,
}

/// A backup taken while its password is tried, and whether it was let go of meanwhile.
struct Opening {
    handle: String,
    is_let_go: Arc<AtomicBool>,
}

struct Held<Opened, Sealed> {
    handle: String,
    choice: Choice<Opened, Sealed>,
    touched: Instant,
}

impl<Opened, Sealed> Default for Chosen<Opened, Sealed> {
    fn default() -> Self {
        Self {
            held: None,
            opening: None,
        }
    }
}

impl<Opened, Sealed> Chosen<Opened, Sealed> {
    /// Holds `choice` under `handle`, letting go of any backup chosen before.
    pub(crate) fn hold(&mut self, handle: String, choice: Choice<Opened, Sealed>, now: Instant) {
        self.stop_opening(|_| true);
        self.held = Some(Held {
            handle,
            choice,
            touched: now,
        });
    }

    /// Takes the backup `handle` names, unless another was chosen since or it went untouched for longer than it is kept.
    pub(crate) fn take(&mut self, handle: &str, now: Instant) -> Option<Choice<Opened, Sealed>> {
        self.forget_stale(now);
        if self.held.as_ref()?.handle != handle {
            return None;
        }
        self.held.take().map(|held| held.choice)
    }

    /// Takes the backup `handle` names to try its password, with a flag that is set once the backup is let go of meanwhile.
    pub(crate) fn take_to_open(
        &mut self,
        handle: &str,
        now: Instant,
    ) -> Option<(Choice<Opened, Sealed>, Arc<AtomicBool>)> {
        let choice = self.take(handle, now)?;
        let is_let_go = Arc::new(AtomicBool::new(false));
        self.opening = Some(Opening {
            handle: handle.to_owned(),
            is_let_go: Arc::clone(&is_let_go),
        });
        Some((choice, is_let_go))
    }

    fn stop_opening(&mut self, is_let_go: impl Fn(&str) -> bool) {
        if let Some(opening) = &self.opening
            && is_let_go(&opening.handle)
        {
            opening.is_let_go.store(true, Ordering::Relaxed);
        }
    }

    /// Holds a backup taken for a step that changed nothing again, unless another was chosen meanwhile.
    pub(crate) fn put_back(
        &mut self,
        handle: String,
        choice: Choice<Opened, Sealed>,
        now: Instant,
    ) {
        if self.held.is_none() {
            self.hold(handle, choice, now);
        }
    }

    /// Holds a backup whose password was tried again, unless `is_let_go`, the flag of that try alone, tells that it was let go of meanwhile.
    pub(crate) fn put_back_tried(
        &mut self,
        handle: String,
        choice: Choice<Opened, Sealed>,
        is_let_go: &Arc<AtomicBool>,
        now: Instant,
    ) {
        self.opening
            .take_if(|opening| Arc::ptr_eq(&opening.is_let_go, is_let_go));
        if !is_let_go.load(Ordering::Relaxed) {
            self.put_back(handle, choice, now);
        }
    }

    pub(crate) fn forget(&mut self, handle: &str) {
        self.stop_opening(|opening| opening == handle);
        if self.held.as_ref().is_some_and(|held| held.handle == handle) {
            self.held = None;
        }
    }

    pub(crate) fn forget_all(&mut self) {
        self.stop_opening(|_| true);
        self.held = None;
    }

    /// Lets go of the backup held for a page that is gone, unless `is_awaited` says it arrived with no page to preview it, which the next page then does.
    pub(crate) fn forget_unless(&mut self, is_awaited: impl Fn(&str) -> bool) {
        self.stop_opening(|opening| !is_awaited(opening));
        if !self
            .held
            .as_ref()
            .is_some_and(|held| is_awaited(&held.handle))
        {
            self.held = None;
        }
    }

    pub(crate) fn holds(&self, handle: &str) -> bool {
        self.held.as_ref().is_some_and(|held| held.handle == handle)
    }

    pub(crate) fn forget_stale(&mut self, now: Instant) {
        if self
            .held
            .as_ref()
            .is_some_and(|held| now.saturating_duration_since(held.touched) > KEPT_FOR)
        {
            self.held = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    type Store = Chosen<&'static str, &'static str>;

    fn opened(choice: Option<Choice<&'static str, &'static str>>) -> Option<&'static str> {
        match choice? {
            Choice::Opened(opened) => Some(opened),
            Choice::Sealed(_) | Choice::SafetyCopy(_) => None,
        }
    }

    #[test]
    fn hands_over_what_was_chosen_once_and_only_for_its_own_handle() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Opened("backup"), now);

        assert!(chosen.take("another", now).is_none());
        assert_eq!(opened(chosen.take("first", now)), Some("backup"));
        assert!(chosen.take("first", now).is_none());
    }

    #[test]
    fn a_new_choice_lets_go_of_the_one_before() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Opened("earlier"), now);
        chosen.hold("second".into(), Choice::Opened("later"), now);

        assert!(chosen.take("first", now).is_none());
        assert_eq!(opened(chosen.take("second", now)), Some("later"));
    }

    #[test]
    fn a_choice_left_untouched_past_its_time_is_gone() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Opened("backup"), now);

        assert!(
            chosen
                .take("first", now + KEPT_FOR + Duration::from_secs(1))
                .is_none()
        );
        chosen.hold("second".into(), Choice::Opened("backup"), now);
        assert!(chosen.take("second", now + KEPT_FOR).is_some());
    }

    #[test]
    fn a_page_load_keeps_a_backup_no_page_previewed_for_as_long_as_one_is_kept() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("arrived".into(), Choice::Opened("backup"), now);

        chosen.forget_unless(|handle| handle == "arrived");
        let after_the_load = chosen.holds("arrived");
        chosen.forget_stale(now + KEPT_FOR + Duration::from_secs(1));
        let past_its_time = chosen.holds("arrived");
        chosen.hold("previewed".into(), Choice::Opened("backup"), now);
        chosen.forget_unless(|_| false);

        assert!(after_the_load);
        assert!(!past_its_time);
        assert!(!chosen.holds("previewed"));
    }

    #[test]
    fn a_choice_put_back_never_replaces_a_newer_one() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Sealed("sealed"), now);
        let taken = chosen.take("first", now).unwrap();
        chosen.hold("second".into(), Choice::Opened("newer"), now);

        chosen.put_back("first".into(), taken, now);

        assert!(chosen.take("first", now).is_none());
        assert_eq!(opened(chosen.take("second", now)), Some("newer"));
    }

    #[test]
    fn forgets_a_choice_by_its_handle_or_all_at_once() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Opened("backup"), now);
        chosen.forget("another");
        assert!(chosen.take("first", now).is_some());

        chosen.hold("second".into(), Choice::Opened("backup"), now);
        chosen.forget_all();
        assert!(chosen.take("second", now).is_none());
    }

    type LettingGo = fn(&mut Store);

    #[test]
    fn a_backup_let_go_of_while_its_password_is_tried_is_told_so_and_not_held_again() {
        let now = Instant::now();
        let ways: [LettingGo; 4] = [
            |chosen| chosen.forget("first"),
            Chosen::forget_all,
            |chosen| chosen.forget_unless(|_| false),
            |chosen| chosen.hold("second".into(), Choice::Opened("newer"), Instant::now()),
        ];

        for let_go in ways {
            let mut chosen = Store::default();
            chosen.hold("first".into(), Choice::Sealed("sealed"), now);
            let (taken, is_let_go) = chosen.take_to_open("first", now).unwrap();
            let before = is_let_go.load(Ordering::Relaxed);

            let_go(&mut chosen);
            chosen.put_back_tried("first".into(), taken, &is_let_go, now);

            assert!(!before);
            assert!(is_let_go.load(Ordering::Relaxed));
            assert!(!chosen.holds("first"));
        }
    }

    #[test]
    fn a_password_try_that_ends_late_leaves_the_backup_chosen_next_alone() {
        let now = Instant::now();
        let mut chosen = Store::default();
        chosen.hold("first".into(), Choice::Sealed("earlier"), now);
        let (earlier, is_first_let_go) = chosen.take_to_open("first", now).unwrap();
        chosen.forget("first");
        chosen.hold("second".into(), Choice::Sealed("later"), now);
        let (later, is_second_let_go) = chosen.take_to_open("second", now).unwrap();

        chosen.put_back_tried("first".into(), earlier, &is_first_let_go, now);
        let is_first_held = chosen.holds("first");
        let is_second_stopped = is_second_let_go.load(Ordering::Relaxed);
        chosen.put_back_tried("second".into(), later, &is_second_let_go, now);

        assert!(!is_first_held);
        assert!(!is_second_stopped);
        assert!(chosen.holds("second"));
    }

    #[test]
    fn a_backup_whose_password_was_tried_is_held_again_while_nobody_let_go_of_it() {
        let now = Instant::now();
        let mut chosen = Store::default();
        for _ in 0..2 {
            chosen.hold("first".into(), Choice::Sealed("sealed"), now);
            let (taken, is_let_go) = chosen.take_to_open("first", now).unwrap();
            chosen.forget("another");
            chosen.forget_unless(|handle| handle == "first");

            chosen.put_back_tried("first".into(), taken, &is_let_go, now);

            assert!(!is_let_go.load(Ordering::Relaxed));
            assert!(chosen.holds("first"));
            chosen.forget("first");
        }
    }
}
