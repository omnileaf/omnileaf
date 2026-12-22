use std::{
    fmt,
    io::{self, Read, Write},
};

use argon2::{Algorithm, Argon2, Block, Params, Version};
use ring::{
    aead::{self, Aad, CHACHA20_POLY1305, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    hkdf,
    rand::{SecureRandom, SystemRandom},
};
use unicode_normalization::UnicodeNormalization;
use zeroize::{Zeroize, Zeroizing};

use super::{
    limits::{
        CHUNK_BYTES, KEY_LANES, KEY_MEMORY_KIB, KEY_PASSES, MOST_CHUNKS, MOST_PASSWORD_BYTES,
        WRITTEN_KEY_LANES, WRITTEN_KEY_MEMORY_KIB, WRITTEN_KEY_PASSES,
    },
    wire::{ReadFailure, read_exactly},
};
use crate::Error;

pub(super) const PASSWORD: u8 = 1;
const ARGON2ID: u8 = 1;
const KEY_BYTES: usize = 32;
const SALT_BYTES: usize = 16;
const NONCE_PREFIX_BYTES: usize = 7;
const TAG_BYTES: usize = aead::MAX_TAG_LEN;
const SEALED_CHUNK_BYTES: usize = CHUNK_BYTES + TAG_BYTES;
/// The clear bytes after the format's three, which the key check covers up to the check itself.
pub(super) const SEALED_HEADER_BYTES: usize =
    1 + 3 * 4 + SALT_BYTES + NONCE_PREFIX_BYTES + TAG_BYTES;
const KEY_CHECK_INFO: &[u8] = b"omnileaf-backup key check";
const CHUNKS_INFO: &[u8] = b"omnileaf-backup chunks";

/// A password a person typed to seal or open a backup, wiped from memory when dropped and never printed.
pub struct BackupPassword(Zeroizing<String>);

impl BackupPassword {
    /// Takes a typed password in Unicode's composed form, so the same password typed on another device opens the file; the caller wipes any copy of its own.
    ///
    /// # Errors
    ///
    /// Refuses a password that is empty or longer than 1,024 bytes once composed.
    pub fn new(typed: String) -> Result<Self, Error> {
        let typed = Zeroizing::new(typed);
        let mut composed = Zeroizing::new(String::with_capacity(MOST_PASSWORD_BYTES + 4));
        for character in typed.nfc() {
            if composed.len() + character.len_utf8() > MOST_PASSWORD_BYTES {
                return Err(Error::BackupPasswordTooLong);
            }
            composed.push(character);
        }
        if composed.is_empty() {
            return Err(Error::BackupPasswordEmpty);
        }
        Ok(Self(composed))
    }

    /// # Errors
    ///
    /// Also refuses white-space-only passwords when creating a new copy.
    pub fn for_save(typed: String) -> Result<Self, Error> {
        let password = Self::new(typed)?;
        if password.0.chars().all(char::is_whitespace) {
            return Err(Error::BackupPasswordEmpty);
        }
        Ok(password)
    }

    fn as_bytes(&self) -> &[u8] {
        self.0.as_bytes()
    }
}

impl fmt::Debug for BackupPassword {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("BackupPassword(..)")
    }
}

/// Where a sealing writer takes its salt and nonce prefix from: the system's source in every build, and a fixed one only in tests.
pub(super) trait Randomness {
    fn fill(&self, bytes: &mut [u8]) -> Result<(), Error>;
}

pub(super) struct SystemRandomness(SystemRandom);

impl SystemRandomness {
    pub(super) fn new() -> Self {
        Self(SystemRandom::new())
    }
}

impl Randomness for SystemRandomness {
    fn fill(&self, bytes: &mut [u8]) -> Result<(), Error> {
        self.0
            .fill(bytes)
            .map_err(|_| Error::BackupWrite(io::Error::other("the system's random source failed")))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::store::portable_backup) struct KeyDerivation {
    pub(in crate::store::portable_backup) memory_kib: u32,
    pub(in crate::store::portable_backup) passes: u32,
    pub(in crate::store::portable_backup) lanes: u32,
}

impl KeyDerivation {
    pub(in crate::store::portable_backup) const WRITTEN: Self = Self {
        memory_kib: WRITTEN_KEY_MEMORY_KIB,
        passes: WRITTEN_KEY_PASSES,
        lanes: WRITTEN_KEY_LANES,
    };

    fn is_within_bounds(self) -> bool {
        KEY_MEMORY_KIB.contains(&self.memory_kib)
            && KEY_PASSES.contains(&self.passes)
            && KEY_LANES.contains(&self.lanes)
    }

