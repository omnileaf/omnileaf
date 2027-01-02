mod codes;
mod header;
mod kind;
pub(super) mod limits;
mod records;
pub(super) mod rules;
mod sealed;
mod wire;

use std::io::{self, BufReader, Read, Write};

use crate::Error;

pub use header::{BackupHeader, RecordCounts};
use kind::Kind;
use limits::{
    MOST_COVER_PICTURES_BYTES, MOST_DECOMPRESSED_BYTES, MOST_NAMES_IN_EDITS, MOST_WINDOW_LOG,
    WRITTEN_WINDOW_LOG,
};
pub use sealed::BackupPassword;
use sealed::{
    KeyDerivation, Keys, Opener, PASSWORD, Randomness, SealedHeader, Sealer, SystemRandomness,
};
use wire::{Body, ReadFailure, put_varint, read_exactly};

use super::{
    framing::MAGIC,
    model::{History, LibraryData, Preferences, Session},
};

pub(super) const FORMAT: u8 = 2;
pub(super) const FORMAT_WITH_NOTES: u8 = 3;
pub(super) const FORMAT_WITH_COVERS: u8 = 4;
pub(super) const LEVEL: u8 = 3;
const NO_FLAGS: u8 = 0;
const ZSTD: u8 = 1;
const LONGEST_LENGTH: usize = 4;
const ZSTD_FRAME_MAGIC: [u8; 4] = [0x28, 0xB5, 0x2F, 0xFD];
const FRAME_START_BYTES: usize = 6;
/// More than the longest header and end record take together.
const HEADER_AND_END_BYTES: u64 = 1024;

/// The 19 bytes before the compressed records or a sealed file's clear header, which the end record's hash covers too.
fn preamble(format: u8, flags: u8) -> Vec<u8> {
    [MAGIC, &[format, flags, ZSTD]].concat()
}

fn varint_bytes(value: u64) -> u64 {
    u64::from((u64::BITS - value.leading_zeros()).max(1).div_ceil(7))
}

pub(super) fn note_wire_bytes(page: u32, text_bytes: usize) -> u64 {
    let text = text_bytes as u64;
    let body = wire::ID_BYTES as u64 + varint_bytes(u64::from(page)) + varint_bytes(text) + text;
    1 + varint_bytes(body) + body
}

pub(super) fn cover_picture_wire_bytes(jpeg_bytes: u64) -> u64 {
    let body = (wire::ID_BYTES as u64).saturating_add(jpeg_bytes);
    body.saturating_add(1 + varint_bytes(body))
}

fn format_for(data: &LibraryData) -> u8 {
    if !data.covers.is_empty() {
        FORMAT_WITH_COVERS
    } else if data.notes.is_empty() {
        FORMAT
    } else {
        FORMAT_WITH_NOTES
    }
}

#[cfg(test)]
pub(super) fn write<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    out: W,
) -> Result<W, Error> {
    write_within(data, header, out, MOST_DECOMPRESSED_BYTES)
}

/// Writes as `write` does with another decompressed budget, refusing a library past it as its reader would before writing anything.
pub(super) fn write_within<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    mut out: W,
    budget: u64,
) -> Result<W, Error> {
    count(data, header, budget)?;
    let preamble = preamble(format_for(data), NO_FLAGS);
    out.write_all(&preamble).map_err(Error::BackupWrite)?;
    write_frame(data, header, &preamble, out, budget)
}

/// Writes a file sealed with a password within a decompressed budget, its salt and nonce prefix from the system's random source.
pub(super) fn write_sealed<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    password: &BackupPassword,
    out: W,
    budget: u64,
) -> Result<W, Error> {
    write_sealed_with(
        data,
        header,
        password,
        out,
        &Sealing {
            derivation: KeyDerivation::WRITTEN,
            random: &SystemRandomness::new(),
            budget,
        },
    )
}

/// How a sealed file is made, which only tests choose other than the format's written derivation and the system's random source.
struct Sealing<'a, R: Randomness> {
    derivation: KeyDerivation,
    random: &'a R,
    budget: u64,
}

fn write_sealed_with<W: Write, R: Randomness>(
    data: &LibraryData,
    header: &BackupHeader,
    password: &BackupPassword,
    mut out: W,
    sealing: &Sealing<'_, R>,
) -> Result<W, Error> {
    count(data, header, sealing.budget)?;
    let preamble = preamble(format_for(data), PASSWORD);
    let (clear_header, keys) =
        sealed::seal_header(&preamble, password, sealing.derivation, sealing.random)?;
    out.write_all(&preamble).map_err(Error::BackupWrite)?;
    out.write_all(&clear_header.bytes())
        .map_err(Error::BackupWrite)?;
    let sealer = Sealer::new(out, &clear_header, keys);
    write_frame(data, header, &preamble, sealer, sealing.budget)?
        .finish()
        .map_err(Error::BackupWrite)
}

