use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;

#[derive(Clone, Copy, Deserialize, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum TouchFeedback {
    ToggleOn,
    ToggleOff,
    Selection,
    Confirm,
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn play_touch_feedback(app: AppHandle, feedback: TouchFeedback) {
    play(&app, feedback).await;
}

#[cfg(target_os = "android")]
use android::play;

#[cfg(target_os = "ios")]
#[expect(deprecated, reason = "the view-bound initializer requires iOS 17.5")]
fn play(app: &AppHandle, feedback: TouchFeedback) -> impl Future<Output = ()> {
    use objc2::MainThreadMarker;
    use objc2_ui_kit::{
        UIDevice, UIImpactFeedbackGenerator, UIImpactFeedbackStyle, UISelectionFeedbackGenerator,
        UIUserInterfaceIdiom,
    };

    let scheduled = app.run_on_main_thread(move || {
        let Some(main) = MainThreadMarker::new() else {
            tracing::warn!("touch feedback did not reach the iOS main thread");
            return;
        };
        if UIDevice::currentDevice(main).userInterfaceIdiom() != UIUserInterfaceIdiom::Phone {
            return;
        }
        match feedback {
            TouchFeedback::ToggleOn | TouchFeedback::ToggleOff | TouchFeedback::Selection => {
                UISelectionFeedbackGenerator::new(main).selectionChanged();
            }
            TouchFeedback::Confirm => {
                UIImpactFeedbackGenerator::initWithStyle(
                    main.alloc(),
                    UIImpactFeedbackStyle::Light,
                )
                .impactOccurred();
            }
        }
    });
    if scheduled.is_err() {
        tracing::warn!("could not play iOS touch feedback");
    }
    std::future::ready(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn play(_app: &AppHandle, _feedback: TouchFeedback) -> impl Future<Output = ()> {
    std::future::ready(())
}

#[cfg(target_os = "android")]
pub(crate) mod android {
    use serde::Serialize;
    use tauri::{
        AppHandle, Manager, Wry,
        plugin::{Builder, PluginHandle, TauriPlugin},
    };

    use super::TouchFeedback;

    struct TouchFeedbackBridge(PluginHandle<Wry>);

    #[derive(Serialize)]
    struct Request {
        feedback: TouchFeedback,
    }

    pub(crate) fn plugin() -> TauriPlugin<Wry> {
        Builder::new("touch-feedback")
            .setup(|app, api| {
                let handle = api.register_android_plugin("app.omnileaf", "TouchFeedbackPlugin")?;
                app.manage(TouchFeedbackBridge(handle));
                Ok(())
            })
            .build()
    }

    pub(super) async fn play(app: &AppHandle, feedback: TouchFeedback) {
        let Some(bridge) = app.try_state::<TouchFeedbackBridge>() else {
            return;
        };
        let played = bridge
            .0
            .run_mobile_plugin_async::<()>("play", Request { feedback })
            .await;
        if played.is_err() {
            tracing::warn!("could not play Android touch feedback");
        }
    }
}
