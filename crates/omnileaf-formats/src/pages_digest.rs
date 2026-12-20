use std::{
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    sync::Arc,
};

use omnileaf_sync_proto::{ContentDigest, FileDigest, PageSample, PagesDigest};
use zip::{CompressionMethod, ZipArchive, result::ZipError};

use crate::{
    Entry, FormatError, Limits, LocalStorage, Page, Storage,
    container::Container,
    error::read_failed,
    fingerprint::{fingerprint_failed, folder_images, is_counted_zip_entry},
    folder::read_folder,
    salvaged_zip_book::{LOCAL_HEADER_LENGTH, LOCAL_HEADER_SIGNATURE},
    sevenz_book,
    zip_book::{archive_from, check_page, corrupt},
};

const FILE_PIECE_LENGTH: usize = 64 * 1024;
const DATA_DESCRIPTOR_FLAG: u8 = 0x08;
const ZIP64_SIZE_MARKER: u32 = u32::MAX;
pub(crate) const STORED_SIZES: &str = "a stored entry whose packed and unpacked sizes differ";

pub fn pages_digest(path: &Path) -> Result<ContentDigest, FormatError> {
    pages_digest_with(path, &Limits::default())
}

pub fn pages_digest_with(path: &Path, limits: &Limits) -> Result<ContentDigest, FormatError> {
    pages_digest_in(&LocalStorage, path, limits)
}

pub fn pages_digest_in(
    storage: &dyn Storage,
    path: &Path,
    limits: &Limits,
) -> Result<ContentDigest, FormatError> {
    match Container::of(storage, path)? {
        Container::Folder => {
            let entries = read_folder(storage, path, limits)?;
            folder_pages_digest(storage, path, &entries)
        }
        Container::Zip(file) => {
            let file = Arc::new(file);
            let mut archive = archive_from(Arc::clone(&file), path, limits)?;
            archive_pages_digest(path, &mut archive, &mut &*file, limits)
        }
        Container::SevenZip(file) => sevenz_book::pages_digest(file, path, limits),
        #[cfg(feature = "rar")]
        Container::Rar(file) => crate::rar_book::pages_digest(file, path, limits),
    }
}

pub(crate) fn archive_pages_digest<R: Read + Seek>(
    path: &Path,
    archive: &mut ZipArchive<R>,
    raw: &mut (impl Read + Seek),
    limits: &Limits,
) -> Result<ContentDigest, FormatError> {
    let length = raw.seek(SeekFrom::End(0)).map_err(read_failed(path))?;
    let mut samples = Vec::new();
    for index in 0..archive.len() {
        let entry = archive
            .by_index_data(index)
            .map_err(|source| corrupt(path, source))?;
        let name = entry.name().map_err(|source| corrupt(path, source))?;
        if !is_counted_zip_entry(entry.is_dir(), &name) {
            continue;
        }
        if entry.encrypted() {
            return Err(FormatError::Encrypted {
                path: path.to_owned(),
            });
        }
        let (size, compressed) = (entry.size(), entry.compressed_size());
        let as_corrupt = |source| corrupt(path, ZipError::Io(source));
        let sample = if entry.compression() == CompressionMethod::Stored {
            if compressed != size {
                return Err(corrupt(path, ZipError::InvalidArchive(STORED_SIZES.into())));
            }
            stored_entry_start(raw, entry.header_start(), entry.crc32(), size)
                .and_then(|start| sample_by_range(raw, start, size, length))
                .map_err(as_corrupt)?
        } else {
            let page = Page {
                name: name.into_owned(),
                size,
            };
            check_page(path, &page, compressed, limits)?;
            let mut contents = archive
                .by_index(index)
                .map_err(|source| corrupt(path, source))?;
            sample_stream(&mut contents, size).map_err(as_corrupt)?
        };
        samples.push(sample);
    }
    if samples.is_empty() {
        return file_digest(path, raw);
    }
    pages_of(path, samples)
}

/// A local header whose general-purpose bit 3 is set leaves its CRC-32 and sizes to a data descriptor, and a ZIP64 one marks its sizes as all ones.
fn stored_entry_start(
    raw: &mut (impl Read + Seek),
    header: u64,
    crc32: u32,
    size: u64,
) -> io::Result<u64> {
    raw.seek(SeekFrom::Start(header))?;
    let mut fixed = [0; LOCAL_HEADER_LENGTH];
    raw.read_exact(&mut fixed)?;
    let [
        s0,
        s1,
        s2,
        s3,
        _,
        _,
        f0,
        _,
        _,
        _,
        _,
        _,
        _,
        _,
        c0,
        c1,
        c2,
        c3,
        p0,
        p1,
        p2,
        p3,
        u0,
        u1,
        u2,
        u3,
        n0,
        n1,
        e0,
        e1,
    ] = fixed;
    if [s0, s1, s2, s3] != LOCAL_HEADER_SIGNATURE {
        return Err(invalid("an entry without its local header"));
    }
    let sizes = [[p0, p1, p2, p3], [u0, u1, u2, u3]].map(u32::from_le_bytes);
    let disagrees = f0 & DATA_DESCRIPTOR_FLAG == 0
        && (u32::from_le_bytes([c0, c1, c2, c3]) != crc32
            || sizes
                .iter()
                .any(|&local| local != ZIP64_SIZE_MARKER && u64::from(local) != size));
    if disagrees {
        return Err(invalid("a local header that disagrees with the directory"));
    }
    header
        .checked_add(LOCAL_HEADER_LENGTH as u64)
        .and_then(|end| end.checked_add(u64::from(u16::from_le_bytes([n0, n1]))))
        .and_then(|end| end.checked_add(u64::from(u16::from_le_bytes([e0, e1]))))
        .ok_or_else(|| invalid("a local header past the largest offset"))
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

pub(crate) fn folder_pages_digest(
    storage: &dyn Storage,
    path: &Path,
    entries: &[Entry],
) -> Result<ContentDigest, FormatError> {
    let mut samples = Vec::new();
    for (image, file) in folder_images(path, entries) {
        let sample = storage.open(&file).and_then(|mut opened| {
            let length = opened.metadata()?.len();
            if length != image.size {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    "an image whose size changed after it was listed",
                ));
            }
            sample_by_range(&mut opened, 0, image.size, length)
        });
        samples.push(sample.map_err(read_failed(&file))?);
    }
    pages_of(path, samples)
}

