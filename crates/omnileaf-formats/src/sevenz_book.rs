use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io::{self, Read, Seek, SeekFrom},
    ops::{ControlFlow, Range},
    path::Path,
    ptr,
    sync::Arc,
};

use omnileaf_sync_proto::{ContentDigest, Fingerprint, ImageEntry};
use sevenz_rust2::{Archive, ArchiveEntry, BlockDecoder, Coder, EncoderMethod, Password};

use crate::{
    FileVersion, FormatError, Limits, Page, StoredFile,
    block_reader::BlockReader,
    book::{in_reading_order, unpacking_turn},
    entries::{is_contained_page, is_fingerprinted_image},
    error::read_failed,
    fingerprint::{fingerprint_failed, raw_fingerprint},
    limits::{COMIC_INFO_LIMIT, COMIC_INFO_NAME, read_start, read_within},
    pages_digest::{file_digest, pages_of, sample_stream},
    sevenz_header::check_header,
};

const MIB: u64 = 1024 * 1024;
const SINGLE_THREAD: u32 = 1;
const BYTES_PER_CANCEL_CHECK: usize = 64 * 1024;
const LZMA_DICTIONARY: Range<usize> = 1..5;
const LZMA2_LARGEST_DICTIONARY_CODE: u8 = 40;
const LZMA2_DICTIONARY_SHIFT: u8 = 11;
const DECODABLE_METHODS: [&[u8]; 13] = [
    EncoderMethod::ID_COPY,
    EncoderMethod::ID_LZMA,
    EncoderMethod::ID_LZMA2,
    EncoderMethod::ID_DELTA,
    EncoderMethod::ID_BCJ_X86,
    EncoderMethod::ID_BCJ2,
    EncoderMethod::ID_BCJ_PPC,
    EncoderMethod::ID_BCJ_IA64,
    EncoderMethod::ID_BCJ_ARM,
    EncoderMethod::ID_BCJ_ARM64,
    EncoderMethod::ID_BCJ_ARM_THUMB,
    EncoderMethod::ID_BCJ_SPARC,
    EncoderMethod::ID_BCJ_RISCV,
];

/// The decoder allocates the whole dictionary an archive declares before reading a byte, so a tiny hostile archive could otherwise claim gigabytes.
pub(crate) const MAX_DICTIONARY_BYTES: u64 = 256 * MIB;

type Source = BlockReader<StoredFile>;

#[derive(Debug)]
pub struct SevenZipBook {
    path: Arc<Path>,
    file: StoredFile,
    source: Source,
    archive: Arc<Archive>,
    pages: Arc<[Page]>,
    entries: Arc<[usize]>,
    limits: Limits,
    largest_dictionary: u64,
    version: Option<FileVersion>,
}

impl SevenZipBook {
    pub(crate) fn from_file(
        file: StoredFile,
        path: &Path,
        limits: &Limits,
    ) -> Result<Self, FormatError> {
        let version = file.version().map_err(read_failed(path))?;
        let (source, archive) = read_archive(file.clone(), path, limits)?;
        let mut largest_dictionary = 0;
        for block in 0..archive.blocks.len() {
            largest_dictionary =
                largest_dictionary.max(check_block(path, &archive, block, limits)?);
        }
        let mut found = Vec::new();
        let mut total: u64 = 0;
        for (index, entry) in archive.files.iter().enumerate() {
            total = total.saturating_add(entry.size);
            if total > limits.max_total_bytes {
                return Err(FormatError::TooLargeInTotal {
                    path: path.to_owned(),
                    limit: limits.max_total_bytes,
                });
            }
            if !is_page(entry) {
                continue;
            }
            if entry.size > limits.max_page_bytes {
                return Err(FormatError::PageTooLarge {
                    path: path.to_owned(),
                    name: entry.name.clone(),
                    limit: limits.max_page_bytes,
                });
            }
            let page = Page {
                name: entry.name.clone(),
                size: entry.size,
            };
            found.push((page, index));
        }
        if found.is_empty() {
            return Err(FormatError::NoPages {
                path: path.to_owned(),
            });
        }
        let (pages, entries) = in_reading_order(found);
        Ok(Self {
            path: path.into(),
            file,
            source,
            archive: Arc::new(archive),
            pages: pages.into(),
            entries: entries.into(),
            limits: *limits,
            largest_dictionary,
            version,
        })
    }

