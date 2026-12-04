use omnileaf_db::{
    catalog::{self, PersonRole, SeriesFileDetails, SeriesPerson as StoredPerson, Sourced},
    store::{EditedPerson, SeriesEditKey, SeriesEdits},
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{CreatorRole, Library, LibraryError, LibraryUndoId, SeriesId, ValueSource};

/// A series' details as its files give them, each with the edit kept over it, which is never written into the files.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesDetails {
    pub title: EditedTitle,
    pub people: EditedPeople,
    pub tags: EditedTags,
    pub summary: EditedSummary,
    pub year: Option<SourcedYear>,
    pub language: Option<SourcedLanguage>,
    /// Marked 18+ by hand, for a series whose files carry no age rating.
    pub is_marked_adult: bool,
    /// The files rate the series 18+, so the mark has nothing to add.
    pub is_rated_adult: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EditedTitle {
    pub from_file: String,
    /// Absent for a series keyed by name alone, which its next rescan files by folder.
    pub source: Option<ValueSource>,
    pub edited: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SourcedYear {
    pub from_file: u16,
    pub source: ValueSource,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SourcedLanguage {
    pub from_file: String,
    pub source: ValueSource,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EditedPeople {
    pub from_file: Vec<SeriesPerson>,
    pub edited: Option<Vec<SeriesPerson>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EditedTags {
    pub from_file: Vec<String>,
    pub edited: Option<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EditedSummary {
    pub from_file: Option<String>,
    pub edited: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesPerson {
    pub name: String,
    pub role: Option<CreatorRole>,
}

/// The details to keep over a series' files; an absent field goes back to the file's.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DetailEdits {
    pub title: Option<String>,
    pub people: Option<Vec<SeriesPerson>>,
    pub tags: Option<Vec<String>>,
    pub summary: Option<String>,
    pub is_marked_adult: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum DetailField {
    Title,
    People,
    Tags,
    Summary,
    AdultMark,
}

impl DetailField {
    const fn key(self, series: SeriesId) -> SeriesEditKey {
        match self {
            Self::Title => SeriesEditKey::Title(series.0),
            Self::People => SeriesEditKey::People(series.0),
            Self::Tags => SeriesEditKey::Tags(series.0),
            Self::Summary => SeriesEditKey::Summary(series.0),
            Self::AdultMark => SeriesEditKey::Adult(series.0),
        }
    }
}

impl Library {
    #[tracing::instrument(skip_all, fields(%id))]
    pub async fn edit_series_details_undoable(
        &self,
        id: SeriesId,
        edits: DetailEdits,
        fields: Vec<DetailField>,
    ) -> Result<Option<LibraryUndoId>, LibraryError> {
        let session = self.recent_undo.session();
        let fields: Vec<_> = fields.into_iter().map(|field| field.key(id)).collect();
        let change = self
            .store
            .write(move |writer| writer.edit_series_undoable(id.0, edits.stored(), &fields))
            .await?
            .ok_or(LibraryError::SeriesNotFound { id })?;
        if change.is_empty() {
            return Ok(None);
        }
        Ok(Some(self.recent_undo.keep(change, session).await))
    }
}

impl SeriesDetails {
    pub(crate) fn from_files(
        overview: catalog::SeriesOverview,
        details: SeriesFileDetails,
        edits: SeriesEdits,
    ) -> Self {
        Self {
            title: EditedTitle {
                from_file: overview.file_title,
                source: overview.title_source.map(ValueSource::from),
                edited: edits.title,
            },
            people: EditedPeople {
                from_file: details.people.into_iter().map(SeriesPerson::from).collect(),
                edited: edits
                    .people
                    .map(|people| people.into_iter().map(SeriesPerson::from).collect()),
            },
            tags: EditedTags {
                from_file: details.tags,
                edited: edits.tags,
            },
            summary: EditedSummary {
                from_file: details.summary,
                edited: edits.summary,
            },
            year: overview.year.map(SourcedYear::from),
            language: overview.language.map(SourcedLanguage::from),
            is_marked_adult: edits.is_adult,
            is_rated_adult: overview.is_rated_adult,
        }
    }
}

impl DetailEdits {
    pub(crate) fn stored(self) -> SeriesEdits {
        SeriesEdits {
            title: self.title,
            summary: self.summary,
            people: self.people.map(|people| {
                people
                    .into_iter()
                    .map(|person| EditedPerson {
                        roles: roles_of(person.role),
                        name: person.name,
                    })
                    .collect()
            }),
            tags: self.tags,
            is_adult: self.is_marked_adult,
        }
    }
}

fn roles_of(role: Option<CreatorRole>) -> Vec<PersonRole> {
    match role {
        Some(CreatorRole::Story) => vec![PersonRole::Writer],
        Some(CreatorRole::Art) => vec![PersonRole::Penciller],
        Some(CreatorRole::StoryAndArt) => vec![PersonRole::Writer, PersonRole::Penciller],
        None => Vec::new(),
    }
}

impl From<StoredPerson> for SeriesPerson {
    fn from(person: StoredPerson) -> Self {
        Self {
            role: CreatorRole::of(&person.roles),
            name: person.name,
        }
    }
}

impl From<EditedPerson> for SeriesPerson {
    fn from(person: EditedPerson) -> Self {
        Self {
            role: CreatorRole::of(&person.roles),
            name: person.name,
        }
    }
}

pub(crate) fn shown_details(
    files: SeriesFileDetails,
    people: Vec<StoredPerson>,
    edits: &SeriesEdits,
) -> SeriesFileDetails {
    SeriesFileDetails {
        summary: match &edits.summary {
            Some(edited) => Some(edited.clone()).filter(|summary| !summary.is_empty()),
            None => files.summary,
        },
        format: files.format,
        people,
        tags: edits.tags.clone().unwrap_or(files.tags),
    }
}

impl From<Sourced<u16>> for SourcedYear {
    fn from(year: Sourced<u16>) -> Self {
        Self {
            from_file: year.value,
            source: year.source.into(),
        }
    }
}

impl From<Sourced<String>> for SourcedLanguage {
    fn from(language: Sourced<String>) -> Self {
        Self {
            from_file: language.value,
            source: language.source.into(),
        }
    }
}
