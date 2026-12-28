use std::{
    fmt,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Instant,
};

use omnileaf_engine::{BookId, PagePanelCropRequest};

/// One crop the reader was shown, with the exact bytes that may leave the app.
pub struct Preview {
    pub token: String,
    pub source: PagePanelCropRequest,
    /// Whether its book was already blurred or hidden as 18+ as the crop began, which leaves the book unwatched, whatever happens to it later.
    pub was_veiled: bool,
    pub png: Vec<u8>,
    pub expires: Instant,
}

impl fmt::Debug for Preview {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_struct("Preview").finish_non_exhaustive()
    }
}

/// The one preview that may leave the app, which anything that hides the page takes back.
#[derive(Debug, Default)]
pub struct PanelPreviews(Mutex<Slot>);

#[derive(Debug, Default)]
struct Slot {
    revision: u64,
    rendering: Option<Crop>,
    preview: Option<Arc<Preview>>,
    captures: usize,
    shared: Vec<SharedBook>,
}

#[derive(Clone, Copy, Debug)]
struct Crop {
    source: PagePanelCropRequest,
    was_veiled: bool,
}

/// A book with a crop that another app may be reading until `ends`.
#[derive(Debug)]
struct SharedBook {
    token: String,
    book: BookId,
    ends: Instant,
}

impl Slot {
    fn hide(&mut self) {
        self.revoke();
        self.shared.clear();
    }

    fn revoke(&mut self) {
        self.preview = None;
        self.rendering = None;
        self.revision = self.revision.wrapping_add(1);
    }
}

/// The opening of a book that its reader is closing; 0 stands for whichever opening is current.
#[derive(Clone, Copy, Debug)]
pub struct Opening {
    pub book: BookId,
    pub generation: u32,
}

impl Opening {
    fn shows(self, source: PagePanelCropRequest) -> bool {
        source.path.book_id() == self.book
            && (self.generation == 0 || source.generation == self.generation)
    }
}

impl PanelPreviews {
    /// Takes back the approved preview and refuses the one still being cropped.
    pub fn revoke(&self) {
        self.slot().revoke();
    }

    /// Takes the preview back and forgets the shared books, whose shares the caller ends.
    pub fn hide(&self) {
        self.slot().hide();
    }

    /// Runs `hiding` and [`Self::hide`] as one step, so no export can start in between.
    pub fn hide_while(&self, hiding: impl FnOnce()) {
        let mut slot = self.slot();
        hiding();
        slot.hide();
    }

    /// Watches the preview's book until `ends`, while an app may read the crop.
    pub fn share(&self, preview: &Preview, ends: Instant) {
        if !preview.was_veiled {
            self.slot().shared.push(SharedBook {
                token: preview.token.clone(),
                book: preview.source.path.book_id(),
                ends,
            });
        }
    }

    /// Forgets a share that no app was given.
    pub fn share_failed(&self, token: &str) {
        self.slot().shared.retain(|shared| shared.token != token);
    }

    pub fn closed(&self, opening: Opening) {
        let mut slot = self.slot();
        let shown = slot
            .rendering
            .map(|crop| crop.source)
            .or(slot.preview.as_ref().map(|preview| preview.source));
        if shown.is_some_and(|source| opening.shows(source)) {
            slot.revoke();
        }
    }

