use std::{
    error::Error,
    io::Cursor,
    iter,
    ops::RangeInclusive,
    panic::{self, AssertUnwindSafe},
};

use image_webp::WebPDecoder;
use jpeg_decoder::{CodingProcess, PixelFormat};
use png::{ColorType, Transformations};
use zune_jpeg::{
    JpegDecoder, SampleRatios,
    zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions},
};

use crate::{
    ImageFormat, ImagingError, Size,
    transcode::{Layout, Pixels},
};

/// The most memory one decode may take, its decoder's working buffers and the pixels it hands back counted together.
pub(crate) const MAX_DECODED_BYTES: u64 = 256 * 1024 * 1024;
const RGB_BYTES_PER_PIXEL: u64 = 3;
/// Each sample of a progressive JPEG keeps a 16-bit coefficient at full size until its last scan.
const COEFFICIENT_BYTES: u64 = 2;
/// Each sample of a lossless JPEG is held as a difference of 32 bits and a result of 16 until the whole image is read, which is more than its pixels take afterwards.
const LOSSLESS_SAMPLE_BYTES: u64 = 6;
/// The samples of a lossless JPEG in any other precision than eight bits are held four times over while the decoder puts them together, in 16 bits each.
const DEEP_LOSSLESS_SAMPLE_BYTES: u64 = 8;
/// The one precision the decoder hands back a byte a sample for.
const BYTE_PRECISION: u8 = 8;
/// The precisions a lossless JPEG can have.
const LOSSLESS_PRECISIONS: RangeInclusive<u8> = 2..=16;
/// The widest block a JPEG pads its samples to, which its coefficients take room for.
const MAX_JPEG_MCU_EDGE: u64 = 32;
const JPEG_BLOCK_EDGE: u64 = 8;
/// The rows a JPEG is turned into pixels from, at the widest a JPEG can be.
const JPEG_ROW_BYTES: u64 = 8 * 1024 * 1024;
/// The WebP decoder's working buffers per pixel, at most a 32-bit ARGB plane for a lossless image.
pub(crate) const WEBP_WORKING_BYTES_PER_PIXEL: u64 = 4;
const OPAQUE: u8 = u8::MAX;
const MAX_PANEL_EXIF_BYTES: usize = 64 * 1024;
const EXIF_HEADER: &[u8] = b"Exif\0\0";
const ORIENTATION_TAG: u16 = 0x0112;
const SHORT_TYPE: u16 = 3;
const APP0: u8 = 0xe0;
/// An APP0 segment of this many bytes makes zune-jpeg read one more than it holds, and so find other headers after it than any other decoder.
const MISREAD_APP0_BYTES: usize = 4;
const APP1: u8 = 0xe1;
const PROGRESSIVE_FRAME: u8 = 0xc2;
const START_OF_SCAN: u8 = 0xda;
const END_OF_IMAGE: u8 = 0xd9;
const PNG_MAX_CHANNELS: u64 = 4;
const PNG_METADATA_BUDGET: u64 = 1024 * 1024;

/// What becomes of the samples a decoder hands back, since turning them into RGB holds both at once.
#[derive(Clone, Copy, PartialEq, Eq)]
enum KeptAs {
    Stored,
    Rgb,
}

pub(crate) struct Source<'bytes> {
    bytes: &'bytes [u8],
    pub(crate) format: ImageFormat,
    pub(crate) size: Size,
}

pub(crate) struct Decoded {
    pub(crate) size: Size,
    pub(crate) rgb: Vec<u8>,
    pub(crate) is_upright: bool,
}

impl<'bytes> Source<'bytes> {
    pub(crate) fn probe(bytes: &'bytes [u8]) -> Result<Self, ImagingError> {
        let format = ImageFormat::sniff(bytes).ok_or(ImagingError::Unsupported)?;
        let size = guarded(format, || match format {
            ImageFormat::Jpeg => jpeg_size(bytes),
            ImageFormat::Png => png_size(bytes),
            ImageFormat::Webp => webp_size(bytes),
        })?;
        if size.is_empty() {
            return Err(ImagingError::Damaged { format });
        }
        Ok(Self {
            bytes,
            format,
            size,
        })
    }

    pub(crate) fn has_still_panel_coordinates(&self) -> Result<bool, ImagingError> {
        guarded(self.format, || match self.format {
            ImageFormat::Jpeg => Ok(true),
            ImageFormat::Png => {
                let failed =
                    |error: png::DecodingError| undecodable(ImageFormat::Png)(error.into());
                let mut reader = png_decoder(self.bytes, PNG_METADATA_BUDGET)
                    .read_info()
                    .map_err(failed)?;
                if reader.info().animation_control().is_some() {
                    return Ok(false);
                }
                png_buffer_length(&reader, self.size, KeptAs::Stored)?;
                reader.finish().map_err(failed)?;
                Ok(reader
                    .info()
                    .exif_metadata
                    .as_deref()
                    .is_none_or(exif_is_upright))
            }
            ImageFormat::Webp => {
                let mut decoder = webp_decoder(self.bytes)?;
                decoder.set_memory_limit(MAX_PANEL_EXIF_BYTES);
                Ok(!decoder.is_animated()
                    && decoder
                        .exif_metadata()
                        .is_ok_and(|exif| exif.as_deref().is_none_or(exif_is_upright)))
            }
        })
    }