pub(crate) fn sample_by_range(
    reader: &mut (impl Read + Seek),
    start: u64,
    size: u64,
    length: u64,
) -> io::Result<PageSample> {
    if start.checked_add(size).is_none_or(|end| end > length) {
        return Err(io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "a page running past the end of the file",
        ));
    }
    let [head, tail] = PageSample::page1_ranges(size).map(|range| {
        reader.seek(SeekFrom::Start(start + range.start))?;
        read_exactly(reader, range.end - range.start)
    });
    PageSample::page1(size, &head?, &tail?).map_err(io::Error::other)
}

/// Reads a page's stream to its very end, since the ZIP and 7z decoders check an entry's CRC-32 only once its last byte is read.
pub(crate) fn sample_stream(contents: &mut dyn Read, size: u64) -> io::Result<PageSample> {
    let [head_range, tail_range] = PageSample::page1_ranges(size);
    let head = read_exactly(contents, head_range.end - head_range.start)?;
    let gap = tail_range.start.saturating_sub(head_range.end);
    if io::copy(&mut contents.take(gap), &mut io::sink())? != gap {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    let tail = read_exactly(contents, tail_range.end - tail_range.start)?;
    if contents.read(&mut [0])? != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "a page longer than its recorded size",
        ));
    }
    PageSample::page1(size, &head, &tail).map_err(io::Error::other)
}

fn read_exactly(reader: &mut (impl Read + ?Sized), length: u64) -> io::Result<Vec<u8>> {
    let mut bytes = vec![0; usize::try_from(length).map_err(io::Error::other)?];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

pub(crate) fn pages_of(
    path: &Path,
    samples: Vec<PageSample>,
) -> Result<ContentDigest, FormatError> {
    PagesDigest::pgs1(samples)
        .map(ContentDigest::from)
        .map_err(|source| fingerprint_failed(path, source))
}

pub(crate) fn file_digest(
    path: &Path,
    reader: &mut (impl Read + Seek),
) -> Result<ContentDigest, FormatError> {
    let size = reader.seek(SeekFrom::End(0)).map_err(read_failed(path))?;
    reader.seek(SeekFrom::Start(0)).map_err(read_failed(path))?;
    let mut digester = FileDigest::file1(size);
    let mut piece = vec![0; FILE_PIECE_LENGTH];
    let mut rest = reader.take(size.saturating_add(1));
    loop {
        let read = rest.read(&mut piece).map_err(read_failed(path))?;
        let Some(bytes) = piece.get(..read).filter(|bytes| !bytes.is_empty()) else {
            break;
        };
        digester.update(bytes);
    }
    digester
        .finish()
        .map(ContentDigest::from)
        .map_err(|source| fingerprint_failed(path, source))
}

#[cfg(test)]
mod tests {
    use std::{cell::Cell, io::Cursor, rc::Rc};

    use omnileaf_testkit::{ArchiveEntry, Compression, cbz, incompressible_bytes};

    use super::*;

    const PAGES: u64 = 4;
    const PAGE_BYTES: usize = 200_000;
    const SAMPLED_BYTES: u64 = 16 * 1024;

    struct Counting {
        inner: Cursor<Vec<u8>>,
        read: Rc<Cell<u64>>,
    }

    impl Read for Counting {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            let count = self.inner.read(buf)?;
            self.read.set(self.read.get() + count as u64);
            Ok(count)
        }
    }

    impl Seek for Counting {
        fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
            self.inner.seek(to)
        }
    }

    #[test]
    fn a_stored_zip_reads_at_most_16_kib_of_each_page_beyond_its_directory() {
        let entries: Vec<ArchiveEntry> = (0..PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.jpg"),
                bytes: incompressible_bytes(index, PAGE_BYTES),
            })
            .collect();
        let bytes = cbz(&entries, Compression::Stored).unwrap();
        let read = Rc::new(Cell::new(0));
        let counting = |bytes: Vec<u8>| Counting {
            inner: Cursor::new(bytes),
            read: Rc::clone(&read),
        };
        let mut archive = ZipArchive::new(counting(bytes.clone())).unwrap();
        let directory = read.replace(0);

        let digest = archive_pages_digest(
            Path::new("book.cbz"),
            &mut archive,
            &mut counting(bytes),
            &Limits::default(),
        );

        assert!(digest.is_ok(), "{digest:?}");
        let local_headers = PAGES * LOCAL_HEADER_LENGTH as u64;
        assert!(
            read.get() <= PAGES * SAMPLED_BYTES + local_headers,
            "{} bytes read for {PAGES} pages",
            read.get()
        );
        assert!(
            directory < SAMPLED_BYTES,
            "{directory} bytes read for the directory"
        );
    }
}
