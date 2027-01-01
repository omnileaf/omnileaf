use std::{
    error::Error,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError, Weak,
        atomic::{AtomicBool, Ordering},
    },
};

use omnileaf_db::catalog::BookFileId;
use omnileaf_formats::FormatError;
use omnileaf_imaging::{
    ImagingError, PanelDirection, PanelLayout, PanelRect, Size, detect_panels, page_size,
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    BookId, Library, LibraryError, PageCrop, PageDimensions, PagePath, ReadingDirection,
    decode_permits::DecodePermits,
    lane::LaneStopped,
    open_books::{BookFileAt, LiveArchive, OpenBook, PageAt},
    pages::PAGE_PIXEL_BUDGET,
};

#[derive(Clone, Copy, Debug, Deserialize, Type)]
pub struct PagePanelsRequest {
    pub path: PagePath,
    pub direction: ReadingDirection,
}

#[derive(Clone, Copy, Debug)]
pub struct PagePanelCropRequest {
    pub path: PagePath,
    /// The generation returned by the successful open that supplied this page path.
    pub generation: u32,
    pub crop: omnileaf_imaging::PanelCrop,
}

#[derive(Debug, thiserror::Error)]
pub enum PagePanelCropError {
    #[error("read the open page for cropping")]
    Read(#[from] PagePanelsError),
    #[error("make the copy of the open page the reader is shown")]
    Show(#[source] Box<dyn Error + Send + Sync>),
    #[error("crop the open page")]
    Crop(#[from] omnileaf_imaging::PanelCropError),
}

/// Original page dimensions and, when confidently detected, rectangles in reading order.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PagePanels {
    WholePage {
        size: PageDimensions,
    },
    Panels {
        size: PageDimensions,
        panels: Vec<PagePanelRect>,
    },
}

/// A rectangle in original page pixels measured from the upper-left corner.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
pub struct PagePanelRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, thiserror::Error)]
pub enum PagePanelsError {
    #[error("find the panel page's book")]
    Library(#[from] LibraryError),
    #[error("read the panel page")]
    Read(#[from] FormatError),
    #[error("read the panel page's original dimensions")]
    Dimensions(#[from] ImagingError),
    #[error("read panels on the page lane")]
    Lane(#[from] LaneStopped),
}

impl PagePanels {
    pub(crate) fn analyze(
        bytes: &[u8],
        direction: ReadingDirection,
        decodes: &DecodePermits,
    ) -> Result<Self, PagePanelsError> {
        let dimensions = page_size(bytes)?;
        let Size { width, height } = dimensions;
        let size = PageDimensions { width, height };
        if dimensions.pixels() > PAGE_PIXEL_BUDGET {
            return Ok(Self::WholePage { size });
        }
        let _permit = decodes.hold();
        let rows = match detect_panels(bytes) {
            Ok(PanelLayout::Panels(rows)) => rows,
            Ok(PanelLayout::WholePage(_)) | Err(ImagingError::Unsupported) => {
                return Ok(Self::WholePage { size });
            }
            Err(error) => {
                tracing::debug!(%error, "show the whole page when its panels cannot be analyzed");
                return Ok(Self::WholePage { size });
            }
        };
        let direction = match direction {
            ReadingDirection::LeftToRight => PanelDirection::LeftToRight,
            ReadingDirection::RightToLeft => PanelDirection::RightToLeft,
        };
        let panels = rows
            .ordered(direction)
            .into_iter()
            .map(PagePanelRect::from)
            .collect();
        Ok(Self::Panels { size, panels })
    }
}

impl From<PanelRect> for PagePanelRect {
    fn from(
        PanelRect {
            x,
            y,
            width,
            height,
        }: PanelRect,
    ) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }
}

#[derive(Default)]
pub(crate) struct PanelSessions(Mutex<PanelSessionState>);

#[derive(Default)]
struct PanelSessionState {
    generation: u32,
    pending: Option<Weak<PanelOpen>>,
    active: Option<Arc<PanelSession>>,
}

pub(crate) struct PanelOpen {
    owner: Arc<()>,
    book: BookId,
    pub(crate) generation: u32,
}

pub(crate) struct PanelSession {
    opened: LiveArchive,
    pub(crate) owner: Arc<()>,
    generation: u32,
    closed: AtomicBool,
    pub(crate) copy: BookFileId,
}

pub(crate) struct PanelAccess {
    pub(crate) session: Arc<PanelSession>,
    pub(crate) opened: OpenBook,
    pub(crate) crop_epoch: Option<u32>,
}

impl PanelAccess {
    pub(crate) fn page(&self, path: PagePath, owner: &Arc<()>) -> Option<PageAt> {
        if path.crop != PageCrop::Whole
            || !Arc::ptr_eq(&self.session.owner, owner)
            || self.opened.file.book != path.book
            || self.opened.file.rev != path.rev
            || self.opened.is_displaced()
        {
            return None;
        }
        self.opened.page(path.index)
    }

    pub(crate) async fn copy_is_current(
        &self,
        library: &Library,
        verified: bool,
    ) -> Result<bool, PagePanelsError> {
        let copy = library
            .panel_page_copy(self.opened.file, self.session.copy)
            .await;
        if !library
            .panel_sessions
            .contains(&self.session, self.crop_epoch)
        {
            return Ok(false);
        }
        Ok(copy?.is_some_and(|(source, needs_verification)| {
            self.opened.is_at(&source)
                && !self.opened.is_displaced()
                && (!needs_verification || verified)
        }))
    }
}

impl PanelSession {
    pub(crate) fn is_closed(&self) -> bool {
        self.closed.load(Ordering::Acquire)
    }
}

impl PanelSessions {
    pub(crate) fn begin(&self, book: BookId, owner: Arc<()>) -> Arc<PanelOpen> {
        let mut state = self.state();
        state.generation = state.generation.wrapping_add(1);
        let attempt = Arc::new(PanelOpen {
            owner,
            book,
            generation: state.generation,
        });
        state.pending = Some(Arc::downgrade(&attempt));
        attempt
    }

    pub(crate) fn opened(
        &self,
        attempt: &Arc<PanelOpen>,
        opened: &OpenBook,
        copy: BookFileId,
    ) -> bool {
        let mut state = self.state();
        if state
            .pending
            .as_ref()
            .is_some_and(|pending| pending.ptr_eq(&Arc::downgrade(attempt)))
        {
            state.pending = None;
            if let Some(previous) = state.active.replace(Arc::new(PanelSession {
                opened: opened.downgrade(),
                copy,
                owner: Arc::clone(&attempt.owner),
                generation: attempt.generation,
                closed: AtomicBool::new(false),
            })) {
                previous.closed.store(true, Ordering::Release);
            }
            return true;
        }
        false
    }

    pub(crate) fn open_copy_of(&self, file: BookFileAt) -> Option<OpenBook> {
        let state = self.state();
        let session = state.active.as_ref()?;
        (session.opened.file == file)
            .then(|| session.opened.upgrading())
            .flatten()
    }

    /// Goes on with a copy of the open book that was opened afresh, leaving what the reader holds of the session as it is.
    pub(crate) fn follow(&self, opened: &OpenBook) {
        let mut state = self.state();
        let Some(before) = state
            .active
            .take_if(|session| session.opened.file == opened.file)
        else {
            return;
        };
        before.closed.store(true, Ordering::Release);
        state.active = Some(Arc::new(PanelSession {
            opened: opened.downgrade(),
            owner: Arc::clone(&before.owner),
            generation: before.generation,
            closed: AtomicBool::new(false),
            copy: before.copy,
        }));
    }

    pub(crate) fn close(&self, book: BookId, generation: Option<u32>) -> bool {
        let mut state = self.state();
        let matches = |current| generation.is_none_or(|generation| generation == current);
        if state
            .pending
            .as_ref()
            .and_then(Weak::upgrade)
            .is_some_and(|attempt| attempt.book == book && matches(attempt.generation))
        {
            state.pending = None;
        }
        if state.active.as_ref().is_some_and(|session| {
            session.opened.file.book == book.0 && matches(session.generation)
        }) {
            if let Some(closed) = state.active.take() {
                closed.closed.store(true, Ordering::Release);
            }
            return true;
        }
        state
            .active
            .as_ref()
            .is_none_or(|session| session.opened.file.book != book.0)
    }

    pub(crate) fn current(&self, generation: Option<u32>) -> Option<PanelAccess> {
        let state = self.state();
        let session = state.active.as_ref()?;
        if let Some(generation) = generation
            && (generation != session.generation
                || state.pending.as_ref().and_then(Weak::upgrade).is_some())
        {
            return None;
        }
        Some(PanelAccess {
            opened: session.opened.upgrading()?,
            session: Arc::clone(session),
            crop_epoch: generation.map(|_| state.generation),
        })
    }

    pub(crate) fn contains(&self, session: &Arc<PanelSession>, crop_epoch: Option<u32>) -> bool {
        let state = self.state();
        crop_epoch.is_none_or(|epoch| epoch == state.generation)
            && state
                .active
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(current, session))
    }

    fn state(&self) -> MutexGuard<'_, PanelSessionState> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
