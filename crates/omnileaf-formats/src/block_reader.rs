use std::{
    io::{self, Read, Seek, SeekFrom},
    sync::{Arc, Mutex, PoisonError},
};

const BLOCK_LENGTH: usize = 64 * 1024;

#[derive(Debug)]
pub(crate) struct BlockReader<R> {
    inner: Arc<Mutex<R>>,
    length: u64,
    position: u64,
    block: Vec<u8>,
    block_start: u64,
    #[cfg(test)]
    bytes_read: u64,
}

impl<R: Read + Seek> BlockReader<R> {
    pub(crate) fn new(mut inner: R) -> io::Result<Self> {
        let length = inner.seek(SeekFrom::End(0))?;
        Ok(Self {
            inner: Arc::new(Mutex::new(inner)),
            length,
            position: 0,
            block: Vec::new(),
            block_start: 0,
            #[cfg(test)]
            bytes_read: 0,
        })
    }

    pub(crate) fn fork(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
            length: self.length,
            position: 0,
            block: Vec::new(),
            block_start: 0,
            #[cfg(test)]
            bytes_read: 0,
        }
    }

    #[cfg(test)]
    pub(crate) fn bytes_read(&self) -> u64 {
        self.bytes_read
    }

    fn cached(&self) -> &[u8] {
        self.position
            .checked_sub(self.block_start)
            .and_then(|offset| usize::try_from(offset).ok())
            .and_then(|offset| self.block.get(offset..))
            .unwrap_or_default()
    }

    fn fill_block(&mut self) -> io::Result<()> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        self.block.resize(BLOCK_LENGTH, 0);
        let filled = inner
            .seek(SeekFrom::Start(self.position))
            .and_then(|_| read_until_full(&mut *inner, &mut self.block));
        self.block
            .truncate(filled.as_ref().copied().unwrap_or_default());
        self.block_start = self.position;
        filled.map(drop)
    }

    fn read_past_the_block(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        inner.seek(SeekFrom::Start(self.position))?;
        inner.read(buf)
    }
}