    /// How the stored pixels are turned to be shown, or None for an image whose shown pixels cannot be told.
    pub(crate) fn shown_as(&self) -> Result<Option<Orientation>, ImagingError> {
        match self.format {
            ImageFormat::Jpeg => Ok(jpeg_orientation(self.bytes)),
            ImageFormat::Png | ImageFormat::Webp => Ok(self
                .has_still_panel_coordinates()?
                .then_some(Orientation::Upright)),
        }
    }

    /// How the stored pixels are turned to be shown, upright where the file tells nothing that can be read.
    pub(crate) fn turned_as(&self) -> Orientation {
        let told = guarded(self.format, || {
            Ok(match self.format {
                ImageFormat::Jpeg => jpeg_orientation(self.bytes),
                ImageFormat::Png => png_decoder(self.bytes, PNG_METADATA_BUDGET)
                    .read_info()
                    .ok()
                    .and_then(|reader| exif_orientation(reader.info().exif_metadata.as_deref()?)),
                ImageFormat::Webp => {
                    let mut decoder = webp_decoder(self.bytes)?;
                    decoder.set_memory_limit(MAX_PANEL_EXIF_BYTES);
                    let exif = decoder.exif_metadata().ok().flatten();
                    exif.and_then(|exif| exif_orientation(&exif))
                }
            })
        });
        told.ok().flatten().unwrap_or(Orientation::Upright)
    }

    pub(crate) fn crop_pixels(&self) -> Result<Pixels, ImagingError> {
        guarded(self.format, || match self.format {
            ImageFormat::Jpeg => jpeg_pixels(self.bytes, self.size),
            ImageFormat::Png => {
                let (frame, samples) = read_png_pixels(self.bytes, self.size, KeptAs::Stored)?;
                let layout = match frame.color_type {
                    ColorType::Rgb => Layout::Rgb,
                    ColorType::Rgba => Layout::Rgba,
                    ColorType::Grayscale => Layout::Grey,
                    ColorType::GrayscaleAlpha => Layout::GreyAlpha,
                    ColorType::Indexed => return Err(ImagingError::Unsupported),
                };
                Ok(Pixels {
                    size: Size {
                        width: frame.width,
                        height: frame.height,
                    },
                    layout,
                    samples,
                })
            }
            ImageFormat::Webp => crate::transcode::decode_webp(self.bytes),
        })
    }

    /// A JPEG decodes at the smallest of its built-in DCT scales still `at_least` as large in one direction, or in full when asked for all of it, since one a pixel wide is that wide at every scale; a lossless JPEG, which has no such scales, and other formats always decode in full.
    pub(crate) fn decode(&self, at_least: Size) -> Result<Decoded, ImagingError> {
        let Self {
            bytes,
            format,
            size,
        } = *self;
        guarded(format, || match format {
            ImageFormat::Jpeg => decode_jpeg(bytes, size, at_least),
            ImageFormat::Png => decode_png(bytes, size),
            ImageFormat::Webp => decode_webp(bytes, size),
        })
    }
}

pub(crate) fn ensure_within_budget(size: Size, bytes: u64) -> Result<(), ImagingError> {
    if bytes > MAX_DECODED_BYTES {
        return Err(ImagingError::TooLarge {
            size,
            bytes,
            limit: MAX_DECODED_BYTES,
        });
    }
    Ok(())
}

pub(crate) fn as_u64(length: usize) -> u64 {
    u64::try_from(length).unwrap_or(u64::MAX)
}

fn rgb_bytes(size: Size) -> u64 {
    size.pixels().saturating_mul(RGB_BYTES_PER_PIXEL)
}

/// Image decoders can panic on a damaged image, so a panic here becomes an error.
fn guarded<T>(
    format: ImageFormat,
    decode: impl FnOnce() -> Result<T, ImagingError>,
) -> Result<T, ImagingError> {
    panic::catch_unwind(AssertUnwindSafe(decode)).unwrap_or(Err(ImagingError::Damaged { format }))
}

fn undecodable(format: ImageFormat) -> impl FnOnce(Box<dyn Error + Send + Sync>) -> ImagingError {
    move |source| ImagingError::Undecodable { format, source }
}

