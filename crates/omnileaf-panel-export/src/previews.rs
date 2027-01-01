use std::{
    collections::{HashMap, HashSet},
    fmt,
    ops::ControlFlow,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Instant,
};

use omnileaf_engine::{BookId, PagePanelCropRequest, Veil};
use serde::{Deserialize, Serialize};

/// One crop the reader was shown, perhaps as a smaller picture, with the exact bytes that may leave the app.
pub struct Preview {
    pub token: String,
    pub source: PagePanelCropRequest,
    pub png: Vec<u8>,
    pub expires: Instant,
}

impl fmt::Debug for Preview {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_struct("Preview").finish_non_exhaustive()
    }
}

/// A cropped book and how far it was veiled when last looked at, which it must not go beyond unnoticed.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeenBook {
    pub book: BookId,
    pub veil: Veil,
}

impl SeenBook {
    /// The book with a veil that was lifted or stayed as it was, or None when it is veiled further now. A file from outside the library counts as shown once the library takes it in.
    #[must_use]
    pub fn followed(self, veil: Veil) -> Option<Self> {
        let was_outside = self.veil == Veil::Absent && veil != Veil::Absent;
        let last = if was_outside { Veil::Shown } else { self.veil };
        (veil <= last).then_some(Self { veil, ..self })
    }

    /// Answers whether the book is veiled further now or cannot be told, and otherwise follows its veil.
    fn is_veiled_further(&mut self, veil: Option<Veil>) -> bool {
        let followed = veil.and_then(|veil| self.followed(veil));
        *self = followed.unwrap_or(*self);
        followed.is_none()
    }
}

/// The one preview that may leave the app, which anything that hides the page takes back.
#[derive(Debug, Default)]
pub struct PanelPreviews(Mutex<Slot>);

#[derive(Debug, Default)]
struct Slot {
    revision: u64,
    rendering: Option<Crop>,
    preview: Option<Approved>,
    captures: usize,
    shared: Vec<SharedBook>,
}

#[derive(Clone, Copy, Debug)]
struct Crop {
    source: PagePanelCropRequest,
    seen: SeenBook,
}

#[derive(Debug)]
struct Approved {
    preview: Arc<Preview>,
    seen: SeenBook,
}

/// A book with a crop that another app may be reading until `ends`, or else until the share is forgotten; one shared by an earlier process has no token here.
#[derive(Debug)]
struct SharedBook {
    token: Option<String>,
    seen: SeenBook,
    ends: Option<Instant>,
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

    /// Watches the preview's book until `ends`, or else until the share is forgotten, and answers with that book, or None once the preview was taken back.
    pub fn share(&self, token: &str, ends: Option<Instant>) -> Option<SeenBook> {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        let seen = slot.live(token)?.seen;
        slot.shared.push(SharedBook {
            token: Some(token.to_owned()),
            seen,
            ends,
        });
        Some(seen)
    }

    /// Answers false once the share was taken back or is no longer watched.
    pub fn is_shared(&self, token: &str) -> bool {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        let mut tokens = slot.shared.iter().map(|shared| shared.token.as_deref());
        tokens.any(|shared| shared == Some(token))
    }

    /// Watches the book of a share that an earlier process of the app made.
    pub fn watch_left_over(&self, seen: SeenBook, ends: Instant) {
        self.slot().shared.push(SharedBook {
            token: None,
            seen,
            ends: Some(ends),
        });
    }

    /// Forgets a share that no app was given, or that has ended.
    pub fn forget_share(&self, token: &str) {
        self.slot()
            .shared
            .retain(|shared| shared.token.as_deref() != Some(token));
    }

    pub fn closed(&self, opening: Opening) {
        let mut slot = self.slot();
        let shown = slot
            .rendering
            .map(|crop| crop.source)
            .or(slot.preview.as_ref().map(|shown| shown.preview.source));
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
    pub fn begin(&self, source: PagePanelCropRequest, veil: Veil) -> Option<Rendering<'_>> {
        let mut slot = self.slot();
        if slot.captures > 0 {
            return None;
        }
        slot.revoke();
        let book = source.path.book_id();
        slot.rendering = Some(Crop {
            source,
            seen: SeenBook { book, veil },
        });
        Some(Rendering {
            previews: self,
            revision: slot.revision,
        })
    }

