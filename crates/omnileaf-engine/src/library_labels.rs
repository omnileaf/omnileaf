use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::norm;
use serde::{Deserialize, Serialize};
use specta::Type;

use omnileaf_db::{
    catalog::{
        SeriesLabelHoldings, StoredCategory, StoredTag, labels_of_single_series,
        library_categories, library_tags, series_labels as stored_series_labels,
    },
    store::CategoryRename as StoredRename,
};

use crate::{
    Library, LibraryError, LibraryUndoId, SeriesId, UndoableCategoryRename,
    library_category::{CategoryId, CategoryRename, LibraryCategory},
};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesLabels {
    pub keeps_labels: bool,
    pub categories: Vec<CategoryHeld>,
    pub tags: Vec<TagHeld>,
    pub suggested_tags: Vec<String>,
    #[specta(optional)]
    pub tag_sources: Option<LabelTagSources>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, Type)]
pub struct LabelTagSources {
    pub metadata: String,
    pub personal: BTreeMap<String, String>,
}

/// How many of the series asked about are in the category.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CategoryHeld {
    pub category: LibraryCategory,
    pub holding: u32,
}

/// A tag the library keeps, and how many series carry it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTag {
    pub name: String,
    pub series_count: u32,
}

/// How many of the series asked about carry the tag.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TagHeld {
    pub tag: String,
    pub holding: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LabelChanges {
    pub categories_added: Vec<CategoryId>,
    pub categories_removed: Vec<CategoryId>,
    pub categories_created: Vec<String>,
    pub tags_added: Vec<String>,
    pub tags_removed: Vec<String>,
    #[specta(optional)]
    pub tag_sources: Option<LabelTagSources>,
}

impl Library {
    pub async fn categories(&self) -> Result<Vec<LibraryCategory>, LibraryError> {
        let stored = self.store.database().read(library_categories).await?;
        Ok(stored.into_iter().map(LibraryCategory::from).collect())
    }

    pub async fn tags(&self) -> Result<Vec<LibraryTag>, LibraryError> {
        let adult_seen = self.adult_seen();
        let stored = self
            .store
            .database()
            .read(move |connection| library_tags(connection, adult_seen.hiding(connection)?))
            .await?;
        Ok(stored.into_iter().map(LibraryTag::from).collect())
    }

    pub async fn series_labels(&self, series: Vec<SeriesId>) -> Result<SeriesLabels, LibraryError> {
        let series = distinct_series(series);
        let adult_seen = self.adult_seen();
        let held = self
            .store
            .database()
            .read(move |connection| {
                let snapshot = connection.unchecked_transaction()?;
                match series.as_slice() {
                    [id] => labels_of_single_series(&snapshot, *id, adult_seen.hiding(&snapshot)?),
                    _ => stored_series_labels(&snapshot, &series),
                }
            })
            .await?;
        Ok(SeriesLabels::from(held))
    }

    #[tracing::instrument(skip_all, fields(series = series.len()))]
    pub async fn label_series(
        &self,
        series: Vec<SeriesId>,
        changes: LabelChanges,
    ) -> Result<(), LibraryError> {
        let series = distinct_series(series);
        if changes.tag_sources.is_some() && series.len() != 1 {
            return Err(omnileaf_db::Error::TagSourcesNeedOneSeries.into());
        }
        Ok(self
            .store
            .write(move |writer| {
                for category in changes
                    .categories_removed
                    .iter()
                    .filter_map(CategoryId::stored)
                {
                    if writer.has_category(category)? {
                        writer.set_category_members(category, &series, false)?;
                    }
                }
                let removed_tags: BTreeSet<_> = changes
                    .tags_removed
                    .iter()
                    .filter_map(|name| named(name))
                    .map(norm)
                    .collect();
                if let ([id], Some(sources)) = (series.as_slice(), changes.tag_sources) {
                    if !removed_tags.is_empty() {
                        writer.remove_observed_tags(*id, &removed_tags, &sources.personal)?;
                        writer.remove_metadata_tags(*id, &removed_tags, &sources.metadata)?;
                    }
                } else {
                    for name in &removed_tags {
                        if let Some(tag) = writer.tag_named(name)? {
                            writer.set_tag_members(tag, &series, false)?;
                        }
                    }
                }
                for name in changes
                    .categories_created
                    .iter()
                    .filter_map(|name| named(name))
                {
                    let category = writer.create_category(name)?;
                    writer.set_category_members(category, &series, true)?;
                }
                for category in changes
                    .categories_added
                    .iter()
                    .filter_map(CategoryId::stored)
                {
                    if writer.has_category(category)? {
                        writer.set_category_members(category, &series, true)?;
                    }
                }
                for name in changes.tags_added.iter().filter_map(|name| named(name)) {
                    let tag = writer.create_tag(name)?;
                    writer.set_tag_members(tag, &series, true)?;
                }
                Ok(())
            })
            .await?)
    }