fn jpeg_size(bytes: &[u8]) -> Result<Size, ImagingError> {
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    decoder
        .read_info()
        .map_err(|error| undecodable(ImageFormat::Jpeg)(error.into()))?;
    let info = decoder.info().ok_or(ImagingError::Damaged {
        format: ImageFormat::Jpeg,
    })?;
    Ok(Size {
        width: u32::from(info.width),
        height: u32::from(info.height),
    })
}

fn decode_jpeg(bytes: &[u8], source: Size, at_least: Size) -> Result<Decoded, ImagingError> {
    let failed = |error: jpeg_decoder::Error| undecodable(ImageFormat::Jpeg)(error.into());
    let damaged = || ImagingError::Damaged {
        format: ImageFormat::Jpeg,
    };
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    decoder.read_info().map_err(failed)?;
    let info = decoder.info().ok_or_else(damaged)?;
    let pixels = if info.coding_process == CodingProcess::Lossless {
        lossless_jpeg_samples(bytes, source, &mut decoder)?
    } else {
        let scaled = if at_least.covers(source) {
            source
        } else {
            let (width, height) = decoder
                .scale(clamped(at_least.width), clamped(at_least.height))
                .map_err(failed)?;
            Size {
                width: u32::from(width),
                height: u32::from(height),
            }
        };
        let needed = jpeg_decode_bytes(source, scaled, info);
        ensure_within_budget(source, needed)?;
        decoder.set_max_decoding_buffer_size(usize::try_from(needed).unwrap_or(usize::MAX));
        decoder.decode().map_err(failed)?
    };
    let info = decoder.info().ok_or_else(damaged)?;
    let rgb = match info.pixel_format {
        PixelFormat::RGB24 => pixels,
        PixelFormat::L8 | PixelFormat::L16 => grey_to_rgb(&pixels),
        PixelFormat::CMYK32 => cmyk_to_rgb(&pixels),
    };
    Ok(Decoded {
        size: Size {
            width: u32::from(info.width),
            height: u32::from(info.height),
        },
        rgb,
        is_upright: decoder.exif_data().is_none_or(exif_is_upright),
    })
}

/// The samples of a whole lossless JPEG in eight bits each, since the decoder cuts one it is told to shrink and hands back 16 bits in the machine's own order for any other precision.
fn lossless_jpeg_samples(
    bytes: &[u8],
    size: Size,
    decoder: &mut jpeg_decoder::Decoder<&[u8]>,
) -> Result<Vec<u8>, ImagingError> {
    let damaged = || ImagingError::Damaged {
        format: ImageFormat::Jpeg,
    };
    let info = decoder.info().ok_or_else(damaged)?;
    let precision = jpeg_frame(bytes).ok_or_else(damaged)?.precision;
    let samples = size.pixels().saturating_mul(channels(info.pixel_format));
    let sample_bytes = if precision == BYTE_PRECISION {
        LOSSLESS_SAMPLE_BYTES
    } else {
        DEEP_LOSSLESS_SAMPLE_BYTES
    };
    ensure_within_budget(size, samples.saturating_mul(sample_bytes))?;
    let stored = decoder
        .decode()
        .map_err(|error| undecodable(ImageFormat::Jpeg)(error.into()))?;
    in_eight_bits(stored, precision)
        .filter(|eight_bit| as_u64(eight_bit.len()) == samples)
        .ok_or_else(damaged)
}

fn in_eight_bits(samples: Vec<u8>, precision: u8) -> Option<Vec<u8>> {
    if precision == BYTE_PRECISION {
        return Some(samples);
    }
    if !LOSSLESS_PRECISIONS.contains(&precision) {
        return None;
    }
    let brightest = (1_u32 << precision) - 1;
    let (deep, _) = samples.as_chunks::<2>();
    Some(
        deep.iter()
            .map(|sample| {
                let level = u32::from(u16::from_ne_bytes(*sample));
                let rounded = (level * u32::from(u8::MAX) + brightest / 2) / brightest;
                u8::try_from(rounded).unwrap_or(u8::MAX)
            })
            .collect(),
    )
}

const fn channels(format: PixelFormat) -> u64 {
    match format {
        PixelFormat::L8 | PixelFormat::L16 => 1,
        PixelFormat::RGB24 => 3,
        PixelFormat::CMYK32 => 4,
    }
}

