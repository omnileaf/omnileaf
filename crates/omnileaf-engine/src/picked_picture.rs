use std::{
    fmt,
    io::Read,
    str::FromStr,
    sync::{Arc, Mutex, MutexGuard, PoisonError, Weak},
    time::Duration,
};

use omnileaf_imaging::{UprightPicture, draw_upright};
use serde::{Deserialize, Serialize};
use specta::{Type, Types, datatype::DataType};
use tokio::{
    task::spawn_blocking,
    time::{Instant, sleep_until},
};

use crate::{ResourceRouter, SeriesCoverError, device_class::MEBIBYTE, ipc_brand::branded_string};

const PICKED_ROUTE: &str = "picked";
/// Changes whenever a picked picture is served differently.
const PICKED_VERSION: &str = "v1";
const HANDLE_LENGTH: usize = 16;
/// The largest picture that can be picked for a cover.
pub const MAX_PICKED_PICTURE_BYTES: u64 = 64 * MEBIBYTE as u64;
/// How long a picked picture is held when nothing touches it, as long as a backup chosen for a restore.
const KEPT_FOR: Duration = Duration::from_mins(10);
/// A picture already placed, beside the one being placed over it.
const HELD_AT_ONCE: usize = 2;

/// Where the interface finds a picture picked for a cover, relative to the app's `omni` protocol, by a handle that tells nothing of its file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct PickedPicturePath([u8; HANDLE_LENGTH]);

#[derive(Debug, thiserror::Error)]
#[error("read a picked picture's path, which isn't one the library gave out")]
pub struct MalformedPickedPicturePath;

/// A picture picked for a cover and held until it is used, with the size the whole of it has upright.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PickedPicture {
    pub path: PickedPicturePath,
    pub width: u32,
    pub height: u32,
}

/// The pictures picked for a cover, the first picked first, held in memory alone so that no copy of them stays behind.
#[derive(Default)]
pub(crate) struct PickedPictures(Arc<Mutex<Pictures>>);

#[derive(Default)]
struct Pictures {
    held: Vec<Held>,
    pages_ended: u64,
}

/// A pick a page began, whose picture is held only while that page is there.
#[derive(Clone, Copy, Debug)]
pub struct CoverPick {
    pages_ended: u64,
}

struct Held {
    path: PickedPicturePath,
    original: Arc<Vec<u8>>,
    upright: Vec<u8>,
    touched: Instant,
}

impl PickedPicturePath {
    fn new() -> Result<Self, getrandom::Error> {
        let mut handle = [0; HANDLE_LENGTH];
        getrandom::fill(&mut handle)?;
        Ok(Self(handle))
    }
}

impl Pictures {
    /// Leaves room for one more picture, letting go of the first picked first.
    fn leave_room(&mut self) {
        let too_many = (self.held.len() + 1).saturating_sub(HELD_AT_ONCE);
        self.held.drain(..too_many);
    }
}

impl PickedPictures {
    fn begin(&self) -> CoverPick {
        CoverPick {
            pages_ended: self.pictures().pages_ended,
        }
    }

    /// Holds a picture unless the page that picked it is gone, and tells whether it does.
    fn hold(&self, pick: CoverPick, picture: Held) -> bool {
        let path = picture.path;
        {
            let mut pictures = self.pictures();
            if pictures.pages_ended != pick.pages_ended {
                return false;
            }
            pictures.leave_room();
            pictures.held.push(picture);
        }
        tokio::spawn(let_go_once_idle(Arc::downgrade(&self.0), path));
        true
    }

    /// Keeps only the picture picked last unless the page that began the pick is gone, and tells whether it is still there.
    fn make_room(&self, pick: CoverPick) -> bool {
        let mut pictures = self.pictures();
        let is_there = pictures.pages_ended == pick.pages_ended;
        if is_there {
            pictures.leave_room();
        }
        is_there
    }

    fn end_page(&self) {
        let mut pictures = self.pictures();
        pictures.held.clear();
        pictures.pages_ended += 1;
    }

    pub(crate) fn original(&self, path: PickedPicturePath) -> Option<Arc<Vec<u8>>> {
        self.touch(path, |held| Arc::clone(&held.original))
    }

    pub(crate) fn upright(&self, path: PickedPicturePath) -> Option<Vec<u8>> {
        self.touch(path, |held| held.upright.clone())
    }

    pub(crate) fn forget(&self, path: PickedPicturePath) {
        self.pictures().held.retain(|held| held.path != path);
    }

    fn touch<T>(&self, path: PickedPicturePath, read: impl FnOnce(&Held) -> T) -> Option<T> {
        let mut pictures = self.pictures();
        let held = pictures.held.iter_mut().find(|held| held.path == path)?;
        held.touched = Instant::now();
        Some(read(held))
    }