    pub(crate) fn pages(&self) -> &[Page] {
        &self.pages
    }

    pub(crate) fn file(&self) -> &StoredFile {
        &self.file
    }

    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn fingerprint(&mut self) -> Result<Fingerprint, FormatError> {
        archive_fingerprint(&self.path, &self.archive, &mut self.source)
    }

    pub(crate) fn pages_digest(&mut self) -> Result<ContentDigest, FormatError> {
        archive_pages_digest(&self.path, &self.archive, &mut self.source, &self.limits)
    }

    pub(crate) fn read_comic_info(&mut self) -> Result<Option<Vec<u8>>, FormatError> {
        let Some(file) = self.archive.files.iter().position(|entry| {
            !entry.is_directory && entry.name.eq_ignore_ascii_case(COMIC_INFO_NAME)
        }) else {
            return Ok(None);
        };
        self.read_entry(file, |contents| read_within(contents, COMIC_INFO_LIMIT))?
            .map(Some)
            .ok_or_else(|| FormatError::ComicInfoTooLarge {
                path: self.path.to_path_buf(),
                limit: COMIC_INFO_LIMIT,
            })
    }

    /// Reads one page, stopping past the size limit in case the archive understates it.
    pub(crate) fn read_page(&mut self, index: usize) -> Result<Vec<u8>, FormatError> {
        let Some(&file) = self.entries.get(index) else {
            return Err(FormatError::NoSuchPage {
                path: self.path.to_path_buf(),
                index,
            });
        };
        let limit = self.limits.max_page_bytes;
        self.read_entry(file, |contents| read_within(contents, limit))?
            .ok_or_else(|| page_too_large(&self.path, &self.pages, index, limit))
    }

    #[must_use]
    pub fn file_version(&self) -> Option<&FileVersion> {
        self.version.as_ref()
    }

    pub(crate) fn is_solid(&self) -> bool {
        self.archive.is_solid
    }

    pub(crate) fn can_fork_for_scan(&self) -> bool {
        self.fits_concurrent_scan(MAX_DICTIONARY_BYTES)
    }

    fn fits_concurrent_scan(&self, dictionary_budget: u64) -> bool {
        self.archive.is_solid
            && !self.file.is_served()
            && self.largest_dictionary <= dictionary_budget / 2
    }

    pub(crate) fn fork(&self) -> Self {
        Self {
            path: Arc::clone(&self.path),
            file: self.file.clone(),
            source: self.source.fork(),
            archive: Arc::clone(&self.archive),
            pages: Arc::clone(&self.pages),
            entries: Arc::clone(&self.entries),
            limits: self.limits,
            largest_dictionary: self.largest_dictionary,
            version: self.version.clone(),
        }
    }

    pub(crate) fn read_every_page(
        &mut self,
        mut read: impl FnMut(usize, Vec<u8>) -> ControlFlow<()>,
    ) -> Result<(), FormatError> {
        let limit = self.limits.max_page_bytes;
        let path = Arc::clone(&self.path);
        let names = Arc::clone(&self.pages);
        match self.page_streams(
            || false,
            |entry| {
                let (page, contents) = match entry {
                    Ok(entry) => entry,
                    Err(error) => return ControlFlow::Break(Err(error)),
                };
                let bytes = match read_within(contents, limit) {
                    Ok(Some(bytes)) => bytes,
                    Ok(None) => {
                        return ControlFlow::Break(Err(page_too_large(&path, &names, page, limit)));
                    }
                    Err(error) => return ControlFlow::Break(Err(corrupt(&path, error.into()))),
                };
                match read(page, bytes) {
                    ControlFlow::Continue(()) => ControlFlow::Continue(()),
                    ControlFlow::Break(()) => ControlFlow::Break(Ok(())),
                }
            },
        ) {
            ControlFlow::Continue(()) => Ok(()),
            ControlFlow::Break(outcome) => outcome,
        }
    }

    /// Within a solid block, page streams arrive in stored order and carry their reading-order indices.
    pub fn read_page_streams<B>(
        &mut self,
        cancelled: impl Fn() -> bool,
        read: impl FnMut(Result<(usize, &mut dyn Read), FormatError>) -> ControlFlow<B>,
    ) -> ControlFlow<B> {
        let _turn = (self.file.is_served() && self.is_solid()).then(unpacking_turn);
        self.page_streams(cancelled, read)
    }

