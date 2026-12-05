use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

use omnileaf_engine::{Library, LibraryBackup, MAX_LIBRARY_BACKUP_BYTES};
use serde::Serialize;
use tauri::{
    AppHandle, Manager, RunEvent, State, WebviewWindow, WindowEvent, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
    webview::PageLoadEvent,
};

use super::{
    LibraryBackupCommandError as Failure, PendingLibraryBackup, TransferReply, selection::Selection,
};

const MAIN_WINDOW: &str = "main";
const TRANSFERS: &str = "manual-library-backup";

struct Backups {
    plugin: PluginHandle<Wry>,
    transfer_dir: Option<PathBuf>,
    operation: tokio::sync::Mutex<()>,
    selection: Mutex<Selection<LibraryBackup>>,
}

#[derive(Serialize)]
struct Transfer<'a> {
    path: &'a Path,
    limit: usize,
    exporting: bool,
}

pub(crate) fn plugin() -> TauriPlugin<Wry> {
    Builder::new("library-backup")
        .setup(|app, api| {
            let plugin = api.register_android_plugin("app.omnileaf", "LibraryBackupPlugin")?;
            let transfer_dir = prepare_transfer_dir(app).ok();
            app.manage(Backups {
                plugin,
                transfer_dir,
                operation: tokio::sync::Mutex::default(),
                selection: Mutex::default(),
            });
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if webview.label() == MAIN_WINDOW && matches!(payload.event(), PageLoadEvent::Started) {
                expire(webview.app_handle());
            }
        })
        .on_event(|app, event| {
            if matches!(event, RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if label == MAIN_WINDOW) {
                expire(app);
            }
        })
        .build()
}

fn prepare_transfer_dir(app: &AppHandle) -> io::Result<PathBuf> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(io::Error::other)?
        .join(TRANSFERS);
    match fs::remove_dir_all(&dir) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn expire(app: &AppHandle) {
    if let Some(backups) = app.try_state::<Backups>()
        && let Ok(mut selection) = backups.selection.lock()
    {
        selection.invalidate();
    }
}

fn backups(window: &WebviewWindow) -> Result<State<'_, Backups>, Failure> {
    if window.label() != MAIN_WINDOW {
        return Err(Failure::Unavailable);
    }
    window.try_state::<Backups>().ok_or(Failure::Unavailable)
}

pub(super) async fn export(window: &WebviewWindow) -> Result<bool, Failure> {
    let backups = backups(window)?;
    let _operation = backups.operation.try_lock().map_err(|_| Failure::Busy)?;
    let library = window.try_state::<Library>().ok_or(Failure::Unavailable)?;
    let bytes = library
        .export_backup()
        .await
        .map_err(|_| Failure::WriteFailed)?;
    if bytes.len() > MAX_LIBRARY_BACKUP_BYTES {
        return Err(Failure::TooLarge);
    }
    let dir = backups.transfer_dir.clone().ok_or(Failure::Unavailable)?;
    let staged = tauri::async_runtime::spawn_blocking(move || StagedBackup::write(&dir, &bytes))
        .await
        .map_err(|_| Failure::WriteFailed)??;
    transfer(window, &backups, &staged.path(), true).await
}

pub(super) async fn choose(
    window: &WebviewWindow,
) -> Result<Option<PendingLibraryBackup>, Failure> {
    let backups = backups(window)?;
    let generation = {
        let mut selection = backups.selection.lock().map_err(|_| Failure::Unavailable)?;
        selection.invalidate();
        selection.generation()
    };
    let _operation = backups.operation.try_lock().map_err(|_| Failure::Busy)?;
    let _library = window.try_state::<Library>().ok_or(Failure::Unavailable)?;
    let dir = backups
        .transfer_dir
        .as_deref()
        .ok_or(Failure::Unavailable)?;
    let staged = StagedBackup::new(dir).map_err(|_| Failure::ReadFailed)?;
    if !transfer(window, &backups, &staged.path(), false).await? {
        return Ok(None);
    }

    let (ticket, backup) = tauri::async_runtime::spawn_blocking(move || {
        let backup = staged.parse()?;
        Ok::<_, Failure>((staged.ticket.clone(), backup))
    })
    .await
    .map_err(|_| Failure::ReadFailed)??;
    let preview = backup.preview();
    backups
        .selection
        .lock()
        .map_err(|_| Failure::Unavailable)?
        .keep(generation, ticket.clone(), backup)?;
    Ok(Some(PendingLibraryBackup { ticket, preview }))
}

pub(super) async fn confirm(window: &WebviewWindow, ticket: &str) -> Result<(), Failure> {
    let backups = backups(window)?;
    let _operation = backups.operation.try_lock().map_err(|_| Failure::Busy)?;
    let library = window.try_state::<Library>().ok_or(Failure::Unavailable)?;
    let backup = backups
        .selection
        .lock()
        .map_err(|_| Failure::Unavailable)?
        .take(ticket)
        .ok_or(Failure::SelectionExpired)?;
    library
        .restore_backup(backup)
        .await
        .map_err(|error| super::restore_failure(&error))
}

pub(super) fn discard(window: &WebviewWindow, ticket: &str) -> Result<(), Failure> {
    let backups = backups(window)?;
    backups
        .selection
        .lock()
        .map_err(|_| Failure::Unavailable)?
        .take(ticket);
    Ok(())
}

async fn transfer(
    window: &WebviewWindow,
    backups: &Backups,
    path: &Path,
    exporting: bool,
) -> Result<bool, Failure> {
    let result = backups
        .plugin
        .run_mobile_plugin_with_webview_async::<TransferReply>(
            window.as_ref(),
            "transfer",
            Transfer {
                path,
                limit: MAX_LIBRARY_BACKUP_BYTES,
                exporting,
            },
        )
        .await;
    super::transfer_outcome(&result, exporting)
}

struct StagedBackup {
    dir: PathBuf,
    ticket: String,
}

impl StagedBackup {
    fn new(parent: &Path) -> io::Result<Self> {
        let mut random = [0; 16];
        getrandom::fill(&mut random).map_err(io::Error::other)?;
        let ticket = format!("{:032x}", u128::from_be_bytes(random));
        let dir = parent.join(&ticket);
        fs::create_dir(&dir)?;
        Ok(Self { dir, ticket })
    }

    fn path(&self) -> PathBuf {
        self.dir.join("backup")
    }

    fn write(parent: &Path, bytes: &[u8]) -> Result<Self, Failure> {
        let staged = Self::new(parent).map_err(|_| Failure::WriteFailed)?;
        let mut file = File::create_new(staged.path()).map_err(|_| Failure::WriteFailed)?;
        file.write_all(bytes).map_err(|_| Failure::WriteFailed)?;
        Ok(staged)
    }

    fn parse(&self) -> Result<LibraryBackup, Failure> {
        let mut bytes = Vec::new();
        File::open(self.path())
            .and_then(|file| {
                file.take(MAX_LIBRARY_BACKUP_BYTES as u64 + 1)
                    .read_to_end(&mut bytes)
            })
            .map_err(|_| Failure::ReadFailed)?;
        if bytes.len() > MAX_LIBRARY_BACKUP_BYTES {
            return Err(Failure::TooLarge);
        }
        LibraryBackup::parse(&bytes).map_err(|_| Failure::InvalidBackup)
    }
}

impl Drop for StagedBackup {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}
