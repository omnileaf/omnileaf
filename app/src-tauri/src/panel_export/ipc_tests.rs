use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use omnileaf_engine::{
    AdultContent, AdultTreatment, DetailEdits, Library, LibraryListing, ResourceRouter,
    SeriesBookListing, SeriesId, SystemClock,
};
use omnileaf_panel_export::PanelPreviews;
use omnileaf_testkit::{ArchiveEntry, Compression, PageShape, ScratchFolder, cbz, page_png};
use serde_json::{Value, json};
use tauri::{
    App, AppHandle, Manager, Runtime, State, WebviewWindow,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

use super::{PanelExportOutcome, PanelExports, desktop};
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

#[derive(Default)]
struct EndedShares(AtomicUsize);

pub(super) fn end_shares(app: &AppHandle<impl Runtime>) {
    if let Some(ended) = app.try_state::<EndedShares>() {
        ended.0.fetch_add(1, Ordering::Relaxed);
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
            .manage(EndedShares::default())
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
                commands::open_book,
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

    fn library(&self) -> State<'_, Library> {
        self.app.state()
    }

    fn blur_adult_series(&self) {
        let blurred = AdultContent {
            treatment: AdultTreatment::Blur,
            ..AdultContent::default()
        };
        let library = self.library();
        tauri::async_runtime::block_on(library.set_adult_content(blurred)).unwrap();
    }

    fn mark_series_adult(&self) {
        let marked = DetailEdits {
            title: None,
            people: None,
            tags: None,
            summary: None,
            is_marked_adult: true,
        };
        let library = self.library();
        tauri::async_runtime::block_on(library.edit_series_details(self.series, marked)).unwrap();
    }

    fn scan_in_an_adult_volume(&self) {
        let entries = [
            ArchiveEntry {
                name: "001.png".to_owned(),
                bytes: page_png(10, 0, PageShape::Portrait).unwrap(),
            },
            ArchiveEntry {
                name: "ComicInfo.xml".to_owned(),
                bytes: b"<ComicInfo><AgeRating>R18+</AgeRating></ComicInfo>".to_vec(),
            },
        ];
        let volume = cbz(&entries, Compression::Stored).unwrap();
        self.folder.write("library/Series/Volume 2.cbz", &volume);
        let scanned = tauri::async_runtime::block_on(self.library().rescan_folders()).unwrap();
        assert!(!scanned.is_empty());
    }

    /// Ends the preview as a finished share does, while the app it went to may still read it.
    fn share_a_panel(&self) {
        let token = self.token();
        let previews = self.app.state::<Arc<PanelPreviews>>();
        let book = previews.live(&token).unwrap().source.path.book_id();
        previews.share(book, Instant::now() + WAIT);
        assert!(previews.finish(&token));
    }

    fn times_shares_were_ended(&self) -> usize {
        self.app.state::<EndedShares>().0.load(Ordering::Relaxed)
    }

    /// Saves a reviewed crop and runs `meanwhile` once its bytes are in the chosen file, before the save is allowed to stand.
    fn write_while(&self, meanwhile: impl FnOnce(&Self)) -> (PanelExportOutcome, PathBuf) {
        let token = self.token();
        let previews = self.app.state::<Arc<PanelPreviews>>();
        let preview = previews.live(&token).unwrap();
        let target = self.folder.path().join("under way.png");
        let outcome = desktop::write(&target, &preview.png, || {
            assert!(target.exists());
            meanwhile(self);
            previews.finish(&token)
        });
        (outcome, target)
    }
}

#[test]
fn a_save_under_way_is_undone_once_the_setting_veils_the_book() {
    let reader = Reader::open("panel-veil-setting");
    reader.mark_series_adult();

    let (outcome, target) = reader.write_while(Reader::blur_adult_series);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert!(!target.exists());
}

#[test]
fn a_save_under_way_is_undone_once_its_details_veil_the_book() {
    let reader = Reader::open("panel-veil-details");
    reader.blur_adult_series();

    let (outcome, target) = reader.write_while(Reader::mark_series_adult);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert!(!target.exists());
}

#[test]
fn a_save_under_way_is_undone_once_a_scan_veils_the_book() {
    let reader = Reader::open("panel-veil-scan");
    reader.blur_adult_series();

    let (outcome, target) = reader.write_while(Reader::scan_in_an_adult_volume);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert!(!target.exists());
}

#[test]
fn a_save_under_way_stands_through_a_write_that_veils_nothing() {
    let reader = Reader::open("panel-veil-nothing");

    let (outcome, target) = reader.write_while(Reader::blur_adult_series);

    assert_eq!(outcome, PanelExportOutcome::Saved);
    assert!(target.exists());
}

#[test]
fn a_share_is_ended_once_its_book_is_veiled_and_not_before() {
    let reader = Reader::open("panel-share-veil");
    reader.share_a_panel();

    reader.blur_adult_series();
    let before = reader.times_shares_were_ended();
    reader.mark_series_adult();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_share_is_ended_once_screenshot_mode_turns_on() {
    let reader = Reader::open("panel-share-screenshot-mode");
    reader.share_a_panel();

    reader.ask("set_screenshot_mode", json!({ "on": true }));
    let once_on = reader.times_shares_were_ended();
    reader.ask("set_screenshot_mode", json!({ "on": false }));

    assert_eq!([once_on, reader.times_shares_were_ended()], [1, 1]);
}

#[test]
fn the_library_stops_watching_a_book_once_its_crop_is_over() {
    let reader = Reader::open("panel-veil-watch-ends");
    let previews = Arc::clone(&reader.app.state::<Arc<PanelPreviews>>());
    let held_by_the_app = Arc::strong_count(&previews);
    let watches_after_a_write = || {
        reader.blur_adult_series();
        Arc::strong_count(&previews) > held_by_the_app
    };
    let cancel = |token: String| {
        reader.ask("discard_panel_export", json!({ "token": token }));
    };

    let token = reader.token();
    let while_reviewing = watches_after_a_write();
    cancel(token);
    let once_cancelled = watches_after_a_write();
    let saved = reader.token();
    let free = reader.folder.path().join("free.png");
    assert_eq!(reader.save_as(&saved, &free), "saved");
    let once_saved = watches_after_a_write();
    let mut outside = reader.request.clone();
    outside["x"] = json!(u32::MAX);
    assert!(
        invoke(
            &reader.window,
            "preview_panel_export",
            json!({ "request": outside })
        )
        .is_err()
    );
    let once_failed = watches_after_a_write();

    assert_eq!(
        [while_reviewing, once_cancelled, once_saved, once_failed],
        [true, false, false, false]
    );
}

#[test]
fn a_save_under_way_is_undone_once_a_book_is_opened() {
    let reader = Reader::open("panel-under-way-open");

    let (outcome, target) = reader.write_while(|reader| {
        let opened = json!({ "id": reader.close["id"], "undecodable": [] });
        reader.ask("open_book", opened);
    });

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert!(!target.exists());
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

    let (outcome, target) = reader.save_while(&token, || {
        reader.blur_adult_series();
        reader.mark_series_adult();
    });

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