    fn page_streams<B>(
        &mut self,
        cancelled: impl Fn() -> bool,
        mut read: impl FnMut(Result<(usize, &mut dyn Read), FormatError>) -> ControlFlow<B>,
    ) -> ControlFlow<B> {
        let archive = &self.archive;
        let mut blocks: BTreeMap<usize, HashMap<*const ArchiveEntry, usize>> = BTreeMap::new();
        for (page, &file) in self.entries.iter().enumerate() {
            match (self.block_of(file), archive.files.get(file)) {
                (Some(block), Some(entry)) => {
                    blocks
                        .entry(block)
                        .or_default()
                        .insert(ptr::from_ref(entry), page);
                }
                _ if cancelled() => return ControlFlow::Continue(()),
                _ => read(Ok((page, &mut io::empty())))?,
            }
        }
        let mut source = CancellableReader::new(&mut self.source, &cancelled);
        let password = Password::empty();
        for (block, pages) in blocks {
            if cancelled() {
                break;
            }
            let mut unread = pages.len();
            let mut stopped = None;
            let outcome = BlockDecoder::new(SINGLE_THREAD, block, archive, &password, &mut source)
                .for_each_entries(&mut |entry, contents| {
                    if cancelled() {
                        return Ok(false);
                    }
                    let mut contents = CancellableReader::new(contents, &cancelled);
                    if let Some(&page) = pages.get(&ptr::from_ref(entry)) {
                        if let ControlFlow::Break(outcome) = read(Ok((page, &mut contents))) {
                            stopped = Some(outcome);
                            return Ok(false);
                        }
                        unread -= 1;
                    }
                    if unread == 0 {
                        return Ok(false);
                    }
                    io::copy(&mut contents, &mut io::sink())?;
                    Ok(true)
                });
            if let Some(outcome) = stopped {
                return ControlFlow::Break(outcome);
            }
            if let Err(error) = outcome
                && !cancelled()
            {
                read(Err(corrupt(&self.path, error)))?;
            }
        }
        ControlFlow::Continue(())
    }

    pub(crate) fn read_page_start(
        &mut self,
        index: usize,
        length: u64,
    ) -> Result<Vec<u8>, FormatError> {
        let Some(&file) = self.entries.get(index) else {
            return Err(FormatError::NoSuchPage {
                path: self.path.to_path_buf(),
                index,
            });
        };
        let at_most = length.min(self.limits.max_page_bytes);
        self.read_entry(file, |contents| read_start(contents, at_most))
    }

    /// Hands `read` one entry's contents; a solid block decodes only from its start, so the entries before it are decoded and dropped on the way.
    fn read_entry<T>(
        &mut self,
        file: usize,
        read: impl FnOnce(&mut dyn Read) -> io::Result<T>,
    ) -> Result<T, FormatError> {
        let (Some(block), Some(wanted)) = (self.block_of(file), self.archive.files.get(file))
        else {
            return read(&mut io::empty()).map_err(|source| corrupt(&self.path, source.into()));
        };
        let mut read = Some(read);
        let mut outcome = None;
        let password = Password::empty();
        BlockDecoder::new(
            SINGLE_THREAD,
            block,
            &self.archive,
            &password,
            &mut self.source,
        )
        .for_each_entries(&mut |entry, contents| {
            if !std::ptr::eq(entry, wanted) {
                io::copy(contents, &mut io::sink())?;
                return Ok(true);
            }
            outcome = read.take().map(|read| read(contents));
            Ok(false)
        })
        .map_err(|source| corrupt(&self.path, source))?;
        outcome
            .ok_or(sevenz_rust2::Error::FileNotFound)
            .and_then(|read| read.map_err(sevenz_rust2::Error::from))
            .map_err(|source| corrupt(&self.path, source))
    }

    fn block_of(&self, file: usize) -> Option<usize> {
        block_of(&self.archive, file)
    }
}

fn page_too_large(path: &Path, pages: &[Page], index: usize, limit: u64) -> FormatError {
    FormatError::PageTooLarge {
        path: path.to_path_buf(),
        name: pages
            .get(index)
            .map(|page| page.name.clone())
            .unwrap_or_default(),
        limit,
    }
}

