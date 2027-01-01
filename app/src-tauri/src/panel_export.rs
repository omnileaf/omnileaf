#[cfg(target_os = "android")]
mod android;
#[cfg(desktop)]
mod desktop;
#[cfg(any(target_os = "ios", test))]
mod handed_picture;
#[cfg(target_os = "ios")]
mod ios;
#[cfg(desktop)]
#[cfg(test)]
mod ipc_tests;

#[cfg(any(desktop, target_os = "ios"))]
use std::{fs, path::Path};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use omnileaf_engine::{
    CropTurn, Library, PLAIN_PANEL_FILE_NAME, PagePanelCropError, PagePanelCropRequest, PagePath,
    PanelCrop, PanelCropError, PanelCropSize, PanelPng, PanelRect, ResourceRouter, SavedPanel,
    describe_error,
};
use omnileaf_panel_export::{PanelPreviews, Preview, SeenBook};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager, Runtime, State, Window, ipc::Channel};

use crate::ipc_error::IpcError;

#[cfg(target_os = "android")]
use android as destination;
#[cfg(target_os = "android")]
pub(crate) use android::plugin;
#[cfg(desktop)]
use desktop as destination;
#[cfg(target_os = "ios")]
use ios as destination;

/// As long as the app stays unlocked while one of its own system screens is open.
const PREVIEW_LIFETIME: Duration = Duration::from_mins(5);
const SHARE_LIFETIME: Duration = Duration::from_mins(5);
/// How long after a share ends its book is still watched, since a share's time starts only once its file is written.
const WATCHED_AFTER: Duration = Duration::from_mins(1);
/// How long a shared book is watched at most, without a limit on iOS, where a share lasts for as long as its sheet is open.
const SHARE_WATCHED_FOR: Option<Duration> = if cfg!(target_os = "ios") {
    None
} else {
    Some(SHARE_LIFETIME.saturating_add(WATCHED_AFTER))
};
const CLEANUP_INTERVAL: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanelPreviewRequest {
    path: PagePath,
    generation: u32,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    page_width: u32,
    page_height: u32,
    turn: PanelTurn,
}

/// How far clockwise the reader had turned the page when its crop was opened.
#[derive(Clone, Copy, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PanelTurn {
    Upright,
    Quarter,
    Half,
    ThreeQuarters,
}

impl From<PanelTurn> for CropTurn {
    fn from(turn: PanelTurn) -> Self {
        match turn {
            PanelTurn::Upright => Self::Upright,
            PanelTurn::Quarter => Self::Quarter,
            PanelTurn::Half => Self::Half,
            PanelTurn::ThreeQuarters => Self::ThreeQuarters,
        }
    }
}

impl From<PanelPreviewRequest> for PagePanelCropRequest {
    fn from(request: PanelPreviewRequest) -> Self {
        Self {
            path: request.path,
            generation: request.generation,
            crop: PanelCrop {
                rect: PanelRect {
                    x: request.x,
                    y: request.y,
                    width: request.width,
                    height: request.height,
                },
                page_size: PanelCropSize {
                    width: request.page_width,
                    height: request.page_height,
                },
                turn: request.turn.into(),
            },
        }
    }
}

#[derive(Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PanelPreview {
    /// The picture to look at, which is smaller than the one that is handed over when that is large.
    #[serde(rename_all = "camelCase")]
    Ready { token: String, png_base64: String },
    /// The page takes more memory than the app gives one picture, whichever part of it is chosen.
    TooLarge,
    /// The picture of the chosen area takes more memory than that, which one of a smaller area may not.
    AreaTooLarge,
    /// The page is stored in a way whose shown pixels cannot be cropped.
    Unsupported,
    /// The page was hidden, turned into another book's or closed meanwhile.
    Expired,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PanelExportOutcome {
    Cancelled,
    Expired,
    Failed,
    /// The chosen place does not say whether the name belongs to a file that is already there.
    #[cfg_attr(
        not(target_os = "android"),
        expect(
            dead_code,
            reason = "only an Android documents provider can leave this open"
        )
    )]
    PlaceRefused,
    /// The file the reader agreed to replace was emptied, and the picture is not in it.
    #[cfg_attr(
        not(target_os = "android"),
        expect(
            dead_code,
            reason = "only Android empties a file before the new picture is whole"
        )
    )]
    OldFileGone,
    /// The save or share before it has not ended.
    Busy,
    /// Too many shared crops can still be read by the apps they went to.
    #[cfg_attr(
        not(any(target_os = "android", all(desktop, test))),
        expect(
            dead_code,
            reason = "only Android leaves a shared crop open once its sheet is gone"
        )
    )]
    TooManyShares,
    Saved,
    Shared,
    Unavailable,
}

