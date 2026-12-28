use std::{
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};

/// What the app behind a tree was asked and hasn't answered yet.
#[derive(Clone, Debug, Default)]
pub(crate) struct Questions(Arc<Mutex<Asked>>);

#[derive(Debug, Default)]
struct Asked {
    unanswered: usize,
    last_heard: Option<Instant>,
}

/// Counts as one unanswered question for as long as it lives.
struct Unanswered<'a>(&'a Questions);

impl Questions {
    pub(crate) fn ask<T>(&self, question: impl FnOnce() -> T) -> T {
        let _unanswered = self.unanswered();
        question()
    }

    /// How long the app has left every question unanswered, nothing while it has none to answer.
    pub(crate) fn silent_for(&self) -> Option<Duration> {
        let asked = self.asked();
        let last_heard = asked.last_heard.filter(|_| asked.unanswered > 0)?;
        Some(last_heard.elapsed())
    }

    fn unanswered(&self) -> Unanswered<'_> {
        let mut asked = self.asked();
        if asked.unanswered == 0 {
            asked.last_heard = Some(Instant::now());
        }
        asked.unanswered += 1;
        Unanswered(self)
    }

    fn asked(&self) -> MutexGuard<'_, Asked> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for Unanswered<'_> {
    fn drop(&mut self) {
        let mut asked = self.0.asked();
        asked.unanswered -= 1;
        asked.last_heard = Some(Instant::now());
    }
}

#[cfg(test)]
mod tests {
    use std::thread;

    use super::*;

    const MOMENT: Duration = Duration::from_millis(50);

    #[test]
    fn an_app_asked_nothing_is_not_silent() {
        let questions = Questions::default();

        questions.ask(|| thread::sleep(MOMENT));

        assert_eq!(questions.silent_for(), None);
    }

    #[test]
    fn an_app_is_silent_from_the_first_question_it_leaves_unanswered() {
        let questions = Questions::default();

        let silence = questions.ask(|| {
            thread::sleep(MOMENT);
            questions.ask(|| questions.silent_for())
        });

        assert!(silence >= Some(MOMENT));
    }

    #[test]
    fn an_app_that_answers_one_of_two_questions_is_heard() {
        let questions = Questions::default();

        let (before, after) = questions.ask(|| {
            questions.ask(|| thread::sleep(MOMENT));
            let after = questions.silent_for();
            thread::sleep(MOMENT);
            (after, questions.silent_for())
        });

        assert!(before.is_some() && before < after);
        assert!(after >= Some(MOMENT));
    }
}