    fn pictures(&self) -> MutexGuard<'_, Pictures> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

async fn let_go_once_idle(pictures: Weak<Mutex<Pictures>>, path: PickedPicturePath) {
    while let Some(until) = pictures.upgrade().and_then(|pictures| {
        let held = &mut pictures.lock().unwrap_or_else(PoisonError::into_inner).held;
        held.retain(|held| held.path != path || held.touched.elapsed() < KEPT_FOR);
        let picture = held.iter().find(|held| held.path == path)?;
        picture.touched.checked_add(KEPT_FOR)
    }) {
        sleep_until(until).await;
    }
}

impl ResourceRouter {
    /// Begins a pick for the page that is there now, before the person is asked for a picture.
    #[must_use]
    pub fn begin_cover_pick(&self) -> CoverPick {
        self.picked_pictures().begin()
    }

    /// Reads a picture picked for a cover and holds it, letting go of all but the one picked before first, so no more than two are ever in memory together.
    #[tracing::instrument(skip_all)]
    pub async fn hold_cover_picture(
        &self,
        pick: CoverPick,
        picture: impl Read + Send + 'static,
    ) -> Result<PickedPicture, SeriesCoverError> {
        if !self.picked_pictures().make_room(pick) {
            return Err(SeriesCoverError::PictureGone);
        }
        let original = Arc::new(spawn_blocking(move || read_whole(picture)).await??);
        let to_draw = Arc::clone(&original);
        let UprightPicture { drawn, whole } = self
            .thumbnails()
            .run(None, move |decodes| {
                let _decoding = decodes.hold();
                draw_upright(&to_draw)
            })
            .await??;
        let path = PickedPicturePath::new()?;
        let picture = Held {
            path,
            original,
            upright: drawn.jpeg,
            touched: Instant::now(),
        };
        if !self.picked_pictures().hold(pick, picture) {
            return Err(SeriesCoverError::PictureGone);
        }
        Ok(PickedPicture {
            path,
            width: whole.width,
            height: whole.height,
        })
    }

    /// Lets go of a picked picture that won't be used after all.
    pub fn forget_cover_picture(&self, picture: PickedPicturePath) {
        self.picked_pictures().forget(picture);
    }

    /// Lets go of whatever pictures a page that is gone had picked, and of the one it is still picking once that comes.
    pub fn forget_cover_pictures(&self) {
        self.picked_pictures().end_page();
    }

    /// Lets go of all but the picture picked before, once another was picked that couldn't be opened.
    pub fn replace_cover_picture(&self, pick: CoverPick) {
        self.picked_pictures().make_room(pick);
    }
}

fn read_whole(picture: impl Read) -> Result<Vec<u8>, SeriesCoverError> {
    let mut bytes = Vec::new();
    picture
        .take(MAX_PICKED_PICTURE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(SeriesCoverError::PictureUnread)?;
    if bytes.len() as u64 > MAX_PICKED_PICTURE_BYTES {
        return Err(SeriesCoverError::PictureTooLarge {
            max: MAX_PICKED_PICTURE_BYTES,
        });
    }
    Ok(bytes)
}

impl fmt::Display for PickedPicturePath {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{PICKED_ROUTE}/{PICKED_VERSION}/")?;
        self.0
            .iter()
            .try_for_each(|byte| write!(formatter, "{byte:02x}"))
    }
}

impl FromStr for PickedPicturePath {
    type Err = MalformedPickedPicturePath;

    fn from_str(text: &str) -> Result<Self, MalformedPickedPicturePath> {
        let [PICKED_ROUTE, PICKED_VERSION, handle] = text.split('/').collect::<Vec<_>>()[..] else {
            return Err(MalformedPickedPicturePath);
        };
        let digit = |digit: u8| match digit {
            b'0'..=b'9' => Ok(digit - b'0'),
            b'a'..=b'f' => Ok(digit - b'a' + 10),
            _ => Err(MalformedPickedPicturePath),
        };
        let (pairs, []) = handle.as_bytes().as_chunks::<2>() else {
            return Err(MalformedPickedPicturePath);
        };
        let bytes = pairs
            .iter()
            .map(|&[high, low]| Ok(digit(high)? << 4 | digit(low)?))
            .collect::<Result<Vec<_>, _>>()?;
        bytes
            .try_into()
            .map(Self)
            .map_err(|_| MalformedPickedPicturePath)
    }
}

impl TryFrom<String> for PickedPicturePath {
    type Error = MalformedPickedPicturePath;