fn count(data: &LibraryData, header: &BackupHeader, budget: u64) -> Result<u64, Error> {
    let mut counting = RecordWriter::<io::Sink>::new(None, budget);
    emit(data, header, &mut counting)?;
    let written = counting.ended_at()?;
    counting.end().map(|_| written)
}

/// Every decompressed byte a file of this data and header holds, the end record included.
pub(super) fn decompressed_bytes(data: &LibraryData, header: &BackupHeader) -> Result<u64, Error> {
    count(data, header, u64::MAX)
}

/// The bytes of a budget that a file of this data leaves for more records, whatever its header says.
pub(super) fn room_left(data: &LibraryData, budget: u64) -> Result<u64, Error> {
    let mut counting = RecordWriter::<io::Sink>::new(None, u64::MAX);
    emit_contents(data, &mut counting)?;
    Ok(budget
        .saturating_sub(counting.written)
        .saturating_sub(HEADER_AND_END_BYTES))
}

/// How many of the oldest sessions hold at least `bytes` of records, counted as the writer writes them.
pub(super) fn oldest_sessions_holding(sessions: &[Session], bytes: u64) -> usize {
    let mut previous_start = 0;
    let mut freed = 0_u64;
    let mut body = Vec::new();
    for (index, session) in sessions.iter().enumerate() {
        if freed >= bytes {
            return index;
        }
        body.clear();
        records::put_session(&mut body, session, previous_start);
        let mut head = vec![Kind::Session.byte()];
        put_varint(&mut head, body.len() as u64);
        freed = freed.saturating_add(u64::try_from(head.len() + body.len()).unwrap_or(u64::MAX));
        previous_start = session.started_at_ms;
    }
    sessions.len()
}

fn write_frame<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    preamble: &[u8],
    out: W,
    budget: u64,
) -> Result<W, Error> {
    let mut encoder = zstd::stream::write::Encoder::new(out, i32::from(header.level))
        .map_err(Error::BackupWrite)?;
    encoder
        .window_log(WRITTEN_WINDOW_LOG)
        .map_err(Error::BackupWrite)?;
    encoder
        .include_checksum(false)
        .map_err(Error::BackupWrite)?;
    encoder
        .include_contentsize(false)
        .map_err(Error::BackupWrite)?;
    let mut records = RecordWriter::new(Some(encoder), budget);
    records.hash.update(preamble);
    emit(data, header, &mut records)?;
    records
        .end()?
        .ok_or_else(|| Error::BackupWrite(io::ErrorKind::BrokenPipe.into()))
}

/// A hash of every record a file of this data holds after its header, the same for two files of the same library made at different times.
pub(super) fn contents_digest(data: &LibraryData) -> [u8; 32] {
    let mut counting = RecordWriter::<io::Sink>::new(None, u64::MAX);
    match emit_contents(data, &mut counting) {
        Ok(()) => *counting.hash.finalize().as_bytes(),
        Err(_) => [0; 32],
    }
}

fn emit<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    records: &mut RecordWriter<W>,
) -> Result<(), Error> {
    records.write(Kind::Header, |out| {
        records::put_header(out, header, format_for(data));
    })?;
    emit_contents(data, records)
}

fn emit_contents<W: Write>(data: &LibraryData, records: &mut RecordWriter<W>) -> Result<(), Error> {
    for reading in &data.reading {
        records.write(Kind::Reading, |out| records::put_reading(out, reading))?;
    }
    for bookmark in &data.bookmarks {
        records.write(Kind::Bookmark, |out| records::put_bookmark(out, bookmark))?;
    }
    for note in &data.notes {
        records.write(Kind::BookmarkNote, |out| records::put_note(out, note))?;
    }
    if let Some(history) = &data.history {
        write_history(records, history)?;
    }
    for category in &data.categories {
        records.write(Kind::Category, |out| records::put_category(out, category))?;
    }
    for tag in &data.tags {
        records.write(Kind::Tag, |out| records::put_tag(out, tag))?;
    }
    for member in &data.category_members {
        records.write(Kind::CategoryMember, |out| {
            records::put_category_member(out, member);
        })?;
    }
    for member in &data.tag_members {
        records.write(Kind::TagMember, |out| records::put_tag_member(out, member))?;
    }
    for edit in &data.series_edits {
        records.write(Kind::SeriesEdit, |out| records::put_series_edit(out, edit))?;
    }
    for cover in &data.covers {
        records.write(Kind::Cover, |out| records::put_cover(out, cover))?;
    }
    for picture in &data.cover_pictures {
        records.write(Kind::CoverPicture, |out| {
            records::put_cover_picture(out, picture);
        })?;
    }
    for &book in data.removed.iter().flatten() {
        records.write(Kind::RemovedBook, |out| records::put_removed(out, book))?;
    }
    for folder in &data.folders {
        records.write(Kind::FolderHint, |out| records::put_folder(out, folder))?;
    }
    records.write(Kind::Preferences, |out| {
        records::put_preferences(out, &data.preferences);
    })
}

