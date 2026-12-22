use std::{
    error::Error,
    io::Cursor,
    panic::{self, AssertUnwindSafe},
};

use image_webp::WebPDecoder;
use jpeg_decoder::{CodingProcess, PixelFormat};
use png::{ColorType, Transformations};

use crate::{ImageFormat, ImagingError, Size};

/// The most memory one decode may take, its decoder's working buffers and the pixels it hands back counted together.
pub(crate) const MAX_DECODED_BYTES: u64 = 256 * 1024 * 1024;
const RGB_BYTES_PER_PIXEL: u64 = 3;
/// Each sample of a progressive JPEG keeps a 16-bit coefficient at full size until its last scan.
const COEFFICIENT_BYTES: u64 = 2;
/// The widest block a JPEG pads its samples to, which its coefficients take room for.
const MAX_JPEG_MCU_EDGE: u64 = 32;
/// The WebP decoder's working buffers per pixel, at most a 32-bit ARGB plane for a lossless image.
pub(crate) const WEBP_WORKING_BYTES_PER_PIXEL: u64 = 4;
const OPAQUE: u8 = u8::MAX;
const MAX_PANEL_EXIF_BYTES: usize = 64 * 1024;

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
                let mut reader = png_decoder(self.bytes).read_info().map_err(failed)?;
                if reader.info().animation_control().is_some() {
                    return Ok(false);
                }
                png_buffer_length(&reader, self.size)?;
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

    /// A JPEG decodes at the smallest of its built-in DCT scales still `at_least` as large in one direction, while other formats decode in full.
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
    let (width, height) = decoder
        .scale(clamped(at_least.width), clamped(at_least.height))
        .map_err(failed)?;
    let scaled = Size {
        width: u32::from(width),
        height: u32::from(height),
    };
    let info = decoder.info().ok_or_else(damaged)?;
    let needed = jpeg_decode_bytes(source, scaled, info);
    ensure_within_budget(source, needed)?;
    decoder.set_max_decoding_buffer_size(usize::try_from(needed).unwrap_or(usize::MAX));
    let pixels = decoder.decode().map_err(failed)?;
    let info = decoder.info().ok_or_else(damaged)?;
    let rgb = match info.pixel_format {
        PixelFormat::RGB24 => pixels,
        PixelFormat::L8 => grey_to_rgb(&pixels),
        PixelFormat::CMYK32 => cmyk_to_rgb(&pixels),
        PixelFormat::L16 => return Err(ImagingError::Unsupported),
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

fn jpeg_decode_bytes(source: Size, scaled: Size, info: jpeg_decoder::ImageInfo) -> u64 {
    let samples_per_pixel = as_u64(info.pixel_format.pixel_bytes());
    let scaled_bytes = scaled
        .pixels()
        .saturating_mul(samples_per_pixel.saturating_mul(2))
        .saturating_add(rgb_bytes(scaled));
    let coefficient_bytes = if info.coding_process == CodingProcess::DctProgressive {
        let padded_pixels = u64::from(source.width)
            .next_multiple_of(MAX_JPEG_MCU_EDGE)
            .saturating_mul(u64::from(source.height).next_multiple_of(MAX_JPEG_MCU_EDGE));
        padded_pixels.saturating_mul(samples_per_pixel.saturating_mul(COEFFICIENT_BYTES))
    } else {
        0
    };
    scaled_bytes.saturating_add(coefficient_bytes)
}

fn png_decoder(bytes: &[u8]) -> png::Decoder<Cursor<&[u8]>> {
    let mut decoder = png::Decoder::new_with_limits(
        Cursor::new(bytes),
        png::Limits {
            bytes: usize::try_from(MAX_DECODED_BYTES).unwrap_or(usize::MAX),
        },
    );
    decoder.set_transformations(Transformations::normalize_to_color8());
    decoder
}

fn png_size(bytes: &[u8]) -> Result<Size, ImagingError> {
    let reader = png_decoder(bytes)
        .read_info()
        .map_err(|error| undecodable(ImageFormat::Png)(error.into()))?;
    let info = reader.info();
    Ok(Size {
        width: info.width,
        height: info.height,
    })
}

fn decode_png(bytes: &[u8], size: Size) -> Result<Decoded, ImagingError> {
    let failed = |error: png::DecodingError| undecodable(ImageFormat::Png)(error.into());
    let mut reader = png_decoder(bytes).read_info().map_err(failed)?;
    let length = png_buffer_length(&reader, size)?;
    let mut pixels = vec![0; length];
    let frame = reader.next_frame(&mut pixels).map_err(failed)?;
    pixels.truncate(frame.buffer_size());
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

fn png_buffer_length(
    reader: &png::Reader<Cursor<&[u8]>>,
    size: Size,
) -> Result<usize, ImagingError> {
    let length = reader.output_buffer_size().ok_or(ImagingError::Damaged {
        format: ImageFormat::Png,
    })?;
    let conversion_bytes = match reader.output_color_type().0 {
        ColorType::Rgb => 0,
        ColorType::Rgba | ColorType::Grayscale | ColorType::GrayscaleAlpha | ColorType::Indexed => {
            rgb_bytes(size)
        }
    };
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

fn exif_is_upright(exif: &[u8]) -> bool {
    exif_orientation_is_upright(exif.strip_prefix(b"Exif\0\0").unwrap_or(exif)).unwrap_or(false)
}

fn exif_orientation_is_upright(tiff: &[u8]) -> Option<bool> {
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
    Some(entries.iter().all(
        |&[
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
        ]| {
            short([tag0, tag1]) != 0x0112
                || (short([type0, type1]) == 3
                    && long([count0, count1, count2, count3]) == 1
                    && short([value0, value1]) == 1)
        },
    ))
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