/// Asks for all that is left at once, since each read of a file another process serves is a trip there and back.
fn read_until_full(source: &mut impl Read, buffer: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0;
    while let Some(rest) = buffer.get_mut(filled..).filter(|rest| !rest.is_empty()) {
        match source.read(rest) {
            Ok(0) => break,
            Ok(count) => filled += count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

impl<R: Read + Seek> Read for BlockReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = if !self.cached().is_empty() {
            self.cached().read(buf)?
        } else if buf.len() >= BLOCK_LENGTH {
            self.read_past_the_block(buf)?
        } else {
            self.fill_block()?;
            self.cached().read(buf)?
        };
        #[cfg(test)]
        {
            self.bytes_read += count as u64;
        }
        self.position = self.position.saturating_add(count as u64);
        Ok(count)
    }
}

impl<R: Read + Seek> Seek for BlockReader<R> {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let position = match to {
            SeekFrom::Start(offset) => Some(offset),
            SeekFrom::End(offset) => self.length.checked_add_signed(offset),
            SeekFrom::Current(offset) => self.position.checked_add_signed(offset),
        };
        self.position = position.ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "seek before the start of the file",
            )
        })?;
        Ok(self.position)
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, io::Cursor, rc::Rc};

    use omnileaf_testkit::{ArchiveEntry, Compression, cbz};
    use proptest::prelude::*;
    use zip::ZipArchive;

    use super::*;

    const MAX_FILE_LENGTH: usize = 200_000;
    const MAX_OFFSET: i64 = 200_000;
    const MAX_READ: usize = 100_000;
    const BYTE_MODULUS: usize = 251;

    #[derive(Clone, Debug)]
    enum Step {
        Read(usize),
        Seek(SeekFrom),
    }

    fn step() -> impl Strategy<Value = Step> {
        let offset = -MAX_OFFSET..MAX_OFFSET;
        prop_oneof![
            (0..MAX_READ).prop_map(Step::Read),
            (0..MAX_FILE_LENGTH as u64 + 10).prop_map(|to| Step::Seek(SeekFrom::Start(to))),
            offset.clone().prop_map(|by| Step::Seek(SeekFrom::End(by))),
            offset.prop_map(|by| Step::Seek(SeekFrom::Current(by))),
        ]
    }

    const BOOK_PAGES: usize = 12;
    const PAGE_LENGTH: usize = 3 * BLOCK_LENGTH;

    /// Answers with `at_most` bytes a read, fails any read that starts at `silent_from` or later, and notes what each read asked for.
    struct Source {
        bytes: Cursor<Vec<u8>>,
        at_most: usize,
        silent_from: Option<u64>,
        asked: Rc<RefCell<Vec<usize>>>,
    }

    impl Source {
        fn holding(bytes: Vec<u8>) -> Self {
            Self {
                bytes: Cursor::new(bytes),
                at_most: usize::MAX,
                silent_from: None,
                asked: Rc::default(),
            }
        }
    }

    impl Read for Source {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.asked.borrow_mut().push(buf.len());
            if self
                .silent_from
                .is_some_and(|from| self.bytes.position() >= from)
            {
                return Err(io::ErrorKind::TimedOut.into());
            }
            let length = buf.len().min(self.at_most);
            self.bytes.read(&mut buf[..length])
        }
    }

    impl Seek for Source {
        fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
            self.bytes.seek(to)
        }
    }

    fn content(length: usize) -> Vec<u8> {
        (0..length)
            .map(|index| u8::try_from(index % BYTE_MODULUS).unwrap())
            .collect()
    }

    fn read_at(reader: &mut (impl Read + Seek), offset: usize, length: usize) -> Vec<u8> {
        reader.seek(SeekFrom::Start(offset as u64)).unwrap();
        take(reader, length)
    }

    /// Reads around every block's edges and past the end, a few bytes at a time as a reader of headers does.
    fn assert_reads_as_written(mut source: Source) {
        let whole = source.bytes.get_ref().clone();
        source.bytes.set_position(0);
        let mut reader = BlockReader::new(source).unwrap();
        for edge in (0..=whole.len() + BLOCK_LENGTH)
            .step_by(BLOCK_LENGTH)
            .chain([whole.len()])
        {
            for offset in [edge.saturating_sub(3), edge, edge + 1] {
                let start = offset.min(whole.len());
                let end = (offset + 7).min(whole.len());
                assert_eq!(read_at(&mut reader, offset, 7), whole[start..end]);
            }
        }
        assert_eq!(read_at(&mut reader, 0, whole.len() + 1), whole);
    }

    #[test]
    fn reads_the_same_bytes_at_block_edges_and_the_end_of_the_file() {
        for length in [3 * BLOCK_LENGTH - 1, 3 * BLOCK_LENGTH, 3 * BLOCK_LENGTH + 1] {
            assert_reads_as_written(Source::holding(content(length)));
        }
    }

    #[test]
    fn reads_a_file_shorter_than_a_block() {
        for length in [0, 1, 100, BLOCK_LENGTH - 1] {
            assert_reads_as_written(Source::holding(content(length)));
        }
    }

    #[test]
    fn reads_the_same_bytes_from_a_source_that_gives_fewer_than_asked() {
        for at_most in [997, BLOCK_LENGTH - 1] {
            assert_reads_as_written(Source {
                at_most,
                ..Source::holding(content(2 * BLOCK_LENGTH + 10))
            });
        }
    }

    #[test]
    fn keeps_nothing_of_a_block_whose_read_failed_part_way() {
        let whole = content(3 * BLOCK_LENGTH);
        let mut reader = BlockReader::new(Source {
            at_most: 1000,
            ..Source::holding(whole.clone())
        })
        .unwrap();
        let first = read_at(&mut reader, 0, 10);
        reader.inner.lock().unwrap().silent_from = Some(BLOCK_LENGTH as u64 + 5000);
        reader.seek(SeekFrom::Start(BLOCK_LENGTH as u64)).unwrap();

        let failed = reader.read(&mut [0; 10]).unwrap_err();

        assert_eq!(failed.kind(), io::ErrorKind::TimedOut);
        assert_eq!(reader.stream_position().unwrap(), BLOCK_LENGTH as u64);
        reader.inner.lock().unwrap().silent_from = None;
        assert_eq!(first, whole[..10]);
        assert_eq!(read_at(&mut reader, 2000, 10), whole[2000..2010]);
        assert_eq!(
            read_at(&mut reader, BLOCK_LENGTH, BLOCK_LENGTH),
            whole[BLOCK_LENGTH..2 * BLOCK_LENGTH]
        );
    }

    #[test]
    fn opens_a_book_with_one_read_a_page() {
        let pages: Vec<ArchiveEntry> = (0..BOOK_PAGES)
            .map(|index| ArchiveEntry {
                name: format!("{index:03}.jpg"),
                bytes: content(PAGE_LENGTH),
            })
            .collect();
        let source = Source::holding(cbz(&pages, Compression::Stored).unwrap());
        let asked = Rc::clone(&source.asked);

        let mut book = ZipArchive::new(BlockReader::new(source).unwrap()).unwrap();
        let to_open = asked.take();
        for index in 0..book.len() {
            assert_eq!(book.by_index(index).unwrap().size(), PAGE_LENGTH as u64);
        }

        assert_eq!(
            asked.take(),
            [BLOCK_LENGTH; BOOK_PAGES],
            "opened by {to_open:?}"
        );
    }

    fn take(reader: &mut impl Read, length: usize) -> Vec<u8> {
        let mut bytes = Vec::new();
        reader.take(length as u64).read_to_end(&mut bytes).unwrap();
        bytes
    }

    proptest! {
        #[test]
        fn reads_and_seeks_from_two_independent_positions_in_the_same_file(
            length in 0..MAX_FILE_LENGTH,
            steps in proptest::collection::vec(step(), 1..40),
        ) {
            let content: Vec<u8> = (0..length).map(|index| u8::try_from(index % BYTE_MODULUS).unwrap()).collect();
            let mut plain = Cursor::new(content.clone());
            let mut other_plain = plain.clone();
            let mut cached = BlockReader::new(Cursor::new(content)).unwrap();
            let mut other_cached = cached.fork();

            for (index, step) in steps.into_iter().enumerate() {
                let (plain, cached) = if index % 2 == 0 {
                    (&mut plain, &mut cached)
                } else {
                    (&mut other_plain, &mut other_cached)
                };
                match step {
                    Step::Read(length) => {
                        prop_assert_eq!(take(cached, length), take(plain, length));
                    }
                    Step::Seek(to) => {
                        prop_assert_eq!(cached.seek(to).ok(), plain.seek(to).ok());
                    }
                }
                prop_assert_eq!(cached.stream_position().unwrap(), plain.stream_position().unwrap());
            }
        }
    }
}