    fn params(self) -> Result<Params, ReadFailure> {
        if !self.is_within_bounds() {
            return Err(ReadFailure::Damaged);
        }
        Params::new(self.memory_kib, self.passes, self.lanes, Some(KEY_BYTES))
            .map_err(|_| ReadFailure::Damaged)
    }
}

/// What a sealed file holds in the clear after its format, flags and codec bytes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(in crate::store::portable_backup) struct SealedHeader {
    pub(in crate::store::portable_backup) derivation: KeyDerivation,
    pub(in crate::store::portable_backup) salt: [u8; SALT_BYTES],
    pub(in crate::store::portable_backup) nonce_prefix: [u8; NONCE_PREFIX_BYTES],
    pub(in crate::store::portable_backup) key_check: [u8; TAG_BYTES],
}

impl SealedHeader {
    /// Reads the clear header, refusing as damaged a key derivation this format does not name or one outside its bounds before any of it runs.
    pub(super) fn read(source: &mut impl Read) -> Result<Self, ReadFailure> {
        let mut bytes = [0; SEALED_HEADER_BYTES];
        read_exactly(source, &mut bytes)?;
        let (&[kdf], rest) = bytes.split_first_chunk::<1>().ok_or(ReadFailure::Damaged)?;
        let (memory, rest) = rest.split_first_chunk::<4>().ok_or(ReadFailure::Damaged)?;
        let (passes, rest) = rest.split_first_chunk::<4>().ok_or(ReadFailure::Damaged)?;
        let (lanes, rest) = rest.split_first_chunk::<4>().ok_or(ReadFailure::Damaged)?;
        let (salt, rest) = rest
            .split_first_chunk::<SALT_BYTES>()
            .ok_or(ReadFailure::Damaged)?;
        let (nonce_prefix, key_check) = rest
            .split_first_chunk::<NONCE_PREFIX_BYTES>()
            .ok_or(ReadFailure::Damaged)?;
        let derivation = KeyDerivation {
            memory_kib: u32::from_le_bytes(*memory),
            passes: u32::from_le_bytes(*passes),
            lanes: u32::from_le_bytes(*lanes),
        };
        if kdf != ARGON2ID || !derivation.is_within_bounds() {
            return Err(ReadFailure::Damaged);
        }
        Ok(Self {
            derivation,
            salt: *salt,
            nonce_prefix: *nonce_prefix,
            key_check: key_check.try_into().map_err(|_| ReadFailure::Damaged)?,
        })
    }

    pub(super) fn bytes(&self) -> Vec<u8> {
        let mut bytes = self.checked_bytes();
        bytes.extend_from_slice(&self.key_check);
        bytes
    }

    /// The clear header up to the key check, which the check covers after the 19 bytes before it.
    fn checked_bytes(&self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(SEALED_HEADER_BYTES);
        bytes.push(ARGON2ID);
        bytes.extend_from_slice(&self.derivation.memory_kib.to_le_bytes());
        bytes.extend_from_slice(&self.derivation.passes.to_le_bytes());
        bytes.extend_from_slice(&self.derivation.lanes.to_le_bytes());
        bytes.extend_from_slice(&self.salt);
        bytes.extend_from_slice(&self.nonce_prefix);
        bytes
    }
}

/// Takes Argon2id's working memory without aborting when the device cannot give it, which a file within the bounds may still ask of a small phone.
fn working_memory(blocks: usize) -> Result<Zeroizing<Vec<Block>>, Error> {
    let mut memory = Vec::new();
    memory
        .try_reserve_exact(blocks)
        .map_err(|_| Error::BackupNeedsMoreMemory)?;
    memory.resize(blocks, Block::default());
    Ok(Zeroizing::new(memory))
}

/// The two keys one password and one salt give: one for the header's key check and one for the chunks.
#[cfg_attr(test, derive(Clone))]
pub(in crate::store::portable_backup) struct Keys {
    check: LessSafeKey,
    chunks: LessSafeKey,
}

