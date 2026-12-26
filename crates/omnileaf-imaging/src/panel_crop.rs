use crate::{
    ImagingError, PanelRect, Size,
    decode::{Orientation, Source, ensure_within_budget},
    transcode::{Pixels, encode_png},
};

const MAX_CHANNELS: u64 = 4;
/// The PNG writer can hold filtered rows, compressed data and its uncompressed fallback alongside the crop and output.
const PNG_BUFFERS: u64 = 6;
const PNG_FIXED_OVERHEAD: u64 = 1024 * 1024;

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
    #[error("decode or encode the panel crop")]
    Imaging(#[from] ImagingError),
}

impl PanelCropError {
    /// Whether a smaller area of the same page might still be cropped.
    #[must_use]
    pub const fn is_too_large(&self) -> bool {
        matches!(self, Self::Imaging(ImagingError::TooLarge { .. }))
    }
}

/// Makes a new image from the pixels alone, so nothing else the page's file carries comes along.
pub fn crop_panel_png(bytes: &[u8], crop: PanelCrop) -> Result<Vec<u8>, PanelCropError> {
    let output = crop.output_size()?;
    let source = match Source::probe(bytes) {
        Err(ImagingError::Unsupported) => return Err(PanelCropError::Unsupported),
        result => result?,
    };
    let source_bytes = source.size.pixels().saturating_mul(MAX_CHANNELS);
    let crop_bytes = output.pixels().saturating_mul(MAX_CHANNELS * PNG_BUFFERS);
    ensure_within_budget(
        source.size,
        source_bytes
            .saturating_add(crop_bytes)
            .saturating_add(PNG_FIXED_OVERHEAD),
    )?;
    let orientation = source.shown_as()?.ok_or(PanelCropError::Unsupported)?;
    if orientation.shown_size(source.size) != crop.page_size {
        return Err(PanelCropError::SourceMismatch);
    }
    let pixels = match source.crop_pixels() {
        Err(ImagingError::Unsupported) => return Err(PanelCropError::Unsupported),
        result => result?,
    };
    if pixels.size != source.size {
        return Err(PanelCropError::SourceMismatch);
    }
    let cropped = crop.select(&pixels, orientation)?;
    drop(pixels);
    Ok(encode_png(&cropped).map_err(ImagingError::EncodePng)?.bytes)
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

impl PanelCrop {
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

    fn select(self, source: &Pixels, orientation: Orientation) -> Result<Pixels, PanelCropError> {
        let channels = source.layout.channels();
        let PanelRect {
            x,
            y,
            width,
            height,
        } = self.rect;
        let cut = Size { width, height };
        let turn = self.turn.orientation();
        let size = turn.shown_size(cut);
        let capacity = usize::try_from(size.pixels()).map_err(|_| PanelCropError::InvalidBounds)?;
        let mut samples = Vec::with_capacity(capacity * channels);
        for row in 0..size.height {
            for column in 0..size.width {
                let (across, down) = turn.stored_pixel(cut, (column, row));
                let (sx, sy) = orientation.stored_pixel(source.size, (x + across, y + down));
                let index = u64::from(sy) * u64::from(source.size.width) + u64::from(sx);
                let start =
                    usize::try_from(index).map_err(|_| PanelCropError::SourceMismatch)? * channels;
                let pixel = source
                    .samples
                    .get(start..start + channels)
                    .ok_or(PanelCropError::SourceMismatch)?;
                samples.extend_from_slice(pixel);
            }
        }
        Ok(Pixels {
            size,
            layout: source.layout,
            samples,
        })
    }
}