fn write_history<W: Write>(records: &mut RecordWriter<W>, history: &History) -> Result<(), Error> {
    let mut previous_start = 0;
    for session in &history.sessions {
        records.write(Kind::Session, |out| {
            records::put_session(out, session, previous_start);
        })?;
        previous_start = session.started_at_ms;
    }
    for hidden in &history.hidden {
        records.write(Kind::HistoryHidden, |out| records::put_hidden(out, hidden))?;
    }
    if let Some(cleared_at_ms) = history.cleared_at_ms {
        records.write(Kind::HistoryCleared, |out| {
            records::put_cleared(out, cleared_at_ms);
        })?;
    }
    Ok(())
}

/// Writes records into a compressor, or with none only counts them, so a library past the budget is refused before a byte is written.
struct RecordWriter<W: Write> {
    out: Option<zstd::stream::write::Encoder<'static, W>>,
    hash: blake3::Hasher,
    records: u64,
    body: Vec<u8>,
    written: u64,
    budget: u64,
}

impl<W: Write> RecordWriter<W> {
    fn new(out: Option<zstd::stream::write::Encoder<'static, W>>, budget: u64) -> Self {
        Self {
            out,
            hash: blake3::Hasher::new(),
            records: 0,
            body: Vec::new(),
            written: 0,
            budget,
        }
    }

    fn write(&mut self, kind: Kind, fill: impl FnOnce(&mut Vec<u8>)) -> Result<(), Error> {
        self.body.clear();
        fill(&mut self.body);
        let mut head = vec![kind.byte()];
        put_varint(&mut head, self.body.len() as u64);
        self.hash.update(&head);
        self.hash.update(&self.body);
        let body = std::mem::take(&mut self.body);
        let written = self.put(&head, &body);
        self.body = body;
        self.records += 1;
        written
    }

    /// Counts every decompressed byte as the reader will, refusing to write past the budget.
    fn put(&mut self, head: &[u8], body: &[u8]) -> Result<(), Error> {
        self.written = self
            .written
            .saturating_add(u64::try_from(head.len() + body.len()).unwrap_or(u64::MAX));
        if self.written > self.budget {
            return Err(Error::PortableBackupTooLarge);
        }
        let Some(out) = &mut self.out else {
            return Ok(());
        };
        out.write_all(head).map_err(Error::BackupWrite)?;
        out.write_all(body).map_err(Error::BackupWrite)
    }

    /// The bytes written once the end record is, without writing it.
    fn ended_at(&self) -> Result<u64, Error> {
        let (head, body) = self.end_record();
        Ok(self.written.saturating_add(
            u64::try_from(head.len() + body.len()).map_err(|_| Error::PortableBackupTooLarge)?,
        ))
    }

    fn end_record(&self) -> (Vec<u8>, Vec<u8>) {
        let mut body = Vec::new();
        put_varint(&mut body, self.records);
        body.extend_from_slice(self.hash.finalize().as_bytes());
        let mut head = vec![Kind::End.byte()];
        put_varint(&mut head, body.len() as u64);
        (head, body)
    }

    fn end(mut self) -> Result<Option<W>, Error> {
        let (head, body) = self.end_record();
        self.put(&head, &body)?;
        let Some(out) = self.out else {
            return Ok(None);
        };
        let mut out = out.finish().map_err(Error::BackupWrite)?;
        out.flush().map_err(Error::BackupWrite)?;
        Ok(Some(out))
    }
}