impl Keys {
    /// Runs Argon2id over the password, wiping its 32-byte output and every block of its working memory before returning.
    pub(super) fn derive(
        password: &BackupPassword,
        derivation: KeyDerivation,
        salt: &[u8; SALT_BYTES],
    ) -> Result<Self, Error> {
        if password.as_bytes().len() > MOST_PASSWORD_BYTES {
            return Err(Error::BackupPasswordTooLong);
        }
        let params = derivation.params().map_err(|_| Error::BackupDamaged)?;
        let mut blocks = working_memory(params.block_count())?;
        let mut key = Zeroizing::new([0; KEY_BYTES]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into_with_memory(password.as_bytes(), salt, &mut *key, &mut *blocks)
            .map_err(|_| Error::BackupDamaged)?;
        drop(blocks);
        let secret = hkdf::Salt::new(hkdf::HKDF_SHA256, &[]).extract(&*key);
        key.zeroize();
        let expand = |info: &[u8]| {
            secret
                .expand(&[info], &CHACHA20_POLY1305)
                .map(|okm| LessSafeKey::new(UnboundKey::from(okm)))
                .map_err(|_| Error::BackupDamaged)
        };
        Ok(Self {
            check: expand(KEY_CHECK_INFO)?,
            chunks: expand(CHUNKS_INFO)?,
        })
    }

    /// The Poly1305 tag that sealing nothing with the key check's key gives over the clear header, so a wrong password fails here and never reads as damage.
    fn key_check(&self, preamble: &[u8], header: &SealedHeader) -> Result<[u8; TAG_BYTES], Error> {
        let covered = [preamble, &header.checked_bytes()].concat();
        let tag = self
            .check
            .seal_in_place_separate_tag(
                Nonce::assume_unique_for_key([0; NONCE_LEN]),
                Aad::from(covered),
                &mut [],
            )
            .map_err(|_| Error::PortableBackupUnwritable)?;
        tag.as_ref()
            .try_into()
            .map_err(|_| Error::PortableBackupUnwritable)
    }

    pub(super) fn opens(&self, preamble: &[u8], header: &SealedHeader) -> bool {
        let covered = [preamble, &header.checked_bytes()].concat();
        let mut tag = header.key_check;
        self.check
            .open_in_place(
                Nonce::assume_unique_for_key([0; NONCE_LEN]),
                Aad::from(covered),
                &mut tag,
            )
            .is_ok()
    }
}

/// Makes a new file's clear header and keys from a fresh salt and nonce prefix.
pub(super) fn seal_header(
    preamble: &[u8],
    password: &BackupPassword,
    derivation: KeyDerivation,
    random: &impl Randomness,
) -> Result<(SealedHeader, Keys), Error> {
    let mut header = SealedHeader {
        derivation,
        salt: [0; SALT_BYTES],
        nonce_prefix: [0; NONCE_PREFIX_BYTES],
        key_check: [0; TAG_BYTES],
    };
    random.fill(&mut header.salt)?;
    random.fill(&mut header.nonce_prefix)?;
    let keys = Keys::derive(password, derivation, &header.salt).map_err(as_saving)?;
    header.key_check = keys.key_check(preamble, &header)?;
    Ok((header, keys))
}

/// Words a key derivation's failure as a save's, so a device short of memory is told apart from one that cannot open a file.
fn as_saving(error: Error) -> Error {
    match error {
        Error::BackupDamaged => Error::PortableBackupUnwritable,
        Error::BackupNeedsMoreMemory => Error::PortableBackupNeedsMoreMemory,
        other => other,
    }
}

fn chunk_nonce(prefix: [u8; NONCE_PREFIX_BYTES], counter: u32, is_last: bool) -> Nonce {
    let mut nonce = [0; NONCE_LEN];
    let (start, rest) = nonce.split_at_mut(NONCE_PREFIX_BYTES);
    start.copy_from_slice(&prefix);
    let (count, last) = rest.split_at_mut(4);
    count.copy_from_slice(&counter.to_be_bytes());
    if let Some(flag) = last.first_mut() {
        *flag = u8::from(is_last);
    }
    Nonce::assume_unique_for_key(nonce)
}

/// Seals what is written to it in 64 KiB chunks, holding back each full chunk until more follows so the last one carries the last-chunk flag.
pub(super) struct Sealer<W: Write> {
    out: W,
    key: LessSafeKey,
    prefix: [u8; NONCE_PREFIX_BYTES],
    counter: u32,
    chunk: Zeroizing<Vec<u8>>,
    /// Set before each chunk's first fallible step and cleared only once it is written, so a failure refuses every later write and no nonce seals twice.
    has_failed: bool,
    #[cfg(test)]
    nonces: Vec<[u8; NONCE_LEN]>,
}

impl<W: Write> Sealer<W> {
    pub(super) fn new(out: W, header: &SealedHeader, keys: Keys) -> Self {
        Self {
            out,
            key: keys.chunks,
            prefix: header.nonce_prefix,
            counter: 0,
            chunk: Zeroizing::new(Vec::with_capacity(SEALED_CHUNK_BYTES)),
            has_failed: false,
            #[cfg(test)]
            nonces: Vec::new(),
        }
    }

