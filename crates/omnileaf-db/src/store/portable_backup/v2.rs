mod codes;
mod header;
mod kind;
mod records;
mod wire;

use std::io::{self, BufReader, Read, Write};

use crate::Error;

pub use header::{BackupHeader, RecordCounts};
use kind::Kind;
pub(super) use records::{MOST_APP_VERSION_BYTES, MOST_DEVICE_BYTES};
use wire::{Body, ReadFailure, put_varint, read_exactly};

use super::{
    framing::MAGIC,
    model::{History, LibraryData, Preferences},
};

pub(super) const FORMAT: u8 = 2;
pub(super) const LEVEL: u8 = 3;
const NO_FLAGS: u8 = 0;
const ZSTD: u8 = 1;
const MOST_BODY_BYTES: usize = 16 * 1024 * 1024;
const LONGEST_LENGTH: usize = 4;

/// The bytes before the compressed records, which the end record's hash covers too.
fn preamble() -> Vec<u8> {
    [MAGIC, &[FORMAT, NO_FLAGS, ZSTD]].concat()
}

pub(super) fn write<W: Write>(
    data: &LibraryData,
    header: &BackupHeader,
    out: W,
) -> Result<W, Error> {
    write_records(data, header, out).map_err(Error::BackupWrite)
}

fn write_records<W: Write>(data: &LibraryData, header: &BackupHeader, mut out: W) -> io::Result<W> {
    let preamble = preamble();
    out.write_all(&preamble)?;
    let mut encoder = zstd::stream::write::Encoder::new(out, i32::from(header.level))?;
    encoder.include_checksum(false)?;
    encoder.include_contentsize(false)?;
    let mut records = RecordWriter {
        out: encoder,
        hash: blake3::Hasher::new(),
        records: 0,
        body: Vec::new(),
    };
    records.hash.update(&preamble);
    records.write(Kind::Header, |out| records::put_header(out, header))?;
    for reading in &data.reading {
        records.write(Kind::Reading, |out| records::put_reading(out, reading))?;
    }
    for bookmark in &data.bookmarks {
        records.write(Kind::Bookmark, |out| records::put_bookmark(out, bookmark))?;
    }
    if let Some(history) = &data.history {
        write_history(&mut records, history)?;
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
    for &book in data.removed.iter().flatten() {
        records.write(Kind::RemovedBook, |out| records::put_removed(out, book))?;
    }
    for folder in &data.folders {
        records.write(Kind::FolderHint, |out| records::put_folder(out, folder))?;
    }
    records.write(Kind::Preferences, |out| {
        records::put_preferences(out, &data.preferences);
    })?;
    records.end()
}

fn write_history<W: Write>(records: &mut RecordWriter<W>, history: &History) -> io::Result<()> {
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

struct RecordWriter<W: Write> {
    out: zstd::stream::write::Encoder<'static, W>,
    hash: blake3::Hasher,
    records: u64,
    body: Vec<u8>,
}

impl<W: Write> RecordWriter<W> {
    fn write(&mut self, kind: Kind, fill: impl FnOnce(&mut Vec<u8>)) -> io::Result<()> {
        self.body.clear();
        fill(&mut self.body);
        let mut head = vec![kind.byte()];
        put_varint(&mut head, self.body.len() as u64);
        self.hash.update(&head);
        self.hash.update(&self.body);
        self.out.write_all(&head)?;
        self.out.write_all(&self.body)?;
        self.records += 1;
        Ok(())
    }

    fn end(mut self) -> io::Result<W> {
        let mut body = Vec::new();
        put_varint(&mut body, self.records);
        body.extend_from_slice(self.hash.finalize().as_bytes());
        let mut head = vec![Kind::End.byte()];
        put_varint(&mut head, body.len() as u64);
        self.out.write_all(&head)?;
        self.out.write_all(&body)?;
        let mut out = self.out.finish()?;
        out.flush()?;
        Ok(out)
    }
}

/// Reads the records after the format byte, checking the end record before handing back anything.
pub(super) fn read(source: impl Read) -> Result<(BackupHeader, LibraryData), Error> {
    read_records(source, ReadUntil::End).map(|(header, data)| (header, data.unwrap_or_default()))
}

pub(super) fn read_header(source: impl Read) -> Result<BackupHeader, Error> {
    read_records(source, ReadUntil::Header).map(|(header, _)| header)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ReadUntil {
    Header,
    End,
}

fn read_records(
    mut source: impl Read,
    until: ReadUntil,
) -> Result<(BackupHeader, Option<LibraryData>), Error> {
    let mut settings = [0; 2];
    read_exactly(&mut source, &mut settings)?;
    if settings != [NO_FLAGS, ZSTD] {
        return Err(Error::BackupFromNewerApp { format: FORMAT });
    }
    let mut tracked = Tracked {
        source,
        failure: None,
    };
    let decoded = decode(&mut tracked, until);
    if let Some(failure) = tracked.failure {
        return Err(Error::BackupRead(failure));
    }
    decoded.map_err(|_| Error::BackupDamaged)
}

fn decode(
    source: impl Read,
    until: ReadUntil,
) -> Result<(BackupHeader, Option<LibraryData>), ReadFailure> {
    let decoder = zstd::stream::read::Decoder::with_buffer(BufReader::new(source))
        .map_err(ReadFailure::Source)?
        .single_frame();
    let mut reader = RecordReader::new(decoder);
    let read = reader.read_all(until)?;
    if until == ReadUntil::End {
        reader.require_end_of_stream()?;
        let mut rest = reader.source.finish();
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

/// Keeps the file's own read failure apart from damage the decompressor reports.
struct Tracked<R> {
    source: R,
    failure: Option<io::Error>,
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

struct RecordReader<R> {
    source: R,
    hash: blake3::Hasher,
    records: u64,
    body: Vec<u8>,
    last: Option<Kind>,
    seen: usize,
}

impl<R: Read> RecordReader<R> {
    fn new(source: R) -> Self {
        let mut hash = blake3::Hasher::new();
        hash.update(&preamble());
        Self {
            source,
            hash,
            records: 0,
            body: Vec::new(),
            last: None,
            seen: 0,
        }
    }

    fn read_all(
        &mut self,
        until: ReadUntil,
    ) -> Result<(BackupHeader, Option<LibraryData>), ReadFailure> {
        let (kind, mut body) = self.next()?;
        if kind != Kind::Header {
            return Err(ReadFailure::Damaged);
        }
        let header = records::header(&mut body)?;
        body.finish()?;
        if until == ReadUntil::Header {
            return Ok((header, None));
        }
        let mut data = LibraryData {
            history: Some(History::default()),
            removed: Some(Vec::new()),
            ..LibraryData::default()
        };
        let mut preferences = None;
        let mut counts = RecordCounts::default();
        let mut previous_start = 0;
        loop {
            let (kind, body) = self.next()?;
            if kind == Kind::End {
                break;
            }
            if let Some(count) = counts.of_mut(kind) {
                *count += 1;
            }
            Self::take(kind, body, &mut data, &mut preferences, &mut previous_start)?;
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
        previous_start: &mut i64,
    ) -> Result<(), ReadFailure> {
        let history = data.history.get_or_insert_default();
        match kind {
            Kind::Reading => data.reading.push(records::reading(&mut body)?),
            Kind::Bookmark => data.bookmarks.push(records::bookmark(&mut body)?),
            Kind::Session => {
                let session = records::session(&mut body, *previous_start)?;
                *previous_start = session.started_at_ms;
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
            Kind::SeriesEdit => data.series_edits.push(records::series_edit(&mut body)?),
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
        match self.last {
            Some(last) if last == kind => self.seen += 1,
            Some(last) if last > kind => return Err(ReadFailure::Damaged),
            _ => self.seen = 1,
        }
        if self.seen > kind.most() {
            return Err(ReadFailure::Damaged);
        }
        self.last = Some(kind);
        let length = self.length()?;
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

    fn length(&mut self) -> Result<usize, ReadFailure> {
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
        Body::new(&bytes).count(MOST_BODY_BYTES)
    }

    fn require_end_of_stream(&mut self) -> Result<(), ReadFailure> {
        let mut rest = [0; 1];
        loop {
            match self.source.read(&mut rest) {
                Ok(0) => return Ok(()),
                Ok(_) => return Err(ReadFailure::Damaged),
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                Err(error) => return Err(ReadFailure::Source(error)),
            }
        }
    }
}

impl From<ReadFailure> for Error {
    fn from(failure: ReadFailure) -> Self {
        match failure {
            ReadFailure::Damaged => Self::BackupDamaged,
            ReadFailure::Source(error) => Self::BackupRead(error),
        }
    }
}

#[cfg(test)]
pub(super) mod test_stream {
    use std::io::Read;

    use super::{FORMAT, LEVEL, NO_FLAGS, ZSTD, kind::Kind, preamble, wire::put_varint};
    use crate::store::portable_backup::framing::MAGIC;

    pub(in super::super) fn records_of(file: &[u8]) -> Vec<u8> {
        let mut records = Vec::new();
        zstd::stream::read::Decoder::new(&file[MAGIC.len() + 3..])
            .unwrap()
            .read_to_end(&mut records)
            .unwrap();
        records
    }

    pub(in super::super) fn file_of(records: &[u8]) -> Vec<u8> {
        let mut file = [MAGIC, &[FORMAT, NO_FLAGS, ZSTD]].concat();
        file.extend(zstd::encode_all(records, i32::from(LEVEL)).unwrap());
        file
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
    pub(in super::super) fn sealed(bodies: &[(u8, Vec<u8>)]) -> Vec<u8> {
        let mut records = Vec::new();
        for (kind, body) in bodies {
            records.push(*kind);
            put_varint(&mut records, body.len() as u64);
            records.extend_from_slice(body);
        }
        let mut hash = blake3::Hasher::new();
        hash.update(&preamble());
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
