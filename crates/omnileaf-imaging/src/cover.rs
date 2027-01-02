use std::borrow::Cow;

use fast_image_resize::{
    FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer,
    images::{Image, ImageRef},
};
use jpeg_encoder::{ColorType, Encoder};

use crate::{
    ImagingError, PageFormat, Size, Thumbnail,
    decode::{Orientation, Source},
    transcode::transcode,
};

pub(crate) const MAX_COVER_WIDTH: u32 = 800;
pub(crate) const COVER_HEIGHT_PER_WIDTH: f64 = 1.5;
const COVER_QUALITIES: [u8; 8] = [85, 80, 75, 65, 55, 45, 35, 25];
const UPRIGHT_QUALITY: u8 = 85;
/// How many of a picture's pixels are shown while a cover is placed on it, about twice what a phone's screen has across.
const MAX_UPRIGHT_PIXELS: f64 = 4_000_000.0;
const MAX_JPEG_EDGE: u32 = 65_535;
/// How far a cut may reach past the foot of its picture, in the picture's pixels, as a cut told in fractions never ends on one.
const ROUNDING_PX: f64 = 1.0;
const RGB_CHANNELS: usize = 3;

/// The part of an upright picture a cover shows, in fractions of the picture's width and height; the cover's shape gives the height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CoverCut {
    pub left: f64,
    pub top: f64,
    pub width: f64,
}

/// A picture drawn upright as a JPEG, with the size the whole picture has.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UprightPicture {
    pub drawn: Thumbnail,
    pub whole: Size,
}

/// An area in pixels, whole or not.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Area {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// Makes a cover of its own pixels alone, upright and never larger than they are, in a JPEG of at most `most_bytes`.
pub fn draw_cover(
    image: &[u8],
    cut: CoverCut,
    most_bytes: usize,
) -> Result<Thumbnail, ImagingError> {
    let image = readable(image)?;
    let source = Source::probe(&image)?;
    let orientation = source.turned_as();
    let area = cut.area_on(orientation.shown_size(source.size))?;
    let width = whole(area.width).clamp(1, MAX_COVER_WIDTH);
    let output = Size {
        width,
        height: whole(f64::from(width) * COVER_HEIGHT_PER_WIDTH).max(1),
    };
    let rgb = drawn(&source, orientation, area, output)?;
    for quality in COVER_QUALITIES {
        let jpeg = encode(&rgb, output, quality)?;
        if jpeg.len() <= most_bytes {
            return Ok(Thumbnail { jpeg, size: output });
        }
    }
    Err(ImagingError::CoverTooLarge {
        size: output,
        most_bytes,
    })
}

/// Draws a whole JPEG, PNG or WebP picture upright, at a size a cover is placed on it at.
pub fn draw_upright(image: &[u8]) -> Result<UprightPicture, ImagingError> {
    let source = Source::probe(image)?;
    let orientation = source.turned_as();
    let shown = orientation.shown_size(source.size);
    let (width, height) = (f64::from(shown.width), f64::from(shown.height));
    let scale = (MAX_UPRIGHT_PIXELS / (width * height))
        .sqrt()
        .min(f64::from(MAX_JPEG_EDGE) / width.max(height))
        .min(1.0);
    let edge = |length: f64| whole(length * scale).clamp(1, MAX_JPEG_EDGE);
    let output = Size {
        width: edge(width),
        height: edge(height),
    };
    let area = Area {
        left: 0.0,
        top: 0.0,
        width,
        height,
    };
    let rgb = drawn(&source, orientation, area, output)?;
    Ok(UprightPicture {
        drawn: Thumbnail {
            jpeg: encode(&rgb, output, UPRIGHT_QUALITY)?,
            size: output,
        },
        whole: shown,
    })
}

/// A JPEG XL page as the reader shows it, and any other image as it is.
fn readable(image: &[u8]) -> Result<Cow<'_, [u8]>, ImagingError> {
    Ok(if PageFormat::sniff(image) == Some(PageFormat::Jxl) {
        Cow::Owned(transcode(image)?.bytes)
    } else {
        Cow::Borrowed(image)
    })
}

impl CoverCut {
    fn area_on(self, shown: Size) -> Result<Area, ImagingError> {
        let (shown_width, shown_height) = (f64::from(shown.width), f64::from(shown.height));
        let width = self.width * shown_width;
        let height = width * COVER_HEIGHT_PER_WIDTH;
        let (left, top) = (self.left * shown_width, self.top * shown_height);
        let is_on_picture = width > 0.0
            && left >= 0.0
            && top >= 0.0
            && left + width <= shown_width + ROUNDING_PX
            && top + height <= shown_height + ROUNDING_PX;
        if !is_on_picture {
            return Err(ImagingError::CoverOutside);
        }
        let (width, height) = (width.min(shown_width), height.min(shown_height));
        Ok(Area {
            left: left.min(shown_width - width),
            top: top.min(shown_height - height),
            width,
            height,
        })
    }
}

