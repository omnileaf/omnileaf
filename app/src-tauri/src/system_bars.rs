#[cfg(any(target_os = "ios", test))]
use omnileaf_system_bars::InterfaceStyle;
use serde::{Deserialize, Serialize};
use specta::Type;

#[cfg(target_os = "android")]
pub(crate) use android::{match_theme, plugin, remembered_preference};
#[cfg(target_os = "ios")]
pub(crate) use ios::match_theme;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, Type)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Theme {
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ThemePreference {
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum AndroidColours {
    Omnileaf,
    WallpaperFallback,
    Wallpaper { rgb: u32 },
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum AndroidPage {
    Shell,
    Reader { status_theme: Option<Theme> },
}

#[derive(Clone, Copy, Debug, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AndroidAppearance {
    theme: Theme,
    preference: ThemePreference,
    colours: AndroidColours,
    page: AndroidPage,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
struct AndroidShellAppearance {
    theme: Theme,
    colours: AndroidColours,
    page: AndroidPage,
}

impl From<AndroidAppearance> for SystemBarsAppearance {
    fn from(appearance: AndroidAppearance) -> Self {
        let (theme, status_theme) = match appearance.page {
            AndroidPage::Shell => (appearance.theme, None),
            AndroidPage::Reader { status_theme } => (Theme::Dark, status_theme),
        };
        Self {
            theme,
            preference: appearance.preference,
            status_theme,
            android_shell: Some(AndroidShellAppearance {
                theme: appearance.theme,
                colours: appearance.colours,
                page: appearance.page,
            }),
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) struct SystemBarsAppearance {
    #[cfg_attr(
        not(any(target_os = "android", test)),
        expect(dead_code, reason = "only Android uses the reader's window theme")
    )]
    pub(crate) theme: Theme,
    #[cfg_attr(
        not(any(target_os = "android", target_os = "ios", windows, test)),
        expect(
            dead_code,
            reason = "only Android, iOS, and Windows restyle native surfaces"
        )
    )]
    pub(crate) preference: ThemePreference,
    #[cfg_attr(
        not(any(target_os = "android", test)),
        expect(
            dead_code,
            reason = "only Android overrides its status icons for the reader"
        )
    )]
    pub(crate) status_theme: Option<Theme>,
    #[cfg_attr(
        not(any(target_os = "android", test)),
        expect(dead_code, reason = "only Android repaints its shell surfaces")
    )]
    android_shell: Option<AndroidShellAppearance>,
}

impl SystemBarsAppearance {
    pub(crate) fn legacy(
        theme: Theme,
        preference: ThemePreference,
        status_theme: Option<Theme>,
    ) -> Self {
        Self {
            theme,
            preference,
            status_theme,
            android_shell: None,
        }
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restyles its system bar icons")
)]
struct BarIcons {
    are_dark: bool,
    status_are_dark: bool,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android restyles its system bar icons")
)]
impl BarIcons {
    fn for_theme(theme: Theme, status_theme: Option<Theme>) -> Self {
        Self {
            are_dark: theme == Theme::Light,
            status_are_dark: status_theme.unwrap_or(theme) == Theme::Light,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(
        dead_code,
        reason = "only Android paints the window behind the interface"
    )
)]
struct PageBackground {
    red: u8,
    green: u8,
    blue: u8,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(
        dead_code,
        reason = "only Android paints the window behind the interface"
    )
)]
impl PageBackground {
    const LIGHT: Self = Self {
        red: 0xf7,
        green: 0xfa,
        blue: 0xf5,
    };
    const DARK: Self = Self {
        red: 0x0b,
        green: 0x0f,
        blue: 0x0c,
    };

    fn for_theme(theme: Theme) -> Self {
        match theme {
            Theme::Light => Self::LIGHT,
            Theme::Dark => Self::DARK,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android starts in a remembered theme")
)]
enum StartingTheme {
    Device,
    Light,
    Dark,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android starts in a remembered theme")
)]
impl StartingTheme {
    /// Remembers only a light or dark choice, so under System an Android cold start and its splash screen keep following the device's dark mode.
    fn for_preference(preference: ThemePreference) -> Self {
        match preference {
            ThemePreference::System => Self::Device,
            ThemePreference::Light => Self::Light,
            ThemePreference::Dark => Self::Dark,
        }
    }

