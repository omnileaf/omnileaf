use std::fmt;

use crate::AppInfo;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BuildProfile {
    Debug,
    Release,
}

impl BuildProfile {
    pub const CURRENT: Self = if cfg!(debug_assertions) {
        Self::Debug
    } else {
        Self::Release
    };

    fn name(self) -> &'static str {
        match self {
            Self::Debug => "debug",
            Self::Release => "release",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VersionDetails {
    pub app: AppInfo,
    pub build: BuildProfile,
    pub architecture: String,
    pub device: Option<String>,
    pub system: Option<String>,
    pub webview: Option<String>,
    pub runtime: String,
}

impl fmt::Display for VersionDetails {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        writeln!(
            f,
            "{} {}, {} build",
            AppInfo::NAME,
            self.app.version,
            self.build.name()
        )?;
        writeln!(
            f,
            "Platform: {} on {}",
            self.app.platform.name(),
            self.architecture
        )?;
        if let Some(device) = &self.device {
            writeln!(f, "Device: {device}")?;
        }
        if let Some(system) = &self.system {
            writeln!(f, "System: {system}")?;
        }
        if let Some(webview) = &self.webview {
            writeln!(f, "Webview: {webview}")?;
        }
        writeln!(f, "Runtime: {}", self.runtime)
    }
}
