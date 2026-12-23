use std::{
    path::{Path, PathBuf},
    sync::{Arc, mpsc},
    thread,
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD};
use omnileaf_engine::{
    AdultContent, AdultTreatment, DetailEdits, Library, LibraryListing, ResourceRouter,
    SeriesBookListing, SeriesId, SystemClock,
};
use omnileaf_panel_export::PanelPreviews;
use omnileaf_testkit::{PageShape, ScratchFolder, page_png};
use serde_json::{Value, json};
use tauri::{
    App, Manager, WebviewWindow,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

use super::{PanelExportOutcome, PanelExports};
use crate::commands;

const WAIT: Duration = Duration::from_secs(10);
const BOOK_PAGE: &str = "library/Series/Volume/001.png";

pub(super) struct Picker {
    entered: mpsc::Sender<()>,
    targets: tokio::sync::Mutex<tokio::sync::mpsc::Receiver<PathBuf>>,
}

impl Picker {
    pub(super) async fn pick(&self) -> Result<PathBuf, PanelExportOutcome> {
        self.entered
            .send(())
            .map_err(|_| PanelExportOutcome::Failed)?;
        tokio::time::timeout(WAIT, self.targets.lock().await.recv())
            .await
            .map_err(|_| PanelExportOutcome::Failed)?
            .ok_or(PanelExportOutcome::Cancelled)
    }
}

fn invoke(webview: &WebviewWindow<MockRuntime>, cmd: &str, params: Value) -> Result<Value, String> {
    let url = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    get_ipc_response(
        webview,
        InvokeRequest {
            cmd: cmd.to_owned(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: url
                .parse::<tauri::Url>()
                .map_err(|error| error.to_string())?,
            body: InvokeBody::Json(params),
            headers: tauri::http::HeaderMap::default(),
            invoke_key: INVOKE_KEY.to_owned(),
        },
    )
    .map_err(|error| error.to_string())?
    .deserialize()
    .map_err(|error| error.to_string())
}

struct OpenFixture {
    library: Library,
    router: ResourceRouter,
    series: SeriesId,
    request: Value,
    close: Value,
}

async fn open_fixture(folder: &ScratchFolder) -> Result<OpenFixture, Box<dyn std::error::Error>> {
    let library = Library::open(folder.path().join("home"), SystemClock).await?;
    library.add_folder(folder.path().join("library")).await?;
    let series = library.series(LibraryListing::default(), None).await?;
    let series_id = series.series.first().ok_or("missing fixture series")?.id;
    let listing = library
        .series_books(series_id, SeriesBookListing::default(), None)
        .await?;
    let book = listing.books.first().ok_or("missing fixture book")?;
    let router = ResourceRouter::open(&folder.path().join("cache"))?;
    let opened = router.open_book(&library, book.id, Vec::new()).await?;
    let page = opened.pages.first().ok_or("missing fixture page")?;
    router.respond(&library, &format!("/{}", page.path)).await;
    let size = page.size.ok_or("missing fixture dimensions")?;
    let generation = opened.generation.ok_or("missing open generation")?;
    let request = json!({
        "path": page.path, "generation": generation,
        "pageWidth": size.width, "pageHeight": size.height,
        "x": 1, "y": 2, "width": 3, "height": 4,
    });
    let close = json!({ "id": book.id, "generation": generation });
    Ok(OpenFixture {
        library,
        router,
        series: series_id,
        request,
        close,
    })
}

/// An app with a book open and a Save picker the test answers.
struct Reader {
    folder: ScratchFolder,
    app: App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
    series: SeriesId,
    request: Value,
    close: Value,
    asked: mpsc::Receiver<()>,
    answer: tokio::sync::mpsc::Sender<PathBuf>,
}

impl Reader {
    fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        folder.write(BOOK_PAGE, &page_png(9, 0, PageShape::Portrait).unwrap());
        let fixture = tauri::async_runtime::block_on(open_fixture(&folder)).unwrap();
        let (entered, asked) = mpsc::channel();
        let (answer, targets) = tokio::sync::mpsc::channel(1);
        let app = mock_builder()
            .manage(fixture.library)
            .manage(fixture.router)
            .manage(Arc::new(PanelPreviews::default()))
            .manage(PanelExports::default())
            .manage(Picker {
                entered,
                targets: tokio::sync::Mutex::new(targets),
            })
            .invoke_handler(tauri::generate_handler![
                super::preview_panel_export,
                super::discard_panel_export,
                super::save_panel_export,
                commands::set_screenshot_mode,
                commands::close_book,
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::default())
            .build()
            .unwrap();
        Self {
            folder,
            app,
            window,
            series: fixture.series,
            request: fixture.request,
            close: fixture.close,
            asked,
            answer,
        }
    }

    fn ask(&self, command: &str, params: Value) -> Value {
        invoke(&self.window, command, params).unwrap()
    }

    fn preview(&self) -> Value {
        self.ask("preview_panel_export", json!({ "request": self.request }))
    }

    fn token(&self) -> String {
        self.preview()["token"].as_str().unwrap().to_owned()
    }

    fn save_as(&self, token: &str, target: &Path) -> Value {
        self.answer.blocking_send(target.to_owned()).unwrap();
        let saved = self.ask("save_panel_export", json!({ "token": token }));
        self.asked.recv_timeout(WAIT).unwrap();
        saved
    }

    /// Presses Save, runs `meanwhile` while the picker is open, then picks a free name.
    fn save_while(&self, token: &str, meanwhile: impl FnOnce()) -> (Value, PathBuf) {
        let target = self.folder.path().join("queued.png");
        let window = &self.window;
        let outcome = thread::scope(|scope| {
            let save = scope.spawn(move || {
                invoke(window, "save_panel_export", json!({ "token": token })).unwrap()
            });
            self.asked.recv_timeout(WAIT).unwrap();
            meanwhile();
            self.answer.blocking_send(target.clone()).unwrap();
            save.join().unwrap()
        });
        (outcome, target)
    }

    fn mark_adult(&self) {
        let library = self.app.state::<Library>();
        tauri::async_runtime::block_on(async {
            library
                .set_adult_content(AdultContent {
                    treatment: AdultTreatment::Blur,
                    ..AdultContent::default()
                })
                .await
                .unwrap();
            library
                .edit_series_details(
                    self.series,
                    DetailEdits {
                        title: None,
                        people: None,
                        tags: None,
                        summary: None,
                        is_marked_adult: true,
                    },
                )
                .await
                .unwrap();
        });
    }
}

#[test]
fn a_queued_save_writes_nothing_once_screenshot_mode_is_on() {
    let reader = Reader::open("panel-queued-screenshot-mode");
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || {
        reader.ask("set_screenshot_mode", json!({ "on": true }));
    });

    assert_eq!(outcome, "expired");
    assert!(!target.exists());
    assert_eq!(reader.preview()["kind"], "expired");
    reader.ask("set_screenshot_mode", json!({ "on": false }));
    assert_eq!(reader.preview()["kind"], "ready");
}

#[test]
fn a_queued_save_writes_nothing_once_the_book_is_closed() {
    let reader = Reader::open("panel-queued-close");
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || {
        reader.ask("close_book", reader.close.clone());
    });

    assert_eq!(outcome, "expired");
    assert!(!target.exists());
}

