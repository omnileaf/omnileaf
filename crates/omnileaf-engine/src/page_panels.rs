use omnileaf_formats::FormatError;
use omnileaf_imaging::{
    ImagingError, PanelDirection, PanelLayout, PanelRect, Size, detect_panels, page_size,
};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    LibraryError, PageDimensions, PagePath, ReadingDirection, decode_permits::DecodePermits,
    lane::LaneStopped, pages::PAGE_PIXEL_BUDGET,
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