/// Reads the records after the format byte, checking the end record before handing back anything; a file without a password ignores one given, and only reading for a restore decodes the pictures.
pub(super) fn read(
    source: impl Read,
    password: Option<&BackupPassword>,
    format: u8,
    purpose: ReadFor,
    is_stopped: &dyn Fn() -> bool,
) -> Result<(BackupHeader, LibraryData), Error> {
    read_records(
        source,
        password,
        format,
        (purpose, is_stopped),
        MOST_DECOMPRESSED_BYTES,
    )
    .map(|(header, data)| (header, data.unwrap_or_default()))
}

/// Reads as `read` does with another decompressed budget, so a test can reach the budget's edge with a small file.
#[cfg(test)]
pub(super) fn read_within(
    source: impl Read,
    password: Option<&BackupPassword>,
    budget: u64,
) -> Result<(BackupHeader, LibraryData), Error> {
    read_records(
        source,
        password,
        FORMAT,
        (ReadFor::Restore, &|| false),
        budget,
    )
    .map(|(header, data)| (header, data.unwrap_or_default()))
}

/// Reads only the header record, which a sealed file holds only past its password.
pub(super) fn read_header(source: impl Read, format: u8) -> Result<BackupHeader, Error> {
    read_records(
        source,
        None,
        format,
        (ReadFor::Header, &|| false),
        MOST_DECOMPRESSED_BYTES,
    )
    .map(|(header, _)| header)
}

/// What a file is read for, and what is asked before every record whether to stop.
type Reading<'a> = (ReadFor, &'a dyn Fn() -> bool);

/// What a file is read for, which tells how far and how closely.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ReadFor {
    Header,
    /// Every record, a picture that is the one its name was made from not decoded.
    Check,
    /// Every record, each picture decoded too.
    Restore,
}

fn read_records(
    mut source: impl Read,
    password: Option<&BackupPassword>,
    format: u8,
    reading: Reading<'_>,
    budget: u64,
) -> Result<(BackupHeader, Option<LibraryData>), Error> {
    let mut settings = [0; 2];
    read_exactly(&mut source, &mut settings)?;
    let [flags, codec] = settings;
    if codec != ZSTD || flags & !PASSWORD != 0 {
        return Err(Error::BackupFromNewerApp { format });
    }
    let preamble = preamble(format, flags);
    let mut tracked = Tracked {
        source,
        failure: None,
    };
    if flags == NO_FLAGS {
        let decoded = decode(&mut tracked, &preamble, reading, budget);
        return tracked.outcome(decoded);
    }
    let read = SealedHeader::read(&mut tracked);
    let sealed = tracked.outcome(read)?;
    let password = password.ok_or(Error::BackupNeedsPassword)?;
    let keys = Keys::derive(password, sealed.derivation, &sealed.salt)?;
    read_opened(tracked, &preamble, &sealed, keys, reading, budget)
}

/// Checks the key check before opening any chunk, so a wrong password and a damaged body are never told as each other.
fn read_opened<R: Read>(
    mut tracked: Tracked<R>,
    preamble: &[u8],
    sealed: &SealedHeader,
    keys: Keys,
    reading: Reading<'_>,
    budget: u64,
) -> Result<(BackupHeader, Option<LibraryData>), Error> {
    if !keys.opens(preamble, sealed) {
        return Err(Error::BackupWrongPassword);
    }
    let decoded = decode(
        Opener::new(&mut tracked, sealed, keys),
        preamble,
        reading,
        budget,
    );
    tracked.outcome(decoded)
}

fn decode(
    source: impl Read,
    preamble: &[u8],
    reading: Reading<'_>,
    budget: u64,
) -> Result<(BackupHeader, Option<LibraryData>), ReadFailure> {
    let mut source = source;
    let mut frame_start = [0; FRAME_START_BYTES];
    read_exactly(&mut source, &mut frame_start)?;
    if !is_allowed_frame_start(frame_start) {
        return Err(ReadFailure::Damaged);
    }
    let mut decoder =
        zstd::stream::read::Decoder::with_buffer(BufReader::new((&frame_start[..]).chain(source)))
            .map_err(ReadFailure::Source)?
            .single_frame();
    decoder
        .window_log_max(MOST_WINDOW_LOG)
        .map_err(ReadFailure::Source)?;
    let mut reader = RecordReader::new(decoder.take(budget), preamble);
    let read = reader.read_all(reading)?;
    if reading.0 != ReadFor::Header {
        let mut decoder = reader.source.into_inner();
        require_end_of_stream(&mut decoder)?;
        let mut rest = decoder.finish();
        if !rest.buffer().is_empty() {
            return Err(ReadFailure::Damaged);
        }
        let mut byte = [0; 1];
        if rest
            .get_mut()
            .read(&mut byte)
            .map_err(ReadFailure::Source)?
            != 0
        {
            return Err(ReadFailure::Damaged);
        }
    }
    Ok(read)
}

