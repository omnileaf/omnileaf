use std::io::{self, Read};

use omnileaf_sync_proto::BookId;

pub(super) const ID_BYTES: usize = 16;
const LONGEST_VARINT: usize = 10;

#[derive(Debug)]
pub(super) enum ReadFailure {
    Damaged,
    /// Whoever asked for the file no longer wants it.
    Stopped,
    Source(io::Error),
}

pub(super) fn put_varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push(u8::try_from(value & 0x7F).unwrap_or_default() | 0x80);
        value >>= 7;
    }
    out.push(u8::try_from(value).unwrap_or_default());
}

pub(super) fn put_signed(out: &mut Vec<u8>, value: i64) {
    put_varint(out, zigzag(value));
}

pub(super) fn put_text(out: &mut Vec<u8>, text: &str) {
    put_varint(out, text.len() as u64);
    out.extend_from_slice(text.as_bytes());
}

pub(super) fn put_optional_page(out: &mut Vec<u8>, page: Option<u32>) {
    put_varint(out, page.map_or(0, |page| u64::from(page) + 1));
}

const fn zigzag(value: i64) -> u64 {
    value.cast_unsigned().wrapping_shl(1) ^ (value >> 63).cast_unsigned()
}

const fn unzigzag(value: u64) -> i64 {
    (value >> 1).cast_signed() ^ -(value & 1).cast_signed()
}

/// Reads one record body, refusing anything left unread or read past its end as damage.
pub(super) struct Body<'a> {
    bytes: &'a [u8],
}

impl<'a> Body<'a> {
    pub(super) const fn new(bytes: &'a [u8]) -> Self {
        Self { bytes }
    }

    pub(super) fn take(&mut self, count: usize) -> Result<&'a [u8], ReadFailure> {
        let (taken, rest) = self
            .bytes
            .split_at_checked(count)
            .ok_or(ReadFailure::Damaged)?;
        self.bytes = rest;
        Ok(taken)
    }

    pub(super) fn byte(&mut self) -> Result<u8, ReadFailure> {
        let (&first, rest) = self.bytes.split_first().ok_or(ReadFailure::Damaged)?;
        self.bytes = rest;
        Ok(first)
    }

    pub(super) fn id<T>(&mut self) -> Result<T, ReadFailure>
    where
        T: for<'b> TryFrom<&'b [u8]>,
    {
        T::try_from(self.take(ID_BYTES)?).map_err(|_| ReadFailure::Damaged)
    }

    pub(super) fn book(&mut self) -> Result<BookId, ReadFailure> {
        self.id()
    }

    pub(super) fn varint(&mut self) -> Result<u64, ReadFailure> {
        let mut value = 0_u64;
        for (index, shift) in (0..LONGEST_VARINT).zip((0..).step_by(7)) {
            let byte = self.byte()?;
            let bits = u64::from(byte & 0x7F);
            let is_last = byte & 0x80 == 0;
            if index == LONGEST_VARINT - 1 && (bits > 1 || !is_last) {
                return Err(ReadFailure::Damaged);
            }
            value |= bits << shift;
            if is_last {
                return if byte == 0 && index > 0 {
                    Err(ReadFailure::Damaged)
                } else {
                    Ok(value)
                };
            }
        }
        Err(ReadFailure::Damaged)
    }

    pub(super) fn u32(&mut self) -> Result<u32, ReadFailure> {
        u32::try_from(self.varint()?).map_err(|_| ReadFailure::Damaged)
    }

    pub(super) fn count(&mut self, most: usize) -> Result<usize, ReadFailure> {
        usize::try_from(self.varint()?)
            .ok()
            .filter(|&count| count <= most)
            .ok_or(ReadFailure::Damaged)
    }

    pub(super) fn signed(&mut self) -> Result<i64, ReadFailure> {
        Ok(unzigzag(self.varint()?))
    }

    pub(super) fn optional_page(&mut self) -> Result<Option<u32>, ReadFailure> {
        match self.varint()? {
            0 => Ok(None),
            stored => u32::try_from(stored - 1)
                .map(Some)
                .map_err(|_| ReadFailure::Damaged),
        }
    }

    pub(super) fn text(&mut self, longest: usize) -> Result<String, ReadFailure> {
        let length = self.count(longest)?;
        let bytes = self.take(length)?;
        String::from_utf8(bytes.to_vec()).map_err(|_| ReadFailure::Damaged)
    }

    pub(super) fn rest(&mut self) -> &'a [u8] {
        std::mem::take(&mut self.bytes)
    }

    pub(super) fn finish(self) -> Result<(), ReadFailure> {
        if self.bytes.is_empty() {
            Ok(())
        } else {
            Err(ReadFailure::Damaged)
        }
    }
}

/// Fills `buffer` from `source`, telling a stream that ends early from one that fails.
pub(super) fn read_exactly(source: &mut impl Read, buffer: &mut [u8]) -> Result<(), ReadFailure> {
    let mut filled = 0;
    while filled < buffer.len() {
        match source.read(buffer.get_mut(filled..).unwrap_or_default()) {
            Ok(0) => return Err(ReadFailure::Damaged),
            Ok(read) => filled += read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(ReadFailure::Source(error)),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn written(value: u64) -> Vec<u8> {
        let mut out = Vec::new();
        put_varint(&mut out, value);
        out
    }

    #[test]
    fn a_varint_is_little_endian_base_128() {
        assert_eq!(written(0), [0]);
        assert_eq!(written(127), [0x7F]);
        assert_eq!(written(128), [0x80, 0x01]);
        assert_eq!(written(300), [0xAC, 0x02]);
        assert_eq!(written(u64::MAX).len(), LONGEST_VARINT);
    }

    #[test]
    fn a_varint_written_longer_than_it_needs_or_past_64_bits_is_damage() {
        for bytes in [
            &[0x80, 0x00][..],
            &[0xFF, 0x80, 0x00],
            &[0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x02],
            &[0x80; 11],
            &[0x80],
        ] {
            assert!(matches!(
                Body::new(bytes).varint(),
                Err(ReadFailure::Damaged)
            ));
        }
    }

    proptest! {
        #[test]
        fn every_number_reads_back(value: u64, signed: i64) {
            let mut out = Vec::new();
            put_varint(&mut out, value);
            put_signed(&mut out, signed);
            let mut body = Body::new(&out);
            prop_assert_eq!(body.varint().unwrap(), value);
            prop_assert_eq!(body.signed().unwrap(), signed);
            prop_assert!(body.finish().is_ok());
        }
    }
}
