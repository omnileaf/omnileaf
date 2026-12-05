use super::LibraryBackupCommandError;

pub(super) struct Selection<T> {
    generation: u64,
    pending: Option<(String, T)>,
}

impl<T> Default for Selection<T> {
    fn default() -> Self {
        Self {
            generation: 0,
            pending: None,
        }
    }
}

impl<T> Selection<T> {
    pub(super) fn generation(&self) -> u64 {
        self.generation
    }

    pub(super) fn invalidate(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.pending = None;
    }

    pub(super) fn keep(
        &mut self,
        generation: u64,
        ticket: String,
        backup: T,
    ) -> Result<(), LibraryBackupCommandError> {
        if self.generation != generation {
            return Err(LibraryBackupCommandError::SelectionExpired);
        }
        self.pending = Some((ticket, backup));
        Ok(())
    }

    pub(super) fn take(&mut self, ticket: &str) -> Option<T> {
        if self
            .pending
            .as_ref()
            .is_some_and(|(pending, _)| pending == ticket)
        {
            return self.pending.take().map(|(_, backup)| backup);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_matching_ticket_consumes_the_selected_snapshot_once() {
        let mut selection = Selection::default();
        selection
            .keep(selection.generation(), "current".into(), vec![1, 2])
            .unwrap();

        assert_eq!(selection.take("older"), None);
        assert_eq!(selection.take("current"), Some(vec![1, 2]));
        assert_eq!(selection.take("current"), None);
    }

    #[test]
    fn teardown_and_new_selection_drop_preview_and_reject_delayed_results() {
        let mut selection = Selection::default();
        let initial = selection.generation();
        selection.keep(initial, "old".into(), 1).unwrap();

        selection.invalidate();
        assert_eq!(selection.take("old"), None);
        assert_eq!(
            selection.keep(initial, "delayed".into(), 1),
            Err(LibraryBackupCommandError::SelectionExpired)
        );
        assert_eq!(selection.take("delayed"), None);

        selection
            .keep(selection.generation(), "current".into(), 2)
            .unwrap();
        assert_eq!(selection.take("current"), Some(2));
    }
}
