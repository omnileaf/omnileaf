use std::{
    fs::{self, OpenOptions},
    future::{Ready, ready},
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_panel_export::{PanelPreviews, Preview};
use tauri::{AppHandle, Manager, Runtime, Window};
use tauri_plugin_dialog::{DialogExt, FilePath};

use super::PanelExportOutcome;

pub(super) async fn pick(
    window: &Window<impl Runtime>,
    name: &str,
) -> Result<PathBuf, PanelExportOutcome> {
    #[cfg(test)]
    if let Some(picker) = window.try_state::<super::ipc_tests::Picker>() {
        return picker.pick(name).await;
    }
    let (answer, picked) = tokio::sync::oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_file_name(name)
        .add_filter("PNG", &["png"])
        .save_file(move |path| {
            let _ = answer.send(path);
        });
    picked
        .await
        .map_err(|_| PanelExportOutcome::Failed)?
        .ok_or(PanelExportOutcome::Cancelled)
        .and_then(|path: FilePath| path.into_path().map_err(|_| PanelExportOutcome::Failed))
}

pub(super) async fn save(
    app: &AppHandle<impl Runtime>,
    target: PathBuf,
    preview: Arc<Preview>,
) -> PanelExportOutcome {
    let previews = Arc::clone(&app.state::<Arc<PanelPreviews>>());
    tauri::async_runtime::spawn_blocking(move || {
        if previews.live(&preview.token).is_none() {
            return PanelExportOutcome::Expired;
        }
        write(&target, &preview.png, || previews.finish(&preview.token))
    })
    .await
    .unwrap_or(PanelExportOutcome::Failed)
}

/// Makes the file only where none stands, and takes it back unless the preview may still leave once every byte is written.
pub(super) fn write(
    target: &Path,
    png: &[u8],
    may_leave: impl FnOnce() -> bool,
) -> PanelExportOutcome {
    match create(target, png) {
        Ok(()) if may_leave() => PanelExportOutcome::Saved,
        Ok(()) => {
            remove(target);
            PanelExportOutcome::Expired
        }
        Err(error) if error.kind() == ErrorKind::AlreadyExists => PanelExportOutcome::NameTaken,
        Err(error) => {
            tracing::warn!(kind = %error.kind(), "save a panel where the reader chose");
            PanelExportOutcome::Failed
        }
    }
}

fn create(target: &Path, bytes: &[u8]) -> io::Result<()> {
    if !target.is_absolute() {
        return Err(ErrorKind::InvalidInput.into());
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    drop(file);
    if written.is_err() {
        remove(target);
    }
    written
}

fn remove(target: &Path) {
    if let Err(error) = fs::remove_file(target) {
        tracing::warn!(kind = %error.kind(), "remove an unfinished panel");
    }
}

/// Nothing stands at the chosen name before the write, so there is nothing to take back.
pub(super) fn discard(_app: &AppHandle<impl Runtime>, _target: PathBuf) -> Ready<()> {
    ready(())
}

#[cfg(test)]
pub(super) use super::ipc_tests::{end_shares, share};

#[cfg(not(test))]
pub(super) fn share(
    _app: &AppHandle<impl Runtime>,
    _preview: Arc<Preview>,
    _name: &str,
) -> Ready<PanelExportOutcome> {
    ready(PanelExportOutcome::Unavailable)
}

#[cfg(not(test))]
pub(super) fn end_shares(_app: &AppHandle<impl Runtime>) {}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::ScratchFolder;

    use super::*;

    const NAME: &str = "panel.png";
    const PNG: &[u8] = b"synthetic PNG bytes";

    fn left_in(folder: &ScratchFolder) -> usize {
        fs::read_dir(folder.path()).unwrap().count()
    }

    #[test]
    fn a_save_revoked_while_it_is_written_leaves_no_file() {
        let folder = ScratchFolder::new("panel-save-revoked");
        let target = folder.path().join(NAME);

        let outcome = write(&target, PNG, || {
            assert_eq!(fs::read(&target).unwrap(), PNG);
            false
        });

        assert_eq!(outcome, PanelExportOutcome::Expired);
        assert_eq!(left_in(&folder), 0);
    }

    #[test]
    fn a_save_never_replaces_a_file_that_is_already_there() {
        let folder = ScratchFolder::new("panel-save-collision");
        let target = folder.path().join(NAME);
        fs::write(&target, b"another file").unwrap();

        let outcome = write(&target, PNG, || panic!("nothing was written"));

        assert_eq!(outcome, PanelExportOutcome::NameTaken);
        assert_eq!(fs::read(&target).unwrap(), b"another file");
        assert_eq!(left_in(&folder), 1);
    }

    #[test]
    fn a_save_writes_only_the_chosen_file() {
        let folder = ScratchFolder::new("panel-save-only");
        let target = folder.path().join(NAME);

        let outcome = write(&target, PNG, || {
            assert_eq!(left_in(&folder), 1);
            true
        });

        assert_eq!(outcome, PanelExportOutcome::Saved);
        assert_eq!(fs::read(&target).unwrap(), PNG);
    }

    #[test]
    fn a_save_refuses_a_place_that_is_not_absolute() {
        let outcome = write(Path::new(NAME), PNG, || panic!("nothing was written"));

        assert_eq!(outcome, PanelExportOutcome::Failed);
    }
}