    fn preference(self) -> ThemePreference {
        match self {
            Self::Device => ThemePreference::System,
            Self::Light => ThemePreference::Light,
            Self::Dark => ThemePreference::Dark,
        }
    }
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android starts in a remembered theme")
)]
#[derive(Debug, Deserialize)]
struct RememberedTheme {
    theme: Option<StartingTheme>,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(dead_code, reason = "only Android starts in a remembered theme")
)]
impl RememberedTheme {
    fn preference(&self) -> Option<ThemePreference> {
        self.theme.map(StartingTheme::preference)
    }
}

#[cfg(not(target_os = "android"))]
#[expect(
    clippy::unused_async,
    reason = "only Android waits for the theme it remembered"
)]
pub(crate) async fn remembered_preference(
    _app: &tauri::AppHandle,
) -> Result<Option<ThemePreference>, crate::ipc_error::IpcError> {
    Ok(None)
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(
        dead_code,
        reason = "only Android paints the window behind the interface"
    )
)]
struct WindowBackground {
    shown: PageBackground,
    remembered: StartingTheme,
    shell: Option<AndroidShellAppearance>,
}

#[cfg_attr(
    not(any(target_os = "android", test)),
    expect(
        dead_code,
        reason = "only Android paints the window behind the interface"
    )
)]
impl WindowBackground {
    fn for_appearance(
        preference: ThemePreference,
        theme: Theme,
        shell: Option<AndroidShellAppearance>,
    ) -> Self {
        Self {
            shown: PageBackground::for_theme(theme),
            remembered: StartingTheme::for_preference(preference),
            shell,
        }
    }
}

/// A fixed iOS interface style would stop the page following later changes to the system's appearance, so System stays unspecified.
#[cfg(any(target_os = "ios", test))]
fn interface_style(preference: ThemePreference) -> InterfaceStyle {
    match preference {
        ThemePreference::System => InterfaceStyle::Unspecified,
        ThemePreference::Light => InterfaceStyle::Light,
        ThemePreference::Dark => InterfaceStyle::Dark,
    }
}

#[cfg(any(windows, test))]
fn window_theme(preference: ThemePreference) -> Option<tauri::Theme> {
    match preference {
        ThemePreference::System => None,
        ThemePreference::Light => Some(tauri::Theme::Light),
        ThemePreference::Dark => Some(tauri::Theme::Dark),
    }
}

#[cfg(windows)]
#[expect(
    clippy::unused_async,
    reason = "only Android and iOS wait for the app to restyle the bars"
)]
pub(crate) async fn match_theme(
    app: &tauri::AppHandle,
    appearance: SystemBarsAppearance,
) -> Result<(), crate::ipc_error::IpcError> {
    use tauri::Manager;

    for window in app.webview_windows().values() {
        window
            .set_theme(window_theme(appearance.preference))
            .map_err(|error| crate::ipc_error::IpcError::internal(&error))?;
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios", windows)))]
#[expect(
    clippy::unused_async,
    reason = "only Android and iOS wait for the app to restyle the bars"
)]
pub(crate) async fn match_theme(
    _app: &tauri::AppHandle,
    _appearance: SystemBarsAppearance,
) -> Result<(), crate::ipc_error::IpcError> {
    Ok(())
}

#[cfg(target_os = "android")]
mod android {
    use tauri::{
        AppHandle, Manager, Wry,
        plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
    };

    use super::{
        BarIcons, RememberedTheme, SystemBarsAppearance, ThemePreference, WindowBackground,
    };
    use crate::ipc_error::IpcError;

