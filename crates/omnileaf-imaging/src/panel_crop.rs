use std::borrow::Cow;

use crate::{
    ImagingError, PanelRect, Size,
    decode::{Orientation, Source, ensure_within_budget},
    panel_png::{PanelPng, encode_rows},
    transcode::Pixels,
};

/// An area in whole pixels of the page as it is shown at its own size before the reader turns it, with the page's size to tell a changed page by.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PanelCrop {
    pub rect: PanelRect,
    pub page_size: Size,
    pub turn: CropTurn,
}

/// How far the reader has turned the page clockwise, which the crop taken from it is turned by too.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CropTurn {
    Upright,
    Quarter,
    Half,
    ThreeQuarters,
}

#[derive(Debug, thiserror::Error)]
pub enum PanelCropError {
    #[error("crop outside the page")]
    InvalidBounds,
    #[error("crop a page whose size differs from the one shown")]
    SourceMismatch,
    #[error("crop a page whose shown pixels cannot be told")]
    Unsupported,
    /// The page can be read, but the finished picture of this much of it takes more memory than one decode may.
    #[error("hold the finished picture of the panel crop")]
    PictureTooLarge,
    #[error("decode or encode the panel crop")]
    Imaging(#[from] ImagingError),
}

impl PanelCropError {
    /// Whether the crop needs more memory than one decode may take.
    #[must_use]
    pub const fn is_too_large(&self) -> bool {
        matches!(
            self,
            Self::PictureTooLarge | Self::Imaging(ImagingError::TooLarge { .. })
        )
    }
}

/// Makes a new image from the pixels alone, so nothing else the page's file carries comes along.
pub fn crop_panel_png(bytes: &[u8], crop: PanelCrop) -> Result<PanelPng, PanelCropError> {
    let output = crop.output_size()?;
    let source = probe(bytes)?;
    for size in [output, source.size] {
        ensure_within_budget(size, size.pixels())?;
    }
    let orientation = source.shown_as()?.ok_or(PanelCropError::Unsupported)?;
    let page_size = orientation.shown_size(source.size);
    if !crop.was_chosen_on(page_size) {
        return Err(PanelCropError::SourceMismatch);
    }
    let crop = crop.on_page_of(page_size)?;
    let pixels = match source.crop_pixels() {
        Err(ImagingError::Unsupported) => return Err(PanelCropError::Unsupported),
        result => result?,
    };
    if pixels.size != source.size {
        return Err(PanelCropError::SourceMismatch);
    }
    let mut png = crop.cut_from(&pixels, orientation)?;
    drop(pixels);
    png.whole.shrink_to_fit();
    Ok(png)
}

/// Crops the page at its own size when `crop` was chosen on a smaller copy of it, which shows the page as it is stored.
pub fn crop_full_size_panel_png(bytes: &[u8], crop: PanelCrop) -> Result<PanelPng, PanelCropError> {
    let source = probe(bytes)?;
    if source.shown_as()? != Some(Orientation::Upright) {
        return Err(PanelCropError::Unsupported);
    }
    crop_panel_png(bytes, crop.on_page_of(source.size)?)
}

fn probe(bytes: &[u8]) -> Result<Source<'_>, PanelCropError> {
    match Source::probe(bytes) {
        Err(ImagingError::Unsupported) => Err(PanelCropError::Unsupported),
        result => Ok(result?),
    }
}

impl CropTurn {
    const fn orientation(self) -> Orientation {
        match self {
            Self::Upright => Orientation::Upright,
            Self::Quarter => Orientation::QuarterTurn,
            Self::Half => Orientation::HalfTurn,
            Self::ThreeQuarters => Orientation::ThreeQuarterTurn,
        }
    }
}

/// The parts of its size a webview short of memory can draw a large JPEG at.
const JPEG_SCALE_STEPS: u32 = 8;

impl PanelCrop {
    /// Whether the crop was chosen on a picture of this size, or on the smaller one a webview short of memory draws of it.
    #[must_use]
    pub fn was_chosen_on(self, picture: Size) -> bool {
        (1..=JPEG_SCALE_STEPS).any(|step| {
            let drawn = |length: u32| {
                (u64::from(length) * u64::from(step)).div_ceil(u64::from(JPEG_SCALE_STEPS))
            };
            u64::from(self.page_size.width) == drawn(picture.width)
                && u64::from(self.page_size.height) == drawn(picture.height)
        })
    }

    /// Whether the crop takes in the page from edge to edge.
    #[must_use]
    pub fn is_whole_page(self) -> bool {
        self.rect.width == self.page_size.width && self.rect.height == self.page_size.height
    }

    fn output_size(self) -> Result<Size, PanelCropError> {
        let PanelRect {
            x,
            y,
            width,
            height,
        } = self.rect;
        let output = Size { width, height };
        if output.is_empty()
            || x.checked_add(width)
                .is_none_or(|right| right > self.page_size.width)
            || y.checked_add(height)
                .is_none_or(|bottom| bottom > self.page_size.height)
        {
            return Err(PanelCropError::InvalidBounds);
        }
        Ok(output)
    }

    /// The same area of a copy of the page in another size, grown to whole pixels.
    fn on_page_of(self, page_size: Size) -> Result<Self, PanelCropError> {
        self.output_size()?;
        let PanelRect {
            x,
            y,
            width,
            height,
        } = self.rect;
        let (left, right) = scaled_span((x, x + width), self.page_size.width, page_size.width);
        let (top, bottom) = scaled_span((y, y + height), self.page_size.height, page_size.height);
        Ok(Self {
            rect: PanelRect {
                x: left,
                y: top,
                width: right - left,
                height: bottom - top,
            },
            page_size,
            ..self
        })
    }

    fn cut_from(
        self,
        source: &Pixels,
        orientation: Orientation,
    ) -> Result<PanelPng, PanelCropError> {
        let PanelRect {
            x,
            y,
            width,
            height,
        } = self.rect;
        let cut = Size { width, height };
        let turn = self.turn.orientation();
        let size = turn.shown_size(cut);
        let channels = source.layout.channels();
        let in_place = |column: u32, row: u32| {
            let (across, down) = turn.stored_pixel(cut, (column, row));
            let (column, row) = orientation.stored_pixel(source.size, (x + across, y + down));
            let index = u64::from(row) * u64::from(source.size.width) + u64::from(column);
            usize::try_from(index)
                .ok()
                .and_then(|index| index.checked_mul(channels))
        };
        let is_stored_in_rows = [turn, orientation] == [Orientation::Upright; 2];
        let row_bytes = usize::try_from(size.width)
            .ok()
            .and_then(|width| width.checked_mul(channels))
            .ok_or(PanelCropError::InvalidBounds)?;
        encode_rows(size, source, |row| {
            if is_stored_in_rows {
                let start = in_place(0, row)?;
                return source
                    .samples
                    .get(start..start + row_bytes)
                    .map(Cow::Borrowed);
            }
            let mut picked = Vec::with_capacity(row_bytes);
            for column in 0..size.width {
                let start = in_place(column, row)?;
                picked.extend_from_slice(source.samples.get(start..start + channels)?);
            }
            Some(Cow::Owned(picked))
        })
    }
}

fn scaled_span((start, end): (u32, u32), from: u32, to: u32) -> (u32, u32) {
    let [start, end, from, to] = [start, end, from, to].map(u64::from);
    let shorter = |length: u64| u32::try_from(length).unwrap_or(u32::MAX);
    (
        shorter(start * to / from),
        shorter((end * to).div_ceil(from)),
    )
}