struct CancellableReader<'a, R: ?Sized> {
    source: &'a mut R,
    cancelled: &'a dyn Fn() -> bool,
    until_check: usize,
}

impl<'a, R: ?Sized> CancellableReader<'a, R> {
    fn new(source: &'a mut R, cancelled: &'a dyn Fn() -> bool) -> Self {
        Self {
            source,
            cancelled,
            until_check: 0,
        }
    }
}

impl<R: Read + ?Sized> Read for CancellableReader<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.until_check == 0 {
            if (self.cancelled)() {
                return Err(io::ErrorKind::ConnectionAborted.into());
            }
            self.until_check = BYTES_PER_CANCEL_CHECK;
        }
        let length = buf.len().min(self.until_check);
        let (window, _) = buf.split_at_mut(length);
        let count = self.source.read(window)?;
        self.until_check -= count;
        Ok(count)
    }
}

impl<R: Seek> Seek for CancellableReader<'_, R> {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        self.source.seek(from)
    }
}

pub(crate) fn fingerprint(
    file: StoredFile,
    path: &Path,
    limits: &Limits,
) -> Result<Fingerprint, FormatError> {
    let (mut source, archive) = read_archive(file, path, limits)?;
    archive_fingerprint(path, &archive, &mut source)
}

fn read_archive(
    file: StoredFile,
    path: &Path,
    limits: &Limits,
) -> Result<(Source, Archive), FormatError> {
    let mut source = BlockReader::new(file).map_err(read_failed(path))?;
    check_header(&mut source, path, limits)?;
    let archive =
        Archive::read(&mut source, &Password::empty()).map_err(|source| corrupt(path, source))?;
    if archive.files.len() > limits.max_entries {
        return Err(FormatError::TooManyEntries {
            path: path.to_owned(),
            count: archive.files.len(),
            limit: limits.max_entries,
        });
    }
    Ok((source, archive))
}

fn archive_fingerprint(
    path: &Path,
    archive: &Archive,
    source: &mut Source,
) -> Result<Fingerprint, FormatError> {
    match counted_images(archive) {
        Some(images) if !images.is_empty() => {
            Fingerprint::pmf1(images.into_iter().map(|(_, image)| image))
                .map_err(|source| fingerprint_failed(path, source))
        }
        Some(_) | None => raw_fingerprint(path, source),
    }
}

/// A 7z entry may be stored without a CRC-32, and a book with such an image takes raw1, so this gives none.
fn counted_images(archive: &Archive) -> Option<Vec<(usize, ImageEntry)>> {
    archive
        .files
        .iter()
        .enumerate()
        .filter(|(_, entry)| !entry.is_directory && is_fingerprinted_image(&entry.name))
        .map(|(index, entry)| Some((index, image_entry(entry)?)))
        .collect()
}

pub(crate) fn pages_digest(
    file: StoredFile,
    path: &Path,
    limits: &Limits,
) -> Result<ContentDigest, FormatError> {
    let (mut source, archive) = read_archive(file, path, limits)?;
    let total = archive
        .files
        .iter()
        .map(|entry| entry.size)
        .fold(0, u64::saturating_add);
    if total > limits.max_total_bytes {
        return Err(FormatError::TooLargeInTotal {
            path: path.to_owned(),
            limit: limits.max_total_bytes,
        });
    }
    archive_pages_digest(path, &archive, &mut source, limits)
}