#[derive(Clone, Copy, Serialize, Type)]
pub(crate) struct PanelExportCapabilities {
    save: bool,
    share: bool,
}

const CAPABILITIES: PanelExportCapabilities = PanelExportCapabilities {
    save: true,
    share: cfg!(any(mobile, all(desktop, test))),
};

/// Keeps one crop and one delivery under way at a time.
#[derive(Default)]
pub(crate) struct PanelExports {
    rendering: tokio::sync::Mutex<()>,
    delivery: tokio::sync::Mutex<()>,
}

pub(crate) fn manage(app: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let previews = Arc::new(PanelPreviews::default());
    #[cfg(target_os = "android")]
    omnileaf_panel_export::android::serve(Arc::clone(&previews));
    app.manage(previews).manage(PanelExports::default())
}

pub(crate) fn expire_previews(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut cleanup = tokio::time::interval(CLEANUP_INTERVAL);
        loop {
            cleanup.tick().await;
            app.state::<Arc<PanelPreviews>>()
                .drop_expired(Instant::now());
        }
    });
}

#[tauri::command]
#[specta::specta]
pub(crate) fn panel_export_capabilities() -> PanelExportCapabilities {
    CAPABILITIES
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn preview_panel_export<R: Runtime>(
    app: AppHandle<R>,
    request: PanelPreviewRequest,
) -> Result<PanelPreview, IpcError> {
    let exports = app.state::<PanelExports>();
    let _render = exports.rendering.lock().await;
    let (Some(library), Some(router)) = (
        app.try_state::<Library>(),
        app.try_state::<ResourceRouter>(),
    ) else {
        return Ok(PanelPreview::Expired);
    };
    let previews = app.state::<Arc<PanelPreviews>>();
    let source: PagePanelCropRequest = request.into();
    let book = source.path.book_id();
    let veil = library.veil(book).await?;
    let Some(rendering) = previews.begin(source, veil) else {
        return Ok(PanelPreview::Expired);
    };
    #[cfg(all(desktop, test))]
    ipc_tests::a_crop_started(&app).await;
    if library.screenshot_mode() {
        return Ok(PanelPreview::Expired);
    }
    watch_veils(&app, &library);
    let seen = SeenBook { book, veil };
    if seen.followed(library.veil(book).await?).is_none() {
        return Ok(PanelPreview::Expired);
    }
    let PanelPng {
        whole: png,
        smaller,
    } = match router.crop_panel(&library, source).await {
        Ok(Some(panel)) => panel,
        Ok(None) => return Ok(PanelPreview::Expired),
        Err(error) => {
            return refusal(&error, source.crop).ok_or_else(|| IpcError::internal(&error));
        }
    };
    let token = random_name().map_err(|error| IpcError::internal(&error))?;
    let png_base64 = STANDARD.encode(smaller.as_ref().unwrap_or(&png));
    drop(smaller);
    let approved = rendering.approve(Preview {
        token: token.clone(),
        source,
        png,
        expires: Instant::now() + PREVIEW_LIFETIME,
    });
    if !approved || valid(&app, &token).await?.is_none() {
        return Ok(PanelPreview::Expired);
    }
    Ok(PanelPreview::Ready { token, png_base64 })
}

/// What to tell the reader of a page or area that cannot be cropped, or None for a failure of the app's own.
fn refusal(error: &PagePanelCropError, crop: PanelCrop) -> Option<PanelPreview> {
    match error {
        PagePanelCropError::Crop(PanelCropError::Unsupported) => Some(PanelPreview::Unsupported),
        PagePanelCropError::Crop(PanelCropError::PictureTooLarge) if !crop.is_whole_page() => {
            Some(PanelPreview::AreaTooLarge)
        }
        PagePanelCropError::Crop(error) if error.is_too_large() => Some(PanelPreview::TooLarge),
        _ => None,
    }
}

fn random_name() -> Result<String, getrandom::Error> {
    let mut random = [0; 16];
    getrandom::fill(&mut random)?;
    Ok(format!("{:032x}", u128::from_ne_bytes(random)))
}

fn size_of(preview: &Preview) -> u64 {
    u64::try_from(preview.png.len()).unwrap_or(u64::MAX)
}

/// The file by the name its folder lists it with, whose letter case and accents can differ from the ones asked for.
#[cfg(any(desktop, target_os = "ios"))]
fn saved_as(target: &Path, preview: &Preview) -> Option<SavedPanel> {
    let place = fs::canonicalize(target).unwrap_or_else(|_| target.to_owned());
    let name = place.file_name()?.to_string_lossy().into_owned();
    Some(SavedPanel {
        place: place.to_string_lossy().into_owned(),
        name,
        size_bytes: size_of(preview),
    })
}

/// Takes back the preview and every share once a write veils one of their books further than it was.
fn watch_veils(app: &AppHandle<impl Runtime>, library: &Library) {
    let (previews, app) = (Arc::clone(&app.state::<Arc<PanelPreviews>>()), app.clone());
    library.watch_veils(move |veil_of| previews.follow_veils(veil_of, || end_shares(&app)));
}

/// The approved preview while its page is still open, unchanged and allowed to be shown.
async fn valid(
    app: &AppHandle<impl Runtime>,
    token: &str,
) -> Result<Option<Arc<Preview>>, IpcError> {
    let previews = app.state::<Arc<PanelPreviews>>();
    let Some(preview) = previews.live(token) else {
        return Ok(None);
    };
    let (Some(library), Some(router)) = (
        app.try_state::<Library>(),
        app.try_state::<ResourceRouter>(),
    ) else {
        return Ok(None);
    };
    let is_current = router
        .panel_crop_is_current(&library, preview.source)
        .await
        .map_err(|error| IpcError::internal(&error))?;
    if !is_current || library.screenshot_mode() {
        previews.finish(token);
        return Ok(None);
    }
    Ok(previews.live(token))
}

/// What to call the picture where other apps and people see it; a name that cannot be read says nothing.
async fn file_name(app: &AppHandle<impl Runtime>, preview: &Preview) -> String {
    let named = match app.try_state::<Library>() {
        Some(library) => library.panel_file_name(preview.source.path).await,
        None => return PLAIN_PANEL_FILE_NAME.to_owned(),
    };
    named.unwrap_or_else(|error| {
        tracing::warn!(error = %describe_error(&error), "name a panel");
        PLAIN_PANEL_FILE_NAME.to_owned()
    })
}

#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands command arguments over by value"
)]
pub(crate) fn discard_panel_export(previews: State<'_, Arc<PanelPreviews>>, token: String) {
    previews.finish(&token);
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn save_panel_export<R: Runtime>(
    window: Window<R>,
    token: String,
    on_writing: Channel<()>,
) -> Result<PanelExportOutcome, IpcError> {
    let app = window.app_handle();
    let exports = app.state::<PanelExports>();
    let Ok(_delivery) = exports.delivery.try_lock() else {
        return Ok(PanelExportOutcome::Busy);
    };
    let Some(shown) = valid(app, &token).await? else {
        return Ok(PanelExportOutcome::Expired);
    };
    let name = file_name(app, &shown).await;
    drop(shown);
    let target = match destination::pick(&window, &name).await {
        Ok(target) => target,
        Err(outcome) => return Ok(outcome),
    };
    match valid(app, &token).await {
        Ok(Some(preview)) => {
            if destination::loses_the_old_file_first(app)
                && let Err(error) = on_writing.send(())
            {
                tracing::warn!(%error, "tell the interface a panel is being written");
            }
            Ok(match destination::save(app, target, preview).await {
                Ok(saved) => {
                    if let Some(panel) = saved {
                        note_saved(app, panel).await;
                    }
                    PanelExportOutcome::Saved
                }
                Err(outcome) => outcome,
            })
        }
        refused => {
            destination::discard(app, target).await;
            refused.map(|_| PanelExportOutcome::Expired)
        }
    }
}

/// The picture is saved whether or not this can be written, so a failure only leaves a scan to judge it as any other image.
async fn note_saved(app: &AppHandle<impl Runtime>, panel: SavedPanel) {
    let Some(library) = app.try_state::<Library>() else {
        return;
    };
    if let Err(error) = library.note_saved_panel(panel).await {
        tracing::warn!(error = %describe_error(&error), "remember a saved panel");
    }
}

#[tauri::command]
#[specta::specta]
pub(crate) async fn share_panel_export<R: Runtime>(
    app: AppHandle<R>,
    token: String,
) -> Result<PanelExportOutcome, IpcError> {
    if !CAPABILITIES.share {
        return Ok(PanelExportOutcome::Unavailable);
    }
    let exports = app.state::<PanelExports>();
    let Ok(_delivery) = exports.delivery.try_lock() else {
        return Ok(PanelExportOutcome::Busy);
    };
    let Some(preview) = valid(&app, &token).await? else {
        return Ok(PanelExportOutcome::Expired);
    };
    let name = file_name(&app, &preview).await;
    let previews = app.state::<Arc<PanelPreviews>>();
    let ends = SHARE_WATCHED_FOR.map(|time| Instant::now() + time);
    let Some(seen) = previews.share(&token, ends) else {
        return Ok(PanelExportOutcome::Expired);
    };
    let kept = serde_json::to_string(&seen).map_err(|error| IpcError::internal(&error))?;
    let outcome = destination::share(&app, preview, &name, &kept).await;
    if outcome != PanelExportOutcome::Shared {
        previews.forget_share(&token);
    }
    Ok(outcome)
}

/// Ends every share still open once something in the app hides what was shared.
pub(crate) fn end_shares(app: &AppHandle<impl Runtime>) {
    destination::end_shares(app);
}

/// A share that outlived the process that made it, which other apps may still be reading.
pub(crate) struct LeftOverShare {
    /// What [`share_panel_export`] had kept of its book.
    kept: Option<String>,
    left: Duration,
}

/// Goes on watching the books of the shares an earlier process of the app made.
pub(crate) fn watch_left_over_shares(app: AppHandle<impl Runtime>) {
    if CAPABILITIES.share {
        tauri::async_runtime::spawn(async move { watch_or_end_left_over_shares(&app).await });
    }
}

async fn watch_or_end_left_over_shares(app: &AppHandle<impl Runtime>) {
    if !are_left_over_shares_watched(app).await {
        app.state::<Arc<PanelPreviews>>().hide();
        end_shares(app);
    }
}

/// Answers false when a book was veiled further since its panel was shared, or when that cannot be told.
async fn are_left_over_shares_watched(app: &AppHandle<impl Runtime>) -> bool {
    let (Some(library), Some(shares)) = (
        app.try_state::<Library>(),
        destination::left_over_shares(app).await,
    ) else {
        return false;
    };
    let previews = app.state::<Arc<PanelPreviews>>();
    let mut watched = Vec::new();
    for share in shares {
        let kept = share.kept.as_deref().map(serde_json::from_str::<SeenBook>);
        let Some(Ok(noted)) = kept else {
            return false;
        };
        let Some(seen) = seen_no_further(&library, noted).await else {
            return false;
        };
        previews.watch_left_over(seen, Instant::now() + share.left + WATCHED_AFTER);
        watched.push(seen);
    }
    if watched.is_empty() {
        return true;
    }
    watch_veils(app, &library);
    for seen in watched {
        if seen_no_further(&library, seen).await.is_none() {
            return false;
        }
    }
    true
}

/// The book as it is veiled now, or None when that is further than it was `seen`.
async fn seen_no_further(library: &Library, seen: SeenBook) -> Option<SeenBook> {
    seen.followed(library.veil(seen.book).await.ok()?)
}