    /// Refuses every export until the returned guard is dropped.
    pub fn begin_capture(&self) -> Capture<'_> {
        let mut slot = self.slot();
        slot.captures += 1;
        slot.revoke();
        Capture(self)
    }

    /// Starts a new crop, which replaces the last preview, or answers None during a report capture.
    pub fn begin(&self, source: PagePanelCropRequest, was_veiled: bool) -> Option<Rendering<'_>> {
        let mut slot = self.slot();
        if slot.captures > 0 {
            return None;
        }
        slot.revoke();
        slot.rendering = Some(Crop { source, was_veiled });
        Some(Rendering {
            previews: self,
            revision: slot.revision,
        })
    }

    /// The books that must not become veiled as 18+ unnoticed: those a crop is being made of, or whose crop could still leave the app or be read by another one.
    pub fn books_to_watch(&self) -> Vec<BookId> {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        let previewed = slot.preview.as_ref().map(|preview| Crop {
            source: preview.source,
            was_veiled: preview.was_veiled,
        });
        slot.rendering
            .into_iter()
            .chain(previewed)
            .filter(|crop| !crop.was_veiled)
            .map(|crop| crop.source.path.book_id())
            .chain(slot.shared.iter().map(|shared| shared.book))
            .collect()
    }

    pub fn live(&self, token: &str) -> Option<Arc<Preview>> {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        slot.preview
            .as_ref()
            .filter(|preview| preview.token == token)
            .cloned()
    }

    /// Ends the preview once its bytes are out, answering false when it was revoked before that.
    pub fn finish(&self, token: &str) -> bool {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        slot.preview
            .take_if(|preview| preview.token == token)
            .is_some()
    }

    pub fn drop_expired(&self, now: Instant) {
        self.slot().drop_expired(now);
    }

    fn slot(&self) -> MutexGuard<'_, Slot> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Slot {
    fn drop_expired(&mut self, now: Instant) {
        self.preview.take_if(|preview| preview.expires <= now);
        self.shared.retain(|shared| shared.ends > now);
    }
}

/// A crop being made, which counts as given up when it is dropped without a preview.
#[derive(Debug)]
pub struct Rendering<'previews> {
    previews: &'previews PanelPreviews,
    revision: u64,
}

impl Rendering<'_> {
    /// Answers false when the crop was revoked or replaced while it was being made.
    #[must_use]
    pub fn approve(self, preview: Preview) -> bool {
        let mut slot = self.previews.slot();
        if slot.revision != self.revision {
            return false;
        }
        slot.rendering = None;
        slot.preview = Some(Arc::new(preview));
        true
    }
}

impl Drop for Rendering<'_> {
    fn drop(&mut self) {
        let mut slot = self.previews.slot();
        if slot.revision == self.revision {
            slot.rendering = None;
        }
    }
}

/// A report capture under way, during which no preview can be made or approved.
#[derive(Debug)]
pub struct Capture<'previews>(&'previews PanelPreviews);

