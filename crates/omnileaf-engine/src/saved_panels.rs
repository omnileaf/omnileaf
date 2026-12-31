use omnileaf_db::saved_panels::{SavedPanel, SavedPanels, note_saved_panel, saved_panels};

use crate::{Library, LibraryError};

impl Library {
    /// Remembers a picture the reader saved, so that a scan does not take it for a book.
    ///
    /// # Errors
    ///
    /// Fails when the library cannot be written.
    #[tracing::instrument(skip_all)]
    pub async fn note_saved_panel(&self, panel: SavedPanel) -> Result<(), LibraryError> {
        Ok(self
            .store
            .database()
            .write(move |transaction| note_saved_panel(transaction, &panel))
            .await?)
    }

    pub(crate) async fn saved_panels(&self) -> Result<SavedPanels, LibraryError> {
        Ok(self.store.database().read(saved_panels).await?)
    }
}