    fn try_from(text: String) -> Result<Self, MalformedPickedPicturePath> {
        text.parse()
    }
}

impl From<PickedPicturePath> for String {
    fn from(path: PickedPicturePath) -> Self {
        path.to_string()
    }
}

impl Type for PickedPicturePath {
    fn definition(types: &mut Types) -> DataType {
        branded_string("PickedPicturePath", types)
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;
    use tokio::time::{advance, sleep};

    use super::*;

    const A_SECOND: Duration = Duration::from_secs(1);
    const ALMOST_THAT_LONG: Duration = KEPT_FOR.saturating_sub(A_SECOND);
    const FIRST: PickedPicturePath = PickedPicturePath([1; HANDLE_LENGTH]);
    const SECOND: PickedPicturePath = PickedPicturePath([2; HANDLE_LENGTH]);
    const THIRD: PickedPicturePath = PickedPicturePath([3; HANDLE_LENGTH]);

    fn holding(path: PickedPicturePath) -> PickedPictures {
        let pictures = PickedPictures::default();
        pictures.hold(pictures.begin(), picture(path));
        pictures
    }

    fn picture(path: PickedPicturePath) -> Held {
        Held {
            path,
            original: Arc::new(b"original".to_vec()),
            upright: b"upright".to_vec(),
            touched: Instant::now(),
        }
    }

    fn is_held(pictures: &PickedPictures) -> bool {
        !pictures.pictures().held.is_empty()
    }

    #[tokio::test]
    async fn holds_nothing_for_a_page_that_ended_while_it_was_picking() {
        let pictures = PickedPictures::default();
        let pick = pictures.begin();
        pictures.end_page();

        let is_held_for_the_old_page = pictures.hold(pick, picture(FIRST));
        let after_the_old_page = is_held(&pictures);
        let is_held_for_the_new_page = pictures.hold(pictures.begin(), picture(SECOND));
        let is_the_old_page_there = pictures.make_room(pick);

        assert!(!is_held_for_the_old_page && !after_the_old_page);
        assert!(is_held_for_the_new_page && !is_the_old_page_there);
        assert!(is_held(&pictures));
    }

    #[tokio::test(start_paused = true)]
    async fn lets_go_of_a_picture_nothing_touched_for_ten_minutes() {
        let pictures = holding(FIRST);

        sleep(ALMOST_THAT_LONG).await;
        let is_held_before = is_held(&pictures);
        sleep(A_SECOND * 2).await;

        assert!(is_held_before);
        assert!(!is_held(&pictures));
    }

    #[tokio::test(start_paused = true)]
    async fn counts_the_ten_minutes_from_when_a_picture_was_last_touched() {
        let pictures = holding(FIRST);

        sleep(ALMOST_THAT_LONG).await;
        assert!(pictures.upright(FIRST).is_some());
        sleep(ALMOST_THAT_LONG).await;
        assert!(pictures.original(FIRST).is_some());
        sleep(KEPT_FOR + A_SECOND).await;

        assert!(!is_held(&pictures));
    }

    #[tokio::test(start_paused = true)]
    async fn holds_a_newer_picture_for_its_own_ten_minutes() {
        let pictures = holding(FIRST);
        advance(ALMOST_THAT_LONG).await;

        pictures.hold(pictures.begin(), picture(SECOND));
        sleep(A_SECOND * 2).await;
        pictures.forget(FIRST);

        assert!(pictures.original(FIRST).is_none());
        assert!(pictures.original(SECOND).is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn holds_the_picture_picked_before_beside_the_newest_one_alone() {
        let pictures = holding(FIRST);

        pictures.hold(pictures.begin(), picture(SECOND));
        let first_beside_second = pictures.original(FIRST).is_some();
        pictures.hold(pictures.begin(), picture(THIRD));

        assert!(first_beside_second);
        assert!(pictures.original(FIRST).is_none());
        assert!(pictures.original(SECOND).is_some());
        assert!(pictures.original(THIRD).is_some());
    }

    proptest! {
        #[test]
        fn reads_back_the_path_it_wrote(handle in any::<[u8; HANDLE_LENGTH]>()) {
            let path = PickedPicturePath(handle);

            let read = path.to_string().parse::<PickedPicturePath>();

            prop_assert_eq!(read.ok(), Some(path));
        }
    }

    #[test]
    fn refuses_a_path_the_library_never_gave_out() {
        let handle = "0a".repeat(HANDLE_LENGTH);
        let refused = [
            String::new(),
            "picked/v1".to_owned(),
            "picked/v1/".to_owned(),
            format!("picked/v2/{handle}"),
            format!("thumb/v1/{handle}"),
            format!("picked/v1/{handle}/"),
            format!("picked/v1/{handle}0a"),
            format!("picked/v1/{}", &handle[1..]),
            format!("picked/v1/{}", handle.to_uppercase()),
            format!("picked/v1/{}", "é".repeat(HANDLE_LENGTH)),
            "picked/v1/../../library.sqlite".to_owned(),
        ];

        let read = refused.map(|text| text.parse::<PickedPicturePath>());

        assert!(read.iter().all(Result::is_err), "{read:?}");
    }
}