    #[tracing::instrument(skip_all)]
    pub async fn rename_library_category(
        &self,
        category: CategoryId,
        to: String,
    ) -> Result<CategoryRename, LibraryError> {
        let Some(to) = named(&to).map(str::to_owned) else {
            return Ok(CategoryRename::NameEmpty);
        };
        let Some(category) = category.stored() else {
            return Ok(CategoryRename::Gone);
        };
        Ok(self
            .store
            .write(move |writer| {
                if !writer.has_category(category)? {
                    return Ok(CategoryRename::Gone);
                }
                Ok(match writer.rename_category(category, &to)? {
                    StoredRename::Renamed => CategoryRename::Renamed,
                    StoredRename::NameTaken => CategoryRename::NameTaken,
                })
            })
            .await?)
    }

    #[tracing::instrument(skip_all)]
    pub async fn rename_library_category_undoable(
        &self,
        category: CategoryId,
        to: String,
    ) -> Result<UndoableCategoryRename, LibraryError> {
        let session = self.recent_undo.session();
        let Some(to) = named(&to).map(str::to_owned) else {
            return Ok(UndoableCategoryRename::NameEmpty);
        };
        let Some(category) = category.stored() else {
            return Ok(UndoableCategoryRename::Gone);
        };
        let renamed = self
            .store
            .write(move |writer| {
                if !writer.has_category(category)? {
                    return Ok(Err(UndoableCategoryRename::Gone));
                }
                Ok(writer
                    .rename_category_undoable(category, &to)?
                    .ok_or(UndoableCategoryRename::NameTaken))
            })
            .await?;
        Ok(match renamed {
            Err(refused) => refused,
            Ok(change) => UndoableCategoryRename::Renamed {
                undo: self.recent_undo.keep(change, session).await,
            },
        })
    }

    #[tracing::instrument(skip_all)]
    pub async fn remove_library_category(&self, category: CategoryId) -> Result<(), LibraryError> {
        let Some(category) = category.stored() else {
            return Ok(());
        };
        Ok(self
            .store
            .write(move |writer| {
                if writer.has_category(category)? {
                    writer.delete_category(category)?;
                }
                Ok(())
            })
            .await?)
    }

    #[tracing::instrument(skip_all)]
    pub async fn rename_library_tag(&self, tag: String, to: String) -> Result<(), LibraryError> {
        let (Some(tag), Some(to)) = (named(&tag), named(&to)) else {
            return Ok(());
        };
        let (tag, to) = (tag.to_owned(), to.to_owned());
        Ok(self
            .store
            .write(move |writer| {
                if let Some(tag) = writer.tag_named(&tag)? {
                    writer.rename_tag(tag, &to)?;
                }
                Ok(())
            })
            .await?)
    }

    #[tracing::instrument(skip_all)]
    pub async fn rename_library_tag_undoable(
        &self,
        tag: String,
        to: String,
    ) -> Result<Option<LibraryUndoId>, LibraryError> {
        let session = self.recent_undo.session();
        let (Some(tag), Some(to)) = (named(&tag), named(&to)) else {
            return Ok(None);
        };
        let (tag, to) = (tag.to_owned(), to.to_owned());
        let renamed = self
            .store
            .write(move |writer| {
                writer
                    .tag_named(&tag)?
                    .map(|tag| writer.rename_tag_undoable(tag, &to))
                    .transpose()
            })
            .await?;
        let Some(change) = renamed else {
            return Ok(None);
        };
        Ok(Some(self.recent_undo.keep(change, session).await))
    }

    /// Answers with the series that carried the tag, or with nothing when there was no such tag to remove.
    #[tracing::instrument(skip_all)]
    pub async fn remove_library_tag(
        &self,
        tag: String,
    ) -> Result<Option<Vec<SeriesId>>, LibraryError> {
        let Some(tag) = named(&tag).map(str::to_owned) else {
            return Ok(None);
        };
        let carried = self
            .store
            .write(move |writer| {
                writer
                    .tag_named(&tag)?
                    .map(|tag| writer.delete_tag(tag))
                    .transpose()
            })
            .await?;
        Ok(carried.map(|carried| carried.into_iter().map(SeriesId).collect()))
    }
}

fn distinct_series(series: Vec<SeriesId>) -> Vec<omnileaf_sync_proto::SeriesId> {
    let mut ids: Vec<_> = series.into_iter().map(|id| id.0).collect();
    ids.sort_unstable();
    ids.dedup();
    ids
}

fn named(name: &str) -> Option<&str> {
    let name = name.trim();
    (!name.is_empty()).then_some(name)
}

impl From<StoredCategory> for LibraryCategory {
    fn from(stored: StoredCategory) -> Self {
        Self {
            id: stored.id.into(),
            name: stored.name,
        }
    }
}

impl From<StoredTag> for LibraryTag {
    fn from(stored: StoredTag) -> Self {
        Self {
            name: stored.name,
            series_count: stored.series_count,
        }
    }
}

impl From<SeriesLabelHoldings> for SeriesLabels {
    fn from(held: SeriesLabelHoldings) -> Self {
        Self {
            keeps_labels: true,
            categories: held
                .categories
                .into_iter()
                .map(|held| CategoryHeld {
                    category: held.category.into(),
                    holding: held.holding,
                })
                .collect(),
            tags: held
                .tags
                .into_iter()
                .map(|held| TagHeld {
                    tag: held.tag,
                    holding: held.holding,
                })
                .collect(),
            suggested_tags: held.suggested_tags,
            tag_sources: held.tag_sources.map(|sources| LabelTagSources {
                metadata: sources.metadata,
                personal: sources.personal,
            }),
        }
    }
}
