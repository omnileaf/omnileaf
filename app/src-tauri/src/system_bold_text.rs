use crate::android_setting::AndroidSetting;

pub(crate) enum SystemBoldText {}

impl AndroidSetting for SystemBoldText {
    type Value = bool;
    const PLUGIN_NAME: &'static str = "system-bold-text";
    const ANDROID_PLUGIN_CLASS: &'static str = "SystemBoldTextPlugin";
    const NAME: &'static str = "Bold text";
}