/// Asks the decompressor itself for more, since the budget's limit reads as an end of its own.
fn require_end_of_stream(decoder: &mut impl Read) -> Result<(), ReadFailure> {
    let mut rest = [0; 1];
    loop {
        match decoder.read(&mut rest) {
            Ok(0) => return Ok(()),
            Ok(_) => return Err(ReadFailure::Damaged),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(ReadFailure::Source(error)),
        }
    }
}

/// Accepts only a standard zstd frame with no dictionary, checksum or content size and a window within the limit.
fn is_allowed_frame_start([m0, m1, m2, m3, descriptor, window]: [u8; FRAME_START_BYTES]) -> bool {
    let window_log = 10 + u32::from(window >> 3);
    let mantissa = window & 0b111;
    [m0, m1, m2, m3] == ZSTD_FRAME_MAGIC
        && descriptor == 0
        && (window_log < MOST_WINDOW_LOG || (window_log == MOST_WINDOW_LOG && mantissa == 0))
}

/// Keeps the file's own read failure apart from damage the decompressor reports.
struct Tracked<R> {
    source: R,
    failure: Option<io::Error>,
}

impl<R> Tracked<R> {
    /// Tells the file's own read failure from any other, which is damage.
    fn outcome<T>(&mut self, read: Result<T, ReadFailure>) -> Result<T, Error> {
        if let Some(failure) = self.failure.take() {
            return Err(Error::BackupRead(failure));
        }
        read.map_err(|failure| match failure {
            ReadFailure::Stopped => Error::BackupReadStopped,
            ReadFailure::Damaged | ReadFailure::Source(_) => Error::BackupDamaged,
        })
    }
}

impl<R: Read> Read for Tracked<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.source.read(buffer).map_err(|error| {
            if error.kind() == io::ErrorKind::Interrupted {
                return error;
            }
            let told = io::Error::new(error.kind(), error.to_string());
            self.failure = Some(error);
            told
        })
    }
}

/// What reading one record needs from the records before it.
struct ReadState {
    decodes: bool,
    previous_start: i64,
    names_left: usize,
    picture_bytes_left: u64,
}

struct RecordReader<R> {
    source: R,
    hash: blake3::Hasher,
    records: u64,
    body: Vec<u8>,
    last: Option<Kind>,
    format: u8,
    seen: usize,
}

impl<R: Read> RecordReader<R> {
    fn new(source: R, preamble: &[u8]) -> Self {
        let mut hash = blake3::Hasher::new();
        hash.update(preamble);
        Self {
            source,
            hash,
            records: 0,
            body: Vec::new(),
            last: None,
            format: preamble.get(MAGIC.len()).copied().unwrap_or_default(),
            seen: 0,
        }
    }

    fn read_all(
        &mut self,
        (purpose, is_stopped): Reading<'_>,
    ) -> Result<(BackupHeader, Option<LibraryData>), ReadFailure> {
        let format = self.format;
        let (kind, mut body) = self.next()?;
        if kind != Kind::Header {
            return Err(ReadFailure::Damaged);
        }
        let header = records::header(&mut body, format)?;
        body.finish()?;
        if purpose == ReadFor::Header {
            return Ok((header, None));
        }
        let mut data = LibraryData {
            history: Some(History::default()),
            removed: Some(Vec::new()),
            ..LibraryData::default()
        };
        let mut preferences = None;
        let mut counts = RecordCounts::default();
        let mut state = ReadState {
            decodes: purpose == ReadFor::Restore,
            previous_start: 0,
            names_left: MOST_NAMES_IN_EDITS,
            picture_bytes_left: MOST_COVER_PICTURES_BYTES,
        };
        loop {
            if is_stopped() {
                return Err(ReadFailure::Stopped);
            }
            let (kind, body) = self.next()?;
            if kind == Kind::End {
                break;
            }
            if let Some(count) = counts.of_mut(kind) {
                *count += 1;
            }
            Self::take(kind, body, &mut data, &mut preferences, &mut state)?;
        }
        let expected_records = self.records - 1;
        let expected_hash = self.hash.finalize();
        let mut body = Body::new(&self.body);
        if body.varint()? != expected_records
            || body.take(blake3::OUT_LEN)? != expected_hash.as_bytes()
        {
            return Err(ReadFailure::Damaged);
        }
        body.finish()?;
        if header.counts.is_some_and(|told| told != counts) {
            return Err(ReadFailure::Damaged);
        }
        data.preferences = preferences.ok_or(ReadFailure::Damaged)?;
        Ok((header, Some(data)))
    }