/// A solid block decodes only from its start, so each block is decoded once, in stored order, up to its last counted image.
fn archive_pages_digest(
    path: &Path,
    archive: &Archive,
    source: &mut Source,
    limits: &Limits,
) -> Result<ContentDigest, FormatError> {
    let images = match counted_images(archive) {
        Some(images) if !images.is_empty() => images,
        Some(_) | None => return file_digest(path, source),
    };
    let mut samples = Vec::with_capacity(images.len());
    let mut blocks: BTreeMap<usize, HashSet<*const ArchiveEntry>> = BTreeMap::new();
    for (file, image) in images {
        let Some(entry) = archive.files.get(file) else {
            continue;
        };
        if entry.size > limits.max_page_bytes {
            return Err(FormatError::PageTooLarge {
                path: path.to_owned(),
                name: entry.name.clone(),
                limit: limits.max_page_bytes,
            });
        }
        match block_of(archive, file) {
            Some(block) => {
                blocks
                    .entry(block)
                    .or_default()
                    .insert(ptr::from_ref(entry));
            }
            None => samples.push(
                sample_stream(&mut io::empty(), image.size)
                    .map_err(|source| corrupt(path, source.into()))?,
            ),
        }
    }
    let password = Password::empty();
    for (block, wanted) in blocks {
        check_block(path, archive, block, limits)?;
        let mut unread = wanted.len();
        BlockDecoder::new(SINGLE_THREAD, block, archive, &password, &mut *source)
            .for_each_entries(&mut |entry, contents| {
                if wanted.contains(&ptr::from_ref(entry)) {
                    samples.push(sample_stream(contents, entry.size)?);
                    unread -= 1;
                } else {
                    io::copy(contents, &mut io::sink())?;
                }
                Ok(unread > 0)
            })
            .map_err(|source| corrupt(path, source))?;
        if unread > 0 {
            return Err(corrupt(path, sevenz_rust2::Error::FileNotFound));
        }
    }
    pages_of(path, samples)
}

fn block_of(archive: &Archive, file: usize) -> Option<usize> {
    archive
        .stream_map
        .file_block_index
        .get(file)
        .copied()
        .flatten()
}

/// 7z stores an empty file without a stream or CRC, where a zip records the empty file's CRC of zero.
fn image_entry(entry: &ArchiveEntry) -> Option<ImageEntry> {
    if !entry.has_stream {
        return Some(ImageEntry { crc32: 0, size: 0 });
    }
    let crc32 = u32::try_from(entry.crc).ok().filter(|_| entry.has_crc)?;
    Some(ImageEntry {
        crc32,
        size: entry.size,
    })
}

fn is_page(entry: &ArchiveEntry) -> bool {
    !entry.is_directory && !entry.is_anti_item && is_contained_page(&entry.name)
}

fn check_block(
    path: &Path,
    archive: &Archive,
    index: usize,
    limits: &Limits,
) -> Result<u64, FormatError> {
    let Some(block) = archive.blocks.get(index) else {
        return Ok(0);
    };
    let methods = || block.coders.iter().map(Coder::encoder_method_id);
    if methods().any(|method| method == EncoderMethod::ID_AES256_SHA256) {
        return Err(FormatError::Encrypted {
            path: path.to_owned(),
        });
    }
    if let Some(method) = methods().find(|method| !DECODABLE_METHODS.contains(method)) {
        return Err(FormatError::UnsupportedCompression {
            path: path.to_owned(),
            method: method_name(method),
        });
    }
    let dictionary = block
        .coders
        .iter()
        .map(|coder| dictionary_bytes(coder.encoder_method_id(), coder.properties()))
        .fold(0, u64::saturating_add);
    if dictionary > MAX_DICTIONARY_BYTES {
        return Err(FormatError::DictionaryTooLarge {
            path: path.to_owned(),
            limit: MAX_DICTIONARY_BYTES,
        });
    }
    let unpacked = block.get_unpack_size();
    let packed = archive
        .stream_map
        .block_first_pack_stream_index()
        .get(index)
        .and_then(|&stream| archive.pack_sizes().get(stream))
        .copied()
        .unwrap_or_default();
    let expands_too_far = match unpacked.checked_div(packed) {
        Some(ratio) => ratio > limits.max_compression_ratio,
        None => unpacked > 0,
    };
    if expands_too_far {
        let first_entry = archive
            .stream_map
            .block_first_file_index
            .get(index)
            .and_then(|&file| archive.files.get(file));
        return Err(FormatError::SuspiciousCompression {
            path: path.to_owned(),
            name: first_entry
                .map(|entry| entry.name.clone())
                .unwrap_or_default(),
        });
    }
    Ok(dictionary)
}

fn method_name(method: &[u8]) -> String {
    EncoderMethod::by_id(method).map_or_else(
        || format!("method {method:02X?}"),
        |known| known.name().to_owned(),
    )
}

