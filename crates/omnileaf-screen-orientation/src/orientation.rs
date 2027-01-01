use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ScreenOrientation {
    FollowDevice,
    /// Upright on phones and turning with the device on tablets, as the rest of the app is laid out.
    PortraitOnPhones,
    Portrait,
    Landscape,
}

#[cfg(test)]
mod tests {
    use super::ScreenOrientation;

    #[test]
    fn reader_and_app_policies_have_distinct_command_values() {
        for (orientation, value) in [
            (ScreenOrientation::FollowDevice, "followDevice"),
            (ScreenOrientation::PortraitOnPhones, "portraitOnPhones"),
            (ScreenOrientation::Portrait, "portrait"),
            (ScreenOrientation::Landscape, "landscape"),
        ] {
            assert_eq!(serde_json::to_value(orientation).unwrap(), value);
        }
    }
}
