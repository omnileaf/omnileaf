use std::{array, ops::Range};

use crate::norm;

pub const RAW1_SAMPLE_COUNT: usize = 10;

const PMF1_CONTEXT: &str = "omnileaf.app pmf v1";
const DIR1_CONTEXT: &str = "omnileaf.app dir v1";
const DIR1_EDGE_LENGTH: u64 = 64 * 1024;
const RAW1_CONTEXT: &str = "omnileaf.app raw v1";
const RAW1_EDGE_LENGTH: u64 = 64 * 1024;
const RAW1_SLICE_LENGTH: u64 = 16 * 1024;
const RAW1_SLICE_SPACING: u64 = 9;
const PGS1_CONTEXT: &str = "omnileaf.app pages v1";
const PAGE1_CONTEXT: &str = "omnileaf.app page v1";
const PAGE1_EDGE_LENGTH: u64 = 8 * 1024;
const PAGE1_WHOLE_PAGE_LIMIT: u64 = 2 * PAGE1_EDGE_LENGTH;
const FILE1_CONTEXT: &str = "omnileaf.app file v1";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FingerprintKind {
    Pmf1,
    Dir1,
    Raw1,
}

/// An image entry's CRC-32 and uncompressed size as a ZIP central directory records them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ImageEntry {
    pub crc32: u32,
    pub size: u64,
}

/// An image's uncompressed size and the digest of the bytes sampled from it, ordered by size and then by the digest's bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PageSample {
    pub size: u64,
    pub sample_digest: [u8; 32],
}

impl PageSample {
    /// The bytes of a page of `size` bytes that its page1 sample digest takes: the whole page and an empty tail up to 16 KiB, else its first and last 8 KiB.
    #[must_use]
    pub fn page1_ranges(size: u64) -> [Range<u64>; 2] {
        if size <= PAGE1_WHOLE_PAGE_LIMIT {
            [0..size, size..size]
        } else {
            [0..PAGE1_EDGE_LENGTH, size - PAGE1_EDGE_LENGTH..size]
        }
    }

    /// BLAKE3 in key-derivation mode with context `omnileaf.app page v1` over the page's size as a little-endian `u64`, then the head and then the tail its `page1_ranges` name.
    pub fn page1(size: u64, head: &[u8], tail: &[u8]) -> Result<Self, FingerprintError> {
        let mut hasher = blake3::Hasher::new_derive_key(PAGE1_CONTEXT);
        hasher.update(&size.to_le_bytes());
        for (index, (sample, range)) in [head, tail]
            .into_iter()
            .zip(Self::page1_ranges(size))
            .enumerate()
        {
            check_sample(index, sample, &range)?;
            hasher.update(sample);
        }
        Ok(Self {
            size,
            sample_digest: *hasher.finalize().as_bytes(),
        })
    }
}

/// A digest of a book's page bytes that tells apart two books whose version-1 fingerprints are equal, and is never a book's fingerprint itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct PagesDigest([u8; 32]);

