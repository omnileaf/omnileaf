use std::{
    future::{Ready, ready},
    path::PathBuf,
    sync::Arc,
    time::Instant,
};

use omnileaf_engine::{SavedPanel, describe_error};
use omnileaf_folder_access::{FolderAccess, HandOver, HandOverScreen};
use omnileaf_panel_export::{PanelPreviews, Preview};
use tauri::{AppHandle, Manager, Runtime, Window};

use super::{
    LeftOverShare, PanelExportOutcome, PanelExports, SHARE_LIFETIME,
    handed_picture::{HandedPicture, Standing, answered, sweep},
    saved_as,
};
use crate::{own_places::cache_folder, runtime_config::RuntimeConfig};

const OUTBOX: &str = "panels";

/// iOS asks for the place and copies the picture there in one go, so nothing is picked before [`save`].
pub(super) struct OfferedName(String);

pub(super) fn pick(
    _window: &Window<impl Runtime>,
    name: &str,
) -> Ready<Result<OfferedName, PanelExportOutcome>> {
    ready(Ok(OfferedName(name.to_owned())))
}

/// A save that iOS has answered for stands, whatever took the preview back meanwhile.
pub(super) async fn save(
    app: &AppHandle<impl Runtime>,
    OfferedName(name): OfferedName,
    preview: Arc<Preview>,
) -> Result<Option<SavedPanel>, PanelExportOutcome> {
    let previews = app.state::<Arc<PanelPreviews>>();
    let standing = || match previews.live(&preview.token) {
        Some(_) => Standing::Allowed,
        None => Standing::TakenBack,
    };
    match hand_over(app, HandOverScreen::Files, &preview, name, standing).await {
        HandOver::Saved { place } => {
            previews.finish(&preview.token);
            Ok(saved_as(&place, &preview))
        }
        other => Err(other.into()),
    }
}

pub(super) fn loses_the_old_file_first(_app: &AppHandle<impl Runtime>) -> bool {
    false
}

pub(super) fn discard(_app: &AppHandle<impl Runtime>, _name: OfferedName) -> Ready<()> {
    ready(())
}

pub(super) async fn share(
    app: &AppHandle<impl Runtime>,
    preview: Arc<Preview>,
    name: &str,
    _book: &str,
) -> PanelExportOutcome {
    let previews = app.state::<Arc<PanelPreviews>>();
    let ends = Instant::now() + SHARE_LIFETIME;
    let standing = || {
        if Instant::now() >= ends {
            Standing::TimeUp
        } else if previews.is_shared(&preview.token) {
            Standing::Allowed
        } else {
            Standing::TakenBack
        }
    };
    let name = name.to_owned();
    let handed = hand_over(app, HandOverScreen::Share, &preview, name, standing).await;
    if matches!(handed, HandOver::Shared) {
        previews.finish(&preview.token);
    }
    handed.into()
}

impl From<HandOver> for PanelExportOutcome {
    fn from(ending: HandOver) -> Self {
        match ending {
            HandOver::Saved { .. } => Self::Saved,
            HandOver::Shared => Self::Shared,
            HandOver::Cancelled => Self::Cancelled,
            HandOver::Closed => Self::Expired,
            HandOver::Failed => Self::Failed,
        }
    }
}

async fn hand_over<R: Runtime>(
    app: &AppHandle<R>,
    screen: HandOverScreen,
    preview: &Arc<Preview>,
    name: String,
    standing: impl Fn() -> Standing,
) -> HandOver {
    let Some(picture) = written(app, Arc::clone(preview), name).await else {
        return HandOver::Failed;
    };
    let access = app.state::<FolderAccess<R>>().inner();
    let file = picture.file().to_owned();
    let close = |standing| async move {
        let even_if_chosen = standing == Standing::TakenBack;
        if let Err(error) = access.close_hand_over(even_if_chosen).await {
            tracing::warn!(error = %describe_error(&error), "close a screen a panel was handed to");
        }
    };
    let ending = answered(access.hand_over(screen, &file), picture, standing, close).await;
    ending.unwrap_or_else(|error| {
        tracing::warn!(error = %describe_error(&error), "hand a panel over");
        HandOver::Failed
    })
}

async fn written(
    app: &AppHandle<impl Runtime>,
    preview: Arc<Preview>,
    name: String,
) -> Option<HandedPicture> {
    let outbox = outbox(app)?;
    let writing = tauri::async_runtime::spawn_blocking(move || {
        HandedPicture::write(&outbox, &name, &preview.png)
    });
    match writing.await.ok()? {
        Ok(picture) => Some(picture),
        Err(error) => {
            tracing::warn!(kind = %error.kind(), "write a panel to hand over");
            None
        }
    }
}

fn outbox(app: &AppHandle<impl Runtime>) -> Option<PathBuf> {
    let config = RuntimeConfig::from_environment().ok()?;
    let cache = cache_folder(app, config.data_dir.as_deref()).ok()?;
    Some(cache.join(OUTBOX))
}

/// The share sheet ends with the app's process, so an earlier one leaves only its picture behind.
pub(super) async fn left_over_shares(app: &AppHandle<impl Runtime>) -> Option<Vec<LeftOverShare>> {
    let exports = app.state::<PanelExports>();
    let _nothing_handed_over = exports.delivery.lock().await;
    if let Some(outbox) = outbox(app) {
        sweep(&outbox);
    }
    Some(Vec::new())
}

/// An open share looks for itself whether its book is still watched.
pub(super) fn end_shares(_app: &AppHandle<impl Runtime>) {}
