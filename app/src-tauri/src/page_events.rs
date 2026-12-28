use std::sync::Arc;

use serde::Serialize;
use tauri::AppHandle;
use tauri_specta::Event;
use tokio::sync::Mutex;

/// Tells the page one thing at a time, the next once Android's main thread has taken the last, since wry's queue to that thread holds eight and the app stops for good when the thread itself must add to a full one.
#[derive(Clone)]
pub(crate) struct PageEvents {
    app: AppHandle,
    turn: Arc<Mutex<()>>,
}

impl PageEvents {
    pub(crate) fn to(app: AppHandle) -> Self {
        Self {
            app,
            turn: Arc::default(),
        }
    }

    pub(crate) async fn tell(&self, event: impl Event + Serialize + Clone) -> tauri::Result<()> {
        let _turn = self.turn.lock().await;
        event.emit(&self.app)?;
        #[cfg(target_os = "android")]
        taken_by_the_main_thread(&self.app).await;
        Ok(())
    }
}

/// Queues an empty step behind the event and waits for it to run, which a page that has gone drops at once.
#[cfg(target_os = "android")]
async fn taken_by_the_main_thread(app: &AppHandle) {
    use tauri::Manager;

    let Some(page) = app.get_webview_window(crate::main_window::MAIN_WINDOW) else {
        return;
    };
    let (taken, waiting) = tokio::sync::oneshot::channel::<()>();
    let queued = page.with_webview(move |webview| {
        webview.jni_handle().exec(move |_, _, _| drop(taken));
    });
    if queued.is_ok() {
        drop(waiting.await);
    }
}