    /// Spends the chunk's nonce and takes its bytes out before anything can fail, so a chunk is encrypted once and its ciphertext never sealed again.
    fn seal(&mut self, is_last: bool) -> io::Result<()> {
        if self.has_failed {
            return Err(failed_before());
        }
        self.has_failed = true;
        if self.counter >= MOST_CHUNKS {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        let nonce = chunk_nonce(self.prefix, self.counter, is_last);
        self.counter += 1;
        #[cfg(test)]
        self.nonces.push(*nonce.as_ref());
        let mut sealing = std::mem::replace(&mut self.chunk, Zeroizing::new(Vec::new()));
        let tag = self
            .key
            .seal_in_place_separate_tag(nonce, Aad::empty(), &mut sealing)
            .map_err(|_| io::Error::other("sealing a chunk failed"))?;
        self.out.write_all(&sealing)?;
        self.out.write_all(tag.as_ref())?;
        sealing.clear();
        self.chunk = sealing;
        self.has_failed = false;
        Ok(())
    }

    /// Seals the last chunk, which is never empty since a zstd frame never is.
    pub(super) fn finish(mut self) -> io::Result<W> {
        self.seal_last()?;
        Ok(self.out)
    }

    fn seal_last(&mut self) -> io::Result<()> {
        if self.chunk.is_empty() {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        self.seal(true)?;
        self.has_failed = true;
        self.out.flush()
    }
}

impl<W: Write> Write for Sealer<W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if self.has_failed {
            return Err(failed_before());
        }
        if bytes.is_empty() {
            return Ok(0);
        }
        if self.chunk.len() == CHUNK_BYTES {
            self.seal(false)?;
        }
        let taken = bytes.len().min(CHUNK_BYTES - self.chunk.len());
        self.chunk
            .extend_from_slice(bytes.get(..taken).unwrap_or_default());
        Ok(taken)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.out.flush()
    }
}

/// Opens a sealed stream chunk by chunk, handing on nothing of a chunk until its tag checks and ending only after a chunk sealed as the last.
pub(super) struct Opener<R: Read> {
    source: R,
    key: LessSafeKey,
    prefix: [u8; NONCE_PREFIX_BYTES],
    counter: u32,
    sealed: Zeroizing<Vec<u8>>,
    ahead: Option<u8>,
    at: usize,
    opened: usize,
    is_finished: bool,
    has_failed: bool,
}

impl<R: Read> Opener<R> {
    pub(super) fn new(source: R, header: &SealedHeader, keys: Keys) -> Self {
        Self {
            source,
            key: keys.chunks,
            prefix: header.nonce_prefix,
            counter: 0,
            sealed: Zeroizing::new(Vec::with_capacity(SEALED_CHUNK_BYTES)),
            ahead: None,
            at: 0,
            opened: 0,
            is_finished: false,
            has_failed: false,
        }
    }

    /// Opens the next chunk, refusing every read after a failure so no chunk is ever opened from a stream left part-read.
    fn open_next(&mut self) -> io::Result<()> {
        if self.has_failed {
            return Err(failed_before());
        }
        self.has_failed = true;
        self.sealed.clear();
        self.sealed.extend(self.ahead.take());
        let carried = self.sealed.len();
        self.sealed.resize(SEALED_CHUNK_BYTES, 0);
        let filled = self.fill_from(carried)?;
        self.sealed.truncate(filled);
        let is_last = if filled == SEALED_CHUNK_BYTES {
            let mut next = [0; 1];
            if read_some(&mut self.source, &mut next)? == 0 {
                true
            } else {
                self.ahead = Some(next[0]);
                false
            }
        } else {
            true
        };
        if filled <= TAG_BYTES || self.counter >= MOST_CHUNKS {
            return Err(damaged());
        }
        let opened = self
            .key
            .open_in_place(
                chunk_nonce(self.prefix, self.counter, is_last),
                Aad::empty(),
                &mut self.sealed,
            )
            .map_err(|_| damaged())?
            .len();
        self.counter += 1;
        self.at = 0;
        self.opened = opened;
        self.is_finished = is_last;
        self.has_failed = false;
        Ok(())
    }

    fn fill_from(&mut self, mut filled: usize) -> io::Result<usize> {
        while filled < SEALED_CHUNK_BYTES {
            let read = read_some(
                &mut self.source,
                self.sealed.get_mut(filled..).unwrap_or_default(),
            )?;
            if read == 0 {
                break;
            }
            filled += read;
        }
        Ok(filled)
    }
}

impl<R: Read> Read for Opener<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        while self.at == self.opened {
            if self.is_finished {
                return Ok(0);
            }
            self.open_next()?;
        }
        let available = self.sealed.get(self.at..self.opened).unwrap_or_default();
        let given = available.len().min(buffer.len());
        buffer
            .get_mut(..given)
            .unwrap_or_default()
            .copy_from_slice(available.get(..given).unwrap_or_default());
        self.at += given;
        Ok(given)
    }
}

