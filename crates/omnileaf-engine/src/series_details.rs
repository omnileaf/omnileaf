use omnileaf_db::{
    catalog::{
        self, PersonRole, SeriesCover, SeriesFileDetails, SeriesPerson as StoredPerson, Sourced,
    },
    store::{EditedPerson, SeriesEditKey, SeriesEdits},
};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};

use crate::{
    CoverChoice, CreditRole, Library, LibraryError, SeriesId, ValueSource,
    ipc_brand::branded_number, series_overview::credit_roles,
};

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
    /// Shown by a cover a person chose rather than by its files' own.
    #[specta(optional)]
    pub has_chosen_cover: bool,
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
    pub roles: Vec<CreditRole>,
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

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Type)]
#[serde(rename_all = "camelCase")]
pub enum DetailField {
    Title,
    People,
    Tags,
    Summary,
    AdultMark,
}

#[derive(Clone, Copy, Debug, Ord, PartialOrd, Eq, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct DetailEditId(pub(crate) u32);

impl Type for DetailEditId {
    fn definition(types: &mut Types) -> DataType {
        branded_number("DetailEditId", types)
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Type)]
#[serde(rename_all = "camelCase")]
pub struct DetailSubmission {
    pub editor: DetailEditId,
    pub revision: u32,
    pub edits: DetailEdits,
    pub fields: Vec<DetailField>,
    /// Absent to leave the cover as it is.
    #[specta(optional)]
    pub cover: Option<CoverChoice>,
}

impl DetailField {
    pub(crate) const fn key(self, series: SeriesId) -> SeriesEditKey {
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
    pub async fn begin_detail_edit(&self, id: SeriesId) -> Result<DetailEditId, LibraryError> {
        self.recent_undo.begin_detail_edit(&self.store, id).await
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
            has_chosen_cover: matches!(overview.cover, Some(SeriesCover::Chosen(_))),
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
                        roles: person.roles.into_iter().map(PersonRole::from).collect(),
                        name: person.name,
                    })
                    .collect()
            }),
            tags: self.tags,
            is_adult: self.is_marked_adult,
        }
    }
}

impl From<StoredPerson> for SeriesPerson {
    fn from(person: StoredPerson) -> Self {
        Self {
            roles: credit_roles(&person.roles),
            name: person.name,
        }
    }
}

impl From<EditedPerson> for SeriesPerson {
    fn from(person: EditedPerson) -> Self {
        Self {
            roles: credit_roles(&person.roles),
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