    fn take(
        kind: Kind,
        mut body: Body<'_>,
        data: &mut LibraryData,
        preferences: &mut Option<Preferences>,
        state: &mut ReadState,
    ) -> Result<(), ReadFailure> {
        let history = data.history.get_or_insert_default();
        match kind {
            Kind::Reading => data.reading.push(records::reading(&mut body)?),
            Kind::Bookmark => data.bookmarks.push(records::bookmark(&mut body)?),
            Kind::BookmarkNote => data.notes.push(records::note(&mut body)?),
            Kind::Session => {
                let session = records::session(&mut body, state.previous_start)?;
                state.previous_start = session.started_at_ms;
                history.sessions.push(session);
            }
            Kind::HistoryHidden => history.hidden.push(records::hidden(&mut body)?),
            Kind::HistoryCleared => history.cleared_at_ms = Some(records::cleared(&mut body)?),
            Kind::Category => data.categories.push(records::category(&mut body)?),
            Kind::Tag => data.tags.push(records::tag(&mut body)?),
            Kind::CategoryMember => data
                .category_members
                .push(records::category_member(&mut body)?),
            Kind::TagMember => data.tag_members.push(records::tag_member(&mut body)?),
            Kind::SeriesEdit => data
                .series_edits
                .push(records::series_edit(&mut body, &mut state.names_left)?),
            Kind::Cover => data.covers.push(records::cover(&mut body)?),
            Kind::CoverPicture => {
                let picture = records::cover_picture(&mut body, state.decodes)?;
                state.picture_bytes_left = u64::try_from(picture.jpeg().len())
                    .ok()
                    .and_then(|bytes| state.picture_bytes_left.checked_sub(bytes))
                    .ok_or(ReadFailure::Damaged)?;
                data.cover_pictures.push(picture);
            }
            Kind::RemovedBook => data
                .removed
                .get_or_insert_default()
                .push(records::removed(&mut body)?),
            Kind::FolderHint => data.folders.push(records::folder(&mut body)?),
            Kind::Preferences => *preferences = Some(records::preferences(&mut body)?),
            Kind::Header | Kind::End => return Err(ReadFailure::Damaged),
        }
        body.finish()
    }

    fn next(&mut self) -> Result<(Kind, Body<'_>), ReadFailure> {
        let mut head = [0; 1];
        read_exactly(&mut self.source, &mut head)?;
        let kind = Kind::of(head[0]).ok_or(ReadFailure::Damaged)?;
        if kind.first_format() > self.format {
            return Err(ReadFailure::Damaged);
        }
        match self.last {
            Some(last) if last == kind => self.seen += 1,
            Some(last) if last > kind => return Err(ReadFailure::Damaged),
            _ => self.seen = 1,
        }
        if self.seen > kind.most() {
            return Err(ReadFailure::Damaged);
        }
        self.last = Some(kind);
        let length = self.length(kind.most_body_bytes())?;
        self.body.resize(length, 0);
        read_exactly(&mut self.source, &mut self.body)?;
        if kind != Kind::End {
            let mut written = vec![kind.byte()];
            put_varint(&mut written, length as u64);
            self.hash.update(&written);
            self.hash.update(&self.body);
        }
        self.records += 1;
        Ok((kind, Body::new(&self.body)))
    }

    fn length(&mut self, most: usize) -> Result<usize, ReadFailure> {
        let mut bytes = Vec::with_capacity(LONGEST_LENGTH);
        loop {
            let mut byte = [0; 1];
            read_exactly(&mut self.source, &mut byte)?;
            bytes.push(byte[0]);
            if byte[0] & 0x80 == 0 {
                break;
            }
            if bytes.len() == LONGEST_LENGTH {
                return Err(ReadFailure::Damaged);
            }
        }
        Body::new(&bytes).count(most)
    }
}

impl From<ReadFailure> for Error {
    fn from(failure: ReadFailure) -> Self {
        match failure {
            ReadFailure::Damaged => Self::BackupDamaged,
            ReadFailure::Stopped => Self::BackupReadStopped,
            ReadFailure::Source(error) => Self::BackupRead(error),
        }
    }
}

#[cfg(test)]
pub(super) mod test_sealing {
    use std::io::Read;

