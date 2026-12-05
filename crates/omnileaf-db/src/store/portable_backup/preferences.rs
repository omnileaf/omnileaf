use std::collections::BTreeSet;

use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};

use crate::{
    Error,
    adult_content::{StoredAdultContent, adult_content, set_adult_content},
    hidden_file_types::{hidden_file_types, hide_file_type},
    library_listing::{PortableListing, portable_listing},
    library_tabs::{StoredTab, TabPlace, library_tabs, set_library_tabs},
    library_view::{StoredLibraryView, library_view, set_library_view},
};

use super::{Id, unique};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Preferences {
    view: Option<StoredLibraryView>,
    listing: Option<PortableListing>,
    adult_content: Option<StoredAdultContent>,
    tabs: Vec<TabPlace>,
    hidden_file_types: Vec<String>,
}

impl Preferences {
    pub(super) fn read(connection: &Connection) -> Result<Self, Error> {
        Ok(Self {
            view: library_view(connection)?,
            listing: portable_listing(connection)?,
            adult_content: adult_content(connection)?,
            tabs: library_tabs(connection)?,
            hidden_file_types: hidden_file_types(connection)?,
        })
    }

    pub(super) fn validate(&self, categories: &BTreeSet<Id>) -> Result<(), Error> {
        if self.tabs.len() > super::MAX_RECORDS || self.hidden_file_types.len() > 1024 {
            return Err(Error::PortableBackupTooLarge);
        }
        if let Some(view) = self.view
            && (!(2..=5).contains(&view.phone_covers_per_row)
                || !(3..=8).contains(&view.tablet_covers_per_row)
                || !(4..=12).contains(&view.desktop_covers_per_row))
        {
            return Err(Error::InvalidPortableBackup);
        }
        if let Some(listing) = &self.listing {
            listing.validate()?;
        }
        unique(self.tabs.iter().map(|place| place.tab.as_stored()))?;
        unique(self.hidden_file_types.iter())?;
        for tab in &self.tabs {
            if let StoredTab::Category(id) = &tab.tab {
                let category: omnileaf_sync_proto::CategoryId =
                    id.parse().map_err(|_| Error::InvalidPortableBackup)?;
                if !categories.contains(category.as_bytes()) || category.to_string() != *id {
                    return Err(Error::InvalidPortableBackup);
                }
            }
        }
        if self.hidden_file_types.iter().any(|extension| {
            extension.is_empty()
                || extension.len() > 255
                || extension.bytes().any(|byte| byte.is_ascii_uppercase())
        }) {
            return Err(Error::InvalidPortableBackup);
        }
        Ok(())
    }

    pub(super) fn replace(self, transaction: &Transaction<'_>) -> Result<(), Error> {
        transaction.execute_batch(
            "DELETE FROM library_view;
             DELETE FROM library_listing;
             DELETE FROM adult_content;
             DELETE FROM hidden_file_type;",
        )?;
        if let Some(view) = &self.view {
            set_library_view(transaction, view)?;
        }
        if let Some(listing) = self.listing {
            listing.restore(transaction)?;
        }
        if let Some(content) = &self.adult_content {
            set_adult_content(transaction, content)?;
        }
        for extension in &self.hidden_file_types {
            hide_file_type(transaction, extension)?;
        }
        set_library_tabs(transaction, &self.tabs)
    }
}
