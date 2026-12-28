use omnileaf_engine::{Library, WindowBackdrop};
use tauri::{
    App, Builder, Manager, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
    webview::PageLoadEvent,
};

use crate::window_backdrop;

pub(crate) const MAIN_WINDOW: &str = "main";

type MainWindowBuilder<'a> = WebviewWindowBuilder<'a, Wry, App>;

pub(crate) fn with_undo_lifetime(app: Builder<Wry>) -> Builder<Wry> {
    app.on_page_load(|webview, payload| {
        if webview.label() == MAIN_WINDOW
            && matches!(payload.event(), PageLoadEvent::Started)
            && let Some(library) = webview.try_state::<Library>()
        {
            library.end_undo_session();
        }
        #[cfg(target_os = "linux")]
        crate::omni_protocol::show_to_every_page(webview, payload);
    })
    .on_window_event(|window, event| {
        if window.label() == MAIN_WINDOW
            && matches!(event, WindowEvent::Destroyed)
            && let Some(library) = window.try_state::<Library>()
        {
            library.end_undo_session();
        }
    })
}

pub(crate) fn open(app: &App, backdrop: WindowBackdrop) -> tauri::Result<WindowBackdrop> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .ok_or(tauri::Error::WindowNotFound)?;
    let window = if config.create {
        app.get_webview_window(MAIN_WINDOW)
            .ok_or(tauri::Error::WindowNotFound)?
    } else {
        with_backdrop(WebviewWindowBuilder::from_config(app, config)?, backdrop).build()?
    };
    let drawn = window_backdrop::confirmed(backdrop, drawn_backdrop(&window));
    if drawn != backdrop {
        tracing::warn!(asked = ?backdrop, ?drawn, "draw the window backdrop");
    }
    Ok(drawn)
}

fn with_backdrop(window: MainWindowBuilder<'_>, backdrop: WindowBackdrop) -> MainWindowBuilder<'_> {
    match backdrop {
        WindowBackdrop::Mica => with_mica(window),
        WindowBackdrop::None => window,
    }
}

#[cfg(windows)]
fn with_mica(window: MainWindowBuilder<'_>) -> MainWindowBuilder<'_> {
    use tauri::window::{Effect, EffectsBuilder};

    window
        .transparent(true)
        .effects(EffectsBuilder::new().effect(Effect::Mica).build())
}

#[cfg(not(windows))]
fn with_mica(window: MainWindowBuilder<'_>) -> MainWindowBuilder<'_> {
    window
}

#[cfg(windows)]
fn drawn_backdrop(window: &WebviewWindow) -> WindowBackdrop {
    let draws_mica = window.hwnd().is_ok_and(|handle| {
        omnileaf_windows_probes::draws_main_window_backdrop(handle.0.expose_provenance())
    });
    if draws_mica {
        WindowBackdrop::Mica
    } else {
        WindowBackdrop::None
    }
}

#[cfg(not(windows))]
fn drawn_backdrop(_window: &WebviewWindow) -> WindowBackdrop {
    WindowBackdrop::None
}
