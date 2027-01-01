#[cfg(target_os = "android")]
mod android;
#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "ios")]
mod ios;

use std::io::Read;

use omnileaf_engine::{CoverPick, PickedPicture, ResourceRouter, describe_error};
use serde::Serialize;
use specta::Type;
use tauri::{Window, Wry};

use crate::ipc_error::IpcError;
#[cfg(target_os = "android")]
use android as platform;
#[cfg(target_os = "android")]
pub(crate) use android::plugin;
#[cfg(desktop)]
use desktop as platform;
#[cfg(target_os = "ios")]
use ios as platform;

/// What came of asking a person for a picture to show a series by.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum CoverPicturePick {
    Cancelled,
    /// The file is no JPEG, PNG or WebP picture, is too large or couldn't be read.
    CannotBeOpened,
    Picked {
        picture: PickedPicture,
    },
}

/// What the system's picker answered, with the file already open.
#[cfg_attr(
    target_os = "ios",
    expect(dead_code, reason = "iOS offers no picker for a cover yet")
)]
enum Answer<File> {
    Cancelled,
    CannotBeOpened,
    Opened(File),
}

pub(crate) async fn pick(
    window: &Window<Wry>,
    router: &ResourceRouter,
) -> Result<CoverPicturePick, IpcError> {
    let pick = router.begin_cover_pick();
    answered(router, pick, platform::pick(window).await?).await
}

/// Keeps the picture picked before when none was picked now, and lets go of it otherwise, whatever comes of the new one.
async fn answered<File: Read + Send + 'static>(
    router: &ResourceRouter,
    pick: CoverPick,
    answer: Answer<File>,
) -> Result<CoverPicturePick, IpcError> {
    match answer {
        Answer::Cancelled => Ok(CoverPicturePick::Cancelled),
        Answer::CannotBeOpened => {
            router.replace_cover_picture(pick);
            Ok(CoverPicturePick::CannotBeOpened)
        }
        Answer::Opened(file) => hold(router, pick, file).await,
    }
}

