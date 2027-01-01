use std::{
    convert::Infallible,
    future::{Ready, ready},
    sync::Arc,
};

use omnileaf_engine::SavedPanel;
use omnileaf_panel_export::Preview;
use tauri::{AppHandle, Runtime, Window};

use super::{LeftOverShare, PanelExportOutcome};

pub(super) fn pick(
    _window: &Window<impl Runtime>,
    _name: &str,
) -> Ready<Result<Infallible, PanelExportOutcome>> {
    ready(Err(PanelExportOutcome::Unavailable))
}

pub(super) fn save(
    _app: &AppHandle<impl Runtime>,
    _target: Infallible,
    _preview: Arc<Preview>,
) -> Ready<Result<Option<SavedPanel>, PanelExportOutcome>> {
    ready(Err(PanelExportOutcome::Unavailable))
}

pub(super) fn loses_the_old_file_first(_app: &AppHandle<impl Runtime>) -> bool {
    false
}

pub(super) fn discard(_app: &AppHandle<impl Runtime>, _target: Infallible) -> Ready<()> {
    ready(())
}

pub(super) fn share(
    _app: &AppHandle<impl Runtime>,
    _preview: Arc<Preview>,
    _name: &str,
    _book: &str,
) -> Ready<PanelExportOutcome> {
    ready(PanelExportOutcome::Unavailable)
}

pub(super) fn left_over_shares(
    _app: &AppHandle<impl Runtime>,
) -> Ready<Option<Vec<LeftOverShare>>> {
    ready(Some(Vec::new()))
}

pub(super) fn end_shares(_app: &AppHandle<impl Runtime>) {}