#[test]
fn a_queued_save_writes_nothing_once_the_book_is_veiled_as_adult() {
    let reader = Reader::open("panel-queued-veil");
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || reader.mark_adult());

    assert_eq!(outcome, "expired");
    assert!(!target.exists());
    let reviewed = reader.token();
    assert_eq!(
        reader.save_as(&reviewed, &reader.folder.path().join("reviewed.png")),
        "saved"
    );
}

#[test]
fn a_queued_save_writes_nothing_once_the_preview_is_cancelled() {
    let reader = Reader::open("panel-queued-cancel");
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || {
        reader.ask("discard_panel_export", json!({ "token": token }));
    });

    assert_eq!(outcome, "expired");
    assert!(!target.exists());
}

#[test]
fn saves_exactly_the_previewed_bytes_once_and_leaves_the_book_as_it_was() {
    let reader = Reader::open("panel-exact-bytes");
    let original = std::fs::read(reader.folder.path().join(BOOK_PAGE)).unwrap();
    let preview = reader.preview();
    let token = preview["token"].as_str().unwrap();
    let shown = STANDARD
        .decode(preview["pngBase64"].as_str().unwrap())
        .unwrap();
    let target = reader.folder.path().join("saved.png");

    assert_eq!(reader.save_as(token, &target), "saved");

    assert_eq!(std::fs::read(&target).unwrap(), shown);
    assert_eq!(
        reader.ask("save_panel_export", json!({ "token": token })),
        "expired"
    );
    assert_eq!(
        std::fs::read(reader.folder.path().join(BOOK_PAGE)).unwrap(),
        original
    );
}

#[test]
fn a_taken_name_keeps_the_other_file_and_the_preview() {
    let reader = Reader::open("panel-name-taken");
    let token = reader.token();
    let occupied = reader.folder.path().join("taken.png");
    std::fs::write(&occupied, b"another file").unwrap();

    assert_eq!(reader.save_as(&token, &occupied), "nameTaken");

    assert_eq!(std::fs::read(&occupied).unwrap(), b"another file");
    let free = reader.folder.path().join("free.png");
    assert_eq!(reader.save_as(&token, &free), "saved");
}