/// The pixels at full size in as many channels as the file holds, except that ink becomes RGB.
fn jpeg_pixels(bytes: &[u8], size: Size) -> Result<Pixels, ImagingError> {
    let failed = |error: jpeg_decoder::Error| undecodable(ImageFormat::Jpeg)(error.into());
    let damaged = || ImagingError::Damaged {
        format: ImageFormat::Jpeg,
    };
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    decoder.read_info().map_err(failed)?;
    let info = decoder.info().ok_or_else(damaged)?;
    let samples = if info.coding_process == CodingProcess::Lossless {
        lossless_jpeg_samples(bytes, size, &mut decoder)?
    } else {
        let planes = jpeg_frame(bytes)
            .and_then(|frame| frame.plane_samples())
            .ok_or_else(damaged)?;
        let interleaved = match channels(info.pixel_format) {
            1 => 0,
            channels => channels,
        };
        let held = planes.saturating_mul(held_sample_bytes(info.coding_process));
        let needed = size
            .pixels()
            .saturating_mul(interleaved)
            .saturating_add(planes)
            .saturating_add(held);
        if needed > MAX_DECODED_BYTES
            && info.pixel_format == PixelFormat::RGB24
            && jpeg_first_scan(bytes).is_some_and(|scan| scan.needs_no_planes(bytes))
        {
            return jpeg_pixels_without_planes(bytes, size, held);
        }
        ensure_within_budget(size, needed)?;
        decoder.decode().map_err(failed)?
    };
    drop(decoder);
    let (layout, samples) = match info.pixel_format {
        PixelFormat::L8 | PixelFormat::L16 => (Layout::Grey, samples),
        PixelFormat::CMYK32 => (Layout::Rgb, cmyk_to_rgb(&samples)),
        PixelFormat::RGB24 => (Layout::Rgb, samples),
    };
    Ok(Pixels {
        size,
        layout,
        samples,
    })
}

/// How many bytes the decoder holds of each sample of a JPEG with DCT scales until the whole image is read, beside the finished one.
const fn held_sample_bytes(process: CodingProcess) -> u64 {
    match process {
        CodingProcess::DctProgressive => COEFFICIENT_BYTES,
        CodingProcess::DctSequential | CodingProcess::Lossless => 0,
    }
}

/// Decodes a colour JPEG straight into its pixels, for one too large to hold in separate planes as well.
fn jpeg_pixels_without_planes(
    bytes: &[u8],
    size: Size,
    coefficients: u64,
) -> Result<Pixels, ImagingError> {
    let needed = rgb_bytes(size)
        .saturating_add(coefficients)
        .saturating_add(JPEG_ROW_BYTES);
    ensure_within_budget(size, needed)?;
    let mut decoder =
        JpegDecoder::new_with_options(ZCursor::new(bytes), options_without_planes(size));
    let samples = decoder
        .decode()
        .map_err(|error| undecodable(ImageFormat::Jpeg)(error.to_string().into()))?;
    let is_whole = decoder.output_colorspace() == Some(ColorSpace::RGB)
        && as_u64(samples.len()) == rgb_bytes(size);
    if !is_whole {
        return Err(ImagingError::Damaged {
            format: ImageFormat::Jpeg,
        });
    }
    Ok(Pixels {
        size,
        layout: Layout::Rgb,
        samples,
    })
}

fn options_without_planes(size: Size) -> DecoderOptions {
    DecoderOptions::default()
        .set_strict_mode(true)
        .set_max_width(clamped(size.width).into())
        .set_max_height(clamped(size.height).into())
        .jpeg_set_out_colorspace(ColorSpace::RGB)
}

fn jpeg_decode_bytes(source: Size, scaled: Size, info: jpeg_decoder::ImageInfo) -> u64 {
    let samples_per_pixel = as_u64(info.pixel_format.pixel_bytes());
    let scaled_bytes = scaled
        .pixels()
        .saturating_mul(samples_per_pixel.saturating_mul(2))
        .saturating_add(rgb_bytes(scaled));
    let padded_pixels = u64::from(source.width)
        .next_multiple_of(MAX_JPEG_MCU_EDGE)
        .saturating_mul(u64::from(source.height).next_multiple_of(MAX_JPEG_MCU_EDGE));
    let held_bytes = padded_pixels
        .saturating_mul(samples_per_pixel.saturating_mul(held_sample_bytes(info.coding_process)));
    scaled_bytes.saturating_add(held_bytes)
}

fn png_decoder(bytes: &[u8], budget: u64) -> png::Decoder<Cursor<&[u8]>> {
    let mut decoder = png::Decoder::new_with_limits(
        Cursor::new(bytes),
        png::Limits {
            bytes: usize::try_from(budget).unwrap_or(usize::MAX),
        },
    );
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    decoder.set_transformations(Transformations::normalize_to_color8());
    decoder
}

fn png_size(bytes: &[u8]) -> Result<Size, ImagingError> {
    let mut decoder = png_decoder(bytes, PNG_METADATA_BUDGET);
    let info = decoder
        .read_header_info()
        .map_err(|error| undecodable(ImageFormat::Png)(error.into()))?;
    Ok(Size {
        width: info.width,
        height: info.height,
    })
}