fn read_some(source: &mut impl Read, buffer: &mut [u8]) -> io::Result<usize> {
    loop {
        match source.read(buffer) {
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            read => return read,
        }
    }
}

fn failed_before() -> io::Error {
    io::Error::other("an earlier part of the sealed stream failed")
}

fn damaged() -> io::Error {
    io::ErrorKind::InvalidData.into()
}

/// Fills every request with the next bytes of a counting sequence, so a test can make the same sealed file twice; it exists in test builds only.
#[cfg(test)]
pub(super) struct FixedRandomness(std::cell::Cell<u8>);

#[cfg(test)]
impl FixedRandomness {
    pub(super) const fn starting_at(first: u8) -> Self {
        Self(std::cell::Cell::new(first))
    }
}

#[cfg(test)]
impl Randomness for FixedRandomness {
    fn fill(&self, bytes: &mut [u8]) -> Result<(), Error> {
        for byte in bytes {
            *byte = self.0.get();
            self.0.set(self.0.get().wrapping_add(1));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::io::{self, Read, Write};

    use argon2::{AssociatedData, ParamsBuilder};
    use ring::{
        aead::{Aad, CHACHA20_POLY1305, LessSafeKey, Nonce, UnboundKey},
        hkdf,
    };

    use super::*;

    fn hex(text: &str) -> Vec<u8> {
        let digits: Vec<u8> = text
            .bytes()
            .filter(u8::is_ascii_hexdigit)
            .map(|digit| u8::from_str_radix(std::str::from_utf8(&[digit]).unwrap(), 16).unwrap())
            .collect();
        digits
            .chunks(2)
            .map(|pair| pair[0] << 4 | pair[1])
            .collect()
    }

    #[test]
    fn argon2id_gives_the_tag_rfc_9106_gives() {
        let params = ParamsBuilder::new()
            .m_cost(32)
            .t_cost(3)
            .p_cost(4)
            .data(AssociatedData::new(&[0x04; 12]).unwrap())
            .build()
            .unwrap();
        let argon =
            Argon2::new_with_secret(&[0x03; 8], Algorithm::Argon2id, Version::V0x13, params)
                .unwrap();
        let mut tag = [0; 32];

        argon
            .hash_password_into_with_memory(
                &[0x01; 32],
                &[0x02; 16],
                &mut tag,
                vec![Block::default(); 32],
            )
            .unwrap();

        assert_eq!(
            tag.to_vec(),
            hex(
                "0d 64 0d f5 8d 78 76 6c 08 c0 37 a3 4a 8b 53 c9 d0 1e f0 45 2d 75 b6 5e b5 25 20 e9 6b 01 e6 59"
            )
        );
    }

    #[test]
    fn chacha20_poly1305_seals_as_rfc_8439_gives() {
        let key: Vec<u8> = (0x80..=0x9F).collect();
        let key = LessSafeKey::new(UnboundKey::new(&CHACHA20_POLY1305, &key).unwrap());
        let nonce: [u8; NONCE_LEN] = hex("07 00 00 00 40 41 42 43 44 45 46 47")
            .try_into()
            .unwrap();
        let mut text = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.".to_vec();

        let tag = key
            .seal_in_place_separate_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(hex("50 51 52 53 c0 c1 c2 c3 c4 c5 c6 c7")),
                &mut text,
            )
            .unwrap();

        assert_eq!(
            text,
            hex(
                "d3 1a 8d 34 64 8e 60 db 7b 86 af bc 53 ef 7e c2 a4 ad ed 51 29 6e 08 fe a9 e2 b5 a7 36 ee 62 d6
                 3d be a4 5e 8c a9 67 12 82 fa fb 69 da 92 72 8b 1a 71 de 0a 9e 06 0b 29 05 d6 a5 b6 7e cd 3b 36
                 92 dd bd 7f 2d 77 8b 8c 98 03 ae e3 28 09 1b 58 fa b3 24 e4 fa d6 75 94 55 85 80 8b 48 31 d7 bc
                 3f f4 de f0 8e 4b 7a 9d e5 76 d2 65 86 ce c6 4b 61 16"
            )
        );
        assert_eq!(
            tag.as_ref(),
            hex("1a e1 0b 59 4f 09 e2 6a 7e 90 2e cb d0 60 06 91")
        );
    }

    /// An output length for the HKDF test vector, which ring takes as a key type.
    struct Length(usize);

    impl hkdf::KeyType for Length {
        fn len(&self) -> usize {
            self.0
        }
    }

    #[test]
    fn hkdf_sha256_expands_as_rfc_5869_gives() {
        let mut okm = [0; 42];

        hkdf::Salt::new(hkdf::HKDF_SHA256, &hex("000102030405060708090a0b0c"))
            .extract(&[0x0B; 22])
            .expand(&[&hex("f0f1f2f3f4f5f6f7f8f9")], Length(42))
            .unwrap()
            .fill(&mut okm)
            .unwrap();

        assert_eq!(
            okm.to_vec(),
            hex(
                "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
            )
        );
    }

    #[test]
    fn a_password_is_composed_never_empty_and_never_printed() {
        let composed = BackupPassword::new("caf\u{e9}".into()).unwrap();
        let decomposed = BackupPassword::new("cafe\u{301}".into()).unwrap();

        assert_eq!(composed.as_bytes(), decomposed.as_bytes());
        assert!(matches!(
            BackupPassword::new(String::new()),
            Err(Error::BackupPasswordEmpty)
        ));
        for empty in ["", "   ", "\u{a0}\t\u{3000}"] {
            assert!(matches!(
                BackupPassword::for_save(empty.into()),
                Err(Error::BackupPasswordEmpty)
            ));
        }
        assert!(BackupPassword::for_save(" a ".into()).is_ok());
        assert_eq!(format!("{composed:?}"), "BackupPassword(..)");
    }

    #[test]
    fn a_password_holds_at_most_1024_bytes_once_composed() {
        let new =
            |typed: String| BackupPassword::new(typed).map(|password| password.as_bytes().len());

        assert_eq!(new("a".repeat(1_024)).unwrap(), 1_024);
        assert_eq!(new("\u{1D11E}".repeat(256)).unwrap(), 1_024);
        assert_eq!(new("e\u{301}".repeat(512)).unwrap(), 1_024);
        for too_long in [
            "a".repeat(1_025),
            "\u{1D11E}".repeat(257),
            "e\u{301}".repeat(513),
        ] {
            assert!(matches!(new(too_long), Err(Error::BackupPasswordTooLong)));
        }
    }

    const CHEAP: KeyDerivation = KeyDerivation {
        memory_kib: 8_192,
        passes: 1,
        lanes: 1,
    };

    fn header() -> SealedHeader {
        SealedHeader {
            derivation: CHEAP,
            salt: [7; SALT_BYTES],
            nonce_prefix: [9; NONCE_PREFIX_BYTES],
            key_check: [0; TAG_BYTES],
        }
    }

    fn keys() -> Keys {
        let password = BackupPassword::new("sample password".into()).unwrap();
        Keys::derive(&password, CHEAP, &header().salt).unwrap()
    }

    fn sealed(plain: &[u8]) -> Vec<u8> {
        let mut sealer = Sealer::new(Vec::new(), &header(), keys());
        for piece in plain.chunks(10_000) {
            sealer.write_all(piece).unwrap();
        }
        sealer.finish().unwrap()
    }

    fn opened(sealed: &[u8]) -> io::Result<Vec<u8>> {
        let mut plain = Vec::new();
        Opener::new(sealed, &header(), keys()).read_to_end(&mut plain)?;
        Ok(plain)
    }

    fn plain(length: usize) -> Vec<u8> {
        (0..length)
            .map(|at| u8::try_from(at % 251).unwrap())
            .collect()
    }

    fn assert_damaged(read: io::Result<Vec<u8>>, case: &str) {
        match read {
            Ok(_) => panic!("{case}: opened"),
            Err(error) => assert_eq!(error.kind(), io::ErrorKind::InvalidData, "{case}"),
        }
    }

    #[test]
    fn opens_what_it_sealed_in_chunks_of_64_kib_whatever_the_length() {
        for length in [
            1,
            CHUNK_BYTES - 1,
            CHUNK_BYTES,
            CHUNK_BYTES + 1,
            3 * CHUNK_BYTES,
        ] {
            let plain = plain(length);

            let sealed = sealed(&plain);

            assert_eq!(
                sealed.len(),
                length + length.div_ceil(CHUNK_BYTES) * TAG_BYTES
            );
            assert_eq!(opened(&sealed).unwrap(), plain, "{length}");
        }
    }

    #[test]
    fn refuses_chunks_moved_dropped_cut_or_added() {
        let sealed = sealed(&plain(2 * CHUNK_BYTES + 100));
        let chunk = |index: usize| {
            &sealed
                [index * SEALED_CHUNK_BYTES..((index + 1) * SEALED_CHUNK_BYTES).min(sealed.len())]
        };
        let cases = [
            ("first two swapped", [chunk(1), chunk(0), chunk(2)].concat()),
            ("middle dropped", [chunk(0), chunk(2)].concat()),
            ("last dropped", [chunk(0), chunk(1)].concat()),
            ("first only", chunk(0).to_vec()),
            (
                "last repeated",
                [chunk(0), chunk(1), chunk(2), chunk(2)].concat(),
            ),
            ("a byte after the end", [&sealed[..], &[0]].concat()),
            ("cut inside the last", sealed[..sealed.len() - 1].to_vec()),
            ("cut inside the first", sealed[..100].to_vec()),
            ("only a tag's length", sealed[..TAG_BYTES].to_vec()),
            ("empty", Vec::new()),
        ];

        for (case, changed) in cases {
            assert_damaged(opened(&changed), case);
        }
    }

    #[test]
    fn refuses_an_empty_last_chunk_after_a_full_one() {
        let key = keys().chunks;
        let mut first = plain(CHUNK_BYTES);
        let tag = key
            .seal_in_place_separate_tag(chunk_nonce([9; 7], 0, false), Aad::empty(), &mut first)
            .unwrap();
        first.extend_from_slice(tag.as_ref());
        let mut last = Vec::new();
        let tag = key
            .seal_in_place_separate_tag(chunk_nonce([9; 7], 1, true), Aad::empty(), &mut last)
            .unwrap();
        last.extend_from_slice(tag.as_ref());

        assert_damaged(opened(&[first, last].concat()), "empty last chunk");
    }

    /// Seals full chunks on demand, the last one flagged, so a test can read thousands without holding them.
    struct ChunkStream {
        key: LessSafeKey,
        chunks: u32,
        next: u32,
        pending: Vec<u8>,
        at: usize,
    }

    impl Read for ChunkStream {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            if self.at == self.pending.len() {
                if self.next == self.chunks {
                    return Ok(0);
                }
                self.pending = plain(CHUNK_BYTES);
                let is_last = self.next + 1 == self.chunks;
                let tag = self
                    .key
                    .seal_in_place_separate_tag(
                        chunk_nonce([9; 7], self.next, is_last),
                        Aad::empty(),
                        &mut self.pending,
                    )
                    .unwrap();
                self.pending.extend_from_slice(tag.as_ref());
                self.next += 1;
                self.at = 0;
            }
            let given = buffer.len().min(self.pending.len() - self.at);
            buffer[..given].copy_from_slice(&self.pending[self.at..self.at + given]);
            self.at += given;
            Ok(given)
        }
    }

