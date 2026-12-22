use std::time::{Duration, Instant};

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
}

struct Held<Opened, Sealed> {
    handle: String,
    choice: Choice<Opened, Sealed>,
    touched: Instant,
}

impl<Opened, Sealed> Default for Chosen<Opened, Sealed> {
    fn default() -> Self {
        Self { held: None }
    }
}

impl<Opened, Sealed> Chosen<Opened, Sealed> {
    /// Holds `choice` under `handle`, letting go of any backup chosen before.
    pub(crate) fn hold(&mut self, handle: String, choice: Choice<Opened, Sealed>, now: Instant) {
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

    pub(crate) fn forget(&mut self, handle: &str) {
        if self.held.as_ref().is_some_and(|held| held.handle == handle) {
            self.held = None;
        }
    }

    pub(crate) fn forget_all(&mut self) {
        self.held = None;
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
}
