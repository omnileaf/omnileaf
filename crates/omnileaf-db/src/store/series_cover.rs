use std::fmt;

use omnileaf_sync_proto::{
    BookId, ChosenCover, CoverPlacement, PictureName, PictureNameError, SeriesId,
};
use rusqlite::{Connection, OptionalExtension, Row, types::Type};

use crate::{Error, catalog::stored_id::stored_id, limits::MAX_COVER_PICTURE_BYTES};

const KEEP: &str = "INSERT INTO series_cover_picture (name, jpeg) VALUES (?1, ?2)
    ON CONFLICT (name) DO UPDATE SET jpeg = excluded.jpeg WHERE jpeg <> excluded.jpeg";
const KEPT: &str = "SELECT jpeg FROM series_cover_picture WHERE name = ?1";
const SHOWN: &str = "SELECT name, jpeg FROM series_cover_picture
    WHERE name = (SELECT picture FROM series_cover WHERE series_id = ?1)";
const NAMING: &str = "SELECT series_id FROM series_cover WHERE picture = ?1";
const TAKE_AWAY: &str = "DELETE FROM series_cover_picture WHERE name = ?1";
const SHOW_WITHOUT: &str = "UPDATE series SET chosen_cover = NULL WHERE chosen_cover = ?1";
const FORGET_UNLESS_SHOWN: &str = "DELETE FROM series_cover_picture WHERE name = ?1
    AND NOT EXISTS (SELECT 1 FROM series_cover WHERE series_cover.picture = name)";
const FORGET_ALL_NOT_SHOWN: &str = "DELETE FROM series_cover_picture
    WHERE NOT EXISTS (SELECT 1 FROM series_cover WHERE series_cover.picture = name)";

/// Where the picture of a chosen cover comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CoverOrigin {
    Page {
        book: BookId,
        index: u32,
        placement: CoverPlacement,
    },
    Picture,
}

/// The JPEG drawn for a chosen cover, which this library keeps so the cover shows without the file it came from.
#[derive(Clone, PartialEq, Eq)]
pub struct CoverPicture {
    name: PictureName,
    jpeg: Vec<u8>,
}

/// What a series is to be shown by from now on.
#[derive(Clone, PartialEq, Eq)]
pub enum SeriesCoverChange {
    /// The cover of its own files.
    Original,
    Chosen(CoverOrigin, CoverPicture),
}

impl CoverPicture {
    /// Names a JPEG of a size a library keeps.
    pub fn new(jpeg: Vec<u8>) -> Result<Self, Error> {
        Self::named(PictureName::of(&jpeg), jpeg)
    }

    /// Takes a JPEG under the name its cover has elsewhere, where the same page may have been drawn to other bytes.
    pub fn named(name: PictureName, jpeg: Vec<u8>) -> Result<Self, Error> {
        if jpeg.is_empty() || jpeg.len() > MAX_COVER_PICTURE_BYTES {
            return Err(Error::CoverPictureSize {
                bytes: jpeg.len(),
                max: MAX_COVER_PICTURE_BYTES,
            });
        }
        Ok(Self { name, jpeg })
    }

    #[must_use]
    pub const fn name(&self) -> PictureName {
        self.name
    }

    #[must_use]
    pub fn jpeg(&self) -> &[u8] {
        &self.jpeg
    }

    /// Whether it is, byte for byte, the picture drawn where its cover was chosen.
    pub(crate) fn is_the_one_named(&self) -> bool {
        PictureName::of(&self.jpeg) == self.name
    }
}

impl fmt::Debug for CoverPicture {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("CoverPicture")
            .field("bytes", &self.jpeg.len())
            .finish_non_exhaustive()
    }
}

impl CoverOrigin {
    pub(crate) const fn showing(self, picture: PictureName) -> ChosenCover {
        match self {
            Self::Page {
                book,
                index,
                placement,
            } => ChosenCover::Page {
                book,
                index,
                placement,
                picture,
            },
            Self::Picture => ChosenCover::Picture(picture),
        }
    }
}

/// Puts other bytes under a name that is already kept, as damage to the library's file or another drawing of the page would.
#[cfg(test)]
pub(super) fn damage(
    connection: &Connection,
    name: PictureName,
    bytes: &[u8],
) -> Result<(), Error> {
    connection.execute(
        "UPDATE series_cover_picture SET jpeg = ?2 WHERE name = ?1",
        rusqlite::params![name.as_bytes(), bytes],
    )?;
    Ok(())
}

/// Reads the JPEG kept for a chosen cover.
pub fn cover_picture(connection: &Connection, name: PictureName) -> Result<Option<Vec<u8>>, Error> {
    Ok(connection
        .prepare_cached(KEPT)?
        .query_row([name.as_bytes()], |row| row.get(0))
        .optional()?)
}

/// Keeps a picture in place of another under its name, unless that one is the picture the name was made from and this is not.
pub(crate) fn keep(connection: &Connection, picture: &CoverPicture) -> Result<(), Error> {
    if !picture.is_the_one_named()
        && cover_picture(connection, picture.name)?
            .is_some_and(|held| PictureName::of(&held) == picture.name)
    {
        return Ok(());
    }
    connection
        .prepare_cached(KEEP)?
        .execute((picture.name.as_bytes(), &picture.jpeg))?;
    Ok(())
}

/// The picture shown for a series whose cover was chosen, while this library holds it.
pub(crate) fn shown(
    connection: &Connection,
    series: SeriesId,
) -> Result<Option<CoverPicture>, Error> {
    let found = connection
        .prepare_cached(SHOWN)?
        .query_row([series.as_bytes()], |row| {
            Ok((stored_picture_name(row, "name")?, row.get("jpeg")?))
        })
        .optional()?;
    Ok(found.and_then(|(name, jpeg)| Some(CoverPicture { name: name?, jpeg })))
}

/// The series whose chosen cover is this picture, whether this library holds it or not.
pub(crate) fn naming(connection: &Connection, name: PictureName) -> Result<Vec<SeriesId>, Error> {
    Ok(connection
        .prepare_cached(NAMING)?
        .query_map([name.as_bytes()], |row| stored_id(row, "series_id"))?
        .collect::<Result<_, _>>()?)
}

/// Takes a picture away from the covers that name it, as if it had not reached this library yet.
pub(crate) fn take_away(connection: &Connection, name: PictureName) -> Result<(), Error> {
    for statement in [SHOW_WITHOUT, TAKE_AWAY] {
        connection
            .prepare_cached(statement)?
            .execute([name.as_bytes()])?;
    }
    Ok(())
}

pub(crate) fn forget_unless_shown(connection: &Connection, name: PictureName) -> Result<(), Error> {
    connection
        .prepare_cached(FORGET_UNLESS_SHOWN)?
        .execute([name.as_bytes()])?;
    Ok(())
}

pub(crate) fn forget_all_not_shown(connection: &Connection) -> Result<(), Error> {
    connection.execute(FORGET_ALL_NOT_SHOWN, [])?;
    Ok(())
}

pub(crate) fn stored_picture_name(
    row: &Row<'_>,
    column: &str,
) -> rusqlite::Result<Option<PictureName>> {
    let index = row.as_ref().column_index(column)?;
    row.get_ref(index)?
        .as_blob_or_null()?
        .map(|bytes| {
            PictureName::try_from(bytes).map_err(|error: PictureNameError| {
                rusqlite::Error::FromSqlConversionFailure(index, Type::Blob, Box::new(error))
            })
        })
        .transpose()
}