fn decode_png(bytes: &[u8], size: Size) -> Result<Decoded, ImagingError> {
    let (frame, pixels) = read_png_pixels(bytes, size, KeptAs::Rgb)?;
    let rgb = match frame.color_type {
        ColorType::Rgb => pixels,
        ColorType::Rgba => rgba_on_white(&pixels),
        ColorType::Grayscale => grey_to_rgb(&pixels),
        ColorType::GrayscaleAlpha => grey_alpha_on_white(&pixels),
        ColorType::Indexed => return Err(ImagingError::Unsupported),
    };
    Ok(Decoded {
        size: Size {
            width: frame.width,
            height: frame.height,
        },
        rgb,
        is_upright: true,
    })
}

fn read_png_pixels(
    bytes: &[u8],
    size: Size,
    kept_as: KeptAs,
) -> Result<(png::OutputInfo, Vec<u8>), ImagingError> {
    let failed = |error: png::DecodingError| undecodable(ImageFormat::Png)(error.into());
    let caller_bytes = size.pixels().saturating_mul(PNG_MAX_CHANNELS);
    ensure_within_budget(size, caller_bytes.saturating_add(PNG_METADATA_BUDGET))?;
    let mut reader = png_decoder(bytes, MAX_DECODED_BYTES - caller_bytes)
        .read_info()
        .map_err(failed)?;
    let length = png_buffer_length(&reader, size, kept_as)?;
    let mut pixels = vec![0; length];
    let frame = reader.next_frame(&mut pixels).map_err(failed)?;
    pixels.truncate(frame.buffer_size());
    Ok((frame, pixels))
}

fn png_buffer_length(
    reader: &png::Reader<Cursor<&[u8]>>,
    size: Size,
    kept_as: KeptAs,
) -> Result<usize, ImagingError> {
    let length = reader.output_buffer_size().ok_or(ImagingError::Damaged {
        format: ImageFormat::Png,
    })?;
    let is_converted = kept_as == KeptAs::Rgb && reader.output_color_type().0 != ColorType::Rgb;
    let conversion_bytes = if is_converted { rgb_bytes(size) } else { 0 };
    ensure_within_budget(size, as_u64(length).saturating_add(conversion_bytes))?;
    Ok(length)
}

fn webp_decoder(bytes: &[u8]) -> Result<WebPDecoder<Cursor<&[u8]>>, ImagingError> {
    let mut decoder = WebPDecoder::new(Cursor::new(bytes))
        .map_err(|error| undecodable(ImageFormat::Webp)(error.into()))?;
    decoder.set_memory_limit(usize::try_from(MAX_DECODED_BYTES).unwrap_or(usize::MAX));
    Ok(decoder)
}

fn webp_size(bytes: &[u8]) -> Result<Size, ImagingError> {
    let (width, height) = webp_decoder(bytes)?.dimensions();
    Ok(Size { width, height })
}

fn decode_webp(bytes: &[u8], size: Size) -> Result<Decoded, ImagingError> {
    let mut decoder = webp_decoder(bytes)?;
    let length = decoder.output_buffer_size().ok_or(ImagingError::Damaged {
        format: ImageFormat::Webp,
    })?;
    let working_bytes = size.pixels().saturating_mul(WEBP_WORKING_BYTES_PER_PIXEL);
    let conversion_bytes = if decoder.has_alpha() {
        rgb_bytes(size)
    } else {
        0
    };
    ensure_within_budget(
        size,
        as_u64(length)
            .saturating_add(working_bytes)
            .saturating_add(conversion_bytes),
    )?;
    let mut pixels = vec![0; length];
    decoder
        .read_image(&mut pixels)
        .map_err(|error| undecodable(ImageFormat::Webp)(error.into()))?;
    let (width, height) = decoder.dimensions();
    let rgb = if decoder.has_alpha() {
        rgba_on_white(&pixels)
    } else {
        pixels
    };
    Ok(Decoded {
        size: Size { width, height },
        rgb,
        is_upright: true,
    })
}

/// The segments ahead of the pixels with their markers, the last of which has no payload here and starts the scan or ends the image unless the file is damaged before that.
fn jpeg_segments(bytes: &[u8]) -> impl Iterator<Item = (u8, &[u8])> {
    const SOI: &[u8] = b"\xff\xd8";
    let mut rest = bytes.strip_prefix(SOI);
    iter::from_fn(move || {
        loop {
            let ahead = rest.take()?;
            let marker_start = ahead.iter().position(|byte| *byte == 0xff)?;
            let prefixed = ahead.get(marker_start..)?;
            let marker_offset = prefixed.iter().position(|byte| *byte != 0xff)?;
            let (&marker, following) = prefixed.get(marker_offset..)?.split_first()?;
            match marker {
                START_OF_SCAN | END_OF_IMAGE => return Some((marker, &[][..])),
                0x00 | 0x01 | 0xd0..=0xd7 => rest = Some(following),
                _ => {
                    let (length, payload) = following.split_first_chunk::<2>()?;
                    let length =
                        usize::from(u16::from_be_bytes(*length)).checked_sub(length.len())?;
                    let (segment, remaining) = payload.split_at_checked(length)?;
                    rest = Some(remaining);
                    return Some((marker, segment));
                }
            }
        }
    })
}

