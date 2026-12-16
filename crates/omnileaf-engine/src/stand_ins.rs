use omnileaf_db::catalog;
use serde::{Deserialize, Serialize};
use specta::Type;

/// What Screenshot mode stands in for by a number of its own, each kind numbered from one; a series and a category go by their ids.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum StandInKind {
    Series,
    Person,
    Folder,
    File,
    Tag,
    Category,
    Server,
}

impl From<StandInKind> for catalog::StandInKind {
    fn from(kind: StandInKind) -> Self {
        match kind {
            StandInKind::Series => Self::Series,
            StandInKind::Person => Self::Person,
            StandInKind::Folder => Self::Folder,
            StandInKind::File => Self::File,
            StandInKind::Tag => Self::Tag,
            StandInKind::Category => Self::Category,
            StandInKind::Server => Self::Server,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StandInsAsked {
    pub kind: StandInKind,
    pub names: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NumberedName {
    pub name: String,
    pub number: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StandInsFound {
    pub kind: StandInKind,
    pub numbers: Vec<NumberedName>,
}

impl StandInsFound {
    #[must_use]
    pub fn number_of(&self, name: &str) -> Option<u32> {
        self.numbers
            .iter()
            .find(|numbered| numbered.name == name)
            .map(|numbered| numbered.number)
    }
}

pub(crate) fn found(kind: StandInKind, numbered: Vec<catalog::StandIn>) -> StandInsFound {
    StandInsFound {
        kind,
        numbers: numbered
            .into_iter()
            .map(|stand_in| NumberedName {
                name: stand_in.name,
                number: stand_in.number,
            })
            .collect(),
    }
}