impl PagesDigest {
    /// BLAKE3 in key-derivation mode with context `omnileaf.app pages v1` over the sample count as a little-endian `u32`, then each sample in ascending order as its size in a little-endian `u64` followed by its 32 digest bytes.
    pub fn pgs1(samples: impl IntoIterator<Item = PageSample>) -> Result<Self, FingerprintError> {
        let mut samples: Vec<PageSample> = samples.into_iter().collect();
        if samples.is_empty() {
            return Err(FingerprintError::NoImages);
        }
        let count = entry_count(samples.len())?;
        samples.sort_unstable();
        let mut hasher = blake3::Hasher::new_derive_key(PGS1_CONTEXT);
        hasher.update(&count.to_le_bytes());
        for sample in &samples {
            hasher.update(&sample.size.to_le_bytes());
            hasher.update(&sample.sample_digest);
        }
        Ok(Self(*hasher.finalize().as_bytes()))
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl From<[u8; 32]> for PagesDigest {
    /// Restores a stored pages digest, whose bytes must have come from the pgs1 rule.
    fn from(digest: [u8; 32]) -> Self {
        Self(digest)
    }
}

/// A digest of every byte of a file that tells apart two books whose raw1 fingerprints are equal, and is never a book's fingerprint itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct FileDigest([u8; 32]);

impl FileDigest {
    /// Starts the file1 digest of a file of `size` bytes: BLAKE3 in key-derivation mode with context `omnileaf.app file v1` over the size as a little-endian `u64` and then every byte of the file in order.
    #[must_use]
    pub fn file1(size: u64) -> FileDigester {
        let mut hasher = blake3::Hasher::new_derive_key(FILE1_CONTEXT);
        hasher.update(&size.to_le_bytes());
        FileDigester {
            hasher,
            size,
            read: 0,
        }
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl From<[u8; 32]> for FileDigest {
    /// Restores a stored file digest, whose bytes must have come from the file1 rule.
    fn from(digest: [u8; 32]) -> Self {
        Self(digest)
    }
}

/// The evidence that tells apart books sharing a version-1 fingerprint: the pages digest for a pmf1 or dir1 book and the file digest for a raw1 book.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ContentDigest {
    Pages(PagesDigest),
    File(FileDigest),
}

impl ContentDigest {
    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; 32] {
        match self {
            Self::Pages(digest) => digest.as_bytes(),
            Self::File(digest) => digest.as_bytes(),
        }
    }
}

impl From<PagesDigest> for ContentDigest {
    fn from(digest: PagesDigest) -> Self {
        Self::Pages(digest)
    }
}

impl From<FileDigest> for ContentDigest {
    fn from(digest: FileDigest) -> Self {
        Self::File(digest)
    }
}

/// A file1 digest being fed the file's bytes in order, in pieces of any length.
#[derive(Clone, Debug)]
pub struct FileDigester {
    hasher: blake3::Hasher,
    size: u64,
    read: u64,
}

impl FileDigester {
    pub fn update(&mut self, bytes: &[u8]) -> &mut Self {
        self.hasher.update(bytes);
        let length = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        self.read = self.read.saturating_add(length);
        self
    }

    pub fn finish(&self) -> Result<FileDigest, FingerprintError> {
        if self.read != self.size {
            return Err(FingerprintError::FileLength {
                expected: self.size,
                actual: self.read,
            });
        }
        Ok(FileDigest(*self.hasher.finalize().as_bytes()))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FolderImage {
    pub name: String,
    pub size: u64,
}

#[derive(Clone, Debug)]
pub struct FolderManifest {
    entries: Vec<(String, u64)>,
    first: FolderImage,
    last: FolderImage,
}

impl FolderManifest {
    pub fn new(images: impl IntoIterator<Item = FolderImage>) -> Result<Self, FingerprintError> {
        let mut keyed: Vec<(String, FolderImage)> = images
            .into_iter()
            .map(|image| (norm(&image.name), image))
            .collect();
        keyed.sort_unstable_by(|(left_key, left), (right_key, right)| {
            (left_key, left.size, &left.name).cmp(&(right_key, right.size, &right.name))
        });
        let (Some((_, first)), Some((_, last))) = (keyed.first(), keyed.last()) else {
            return Err(FingerprintError::NoImages);
        };
        let (first, last) = (first.clone(), last.clone());
        let entries = keyed
            .into_iter()
            .map(|(key, image)| (key, image.size))
            .collect();
        Ok(Self {
            entries,
            first,
            last,
        })
    }

    #[must_use]
    pub const fn first(&self) -> &FolderImage {
        &self.first
    }

    #[must_use]
    pub const fn last(&self) -> &FolderImage {
        &self.last
    }

    #[must_use]
    pub fn head_range(&self) -> Range<u64> {
        0..DIR1_EDGE_LENGTH.min(self.first.size)
    }

    #[must_use]
    pub fn tail_range(&self) -> Range<u64> {
        let size = self.last.size;
        size - DIR1_EDGE_LENGTH.min(size)..size
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Fingerprint {
    kind: FingerprintKind,
    digest: [u8; 32],
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum FingerprintError {
    #[error("a book without images has no fingerprint of its images")]
    NoImages,
    #[error("{count} image entries do not fit the 32-bit entry count")]
    TooManyImages { count: usize },
    #[error("an image name of {length} bytes does not fit its 32-bit length prefix")]
    NameTooLong { length: usize },
    #[error("the file gave {actual} bytes where its size says {expected}")]
    FileLength { expected: u64, actual: u64 },
    #[error("sample {index} holds {actual} bytes where its range holds {expected}")]
    SampleLength {
        index: usize,
        expected: u64,
        actual: usize,
    },
}

impl Fingerprint {
    #[must_use]
    pub const fn kind(&self) -> FingerprintKind {
        self.kind
    }

    #[must_use]
    pub const fn as_bytes(&self) -> &[u8; 32] {
        &self.digest
    }

    pub fn pmf1(entries: impl IntoIterator<Item = ImageEntry>) -> Result<Self, FingerprintError> {
        let mut entries: Vec<ImageEntry> = entries.into_iter().collect();
        if entries.is_empty() {
            return Err(FingerprintError::NoImages);
        }
        let count = entry_count(entries.len())?;
        entries.sort_unstable();
        let mut hasher = blake3::Hasher::new_derive_key(PMF1_CONTEXT);
        hasher.update(&count.to_le_bytes());
        for entry in &entries {
            hasher.update(&entry.crc32.to_le_bytes());
            hasher.update(&entry.size.to_le_bytes());
        }
        Ok(Self::finish(FingerprintKind::Pmf1, &hasher))
    }

    pub fn dir1(
        manifest: &FolderManifest,
        head: &[u8],
        tail: &[u8],
    ) -> Result<Self, FingerprintError> {
        let mut hasher = blake3::Hasher::new_derive_key(DIR1_CONTEXT);
        hasher.update(&entry_count(manifest.entries.len())?.to_le_bytes());
        for (name, size) in &manifest.entries {
            let length = u32::try_from(name.len())
                .map_err(|_| FingerprintError::NameTooLong { length: name.len() })?;
            hasher.update(&length.to_le_bytes());
            hasher.update(name.as_bytes());
            hasher.update(&size.to_le_bytes());
        }
        let ranges = [manifest.head_range(), manifest.tail_range()];
        for (index, (sample, range)) in [head, tail].into_iter().zip(ranges).enumerate() {
            check_sample(index, sample, &range)?;
            hasher.update(sample);
        }
        Ok(Self::finish(FingerprintKind::Dir1, &hasher))
    }

    #[must_use]
    pub fn raw1_ranges(size: u64) -> [Range<u64>; RAW1_SAMPLE_COUNT] {
        let edge = RAW1_EDGE_LENGTH.min(size);
        array::from_fn(|position| match position {
            0 => 0..edge,
            1 => size - edge..size,
            slice => {
                let start = ninth_of(size, slice as u64 - 1);
                start..start.saturating_add(RAW1_SLICE_LENGTH).min(size)
            }
        })
    }

    pub fn raw1(size: u64, samples: &[&[u8]; RAW1_SAMPLE_COUNT]) -> Result<Self, FingerprintError> {
        let mut hasher = blake3::Hasher::new_derive_key(RAW1_CONTEXT);
        hasher.update(&size.to_le_bytes());
        for (index, (sample, range)) in samples.iter().zip(Self::raw1_ranges(size)).enumerate() {
            check_sample(index, sample, &range)?;
            hasher.update(sample);
        }
        Ok(Self::finish(FingerprintKind::Raw1, &hasher))
    }

    fn finish(kind: FingerprintKind, hasher: &blake3::Hasher) -> Self {
        Self {
            kind,
            digest: *hasher.finalize().as_bytes(),
        }
    }
}

fn entry_count(count: usize) -> Result<u32, FingerprintError> {
    u32::try_from(count).map_err(|_| FingerprintError::TooManyImages { count })
}

fn check_sample(index: usize, sample: &[u8], range: &Range<u64>) -> Result<(), FingerprintError> {
    let expected = range.end - range.start;
    if u64::try_from(sample.len()) == Ok(expected) {
        return Ok(());
    }
    Err(FingerprintError::SampleLength {
        index,
        expected,
        actual: sample.len(),
    })
}

const fn ninth_of(size: u64, ninths: u64) -> u64 {
    size / RAW1_SLICE_SPACING * ninths + size % RAW1_SLICE_SPACING * ninths / RAW1_SLICE_SPACING
}
