use std::{
    collections::HashSet,
    future::{Ready, ready},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD};
use omnileaf_engine::{
    AdultContent, AdultTreatment, BookId, CropTurn, DetailEdits, FileChanges, FileFate, FolderKind,
    ImagingError, Library, LibraryListing, NoDisposal, PLAIN_PANEL_FILE_NAME, PagePanelCropError,
    PagePanelCropRequest, PanelCrop, PanelCropError, PanelCropSize, PanelPng, PanelRect,
    ReadingArrival, RemovalTarget, RescanOutcome, ResourceRouter, SeriesBookListing, SeriesId,
    SystemClock, UtcOffset, Veil,
};
use omnileaf_panel_export::{PanelPreviews, Preview};
use omnileaf_testkit::{
    ArchiveEntry, Compression, PageShape, ScratchFolder, cbz, page_png, strip_jpeg,
};
use serde_json::{Value, json};
use tauri::{
    App, AppHandle, Manager, Runtime, State, WebviewWindow,
    ipc::{CallbackFn, Channel, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

use super::{
    LeftOverShare, PanelExportOutcome, PanelExports, PanelPreview, PanelPreviewRequest, desktop,
    refusal,
};
use crate::commands;

const WAIT: Duration = Duration::from_secs(10);
const OLDER: &[u8] = b"an older picture";
const BOOK_PAGE: &str = "library/Series/Volume/001.png";

pub(super) struct Picker {
    entered: mpsc::Sender<String>,
    targets: tokio::sync::Mutex<tokio::sync::mpsc::Receiver<PathBuf>>,
}

impl Picker {
    pub(super) async fn pick(&self, name: &str) -> Result<PathBuf, PanelExportOutcome> {
        self.entered
            .send(name.to_owned())
            .map_err(|_| PanelExportOutcome::Failed)?;
        tokio::time::timeout(WAIT, self.targets.lock().await.recv())
            .await
            .map_err(|_| PanelExportOutcome::Failed)?
            .ok_or(PanelExportOutcome::Cancelled)
    }
}

/// Stands in for the apps a panel is shared to, on a platform that has a share sheet.
struct Receivers {
    answer: Mutex<PanelExportOutcome>,
    named: Mutex<Vec<String>>,
    /// What each open share kept of its book, which outlives the app's process.
    kept: Mutex<Vec<Option<String>>>,
    shares_ended: AtomicUsize,
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "stands in for the Android side, which takes the preview over"
)]
pub(super) fn share(
    app: &AppHandle<impl Runtime>,
    preview: Arc<Preview>,
    name: &str,
    book: &str,
) -> Ready<PanelExportOutcome> {
    let receivers = app.state::<Receivers>();
    receivers.named.lock().unwrap().push(name.to_owned());
    let answer = *receivers.answer.lock().unwrap();
    if answer == PanelExportOutcome::Shared {
        receivers.kept.lock().unwrap().push(Some(book.to_owned()));
        app.state::<Arc<PanelPreviews>>().finish(&preview.token);
    }
    ready(answer)
}

pub(super) fn end_shares(app: &AppHandle<impl Runtime>) {
    let receivers = app.state::<Receivers>();
    receivers.kept.lock().unwrap().clear();
    receivers.shares_ended.fetch_add(1, Ordering::Relaxed);
}

pub(super) fn left_over_shares(app: &AppHandle<impl Runtime>) -> Ready<Option<Vec<LeftOverShare>>> {
    let receivers = app.state::<Receivers>();
    let kept = receivers.kept.lock().unwrap();
    let shares = kept.iter().map(|book| LeftOverShare {
        kept: book.clone(),
        left: WAIT,
    });
    ready(Some(shares.collect()))
}

/// Holds the next save once its bytes are written, before it is allowed to stand.
#[derive(Default)]
struct HeldAsItsBytesLand(Mutex<Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>>);

pub(super) fn its_bytes_landed(app: &AppHandle<impl Runtime>) {
    let held = app.state::<HeldAsItsBytesLand>().0.lock().unwrap().take();
    if let Some((landed, release)) = held {
        landed.send(()).unwrap();
        release.recv_timeout(WAIT).unwrap();
    }
}

/// Makes a save lose the older file before the new one is whole, as Android does.
struct LosesTheOldFileFirst;

pub(super) fn loses_the_old_file_first(app: &AppHandle<impl Runtime>) -> bool {
    app.try_state::<LosesTheOldFileFirst>().is_some()
}

/// A series marked as 18+ just as the next crop starts.
#[derive(Default)]
struct MarkedAsACropStarts(Mutex<Option<SeriesId>>);

pub(super) async fn a_crop_started(app: &AppHandle<impl Runtime>) {
    let marked = app.state::<MarkedAsACropStarts>().0.lock().unwrap().take();
    if let Some(series) = marked {
        let library = app.state::<Library>();
        library
            .edit_series_details(series, marked_adult())
            .await
            .unwrap();
    }
}

fn marked_adult() -> DetailEdits {
    adult_mark(true)
}

fn adult_mark(is_marked_adult: bool) -> DetailEdits {
    DetailEdits {
        title: None,
        people: None,
        tags: None,
        summary: None,
        is_marked_adult,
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

fn saving(token: &str) -> Value {
    json!({ "token": token, "onWriting": "__CHANNEL__:0" })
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
    let router = ResourceRouter::open(&folder.path().join("cache"))?;
    let (request, close) = crop_in(&library, &router, series_id).await?;
    Ok(OpenFixture {
        library,
        router,
        series: series_id,
        request,
        close,
    })
}

/// Opens the first book of a series and answers with a crop of its first page and how to close it.
async fn crop_in(
    library: &Library,
    router: &ResourceRouter,
    series: SeriesId,
) -> Result<(Value, Value), Box<dyn std::error::Error>> {
    let listing = library
        .series_books(series, SeriesBookListing::default(), None)
        .await?;
    let book = listing.books.first().ok_or("missing fixture book")?;
    crop_of(library, router, book.id).await
}

async fn crop_of(
    library: &Library,
    router: &ResourceRouter,
    book: BookId,
) -> Result<(Value, Value), Box<dyn std::error::Error>> {
    let opened = router.open_book(library, book, Vec::new()).await?;
    let page = opened.pages.first().ok_or("missing fixture page")?;
    router.respond(library, &format!("/{}", page.path)).await;
    let size = page.size.ok_or("missing fixture dimensions")?;
    let generation = opened.generation.ok_or("missing open generation")?;
    let request = json!({
        "path": page.path, "generation": generation,
        "pageWidth": size.width, "pageHeight": size.height,
        "x": 1, "y": 2, "width": 3, "height": 4, "turn": "upright",
    });
    let close = json!({ "id": book, "generation": generation });
    Ok((request, close))
}

/// An app with a book open and a Save picker the test answers.
struct Reader {
    folder: ScratchFolder,
    app: App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
    series: SeriesId,
    request: Value,
    close: Value,
    asked: mpsc::Receiver<String>,
    answer: tokio::sync::mpsc::Sender<PathBuf>,
}

impl Reader {
    fn open(name: &str) -> Self {
        Self::open_page(name, &page_png(9, 0, PageShape::Portrait).unwrap())
    }

    fn open_page(name: &str, page: &[u8]) -> Self {
        let folder = ScratchFolder::new(name);
        folder.write(BOOK_PAGE, page);
        let fixture = tauri::async_runtime::block_on(open_fixture(&folder)).unwrap();
        let (entered, asked) = mpsc::channel();
        let (answer, targets) = tokio::sync::mpsc::channel(1);
        let app = mock_builder()
            .manage(fixture.library)
            .manage(fixture.router)
            .manage(Arc::new(PanelPreviews::default()))
            .manage(PanelExports::default())
            .manage(MarkedAsACropStarts::default())
            .manage(HeldAsItsBytesLand::default())
            .manage(Receivers {
                answer: Mutex::new(PanelExportOutcome::Shared),
                named: Mutex::default(),
                kept: Mutex::default(),
                shares_ended: AtomicUsize::new(0),
            })
            .manage(Picker {
                entered,
                targets: tokio::sync::Mutex::new(targets),
            })
            .invoke_handler(tauri::generate_handler![
                super::preview_panel_export,
                super::discard_panel_export,
                super::save_panel_export,
                super::share_panel_export,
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

    fn preview(&self, request: &Value) -> Value {
        self.ask("preview_panel_export", json!({ "request": request }))
    }

    fn token_for(&self, request: &Value) -> String {
        let preview = self.preview(request);
        preview["token"].as_str().unwrap().to_owned()
    }

    fn token(&self) -> String {
        self.token_for(&self.request)
    }

    fn save_as(&self, token: &str, target: &Path) -> Value {
        self.answer.blocking_send(target.to_owned()).unwrap();
        let saved = self.ask("save_panel_export", saving(token));
        self.asked.recv_timeout(WAIT).unwrap();
        saved
    }

    /// Presses Save, runs `meanwhile` while the picker is open, then picks a free name.
    fn save_while(&self, token: &str, meanwhile: impl FnOnce()) -> (Value, PathBuf) {
        let target = self.folder.path().join("queued.png");
        let window = &self.window;
        let outcome = thread::scope(|scope| {
            let save =
                scope.spawn(move || invoke(window, "save_panel_export", saving(token)).unwrap());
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

    fn treat_adult_series(&self, treatment: AdultTreatment) {
        let content = AdultContent {
            treatment,
            ..AdultContent::default()
        };
        let library = self.library();
        tauri::async_runtime::block_on(library.set_adult_content(content)).unwrap();
    }

    fn blur_adult_series(&self) {
        self.treat_adult_series(AdultTreatment::Blur);
    }

    fn hide_adult_series(&self) {
        self.treat_adult_series(AdultTreatment::Hide);
    }

    fn veil_the_book(&self) {
        self.blur_adult_series();
        self.mark_series_adult();
    }

    fn choose_another_order(&self) {
        let library = self.library();
        let listing = LibraryListing::default();
        tauri::async_runtime::block_on(library.set_listing(listing)).unwrap();
    }

    fn start_reading(&self) {
        let book = serde_json::from_value(self.close["id"].clone()).unwrap();
        let library = self.library();
        tauri::async_runtime::block_on(library.reading_restored(
            book,
            0,
            UtcOffset::UTC,
            ReadingArrival::Opened,
        ))
        .unwrap();
    }

    /// Writes as the picker or the share sheet takes the app's place, which always saves where reading stopped.
    fn put_the_app_away(&self) {
        tauri::async_runtime::block_on(self.library().put_away()).unwrap();
    }

    fn mark_series_adult(&self) {
        let library = self.library();
        tauri::async_runtime::block_on(library.edit_series_details(self.series, marked_adult()))
            .unwrap();
    }

    fn unmark_series(&self) {
        let library = self.library();
        tauri::async_runtime::block_on(library.edit_series_details(self.series, adult_mark(false)))
            .unwrap();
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

    fn remove(&self, target: RemovalTarget) {
        let library = self.library();
        let targets = [target];
        let removal = library.remove_from_library(&targets, FileFate::<NoDisposal>::Keep);
        let removed = tauri::async_runtime::block_on(removal).unwrap();
        assert_eq!(removed.removed_books, 1);
    }

    fn remove_the_series(&self) {
        self.remove(RemovalTarget::Series { id: self.series });
    }

    fn remove_the_book(&self) {
        let id = serde_json::from_value(self.close["id"].clone()).unwrap();
        self.remove(RemovalTarget::Book { id });
    }

    fn remove_the_folder(&self) {
        let library = self.library();
        tauri::async_runtime::block_on(async {
            let folders = library.folders(None).await.unwrap().folders;
            let mut linked = folders
                .iter()
                .filter(|folder| folder.kind != FolderKind::Home);
            library.remove_folder(linked.next().unwrap().id).await
        })
        .unwrap();
    }

    fn delete_the_files(&self) {
        self.add_another_series();
        std::fs::remove_dir_all(self.in_the_folder("Series")).unwrap();
        self.rescan();
    }

    fn in_the_folder(&self, place: &str) -> PathBuf {
        self.folder.path().join("library").join(place)
    }

    fn rescan(&self) -> Vec<RescanOutcome> {
        let library = self.library();
        let scanned = tauri::async_runtime::block_on(library.rescan_folders()).unwrap();
        scanned.into_iter().map(|scan| scan.outcome).collect()
    }

    fn whole_page(&self, turn: &str) -> Value {
        let mut request = self.request.clone();
        for key in ["x", "y"] {
            request[key] = json!(0);
        }
        request["width"] = request["pageWidth"].clone();
        request["height"] = request["pageHeight"].clone();
        request["turn"] = json!(turn);
        request
    }

    /// The crop as the engine makes it for this turn, without the command in between.
    fn crop_by_the_engine(&self, request: &Value, turn: CropTurn) -> PanelPng {
        let mut source: PagePanelCropRequest =
            serde_json::from_value::<PanelPreviewRequest>(request.clone())
                .unwrap()
                .into();
        source.crop.turn = turn;
        let router = self.app.state::<ResourceRouter>();
        tauri::async_runtime::block_on(router.crop_panel(&self.library(), source))
            .unwrap()
            .unwrap()
    }

    fn share(&self, request: &Value) -> Value {
        let token = self.token_for(request);
        self.ask("share_panel_export", json!({ "token": token }))
    }

    fn times_shares_were_ended(&self) -> usize {
        let receivers = self.app.state::<Receivers>();
        receivers.shares_ended.load(Ordering::Relaxed)
    }

    fn books_watched(&self) -> usize {
        let previews = self.app.state::<Arc<PanelPreviews>>();
        let books = AtomicUsize::new(0);
        let _ = previews.follow_veils(
            |_| {
                books.fetch_add(1, Ordering::Relaxed);
                Some(Veil::Shown)
            },
            || (),
        );
        books.into_inner()
    }

    /// Forgets what only the process knew, as when Android ends it with its shares still open.
    fn end_the_process(&self) {
        self.app.state::<Arc<PanelPreviews>>().hide();
        self.choose_another_order();
    }

    fn start_again(&self) {
        tauri::async_runtime::block_on(super::watch_or_end_left_over_shares(self.app.handle()));
    }

    /// Opens the first book of a series in place of the last one, and answers with a crop of its first page.
    fn open_series(&self, series: SeriesId) -> Value {
        let library = self.library();
        let router = self.app.state::<ResourceRouter>();
        tauri::async_runtime::block_on(async {
            crop_in(&library, &router, series).await.unwrap().0
        })
    }

    /// Opens a file the library does not hold, and answers with a crop of its first page.
    fn open_a_file_outside(&self) -> Value {
        let page = ArchiveEntry {
            name: "001.png".to_owned(),
            bytes: page_png(12, 0, PageShape::Portrait).unwrap(),
        };
        let file = cbz(&[page], Compression::Stored).unwrap();
        self.folder.write("elsewhere/Outside.cbz", &file);
        let path = self.folder.path().join("elsewhere/Outside.cbz");
        let library = self.library();
        let router = self.app.state::<ResourceRouter>();
        tauri::async_runtime::block_on(async {
            let file = library.open_file(path).await.unwrap();
            assert!(!file.is_in_library);
            crop_of(&library, &router, file.book).await.unwrap().0
        })
    }

    fn add_another_series(&self) -> SeriesId {
        let page = page_png(11, 0, PageShape::Portrait).unwrap();
        self.folder.write("library/Another/Volume/001.png", &page);
        self.series_scanned_in()
    }

    /// Scans the folder and answers with the series it holds beside the first.
    fn series_scanned_in(&self) -> SeriesId {
        let library = self.library();
        tauri::async_runtime::block_on(async {
            library.rescan_folders().await.unwrap();
            let listed = library
                .series(LibraryListing::default(), None)
                .await
                .unwrap();
            let mut others = listed.series.iter().map(|series| series.id);
            others.find(|series| *series != self.series).unwrap()
        })
    }

    /// Saves a reviewed crop over an older picture and runs `meanwhile` once its bytes are written, before the save is allowed to stand.
    fn write_while(&self, meanwhile: impl FnOnce(&Self)) -> (PanelExportOutcome, PathBuf) {
        let token = self.token();
        let previews = self.app.state::<Arc<PanelPreviews>>();
        let preview = previews.live(&token).unwrap();
        let target = self.folder.path().join("under way.png");
        std::fs::write(&target, OLDER).unwrap();
        let (landed, has_landed) = mpsc::channel();
        let (release, released) = mpsc::channel();
        let held = self.app.state::<HeldAsItsBytesLand>();
        *held.0.lock().unwrap() = Some((landed, released));
        let save = desktop::save(self.app.handle(), target.clone(), preview);
        let outcome = thread::scope(|scope| {
            let save = scope.spawn(|| tauri::async_runtime::block_on(save));
            has_landed.recv_timeout(WAIT).unwrap();
            meanwhile(self);
            release.send(()).unwrap();
            save.join().unwrap()
        });
        let outcome = outcome.map_or_else(|refused| refused, |_| PanelExportOutcome::Saved);
        (outcome, target)
    }
}

#[test]
fn a_save_under_way_is_undone_once_the_setting_veils_the_book() {
    let reader = Reader::open("panel-veil-setting");
    reader.mark_series_adult();

    let (outcome, target) = reader.write_while(Reader::blur_adult_series);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert_eq!(std::fs::read(&target).unwrap(), OLDER);
}

#[test]
fn a_save_under_way_is_undone_once_its_details_veil_the_book() {
    let reader = Reader::open("panel-veil-details");
    reader.blur_adult_series();

    let (outcome, target) = reader.write_while(Reader::mark_series_adult);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert_eq!(std::fs::read(&target).unwrap(), OLDER);
}

#[test]
fn a_save_under_way_is_undone_once_a_scan_veils_the_book() {
    let reader = Reader::open("panel-veil-scan");
    reader.blur_adult_series();

    let (outcome, target) = reader.write_while(Reader::scan_in_an_adult_volume);

    assert_eq!(outcome, PanelExportOutcome::Expired);
    assert_eq!(std::fs::read(&target).unwrap(), OLDER);
}

#[test]
fn a_save_under_way_stands_through_a_write_that_veils_nothing() {
    let reader = Reader::open("panel-veil-nothing");

    let (outcome, target) = reader.write_while(Reader::blur_adult_series);

    assert_eq!(outcome, PanelExportOutcome::Saved);
    assert_ne!(std::fs::read(&target).unwrap(), OLDER);
}

#[test]
fn a_crop_of_a_book_already_veiled_is_saved_after_an_unrelated_write() {
    let reader = Reader::open("panel-veiled-write");
    reader.veil_the_book();
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || reader.choose_another_order());

    assert_eq!(outcome, "saved");
    assert!(target.exists());
}

#[test]
fn a_crop_of_a_book_already_veiled_is_saved_after_the_picker_puts_the_app_away() {
    let reader = Reader::open("panel-veiled-put-away");
    reader.veil_the_book();
    reader.start_reading();
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || reader.put_the_app_away());

    assert_eq!(outcome, "saved");
    assert!(target.exists());
}

#[test]
fn a_crop_is_refused_when_its_book_is_veiled_as_it_starts() {
    let reader = Reader::open("panel-veiled-starting");
    reader.blur_adult_series();
    let marked = reader.app.state::<MarkedAsACropStarts>();
    *marked.0.lock().unwrap() = Some(reader.series);

    let kinds = [(); 2].map(|()| reader.preview(&reader.request)["kind"].clone());

    assert_eq!(kinds, ["expired", "ready"]);
}

#[test]
fn a_share_is_ended_once_its_book_is_veiled_and_not_before() {
    let reader = Reader::open("panel-share-veil");
    assert_eq!(reader.share(&reader.request), "shared");

    reader.blur_adult_series();
    let before = reader.times_shares_were_ended();
    reader.mark_series_adult();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_share_outlives_a_crop_of_another_book_already_veiled() {
    let reader = Reader::open("panel-share-another-veiled");
    let another = reader.add_another_series();
    assert_eq!(reader.share(&reader.open_series(another)), "shared");
    reader.veil_the_book();
    let request = reader.open_series(reader.series);
    let token = reader.token_for(&request);

    let (outcome, _) = reader.save_while(&token, || {
        reader.choose_another_order();
        reader.put_the_app_away();
    });

    assert_eq!(outcome, "saved");
    assert_eq!(reader.times_shares_were_ended(), 0);
    assert_eq!(reader.books_watched(), 1);
}

#[test]
fn a_share_from_a_book_already_veiled_outlives_unrelated_writes() {
    let reader = Reader::open("panel-share-veiled");
    reader.veil_the_book();
    reader.start_reading();
    assert_eq!(reader.share(&reader.request), "shared");

    reader.put_the_app_away();
    reader.choose_another_order();

    assert_eq!(reader.times_shares_were_ended(), 0);
}

#[test]
fn a_share_from_a_blurred_book_is_ended_once_the_book_is_hidden() {
    let reader = Reader::open("panel-share-blurred-hidden");
    reader.veil_the_book();
    assert_eq!(reader.share(&reader.request), "shared");

    reader.choose_another_order();
    let before = reader.times_shares_were_ended();
    reader.hide_adult_series();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_share_from_a_hidden_book_outlives_the_book_being_blurred_instead() {
    let reader = Reader::open("panel-share-hidden-blurred");
    reader.mark_series_adult();
    reader.hide_adult_series();
    assert_eq!(reader.share(&reader.request), "shared");

    reader.blur_adult_series();
    let once_blurred = reader.times_shares_were_ended();
    reader.hide_adult_series();

    assert_eq!([once_blurred, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_share_from_a_blurred_book_is_ended_once_the_book_was_shown_and_is_blurred_again() {
    let reader = Reader::open("panel-share-unmarked-marked");
    reader.veil_the_book();
    assert_eq!(reader.share(&reader.request), "shared");

    reader.unmark_series();
    let once_shown = reader.times_shares_were_ended();
    reader.mark_series_adult();

    assert_eq!([once_shown, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_queued_save_from_a_blurred_book_writes_nothing_once_the_book_is_hidden() {
    let reader = Reader::open("panel-queued-blurred-hidden");
    reader.veil_the_book();
    let token = reader.token();

    let (outcome, target) = reader.save_while(&token, || reader.hide_adult_series());

    assert_eq!(outcome, "expired");
    assert!(!target.exists());
}

type Change = fn(&Reader);

type IsNoticed = fn(&RescanOutcome) -> bool;

const REMOVALS: [(&str, Change); 4] = [
    ("panel-gone-series", Reader::remove_the_series),
    ("panel-gone-book", Reader::remove_the_book),
    ("panel-gone-folder", Reader::remove_the_folder),
    ("panel-gone-files", Reader::delete_the_files),
];

#[test]
fn a_share_is_ended_once_its_book_leaves_the_library() {
    for (name, remove) in REMOVALS {
        let reader = Reader::open(name);
        assert_eq!(reader.share(&reader.request), "shared");

        remove(&reader);

        assert_eq!(reader.times_shares_were_ended(), 1, "{name}");
    }
}

#[test]
fn a_share_from_a_hidden_book_is_ended_once_the_book_leaves_the_library() {
    let reader = Reader::open("panel-gone-hidden");
    reader.mark_series_adult();
    reader.hide_adult_series();
    assert_eq!(reader.share(&reader.request), "shared");

    reader.remove_the_book();

    assert_eq!(reader.times_shares_were_ended(), 1);
}

#[test]
fn a_left_over_share_whose_book_left_the_library_as_the_process_ended_is_ended_at_the_next_start() {
    for (name, remove) in REMOVALS {
        let reader = Reader::open(name);
        assert_eq!(reader.share(&reader.request), "shared");
        reader.end_the_process();
        remove(&reader);
        let before = reader.times_shares_were_ended();

        reader.start_again();

        let ended = [before, reader.times_shares_were_ended()];
        assert_eq!(ended, [0, 1], "{name}");
    }
}

/// Changes on disk that leave the shared book in the library, each with what the scan after it says of its folder.
const UPHEAVALS: [(&str, Change, IsNoticed); 3] = [
    (
        "panel-kept-renamed",
        |reader| {
            let series = reader.in_the_folder("Series");
            std::fs::rename(series, reader.in_the_folder("Renamed")).unwrap();
        },
        |outcome| matches!(outcome, RescanOutcome::Rescanned(changes) if changes.moved == Some(1)),
    ),
    (
        "panel-kept-moved",
        |reader| {
            reader.add_another_series();
            let volume = reader.in_the_folder("Series/Volume");
            std::fs::rename(volume, reader.in_the_folder("Another/Volume 2")).unwrap();
        },
        |outcome| matches!(outcome, RescanOutcome::Rescanned(changes) if changes.moved == Some(1)),
    ),
    (
        "panel-kept-away",
        |reader| {
            let away = reader.folder.path().join("away");
            std::fs::rename(reader.in_the_folder(""), away).unwrap();
        },
        |outcome| *outcome == RescanOutcome::Unreachable,
    ),
];

#[test]
fn a_share_outlives_a_scan_that_keeps_its_book() {
    for (name, change, is_noticed) in UPHEAVALS {
        let reader = Reader::open(name);
        assert_eq!(reader.share(&reader.request), "shared");

        change(&reader);
        let outcomes = reader.rescan();

        assert!(outcomes.iter().any(is_noticed), "{name}: {outcomes:?}");
        assert_eq!(reader.times_shares_were_ended(), 0, "{name}");
        assert_eq!(reader.books_watched(), 1, "{name}");
    }
}

#[test]
fn a_share_outlives_new_details_in_its_file() {
    let reader = Reader::open("panel-kept-new-details");
    let page = ArchiveEntry {
        name: "001.png".to_owned(),
        bytes: page_png(13, 0, PageShape::Portrait).unwrap(),
    };
    let details = ArchiveEntry {
        name: "ComicInfo.xml".to_owned(),
        bytes: b"<ComicInfo><Writer>Someone Else</Writer></ComicInfo>".to_vec(),
    };
    let boxed = "library/Another/Volume.cbz";
    let plain = cbz(std::slice::from_ref(&page), Compression::Stored).unwrap();
    reader.folder.write(boxed, &plain);
    let request = reader.open_series(reader.series_scanned_in());
    assert_eq!(reader.share(&request), "shared");

    let detailed = cbz(&[page, details], Compression::Stored).unwrap();
    reader.folder.write(boxed, &detailed);
    let outcomes = reader.rescan();

    let is_updated = |outcome| matches!(outcome, &RescanOutcome::Rescanned(changes) if changes.updated == Some(1));
    assert!(outcomes.iter().any(is_updated), "{outcomes:?}");
    assert_eq!(reader.times_shares_were_ended(), 0);
    assert_eq!(reader.books_watched(), 1);
}

#[test]
fn a_left_over_share_outlives_a_scan_that_kept_its_book_as_the_process_ended() {
    for (name, change, is_noticed) in UPHEAVALS {
        let reader = Reader::open(name);
        assert_eq!(reader.share(&reader.request), "shared");
        reader.end_the_process();
        change(&reader);
        let outcomes = reader.rescan();

        reader.start_again();

        assert!(outcomes.iter().any(is_noticed), "{name}: {outcomes:?}");
        assert_eq!(reader.times_shares_were_ended(), 0, "{name}");
        assert_eq!(reader.books_watched(), 1, "{name}");
    }
}

#[test]
fn a_share_from_a_file_opened_outside_the_library_outlives_unrelated_writes_and_a_restart() {
    let reader = Reader::open("panel-share-outside");
    let request = reader.open_a_file_outside();
    assert_eq!(reader.share(&request), "shared");

    reader.veil_the_book();
    reader.remove_the_book();
    reader.end_the_process();
    reader.start_again();
    reader.choose_another_order();

    assert_eq!(reader.times_shares_were_ended(), 0);
    assert_eq!(reader.books_watched(), 1);
}

#[test]
fn a_share_left_over_from_an_earlier_process_is_ended_once_its_book_is_veiled_and_not_before() {
    let reader = Reader::open("panel-left-over-veil");
    assert_eq!(reader.share(&reader.request), "shared");
    reader.end_the_process();

    reader.start_again();
    reader.blur_adult_series();
    let before = reader.times_shares_were_ended();
    reader.mark_series_adult();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_left_over_share_from_a_blurred_book_is_ended_once_the_book_is_hidden_and_not_before() {
    let reader = Reader::open("panel-left-over-blurred");
    reader.veil_the_book();
    assert_eq!(reader.share(&reader.request), "shared");
    reader.end_the_process();

    reader.start_again();
    reader.choose_another_order();
    let before = reader.times_shares_were_ended();
    reader.hide_adult_series();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_left_over_share_whose_book_was_veiled_as_the_process_ended_is_ended_at_the_next_start() {
    let reader = Reader::open("panel-left-over-late");
    assert_eq!(reader.share(&reader.request), "shared");
    reader.end_the_process();
    reader.veil_the_book();
    let before = reader.times_shares_were_ended();

    reader.start_again();

    assert_eq!([before, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_left_over_share_is_ended_once_its_book_was_shown_and_is_blurred_again() {
    let reader = Reader::open("panel-left-over-again");
    reader.veil_the_book();
    assert_eq!(reader.share(&reader.request), "shared");
    reader.unmark_series();
    reader.end_the_process();

    reader.start_again();
    let once_shown = reader.times_shares_were_ended();
    reader.mark_series_adult();

    assert_eq!([once_shown, reader.times_shares_were_ended()], [0, 1]);
}

#[test]
fn a_left_over_share_whose_book_is_not_known_is_ended() {
    let ended = [None, Some("not a book".to_owned())].map(|kept| {
        let reader = Reader::open("panel-left-over-unknown");
        assert_eq!(reader.share(&reader.request), "shared");
        reader.end_the_process();
        *reader.app.state::<Receivers>().kept.lock().unwrap() = vec![kept];

        reader.start_again();

        reader.times_shares_were_ended()
    });

    assert_eq!(ended, [1, 1]);
}

#[test]
fn a_start_with_no_share_left_over_ends_nothing_and_watches_nothing() {
    let reader = Reader::open("panel-left-over-none");

    reader.start_again();

    assert_eq!(reader.times_shares_were_ended(), 0);
    assert_eq!(reader.books_watched(), 0);
}

#[test]
fn a_share_no_app_was_given_leaves_no_book_watched() {
    let reader = Reader::open("panel-share-failed");
    let watched = [
        PanelExportOutcome::Expired,
        PanelExportOutcome::TooManyShares,
        PanelExportOutcome::Failed,
    ]
    .map(|refused| {
        *reader.app.state::<Receivers>().answer.lock().unwrap() = refused;
        let token = reader.token();
        reader.ask("share_panel_export", json!({ "token": token }));
        reader.ask("discard_panel_export", json!({ "token": token }));
        reader.books_watched()
    });

    assert_eq!(watched, [0, 0, 0]);
}

#[test]
fn a_share_is_ended_once_screenshot_mode_turns_on() {
    let reader = Reader::open("panel-share-screenshot-mode");
    assert_eq!(reader.share(&reader.request), "shared");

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
    assert_eq!(std::fs::read(&target).unwrap(), OLDER);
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
    assert_eq!(reader.preview(&reader.request)["kind"], "expired");
    reader.ask("set_screenshot_mode", json!({ "on": false }));
    assert_eq!(reader.preview(&reader.request)["kind"], "ready");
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
    let preview = reader.preview(&reader.request);
    let token = preview["token"].as_str().unwrap();
    let shown = STANDARD
        .decode(preview["pngBase64"].as_str().unwrap())
        .unwrap();
    let target = reader.folder.path().join("saved.png");

    assert_eq!(reader.save_as(token, &target), "saved");

    assert_eq!(std::fs::read(&target).unwrap(), shown);
    assert_eq!(reader.ask("save_panel_export", saving(token)), "expired");
    assert_eq!(
        std::fs::read(reader.folder.path().join(BOOK_PAGE)).unwrap(),
        original
    );
}

const TURNS: [(&str, CropTurn); 4] = [
    ("upright", CropTurn::Upright),
    ("quarter", CropTurn::Quarter),
    ("half", CropTurn::Half),
    ("threeQuarters", CropTurn::ThreeQuarters),
];

#[test]
fn saves_the_reviewed_bytes_of_a_turned_page_under_the_same_name() {
    let reader = Reader::open("panel-turned-bytes");
    let mut pictures = HashSet::new();

    for (turn, core_turn) in TURNS {
        let request = reader.whole_page(turn);
        let preview = reader.preview(&request);
        let shown = STANDARD
            .decode(preview["pngBase64"].as_str().unwrap())
            .unwrap();
        let target = reader.folder.path().join(format!("{turn}.png"));
        reader.answer.blocking_send(target.clone()).unwrap();
        let token = preview["token"].as_str().unwrap();

        assert_eq!(reader.ask("save_panel_export", saving(token)), "saved");

        let proposed = reader.asked.recv_timeout(WAIT).unwrap();
        assert_eq!(proposed, "Series Volume p1.png");
        assert_eq!(std::fs::read(&target).unwrap(), shown);
        assert_eq!(shown, reader.crop_by_the_engine(&request, core_turn).whole);
        pictures.insert(shown);
    }

    assert_eq!(pictures.len(), TURNS.len());
}

#[test]
fn saves_a_whole_large_page_at_its_own_size_after_showing_a_smaller_picture_of_it() {
    let page = strip_jpeg(4000, 6000).unwrap();
    let reader = Reader::open_page("panel-large-page", &page);
    let request = reader.whole_page("upright");
    let target = reader.folder.path().join("whole.png");

    let preview = reader.preview(&request);
    let saved = reader.save_as(preview["token"].as_str().unwrap(), &target);

    assert_eq!(saved, "saved");
    let shown = STANDARD
        .decode(preview["pngBase64"].as_str().unwrap())
        .unwrap();
    let whole = reader.crop_by_the_engine(&request, CropTurn::Upright);
    assert_eq!(Some(shown), whole.smaller);
    let is_whole = std::fs::read(&target).unwrap() == whole.whole;
    assert!(is_whole, "the saved file is not the whole page");
}

#[test]
fn refuses_a_crop_that_does_not_say_one_of_the_four_turns() {
    let reader = Reader::open("panel-turn-refused");
    let turns = [
        json!("sideways"),
        json!(90),
        Value::Null,
        json!("Quarter"),
        json!(""),
    ];
    let requests = turns.map(|turn| {
        let mut request = reader.request.clone();
        request["turn"] = turn;
        request
    });
    let mut unsaid = reader.request.clone();
    unsaid.as_object_mut().unwrap().remove("turn");

    for request in requests.iter().chain([&unsaid]) {
        let refused = invoke(
            &reader.window,
            "preview_panel_export",
            json!({ "request": request }),
        );

        let reason = refused.expect_err("a preview of a page turned no known way");
        assert!(
            reason.contains("invalid args `request`"),
            "{request} was refused with {reason}"
        );
    }
}

#[test]
fn a_crop_reviewed_at_one_angle_is_gone_once_another_angle_is_reviewed() {
    let reader = Reader::open("panel-turned-between");
    let mut turned = reader.request.clone();
    turned["turn"] = json!("quarter");
    let upright = reader.token();
    let reviewed = reader.preview(&turned);
    let shown = STANDARD
        .decode(reviewed["pngBase64"].as_str().unwrap())
        .unwrap();
    let target = reader.folder.path().join("turned.png");

    let stale = reader.ask("save_panel_export", saving(&upright));
    let saved = reader.save_as(reviewed["token"].as_str().unwrap(), &target);

    assert_eq!([stale, saved], ["expired", "saved"]);
    assert_eq!(std::fs::read(&target).unwrap(), shown);
}

#[test]
fn proposes_a_name_that_says_what_the_picture_is_unless_the_book_is_veiled() {
    let reader = Reader::open("panel-proposed-name");
    let target = reader.folder.path().join("saved.png");
    let mut proposed = Vec::new();
    for is_veiled in [false, true] {
        if is_veiled {
            reader.mark_series_adult();
            reader.blur_adult_series();
        }
        let token = reader.token();
        reader.answer.blocking_send(target.clone()).unwrap();
        reader.ask("save_panel_export", saving(&token));
        proposed.push(reader.asked.recv_timeout(WAIT).unwrap());
        assert_eq!(reader.share(&reader.request), "shared");
    }

    let expected = ["Series Volume p1.png", PLAIN_PANEL_FILE_NAME];
    assert_eq!(proposed, expected);
    let receivers = reader.app.state::<Receivers>();
    assert_eq!(*receivers.named.lock().unwrap(), expected);
}

#[test]
fn a_save_over_a_file_the_reader_chose_replaces_it() {
    let reader = Reader::open("panel-replaced");
    let preview = reader.preview(&reader.request);
    let shown = STANDARD
        .decode(preview["pngBase64"].as_str().unwrap())
        .unwrap();
    let occupied = reader.folder.path().join("taken.png");
    std::fs::write(&occupied, OLDER).unwrap();

    let saved = reader.save_as(preview["token"].as_str().unwrap(), &occupied);

    assert_eq!(saved, "saved");
    assert_eq!(std::fs::read(&occupied).unwrap(), shown);
}

#[test]
fn a_save_that_could_not_take_its_place_keeps_the_preview_to_try_again() {
    let reader = Reader::open("panel-place-taken");
    let token = reader.token();
    let folder = reader.folder.path().join("a folder.png");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(folder.join("kept.png"), OLDER).unwrap();

    let failed = reader.save_as(&token, &folder);
    let retried = reader.save_as(&token, &reader.folder.path().join("free.png"));

    assert_eq!([failed, retried], ["failed", "saved"]);
}

/// Saves through the command itself and answers with whether the target existed at each word that writing had begun.
fn save_noting_the_writing(reader: &Reader, is_cancelled: bool) -> (PanelExportOutcome, Vec<bool>) {
    let target = reader.folder.path().join("written.png");
    let token = reader.token();
    let told = Arc::new(Mutex::new(Vec::new()));
    let (noted, watched) = (Arc::clone(&told), target.clone());
    let on_writing = Channel::new(move |_| {
        noted.lock().unwrap().push(watched.exists());
        Ok(())
    });
    let save = super::save_panel_export(reader.window.as_ref().window(), token.clone(), on_writing);
    let outcome = thread::scope(|scope| {
        let save = scope.spawn(|| tauri::async_runtime::block_on(save));
        reader.asked.recv_timeout(WAIT).unwrap();
        assert_eq!(*told.lock().unwrap(), [false; 0]);
        if is_cancelled {
            reader.ask("discard_panel_export", json!({ "token": token }));
        }
        reader.answer.blocking_send(target).unwrap();
        save.join().unwrap().unwrap()
    });
    let told = told.lock().unwrap().clone();
    (outcome, told)
}

#[test]
fn says_a_save_is_being_written_once_its_place_is_picked_and_the_preview_still_stands() {
    let reader = Reader::open("panel-writing-begun");
    reader.app.manage(LosesTheOldFileFirst);

    let told = [false, true].map(|is_cancelled| save_noting_the_writing(&reader, is_cancelled));

    assert_eq!(
        told,
        [
            (PanelExportOutcome::Saved, vec![false]),
            (PanelExportOutcome::Expired, vec![])
        ]
    );
}

#[test]
fn a_save_that_keeps_the_old_file_until_the_new_one_is_whole_can_be_left_at_any_time() {
    let reader = Reader::open("panel-writing-unsaid");

    let told = save_noting_the_writing(&reader, false);

    assert_eq!(told, (PanelExportOutcome::Saved, vec![]));
}

#[test]
fn a_panel_saved_into_the_library_folder_adds_no_book_to_it() {
    let reader = Reader::open("panel-in-the-library");
    let target = reader.in_the_folder("Sample Series 01 p1.png");

    let saved = reader.save_as(&reader.token(), &target);

    assert_eq!(saved, json!("saved"));
    assert!(target.exists());
    let scanned = reader.rescan();
    let unchanged = RescanOutcome::Rescanned(FileChanges::default());
    assert!(!scanned.is_empty());
    assert!(
        scanned.iter().all(|outcome| *outcome == unchanged),
        "{scanned:?}"
    );
}

#[test]
fn a_smaller_area_is_asked_for_only_where_one_can_be_chosen_and_helps() {
    let page = PanelCropSize {
        width: 40,
        height: 60,
    };
    let crop = |height| PanelCrop {
        rect: PanelRect {
            x: 0,
            y: 0,
            width: 40,
            height,
        },
        page_size: page,
        turn: CropTurn::Upright,
    };
    let picture = PagePanelCropError::Crop(PanelCropError::PictureTooLarge);
    let stored = PagePanelCropError::Crop(PanelCropError::Imaging(ImagingError::TooLarge {
        size: page,
        bytes: 2,
        limit: 1,
    }));

    assert!(matches!(
        refusal(&picture, crop(30)),
        Some(PanelPreview::AreaTooLarge)
    ));
    for (error, height) in [(&picture, 60), (&stored, 30), (&stored, 60)] {
        assert!(matches!(
            refusal(error, crop(height)),
            Some(PanelPreview::TooLarge)
        ));
    }
}
