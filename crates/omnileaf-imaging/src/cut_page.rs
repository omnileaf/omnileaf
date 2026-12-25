use jpeg_encoder::{ChromaSubsamplingMethod, ColorType, Encoder, EncodingError, SamplingFactor};
use rayon::prelude::*;

use crate::{
    ImagingError, PageFormat, Size, Transcoded,
    transcode::{JPEG_QUALITY, Layout, Pixels, encode_png},
    white_borders::Rgb,
};

/// A whole number of JPEG blocks tall, so strips encoded apart hold the same blocks as the page encoded in one piece.
const STRIP_ROWS: usize = 128;
const GREY_BLOCK_EDGE: usize = 8;
const HALVED_CHROMA_BLOCK_EDGE: usize = 16;
const MARKER: u8 = 0xff;
const START_OF_FRAME: [u8; 2] = [MARKER, 0xc0];
const HEIGHT_AFTER_START_OF_FRAME: usize = 5;
const START_OF_SCAN: [u8; 2] = [MARKER, 0xda];
const FIRST_RESTART: u8 = 0xd0;
const RESTARTS: [u8; 8] = [0, 1, 2, 3, 4, 5, 6, 7];
const END_OF_IMAGE: [u8; 2] = [MARKER, 0xd9];

/// The part of a decoded page left after its borders are cut, still in the page's own pixels.
pub(crate) struct CutPage<'pixels> {
    rows: Vec<&'pixels [Rgb]>,
    size: Size,
    is_grey: bool,
}

struct Strip<'cut> {
    rows: &'cut [&'cut [Rgb]],
    width: u16,
    height: u16,
    is_grey: bool,
}

impl<'pixels> CutPage<'pixels> {
    /// None for a page with no pixels left.
    pub(crate) fn of(rows: Vec<&'pixels [Rgb]>) -> Option<Self> {
        let size = Size {
            width: u32::try_from(rows.first()?.len()).ok()?,
            height: u32::try_from(rows.len()).ok()?,
        };
        let is_grey = rows.iter().all(|row| is_grey(row));
        (!size.is_empty()).then_some(Self {
            rows,
            size,
            is_grey,
        })
    }

    pub(crate) fn encoded(&self) -> Result<Transcoded, ImagingError> {
        let Some((width, height)) = u16::try_from(self.size.width)
            .ok()
            .zip(u16::try_from(self.size.height).ok())
        else {
            return self.encoded_as_png();
        };
        let bytes = match self.blocks_per_strip(width) {
            Some(blocks) if self.rows.len() > STRIP_ROWS => {
                self.encoded_in_strips(width, height, blocks)
            }
            _ => Strip {
                rows: &self.rows,
                width,
                height,
                is_grey: self.is_grey,
            }
            .encoded(None),
        }
        .map_err(ImagingError::Encode)?;
        Ok(Transcoded {
            format: PageFormat::Jpeg,
            bytes,
        })
    }

    /// None for a page so wide that a JPEG can't count the blocks between its restarts.
    fn blocks_per_strip(&self, width: u16) -> Option<u16> {
        let edge = if self.is_grey {
            GREY_BLOCK_EDGE
        } else {
            HALVED_CHROMA_BLOCK_EDGE
        };
        u16::try_from(usize::from(width).div_ceil(edge) * (STRIP_ROWS / edge)).ok()
    }

    fn encoded_in_strips(
        &self,
        width: u16,
        height: u16,
        blocks_per_strip: u16,
    ) -> Result<Vec<u8>, EncodingError> {
        let strips = self
            .rows
            .par_chunks(STRIP_ROWS)
            .map(|rows| {
                Strip {
                    rows,
                    width,
                    height: u16::try_from(rows.len()).unwrap_or(height),
                    is_grey: self.is_grey,
                }
                .encoded(Some(blocks_per_strip))
            })
            .collect::<Result<Vec<_>, _>>()?;
        joined(&strips, height)
            .ok_or_else(|| EncodingError::Write("join the strips of a page".to_owned()))
    }

    fn encoded_as_png(&self) -> Result<Transcoded, ImagingError> {
        encode_png(&Pixels {
            size: self.size,
            layout: if self.is_grey {
                Layout::Grey
            } else {
                Layout::Rgb
            },
            samples: samples_of(&self.rows, self.is_grey),
        })
        .map_err(ImagingError::EncodePng)
    }
}

impl Strip<'_> {
    fn encoded(self, blocks_between_restarts: Option<u16>) -> Result<Vec<u8>, EncodingError> {
        let mut bytes = Vec::new();
        let mut encoder = Encoder::new(&mut bytes, JPEG_QUALITY);
        encoder.set_sampling_factor(SamplingFactor::F_2_2);
        encoder.set_chroma_subsampling_method(ChromaSubsamplingMethod::Average);
        if let Some(blocks) = blocks_between_restarts {
            encoder.set_restart_interval(blocks);
        }
        let samples = samples_of(self.rows, self.is_grey);
        let colour = if self.is_grey {
            ColorType::Luma
        } else {
            ColorType::Rgb
        };
        encoder.encode(&samples, self.width, self.height, colour)?;
        Ok(bytes)
    }
}

fn samples_of(rows: &[&[Rgb]], is_grey: bool) -> Vec<u8> {
    if is_grey {
        let pixels = rows.iter().copied().flatten();
        pixels.map(|[level, ..]| *level).collect()
    } else {
        let rows: Vec<&[u8]> = rows.iter().map(|row| row.as_flattened()).collect();
        rows.concat()
    }
}

fn is_grey(row: &[Rgb]) -> bool {
    row.iter()
        .fold(0, |tint, [r, g, b]| tint | (r ^ g) | (g ^ b))
        == 0
}

/// One JPEG from strips encoded alike, which a restart marker between each two lets a decoder read as one page.
fn joined(strips: &[Vec<u8>], height: u16) -> Option<Vec<u8>> {
    let (first, rest) = strips.split_first()?;
    let height_at = position(first, START_OF_FRAME)? + HEIGHT_AFTER_START_OF_FRAME;
    let scan_at = scan_start(first)?;
    let mut page = Vec::with_capacity(strips.iter().map(Vec::len).sum());
    page.extend_from_slice(first.strip_suffix(&END_OF_IMAGE)?);
    page.get_mut(height_at..)?
        .first_chunk_mut::<2>()?
        .copy_from_slice(&height.to_be_bytes());
    for (strip, restart) in rest.iter().zip(RESTARTS.into_iter().cycle()) {
        page.extend_from_slice(&[MARKER, FIRST_RESTART + restart]);
        page.extend_from_slice(strip.get(scan_at..)?.strip_suffix(&END_OF_IMAGE)?);
    }
    page.extend_from_slice(&END_OF_IMAGE);
    Some(page)
}

fn scan_start(jpeg: &[u8]) -> Option<usize> {
    let length_at = position(jpeg, START_OF_SCAN)? + START_OF_SCAN.len();
    let length = u16::from_be_bytes(*jpeg.get(length_at..)?.first_chunk()?);
    Some(length_at + usize::from(length))
}

fn position(jpeg: &[u8], marker: [u8; 2]) -> Option<usize> {
    jpeg.windows(marker.len()).position(|pair| pair == marker)
}