    /// Looks again at every book a crop is being made of, or whose crop could still leave the app or be read by another one. Breaks off when there is none, and when one is veiled further than before, which takes everything back and runs `veiled`. Other threads may use the previews while `veil_of` reads, and whoever begins a crop of another book meanwhile looks at that book again once it has begun.
    pub fn follow_veils(
        &self,
        veil_of: impl Fn(BookId) -> Option<Veil>,
        veiled: impl FnOnce(),
    ) -> ControlFlow<()> {
        let books = self.books_to_look_at();
        let veils: HashMap<_, _> = books.map(|book| (book, veil_of(book))).collect();
        let mut slot = self.slot();
        let (mut is_watching, mut is_veiled) = (false, false);
        for seen in slot.seen_books() {
            is_watching = true;
            is_veiled |= veils
                .get(&seen.book)
                .is_some_and(|veil| seen.is_veiled_further(*veil));
        }
        if is_veiled {
            slot.hide();
            drop(slot);
            veiled();
        }
        if is_watching && !is_veiled {
            ControlFlow::Continue(())
        } else {
            ControlFlow::Break(())
        }
    }

    fn books_to_look_at(&self) -> impl Iterator<Item = BookId> + use<> {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        let books: HashSet<_> = slot.seen_books().map(|seen| seen.book).collect();
        books.into_iter()
    }

    pub fn live(&self, token: &str) -> Option<Arc<Preview>> {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        slot.live(token).map(|shown| Arc::clone(&shown.preview))
    }

    /// Ends the preview once its bytes are out, answering false when it was revoked before that.
    pub fn finish(&self, token: &str) -> bool {
        let mut slot = self.slot();
        slot.drop_expired(Instant::now());
        slot.preview
            .take_if(|shown| shown.preview.token == token)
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
    fn live(&self, token: &str) -> Option<&Approved> {
        let shown = self.preview.as_ref()?;
        (shown.preview.token == token).then_some(shown)
    }

    fn seen_books(&mut self) -> impl Iterator<Item = &mut SeenBook> {
        let rendering = self.rendering.iter_mut().map(|crop| &mut crop.seen);
        let approved = self.preview.iter_mut().map(|shown| &mut shown.seen);
        let shared = self.shared.iter_mut().map(|shared| &mut shared.seen);
        rendering.chain(approved).chain(shared)
    }

    fn drop_expired(&mut self, now: Instant) {
        self.preview.take_if(|shown| shown.preview.expires <= now);
        self.shared
            .retain(|shared| shared.ends.is_none_or(|ends| ends > now));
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
        slot.preview = slot.rendering.take().map(|crop| Approved {
            preview: Arc::new(preview),
            seen: crop.seen,
        });
        slot.preview.is_some()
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
    use std::{
        cell::RefCell,
        sync::{
            atomic::{AtomicBool, Ordering},
            mpsc,
        },
        thread,
        time::Duration,
    };

    use omnileaf_engine::{CropTurn, PanelCrop, PanelCropSize, PanelRect};

    use super::*;

    const LIFETIME: Duration = Duration::from_secs(60);
    const ANSWER_LIMIT: Duration = Duration::from_secs(5);
    const ANOTHER_PAGE: &str = "page/v1/0190a3e4-0000-8000-8000-000000000003/1/0";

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
            png: vec![1, 2, 3],
            expires: Instant::now() + LIFETIME,
        }
    }

    fn approved(token: &str) -> PanelPreviews {
        let previews = PanelPreviews::default();
        assert!(
            previews
                .begin(source(3), Veil::Shown)
                .unwrap()
                .approve(preview(token))
        );
        previews
    }

    fn watched(previews: &PanelPreviews) -> Vec<BookId> {
        let books = RefCell::new(Vec::new());
        let _ = previews.follow_veils(
            |book| {
                books.borrow_mut().push(book);
                Some(Veil::Shown)
            },
            || (),
        );
        books.into_inner()
    }

    /// Whether everything is taken back once a write leaves the book this far veiled.
    fn ends_at(previews: &PanelPreviews, veil: Option<Veil>) -> bool {
        let mut has_ended = false;
        let _ = previews.follow_veils(|_| veil, || has_ended = true);
        has_ended
    }

    fn cropped_while(veil: Veil) -> PanelPreviews {
        let previews = PanelPreviews::default();
        let crop = previews.begin(source(3), veil).unwrap();
        assert!(crop.approve(preview("approved")));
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

        let crop = previews.begin(source(3), Veil::Shown).unwrap();

        assert!(previews.live("first").is_none());
        assert!(crop.approve(preview("second")));
        assert!(previews.live("second").is_some());
    }