/// Reads every EXIF segment ahead of the pixels, because the decoder reports only the last, and answers None when they disagree.
fn jpeg_orientation(bytes: &[u8]) -> Option<Orientation> {
    let mut found = None;
    for (marker, segment) in jpeg_segments(bytes) {
        if matches!(marker, START_OF_SCAN | END_OF_IMAGE) {
            return Some(found.unwrap_or(Orientation::Upright));
        }
        if marker == APP1 && segment.starts_with(EXIF_HEADER) {
            let orientation = exif_orientation(segment)?;
            if found.is_some_and(|earlier| earlier != orientation) {
                return None;
            }
            found = Some(orientation);
        }
    }
    None
}

/// What a frame header tells of an image and of how its colours are stored.
#[derive(Debug, PartialEq, Eq)]
struct JpegFrame {
    /// How many bits each sample has.
    precision: u8,
    size: Size,
    is_progressive: bool,
    /// How many blocks each colour has in a unit, across and down.
    sampling: Vec<(u8, u8)>,
}

impl JpegFrame {
    fn read(marker: u8, header: &[u8]) -> Option<Self> {
        let (&[precision, high, low, wide, narrow, count], components) =
            header.split_first_chunk::<6>()?;
        let (components, _) = components.get(..usize::from(count) * 3)?.as_chunks::<3>();
        Some(Self {
            precision,
            size: Size {
                width: u16::from_be_bytes([wide, narrow]).into(),
                height: u16::from_be_bytes([high, low]).into(),
            },
            is_progressive: marker == PROGRESSIVE_FRAME,
            sampling: components
                .iter()
                .map(|[_, factors, _]| (factors >> 4, factors & 0x0f))
                .collect(),
        })
    }

    fn finest_sampling(&self) -> Option<(u8, u8)> {
        let across = self.sampling.iter().map(|(across, _)| *across).max()?;
        let down = self.sampling.iter().map(|(_, down)| *down).max()?;
        Some((across, down))
    }

    /// How many samples the decoder keeps for all colours together, each padded to whole blocks and most often fewer for the two of chroma.
    fn plane_samples(&self) -> Option<u64> {
        let (across, down) = self.finest_sampling()?;
        let blocks = |edge: u32, factor: u8| {
            u64::from(edge).div_ceil((u64::from(factor) * JPEG_BLOCK_EDGE).max(1))
        };
        let units = blocks(self.size.width, across) * blocks(self.size.height, down);
        let blocks_in_unit: u64 = self
            .sampling
            .iter()
            .map(|(across, down)| u64::from(*across) * u64::from(*down))
            .sum();
        Some(units * blocks_in_unit * JPEG_BLOCK_EDGE * JPEG_BLOCK_EDGE)
    }
}

fn jpeg_frame(bytes: &[u8]) -> Option<JpegFrame> {
    let (marker, header) = jpeg_segments(bytes).find(|(marker, _)| is_start_of_frame(*marker))?;
    JpegFrame::read(marker, header)
}

/// The headers ahead of a JPEG's pixels and where those begin.
#[derive(Debug, PartialEq, Eq)]
struct FirstScan {
    frame: JpegFrame,
    holds_every_colour: bool,
    begins_at: usize,
}

impl FirstScan {
    /// Whether zune-jpeg draws this image right, since it mixes up the colours of a sequential one in separate scans and of one whose brightness is stored smaller than they are.
    fn needs_no_planes(&self, bytes: &[u8]) -> bool {
        let brightness = self.frame.sampling.first().copied();
        (self.frame.is_progressive || self.holds_every_colour)
            && brightness == self.frame.finest_sampling()
            && self.is_what_zune_reads(bytes)
    }

    /// Keeps a file made to show each decoder other headers from being checked as one image and drawn as another.
    fn is_what_zune_reads(&self, bytes: &[u8]) -> bool {
        let mut stream = Cursor::new(bytes);
        let mut decoder =
            JpegDecoder::new_with_options(&mut stream, options_without_planes(self.frame.size));
        let has_read = decoder.decode_headers().is_ok();
        let Some(read) = decoder.info().filter(|_| has_read) else {
            return false;
        };
        drop(decoder);
        let sampling = match self.frame.finest_sampling() {
            Some((1, 1)) => SampleRatios::None,
            Some((2, 1)) => SampleRatios::H,
            Some((1, 2)) => SampleRatios::V,
            Some((2, 2)) => SampleRatios::HV,
            Some((across, down)) => SampleRatios::Generic(across.into(), down.into()),
            None => return false,
        };
        u32::from(read.width) == self.frame.size.width
            && u32::from(read.height) == self.frame.size.height
            && usize::from(read.components) == self.frame.sampling.len()
            && read.sample_ratio == sampling
            && read.sof.is_progressive() == self.frame.is_progressive
            && stream.position() == as_u64(self.begins_at)
    }
}

