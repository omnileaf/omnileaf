use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};

use crate::{ArchiveEntry, Compression, FixtureError, PageShape, cbz, library::write, page_png};

pub const GENERATED_LIBRARY_NAME: &str = "Generated Library";

const COVER_SEED: u64 = 0xC0FE;
const SHARED_PAGE_SEED: u64 = 0x5A3E;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GeneratedLibrary {
    pub series: u16,
    pub books_per_series: u16,
    pub pages_per_book: u16,
}

impl GeneratedLibrary {
    #[must_use]
    pub const fn books(self) -> u32 {
        self.series as u32 * self.books_per_series as u32
    }
}

pub fn write_generated_library(
    root: &Path,
    library: GeneratedLibrary,
) -> Result<Vec<PathBuf>, FixtureError> {
    let shared_pages = (1..library.pages_per_book)
        .map(|page| {
            let bytes = page_png(SHARED_PAGE_SEED, u32::from(page), PageShape::Portrait)?;
            Ok(entry(page, bytes))
        })
        .collect::<Result<Vec<_>, FixtureError>>()?;
    let mut written = Vec::new();
    let mut covers = HashSet::new();
    for series in 1..=library.series {
        let name = format!("Sample Series {series:03}");
        for book in 1..=library.books_per_series {
            let number = u32::from(series) << 16 | u32::from(book);
            let cover = distinct_cover(number, &mut covers)?;
            let pages: Vec<ArchiveEntry> = [cover]
                .into_iter()
                .chain(shared_pages.iter().cloned())
                .collect();
            let path = Path::new(GENERATED_LIBRARY_NAME)
                .join(&name)
                .join(format!("{name} v{book:02}.cbz"));
            write(root, &path, &cbz(&pages, Compression::Stored)?)?;
            written.push(path);
        }
    }
    Ok(written)
}

fn distinct_cover(
    number: u32,
    used: &mut HashSet<(u32, usize)>,
) -> Result<ArchiveEntry, FixtureError> {
    for variant in u8::MIN..=u8::MAX {
        let seed = COVER_SEED ^ u64::from(number) ^ (u64::from(variant) << u32::BITS);
        let bytes = page_png(seed, 0, PageShape::Portrait)?;
        let mut crc = flate2::Crc::new();
        crc.update(&bytes);
        if used.insert((crc.sum(), bytes.len())) {
            return Ok(entry(0, bytes));
        }
    }
    Err(FixtureError::NoDistinctCover { number })
}

fn entry(page: u16, bytes: Vec<u8>) -> ArchiveEntry {
    ArchiveEntry {
        name: format!("{:03}.png", u32::from(page) + 1),
        bytes,
    }
}
