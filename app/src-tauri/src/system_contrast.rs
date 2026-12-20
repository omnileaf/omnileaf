use serde::Serialize;
use specta::Type;

use crate::android_setting::AndroidSetting;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "Android hands the contrast to the interface without Rust making any"
    )
)]
pub(crate) enum SystemContrast {
    Standard,
    Medium,
    High,
}

pub(crate) enum SystemContrastSetting {}

impl AndroidSetting for SystemContrastSetting {
    type Value = SystemContrast;
    const PLUGIN_NAME: &'static str = "system-contrast";
    const ANDROID_PLUGIN_CLASS: &'static str = "SystemContrastPlugin";
    const NAME: &'static str = "colour contrast";
}

#[cfg(test)]
mod tests {
    use super::SystemContrast;

    #[test]
    fn names_the_contrast_levels_as_android_sends_them() {
        let names = [
            SystemContrast::Standard,
            SystemContrast::Medium,
            SystemContrast::High,
        ]
        .map(|level| serde_json::to_value(level).unwrap());

        assert_eq!(
            names,
            [
                serde_json::json!("standard"),
                serde_json::json!("medium"),
                serde_json::json!("high")
            ]
        );
    }
}