/// None where the segments ahead of the first scan do not follow each other in the one way every decoder reads alike.
fn jpeg_first_scan(bytes: &[u8]) -> Option<FirstScan> {
    const SOI: &[u8] = b"\xff\xd8";
    let mut rest = bytes.strip_prefix(SOI)?;
    let mut frame = None;
    loop {
        let Some((&[0xff, marker, high, low], payload)) = rest.split_first_chunk::<4>() else {
            return None;
        };
        if matches!(marker, 0x00..=0xbf | 0xd0..=0xd9 | 0xff) {
            return None;
        }
        let length = usize::from(u16::from_be_bytes([high, low])).checked_sub(2)?;
        let (segment, following) = payload.split_at_checked(length)?;
        if marker == APP0 && segment.len() == MISREAD_APP0_BYTES {
            return None;
        }
        if marker == START_OF_SCAN {
            let frame: JpegFrame = frame?;
            return Some(FirstScan {
                holds_every_colour: usize::from(*segment.first()?) == frame.sampling.len(),
                frame,
                begins_at: bytes.len() - following.len(),
            });
        }
        if is_start_of_frame(marker) && frame.replace(JpegFrame::read(marker, segment)?).is_some() {
            return None;
        }
        rest = following;
    }
}

/// Every frame marker lies in one range with three markers of other meanings.
const fn is_start_of_frame(marker: u8) -> bool {
    matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc)
}

/// EXIF's eight ways to turn or mirror stored pixels before they are shown.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Orientation {
    Upright,
    Mirrored,
    HalfTurn,
    Flipped,
    Transposed,
    QuarterTurn,
    Transversed,
    ThreeQuarterTurn,
}

impl Orientation {
    const fn from_exif(value: u16) -> Option<Self> {
        Some(match value {
            1 => Self::Upright,
            2 => Self::Mirrored,
            3 => Self::HalfTurn,
            4 => Self::Flipped,
            5 => Self::Transposed,
            6 => Self::QuarterTurn,
            7 => Self::Transversed,
            8 => Self::ThreeQuarterTurn,
            _ => return None,
        })
    }

    pub(crate) const fn is_sideways(self) -> bool {
        matches!(
            self,
            Self::Transposed | Self::QuarterTurn | Self::Transversed | Self::ThreeQuarterTurn
        )
    }

    pub(crate) const fn shown_size(self, Size { width, height }: Size) -> Size {
        match self {
            Self::Upright | Self::Mirrored | Self::HalfTurn | Self::Flipped => {
                Size { width, height }
            }
            Self::Transposed | Self::QuarterTurn | Self::Transversed | Self::ThreeQuarterTurn => {
                Size {
                    width: height,
                    height: width,
                }
            }
        }
    }

    /// Where the pixel shown at `x`, `y` is stored in an image of this stored size.
    pub(crate) const fn stored_pixel(
        self,
        Size { width, height }: Size,
        (x, y): (u32, u32),
    ) -> (u32, u32) {
        match self {
            Self::Upright => (x, y),
            Self::Mirrored => (width - 1 - x, y),
            Self::HalfTurn => (width - 1 - x, height - 1 - y),
            Self::Flipped => (x, height - 1 - y),
            Self::Transposed => (y, x),
            Self::QuarterTurn => (y, height - 1 - x),
            Self::Transversed => (width - 1 - y, height - 1 - x),
            Self::ThreeQuarterTurn => (width - 1 - y, x),
        }
    }
}

fn exif_is_upright(exif: &[u8]) -> bool {
    exif_orientation(exif) == Some(Orientation::Upright)
}

/// None when the orientation cannot be read or is given in different ways.
fn exif_orientation(exif: &[u8]) -> Option<Orientation> {
    let tiff = exif.strip_prefix(EXIF_HEADER).unwrap_or(exif);
    let little_endian = match tiff.get(..4)? {
        b"II*\0" => true,
        b"MM\0*" => false,
        _ => return None,
    };
    let short = if little_endian {
        u16::from_le_bytes
    } else {
        u16::from_be_bytes
    };
    let long = if little_endian {
        u32::from_le_bytes
    } else {
        u32::from_be_bytes
    };
    let directory = usize::try_from(long(tiff.get(4..8)?.try_into().ok()?)).ok()?;
    let (count, entries) = tiff.get(directory..)?.split_first_chunk::<2>()?;
    let count = usize::from(short(*count));
    let entries = entries.get(..count * 12)?;
    let (entries, _) = entries.as_chunks::<12>();
    let mut found = None;
    for &[
        tag0,
        tag1,
        type0,
        type1,
        count0,
        count1,
        count2,
        count3,
        value0,
        value1,
        _,
        _,
    ] in entries
    {
        if short([tag0, tag1]) != ORIENTATION_TAG {
            continue;
        }
        let is_one_short =
            short([type0, type1]) == SHORT_TYPE && long([count0, count1, count2, count3]) == 1;
        let orientation = Orientation::from_exif(short([value0, value1]))?;
        if !is_one_short || found.is_some_and(|earlier| earlier != orientation) {
            return None;
        }
        found = Some(orientation);
    }
    Some(found.unwrap_or(Orientation::Upright))
}

