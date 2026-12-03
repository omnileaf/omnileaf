use std::{
    io::{self, Read, Seek, SeekFrom},
    sync::{Arc, Mutex, PoisonError},
};

const BLOCK_LENGTH: u64 = 64 * 1024;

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
        inner.seek(SeekFrom::Start(self.position))?;
        self.block.clear();
        (&mut *inner)
            .take(BLOCK_LENGTH)
            .read_to_end(&mut self.block)?;
        self.block_start = self.position;
        Ok(())
    }

    fn read_past_the_block(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        inner.seek(SeekFrom::Start(self.position))?;
        inner.read(buf)
    }
}

impl<R: Read + Seek> Read for BlockReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = if !self.cached().is_empty() {
            self.cached().read(buf)?
        } else if u64::try_from(buf.len()).is_ok_and(|wanted| wanted >= BLOCK_LENGTH) {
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
    use std::io::Cursor;

    use proptest::prelude::*;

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
