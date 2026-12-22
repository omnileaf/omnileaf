use std::sync::{
    Arc, Mutex, MutexGuard, PoisonError, Weak,
    atomic::{AtomicBool, Ordering},
};

use omnileaf_db::catalog::BookFileId;
use omnileaf_formats::FormatError;
use omnileaf_imaging::{
    ImagingError, PanelDirection, PanelLayout, PanelRect, Size, detect_panels, page_size,
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    BookId, LibraryError, PageDimensions, PagePath, ReadingDirection,
    decode_permits::DecodePermits,
    lane::LaneStopped,
    open_books::{LiveArchive, OpenBook},
    pages::PAGE_PIXEL_BUDGET,
};

#[derive(Clone, Copy, Debug, Deserialize, Type)]
pub struct PagePanelsRequest {
    pub path: PagePath,
    pub direction: ReadingDirection,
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

    pub(crate) fn current(&self) -> Option<(Arc<PanelSession>, OpenBook)> {
        let session = self.state().active.clone()?;
        let opened = session.opened.upgrading()?;
        Some((session, opened))
    }

    pub(crate) fn contains(&self, session: &Arc<PanelSession>) -> bool {
        self.state()
            .active
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(current, session))
    }

    fn state(&self) -> MutexGuard<'_, PanelSessionState> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