impl Area {
    /// The same area on the stored pixels of an image shown turned.
    fn as_stored(self, orientation: Orientation, stored: Size) -> Self {
        let Self {
            left,
            top,
            width,
            height,
        } = self;
        let from_right = |start: f64, length: f64| f64::from(stored.width) - start - length;
        let from_foot = |start: f64, length: f64| f64::from(stored.height) - start - length;
        let (left, top) = match orientation {
            Orientation::Upright => (left, top),
            Orientation::Mirrored => (from_right(left, width), top),
            Orientation::HalfTurn => (from_right(left, width), from_foot(top, height)),
            Orientation::Flipped => (left, from_foot(top, height)),
            Orientation::Transposed => (top, left),
            Orientation::QuarterTurn => (top, from_foot(left, width)),
            Orientation::Transversed => (from_right(top, height), from_foot(left, width)),
            Orientation::ThreeQuarterTurn => (from_right(top, height), left),
        };
        let (width, height) = if orientation.is_sideways() {
            (height, width)
        } else {
            (width, height)
        };
        Self {
            left: left.max(0.0),
            top: top.max(0.0),
            width,
            height,
        }
    }
}

/// The pixels of an area of the upright picture, resized as they are stored and turned only then, when there are few of them.
fn drawn(
    source: &Source<'_>,
    orientation: Orientation,
    area: Area,
    output: Size,
) -> Result<Vec<u8>, ImagingError> {
    let stored = area.as_stored(orientation, source.size);
    let stored_output = orientation.shown_size(output);
    let at_scale = |length: u32, drawn: u32, cut: f64| {
        whole((f64::from(length) * f64::from(drawn) / cut).ceil()).clamp(1, length)
    };
    let decoded = source.decode(Size {
        width: at_scale(source.size.width, stored_output.width, stored.width),
        height: at_scale(source.size.height, stored_output.height, stored.height),
    })?;
    let failed = |source: Box<dyn std::error::Error + Send + Sync>| ImagingError::Resize {
        size: decoded.size,
        source,
    };
    let across = f64::from(decoded.size.width) / f64::from(source.size.width);
    let down = f64::from(decoded.size.height) / f64::from(source.size.height);
    let pixels = ImageRef::new(
        decoded.size.width,
        decoded.size.height,
        &decoded.rgb,
        PixelType::U8x3,
    )
    .map_err(|error| failed(error.into()))?;
    let (left, top) = (stored.left * across, stored.top * down);
    let options = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3))
        .crop(
            left,
            top,
            (stored.width * across).min(f64::from(decoded.size.width) - left),
            (stored.height * down).min(f64::from(decoded.size.height) - top),
        );
    let mut resized = Image::new(stored_output.width, stored_output.height, PixelType::U8x3);
    Resizer::new()
        .resize(&pixels, &mut resized, &options)
        .map_err(|error| failed(error.into()))?;
    Ok(turned(resized.into_vec(), orientation, stored_output))
}

fn turned(rgb: Vec<u8>, orientation: Orientation, stored: Size) -> Vec<u8> {
    if orientation == Orientation::Upright {
        return rgb;
    }
    let (pixels, _) = rgb.as_chunks::<RGB_CHANNELS>();
    let shown = orientation.shown_size(stored);
    (0..shown.height)
        .flat_map(|y| (0..shown.width).map(move |x| (x, y)))
        .filter_map(|place| {
            let (x, y) = orientation.stored_pixel(stored, place);
            let at = u64::from(y) * u64::from(stored.width) + u64::from(x);
            pixels.get(usize::try_from(at).ok()?)
        })
        .flatten()
        .copied()
        .collect()
}

fn encode(rgb: &[u8], size: Size, quality: u8) -> Result<Vec<u8>, ImagingError> {
    let too_large = |_| ImagingError::TooLargeToEncode { size };
    let width = u16::try_from(size.width).map_err(too_large)?;
    let height = u16::try_from(size.height).map_err(too_large)?;
    let mut jpeg = Vec::new();
    Encoder::new(&mut jpeg, quality)
        .encode(rgb, width, height, ColorType::Rgb)
        .map_err(ImagingError::Encode)?;
    Ok(jpeg)
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a length of an image, which fits and is never negative"
)]
fn whole(length: f64) -> u32 {
    length.round() as u32
}