async fn hold(
    router: &ResourceRouter,
    pick: CoverPick,
    file: impl Read + Send + 'static,
) -> Result<CoverPicturePick, IpcError> {
    match router.hold_cover_picture(pick, file).await {
        Ok(picture) => Ok(CoverPicturePick::Picked { picture }),
        Err(error) if error.is_unusable_picture() => {
            tracing::warn!(error = %describe_error(&error), "open a picture picked for a cover");
            Ok(CoverPicturePick::CannotBeOpened)
        }
        Err(error) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use omnileaf_engine::{Library, LibraryListing, SeriesBookListing, SystemClock};
    use omnileaf_testkit::{PageShape, ScratchFolder, page_png};
    use serde_json::{Value, json};
    use tauri::{
        App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
        http::HeaderMap,
        ipc::{CallbackFn, InvokeBody},
        test::{
            INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets,
        },
        webview::InvokeRequest,
    };

    use super::*;
    use crate::{commands, main_window};

    fn picture() -> Vec<u8> {
        page_png(7, 0, PageShape::Portrait).unwrap()
    }

    async fn picked(router: &ResourceRouter) -> Value {
        let pick = hold(router, router.begin_cover_pick(), Cursor::new(picture()))
            .await
            .unwrap();
        serde_json::to_value(pick).unwrap()
    }

    struct Page {
        window: WebviewWindow<MockRuntime>,
        app: App<MockRuntime>,
        series: Value,
        book: Value,
        _folder: ScratchFolder,
    }

    impl Page {
        async fn open(name: &str) -> Self {
            let folder = ScratchFolder::new(name);
            folder.write("library/Sample Series 01/v01/001.png", &picture());
            let library = Library::open(folder.path().join("home"), SystemClock)
                .await
                .unwrap();
            library
                .add_folder(folder.path().join("library"))
                .await
                .unwrap();
            let listed = library
                .series(LibraryListing::default(), None)
                .await
                .unwrap();
            let series = listed.series[0].id;
            let books = library
                .series_books(series, SeriesBookListing::default(), None)
                .await
                .unwrap();
            let router = ResourceRouter::open(&folder.path().join("cache")).unwrap();
            let app = mock_builder()
                .manage(library)
                .manage(router)
                .invoke_handler(tauri::generate_handler![
                    commands::change_series_cover,
                    commands::cover_pages,
                    commands::forget_cover_picture,
                ])
                .build(mock_context(noop_assets()))
                .unwrap();
            let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
                .build()
                .unwrap();
            Self {
                window,
                app,
                series: json!(series),
                book: json!(books.books[0].id),
                _folder: folder,
            }
        }

        fn ask(&self, command: &str, arguments: Value) -> Result<Value, Value> {
            get_ipc_response(
                &self.window,
                InvokeRequest {
                    cmd: command.to_owned(),
                    callback: CallbackFn(0),
                    error: CallbackFn(1),
                    url: self.window.url().unwrap(),
                    body: InvokeBody::Json(arguments),
                    headers: HeaderMap::new(),
                    invoke_key: INVOKE_KEY.to_owned(),
                },
            )
            .map(|answer| answer.deserialize().unwrap())
        }

        fn change(&self, cover: &Value) -> Result<Value, Value> {
            self.ask(
                "change_series_cover",
                json!({ "series": self.series, "cover": cover }),
            )
        }

        fn router(&self) -> tauri::State<'_, ResourceRouter> {
            self.app.state()
        }
    }

    fn of_picture(pick: &Value) -> Value {
        json!({
            "kind": "picture",
            "picture": pick["picture"]["path"],
            "placement": { "left": 0, "top": 0, "width": 900_000 },
        })
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn tells_the_interface_of_a_picture_by_its_path_and_size_alone() {
        let page = Page::open("cover-picture-told").await;

        let pick = picked(&page.router()).await;
        let (router, text) = (page.router(), Cursor::new(b"a text".to_vec()));
        let unusable = hold(&router, router.begin_cover_pick(), text).await;

        let (width, height) = (PageShape::Portrait.width(), PageShape::Portrait.height());
        let path = pick["picture"]["path"].clone();
        assert!(path.as_str().unwrap().starts_with("picked/v1/"));
        assert_eq!(
            pick,
            json!({ "kind": "picked", "picture": { "path": path, "width": width, "height": height } })
        );
        assert_eq!(unusable, Ok(CoverPicturePick::CannotBeOpened));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn keeps_the_picture_picked_before_only_while_no_other_is_picked() {
        let page = Page::open("cover-picture-again").await;
        let router = page.router();
        let first = picked(&router).await;
        let answer =
            |answer: Answer<Cursor<Vec<u8>>>| answered(&router, router.begin_cover_pick(), answer);

        let cancelled = answer(Answer::Cancelled).await;
        let after_cancelling = page.change(&of_picture(&first));
        let second = picked(&router).await;
        let unopened = answer(Answer::CannotBeOpened).await;
        let after_another = page.change(&of_picture(&second));

        assert_eq!(cancelled, Ok(CoverPicturePick::Cancelled));
        assert!(after_cancelling.unwrap().is_u64());
        assert_eq!(unopened, Ok(CoverPicturePick::CannotBeOpened));
        assert_eq!(after_another.unwrap_err()["code"], "pickedPictureGone");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn changes_a_cover_to_a_page_or_a_picture_asked_for_over_ipc() {
        let page = Page::open("cover-changed-over-ipc").await;
        let listed = page
            .ask("cover_pages", json!({ "book": page.book }))
            .unwrap();
        let of_page = json!({
            "kind": "page",
            "page": listed["pages"][0]["path"],
            "placement": { "left": 50_000, "top": 0, "width": 900_000 },
        });
        let pick = picked(&page.router()).await;

        let undo = page.change(&of_page).unwrap();
        let again = page.change(&of_page).unwrap();
        let by_picture = page.change(&of_picture(&pick)).unwrap();
        let original = page.change(&json!({ "kind": "original" })).unwrap();

        assert_eq!(listed["kind"], "listed");
        assert!(undo.is_u64() && by_picture.is_u64() && original.is_u64());
        assert_eq!(again, Value::Null);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn lets_go_of_a_picked_picture_when_told_and_when_its_page_ends() {
        let page = Page::open("cover-picture-ended").await;
        let told = picked(&page.router()).await;
        let path = &told["picture"]["path"];
        page.ask("forget_cover_picture", json!({ "picture": path }))
            .unwrap();
        let after_told = page.change(&of_picture(&told));
        let ended = picked(&page.router()).await;
        main_window::end_page(page.app.handle());

        let after_end = page.change(&of_picture(&ended));

        for refused in [after_told, after_end] {
            assert_eq!(refused.unwrap_err()["code"], "pickedPictureGone");
        }
    }
}
