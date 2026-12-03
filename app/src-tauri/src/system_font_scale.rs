use serde::Serialize;
use specta::Type;

use crate::android_setting::AndroidSetting;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(transparent)]
pub(crate) struct TextZoomPercent(u16);

pub(crate) enum SystemFontScale {}

impl AndroidSetting for SystemFontScale {
    type Value = TextZoomPercent;
    const PLUGIN_NAME: &'static str = "system-font-scale";
    const ANDROID_PLUGIN_CLASS: &'static str = "SystemFontScalePlugin";
    const NAME: &'static str = "font size";
}

#[cfg(test)]
mod tests {
    use super::TextZoomPercent;

    #[test]
    fn sends_the_text_zoom_as_a_whole_percentage() {
        let sent = serde_json::to_value(TextZoomPercent(130)).unwrap();

        assert_eq!(sent, serde_json::json!(130));
    }
}
