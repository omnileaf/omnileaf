use crate::{
    Size,
    cover::{COVER_HEIGHT_PER_WIDTH, MAX_COVER_WIDTH},
    decode::Source,
};

const MARKER: u8 = 0xFF;
const STUFFED: u8 = 0x00;
const RESTARTS: std::ops::RangeInclusive<u8> = 0xD0..=0xD7;
const END_OF_IMAGE: u8 = 0xD9;
const FRAME: u8 = 0xC0;
const PROGRESSIVE_FRAME: u8 = 0xC2;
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

/// Whether bytes have the form of a cover as this app draws one, told without decoding it: a JPEG of at most 800 × 1200 that carries nothing but its picture and ends with it.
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

/// The size of a JPEG with no part that could carry anything but its picture.
fn bare_picture_size(jpeg: &[u8]) -> Option<Size> {
    let mut rest = jpeg.strip_prefix(&[MARKER, 0xD8])?;
    let mut size = None;
    let mut has_scan = false;
    loop {
        let (&[start, marker], after) = rest.split_first_chunk()?;
        if start != MARKER {
            return None;
        }
        if marker == END_OF_IMAGE {
            return size.filter(|_| has_scan && after.is_empty());
        }
        let (&length, _) = after.split_first_chunk()?;
        let (segment, after) = after.split_at_checked(u16::from_be_bytes(length).into())?;
        let body = segment.get(LENGTH_BYTES..)?;
        rest = after;
        match marker {
            FRAME..=PROGRESSIVE_FRAME if size.is_none() => size = Some(frame_size(body)?),
            HUFFMAN_TABLES | QUANTIZATION_TABLES | RESTART_INTERVAL => {}
            JFIF if body.len() == JFIF_LENGTH && body.starts_with(JFIF_NAME) => {}
            START_OF_SCAN if size.is_some() => {
                has_scan = true;
                rest = after_scan(after)?;
            }
            _ => return None,
        }
    }
}

fn frame_size(body: &[u8]) -> Option<Size> {
    let &[EIGHT_BITS, h1, h0, w1, w0, 1 | 3, ..] = body else {
        return None;
    };
    Some(Size {
        width: u16::from_be_bytes([w1, w0]).into(),
        height: u16::from_be_bytes([h1, h0]).into(),
    })
}

/// What follows the coded pixels of a scan, from its marker on.
fn after_scan(coded: &[u8]) -> Option<&[u8]> {
    let end = coded.windows(2).position(
        |pair| matches!(pair, &[MARKER, next] if next != STUFFED && !RESTARTS.contains(&next)),
    )?;
    coded.get(end..)
}
