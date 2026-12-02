use crate::android_setting::AndroidSetting;

pub(crate) enum SystemReducedMotion {}

impl AndroidSetting for SystemReducedMotion {
    type Value = bool;
    const PLUGIN_NAME: &'static str = "system-reduced-motion";
    const ANDROID_PLUGIN_CLASS: &'static str = "SystemReducedMotionPlugin";
    const NAME: &'static str = "Remove animations";
}