/// The 7z format gives an LZMA coder's dictionary as four little-endian bytes after its properties byte, and an LZMA2 coder's as a one-byte size code.
pub(crate) fn dictionary_bytes(method: &[u8], properties: &[u8]) -> u64 {
    if method == EncoderMethod::ID_LZMA {
        properties
            .get(LZMA_DICTIONARY)
            .and_then(|bytes| <[u8; 4]>::try_from(bytes).ok())
            .map_or(0, |bytes| u64::from(u32::from_le_bytes(bytes)))
    } else if method == EncoderMethod::ID_LZMA2 {
        properties
            .first()
            .map_or(0, |&code| lzma2_dictionary_bytes(code))
    } else {
        0
    }
}

fn lzma2_dictionary_bytes(code: u8) -> u64 {
    if code >= LZMA2_LARGEST_DICTIONARY_CODE {
        return u64::from(u32::MAX);
    }
    (2 | u64::from(code & 1)) << (code / 2 + LZMA2_DICTIONARY_SHIFT)
}

fn corrupt(path: &Path, source: sevenz_rust2::Error) -> FormatError {
    let path = path.to_owned();
    if needs_a_password(&source) {
        FormatError::Encrypted { path }
    } else {
        FormatError::CorruptSevenZip { path, source }
    }
}

