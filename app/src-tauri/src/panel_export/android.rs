use std::{future::pending, sync::Arc, time::Duration};

use omnileaf_engine::SavedPanel;
use omnileaf_panel_export::{PanelPreviews, Preview};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use tauri::{
    AppHandle, Manager, Runtime, Window,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

use super::{LeftOverShare, PanelExportOutcome, note_saved, size_of};
use crate::system_pickers::PICKERS;

struct PanelExportPlugin<R: Runtime>(PluginHandle<R>);

pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("panel-export")
        .setup(|app, api| {
            app.manage(PanelExportPlugin(
                api.register_android_plugin("app.omnileaf", "PanelExportPlugin")?,
            ));
            Ok(())
        })
        .build()
}

/// The Android side holds the document the reader made or chose in the Save picker.
pub(super) struct PickedDocument;

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Ending {
    Picked,
    Cancelled,
    Expired,
    Saved,
    Shared,
    TooManyShares,
    PlaceRefused,
    OldFileGone,
    Failed,
}

impl From<Ending> for PanelExportOutcome {
    fn from(ending: Ending) -> Self {
        match ending {
            Ending::Cancelled => Self::Cancelled,
            Ending::Expired => Self::Expired,
            Ending::Saved => Self::Saved,
            Ending::Shared => Self::Shared,
            Ending::TooManyShares => Self::TooManyShares,
            Ending::PlaceRefused => Self::PlaceRefused,
            Ending::OldFileGone => Self::OldFileGone,
            Ending::Picked | Ending::Failed => Self::Failed,
        }
    }
}

#[derive(Deserialize)]
struct Answer {
    status: Ending,
}

#[derive(Deserialize)]
struct SaveAnswer {
    status: Ending,
    place: Option<String>,
    /// Missing where the provider did not name its document in time.
    name: Option<String>,
}

#[derive(Deserialize)]
struct NameAnswer {
    name: Option<String>,
}

#[derive(Serialize)]
struct SavedPlace<'place> {
    place: &'place str,
}

#[derive(Serialize)]
struct Proposed<'name> {
    name: &'name str,
}

/// Hands over only the token: Android asks for the bytes itself, and again whether they may leave, just before they do.
#[derive(Serialize)]
struct Approved<'token> {
    token: &'token str,
}

#[derive(Serialize)]
struct ApprovedShare<'share> {
    token: &'share str,
    name: &'share str,
    book: &'share str,
}

#[derive(Deserialize)]
struct LeftOver {
    shares: Vec<LeftOverAnswer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LeftOverAnswer {
    book: Option<String>,
    left_ms: u64,
}

pub(super) async fn pick(
    window: &Window<impl Runtime>,
    name: &str,
) -> Result<PickedDocument, PanelExportOutcome> {
    let asking = ask(window.app_handle(), "pickPanelDocument", Proposed { name });
    match PICKERS.ask(asking, pending()).await {
        Ending::Picked => Ok(PickedDocument),
        other => Err(other.into()),
    }
}

pub(super) async fn save(
    app: &AppHandle<impl Runtime>,
    _document: PickedDocument,
    preview: Arc<Preview>,
) -> Result<Option<SavedPanel>, PanelExportOutcome> {
    let token = &preview.token;
    let answer: Option<SaveAnswer> = asked(app, "savePanel", Approved { token }).await;
    let Some(SaveAnswer {
        status: Ending::Saved,
        place,
        name,
    }) = answer
    else {
        return Err(answer.map_or(Ending::Failed, |answer| answer.status).into());
    };
    app.state::<Arc<PanelPreviews>>().finish(token);
    let size_bytes = size_of(&preview);
    Ok(match (place, name) {
        (Some(place), Some(name)) => Some(SavedPanel {
            place,
            name,
            size_bytes,
        }),
        (Some(place), None) => {
            note_once_named(app, place, size_bytes);
            None
        }
        (None, _) => None,
    })
}

/// Leaves the save to be answered while a slow provider is asked for the name once more.
fn note_once_named(app: &AppHandle<impl Runtime>, place: String, size_bytes: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let saved = SavedPlace { place: &place };
        let answer: Option<NameAnswer> = asked(&app, "nameSavedPanel", saved).await;
        if let Some(name) = answer.and_then(|answer| answer.name) {
            let panel = SavedPanel {
                place,
                name,
                size_bytes,
            };
            note_saved(&app, panel).await;
        }
    });
}

/// A chosen file is emptied before the new picture is whole, so taking a save back then could cost it.
pub(super) fn loses_the_old_file_first(_app: &AppHandle<impl Runtime>) -> bool {
    true
}

pub(super) async fn discard(app: &AppHandle<impl Runtime>, _document: PickedDocument) {
    ask(app, "discardPanelDocument", ()).await;
}

pub(super) async fn share(
    app: &AppHandle<impl Runtime>,
    preview: Arc<Preview>,
    name: &str,
    book: &str,
) -> PanelExportOutcome {
    let token = &preview.token;
    let ending = ask(app, "sharePanel", ApprovedShare { token, name, book }).await;
    if ending == Ending::Shared {
        app.state::<Arc<PanelPreviews>>().finish(token);
    }
    ending.into()
}

/// None when Android cannot say which shares are still open.
pub(super) async fn left_over_shares<R: Runtime>(app: &AppHandle<R>) -> Option<Vec<LeftOverShare>> {
    let left_over = app
        .state::<PanelExportPlugin<R>>()
        .0
        .run_mobile_plugin_async::<LeftOver>("leftOverPanelShares", ())
        .await
        .ok()?;
    let shares = left_over.shares.into_iter().map(|share| LeftOverShare {
        kept: share.book,
        left: Duration::from_millis(share.left_ms),
    });
    Some(shares.collect())
}

pub(super) fn end_shares(app: &AppHandle<impl Runtime>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if ask(&app, "endPanelShares", ()).await == Ending::Failed {
            tracing::warn!(
                "end the shared panels, whose links now work until their five minutes are up"
            );
        }
    });
}

async fn ask(app: &AppHandle<impl Runtime>, command: &str, payload: impl Serialize) -> Ending {
    asked(app, command, payload)
        .await
        .map_or(Ending::Failed, |answer: Answer| answer.status)
}

async fn asked<A: DeserializeOwned, R: Runtime>(
    app: &AppHandle<R>,
    command: &str,
    payload: impl Serialize,
) -> Option<A> {
    app.state::<PanelExportPlugin<R>>()
        .0
        .run_mobile_plugin_async(command, payload)
        .await
        .ok()
}
