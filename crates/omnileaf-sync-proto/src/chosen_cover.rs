use std::{fmt, str::FromStr};

use crate::{BookId, Value};

pub const PICTURE_NAME_LENGTH: usize = 16;
/// The parts a page's width and height are counted in for a cover's placement.
pub const COVER_PARTS: u32 = 1_000_000;
const PAGE: u64 = 0;
const PICTURE: u64 = 1;

/// Names the picture a device keeps for a chosen cover, by the start of the BLAKE3 hash of the JPEG made where it was chosen.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PictureName([u8; PICTURE_NAME_LENGTH]);

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum PictureNameError {
    #[error("read a picture name: {length} bytes where one has {PICTURE_NAME_LENGTH}")]
    WrongLength { length: usize },
    #[error("read a picture name: a text that is not its lowercase hex")]
    NotHex,
}

/// The part of an upright page a cover shows, counted in `COVER_PARTS` of its width and height; the cover's shape gives the height.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct CoverPlacement {
    left: u32,
    top: u32,
    width: u32,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("place a cover outside its page")]
pub struct CoverPlacementError;

/// What a person chose as a series' cover.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ChosenCover {
    Page {
        book: BookId,
        index: u32,
        placement: CoverPlacement,
        picture: PictureName,
    },
    Picture(PictureName),
}

impl PictureName {
    #[must_use]
    pub fn of(jpeg: &[u8]) -> Self {
        let mut name = [0; PICTURE_NAME_LENGTH];
        blake3::Hasher::new()
            .update(jpeg)
            .finalize_xof()
            .fill(&mut name);
        Self(name)
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; PICTURE_NAME_LENGTH] {
        &self.0
    }
}

impl TryFrom<&[u8]> for PictureName {
    type Error = PictureNameError;

    fn try_from(bytes: &[u8]) -> Result<Self, PictureNameError> {
        bytes
            .try_into()
            .map(Self)
            .map_err(|_| PictureNameError::WrongLength {
                length: bytes.len(),
            })
    }
}

impl fmt::Display for PictureName {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0
            .iter()
            .try_for_each(|byte| write!(formatter, "{byte:02x}"))
    }
}

impl FromStr for PictureName {
    type Err = PictureNameError;

    fn from_str(text: &str) -> Result<Self, PictureNameError> {
        let digit = |byte: u8| match byte {
            b'0'..=b'9' => Ok(byte - b'0'),
            b'a'..=b'f' => Ok(byte - b'a' + 10),
            _ => Err(PictureNameError::NotHex),
        };
        let (pairs, odd) = text.as_bytes().as_chunks::<2>();
        if !odd.is_empty() {
            return Err(PictureNameError::NotHex);
        }
        let bytes = pairs
            .iter()
            .map(|&[high, low]| Ok(digit(high)? << 4 | digit(low)?))
            .collect::<Result<Vec<u8>, _>>()?;
        Self::try_from(bytes.as_slice())
    }
}

impl CoverPlacement {
    pub fn new(left: u32, top: u32, width: u32) -> Result<Self, CoverPlacementError> {
        let is_on_page = width > 0
            && left
                .checked_add(width)
                .is_some_and(|right| right <= COVER_PARTS)
            && top < COVER_PARTS;
        is_on_page
            .then_some(Self { left, top, width })
            .ok_or(CoverPlacementError)
    }

    #[must_use]
    pub const fn left(self) -> u32 {
        self.left
    }

    #[must_use]
    pub const fn top(self) -> u32 {
        self.top
    }

    #[must_use]
    pub const fn width(self) -> u32 {
        self.width
    }
}

impl ChosenCover {
    #[must_use]
    pub const fn picture(&self) -> PictureName {
        match *self {
            Self::Page { picture, .. } | Self::Picture(picture) => picture,
        }
    }

    /// Whether a value is a cover: one this version reads, or of a kind only a later one knows.
    #[must_use]
    pub fn is_cover(value: &Value) -> bool {
        let Value::List(items) = value else {
            return false;
        };
        match items.first() {
            Some(Value::Unsigned(PAGE | PICTURE)) => Self::read(value).is_some(),
            Some(Value::Unsigned(_)) => true,
            _ => false,
        }
    }

    /// Reads a cover by its kind's first items, leaving out any a later version wrote after them, and nothing for a kind this version does not know or one that is not as it should be.
    #[must_use]
    pub fn read(value: &Value) -> Option<Self> {
        let Value::List(items) = value else {
            return None;
        };
        match items.as_slice() {
            [
                Value::Unsigned(PAGE),
                Value::Bytes(book),
                Value::Unsigned(index),
                Value::List(placement),
                Value::Bytes(picture),
                ..,
            ] => Some(Self::Page {
                book: BookId::try_from(book.as_slice()).ok()?,
                index: u32::try_from(*index).ok()?,
                placement: read_placement(placement)?,
                picture: PictureName::try_from(picture.as_slice()).ok()?,
            }),
            [Value::Unsigned(PICTURE), Value::Bytes(picture), ..] => {
                PictureName::try_from(picture.as_slice())
                    .ok()
                    .map(Self::Picture)
            }
            _ => None,
        }
    }
}

fn read_placement(items: &[Value]) -> Option<CoverPlacement> {
    let &[
        Value::Unsigned(left),
        Value::Unsigned(top),
        Value::Unsigned(width),
    ] = items
    else {
        return None;
    };
    CoverPlacement::new(
        u32::try_from(left).ok()?,
        u32::try_from(top).ok()?,
        u32::try_from(width).ok()?,
    )
    .ok()
}

impl From<ChosenCover> for Value {
    fn from(cover: ChosenCover) -> Self {
        let bytes = |picture: PictureName| Self::Bytes(picture.as_bytes().to_vec());
        Self::List(match cover {
            ChosenCover::Page {
                book,
                index,
                placement: CoverPlacement { left, top, width },
                picture,
            } => vec![
                Self::Unsigned(PAGE),
                Self::Bytes(book.as_bytes().to_vec()),
                Self::Unsigned(index.into()),
                Self::List(
                    [left, top, width]
                        .map(|part| Self::Unsigned(part.into()))
                        .to_vec(),
                ),
                bytes(picture),
            ],
            ChosenCover::Picture(picture) => vec![Self::Unsigned(PICTURE), bytes(picture)],
        })
    }
}