    pub(in super::super) use super::sealed::{KeyDerivation, Keys, SealedHeader};
    use super::{
        BackupHeader, BackupPassword, ReadFor, Sealing, Tracked, preamble, read_exactly,
        read_opened, sealed::FixedRandomness, write_sealed_with,
    };
    use crate::{
        Error,
        store::portable_backup::{framing::MAGIC, model::LibraryData},
    };

    /// The cheapest derivation a reader accepts, so a test can derive a key hundreds of times.
    pub(in super::super) const CHEAP: KeyDerivation = KeyDerivation {
        memory_kib: 8_192,
        passes: 1,
        lanes: 1,
    };

    pub(in super::super) const CLEAR_BYTES: usize =
        MAGIC.len() + 3 + super::sealed::SEALED_HEADER_BYTES;

    pub(in super::super) fn password(text: &str) -> BackupPassword {
        BackupPassword::new(text.to_owned()).unwrap()
    }

    /// Seals a file with a counting salt and nonce prefix starting at `first`.
    pub(in super::super) fn sealed_file(
        data: &LibraryData,
        header: &BackupHeader,
        password: &BackupPassword,
        derivation: KeyDerivation,
        first: u8,
    ) -> Vec<u8> {
        write_sealed_with(
            data,
            header,
            password,
            Vec::new(),
            &Sealing {
                derivation,
                random: &FixedRandomness::starting_at(first),
                budget: super::MOST_DECOMPRESSED_BYTES,
            },
        )
        .unwrap()
    }

    /// Seals into any writer with the cheapest derivation and a counting salt and prefix, so a test can make the writer fail.
    pub(in super::super) fn sealed_into<W: std::io::Write>(
        data: &LibraryData,
        header: &BackupHeader,
        password: &BackupPassword,
        out: W,
    ) -> Result<W, Error> {
        write_sealed_with(
            data,
            header,
            password,
            out,
            &Sealing {
                derivation: CHEAP,
                random: &FixedRandomness::starting_at(1),
                budget: super::MOST_DECOMPRESSED_BYTES,
            },
        )
    }

    pub(in super::super) fn clear_header(file: &[u8]) -> SealedHeader {
        SealedHeader::read(&mut &file[MAGIC.len() + 3..]).unwrap()
    }

    pub(in super::super) fn keys_of(file: &[u8], password: &BackupPassword) -> Keys {
        let header = clear_header(file);
        Keys::derive(password, header.derivation, &header.salt).unwrap()
    }

    /// Reads a sealed file with keys derived once before, so a test can try thousands of changed bodies.
    pub(in super::super) fn read_with_keys(
        file: &[u8],
        keys: Keys,
    ) -> Result<(BackupHeader, LibraryData), Error> {
        let mut source = &file[MAGIC.len() + 1..];
        let mut settings = [0; 2];
        read_exactly(&mut source, &mut settings)?;
        let mut tracked = Tracked {
            source,
            failure: None,
        };
        let read = SealedHeader::read(&mut tracked);
        let sealed = tracked.outcome(read)?;
        read_opened(
            tracked,
            &preamble(super::FORMAT, settings[0]),
            &sealed,
            keys,
            (ReadFor::Restore, &|| false),
            super::MOST_DECOMPRESSED_BYTES,
        )
        .map(|(header, data)| (header, data.unwrap_or_default()))
    }

    /// Opens every chunk of a sealed file into the zstd frame it holds.
    pub(in super::super) fn opened_frame(file: &[u8], password: &BackupPassword) -> Vec<u8> {
        let header = clear_header(file);
        let keys = keys_of(file, password);
        let mut frame = Vec::new();
        super::Opener::new(&file[CLEAR_BYTES..], &header, keys)
            .read_to_end(&mut frame)
            .unwrap();
        frame
    }
}

#[cfg(test)]
pub(super) mod test_stream {
    use std::io::{Read, Write};

    use super::{LEVEL, NO_FLAGS, ZSTD, kind::Kind, wire::put_varint};
    use crate::store::portable_backup::framing::MAGIC;

    pub(in super::super) fn records_of(file: &[u8]) -> Vec<u8> {
        let mut records = Vec::new();
        zstd::stream::read::Decoder::new(&file[MAGIC.len() + 3..])
            .unwrap()
            .read_to_end(&mut records)
            .unwrap();
        records
    }

    /// Compresses records the way the writer does, so only what a test changes can make a reader refuse them.
    pub(in super::super) fn file_of(format: u8, records: &[u8]) -> Vec<u8> {
        compressed(format, records, false)
    }