    const PLUGIN_NAME: &str = "system-bars";
    const REMEMBERED_THEME: &str = "rememberedTheme";
    const ANDROID_PACKAGE: &str = "app.omnileaf";
    const ANDROID_PLUGIN_CLASS: &str = "SystemBarsPlugin";
    const SHOW_ICONS: &str = "showIcons";
    const SHOW_BACKGROUND: &str = "showBackground";

    struct SystemBars(PluginHandle<Wry>);

    #[derive(Debug, thiserror::Error)]
    enum SystemBarsError {
        #[error("the system bars plugin is not registered")]
        NotRegistered,
        #[error("restyle the system bars and the window behind the interface")]
        Restyle(#[from] PluginInvokeError),
    }

    pub(crate) async fn remembered_preference(
        app: &AppHandle,
    ) -> Result<Option<ThemePreference>, IpcError> {
        let bars = app
            .try_state::<SystemBars>()
            .ok_or_else(|| IpcError::internal(&SystemBarsError::NotRegistered))?;
        bars.0
            .run_mobile_plugin_async::<RememberedTheme>(REMEMBERED_THEME, ())
            .await
            .map(|remembered| remembered.preference())
            .map_err(|error| IpcError::internal(&SystemBarsError::from(error)))
    }

    pub(crate) fn plugin() -> TauriPlugin<Wry> {
        Builder::new(PLUGIN_NAME)
            .setup(|app, api| {
                let handle = api.register_android_plugin(ANDROID_PACKAGE, ANDROID_PLUGIN_CLASS)?;
                app.manage(SystemBars(handle));
                Ok(())
            })
            .build()
    }

    pub(crate) async fn match_theme(
        app: &AppHandle,
        appearance: SystemBarsAppearance,
    ) -> Result<(), IpcError> {
        restyle(app, appearance)
            .await
            .map_err(|error| IpcError::internal(&error))
    }

    async fn restyle(
        app: &AppHandle,
        appearance: SystemBarsAppearance,
    ) -> Result<(), SystemBarsError> {
        let SystemBarsAppearance {
            theme,
            preference,
            status_theme,
            android_shell,
        } = appearance;
        let bars = app
            .try_state::<SystemBars>()
            .ok_or(SystemBarsError::NotRegistered)?;
        bars.0
            .run_mobile_plugin_async::<()>(SHOW_ICONS, BarIcons::for_theme(theme, status_theme))
            .await?;
        bars.0
            .run_mobile_plugin_async::<()>(
                SHOW_BACKGROUND,
                WindowBackground::for_appearance(preference, theme, android_shell),
            )
            .await?;
        Ok(())
    }
}

#[cfg(target_os = "ios")]
mod ios {
    use omnileaf_system_bars::SystemBars;
    use tauri::{AppHandle, Manager, Wry, plugin::mobile::PluginInvokeError};

    use super::{SystemBarsAppearance, ThemePreference, interface_style};
    use crate::ipc_error::IpcError;

    #[derive(Debug, thiserror::Error)]
    enum SystemBarsError {
        #[error("the system bars plugin is not registered")]
        NotRegistered,
        #[error("restyle the window and its status bar")]
        Restyle(#[from] PluginInvokeError),
    }

    pub(crate) async fn match_theme(
        app: &AppHandle,
        appearance: SystemBarsAppearance,
    ) -> Result<(), IpcError> {
        restyle(app, appearance.preference)
            .await
            .map_err(|error| IpcError::internal(&error))
    }