    fn opened_count(chunks: u32) -> io::Result<u64> {
        let stream = ChunkStream {
            key: keys().chunks,
            chunks,
            next: 0,
            pending: Vec::new(),
            at: 0,
        };
        io::copy(&mut Opener::new(stream, &header(), keys()), &mut io::sink())
    }

    #[test]
    fn opens_the_most_chunks_a_file_may_hold_and_refuses_one_more() {
        let most = MOST_CHUNKS;

        assert_eq!(
            opened_count(most).unwrap(),
            u64::from(most) * CHUNK_BYTES as u64
        );
        assert_eq!(
            opened_count(most + 1).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }

    #[test]
    fn seals_the_most_chunks_a_file_may_hold_and_refuses_one_byte_more() {
        let most = usize::try_from(MOST_CHUNKS).unwrap() * CHUNK_BYTES;
        let seal = |length: usize| {
            let mut sealer = Sealer::new(io::sink(), &header(), keys());
            let block = vec![0; CHUNK_BYTES];
            let mut left = length;
            while left > 0 {
                let piece = left.min(CHUNK_BYTES);
                sealer.write_all(&block[..piece])?;
                left -= piece;
            }
            sealer.finish().map(drop)
        };

        assert!(seal(most).is_ok());
        assert_eq!(
            seal(most + 1).unwrap_err().kind(),
            io::ErrorKind::FileTooLarge
        );
    }

    /// A sink that fails the write calls a test names, with the kind it names, and takes every other.
    struct FlakyWriter {
        written: Vec<u8>,
        calls: usize,
        failures: Vec<(usize, io::ErrorKind)>,
    }

    impl Write for FlakyWriter {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            let call = self.calls;
            self.calls += 1;
            if let Some((_, kind)) = self.failures.iter().find(|(at, _)| *at == call) {
                return Err((*kind).into());
            }
            self.written.extend_from_slice(bytes);
            Ok(bytes.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// Writes as a caller that retries every failed call a few times might, then seals the last chunk the same way.
    fn seal_retrying(sealer: &mut Sealer<FlakyWriter>, plain: &[u8]) {
        for piece in plain.chunks(7_000) {
            let mut left = piece;
            let mut tries = 0;
            while !left.is_empty() && tries < 4 {
                match sealer.write(left) {
                    Ok(taken) => left = &left[taken..],
                    Err(_) => tries += 1,
                }
            }
        }
        for _ in 0..4 {
            if sealer.seal_last().is_ok() {
                break;
            }
        }
    }

    fn holds_any_of(written: &[u8], plain: &[u8]) -> bool {
        plain
            .chunks(CHUNK_BYTES)
            .filter_map(|chunk| chunk.get(..24))
            .any(|needle| written.windows(needle.len()).any(|window| window == needle))
    }

    fn random_plain(length: usize, seed: u64) -> Vec<u8> {
        let mut state = seed | 1;
        (0..length)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                state.to_le_bytes()[0]
            })
            .collect()
    }

    #[test]
    fn a_failed_write_never_seals_a_chunk_twice_or_writes_plaintext() {
        let plain = random_plain(3 * CHUNK_BYTES + 500, 7);
        for kind in [io::ErrorKind::Interrupted, io::ErrorKind::Other] {
            for failing_call in 0..8 {
                let out = FlakyWriter {
                    written: Vec::new(),
                    calls: 0,
                    failures: vec![(failing_call, kind)],
                };
                let mut sealer = Sealer::new(out, &header(), keys());

                seal_retrying(&mut sealer, &plain);

                let mut nonces = sealer.nonces.clone();
                nonces.sort_unstable();
                nonces.dedup();
                assert_eq!(
                    nonces.len(),
                    sealer.nonces.len(),
                    "{kind:?} at {failing_call}"
                );
                assert!(
                    !holds_any_of(&sealer.out.written, &plain),
                    "{kind:?} at {failing_call}"
                );
            }
        }
    }

    proptest::proptest! {
        #![proptest_config(proptest::prelude::ProptestConfig::with_cases(48))]
        #[test]
        fn no_nonce_is_used_twice_whatever_writes_fail(
            length in 1..(3 * CHUNK_BYTES + 100),
            seed: u64,
            failures in proptest::collection::vec((0..40_usize, 0..3_u8), 0..6),
        ) {
            let plain = random_plain(length, seed);
            let kinds = [io::ErrorKind::Interrupted, io::ErrorKind::Other, io::ErrorKind::WouldBlock];
            let out = FlakyWriter {
                written: Vec::new(),
                calls: 0,
                failures: failures.iter().map(|(at, kind)| (*at, kinds[usize::from(*kind)])).collect(),
            };
            let mut sealer = Sealer::new(out, &header(), keys());

            seal_retrying(&mut sealer, &plain);

            let mut nonces = sealer.nonces.clone();
            nonces.sort_unstable();
            nonces.dedup();
            proptest::prop_assert_eq!(nonces.len(), sealer.nonces.len());
            proptest::prop_assert!(!holds_any_of(&sealer.out.written, &plain));
        }
    }

    #[test]
    fn working_memory_the_device_cannot_give_is_its_own_refusal_never_an_abort() {
        assert!(matches!(
            working_memory(usize::MAX / 2),
            Err(Error::BackupNeedsMoreMemory)
        ));
        assert_eq!(working_memory(16).unwrap().len(), 16);
    }

    #[test]
    fn saving_tells_a_lack_of_memory_apart_from_opening() {
        assert!(matches!(
            as_saving(Error::BackupNeedsMoreMemory),
            Error::PortableBackupNeedsMoreMemory
        ));
        assert!(matches!(
            as_saving(Error::BackupDamaged),
            Error::PortableBackupUnwritable
        ));
        assert!(matches!(
            as_saving(Error::BackupPasswordTooLong),
            Error::BackupPasswordTooLong
        ));
    }

    #[test]
    fn gives_each_chunk_its_own_nonce_from_the_prefix_the_counter_and_the_last_flag() {
        let nonce =
            |counter, is_last| *chunk_nonce([1, 2, 3, 4, 5, 6, 7], counter, is_last).as_ref();

        assert_eq!(nonce(0, false), [1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0]);
        assert_eq!(
            nonce(0x0102_0304, true),
            [1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4, 1]
        );
    }
}
