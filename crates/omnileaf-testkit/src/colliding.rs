use crate::{ArchiveEntry, Compression, FixtureError, PageShape, cbz, page_png};

const COVER_SEED: u64 = 0xC0FE;
const SHARED_PAGE_SEED: u64 = 0x5A3E;
const SHARED_PAGES: u32 = 2;
const COLLIDING_BOOKS: [(u64, u64); 2] = [(63, 1), (98, 10)];

/// A PNG written as one data chunk ends that chunk with its own CRC-32, which leaves the file's CRC-32 only 16 bits free, so two covers drawn in different colours can share it and their size.
pub fn colliding_covers() -> Result<[Vec<u8>; 2], FixtureError> {
    let [first, second] = COLLIDING_BOOKS
        .map(|(series, book)| page_png(COVER_SEED ^ (series << 16 | book), 0, PageShape::Portrait));
    Ok([first?, second?])
}

pub fn colliding_books(compression: Compression) -> Result<[Vec<u8>; 2], FixtureError> {
    let shared = (1..=SHARED_PAGES)
        .map(|index| {
            Ok(ArchiveEntry {
                name: format!("{:03}.png", index + 1),
                bytes: page_png(SHARED_PAGE_SEED, index, PageShape::Portrait)?,
            })
        })
        .collect::<Result<Vec<_>, FixtureError>>()?;
    let [first, second] = colliding_covers()?.map(|cover| {
        let pages: Vec<ArchiveEntry> = [ArchiveEntry {
            name: "001.png".to_owned(),
            bytes: cover,
        }]
        .into_iter()
        .chain(shared.iter().cloned())
        .collect();
        cbz(&pages, compression)
    });
    Ok([first?, second?])
}