impl Drop for Capture<'_> {
    fn drop(&mut self) {
        let mut slot = self.0.slot();
        slot.captures = slot.captures.saturating_sub(1);
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use omnileaf_engine::{CropTurn, PanelCrop, PanelCropSize, PanelRect};

    use super::*;

    const LIFETIME: Duration = Duration::from_secs(60);

    fn source(generation: u32) -> PagePanelCropRequest {
        PagePanelCropRequest {
            path: "page/v1/0190a3e4-0000-8000-8000-000000000002/1/0"
                .parse()
                .unwrap(),
            generation,
            crop: PanelCrop {
                rect: PanelRect {
                    x: 0,
                    y: 0,
                    width: 2,
                    height: 1,
                },
                page_size: PanelCropSize {
                    width: 2,
                    height: 1,
                },
                turn: CropTurn::Upright,
            },
        }
    }

    fn preview(token: &str) -> Preview {
        Preview {
            token: token.to_owned(),
            source: source(3),
            was_veiled: false,
            png: vec![1, 2, 3],
            expires: Instant::now() + LIFETIME,
        }
    }

    fn approved(token: &str) -> PanelPreviews {
        let previews = PanelPreviews::default();
        assert!(
            previews
                .begin(source(3), false)
                .unwrap()
                .approve(preview(token))
        );
        previews
    }

    fn opening(generation: u32) -> Opening {
        Opening {
            book: source(3).path.book_id(),
            generation,
        }
    }

    #[test]
    fn answers_the_approved_bytes_only_for_their_own_token() {
        let previews = approved("approved");

        assert_eq!(previews.live("approved").unwrap().png, [1, 2, 3]);
        assert!(previews.live("guessed").is_none());
    }

    #[test]
    fn a_new_crop_replaces_the_preview_before_it() {
        let previews = approved("first");

        let crop = previews.begin(source(3), false).unwrap();

        assert!(previews.live("first").is_none());
        assert!(crop.approve(preview("second")));
        assert!(previews.live("second").is_some());
    }

    #[test]
    fn hiding_the_page_takes_back_the_preview_and_the_crop_still_being_made() {
        let previews = approved("approved");
        let rendering = PanelPreviews::default();
        let crop = rendering.begin(source(3), false).unwrap();

        previews.hide_while(|| {});
        rendering.hide_while(|| {});

        assert!(previews.live("approved").is_none());
        assert!(!previews.finish("approved"));
        assert!(!crop.approve(preview("late")));
    }

    #[test]
    fn closing_the_book_takes_back_only_what_that_opening_shows() {
        let previews = approved("approved");

        previews.closed(opening(2));
        assert!(previews.live("approved").is_some());
        previews.closed(opening(3));
        assert!(previews.live("approved").is_none());

        let rendering = PanelPreviews::default();
        let crop = rendering.begin(source(3), false).unwrap();
        rendering.closed(opening(0));
        assert!(!crop.approve(preview("late")));
    }

    #[test]
    fn a_report_capture_refuses_previews_until_it_ends() {
        let previews = approved("approved");

        let capture = previews.begin_capture();

        assert!(previews.live("approved").is_none());
        assert!(previews.begin(source(3), false).is_none());
        drop(capture);
        assert!(previews.begin(source(3), false).is_some());
    }

    #[test]
    fn an_expired_preview_is_gone() {
        let previews = approved("approved");

        previews.drop_expired(Instant::now() + LIFETIME);

        assert!(previews.live("approved").is_none());
        assert!(!previews.finish("approved"));
    }

    #[test]
    fn a_finished_preview_cannot_leave_twice() {
        let previews = approved("approved");

        assert!(previews.finish("approved"));
        assert!(!previews.finish("approved"));
    }

    #[test]
    fn a_book_is_watched_only_while_a_crop_or_its_preview_is_live() {
        let book = opening(3).book;
        let previews = PanelPreviews::default();
        let crop = previews.begin(source(3), false).unwrap();
        let while_cropping = previews.books_to_watch();
        drop(crop);
        let given_up = previews.books_to_watch();
        let approved = approved("approved");
        let while_approved = approved.books_to_watch();
        assert!(approved.finish("approved"));

        assert_eq!(
            [
                while_cropping,
                given_up,
                while_approved,
                approved.books_to_watch()
            ],
            [vec![book], vec![], vec![book], vec![]]
        );
    }

    #[test]
    fn a_shared_book_is_watched_through_other_previews_until_its_share_ends() {
        let previews = approved("approved");
        let book = opening(3).book;
        let now = Instant::now();
        previews.share(&preview("approved"), now + LIFETIME);
        assert!(previews.finish("approved"));

        previews.revoke();
        let while_shared = previews.books_to_watch();
        previews.drop_expired(now + LIFETIME);

        assert_eq!(while_shared, [book]);
        assert_eq!(previews.books_to_watch(), []);
    }

    #[test]
    fn hiding_a_shared_book_ends_its_watch() {
        let previews = PanelPreviews::default();
        previews.share(&preview("approved"), Instant::now() + LIFETIME);

        previews.hide();

        assert_eq!(previews.books_to_watch(), []);
    }

    #[test]
    fn a_crop_of_a_book_already_veiled_is_never_watched() {
        let veiled = Preview {
            was_veiled: true,
            ..preview("veiled")
        };
        let previews = PanelPreviews::default();
        let crop = previews.begin(source(3), true).unwrap();

        let while_cropping = previews.books_to_watch();
        previews.share(&veiled, Instant::now() + LIFETIME);
        assert!(crop.approve(veiled));

        assert_eq!(while_cropping, []);
        assert_eq!(previews.books_to_watch(), []);
        assert!(previews.live("veiled").is_some());
    }

    #[test]
    fn a_share_no_app_was_given_ends_only_its_own_watch() {
        let previews = PanelPreviews::default();
        let ends = Instant::now() + LIFETIME;
        previews.share(&preview("given"), ends);
        previews.share(&preview("failed"), ends);

        previews.share_failed("failed");
        let watched = previews.books_to_watch();
        previews.share_failed("given");

        assert_eq!(watched, [opening(3).book]);
        assert_eq!(previews.books_to_watch(), []);
    }

    #[test]
    fn never_prints_the_token_or_the_pixels() {
        let printed = format!("{:?}", preview("approved"));

        assert_eq!(printed, "Preview { .. }");
    }
}
