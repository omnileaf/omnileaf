use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::saved_file;

const SETTINGS_FILE: &str = "automatic-backups.json";
const HOUR_MS: i64 = 3_600_000;

/// What the person chose for automatic backups, kept on this device only.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AutomaticBackups {
    pub on: bool,
    pub every: Every,
    pub keep: Keep,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupSettingsChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub every: Option<Every>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep: Option<Keep>,
}

impl BackupSettingsChange {
    #[must_use]
    pub fn apply_to(self, current: AutomaticBackups) -> AutomaticBackups {
        AutomaticBackups {
            on: self.on.unwrap_or(current.on),
            every: self.every.unwrap_or(current.every),
            keep: self.keep.unwrap_or(current.keep),
        }
    }

    /// Changes the choices saved in `data_folder` without waiting for a run, which keeps the ones it began with to its end.
    pub fn save(self, data_folder: &Path) -> std::io::Result<()> {
        self.apply_to(AutomaticBackups::read(data_folder))
            .save(data_folder)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Every {
    SixHours,
    TwelveHours,
    Day,
    Week,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Keep {
    Three,
    Seven,
    Fourteen,
    Thirty,
}

impl Default for AutomaticBackups {
    fn default() -> Self {
        Self {
            on: true,
            every: Every::Day,
            keep: Keep::Seven,
        }
    }
}

impl AutomaticBackups {
    /// The choices saved in `data_folder`, or the defaults when none were saved.
    #[must_use]
    pub fn read(data_folder: &Path) -> Self {
        saved_file::read_or_default(&data_folder.join(SETTINGS_FILE))
    }

    pub fn save(self, data_folder: &Path) -> std::io::Result<()> {
        saved_file::save(&data_folder.join(SETTINGS_FILE), &self)
    }
}

impl Every {
    #[must_use]
    pub const fn period_ms(self) -> i64 {
        match self {
            Self::SixHours => 6 * HOUR_MS,
            Self::TwelveHours => 12 * HOUR_MS,
            Self::Day => 24 * HOUR_MS,
            Self::Week => 7 * 24 * HOUR_MS,
        }
    }

    /// How early in its period Android may run a periodic job, an eighth of it, which a backup that soon after the last check still counts as due.
    #[must_use]
    pub const fn flex_ms(self) -> i64 {
        self.period_ms() / 8
    }
}

impl Keep {
    #[must_use]
    pub const fn count(self) -> usize {
        match self {
            Self::Three => 3,
            Self::Seven => 7,
            Self::Fourteen => 14,
            Self::Thirty => 30,
        }
    }
}