    async fn restyle(app: &AppHandle, preference: ThemePreference) -> Result<(), SystemBarsError> {
        let bars = app
            .try_state::<SystemBars<Wry>>()
            .ok_or(SystemBarsError::NotRegistered)?;
        bars.show_style(interface_style(preference)).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_system_bars::InterfaceStyle;

    use super::{
        AndroidAppearance, AndroidColours, AndroidPage, BarIcons, PageBackground, RememberedTheme,
        StartingTheme, SystemBarsAppearance, Theme, ThemePreference, WindowBackground,
        interface_style, window_theme,
    };

    const THEME_CSS: &str = include_str!("../../src/theme.css");
    const DARK_THEME_RULE: &str = "[data-theme=\"dark\"] {";
    const ANDROID_WINDOW_TOKEN: &str = "--android-palette-window:";
    const ANDROID_COLORS: &str = include_str!("../gen/android/app/src/main/res/values/colors.xml");
    const LEGACY_RECENTS: &str = include_str!("../gen/android/app/src/main/res/values/recents.xml");

    #[test]
    fn reads_the_theme_android_remembered_as_the_page_s_preference() {
        let sent = ["DEVICE", "LIGHT", "DARK"]
            .map(|theme| serde_json::json!({ "theme": theme }))
            .map(|reply| serde_json::from_value::<RememberedTheme>(reply).unwrap());

        let preferences = sent.map(|remembered| remembered.preference());

        assert_eq!(
            preferences,
            [
                Some(ThemePreference::System),
                Some(ThemePreference::Light),
                Some(ThemePreference::Dark)
            ]
        );
    }

    #[test]
    fn reads_no_preference_before_android_remembered_a_theme() {
        let sent = serde_json::json!({ "theme": null });

        let remembered: RememberedTheme = serde_json::from_value(sent).unwrap();

        assert_eq!(remembered.preference(), None);
    }
    fn first_android_window_colour(css: &str) -> String {
        let (_, rest) = css
            .split_once(ANDROID_WINDOW_TOKEN)
            .expect("the theme defines Android's window colour");
        let (value, _) = rest.split_once(';').expect("the token ends");
        value.trim().to_owned()
    }

    fn android_window_colours() -> (String, String) {
        let (light, dark) = THEME_CSS
            .split_once(DARK_THEME_RULE)
            .expect("the theme has a dark side");
        (
            first_android_window_colour(light),
            first_android_window_colour(dark),
        )
    }

    fn android_color(name: &str) -> &'static str {
        let opening = format!("<color name=\"{name}\">");
        let (_, rest) = ANDROID_COLORS
            .split_once(&opening)
            .unwrap_or_else(|| panic!("Android defines the colour {name}"));
        let (value, _) = rest.split_once("</color>").expect("the colour ends");
        value.trim()
    }

    fn css_hex(background: PageBackground) -> String {
        format!(
            "#{:02x}{:02x}{:02x}",
            background.red, background.green, background.blue
        )
    }

    #[test]
    fn legacy_recents_bar_strips_match_each_page_surface() {
        let backgrounds = [
            ("Omnileaf.Light", "@color/page_background_light"),
            ("Omnileaf.Dark", "@color/page_background_dark"),
            ("Wallpaper.Light", "@android:color/system_neutral1_10"),
            ("Wallpaper.Dark", "@android:color/system_neutral1_900"),
        ];

        for (style, colour) in backgrounds {
            let (_, resource) = LEGACY_RECENTS
                .split_once(&format!("name=\"Recents.{style}\""))
                .unwrap();
            let (contents, _) = resource.split_once("</style>").unwrap();
            for attr in ["colorBackground", "statusBarColor", "navigationBarColor"] {
                assert!(
                    contents.contains(&format!("<item name=\"android:{attr}\">{colour}</item>"))
                );
            }
        }
    }

    #[test]
    fn a_light_theme_asks_for_dark_icons() {
        let icons = BarIcons::for_theme(Theme::Light, None);

        assert_eq!(
            icons,
            BarIcons {
                are_dark: true,
                status_are_dark: true
            }
        );
    }

    #[test]
    fn a_dark_theme_asks_for_light_icons() {
        let icons = BarIcons::for_theme(Theme::Dark, None);

        assert_eq!(
            icons,
            BarIcons {
                are_dark: false,
                status_are_dark: false
            }
        );
    }