    pub(in super::super) fn file_of_checked(format: u8, records: &[u8]) -> Vec<u8> {
        compressed(format, records, true)
    }

    fn compressed(format: u8, records: &[u8], is_checked: bool) -> Vec<u8> {
        let file = [MAGIC, &[format, NO_FLAGS, ZSTD]].concat();
        let mut encoder = zstd::stream::write::Encoder::new(file, i32::from(LEVEL)).unwrap();
        encoder.include_checksum(is_checked).unwrap();
        encoder.include_contentsize(false).unwrap();
        encoder.write_all(records).unwrap();
        encoder.finish().unwrap()
    }

    /// Streams records and their end record into a file without holding the decompressed stream.
    pub(in super::super) fn file_of_records(
        format: u8,
        bodies: impl Iterator<Item = (u8, Vec<u8>)>,
    ) -> Vec<u8> {
        let file = [MAGIC, &[format, NO_FLAGS, ZSTD]].concat();
        let mut encoder = zstd::stream::write::Encoder::new(file, i32::from(LEVEL)).unwrap();
        encoder.include_contentsize(false).unwrap();
        let mut hash = blake3::Hasher::new();
        hash.update(&super::preamble(format, NO_FLAGS));
        let mut count = 0_u64;
        for (kind, body) in bodies {
            let mut head = vec![kind];
            put_varint(&mut head, body.len() as u64);
            for part in [&head, &body] {
                hash.update(part);
                encoder.write_all(part).unwrap();
            }
            count += 1;
        }
        let mut end = Vec::new();
        put_varint(&mut end, count);
        end.extend_from_slice(hash.finalize().as_bytes());
        let mut head = vec![Kind::End.byte()];
        put_varint(&mut head, end.len() as u64);
        encoder.write_all(&head).unwrap();
        encoder.write_all(&end).unwrap();
        encoder.finish().unwrap()
    }

    pub(in super::super) fn header_body(header: &super::BackupHeader) -> Vec<u8> {
        let mut body = Vec::new();
        super::records::put_header(&mut body, header, super::FORMAT);
        body
    }

    pub(in super::super) fn put_text(out: &mut Vec<u8>, text: &str) {
        super::wire::put_text(out, text);
    }

    pub(in super::super) fn varint(value: u64) -> Vec<u8> {
        let mut out = Vec::new();
        put_varint(&mut out, value);
        out
    }

    pub(in super::super) fn put_count(out: &mut Vec<u8>, count: usize) {
        put_varint(out, count as u64);
    }

    pub(in super::super) fn put_text_of_length(out: &mut Vec<u8>, length: usize) {
        put_varint(out, length as u64);
        out.resize(out.len() + length, b'a');
    }

    pub(in super::super) fn record_length(kind: u8, body: &[u8]) -> usize {
        let mut head = vec![kind];
        put_varint(&mut head, body.len() as u64);
        head.len() + body.len()
    }

    /// Splits a record stream into each record's kind and body, leaving out the end record.
    pub(in super::super) fn bodies(records: &[u8]) -> Vec<(u8, Vec<u8>)> {
        let mut found = Vec::new();
        let mut at = 0;
        while at < records.len() {
            let kind = records[at];
            let mut length = 0_usize;
            let mut shift = 0;
            at += 1;
            loop {
                let byte = records[at];
                at += 1;
                length |= usize::from(byte & 0x7F) << shift;
                shift += 7;
                if byte & 0x80 == 0 {
                    break;
                }
            }
            if kind != Kind::End.byte() {
                found.push((kind, records[at..at + length].to_vec()));
            }
            at += length;
        }
        found
    }

    /// Writes records back with a fresh end record, so a test can change them and still pass the hash.
    pub(in super::super) fn sealed(format: u8, bodies: &[(u8, Vec<u8>)]) -> Vec<u8> {
        let mut records = Vec::new();
        for (kind, body) in bodies {
            records.push(*kind);
            put_varint(&mut records, body.len() as u64);
            records.extend_from_slice(body);
        }
        let mut hash = blake3::Hasher::new();
        hash.update(&super::preamble(format, NO_FLAGS));
        hash.update(&records);
        let mut end = Vec::new();
        put_varint(&mut end, bodies.len() as u64);
        end.extend_from_slice(hash.finalize().as_bytes());
        records.push(Kind::End.byte());
        put_varint(&mut records, end.len() as u64);
        records.extend(end);
        records
    }
}