/// Without its AES feature the decoder reports an encrypted header's coder as an unsupported method rather than asking for a password.
fn needs_a_password(error: &sevenz_rust2::Error) -> bool {
    match error {
        sevenz_rust2::Error::PasswordRequired | sevenz_rust2::Error::MaybeBadPassword(_) => true,
        sevenz_rust2::Error::UnsupportedCompressionMethod(method) => {
            method == EncoderMethod::AES256_SHA256.name()
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use std::fs::File;

    use super::*;
    use omnileaf_testkit::{ArchiveEntry as FixtureEntry, DrawnScan, Packing, ScratchFolder, cb7};

    const SCAN_PAGES: u64 = 12;
    const PROBE_BYTES: usize = 32 * 1024;
    const SCAN: DrawnScan = DrawnScan {
        width: 320,
        height: 480,
        seed: 0,
        grain: 160,
    };

    fn opened(path: &Path) -> SevenZipBook {
        let file = StoredFile::from(File::open(path).unwrap());
        SevenZipBook::from_file(file, path, &Limits::default()).unwrap()
    }

    fn packed_bytes_for_headers(count: u64) -> u64 {
        let folder = ScratchFolder::new("solid-header-work");
        let entries: Vec<_> = (0..count)
            .map(|index| {
                let bytes = DrawnScan {
                    seed: index,
                    ..SCAN
                }
                .to_jpeg(|_, _| [250; 3])
                .unwrap();
                assert!(bytes.len() > PROBE_BYTES);
                FixtureEntry {
                    name: format!("{index:03}.jpg"),
                    bytes,
                }
            })
            .collect();
        let path = folder.write("book.cb7", &cb7(&entries, Packing::Solid).unwrap());
        let mut book = opened(&path);
        assert_eq!(book.archive.blocks.len(), 1);
        let before = book.source.bytes_read();
        let mut seen = Vec::new();

        assert_eq!(
            book.read_page_streams(
                || false,
                |entry| {
                    let (index, contents) = entry.unwrap();
                    let header = read_start(contents, u64::try_from(PROBE_BYTES).unwrap()).unwrap();
                    assert_eq!(header, entries[index].bytes[..PROBE_BYTES]);
                    seen.push(index);
                    ControlFlow::<()>::Continue(())
                }
            ),
            ControlFlow::Continue(())
        );

        assert_eq!(
            seen,
            (0..usize::try_from(count).unwrap()).collect::<Vec<_>>()
        );
        let packed = book.source.bytes_read() - before;
        assert!(packed <= book.archive.pack_sizes().iter().sum());
        packed
    }

    #[test]
    fn doubling_a_solid_books_pages_roughly_doubles_the_decoder_input_for_headers() {
        let single = packed_bytes_for_headers(SCAN_PAGES);
        let double = packed_bytes_for_headers(2 * SCAN_PAGES);

        assert!(
            double <= single * 5 / 2,
            "{single} packed bytes for {SCAN_PAGES} pages and {double} for {} pages",
            2 * SCAN_PAGES
        );
    }

    #[test]
    fn checks_for_cancellation_while_draining_a_page_with_compressed_metadata() {
        use std::cell::{Cell, RefCell};

        use omnileaf_testkit::{PageShape, incompressible_bytes, page_jpeg};

        const JPEG_PREFIX: usize = 2;
        const APP_MARKER: [u8; 2] = [0xFF, 0xEF];
        const SEGMENT_LENGTH: u16 = 16 * 1024;
        const SEGMENTS: usize = 16;
        const STOP_ON_CHECK: usize = 2;
        const CANCEL_CHECK_BYTES: u64 = 64 * 1024;

        let folder = ScratchFolder::new("solid-scan-cancel-drain");
        let mut first = page_jpeg(3, 0, PageShape::Portrait).unwrap();
        let mut metadata = APP_MARKER.to_vec();
        metadata.extend(SEGMENT_LENGTH.to_be_bytes());
        metadata.extend(incompressible_bytes(
            3,
            usize::from(SEGMENT_LENGTH) - size_of::<u16>(),
        ));
        first.splice(JPEG_PREFIX..JPEG_PREFIX, metadata.repeat(SEGMENTS));
        let entries = [
            FixtureEntry {
                name: "1.jpg".to_owned(),
                bytes: first,
            },
            FixtureEntry {
                name: "2.jpg".to_owned(),
                bytes: page_jpeg(7, 1, PageShape::Portrait).unwrap(),
            },
        ];
        let path = folder.write("book.cb7", &cb7(&entries, Packing::Solid).unwrap());
        let mut book = opened(&path);
        assert!(book.archive.pack_sizes().iter().sum::<u64>() < CANCEL_CHECK_BYTES);
        let visited = RefCell::new(Vec::new());
        let checks = Cell::new(0);

        let _: ControlFlow<()> = book.read_page_streams(
            || {
                if !visited.borrow().is_empty() {
                    checks.set(checks.get() + 1);
                }
                checks.get() >= STOP_ON_CHECK
            },
            |entry| {
                let (index, contents) = entry.unwrap();
                contents.read_exact(&mut [0]).unwrap();
                visited.borrow_mut().push(index);
                ControlFlow::Continue(())
            },
        );

        assert_eq!(visited.into_inner(), [0]);
    }

    #[test]
    fn shares_the_dictionary_budget_between_requested_pages_and_the_solid_scan() {
        let folder = ScratchFolder::new("solid-shared-dictionary-budget");
        let image =
            omnileaf_testkit::page_jpeg(7, 1, omnileaf_testkit::PageShape::Portrait).unwrap();
        let entries = [
            FixtureEntry {
                name: "1.jpg".to_owned(),
                bytes: image.clone(),
            },
            FixtureEntry {
                name: "2.jpg".to_owned(),
                bytes: image,
            },
        ];
        let path = folder.write("book.cb7", &cb7(&entries, Packing::Solid).unwrap());
        let book = opened(&path);
        let dictionary: u64 = book.archive.blocks[0]
            .coders
            .iter()
            .map(|coder| dictionary_bytes(coder.encoder_method_id(), coder.properties()))
            .sum();

        assert!(dictionary > 0);
        assert!(book.fits_concurrent_scan(dictionary * 2));
        assert!(!book.fits_concurrent_scan(dictionary * 2 - 1));
    }

    #[test]
    fn reads_the_dictionary_size_lzma_and_lzma2_coders_declare() {
        let cases = [
            (EncoderMethod::ID_LZMA, vec![0x5D, 0, 0, 0, 1], 16 * MIB),
            (EncoderMethod::ID_LZMA2, vec![0], 4096),
            (EncoderMethod::ID_LZMA2, vec![1], 6144),
            (EncoderMethod::ID_LZMA2, vec![28], 64 * MIB),
            (EncoderMethod::ID_LZMA2, vec![40], u64::from(u32::MAX)),
            (EncoderMethod::ID_LZMA2, vec![255], u64::from(u32::MAX)),
            (EncoderMethod::ID_LZMA, vec![0x5D], 0),
            (EncoderMethod::ID_BCJ_X86, vec![], 0),
        ];

        let sizes: Vec<u64> = cases
            .iter()
            .map(|(method, properties, _)| dictionary_bytes(method, properties))
            .collect();

        let expected: Vec<u64> = cases.iter().map(|&(_, _, size)| size).collect();
        assert_eq!(sizes, expected);
    }
}
