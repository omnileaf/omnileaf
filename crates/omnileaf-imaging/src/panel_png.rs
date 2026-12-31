use std::{
    borrow::Cow,
    io::{self, Write},
};

use png::{BitDepth, DeflateCompression, Encoder, EncodingError, Filter};

use crate::{
    ImagingError, PanelCropError, Size,
    decode::{MAX_DECODED_BYTES, as_u64},
    transcode::{Layout, Pixels},
};

/// The PNG writer's own rows, window and unfinished chunk, whatever the height of the picture.
const WRITER_BYTES: u64 = 2 * 1024 * 1024;
/// About twice what a phone shows at once, past which the picture to look at is smaller than the one it stands for.
const REVIEW_PIXELS: u64 = 8_000_000;
/// About four times faster than the usual level, for pictures at most a tenth larger.
const COMPRESSION: DeflateCompression = DeflateCompression::Level(3);

/// A cropped panel as the picture to hand out, and a smaller one to look at when that is large.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PanelPng {
    pub whole: Vec<u8>,
    pub smaller: Option<Vec<u8>>,
}

/// Encodes a picture from its rows, each a part of the source as it is or gathered from all over it.
pub(crate) fn encode_rows<'source>(
    size: Size,
    source: &'source Pixels,
    row: impl Fn(u32) -> Option<Cow<'source, [u8]>>,
) -> Result<PanelPng, PanelCropError> {
    let layout = source.layout;
    let mut smaller = Smaller::of(size, layout);
    let held = as_u64(source.samples.len())
        .saturating_add(WRITER_BYTES)
        .saturating_add(smaller.as_ref().map_or(0, Smaller::bytes));
    let mut output = Bounded::for_picture(size, layout, MAX_DECODED_BYTES.saturating_sub(held));
    let mut write = || -> Result<Option<()>, EncodingError> {
        let mut writer = encoder(&mut output, size, layout).write_header()?;
        let mut stream = writer.stream_writer()?;
        for index in 0..size.height {
            let Some(samples) = row(index) else {
                return Ok(None);
            };
            stream.write_all(&samples)?;
            if let Some(smaller) = &mut smaller {
                smaller.take_in(&samples);
            }
        }
        stream.finish()?;
        writer.finish()?;
        Ok(Some(()))
    };
    let written = write();
    if output.is_full {
        return Err(ImagingError::TooLarge {
            size,
            bytes: MAX_DECODED_BYTES.saturating_add(1),
            limit: MAX_DECODED_BYTES,
        }
        .into());
    }
    written
        .map_err(ImagingError::EncodePng)?
        .ok_or(PanelCropError::SourceMismatch)?;
    let smaller = smaller
        .map(|smaller| encode_whole(&smaller.finish()))
        .transpose()
        .map_err(ImagingError::EncodePng)?;
    Ok(PanelPng {
        whole: output.bytes,
        smaller,
    })
}

fn encode_whole(pixels: &Pixels) -> Result<Vec<u8>, EncodingError> {
    let mut bytes = Vec::new();
    let mut writer = encoder(&mut bytes, pixels.size, pixels.layout).write_header()?;
    writer.write_image_data(&pixels.samples)?;
    writer.finish()?;
    Ok(bytes)
}

fn encoder<'a, W: Write>(output: W, size: Size, layout: Layout) -> Encoder<'a, W> {
    let mut encoder = Encoder::new(output, size.width, size.height);
    encoder.set_color(layout.png_colour());
    encoder.set_depth(BitDepth::Eight);
    encoder.set_deflate_compression(COMPRESSION);
    encoder.set_filter(Filter::Adaptive);
    encoder
}

/// The encoded picture, in room set aside once because growing it would hold it twice; memory never written to costs nothing.
struct Bounded {
    bytes: Vec<u8>,
    limit: usize,
    is_full: bool,
}

impl Bounded {
    fn for_picture(size: Size, layout: Layout, limit: u64) -> Self {
        let row = u64::from(size.width) * as_u64(layout.channels()) + 1;
        let uncompressed = row * u64::from(size.height);
        let most = uncompressed + uncompressed / 1000 + WRITER_BYTES;
        let limit = usize::try_from(limit).unwrap_or(usize::MAX);
        let mut bytes = Vec::new();
        let has_room = usize::try_from(most)
            .is_ok_and(|most| bytes.try_reserve_exact(most.min(limit)).is_ok());
        Self {
            bytes,
            limit: if has_room { limit } else { 0 },
            is_full: false,
        }
    }
}

impl Write for Bounded {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        if data.len() > self.limit - self.bytes.len() {
            self.is_full = true;
            return Err(io::ErrorKind::OutOfMemory.into());
        }
        self.bytes.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// A copy with every square of `step` by `step` pixels averaged into one, made as the rows go by.
struct Smaller {
    step: usize,
    layout: Layout,
    size: Size,
    source_width: usize,
    sums: Vec<u32>,
    rows: usize,
    samples: Vec<u8>,
}

impl Smaller {
    fn of(size: Size, layout: Layout) -> Option<Self> {
        let step = (1_u32..=u32::MAX).find(|step| {
            u64::from(size.width.div_ceil(*step)) * u64::from(size.height.div_ceil(*step))
                <= REVIEW_PIXELS
        })?;
        if step == 1 {
            return None;
        }
        let smaller = Size {
            width: size.width.div_ceil(step),
            height: size.height.div_ceil(step),
        };
        let row = usize::try_from(smaller.width).ok()? * layout.channels();
        Some(Self {
            step: usize::try_from(step).ok()?,
            layout,
            size: smaller,
            source_width: usize::try_from(size.width).ok()?,
            sums: vec![0; row],
            rows: 0,
            samples: Vec::with_capacity(row * usize::try_from(smaller.height).ok()?),
        })
    }

    fn bytes(&self) -> u64 {
        as_u64(self.samples.capacity())
    }

    fn take_in(&mut self, row: &[u8]) {
        let channels = self.layout.channels();
        let squares = row.chunks(self.step * channels);
        for (sums, square) in self.sums.chunks_exact_mut(channels).zip(squares) {
            for pixel in square.chunks_exact(channels) {
                for (sum, sample) in sums.iter_mut().zip(pixel) {
                    *sum += u32::from(*sample);
                }
            }
        }
        self.rows += 1;
        if self.rows == self.step {
            self.average();
        }
    }

    fn average(&mut self) {
        for (index, sums) in self
            .sums
            .chunks_exact_mut(self.layout.channels())
            .enumerate()
        {
            let across = (self.source_width - index * self.step).min(self.step);
            let pixels = u32::try_from(across * self.rows).unwrap_or(u32::MAX);
            for sum in sums {
                let average = (*sum + pixels / 2) / pixels;
                self.samples.push(u8::try_from(average).unwrap_or(u8::MAX));
                *sum = 0;
            }
        }
        self.rows = 0;
    }

    fn finish(mut self) -> Pixels {
        if self.rows > 0 {
            self.average();
        }
        Pixels {
            size: self.size,
            layout: self.layout,
            samples: self.samples,
        }
    }
}
