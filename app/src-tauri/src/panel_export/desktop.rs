use std::{
    fs::{self, File, OpenOptions},
    future::{Ready, ready},
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Arc,
};

use omnileaf_engine::SavedPanel;
use omnileaf_panel_export::{PanelPreviews, Preview};
use tauri::{AppHandle, Manager, Runtime, Window};
use tauri_plugin_dialog::{DialogExt, FilePath};

#[cfg(not(test))]
use super::LeftOverShare;
use super::{PanelExportOutcome, size_of};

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
) -> Result<Option<SavedPanel>, PanelExportOutcome> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let previews = app.state::<Arc<PanelPreviews>>();
        if previews.live(&preview.token).is_none() {
            return Err(PanelExportOutcome::Expired);
        }
        let is_live = || {
            #[cfg(test)]
            super::ipc_tests::its_bytes_landed(&app);
            previews.live(&preview.token).is_some()
        };
        let outcome = write(&target, &preview.png, is_live);
        if outcome != PanelExportOutcome::Saved {
            return Err(outcome);
        }
        previews.finish(&preview.token);
        Ok(saved_as(&target, &preview))
    })
    .await
    .unwrap_or(Err(PanelExportOutcome::Failed))
}

/// The file by the name its folder lists it with, whose letter case and accents can differ from the ones asked for.
fn saved_as(target: &Path, preview: &Preview) -> Option<SavedPanel> {
    let place = fs::canonicalize(target).unwrap_or_else(|_| target.to_owned());
    let name = place.file_name()?.to_string_lossy().into_owned();
    Some(SavedPanel {
        place: place.to_string_lossy().into_owned(),
        name,
        size_bytes: size_of(preview),
    })
}

/// Puts the picture where the reader chose, replacing a file that stands there.
pub(super) fn write(
    target: &Path,
    png: &[u8],
    may_leave: impl FnOnce() -> bool,
) -> PanelExportOutcome {
    place(target, |file| file.write_all(png), may_leave)
}

/// Fills a new file beside the target and gives it the target's name, so what stood there is whole until the picture is.
fn place(
    target: &Path,
    fill: impl FnOnce(&mut File) -> io::Result<()>,
    may_leave: impl FnOnce() -> bool,
) -> PanelExportOutcome {
    let placed = beside(target).and_then(|unplaced| {
        let placed = create(&unplaced, fill).and_then(|()| {
            if !may_leave() {
                return Ok(PanelExportOutcome::Expired);
            }
            fs::rename(&unplaced, target).map(|()| PanelExportOutcome::Saved)
        });
        if !matches!(placed, Ok(PanelExportOutcome::Saved)) {
            remove(&unplaced);
        }
        placed
    });
    placed.unwrap_or_else(|error| {
        tracing::warn!(kind = %error.kind(), "save a panel where the reader chose");
        PanelExportOutcome::Failed
    })
}

/// A hidden name nothing else in the folder has, on the same storage as the target.
fn beside(target: &Path) -> io::Result<PathBuf> {
    let folder = target
        .parent()
        .filter(|_| target.is_absolute())
        .ok_or(ErrorKind::InvalidInput)?;
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(io::Error::other)?;
    let name = format!(".omnileaf-panel-{:032x}", u128::from_ne_bytes(random));
    Ok(folder.join(name))
}

fn create(path: &Path, fill: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    let mut made = OpenOptions::new().write(true).create_new(true).open(path)?;
    fill(&mut made)?;
    made.sync_all()
}

fn remove(unplaced: &Path) {
    match fs::remove_file(unplaced) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            tracing::warn!(kind = %error.kind(), "remove an unfinished panel");
        }
        Ok(()) | Err(_) => {}
    }
}

/// The picker makes no file, so there is nothing to take back.
pub(super) fn discard(_app: &AppHandle<impl Runtime>, _target: PathBuf) -> Ready<()> {
    ready(())
}

#[cfg(test)]
pub(super) use super::ipc_tests::{end_shares, left_over_shares, loses_the_old_file_first, share};

/// The old file is whole until the new one takes its name, and storage that hangs is waited for without end.
#[cfg(not(test))]
pub(super) fn loses_the_old_file_first(_app: &AppHandle<impl Runtime>) -> bool {
    false
}