    #[test]
    fn light_reader_controls_change_only_the_status_icons() {
        let appearance = SystemBarsAppearance::from(AndroidAppearance {
            theme: Theme::Light,
            preference: ThemePreference::Light,
            colours: AndroidColours::Wallpaper { rgb: 0xf9_f9_fe },
            page: AndroidPage::Reader {
                status_theme: Some(Theme::Light),
            },
        });
        let icons = BarIcons::for_theme(appearance.theme, appearance.status_theme);
        let background = WindowBackground::for_appearance(
            appearance.preference,
            appearance.theme,
            appearance.android_shell,
        );

        assert_eq!(background.shown, PageBackground::DARK);
        assert_eq!(background.remembered, StartingTheme::Light);
        assert_eq!(
            serde_json::to_value(background.shell).unwrap(),
            serde_json::json!({
                "theme": "light",
                "colours": { "kind": "wallpaper", "rgb": 0xf9_f9_fe },
                "page": { "kind": "reader", "statusTheme": "light" },
            }),
        );
        assert_eq!(
            serde_json::to_value(icons).unwrap(),
            serde_json::json!({ "areDark": false, "statusAreDark": true })
        );
    }

    #[test]
    fn a_light_theme_paints_the_android_light_window_colour() {
        let (light, _) = android_window_colours();

        let background = PageBackground::for_theme(Theme::Light);

        assert_eq!(css_hex(background), light);
    }

    #[test]
    fn a_dark_theme_paints_the_android_dark_window_colour() {
        let (_, dark) = android_window_colours();

        let background = PageBackground::for_theme(Theme::Dark);

        assert_eq!(css_hex(background), dark);
    }

    #[test]
    fn android_starts_a_light_theme_on_its_light_window_colour() {
        let background = PageBackground::for_theme(Theme::Light);

        let starting_window = android_color("page_background_light");

        assert_eq!(starting_window, css_hex(background));
    }

    #[test]
    fn android_starts_a_dark_theme_on_its_dark_window_colour() {
        let background = PageBackground::for_theme(Theme::Dark);

        let starting_window = android_color("page_background_dark");

        assert_eq!(starting_window, css_hex(background));
    }

    #[test]
    fn a_chosen_light_theme_is_shown_and_remembered_for_the_next_start() {
        let background =
            WindowBackground::for_appearance(ThemePreference::Light, Theme::Light, None);

        assert_eq!(
            background,
            WindowBackground {
                shown: PageBackground::LIGHT,
                remembered: StartingTheme::Light,
                shell: None,
            }
        );
    }

    #[test]
    fn a_chosen_dark_theme_is_shown_and_remembered_for_the_next_start() {
        let background = WindowBackground::for_appearance(ThemePreference::Dark, Theme::Dark, None);

        assert_eq!(
            background,
            WindowBackground {
                shown: PageBackground::DARK,
                remembered: StartingTheme::Dark,
                shell: None,
            }
        );
    }

    #[test]
    fn following_the_system_shows_the_devices_theme_and_leaves_the_next_start_to_the_device() {
        let background =
            WindowBackground::for_appearance(ThemePreference::System, Theme::Dark, None);

        assert_eq!(
            background,
            WindowBackground {
                shown: PageBackground::DARK,
                remembered: StartingTheme::Device,
                shell: None,
            }
        );
    }

    #[test]
    fn ios_keeps_a_chosen_light_theme_whatever_the_systems_appearance() {
        let style = interface_style(ThemePreference::Light);

        assert_eq!(style, InterfaceStyle::Light);
    }

    #[test]
    fn ios_keeps_a_chosen_dark_theme_whatever_the_systems_appearance() {
        let style = interface_style(ThemePreference::Dark);

        assert_eq!(style, InterfaceStyle::Dark);
    }

    #[test]
    fn ios_leaves_the_style_to_the_systems_appearance_while_the_theme_follows_it() {
        let style = interface_style(ThemePreference::System);

        assert_eq!(style, InterfaceStyle::Unspecified);
    }

    #[test]
    fn tints_the_window_as_the_app_theme_asks_and_leaves_system_to_windows() {
        let themes = [
            ThemePreference::System,
            ThemePreference::Light,
            ThemePreference::Dark,
        ]
        .map(window_theme);

        assert_eq!(
            themes,
            [None, Some(tauri::Theme::Light), Some(tauri::Theme::Dark)]
        );
    }
}
