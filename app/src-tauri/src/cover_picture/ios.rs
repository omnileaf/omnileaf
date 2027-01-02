use std::{
    fs::File,
    future::{Ready, ready},
};

use tauri::{Window, Wry};

use super::Answer;
use crate::ipc_error::IpcError;

pub(super) fn pick(_window: &Window<Wry>) -> Ready<Result<Answer<File>, IpcError>> {
    ready(Err(IpcError::cover_picker_unavailable()))
}