fn clamped(length: u32) -> u16 {
    u16::try_from(length).unwrap_or(u16::MAX)
}

fn to_rgb<const CHANNELS: usize>(
    pixels: &[u8],
    convert: impl Fn([u8; CHANNELS]) -> [u8; 3],
) -> Vec<u8> {
    let (whole, _) = pixels.as_chunks::<CHANNELS>();
    let mut rgb = Vec::with_capacity(whole.len().saturating_mul(3));
    for &pixel in whole {
        rgb.extend_from_slice(&convert(pixel));
    }
    rgb
}

fn grey_to_rgb(grey: &[u8]) -> Vec<u8> {
    to_rgb(grey, |[level]| [level; 3])
}

fn grey_alpha_on_white(pixels: &[u8]) -> Vec<u8> {
    to_rgb(pixels, |[level, alpha]| [on_white(level, alpha); 3])
}

fn rgba_on_white(pixels: &[u8]) -> Vec<u8> {
    to_rgb(pixels, |[red, green, blue, alpha]| {
        [red, green, blue].map(|channel| on_white(channel, alpha))
    })
}

fn on_white(channel: u8, alpha: u8) -> u8 {
    let blended = (u32::from(channel) * u32::from(alpha)
        + u32::from(OPAQUE) * u32::from(OPAQUE - alpha)
        + u32::from(OPAQUE) / 2)
        / u32::from(OPAQUE);
    u8::try_from(blended).unwrap_or(OPAQUE)
}

fn cmyk_to_rgb(pixels: &[u8]) -> Vec<u8> {
    to_rgb(pixels, |[cyan, magenta, yellow, black]| {
        [cyan, magenta, yellow].map(|ink| {
            let light = u32::from(OPAQUE - ink) * u32::from(OPAQUE - black);
            u8::try_from(light / u32::from(OPAQUE)).unwrap_or(OPAQUE)
        })
    })
}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::full_chroma_scan_jpeg;

    use super::*;

    fn encoded(
        size: (u16, u16),
        sampling: jpeg_encoder::SamplingFactor,
        change: impl FnOnce(&mut jpeg_encoder::Encoder<&mut Vec<u8>>),
    ) -> Vec<u8> {
        let mut jpeg = Vec::new();
        let mut encoder = jpeg_encoder::Encoder::new(&mut jpeg, 90);
        encoder.set_sampling_factor(sampling);
        change(&mut encoder);
        let grey = vec![128; usize::from(size.0) * usize::from(size.1) * 3];
        encoder
            .encode(&grey, size.0, size.1, jpeg_encoder::ColorType::Rgb)
            .unwrap();
        jpeg
    }

    #[test]
    fn needs_planes_for_a_jpeg_that_zune_reads_as_another_than_was_checked() {
        use jpeg_encoder::SamplingFactor::{F_1_1, F_2_1, F_2_2};

        let page = encoded((64, 48), F_2_2, |_| {});
        let checked = jpeg_first_scan(&page).unwrap();
        let mut commented = page.clone();
        commented.splice(2..2, [0xff, 0xfe, 0, 2]);
        let others = [
            ("wider", encoded((80, 48), F_2_2, |_| {})),
            ("higher", encoded((64, 64), F_2_2, |_| {})),
            ("smaller", encoded((48, 32), F_2_2, |_| {})),
            ("in full colour", encoded((64, 48), F_1_1, |_| {})),
            ("in half colour", encoded((64, 48), F_2_1, |_| {})),
            (
                "in separate scans",
                encoded((64, 48), F_2_2, |page| {
                    page.set_optimized_huffman_tables(true);
                }),
            ),
            (
                "progressive",
                encoded((64, 48), F_2_2, |page| page.set_progressive(true)),
            ),
            ("beginning elsewhere", commented),
        ];

        assert!(checked.needs_no_planes(&page));
        for (kind, other) in others {
            assert!(!checked.is_what_zune_reads(&other), "{kind}");
        }
    }

    #[test]
    fn decodes_a_full_size_jpeg_at_a_quarter_of_its_size_when_a_thumbnail_needs_no_more() {
        let scan = full_chroma_scan_jpeg(3).unwrap();
        let source = Source::probe(&scan).unwrap();

        let decoded = source
            .decode(Size {
                width: 320,
                height: 480,
            })
            .unwrap();

        assert_eq!(
            decoded.size,
            Size {
                width: 450,
                height: 675
            }
        );
    }
}