#[cfg(not(test))]
pub(super) fn share(
    _app: &AppHandle<impl Runtime>,
    _preview: Arc<Preview>,
    _name: &str,
    _book: &str,
) -> Ready<PanelExportOutcome> {
    ready(PanelExportOutcome::Unavailable)
}

#[cfg(not(test))]
pub(super) fn left_over_shares(
    _app: &AppHandle<impl Runtime>,
) -> Ready<Option<Vec<LeftOverShare>>> {
    ready(Some(Vec::new()))
}

#[cfg(not(test))]
pub(super) fn end_shares(_app: &AppHandle<impl Runtime>) {}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::ScratchFolder;

    use super::*;

    const NAME: &str = "panel.png";
    const PNG: &[u8] = b"synthetic PNG bytes";

    const OLD: &[u8] = b"the picture that was there before, longer than the new one";

    fn names_in(folder: &ScratchFolder) -> Vec<String> {
        fs::read_dir(folder.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect()
    }

    fn old_picture_in(folder: &ScratchFolder) -> PathBuf {
        let target = folder.path().join(NAME);
        fs::write(&target, OLD).unwrap();
        target
    }

    #[test]
    fn a_save_writes_the_picture_and_leaves_nothing_else() {
        let folder = ScratchFolder::new("panel-save-only");
        let target = folder.path().join(NAME);

        let outcome = write(&target, PNG, || true);

        assert_eq!(outcome, PanelExportOutcome::Saved);
        assert_eq!(fs::read(&target).unwrap(), PNG);
        assert_eq!(names_in(&folder), [NAME]);
    }

    #[test]
    fn a_save_revoked_while_it_is_written_leaves_no_file() {
        let folder = ScratchFolder::new("panel-save-revoked");
        let target = folder.path().join(NAME);

        let outcome = write(&target, PNG, || {
            assert!(!target.exists());
            false
        });

        assert_eq!(outcome, PanelExportOutcome::Expired);
        assert_eq!(names_in(&folder), [""; 0]);
    }

    #[test]
    fn a_save_replaces_the_file_the_reader_chose_once_the_new_picture_is_whole() {
        let folder = ScratchFolder::new("panel-save-replace");
        let target = old_picture_in(&folder);

        let outcome = write(&target, PNG, || {
            assert_eq!(fs::read(&target).unwrap(), OLD);
            true
        });

        assert_eq!(outcome, PanelExportOutcome::Saved);
        assert_eq!(fs::read(&target).unwrap(), PNG);
        assert_eq!(names_in(&folder), [NAME]);
    }

    #[test]
    fn a_write_that_fails_leaves_the_old_file_whole() {
        let folder = ScratchFolder::new("panel-save-replace-failed");
        let target = old_picture_in(&folder);

        let outcome = place(
            &target,
            |file| {
                file.write_all(&PNG[..PNG.len() / 2])?;
                Err(ErrorKind::StorageFull.into())
            },
            || panic!("the picture was never whole"),
        );

        assert_eq!(outcome, PanelExportOutcome::Failed);
        assert_eq!(fs::read(&target).unwrap(), OLD);
        assert_eq!(names_in(&folder), [NAME]);
    }

    #[test]
    fn a_preview_that_expired_leaves_the_old_file_untouched() {
        let folder = ScratchFolder::new("panel-save-replace-expired");
        let target = old_picture_in(&folder);

        let outcome = write(&target, PNG, || false);

        assert_eq!(outcome, PanelExportOutcome::Expired);
        assert_eq!(fs::read(&target).unwrap(), OLD);
        assert_eq!(names_in(&folder), [NAME]);
    }

    #[test]
    fn a_place_that_cannot_be_replaced_keeps_what_it_holds() {
        let folder = ScratchFolder::new("panel-save-over-folder");
        let kept = folder.path().join(NAME).join("kept.png");
        fs::create_dir(folder.path().join(NAME)).unwrap();
        fs::write(&kept, OLD).unwrap();

        let outcome = write(&folder.path().join(NAME), PNG, || true);

        assert_eq!(outcome, PanelExportOutcome::Failed);
        assert_eq!(fs::read(&kept).unwrap(), OLD);
        assert_eq!(names_in(&folder), [NAME]);
    }

    #[test]
    fn a_save_refuses_a_place_that_is_not_absolute() {
        let outcome = write(Path::new(NAME), PNG, || panic!("nothing was written"));

        assert_eq!(outcome, PanelExportOutcome::Failed);
    }
}
