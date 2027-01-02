use crate::{
    Size,
    cover::{COVER_HEIGHT_PER_WIDTH, MAX_COVER_WIDTH},
    decode::Source,
};

const MARKER: u8 = 0xFF;
const STUFFED: u8 = 0x00;
const RESTARTS: std::ops::RangeInclusive<u8> = 0xD0..=0xD7;
const END_OF_IMAGE: u8 = 0xD9;
const BASELINE_FRAME: u8 = 0xC0;
const HUFFMAN_TABLES: u8 = 0xC4;
const START_OF_SCAN: u8 = 0xDA;
const QUANTIZATION_TABLES: u8 = 0xDB;
const RESTART_INTERVAL: u8 = 0xDD;
const JFIF: u8 = 0xE0;
const JFIF_NAME: &[u8] = b"JFIF\0";
/// A JFIF header without the small picture it may carry.
const JFIF_LENGTH: usize = 14;
const LENGTH_BYTES: usize = 2;
const EIGHT_BITS: u8 = 8;

/// Whether bytes have the form of a cover as this app draws one, told without decoding it: a baseline JPEG of at most 800 × 1200 whose scans hold as many colours as it has, whichever they are, that carries nothing but its picture and ends with it.
#[must_use]
pub fn has_bare_cover_form(jpeg: &[u8]) -> bool {
    bare_picture_size(jpeg).is_some_and(|size| {
        let most_height = f64::from(MAX_COVER_WIDTH) * COVER_HEIGHT_PER_WIDTH;
        (1..=MAX_COVER_WIDTH).contains(&size.width)
            && size.height > 0
            && f64::from(size.height) <= most_height
    })
}

/// Whether bytes are a cover as this app draws one, which also decodes.
#[must_use]
pub fn is_bare_cover(jpeg: &[u8]) -> bool {
    has_bare_cover_form(jpeg)
        && Source::probe(jpeg).is_ok_and(|source| source.decode(source.size).is_ok())
}

struct Frame {
    size: Size,
    /// How many of its colours no scan has held yet.
    colours_left: u8,
}

/// The size of a baseline JPEG that holds its picture alone and whose scans hold as many colours as it has, as every scan costs a decoder a pass over the whole picture; only decoding tells which colours they hold.
fn bare_picture_size(jpeg: &[u8]) -> Option<Size> {
    let mut rest = jpeg.strip_prefix(&[MARKER, 0xD8])?;
    let mut frame: Option<Frame> = None;
    loop {
        let (&[start, marker], after) = rest.split_first_chunk()?;
        if start != MARKER {
            return None;
        }
        if marker == END_OF_IMAGE {
            return frame
                .filter(|frame| frame.colours_left == 0 && after.is_empty())
                .map(|frame| frame.size);
        }
        let (&length, _) = after.split_first_chunk()?;
        let (segment, after) = after.split_at_checked(u16::from_be_bytes(length).into())?;
        let body = segment.get(LENGTH_BYTES..)?;
        rest = after;
        match marker {
            BASELINE_FRAME if frame.is_none() => frame = Some(Frame::read(body)?),
            HUFFMAN_TABLES | QUANTIZATION_TABLES | RESTART_INTERVAL => {}
            JFIF if body.len() == JFIF_LENGTH && body.starts_with(JFIF_NAME) => {}
            START_OF_SCAN => {
                let frame = frame.as_mut()?;
                let colours = body.first().copied().filter(|colours| *colours > 0)?;
                frame.colours_left = frame.colours_left.checked_sub(colours)?;
                rest = after_scan(after)?;
            }
            _ => return None,
        }
    }
}

impl Frame {
    fn read(body: &[u8]) -> Option<Self> {
        let &[EIGHT_BITS, h1, h0, w1, w0, colours @ (1 | 3), ..] = body else {
            return None;
        };
        Some(Self {
            size: Size {
                width: u16::from_be_bytes([w1, w0]).into(),
                height: u16::from_be_bytes([h1, h0]).into(),
            },
            colours_left: colours,
        })
    }
}

/// What follows the coded pixels of a scan, from its marker on.
fn after_scan(coded: &[u8]) -> Option<&[u8]> {
    let end = coded.windows(2).position(
        |pair| matches!(pair, &[MARKER, next] if next != STUFFED && !RESTARTS.contains(&next)),
    )?;
    coded.get(end..)
}