    #[test]
    fn hiding_the_page_takes_back_the_preview_and_the_crop_still_being_made() {
        let previews = approved("approved");
        let rendering = PanelPreviews::default();
        let crop = rendering.begin(source(3), Veil::Shown).unwrap();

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
        let crop = rendering.begin(source(3), Veil::Shown).unwrap();
        rendering.closed(opening(0));
        assert!(!crop.approve(preview("late")));
    }

    #[test]
    fn a_report_capture_refuses_previews_until_it_ends() {
        let previews = approved("approved");

        let capture = previews.begin_capture();

        assert!(previews.live("approved").is_none());
        assert!(previews.begin(source(3), Veil::Shown).is_none());
        drop(capture);
        assert!(previews.begin(source(3), Veil::Shown).is_some());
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
        let crop = previews.begin(source(3), Veil::Shown).unwrap();
        let while_cropping = watched(&previews);
        drop(crop);
        let given_up = watched(&previews);
        let approved = approved("approved");
        let while_approved = watched(&approved);
        assert!(approved.finish("approved"));

        assert_eq!(
            [while_cropping, given_up, while_approved, watched(&approved)],
            [vec![book], vec![], vec![book], vec![]]
        );
    }

    #[test]
    fn a_shared_book_is_watched_through_other_previews_until_its_share_ends() {
        let previews = approved("approved");
        let book = opening(3).book;
        let now = Instant::now();
        assert!(previews.share("approved", Some(now + LIFETIME)).is_some());
        assert!(previews.finish("approved"));

        previews.revoke();
        let while_shared = watched(&previews);
        previews.drop_expired(now + LIFETIME);

        assert_eq!(while_shared, [book]);
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn hiding_a_shared_book_ends_its_watch() {
        let previews = approved("approved");
        previews.share("approved", Some(Instant::now() + LIFETIME));

        previews.hide();

        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn a_share_is_open_until_it_is_taken_back_or_over() {
        let shared = || {
            let previews = approved("approved");
            previews.share("approved", Some(Instant::now() + LIFETIME));
            assert!(previews.finish("approved"));
            previews
        };
        let (open, hidden, veiled, over) = (shared(), shared(), shared(), shared());

        hidden.hide();
        assert!(ends_at(&veiled, Some(Veil::LeftOut)));
        over.drop_expired(Instant::now() + LIFETIME);

        assert!(open.is_shared("approved"));
        assert!(!open.is_shared("another"));
        for previews in [hidden, veiled, over, approved("approved")] {
            assert!(!previews.is_shared("approved"));
        }
    }

    #[test]
    fn a_share_without_an_end_is_watched_until_it_is_forgotten() {
        let previews = approved("approved");
        previews.share("approved", None);
        assert!(previews.finish("approved"));
        previews.drop_expired(Instant::now() + LIFETIME * 60);
        let while_open = (previews.is_shared("approved"), watched(&previews));

        previews.forget_share("approved");

        assert_eq!(while_open, (true, vec![opening(3).book]));
        assert!(!previews.is_shared("approved"));
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn a_crop_is_taken_back_once_its_book_is_veiled_further_and_not_before() {
        use Veil::{Absent, Blurred, LeftOut, Shown};
        let ends = |begun, seen: &[Veil]| {
            let previews = cropped_while(begun);
            let ended = seen
                .iter()
                .map(|veil| ends_at(&previews, Some(*veil)))
                .collect::<Vec<_>>();
            assert_eq!(previews.live("approved").is_none(), ended.contains(&true));
            ended
        };

        assert_eq!(ends(Shown, &[Shown, Blurred]), [false, true]);
        assert_eq!(ends(Shown, &[LeftOut]), [true]);
        assert_eq!(ends(Blurred, &[Blurred, LeftOut]), [false, true]);
        assert_eq!(ends(Blurred, &[Shown, Blurred]), [false, true]);
        assert_eq!(
            ends(LeftOut, &[LeftOut, Blurred, LeftOut]),
            [false, false, true]
        );
        assert_eq!(ends(LeftOut, &[LeftOut, Absent]), [false, true]);
    }

    #[test]
    fn a_file_from_outside_the_library_is_veiled_only_once_the_library_takes_it_in() {
        let ends = |seen: &[Veil]| {
            let previews = cropped_while(Veil::Absent);
            seen.iter()
                .map(|veil| ends_at(&previews, Some(*veil)))
                .collect::<Vec<_>>()
        };

        assert_eq!(ends(&[Veil::Absent, Veil::Shown]), [false, false]);
        assert_eq!(ends(&[Veil::Shown, Veil::Absent]), [false, true]);
        assert_eq!(ends(&[Veil::Blurred]), [true]);
        assert_eq!(ends(&[Veil::LeftOut]), [true]);
    }

    #[test]
    fn the_preview_answers_while_the_veils_are_read() {
        let previews = cropped_while(Veil::Shown);
        let answers = AtomicBool::new(false);

        thread::scope(|scope| {
            let _ = previews.follow_veils(
                |_| {
                    let (answered, answer) = mpsc::channel();
                    let previews = &previews;
                    scope.spawn(move || answered.send(previews.live("approved").is_some()));
                    let is_live = answer.recv_timeout(ANSWER_LIMIT);
                    answers.store(is_live == Ok(true), Ordering::Relaxed);
                    Some(Veil::Shown)
                },
                || (),
            );
        });

        assert!(answers.into_inner());
    }

    #[test]
    fn a_share_made_while_the_veils_are_read_is_ended_with_them() {
        let previews = cropped_while(Veil::Shown);
        let mut has_ended = false;

        let _ = previews.follow_veils(
            |_| {
                previews.share("approved", Some(Instant::now() + LIFETIME));
                previews.finish("approved");
                Some(Veil::Blurred)
            },
            || has_ended = true,
        );

        assert!(has_ended);
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn a_crop_of_another_book_begun_while_the_veils_are_read_goes_on_being_watched() {
        let previews = PanelPreviews::default();
        let shared = SeenBook {
            book: opening(3).book,
            veil: Veil::Shown,
        };
        previews.watch_left_over(shared, Instant::now() + LIFETIME);
        let another = PagePanelCropRequest {
            path: ANOTHER_PAGE.parse().unwrap(),
            ..source(3)
        };
        let crop = RefCell::new(None);

        let flow = previews.follow_veils(
            |_| {
                *crop.borrow_mut() = previews.begin(another, Veil::Blurred);
                Some(Veil::Shown)
            },
            || (),
        );

        assert_eq!(flow, ControlFlow::Continue(()));
        assert!(crop.into_inner().unwrap().approve(preview("another")));
    }

    #[test]
    fn a_book_whose_veil_cannot_be_read_counts_as_veiled_further() {
        let previews = cropped_while(Veil::LeftOut);

        assert!(ends_at(&previews, None));
        assert!(previews.live("approved").is_none());
    }

    #[test]
    fn a_share_remembers_how_far_its_book_was_veiled_when_last_looked_at() {
        let previews = cropped_while(Veil::LeftOut);
        assert!(!ends_at(&previews, Some(Veil::Blurred)));

        let shared = previews.share("approved", Some(Instant::now() + LIFETIME));
        assert!(previews.finish("approved"));

        assert_eq!(shared.map(|seen| seen.veil), Some(Veil::Blurred));
        assert!(!ends_at(&previews, Some(Veil::Blurred)));
        assert!(ends_at(&previews, Some(Veil::LeftOut)));
    }

    #[test]
    fn a_preview_taken_back_is_shared_no_more() {
        let previews = approved("approved");
        previews.revoke();

        assert!(
            previews
                .share("approved", Some(Instant::now() + LIFETIME))
                .is_none()
        );
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn a_left_over_share_is_watched_until_it_ends() {
        let previews = PanelPreviews::default();
        let now = Instant::now();
        let seen = SeenBook {
            book: opening(3).book,
            veil: Veil::Blurred,
        };

        previews.watch_left_over(seen, now + LIFETIME);
        let ended = [Veil::Blurred, Veil::LeftOut].map(|veil| ends_at(&previews, Some(veil)));
        previews.watch_left_over(seen, now + LIFETIME);
        previews.drop_expired(now + LIFETIME);

        assert_eq!(ended, [false, true]);
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn a_share_no_app_was_given_ends_only_its_own_watch() {
        let previews = approved("given");
        let ends = Some(Instant::now() + LIFETIME);
        previews.share("given", ends);
        let crop = previews.begin(source(3), Veil::Shown).unwrap();
        assert!(crop.approve(preview("failed")));
        previews.share("failed", ends);
        assert!(previews.finish("failed"));

        previews.forget_share("failed");
        let watched_then = watched(&previews);
        previews.forget_share("given");

        assert_eq!(watched_then, [opening(3).book]);
        assert_eq!(watched(&previews), []);
    }

    #[test]
    fn never_prints_the_token_or_the_pixels() {
        let printed = format!("{:?}", preview("approved"));

        assert_eq!(printed, "Preview { .. }");
    }
}
